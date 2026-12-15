import {
  DEFAULT_HIGHLIGHT_COLOR,
  hexToRgb,
  normalizeHexColor,
  normalizeHighlightStyle
} from "./shared/defaults.js";
import {
  DEFAULT_SHORTCUTS,
  MODIFIER_KEYS,
  eventKeyToComboBinding,
  findShortcutConflict,
  formatModifierName,
  formatShortcut,
  isMacPlatform,
  mergeShortcuts
} from "./shared/shortcuts.js";
import {
  exportVocabToAnkiTsv,
  exportVocabToMarkdown,
  loadSettings,
  loadVocab,
  removeVocabEntry,
  saveSettings,
  saveVocabList,
  upsertVocabEntry
} from "./shared/storage.js";
import { normalizeWord } from "./shared/text.js";

let settings = null;
let vocab = [];
let viewingProvider = "deepseek";
let flashcardMode = false;
let flashcardIndex = 0;
let flashcardRevealed = false;

const VALID_TABS = new Set(["api", "highlight", "shortcuts", "prefs", "vocab"]);

const toastEl = document.getElementById("toast");
let toastTimer = null;
function showToast(text) {
  toastEl.textContent = text;
  toastEl.style.display = "block";
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.style.display = "none";
  }, 2200);
}

function switchTab(tabId) {
  const target = VALID_TABS.has(tabId) ? tabId : "api";
  document.querySelectorAll(".nav-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === target);
  });
  document.querySelectorAll(".panel").forEach((p) => {
    p.classList.toggle("active", p.id === `panel-${target}`);
  });
  history.replaceState(null, "", `#${target}`);
}

document.querySelectorAll(".nav-btn").forEach((btn) => {
  btn.addEventListener("click", () => switchTab(btn.dataset.tab));
});

function setSegValue(segId, attrName, activeVal) {
  const seg = document.getElementById(segId);
  if (!seg) return;
  seg.querySelectorAll("button").forEach((b) => {
    b.classList.toggle("active", b.dataset[attrName] === activeVal);
  });
}

// --- Password Visibility ---
document.querySelectorAll("[data-toggle-vis]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const input = document.getElementById(btn.dataset.toggleVis);
    if (!input) return;
    input.type = input.type === "password" ? "text" : "password";
  });
});

// --- Model Preset Chips ---
function syncModelChips() {
  const dsVal = document.getElementById("dsModel").value.trim();
  const oaVal = document.getElementById("oaModel").value.trim();
  document.querySelectorAll('[data-fill-target="dsModel"]').forEach((c) => {
    c.classList.toggle("active", c.dataset.fillVal === dsVal);
  });
  document.querySelectorAll('[data-fill-target="oaModel"]').forEach((c) => {
    c.classList.toggle("active", c.dataset.fillVal === oaVal);
  });
}

document.querySelectorAll("[data-fill-target]").forEach((chip) => {
  chip.addEventListener("click", async () => {
    const targetId = chip.dataset.fillTarget;
    const input = document.getElementById(targetId);
    if (!input) return;
    input.value = chip.dataset.fillVal;
    syncModelChips();
    const providerId = targetId === "dsModel" ? "deepseek" : "openai";
    const cfg = readProviderInputs(providerId);
    settings = await saveSettings({ providers: { [providerId]: cfg } });
    showToast(`模型已设为 ${chip.dataset.fillVal}`);
  });
});

document.getElementById("dsModel").addEventListener("input", syncModelChips);
document.getElementById("oaModel").addEventListener("input", syncModelChips);

// --- Panel 1: Translation & AI Engines ---
function setViewingProvider(providerId) {
  viewingProvider = providerId === "openai" ? "openai" : "deepseek";
  document.getElementById("tabViewDeepseek").classList.toggle("viewing", viewingProvider === "deepseek");
  document.getElementById("tabViewOpenai").classList.toggle("viewing", viewingProvider === "openai");
  document.getElementById("pane-deepseek").classList.toggle("viewing", viewingProvider === "deepseek");
  document.getElementById("pane-openai").classList.toggle("viewing", viewingProvider === "openai");

  const isDefaultAi = (settings?.activeProvider || "deepseek") === viewingProvider;
  const tag = document.getElementById("providerActiveTag");
  tag.textContent = isDefaultAi
    ? `当前查词 AI 默认引擎`
    : `备用引擎（可在上方切换为默认）`;
  tag.style.opacity = isDefaultAi ? "1" : "0.65";
}

document.querySelectorAll("[data-view-provider]").forEach((tab) => {
  tab.addEventListener("click", () => setViewingProvider(tab.dataset.viewProvider));
});

