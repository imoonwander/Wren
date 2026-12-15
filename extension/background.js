import { PAGE_TRANSLATE_ENGINES, PROVIDER_PRESETS } from "./shared/defaults.js";
import {
  fetchGoogleFastTranslate,
  fetchYoudaoQuickDict
} from "./shared/fast_dict.js";
import {
  buildBatchParagraphMessages,
  buildSentenceLookupMessages,
  buildWordLookupMessages,
  callChatCompletion,
  extractJsonObject
} from "./shared/llm.js";
import {
  incrementLookupCount,
  loadSettings,
  loadVocab,
  removeVocabEntry,
  saveSettings,
  upsertVocabEntry
} from "./shared/storage.js";
import { normalizeWord } from "./shared/text.js";

const CACHE_LIMIT = 500;
const aiCache = new Map();
const quickWordCache = new Map();
const fastTransCache = new Map();

function cacheGet(map, key) {
  if (!map.has(key)) return null;
  const val = map.get(key);
  map.delete(key);
  map.set(key, val);
  return val;
}

function cacheSet(map, key, val) {
  if (map.has(key)) map.delete(key);
  map.set(key, val);
  if (map.size > CACHE_LIMIT) {
    const oldest = map.keys().next().value;
    map.delete(oldest);
  }
}

function setupContextMenus() {
  if (!chrome.contextMenus) return;
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "wren-lookup-selection",
      title: "Wren：查词 / 语境翻译选中内容",
      contexts: ["selection"]
    });
    chrome.contextMenus.create({
      id: "wren-toggle-bilingual",
      title: "Wren：开启 / 关闭本页双语对照",
      contexts: ["page"]
    });
  });
}

function isInjectableWebUrl(url) {
  if (!url || typeof url !== "string") return false;
  if (!/^https?:\/\//i.test(url)) return false;
  if (/^https:\/\/(?:chrome\.google\.com\/webstore|chromewebstore\.google\.com)\b/i.test(url)) {
    return false;
  }
  return true;
}

async function syncActionPopupForTab(tabId, url) {
  if (!tabId || !chrome.action?.setPopup) return;
  try {
    const popup = isInjectableWebUrl(url) ? "" : "popup.html";
    await chrome.action.setPopup({ tabId, popup });
  } catch {
    // Tab may have closed
  }
}

async function syncAllTabsActionPopup() {
  if (!chrome.tabs?.query || !chrome.action?.setPopup) return;
  try {
    const tabs = await chrome.tabs.query({});
    await Promise.all(tabs.map((t) => syncActionPopupForTab(t.id, t.url)));
  } catch {
    // Ignore
  }
}

chrome.runtime.onInstalled.addListener(() => {
  setupContextMenus();
  syncAllTabsActionPopup();
});
chrome.runtime.onStartup?.addListener(() => {
  setupContextMenus();
  syncAllTabsActionPopup();
});

chrome.tabs?.onUpdated?.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.url || changeInfo.status === "complete") {
    syncActionPopupForTab(tabId, tab?.url || changeInfo.url || "");
  }
});

chrome.tabs?.onActivated?.addListener(async ({ tabId }) => {
  if (!chrome.tabs?.get) return;
  try {
    const tab = await chrome.tabs.get(tabId);
    if (tab?.url) syncActionPopupForTab(tabId, tab.url);
  } catch {
    // Ignore
  }
});

chrome.action?.onClicked?.addListener(async (tab) => {
  if (tab?.id && isInjectableWebUrl(tab.url)) {
    try {
      const resp = await chrome.tabs.sendMessage(tab.id, { type: "WREN_TOGGLE_PANEL" });
      if (resp?.ok) return;
    } catch {
      // Content script not yet loaded on an older unrefreshed tab -> fall through to native popup fallback
    }
  }

  if (tab?.id && chrome.action?.setPopup) {
    await chrome.action.setPopup({ tabId: tab.id, popup: "popup.html" }).catch(() => {});
  }
  if (typeof chrome.action?.openPopup === "function") {
    try {
      await chrome.action.openPopup(tab?.windowId ? { windowId: tab.windowId } : undefined);
      return;
    } catch {
      // Fallback if openPopup disallowed
    }
  }
  await chrome.runtime.openOptionsPage();
});

