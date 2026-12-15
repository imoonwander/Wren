import { PROVIDER_PRESETS, normalizeHighlightStyle } from "./shared/defaults.js";
import { formatModifierName, formatShortcut, isMacPlatform, mergeShortcuts } from "./shared/shortcuts.js";
import { loadSettings, loadVocab, saveSettings, upsertVocabEntry } from "./shared/storage.js";
import { classifySelection } from "./shared/text.js";

const keyDot = document.getElementById("keyDot");
const keyStatusText = document.getElementById("keyStatusText");
const activeAiLabel = document.getElementById("activeAiLabel");
const bilingualBtn = document.getElementById("bilingualBtn");
const bilingualBtnText = document.getElementById("bilingualBtnText");
const bilingualKeycap = document.getElementById("bilingualKeycap");
const altOnlySegBtn = document.getElementById("altOnlySegBtn");
const selShortcutMiniLabel = document.getElementById("selShortcutMiniLabel");
const holdModMiniHint = document.getElementById("holdModMiniHint");
const hostPill = document.getElementById("hostPill");
const hostLabel = document.getElementById("hostLabel");
const siteSwitchWrap = document.getElementById("siteSwitchWrap");
const siteEnableToggle = document.getElementById("siteEnableToggle");
const highlightStat = document.getElementById("highlightStat");
const autoHighlightToggle = document.getElementById("autoHighlightToggle");
const hlStyleMiniLabel = document.getElementById("hlStyleMiniLabel");
const vocabCountEl = document.getElementById("vocabCount");
const quickInput = document.getElementById("quickInput");
const quickBtn = document.getElementById("quickBtn");
const quickResult = document.getElementById("quickResult");

const pageEngineSeg = document.getElementById("pageEngineSeg");
const displayModeSeg = document.getElementById("displayModeSeg");
const triggerModeSeg = document.getElementById("triggerModeSeg");

let currentSettings = null;
let activeTab = null;
let currentHostname = "";

function openOptionsHash(hash) {
  const url = chrome.runtime.getURL(`options.html${hash}`);
  chrome.tabs.create({ url });
  window.close();
}

function setSegActive(container, attrName, value) {
  container.querySelectorAll("button").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset[attrName] === value);
  });
}

function setInternalPageMode(isInternal) {
  siteSwitchWrap.style.display = isInternal ? "none" : "inline-block";
  hostPill.classList.toggle("readonly", isInternal);
  if (isInternal) {
    hostLabel.textContent = "非网页标签";
    bilingualBtn.disabled = true;
    bilingualBtnText.textContent = "当前页不支持整页双语";
    quickInput.focus();
  }
}

function renderSettingsUI() {
  if (!currentSettings) return;
  const providerId = currentSettings.activeProvider || "deepseek";
  const preset = PROVIDER_PRESETS[providerId] || PROVIDER_PRESETS.deepseek;
  const hasKey = Boolean((currentSettings.providers?.[providerId]?.apiKey || "").trim());

  activeAiLabel.textContent = preset.label;
  keyDot.classList.toggle("ok", hasKey);
  keyStatusText.textContent = hasKey ? "本地密钥已就绪" : "点击配置本地 Key";

  setSegActive(pageEngineSeg, "engine", currentSettings.pageTranslateEngine || "google_fast");
  setSegActive(displayModeSeg, "display", currentSettings.bilingualDisplay || "dual");
  setSegActive(triggerModeSeg, "trigger", currentSettings.triggerMode || "icon");

  const mac = isMacPlatform();
  const sc = mergeShortcuts(currentSettings.shortcuts, currentSettings.altClickLookup);
  const holdSym = formatModifierName(sc.holdModifier, mac, true);
  bilingualKeycap.textContent = formatShortcut(sc.toggleBilingual, { mac, compact: true });
  selShortcutMiniLabel.textContent = formatShortcut(sc.selectionLookup, { mac, compact: true });
  altOnlySegBtn.textContent = `仅 ${holdSym}触发`;
  holdModMiniHint.textContent = `按住 ${holdSym} 点词/划词`;

  const HL_LABELS = {
    gloss: "右侧注解",
    color: "高亮",
    opacity: "透明度",
    underline: "下划线",
    bold: "粗体"
  };
  hlStyleMiniLabel.textContent =
    HL_LABELS[normalizeHighlightStyle(currentSettings.highlightStyle)] || "高亮";
  autoHighlightToggle.checked = Boolean(currentSettings.autoHighlightVocab);

  if (currentHostname) {
    const disabled = (currentSettings.disabledDomains || []).some(
      (d) => d.toLowerCase() === currentHostname.toLowerCase()
    );
    siteEnableToggle.checked = !disabled;
  }
}