function renderApiPanel() {
  if (!settings) return;
  const activeAi = settings.activeProvider || "deepseek";
  const pageEngine = settings.pageTranslateEngine || "google_fast";

  setSegValue("optPageEngineSeg", "pageEngine", pageEngine);
  setSegValue("optCardAiSeg", "cardAi", activeAi);

  const dsHasKey = Boolean((settings.providers.deepseek.apiKey || "").trim());
  const oaHasKey = Boolean((settings.providers.openai.apiKey || "").trim());
  document.getElementById("dotDeepseek").classList.toggle("ready", dsHasKey);
  document.getElementById("dotOpenai").classList.toggle("ready", oaHasKey);

  document.getElementById("dsKey").value = settings.providers.deepseek.apiKey || "";
  document.getElementById("dsBaseUrl").value =
    settings.providers.deepseek.baseUrl || "https://api.deepseek.com";
  document.getElementById("dsModel").value =
    settings.providers.deepseek.model || "deepseek-chat";

  document.getElementById("oaKey").value = settings.providers.openai.apiKey || "";
  document.getElementById("oaBaseUrl").value =
    settings.providers.openai.baseUrl || "https://api.openai.com/v1";
  document.getElementById("oaModel").value =
    settings.providers.openai.model || "gpt-4o-mini";

  syncModelChips();
  setViewingProvider(viewingProvider);
}

document.querySelectorAll("#optPageEngineSeg button").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const val = btn.dataset.pageEngine;
    settings = await saveSettings({ pageTranslateEngine: val });
    if (val === "deepseek" || val === "openai") {
      viewingProvider = val;
    }
    renderApiPanel();
    showToast("全文双语引擎已更新");
  });
});

document.querySelectorAll("#optCardAiSeg button").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const val = btn.dataset.cardAi;
    viewingProvider = val;
    settings = await saveSettings({ activeProvider: val });
    renderApiPanel();
    showToast(`查词卡 AI 引擎已切为 ${val === "openai" ? "OpenAI" : "DeepSeek"}`);
  });
});

function readProviderInputs(providerId) {
  if (providerId === "deepseek") {
    return {
      apiKey: document.getElementById("dsKey").value.trim(),
      baseUrl: document.getElementById("dsBaseUrl").value.trim() || "https://api.deepseek.com",
      model: document.getElementById("dsModel").value.trim() || "deepseek-chat"
    };
  }
  return {
    apiKey: document.getElementById("oaKey").value.trim(),
    baseUrl: document.getElementById("oaBaseUrl").value.trim() || "https://api.openai.com/v1",
    model: document.getElementById("oaModel").value.trim() || "gpt-4o-mini"
  };
}

document.getElementById("saveDsBtn").addEventListener("click", async () => {
  const cfg = readProviderInputs("deepseek");
  settings = await saveSettings({ providers: { deepseek: cfg } });
  renderApiPanel();
  showToast("DeepSeek 本地配置已保存");
});

document.getElementById("saveOaBtn").addEventListener("click", async () => {
  const cfg = readProviderInputs("openai");
  settings = await saveSettings({ providers: { openai: cfg } });
  renderApiPanel();
  showToast("OpenAI 本地配置已保存");
});

async function testProviderConnection(providerId, statusElId) {
  const statusEl = document.getElementById(statusElId);
  const cfg = readProviderInputs(providerId);
  settings = await saveSettings({ providers: { [providerId]: cfg } });
  renderApiPanel();

  statusEl.className = "status-pill";
  statusEl.textContent = "正在直连测试…";

  const resp = await chrome.runtime.sendMessage({
    type: "WREN_TEST_PROVIDER",
    payload: { providerId, providerConfig: cfg }
  });

  if (resp?.ok && resp.data) {
    statusEl.className = "status-pill ok";
    statusEl.textContent = `✓ 连通正常 · ${resp.data.model} · ${resp.data.latencyMs} ms`;
  } else {
    statusEl.className = "status-pill err";
    statusEl.textContent = `✕ ${resp?.error || "连接失败"}`;
  }
}

document.getElementById("testDsBtn").addEventListener("click", () => {
  testProviderConnection("deepseek", "dsStatus");
});
document.getElementById("testOaBtn").addEventListener("click", () => {
  testProviderConnection("openai", "oaStatus");
});

