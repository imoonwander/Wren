/**
 * Unified shortcut schema, platform-aware display formatter, matcher,
 * and interactive recorder support for Wren:
 * - kind: "tap"        -> single press & release of a modifier key (Alt/Option, Control, Shift, Meta)
 * - kind: "double_tap" -> double press of a modifier key within 360ms
 * - kind: "combo"      -> modifier(s) + normal key (e.g. Alt+KeyT -> ⌥ + T)
 * - kind: "none"       -> disabled
 */

export const MODIFIER_KEYS = new Set(["Alt", "Control", "Shift", "Meta"]);

export const DEFAULT_SHORTCUTS = {
  // 1. 划选文字后按键弹出查词/翻译卡（默认：单按 Option / Alt）
  selectionLookup: { kind: "tap", modifier: "Alt" },
  // 2. 开启 / 关闭当前网页沉浸式双语对照（默认：Option + T）
  toggleBilingual: { kind: "combo", alt: true, ctrl: false, shift: false, meta: false, code: "KeyT", key: "T" },
  // 3. 输入框内原位静默替换翻译（双击 Option / Alt）
  inputSilentTranslate: { kind: "double_tap", modifier: "Alt" },
  // 4. 点词 / 强制划词 / 悬停取词所使用的按住修饰键（"Alt" | "Control" | "Shift" | "Meta"）
  holdModifier: "Alt",
  // 细分开关
  holdDragForceLookup: true, // 按住修饰键划词（含超链接内文字）松手直接弹窗
  holdClickLookup: true, // 按住修饰键 + 单击任意单词即查
  holdHoverLookup: false, // 按住修饰键 + 鼠标悬停单词 180ms 免点击即查
  cardQuickKeys: true // 查词卡打开时：S 收藏、A 展开 AI、P 发音、Esc 关闭
};

export function isMacPlatform(nav = globalThis.navigator) {
  const p = String(nav?.userAgentData?.platform || nav?.platform || nav?.userAgent || "");
  return /Mac|iPhone|iPod|iPad/i.test(p);
}

export function formatModifierName(mod, mac = isMacPlatform(), compact = false) {
  switch (mod) {
    case "Alt":
      return mac ? (compact ? "⌥" : "⌥ Option") : "Alt";
    case "Control":
      return mac ? (compact ? "⌃" : "⌃ Control") : "Ctrl";
    case "Shift":
      return mac ? (compact ? "⇧" : "⇧ Shift") : "Shift";
    case "Meta":
      return mac ? (compact ? "⌘" : "⌘ Cmd") : "Win";
    default:
      return mod || "";
  }
}

export function codeToKeyLabel(code = "", fallbackKey = "") {
  if (code.startsWith("Key")) return code.slice(3).toUpperCase();
  if (code.startsWith("Digit")) return code.slice(5);
  const special = {
    Space: "Space",
    Enter: "↵",
    Escape: "Esc",
    Backquote: "`",
    Minus: "-",
    Equal: "=",
    BracketLeft: "[",
    BracketRight: "]",
    Backslash: "\\",
    Semicolon: ";",
    Quote: "'",
    Comma: ",",
    Period: ".",
    Slash: "/"
  };
  if (special[code]) return special[code];
  if (fallbackKey && fallbackKey.length === 1) return fallbackKey.toUpperCase();
  return code || fallbackKey || "";
}

export function formatShortcut(binding, { mac = isMacPlatform(), compact = false } = {}) {
  if (!binding || binding.kind === "none") {
    return compact ? "未设" : "已关闭";
  }
  if (binding.kind === "tap") {
    const m = formatModifierName(binding.modifier || "Alt", mac, compact);
    return compact ? `按 ${m}` : `单按 ${m}`;
  }
  if (binding.kind === "double_tap") {
    const m = formatModifierName(binding.modifier || "Alt", mac, compact);
    return compact ? `双击${m}` : `双击 ${m}`;
  }
  if (binding.kind === "combo") {
    const parts = [];
    if (binding.ctrl) parts.push(formatModifierName("Control", mac, true));
    if (binding.alt) parts.push(formatModifierName("Alt", mac, true));
    if (binding.shift) parts.push(formatModifierName("Shift", mac, true));
    if (binding.meta) parts.push(formatModifierName("Meta", mac, true));
    const k = codeToKeyLabel(binding.code, binding.key);
    if (k) parts.push(k);
    return compact ? parts.join("") : parts.join(mac ? " + " : " + ");
  }
  return "已关闭";
}