async function syncPageStatus() {
  if (!activeTab?.id || !currentHostname) {
    setInternalPageMode(true);
    return;
  }
  try {
    const resp = await chrome.tabs.sendMessage(activeTab.id, { type: "WREN_GET_PAGE_STATUS" });
    if (resp?.ok && resp.data) {
      setInternalPageMode(false);
      const st = resp.data;
      currentHostname = st.hostname || currentHostname;
      hostLabel.textContent = currentHostname;
      highlightStat.textContent =
        st.highlightedWordCount > 0
          ? `本页命中 ${st.highlightedWordCount} 词 · ${st.highlightedHitCount} 处`
          : "本页命中 0 词";
      bilingualBtn.disabled = false;
      bilingualBtn.classList.toggle("active", Boolean(st.bilingualActive));
      bilingualBtnText.textContent = st.bilingualActive
        ? `恢复原文 (${st.bilingualCompleted}/${st.bilingualTotal})`
        : "开启本页双语对照";
    }
  } catch {
    // Web page opened before extension reload
    hostLabel.textContent = currentHostname;
    bilingualBtnText.textContent = "刷新当前网页后生效";
    bilingualBtn.disabled = true;
  }
}

pageEngineSeg.querySelectorAll("button").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const engine = btn.dataset.engine;
    const patch = { pageTranslateEngine: engine };
    if (engine === "deepseek" || engine === "openai") {
      patch.activeProvider = engine;
    }
    currentSettings = await saveSettings(patch);
    renderSettingsUI();
  });
});

displayModeSeg.querySelectorAll("button").forEach((btn) => {
  btn.addEventListener("click", async () => {
    currentSettings = await saveSettings({ bilingualDisplay: btn.dataset.display });
    renderSettingsUI();
  });
});

triggerModeSeg.querySelectorAll("button").forEach((btn) => {
  btn.addEventListener("click", async () => {
    currentSettings = await saveSettings({ triggerMode: btn.dataset.trigger });
    renderSettingsUI();
  });
});

document.getElementById("openPrefsBtn").addEventListener("click", () => openOptionsHash("#prefs"));
document.getElementById("openShortcutsBtn").addEventListener("click", () => openOptionsHash("#shortcuts"));
document.getElementById("openHlStyleBtn").addEventListener("click", () => openOptionsHash("#highlight"));
document.getElementById("openApiBtn").addEventListener("click", () => openOptionsHash("#api"));
document.getElementById("openVocabBtn").addEventListener("click", () => openOptionsHash("#vocab"));

bilingualBtn.addEventListener("click", async () => {
  if (!activeTab?.id || bilingualBtn.disabled) return;
  try {
    await chrome.tabs.sendMessage(activeTab.id, { type: "WREN_CMD_TOGGLE_BILINGUAL" });
    await syncPageStatus();
  } catch {
    // Ignore on restricted pages
  }
});

siteEnableToggle.addEventListener("change", async () => {
  if (!currentHostname || !currentSettings) return;
  const list = new Set((currentSettings.disabledDomains || []).map((d) => d.toLowerCase()));
  if (siteEnableToggle.checked) list.delete(currentHostname.toLowerCase());
  else list.add(currentHostname.toLowerCase());
  currentSettings = await saveSettings({ disabledDomains: [...list] });
  renderSettingsUI();
});