// --- Panel 2 & 3: Highlight Studio & Reading Preferences ---
function applyHighlightPreview(el, mode, hexColor) {
  if (!el) return;
  const { r, g, b } = hexToRgb(hexColor);
  const rgb = `${r}, ${g}, ${b}`;
  el.removeAttribute("style");
  el.innerHTML = "important";

  if (mode === "color") {
    el.style.color = `rgb(${rgb})`;
    el.style.fontWeight = "500";
  } else if (mode === "opacity") {
    el.style.backgroundColor = `rgba(${rgb}, 0.24)`;
    el.style.padding = "1px 4px";
    el.style.borderRadius = "4px";
  } else if (mode === "underline") {
    el.style.textDecoration = `underline solid rgb(${rgb}) 2px`;
    el.style.textDecorationSkipInk = "none";
    el.style.textUnderlineOffset = "3.5px";
  } else if (mode === "bold") {
    el.style.fontWeight = "750";
    el.style.color = `rgb(${rgb})`;
  } else if (mode === "gloss") {
    el.style.color = `rgb(${rgb})`;
    const note = document.createElement("span");
    note.textContent = "重要的";
    note.style.cssText = `display:inline-block;font-size:0.78em;line-height:1.35;font-weight:500;color:rgb(${rgb});background:rgba(${rgb},0.15);padding:0 6.5px;margin:0 2px 0 4px;border-radius:999px;`;
    el.appendChild(note);
  }
}

function syncSwatchCards() {
  const hl = normalizeHighlightStyle(settings?.highlightStyle);
  const color = normalizeHexColor(settings?.highlightColor || DEFAULT_HIGHLIGHT_COLOR);
  const bi = settings?.bilingualStyle || "bar";

  document.getElementById("prefHighlightStyle").value = hl;
  document.getElementById("prefHighlightColor").value = color;
  document.getElementById("hlColorPill").style.background = color;
  document.getElementById("hlColorHexLabel").textContent = color;
  document.getElementById("prefBilingualStyle").value = bi;

  document.querySelectorAll("#hlSwatchGroup .hl-radio-item").forEach((c) => {
    c.classList.toggle("active", c.dataset.hlStyle === hl);
  });
  document.querySelectorAll("#biSwatchGroup .swatch-card").forEach((c) => {
    c.classList.toggle("active", c.dataset.biStyle === bi);
  });

  applyHighlightPreview(document.getElementById("hlPreviewLight"), hl, color);
  applyHighlightPreview(document.getElementById("hlPreviewDark"), hl, color);
}

function renderPrefsPanel() {
  if (!settings) return;
  const sc = mergeShortcuts(settings.shortcuts, settings.altClickLookup);
  document.getElementById("prefAutoHighlight").checked = Boolean(settings.autoHighlightVocab);
  document.getElementById("prefAutoExpandAi").checked = Boolean(settings.autoExpandAiInCard);
  document.getElementById("prefAltClick").checked = Boolean(sc.holdClickLookup);
  document.getElementById("prefFloatingPill").checked = Boolean(settings.floatingPagePill);
  document.getElementById("prefDictPhonetic").checked = Boolean(settings.dictionaryPhonetic);

  setSegValue("optTriggerSeg", "optTrigger", settings.triggerMode || "icon");
  setSegValue("optLangSeg", "optLang", settings.targetLang || "简体中文");
  setSegValue("optDisplaySeg", "optDisplay", settings.bilingualDisplay || "dual");

  syncSwatchCards();
  renderShortcutsPanel();
}

// --- Shortcuts Studio & Interactive Key Recorder ---
let recordingKey = null;
let recModState = { key: "", downAt: 0, interrupted: false, pendingTapTimer: null };

function renderShortcutsPanel() {
  if (!settings) return;
  const mac = isMacPlatform();
  const sc = mergeShortcuts(settings.shortcuts, settings.altClickLookup);

  document.getElementById("holdModAltBtn").textContent = formatModifierName("Alt", mac, false);
  document.getElementById("holdModCtrlBtn").textContent = formatModifierName("Control", mac, false);
  document.getElementById("holdModShiftBtn").textContent = formatModifierName("Shift", mac, false);
  document.getElementById("holdModMetaBtn").textContent = formatModifierName("Meta", mac, false);

  setSegValue("scHoldModSeg", "holdMod", sc.holdModifier);
  document.getElementById("scHoldDragToggle").checked = Boolean(sc.holdDragForceLookup);
  document.getElementById("scHoldClickToggle").checked = Boolean(sc.holdClickLookup);
  document.getElementById("scHoldHoverToggle").checked = Boolean(sc.holdHoverLookup);
  document.getElementById("scCardQuickKeysToggle").checked = Boolean(sc.cardQuickKeys);

  const bindButtons = [
    ["recSelectionLookup", "selectionLookup"],
    ["recToggleBilingual", "toggleBilingual"],
    ["recInputSilent", "inputSilentTranslate"]
  ];
  for (const [btnId, key] of bindButtons) {
    const btn = document.getElementById(btnId);
    if (!btn) continue;
    const isRec = recordingKey === key;
    btn.classList.toggle("recording", isRec);
    btn.classList.toggle("disabled-key", !isRec && sc[key]?.kind === "none");
    btn.textContent = isRec
      ? "请按键 (单按/双击/组合键)…"
      : formatShortcut(sc[key], { mac, compact: false });
  }

  // Update sidebar quick summary badges
  const holdSym = formatModifierName(sc.holdModifier, mac, true);
  const holdActs = [
    sc.holdClickLookup ? "单击" : "",
    sc.holdDragForceLookup ? "划词" : "",
    sc.holdHoverLookup ? "悬停" : ""
  ].filter(Boolean);
  document.getElementById("sideScHold").textContent =
    holdActs.length > 0 ? `${holdSym} + ${holdActs.join("/")}` : "已关闭";
  document.getElementById("sideScSelect").textContent = formatShortcut(sc.selectionLookup, { mac, compact: true });
  document.getElementById("sideScBilingual").textContent = formatShortcut(sc.toggleBilingual, { mac, compact: true });
  document.getElementById("sideScInput").textContent = formatShortcut(sc.inputSilentTranslate, { mac, compact: true });
}