export function serializeShortcut(binding) {
  if (!binding || binding.kind === "none") return "none";
  if (binding.kind === "tap") return `tap:${binding.modifier}`;
  if (binding.kind === "double_tap") return `double_tap:${binding.modifier}`;
  if (binding.kind === "combo") {
    const mods = [
      binding.ctrl ? "C" : "",
      binding.alt ? "A" : "",
      binding.shift ? "S" : "",
      binding.meta ? "M" : ""
    ].join("");
    return `combo:${mods}:${binding.code}`;
  }
  return "none";
}

export function matchesComboEvent(e, binding) {
  if (!binding || binding.kind !== "combo") return false;
  if (MODIFIER_KEYS.has(e.key)) return false;
  if (Boolean(e.altKey) !== Boolean(binding.alt)) return false;
  if (Boolean(e.ctrlKey) !== Boolean(binding.ctrl)) return false;
  if (Boolean(e.shiftKey) !== Boolean(binding.shift)) return false;
  if (Boolean(e.metaKey) !== Boolean(binding.meta)) return false;
  if (binding.code && e.code) {
    return e.code === binding.code;
  }
  return String(e.key || "").toUpperCase() === String(binding.key || "").toUpperCase();
}

export function isHoldModifierActive(e, holdModifier = "Alt") {
  switch (holdModifier) {
    case "Alt":
      return Boolean(e.altKey);
    case "Control":
      return Boolean(e.ctrlKey);
    case "Shift":
      return Boolean(e.shiftKey);
    case "Meta":
      return Boolean(e.metaKey);
    default:
      return Boolean(e.altKey);
  }
}

export function eventKeyToComboBinding(e) {
  if (!e || MODIFIER_KEYS.has(e.key)) return null;
  if (!e.altKey && !e.ctrlKey && !e.metaKey) {
    // Require at least Alt / Ctrl / Cmd for global webpage combo shortcuts so normal typing never conflicts
    return null;
  }
  return {
    kind: "combo",
    alt: Boolean(e.altKey),
    ctrl: Boolean(e.ctrlKey),
    shift: Boolean(e.shiftKey),
    meta: Boolean(e.metaKey),
    code: e.code || "",
    key: codeToKeyLabel(e.code || "", e.key || "")
  };
}

export function mergeShortcuts(saved = {}, legacyAltClick = true) {
  const next = {
    ...DEFAULT_SHORTCUTS,
    ...(saved || {})
  };
  if (saved && saved.holdClickLookup === undefined && legacyAltClick !== undefined) {
    next.holdClickLookup = Boolean(legacyAltClick);
  }
  if (!MODIFIER_KEYS.has(next.holdModifier)) {
    next.holdModifier = "Alt";
  }
  for (const k of ["selectionLookup", "toggleBilingual", "inputSilentTranslate"]) {
    const b = next[k];
    if (!b || !["tap", "double_tap", "combo", "none"].includes(b.kind)) {
      next[k] = { ...DEFAULT_SHORTCUTS[k] };
    }
  }
  return next;
}

export function findShortcutConflict(shortcuts, targetKey, candidateBinding) {
  const sig = serializeShortcut(candidateBinding);
  if (sig === "none") return null;
  const labels = {
    selectionLookup: "选词后按键查词",
    toggleBilingual: "开启 / 关闭全文双语",
    inputSilentTranslate: "输入框静默替换翻译"
  };
  for (const key of Object.keys(labels)) {
    if (key === targetKey) continue;
    if (serializeShortcut(shortcuts?.[key]) === sig) {
      return labels[key];
    }
  }
  return null;
}