autoHighlightToggle.addEventListener("change", async () => {
  currentSettings = await saveSettings({ autoHighlightVocab: autoHighlightToggle.checked });
});

async function runQuickLookup() {
  const raw = quickInput.value.trim();
  if (!raw) return;
  const cls = classifySelection(raw);
  quickResult.style.display = "block";
  quickResult.textContent = "查询中…";

  if (cls.kind === "word" || cls.kind === "phrase") {
    const resp = await chrome.runtime.sendMessage({
      type: "WREN_QUICK_WORD",
      payload: { word: cls.text }
    });
    if (!resp?.ok) {
      quickResult.textContent = resp?.error || "查询失败";
      return;
    }
    const d = resp.data;
    const summaryMeaning = (d.defs || []).map((x) => `${x.pos} ${x.meaning}`).join("  ");
    quickResult.innerHTML = "";

    const headRow = document.createElement("div");
    headRow.style.cssText =
      "display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;";
    const leftTitle = document.createElement("div");
    const strong = document.createElement("strong");
    strong.style.fontSize = "15px";
    strong.textContent = d.word;
    const ipa = document.createElement("span");
    ipa.style.cssText = "color:var(--muted);font-size:11.5px;margin-left:6px;";
    ipa.textContent = d.usPhonetic || "";
    leftTitle.append(strong, ipa);

    const saveBtn = document.createElement("button");
    saveBtn.className = "enter-btn";
    saveBtn.textContent = "♡ 收藏";
    saveBtn.addEventListener("click", async () => {
      await upsertVocabEntry({
        word: d.word,
        lemma: d.lemma,
        phonetic: d.usPhonetic,
        pos: d.defs?.[0]?.pos || "",
        contextMeaning: summaryMeaning,
        coreMeanings: (d.defs || []).map((x) => `${x.pos} ${x.meaning}`)
      });
      const vocab = await loadVocab();
      vocabCountEl.textContent = String(vocab.length);
      saveBtn.textContent = "♥ 已收藏";
      saveBtn.disabled = true;
    });
    headRow.append(leftTitle, saveBtn);
    quickResult.appendChild(headRow);

    if (d.defs?.length) {
      for (const def of d.defs.slice(0, 3)) {
        const line = document.createElement("div");
        line.style.marginTop = "4px";
        const tag = document.createElement("span");
        tag.className = "pos-tag";
        tag.textContent = def.pos || "释义";
        const txt = document.createElement("span");
        txt.textContent = def.meaning;
        line.append(tag, txt);
        quickResult.appendChild(line);
      }
    } else {
      const empty = document.createElement("div");
      empty.textContent = "未查到简明词义";
      quickResult.appendChild(empty);
    }
  } else {
    const resp = await chrome.runtime.sendMessage({
      type: "WREN_QUICK_SENTENCE",
      payload: { text: cls.text }
    });
    quickResult.textContent = resp?.ok ? resp.data.translation : resp?.error || "翻译失败";
  }
}

quickBtn.addEventListener("click", runQuickLookup);
quickInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") runQuickLookup();
});

(async () => {
  const [settings, vocab, tabs] = await Promise.all([
    loadSettings(),
    loadVocab(),
    chrome.tabs.query({ active: true, currentWindow: true })
  ]);
  currentSettings = settings;
  vocabCountEl.textContent = String(vocab.length);
  activeTab = tabs?.[0] || null;
  if (activeTab?.url) {
    try {
      const u = new URL(activeTab.url);
      if (u.protocol === "http:" || u.protocol === "https:") {
        currentHostname = u.hostname;
        hostLabel.textContent = currentHostname;
      }
    } catch {}
  }
  renderSettingsUI();
  await syncPageStatus();
})();