async function commitShortcutBinding(targetKey, newBinding) {
  const sc = mergeShortcuts(settings?.shortcuts, settings?.altClickLookup);
  // Allow selectionLookup & inputSilentTranslate to share a key ONLY if one is tap and the other is double_tap,
  // or even same key because one runs in read-only text and one runs in editable inputs; warn on true collisions
  const conflict = findShortcutConflict(sc, targetKey, newBinding);
  const readVsInputPair =
    (targetKey === "selectionLookup" && conflict === "输入框静默替换翻译") ||
    (targetKey === "inputSilentTranslate" && conflict === "选词后按键查词");
  if (conflict && !readVsInputPair) {
    showToast(`与「${conflict}」快捷键冲突，请换一个按键`);
    recordingKey = null;
    renderShortcutsPanel();
    return;
  }

  recordingKey = null;
  settings = await saveSettings({
    shortcuts: { [targetKey]: newBinding }
  });
  renderPrefsPanel();
  showToast(`快捷键已设为 ${formatShortcut(newBinding)}`);
}

document.querySelectorAll("[data-rec-key]").forEach((btn) => {
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    const key = btn.dataset.recKey;
    if (recModState.pendingTapTimer) {
      clearTimeout(recModState.pendingTapTimer);
      recModState.pendingTapTimer = null;
    }
    recordingKey = recordingKey === key ? null : key;
    renderShortcutsPanel();
  });
});

document.querySelectorAll("[data-clear-sc]").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const key = btn.dataset.clearSc;
    recordingKey = null;
    settings = await saveSettings({
      shortcuts: { [key]: { kind: "none" } }
    });
    renderPrefsPanel();
    showToast("已关闭该快捷键");
  });
});

document.querySelectorAll("#scHoldModSeg button").forEach((btn) => {
  btn.addEventListener("click", async () => {
    settings = await saveSettings({
      shortcuts: { holdModifier: btn.dataset.holdMod }
    });
    renderPrefsPanel();
    showToast(`修饰键已切换为 ${formatModifierName(btn.dataset.holdMod)}`);
  });
});

function bindShortcutToggle(elId, scKey) {
  const el = document.getElementById(elId);
  el.addEventListener("change", async () => {
    const patch = { shortcuts: { [scKey]: el.checked } };
    if (scKey === "holdClickLookup") {
      patch.altClickLookup = el.checked;
    }
    settings = await saveSettings(patch);
    renderPrefsPanel();
    showToast("快捷键开关已更新");
  });
}

bindShortcutToggle("scHoldDragToggle", "holdDragForceLookup");
bindShortcutToggle("scHoldClickToggle", "holdClickLookup");
bindShortcutToggle("scHoldHoverToggle", "holdHoverLookup");
bindShortcutToggle("scCardQuickKeysToggle", "cardQuickKeys");

document.getElementById("resetAllShortcutsBtn").addEventListener("click", async () => {
  recordingKey = null;
  settings = await saveSettings({
    altClickLookup: true,
    shortcuts: { ...DEFAULT_SHORTCUTS }
  });
  renderPrefsPanel();
  showToast("已恢复全部默认快捷键");
});