async function sendToTab(tabId, payload) {
  if (!tabId) return;
  try {
    await chrome.tabs.sendMessage(tabId, payload);
  } catch {
    // Restricted browser internal pages
  }
}

chrome.contextMenus?.onClicked.addListener((info, tab) => {
  if (!tab?.id) return;
  if (info.menuItemId === "wren-lookup-selection") {
    sendToTab(tab.id, {
      type: "WREN_CMD_LOOKUP_SELECTION",
      selectionText: info.selectionText || ""
    });
  } else if (info.menuItemId === "wren-toggle-bilingual") {
    sendToTab(tab.id, { type: "WREN_CMD_TOGGLE_BILINGUAL" });
  }
});

chrome.commands?.onCommand.addListener(async (command) => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;
  if (command === "toggle-bilingual") {
    sendToTab(tab.id, { type: "WREN_CMD_TOGGLE_BILINGUAL" });
  } else if (command === "lookup-selection") {
    sendToTab(tab.id, { type: "WREN_CMD_LOOKUP_SELECTION" });
  }
});

async function fetchEnglishIpaFallback(word) {
  const norm = normalizeWord(word);
  if (!norm || norm.includes(" ")) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2200);
  try {
    const res = await fetch(
      `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(norm)}`,
      { signal: controller.signal }
    );
    if (!res.ok) return null;
    const json = await res.json();
    const entry = Array.isArray(json) ? json[0] : null;
    if (!entry) return null;
    let phonetic = entry.phonetic || "";
    let audioUrl = "";
    if (Array.isArray(entry.phonetics)) {
      for (const p of entry.phonetics) {
        if (!phonetic && p.text) phonetic = p.text;
        if (!audioUrl && p.audio) audioUrl = p.audio;
      }
    }
    return { phonetic, audioUrl, pos: entry?.meanings?.[0]?.partOfSpeech || "" };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 *  Tier-1 Word Lookup.
 */
async function handleQuickWordLookup(payload) {
  const settings = await loadSettings();
  const word = (payload.word || "").trim();
  const targetLang = settings.targetLang || "简体中文";
  const countPromise = payload.skipCount ? Promise.resolve(null) : incrementLookupCount(word);

  const cacheKey = `qw:${targetLang}:${word.toLowerCase()}`;
  const cached = cacheGet(quickWordCache, cacheKey);
  if (cached) {
    const lookupCount = (await countPromise) ?? cached.lookupCount ?? 1;
    return { ...cached, lookupCount, cached: true };
  }

  const isChineseTarget = targetLang.includes("中文");
  const cleanEnc = encodeURIComponent(normalizeWord(word) || word);
  const defaultUsAudio = `https://dict.youdao.com/dictvoice?audio=${cleanEnc}&type=2`;
  const defaultUkAudio = `https://dict.youdao.com/dictvoice?audio=${cleanEnc}&type=1`;

  // Run fast Youdao POS dict (for Chinese) + Google GTX dict in parallel and take best result
  const [youdaoRes, googleRes, lookupCount] = await Promise.all([
    isChineseTarget ? fetchYoudaoQuickDict(word) : Promise.resolve(null),
    fetchGoogleFastTranslate(word, targetLang, { withDict: true }).catch(() => null),
    countPromise
  ]);

  let defs = [];
  let usPhonetic = youdaoRes?.usPhonetic || "";
  let ukPhonetic = youdaoRes?.ukPhonetic || "";
  let usAudioUrl = youdaoRes?.usAudioUrl || defaultUsAudio;
  let ukAudioUrl = youdaoRes?.ukAudioUrl || defaultUkAudio;
  let lemma = youdaoRes?.lemma || normalizeWord(word);
  let wordForms = youdaoRes?.wordForms || [];
  let examples = youdaoRes?.examples || [];

  if (youdaoRes?.defs?.length) {
    defs = youdaoRes.defs;
  } else if (googleRes?.defs?.length) {
    defs = googleRes.defs;
  } else if (googleRes?.translation) {
    defs = [{ pos: "释义", meaning: googleRes.translation }];
  }

  if (!usPhonetic && settings.dictionaryPhonetic) {
    const ipa = await fetchEnglishIpaFallback(word);
    if (ipa?.phonetic) usPhonetic = ipa.phonetic;
    if (ipa?.audioUrl && !youdaoRes?.usAudioUrl) usAudioUrl = ipa.audioUrl;
  }

  const result = {
    word,
    lemma: normalizeWord(lemma || word) || normalizeWord(word),
    usPhonetic,
    ukPhonetic,
    usAudioUrl,
    ukAudioUrl,
    defs,
    wordForms,
    examples,
    lookupCount: lookupCount || 1
  };

  if (defs.length > 0) {
    cacheSet(quickWordCache, cacheKey, result);
  }
  return result;
}

/**
 * Tier-2 AI Contextual Word Analysis (local OpenAI / DeepSeek API Key).
 */
async function handleAiWordLookup(payload) {
  const settings = await loadSettings();
  const providerId = settings.activeProvider || "deepseek";
  const providerConfig = settings.providers?.[providerId];
  const word = (payload.word || "").trim();
  const contextSentence = (payload.contextSentence || "").trim();
  const pageTitle = (payload.pageTitle || "").trim();
  const targetLang = settings.targetLang || "简体中文";

  const cacheKey = `w:${providerId}:${providerConfig?.model}:${targetLang}:${word.toLowerCase()}:${contextSentence.slice(0, 200)}`;
  const hit = cacheGet(aiCache, cacheKey);
  if (hit) return { ...hit, cached: true };

  const messages = buildWordLookupMessages({
    word,
    contextSentence,
    pageTitle,
    targetLang
  });

  const aiResp = await callChatCompletion({
    providerId,
    providerConfig,
    messages,
    jsonMode: true,
    temperature: 0.15,
    maxTokens: 750
  });

  const parsed = extractJsonObject(aiResp.content) || {};
  const result = {
    word,
    lemma: normalizeWord(parsed.lemma || word) || normalizeWord(word),
    phonetic: parsed.phonetic || "",
    pos: parsed.pos || "",
    contextMeaning: parsed.contextMeaning || aiResp.content.slice(0, 120),
    coreMeanings: Array.isArray(parsed.coreMeanings) ? parsed.coreMeanings.slice(0, 4) : [],
    collocations: Array.isArray(parsed.collocations) ? parsed.collocations.slice(0, 4) : [],
    contextSentence,
    contextTranslation: parsed.contextTranslation || "",
    grammarNote: parsed.grammarNote || "",
    provider: aiResp.provider,
    model: aiResp.model
  };

  cacheSet(aiCache, cacheKey, result);
  return result;
}

async function handleQuickSentenceTranslate(payload) {
  const settings = await loadSettings();
  const text = (payload.text || "").trim();
  const targetLang = settings.targetLang || "简体中文";
  const cacheKey = `qs:${targetLang}:${text.slice(0, 400)}`;
  const hit = cacheGet(fastTransCache, cacheKey);
  if (hit) return { translation: hit, engine: "Google 极速", cached: true };

  const res = await fetchGoogleFastTranslate(text, targetLang, { withDict: false, timeoutMs: 6000 });
  if (res.translation) {
    cacheSet(fastTransCache, cacheKey, res.translation);
  }
  return {
    translation: res.translation,
    engine: "Google 极速"
  };
}

async function handleAiSentenceLookup(payload) {
  const settings = await loadSettings();
  const providerId = settings.activeProvider || "deepseek";
  const providerConfig = settings.providers?.[providerId];
  const text = (payload.text || "").trim();
  const pageTitle = (payload.pageTitle || "").trim();
  const targetLang = settings.targetLang || "简体中文";

  const cacheKey = `s:${providerId}:${providerConfig?.model}:${targetLang}:${text.slice(0, 360)}`;
  const hit = cacheGet(aiCache, cacheKey);
  if (hit) return { ...hit, cached: true };

  const messages = buildSentenceLookupMessages({
    text,
    pageTitle,
    targetLang
  });

  const aiResp = await callChatCompletion({
    providerId,
    providerConfig,
    messages,
    jsonMode: true,
    temperature: 0.2,
    maxTokens: 1100
  });

  const parsed = extractJsonObject(aiResp.content) || {};
  const result = {
    text,
    translation: parsed.translation || aiResp.content.trim(),
    structure: parsed.structure || "",
    keyWords: Array.isArray(parsed.keyWords) ? parsed.keyWords.slice(0, 5) : [],
    provider: aiResp.provider,
    model: aiResp.model
  };

  cacheSet(aiCache, cacheKey, result);
  return result;
}

async function handleBatchTranslate(payload) {
  const settings = await loadSettings();
  const engineId = payload.engineId || settings.pageTranslateEngine || "google_fast";
  const paragraphs = Array.isArray(payload.paragraphs) ? payload.paragraphs : [];
  const pageTitle = (payload.pageTitle || "").trim();
  const targetLang = settings.targetLang || "简体中文";

  if (paragraphs.length === 0) return { translations: [] };

  // Route 1: Millisecond Fast Full-Page Translation (Google GTX HTTP/2 multiplexed parallel requests)
  if (engineId === "google_fast") {
    const translations = await Promise.all(
      paragraphs.map(async (p) => {
        const key = `gf:${targetLang}:${p}`;
        const hit = cacheGet(fastTransCache, key);
        if (hit !== null) return hit;
        const res = await fetchGoogleFastTranslate(p, targetLang, { withDict: false, timeoutMs: 7000 });
        const tr = (res.translation || "").trim();
        if (tr) cacheSet(fastTransCache, key, tr);
        return tr;
      })
    );
    return {
      translations,
      provider: PAGE_TRANSLATE_ENGINES.google_fast.label
    };
  }

  // Route 2: Local-Key AI Engine (DeepSeek or OpenAI)
  const providerId = engineId === "openai" ? "openai" : "deepseek";
  const providerConfig = settings.providers?.[providerId];

  const out = new Array(paragraphs.length).fill("");
  const uncachedIndices = [];
  const uncachedTexts = [];

  paragraphs.forEach((p, i) => {
    const key = `p:${providerId}:${providerConfig?.model}:${targetLang}:${p}`;
    const hit = cacheGet(aiCache, key);
    if (hit !== null) {
      out[i] = hit;
    } else {
      uncachedIndices.push(i);
      uncachedTexts.push(p);
    }
  });

  if (uncachedTexts.length === 0) {
    return {
      translations: out,
      provider: PROVIDER_PRESETS[providerId]?.label || providerId,
      cached: true
    };
  }

  const messages = buildBatchParagraphMessages({
    paragraphs: uncachedTexts,
    pageTitle,
    targetLang
  });

  const aiResp = await callChatCompletion({
    providerId,
    providerConfig,
    messages,
    jsonMode: true,
    temperature: 0.15,
    maxTokens: 2800,
    timeoutMs: 45000
  });

  const parsed = extractJsonObject(aiResp.content);
  const items = Array.isArray(parsed?.translations) ? parsed.translations : [];

  if (items.length > 0) {
    for (const item of items) {
      const localIdx = Number(item.id);
      if (Number.isInteger(localIdx) && localIdx >= 0 && localIdx < uncachedIndices.length) {
        const origIdx = uncachedIndices[localIdx];
        const translated = String(item.text || "").trim();
        out[origIdx] = translated;
        const key = `p:${providerId}:${providerConfig?.model}:${targetLang}:${paragraphs[origIdx]}`;
        cacheSet(aiCache, key, translated);
      }
    }
  } else if (uncachedTexts.length === 1) {
    out[uncachedIndices[0]] = aiResp.content.trim();
  }

  return {
    translations: out,
    provider: aiResp.provider,
    model: aiResp.model
  };
}

async function handleSilentInputTranslate(payload) {
  const settings = await loadSettings();
  const text = (payload.text || "").trim();
  if (!text) return { translation: "" };

  // If text contains mostly Chinese/CJK, translate into natural English; otherwise translate into targetLang
  const cjkCount = (text.match(/[\u4e00-\u9fff\u3040-\u30ff]/g) || []).length;
  const latinCount = (text.match(/[A-Za-z]/g) || []).length;
  const targetForInput = cjkCount * 2 >= Math.max(1, latinCount) ? "English" : (settings.targetLang || "简体中文");

  const providerId = settings.activeProvider || "deepseek";
  const providerConfig = settings.providers?.[providerId];
  const hasAiKey = Boolean((providerConfig?.apiKey || "").trim());

  if (hasAiKey && settings.pageTranslateEngine !== "google_fast") {
    const resp = await callChatCompletion({
      providerId,
      providerConfig,
      jsonMode: false,
      temperature: 0.2,
      maxTokens: 600,
      messages: [
        {
          role: "system",
          content: `你是输入框原位翻译助手。请将用户输入直接翻译为地道自然的 ${targetForInput}，只输出译文本身，不要加引号或任何额外说明。`
        },
        { role: "user", content: text }
      ]
    });
    return { translation: resp.content.trim(), engine: resp.provider };
  }

  const res = await fetchGoogleFastTranslate(text, targetForInput, { withDict: false, timeoutMs: 6000 });
  return { translation: (res.translation || "").trim(), engine: "Google 极速" };
}

async function handleTestProvider(payload) {
  const settings = await loadSettings();
  const providerId = payload.providerId || settings.activeProvider || "deepseek";
  const providerConfig = payload.providerConfig || settings.providers?.[providerId];
  const startedAt = Date.now();

  const resp = await callChatCompletion({
    providerId,
    providerConfig,
    jsonMode: false,
    temperature: 0,
    maxTokens: 32,
    timeoutMs: 15000,
    messages: [{ role: "user", content: "Reply with OK only." }]
  });

  return {
    latencyMs: Date.now() - startedAt,
    model: resp.model,
    provider: resp.provider,
    reply: resp.content.trim().slice(0, 40)
  };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message.type !== "string") return false;

  (async () => {
    switch (message.type) {
      case "WREN_GET_STATE": {
        if (_sender?.tab?.id && isInjectableWebUrl(_sender.tab.url)) {
          syncActionPopupForTab(_sender.tab.id, _sender.tab.url);
        }
        const [settings, vocab] = await Promise.all([loadSettings(), loadVocab()]);
        return { ok: true, data: { settings, vocab } };
      }
      case "WREN_SAVE_SETTINGS": {
        const next = await saveSettings(message.settings || {});
        return { ok: true, data: next };
      }
      case "WREN_QUICK_WORD": {
        const data = await handleQuickWordLookup(message.payload || {});
        return { ok: true, data };
      }
      case "WREN_LOOKUP_WORD": {
        const data = await handleAiWordLookup(message.payload || {});
        return { ok: true, data };
      }
      case "WREN_QUICK_SENTENCE": {
        const data = await handleQuickSentenceTranslate(message.payload || {});
        return { ok: true, data };
      }
      case "WREN_SILENT_TRANSLATE": {
        const data = await handleSilentInputTranslate(message.payload || {});
        return { ok: true, data };
      }
      case "WREN_LOOKUP_SENTENCE": {
        const data = await handleAiSentenceLookup(message.payload || {});
        return { ok: true, data };
      }
      case "WREN_TRANSLATE_BATCH": {
        const data = await handleBatchTranslate(message.payload || {});
        return { ok: true, data };
      }
      case "WREN_SAVE_VOCAB": {
        const data = await upsertVocabEntry(message.payload || {});
        return { ok: true, data };
      }
      case "WREN_REMOVE_VOCAB": {
        const list = await removeVocabEntry(message.idOrWord);
        return { ok: true, data: list };
      }
      case "WREN_TEST_PROVIDER": {
        const data = await handleTestProvider(message.payload || {});
        return { ok: true, data };
      }
      case "WREN_OPEN_OPTIONS": {
        const hash = message.hash || "";
        if (hash) {
          await chrome.tabs.create({ url: chrome.runtime.getURL(`options.html${hash}`) });
        } else {
          await chrome.runtime.openOptionsPage();
        }
        return { ok: true };
      }
      default:
        return { ok: false, error: `未知请求类型: ${message.type}` };
    }
  })()
    .then((res) => sendResponse(res))
    .catch((err) => {
      sendResponse({
        ok: false,
        error: err?.message || String(err)
      });
    });

  return true;
});
