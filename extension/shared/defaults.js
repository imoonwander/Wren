import { DEFAULT_SHORTCUTS, mergeShortcuts } from "./shortcuts.js";

export const WREN_VERSION = "0.0.12";

export const DEFAULT_HIGHLIGHT_COLOR = "#F97352";

export const HIGHLIGHT_STYLES = ["gloss", "color", "opacity", "underline", "bold"];

export const STORAGE_KEYS = {
  SETTINGS: "wren_settings_v1",
  VOCAB: "wren_vocab_v1",
  LOOKUP_COUNTS: "wren_lookup_counts_v1"
};

export const PROVIDER_PRESETS = {
  deepseek: {
    id: "deepseek",
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com",
    defaultModel: "deepseek-chat",
    models: ["deepseek-chat", "deepseek-reasoner"],
    keyPlaceholder: "sk-...",
    docsHint: "platform.deepseek.com 获取 API Key，仅保存在当前浏览器本地"
  },
  openai: {
    id: "openai",
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4o-mini",
    models: ["gpt-4o-mini", "gpt-4.1-mini", "gpt-4.1-nano", "gpt-4o"],
    keyPlaceholder: "sk-proj-...",
    docsHint: "platform.openai.com 获取 API Key，支持自定义兼容 Base URL"
  }
};

export const PAGE_TRANSLATE_ENGINES = {
  google_fast: {
    id: "google_fast",
    label: "⚡ 极速翻译 (Google 免 Key)"
  },
  deepseek: {
    id: "deepseek",
    label: "DeepSeek (本地 Key AI 精译)"
  },
  openai: {
    id: "openai",
    label: "OpenAI (本地 Key AI 精译)"
  }
};

export const DEFAULT_SETTINGS = {
  enabled: true,
  activeProvider: "deepseek",
  pageTranslateEngine: "google_fast",
  autoExpandAiInCard: false,
  targetLang: "简体中文",
  triggerMode: "icon", // "icon" | "instant" | "alt_only"
  altClickLookup: true,
  autoHighlightVocab: true,
  highlightStyle: "color", // "gloss" | "color" | "opacity" | "underline" | "bold"
  highlightColor: DEFAULT_HIGHLIGHT_COLOR,
  bilingualStyle: "bar", // "bar" | "dashed" | "plain"
  bilingualDisplay: "dual", // "dual" | "target_only"
  dictionaryPhonetic: true,
  floatingPagePill: false,
  disabledDomains: [],
  shortcuts: { ...DEFAULT_SHORTCUTS },
  providers: {
    deepseek: {
      apiKey: "",
      baseUrl: "https://api.deepseek.com",
      model: "deepseek-chat"
    },
    openai: {
      apiKey: "",
      baseUrl: "https://api.openai.com/v1",
      model: "gpt-4o-mini"
    }
  }
};

export function normalizeHexColor(hex, fallback = DEFAULT_HIGHLIGHT_COLOR) {
  const clean = String(hex || "").trim();
  if (/^#[0-9a-fA-F]{6}$/.test(clean)) return clean.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(clean)) {
    const r = clean[1];
    const g = clean[2];
    const b = clean[3];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return fallback;
}

export function hexToRgb(hex) {
  const norm = normalizeHexColor(hex);
  return {
    r: parseInt(norm.slice(1, 3), 16),
    g: parseInt(norm.slice(3, 5), 16),
    b: parseInt(norm.slice(5, 7), 16)
  };
}

export function normalizeHighlightStyle(style) {
  if (style === "tint") return "opacity";
  if (HIGHLIGHT_STYLES.includes(style)) return style;
  return "color";
}

export function extractShortGloss(meaningText, maxLen = 8) {
  const raw = String(meaningText || "")
    .replace(/^[a-zA-Z]{1,7}\.\s*/g, "")
    .replace(/（[^）]*）|\([^)]*\)/g, "")
    .trim();
  if (!raw) return "";
  const firstPart = raw.split(/[；;，,、/]/)[0].replace(/^[a-zA-Z]{1,7}\.\s*/, "").trim();
  if (!firstPart) return "";
  return firstPart.length > maxLen ? firstPart.slice(0, maxLen) : firstPart;
}

export function mergeSettings(saved = {}) {
  const providers = {
    deepseek: {
      ...DEFAULT_SETTINGS.providers.deepseek,
      ...(saved?.providers?.deepseek || {})
    },
    openai: {
      ...DEFAULT_SETTINGS.providers.openai,
      ...(saved?.providers?.openai || {})
    }
  };
  const merged = {
    ...DEFAULT_SETTINGS,
    ...saved,
    disabledDomains: Array.isArray(saved?.disabledDomains) ? saved.disabledDomains : [],
    shortcuts: mergeShortcuts(saved?.shortcuts, saved?.altClickLookup),
    providers
  };
  merged.altClickLookup = Boolean(merged.shortcuts.holdClickLookup);
  merged.highlightStyle = normalizeHighlightStyle(merged.highlightStyle);
  merged.highlightColor = normalizeHexColor(merged.highlightColor);
  return merged;
}