window.addEventListener(
  "keydown",
  (e) => {
    if (!recordingKey) return;
    e.preventDefault();
    e.stopPropagation();

    if (e.key === "Escape") {
      if (recModState.pendingTapTimer) clearTimeout(recModState.pendingTapTimer);
      recModState.pendingTapTimer = null;
      recordingKey = null;
      renderShortcutsPanel();
      return;
    }

    // Combo shortcut (Modifier + normal key, e.g. Option+W, Option+P, Ctrl+T)
    if (!MODIFIER_KEYS.has(e.key)) {
      recModState.interrupted = true;
      if (recModState.pendingTapTimer) {
        clearTimeout(recModState.pendingTapTimer);
        recModState.pendingTapTimer = null;
      }
      const combo = eventKeyToComboBinding(e);
      if (!combo) {
        showToast("组合键请至少包含 ⌥ Option / ⌃ Ctrl / ⌘ Cmd 之一");
        return;
      }
      commitShortcutBinding(recordingKey, combo);
      return;
    }

    // Modifier key pressed during recording (for single-tap or double-tap!)
    if (!e.repeat) {
      recModState.key = e.key;
      recModState.downAt = Date.now();
      recModState.interrupted = false;
    }
  },
  true
);

window.addEventListener(
  "keyup",
  (e) => {
    if (!recordingKey || !MODIFIER_KEYS.has(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    if (recModState.interrupted || recModState.key !== e.key) return;
    if (Date.now() - recModState.downAt > 420) return;

    const mod = e.key;
    const target = recordingKey;

    // Second tap within 330ms -> commits `double_tap`!
    if (recModState.pendingTapTimer && recModState.pendingMod === mod) {
      clearTimeout(recModState.pendingTapTimer);
      recModState.pendingTapTimer = null;
      recModState.pendingMod = "";
      commitShortcutBinding(target, { kind: "double_tap", modifier: mod });
      return;
    }

    // First tap -> wait 330ms to distinguish single-tap vs double-tap
    recModState.pendingMod = mod;
    recModState.pendingTapTimer = setTimeout(() => {
      recModState.pendingTapTimer = null;
      recModState.pendingMod = "";
      if (recordingKey === target) {
        commitShortcutBinding(target, { kind: "tap", modifier: mod });
      }
    }, 330);
  },
  true
);

window.addEventListener("mousedown", (e) => {
  if (!recordingKey) return;
  if (!e.target?.closest?.("[data-rec-key]")) {
    recordingKey = null;
    renderShortcutsPanel();
  }
});

function bindCheckboxPref(id, key) {
  const el = document.getElementById(id);
  el.addEventListener("change", async () => {
    settings = await saveSettings({ [key]: el.checked });
    showToast("设置已同步");
  });
}

bindCheckboxPref("prefAutoHighlight", "autoHighlightVocab");
bindCheckboxPref("prefAutoExpandAi", "autoExpandAiInCard");
document.getElementById("prefAltClick").addEventListener("change", async (e) => {
  const checked = e.target.checked;
  settings = await saveSettings({
    altClickLookup: checked,
    shortcuts: { holdClickLookup: checked }
  });
  renderPrefsPanel();
  showToast("设置已同步");
});
bindCheckboxPref("prefFloatingPill", "floatingPagePill");
bindCheckboxPref("prefDictPhonetic", "dictionaryPhonetic");

document.querySelectorAll("#optTriggerSeg button").forEach((btn) => {
  btn.addEventListener("click", async () => {
    settings = await saveSettings({ triggerMode: btn.dataset.optTrigger });
    renderPrefsPanel();
    showToast("划词触发方式已更新");
  });
});

document.querySelectorAll("#optLangSeg button").forEach((btn) => {
  btn.addEventListener("click", async () => {
    settings = await saveSettings({ targetLang: btn.dataset.optLang });
    renderPrefsPanel();
    showToast(`目标语言已设为 ${btn.dataset.optLang}`);
  });
});

document.querySelectorAll("#optDisplaySeg button").forEach((btn) => {
  btn.addEventListener("click", async () => {
    settings = await saveSettings({ bilingualDisplay: btn.dataset.optDisplay });
    renderPrefsPanel();
    showToast("对照模式已更新");
  });
});

document.querySelectorAll("#hlSwatchGroup .hl-radio-item").forEach((card) => {
  card.addEventListener("click", async () => {
    settings = await saveSettings({ highlightStyle: card.dataset.hlStyle });
    syncSwatchCards();
    showToast("生词高亮样式已切换");
  });
});

document.getElementById("prefHighlightColor").addEventListener("input", async (e) => {
  const nextColor = normalizeHexColor(e.target.value);
  settings = await saveSettings({ highlightColor: nextColor });
  syncSwatchCards();
});

document.querySelectorAll("[data-preset-color]").forEach((dot) => {
  dot.addEventListener("click", async () => {
    const nextColor = normalizeHexColor(dot.dataset.presetColor);
    settings = await saveSettings({ highlightColor: nextColor });
    syncSwatchCards();
    showToast(`高亮颜色已设为 ${nextColor}`);
  });
});

document.getElementById("hlColorResetBtn").addEventListener("click", async () => {
  settings = await saveSettings({ highlightColor: DEFAULT_HIGHLIGHT_COLOR });
  syncSwatchCards();
  showToast("已恢复默认珊瑚橙 #F97352");
});

document.querySelectorAll("#biSwatchGroup .swatch-card").forEach((card) => {
  card.addEventListener("click", async () => {
    settings = await saveSettings({ bilingualStyle: card.dataset.biStyle });
    syncSwatchCards();
    showToast("双语排版样式已切换");
  });
});

// --- Panel 4: Vocabulary & Flashcards ---
function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function speakWord(word) {
  const clean = encodeURIComponent((word || "").trim());
  if (!clean) return;
  const audio = new Audio(`https://dict.youdao.com/dictvoice?audio=${clean}&type=2`);
  audio.play().catch(() => {
    if (!globalThis.speechSynthesis) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(word);
    u.lang = "en-US";
    speechSynthesis.speak(u);
  });
}

function blankWordInSentence(sentence, word) {
  if (!sentence || !word) return sentence || "";
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return sentence.replace(new RegExp(escaped, "ig"), "______");
}

function renderFlashcard() {
  const area = document.getElementById("flashcardArea");
  if (!flashcardMode) {
    area.style.display = "none";
    return;
  }
  area.style.display = "block";
  const learningPool = vocab.filter((v) => !v.mastered);
  if (learningPool.length === 0) {
    area.innerHTML = `<div class="flashcard-box">
      <strong style="font-size:15.5px;">当前没有待复习的高亮生词</strong>
      <p style="color:var(--muted);font-size:13px;margin:8px 0 0;">浏览英文网页时按住 Option/Alt 单击单词，点右上角 ♡ 收藏即可加入复习池。</p>
    </div>`;
    return;
  }

  if (flashcardIndex >= learningPool.length) flashcardIndex = 0;
  const item = learningPool[flashcardIndex];
  const cloze = blankWordInSentence(item.contextSentence, item.word);

  area.innerHTML = `
    <div class="flashcard-box">
      <div style="font-size:12px;color:var(--muted);margin-bottom:10px;">
        闪卡回想 ${flashcardIndex + 1} / ${learningPool.length} · 已复习 ${item.reviewCount || 0} 次 · Space 翻面 / 1 继续高亮 / 2 已掌握
      </div>
      <div style="font-size:29px;font-weight:780;letter-spacing:-0.02em;margin-bottom:6px;">
        ${escapeHtml(item.word)}
        <button class="btn" type="button" id="fcSpeakBtn" style="padding:3px 10px;font-size:12px;margin-left:8px;vertical-align:middle;border-radius:999px;">US 🔊</button>
      </div>
      ${item.phonetic ? `<div style="color:var(--muted);margin-bottom:12px;">${escapeHtml(item.phonetic)} ${escapeHtml(item.pos || "")}</div>` : ""}
      ${
        cloze
          ? `<div style="max-width:620px;margin:0 auto 18px;padding:12px 16px;background:var(--bg);border-radius:16px;font-size:13.6px;border:1px solid var(--border);">
              ${escapeHtml(flashcardRevealed ? item.contextSentence : cloze)}
            </div>`
          : ""
      }
      ${
        !flashcardRevealed
          ? `<button class="btn btn-primary" type="button" id="fcRevealBtn">显示词义与原句译文 (Space)</button>`
          : `
            <div style="max-width:620px;margin:0 auto 20px;">
              <div style="font-size:18.5px;font-weight:750;color:var(--pos-text);margin-bottom:6px;">
                ${escapeHtml(item.contextMeaning)}
              </div>
              ${item.contextTranslation ? `<div style="color:var(--muted);font-size:13px;">${escapeHtml(item.contextTranslation)}</div>` : ""}
            </div>
            <div style="display:flex;justify-content:center;gap:10px;flex-wrap:wrap;">
              <button class="btn" type="button" id="fcKeepBtn">1 · 继续网页高亮</button>
              <button class="btn btn-primary" type="button" id="fcMasterBtn">2 · 已掌握（移出高亮）</button>
            </div>
          `
      }
    </div>
  `;

  document.getElementById("fcSpeakBtn")?.addEventListener("click", () => speakWord(item.word));
  document.getElementById("fcRevealBtn")?.addEventListener("click", () => {
    flashcardRevealed = true;
    renderFlashcard();
  });
  document.getElementById("fcKeepBtn")?.addEventListener("click", async () => {
    const res = await upsertVocabEntry({
      ...item,
      reviewCount: (item.reviewCount || 0) + 1,
      lastReviewedAt: Date.now(),
      mastered: false
    });
    vocab = res.list;
    flashcardIndex = (flashcardIndex + 1) % Math.max(1, vocab.filter((v) => !v.mastered).length);
    flashcardRevealed = false;
    renderVocabPanel();
  });
  document.getElementById("fcMasterBtn")?.addEventListener("click", async () => {
    const res = await upsertVocabEntry({
      ...item,
      reviewCount: (item.reviewCount || 0) + 1,
      lastReviewedAt: Date.now(),
      mastered: true
    });
    vocab = res.list;
    flashcardRevealed = false;
    renderVocabPanel();
  });
}

window.addEventListener("keydown", (e) => {
  if (!flashcardMode) return;
  if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
  if (e.code === "Space") {
    e.preventDefault();
    document.getElementById("fcRevealBtn")?.click();
  } else if (e.key === "1" && flashcardRevealed) {
    document.getElementById("fcKeepBtn")?.click();
  } else if (e.key === "2" && flashcardRevealed) {
    document.getElementById("fcMasterBtn")?.click();
  }
});

function renderVocabPanel() {
  const total = vocab.length;
  const mastered = vocab.filter((v) => v.mastered).length;
  const active = total - mastered;

  document.getElementById("navVocabBadge").textContent = String(total);
  document.getElementById("statTotal").textContent = String(total);
  document.getElementById("statActive").textContent = String(active);
  document.getElementById("statMastered").textContent = String(mastered);

  renderFlashcard();

  const q = document.getElementById("vocabSearch").value.trim().toLowerCase();
  const filter = document.getElementById("vocabFilter").value;

  const filtered = vocab.filter((item) => {
    if (filter === "learning" && item.mastered) return false;
    if (filter === "mastered" && !item.mastered) return false;
    if (!q) return true;
    return (
      (item.word || "").toLowerCase().includes(q) ||
      (item.lemma || "").toLowerCase().includes(q) ||
      (item.contextMeaning || "").toLowerCase().includes(q) ||
      (item.contextSentence || "").toLowerCase().includes(q)
    );
  });

  const container = document.getElementById("vocabListContainer");
  if (filtered.length === 0) {
    container.innerHTML = `<div class="card" style="text-align:center;color:var(--muted);padding:34px 24px;">
      ${
        total === 0
          ? "生词本还是空的。在英文网页按住 Option / Alt 单击陌生单词，点击右上角 ♡ 即可收藏并跨网页自动高亮。"
          : "没有匹配当前筛选条件的词条。"
      }
    </div>`;
    return;
  }

  container.innerHTML = filtered
    .map((item) => {
      const showLemma = item.lemma && item.lemma !== item.word.toLowerCase();
      return `
        <div class="vocab-item" data-id="${escapeHtml(item.id)}">
          <div style="flex:1;">
            <div style="display:flex;align-items:center;flex-wrap:wrap;gap:4px;">
              <span class="vocab-word">${escapeHtml(item.word)}</span>
              ${showLemma ? `<span class="vocab-meta">原形 ${escapeHtml(item.lemma)}</span>` : ""}
              ${item.phonetic ? `<span class="vocab-meta">${escapeHtml(item.phonetic)}</span>` : ""}
              <button class="btn" type="button" data-speak="${escapeHtml(item.word)}" style="padding:2px 9px;font-size:11.3px;margin-left:6px;border-radius:999px;">US 🔊</button>
            </div>
            <div style="margin-top:6px;font-size:14.2px;font-weight:600;">
              ${item.pos ? `<span class="pos-pill">${escapeHtml(item.pos)}</span>` : ""}
              <span>${escapeHtml(item.contextMeaning || "—")}</span>
            </div>
            ${
              item.contextSentence
                ? `<div class="vocab-ctx">
                    <div style="color:var(--text);">${escapeHtml(item.contextSentence)}</div>
                    ${item.contextTranslation ? `<div style="margin-top:3px;">${escapeHtml(item.contextTranslation)}</div>` : ""}
                  </div>`
                : ""
            }
            ${
              item.sourceUrl
                ? `<div style="margin-top:6px;font-size:11.5px;">
                    <a href="${escapeHtml(item.sourceUrl)}" target="_blank" rel="noreferrer" style="color:var(--muted);text-decoration:none;">
                      ↗ ${escapeHtml(item.sourceTitle || item.sourceUrl)}
                    </a>
                  </div>`
                : ""
            }
          </div>
          <div style="display:flex;flex-direction:column;gap:6px;align-items:flex-end;">
            <button class="btn" type="button" data-toggle-master="${escapeHtml(item.id)}" style="font-size:12px;">
              ${item.mastered ? "恢复高亮" : "✓ 已掌握"}
            </button>
            <button class="btn btn-danger" type="button" data-delete="${escapeHtml(item.id)}" style="font-size:12px;">
              移除
            </button>
          </div>
        </div>
      `;
    })
    .join("");

  container.querySelectorAll("[data-speak]").forEach((btn) => {
    btn.addEventListener("click", () => speakWord(btn.dataset.speak));
  });
  container.querySelectorAll("[data-toggle-master]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const target = vocab.find((v) => v.id === btn.dataset.toggleMaster);
      if (!target) return;
      const res = await upsertVocabEntry({ ...target, mastered: !target.mastered });
      vocab = res.list;
      renderVocabPanel();
    });
  });
  container.querySelectorAll("[data-delete]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      vocab = await removeVocabEntry(btn.dataset.delete);
      renderVocabPanel();
      showToast("已移除该词条");
    });
  });
}

document.getElementById("vocabSearch").addEventListener("input", renderVocabPanel);

document.querySelectorAll("#vocabFilterSeg button").forEach((btn) => {
  btn.addEventListener("click", () => {
    const val = btn.dataset.vfilter;
    document.getElementById("vocabFilter").value = val;
    setSegValue("vocabFilterSeg", "vfilter", val);
    renderVocabPanel();
  });
});

document.getElementById("toggleFlashcardBtn").addEventListener("click", () => {
  flashcardMode = !flashcardMode;
  flashcardRevealed = false;
  renderFlashcard();
});

document.getElementById("addManualWordBtn").addEventListener("click", () => {
  const box = document.getElementById("manualAddBox");
  box.style.display = box.style.display === "none" ? "block" : "none";
});

document.getElementById("confirmManualAddBtn").addEventListener("click", async () => {
  const word = document.getElementById("manualWord").value.trim();
  const meaning = document.getElementById("manualMeaning").value.trim();
  const sentence = document.getElementById("manualSentence").value.trim();
  if (!word || !normalizeWord(word)) {
    showToast("请输入有效的英文单词");
    return;
  }
  const res = await upsertVocabEntry({
    word,
    lemma: normalizeWord(word),
    contextMeaning: meaning || "手动添加",
    contextSentence: sentence
  });
  vocab = res.list;
  document.getElementById("manualWord").value = "";
  document.getElementById("manualMeaning").value = "";
  document.getElementById("manualSentence").value = "";
  renderVocabPanel();
  showToast(`已添加「${word}」`);
});

function downloadTextFile(filename, content, mime = "text/plain;charset=utf-8") {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

document.getElementById("exportMdBtn").addEventListener("click", () => {
  downloadTextFile(
    `wren-vocab-${new Date().toISOString().slice(0, 10)}.md`,
    exportVocabToMarkdown(vocab),
    "text/markdown;charset=utf-8"
  );
});

document.getElementById("exportAnkiBtn").addEventListener("click", () => {
  downloadTextFile(
    `wren-anki-${new Date().toISOString().slice(0, 10)}.tsv`,
    exportVocabToAnkiTsv(vocab),
    "text/tab-separated-values;charset=utf-8"
  );
});

document.getElementById("exportJsonBtn").addEventListener("click", () => {
  downloadTextFile(
    `wren-vocab-backup-${new Date().toISOString().slice(0, 10)}.json`,
    JSON.stringify({ version: "0.0.12", exportedAt: new Date().toISOString(), vocab }, null, 2),
    "application/json;charset=utf-8"
  );
});

document.getElementById("importJsonInput").addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const incoming = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.vocab)
        ? parsed.vocab
        : null;
    if (!incoming) throw new Error("文件格式不是有效的 Wren 生词本 JSON");

    const byKey = new Map(vocab.map((v) => [normalizeWord(v.lemma || v.word), v]));
    let added = 0;
    for (const item of incoming) {
      const k = normalizeWord(item?.lemma || item?.word);
      if (!k) continue;
      if (!byKey.has(k)) {
        byKey.set(k, {
          ...item,
          id: item.id || `${k}-${Date.now()}-${added}`,
          word: item.word,
          lemma: k
        });
        added += 1;
      }
    }
    vocab = await saveVocabList([...byKey.values()]);
    renderVocabPanel();
    showToast(`成功合并导入 ${added} 个新词（共 ${vocab.length} 词）`);
  } catch (err) {
    showToast(`导入失败：${err.message}`);
  } finally {
    e.target.value = "";
  }
});

chrome.storage.onChanged.addListener(async (_changes, area) => {
  if (area !== "local") return;
  [settings, vocab] = await Promise.all([loadSettings(), loadVocab()]);
  renderApiPanel();
  renderPrefsPanel();
  renderVocabPanel();
});

(async () => {
  [settings, vocab] = await Promise.all([loadSettings(), loadVocab()]);
  viewingProvider = settings.activeProvider || "deepseek";
  renderApiPanel();
  renderVocabPanel();
  renderPrefsPanel();

  const hash = (location.hash || "").replace("#", "");
  if (VALID_TABS.has(hash)) {
    switchTab(hash);
  }
})();
