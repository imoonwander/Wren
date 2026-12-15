(() => {
  if (globalThis.__WREN_CONTENT_ACTIVE__) return;
  globalThis.__WREN_CONTENT_ACTIVE__ = true;

  const STORAGE_KEYS = {
    SETTINGS: "wren_settings_v1",
    VOCAB: "wren_vocab_v1"
  };

  const IRREGULAR_LEMMAS = new Map([
    ["ran", "run"], ["running", "run"],
    ["went", "go"], ["gone", "go"], ["goes", "go"], ["going", "go"],
    ["took", "take"], ["taken", "take"], ["taking", "take"],
    ["made", "make"], ["making", "make"],
    ["wrote", "write"], ["written", "write"], ["writing", "write"],
    ["spoke", "speak"], ["spoken", "speak"], ["speaking", "speak"],
    ["broke", "break"], ["broken", "break"], ["breaking", "break"],
    ["chose", "choose"], ["chosen", "choose"], ["choosing", "choose"],
    ["drove", "drive"], ["driven", "drive"], ["driving", "drive"],
    ["fell", "fall"], ["fallen", "fall"], ["falling", "fall"],
    ["felt", "feel"], ["feeling", "feel"],
    ["found", "find"], ["finding", "find"],
    ["fought", "fight"], ["fighting", "fight"],
    ["forgot", "forget"], ["forgotten", "forget"], ["forgetting", "forget"],
    ["gave", "give"], ["given", "give"], ["giving", "give"],
    ["grew", "grow"], ["grown", "grow"], ["growing", "grow"],
    ["heard", "hear"], ["hearing", "hear"],
    ["held", "hold"], ["holding", "hold"],
    ["kept", "keep"], ["keeping", "keep"],
    ["knew", "know"], ["known", "know"], ["knowing", "know"],
    ["led", "lead"], ["leading", "lead"],
    ["left", "leave"], ["leaving", "leave"],
    ["lost", "lose"], ["losing", "lose"],
    ["met", "meet"], ["meeting", "meet"],
    ["paid", "pay"], ["paying", "pay"],
    ["read", "read"], ["reading", "read"],
    ["rode", "ride"], ["ridden", "ride"], ["riding", "ride"],
    ["rose", "rise"], ["risen", "rise"], ["rising", "rise"],
    ["said", "say"], ["saying", "say"],
    ["saw", "see"], ["seen", "see"], ["seeing", "see"],
    ["sold", "sell"], ["selling", "sell"],
    ["sent", "send"], ["sending", "send"],
    ["sang", "sing"], ["sung", "sing"], ["singing", "sing"],
    ["sat", "sit"], ["sitting", "sit"],
    ["slept", "sleep"], ["sleeping", "sleep"],
    ["spent", "spend"], ["spending", "spend"],
    ["stood", "stand"], ["standing", "stand"],
    ["taught", "teach"], ["teaching", "teach"],
    ["told", "tell"], ["telling", "tell"],
    ["thought", "think"], ["thinking", "think"],
    ["threw", "throw"], ["thrown", "throw"], ["throwing", "throw"],
    ["understood", "understand"], ["understanding", "understand"],
    ["won", "win"], ["winning", "win"],
    ["wore", "wear"], ["worn", "wear"], ["wearing", "wear"],
    ["children", "child"], ["mice", "mouse"], ["criteria", "criterion"],
    ["phenomena", "phenomenon"], ["analyses", "analysis"], ["indices", "index"]
  ]);

  const WORD_CHAR_RE = /[A-Za-z'-]/;
  const ENGLISH_WORD_RE = /^[A-Za-z][A-Za-z'-]{0,44}[A-Za-z]$|^[A-Za-z]{2,45}$/;
  const ABBREV_RE = /\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|e\.g|i\.e|Fig|No|Vol)\s*$/i;
  const SKIP_TAGS = new Set([
    "SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA", "INPUT", "SELECT",
    "OPTION", "CODE", "PRE", "SVG", "MATH", "CANVAS", "VIDEO", "AUDIO"
  ]);
  const SUB_BLOCK_SELECTOR =
    "p, h1, h2, h3, h4, h5, h6, li, blockquote, figcaption, dt, dd, td, th, div, table, ul, ol, section, article";

  function normalizeWord(raw) {
    if (!raw || typeof raw !== "string") return "";
    return raw
      .trim()
      .replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, "")
      .replace(/['’]s$/i, "")
      .toLowerCase();
  }

  function isSingleLookupWord(text) {
    if (!text || typeof text !== "string") return false;
    const trimmed = text.trim().replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, "");
    if (!trimmed || /\s/.test(trimmed)) return false;
    return ENGLISH_WORD_RE.test(trimmed);
  }

  function classifySelection(text) {
    const clean = (text || "").replace(/\s+/g, " ").trim();
    if (!clean) return { kind: "empty", text: "" };
    if (isSingleLookupWord(clean)) {
      return {
        kind: "word",
        text: clean.replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, ""),
        normalized: normalizeWord(clean)
      };
    }
    const tokens = clean.split(/\s+/);
    if (tokens.length <= 3 && clean.length <= 36 && /^[A-Za-z][A-Za-z\s'-]+$/.test(clean)) {
      return { kind: "phrase", text: clean, normalized: clean.toLowerCase() };
    }
    return { kind: "sentence", text: clean.slice(0, 1600) };
  }

  function extractWordAtOffset(text, offset) {
    if (!text || typeof text !== "string" || offset < 0 || offset > text.length) return null;
    let idx = offset;
    if (idx === text.length || !WORD_CHAR_RE.test(text[idx])) {
      if (idx > 0 && WORD_CHAR_RE.test(text[idx - 1])) idx -= 1;
      else return null;
    }
    let start = idx;
    let end = idx + 1;
    while (start > 0 && WORD_CHAR_RE.test(text[start - 1])) start -= 1;
    while (end < text.length && WORD_CHAR_RE.test(text[end])) end += 1;
    while (start < end && !/[A-Za-z]/.test(text[start])) start += 1;
    while (end > start && !/[A-Za-z]/.test(text[end - 1])) end -= 1;
    const word = text.slice(start, end);
    if (!isSingleLookupWord(word)) return null;
    return { word, start, end };
  }

  function extractContextSentence(fullText, focusStart = 0, focusEnd = focusStart) {
    if (!fullText || typeof fullText !== "string") return "";
    const safeStart = Math.max(0, Math.min(focusStart, fullText.length));
    const safeEnd = Math.max(safeStart, Math.min(focusEnd, fullText.length));

    let left = safeStart;
    while (left > 0) {
      const ch = fullText[left - 1];
      if (ch === "\n") break;
      if ((ch === "." || ch === "!" || ch === "?" || ch === "。" || ch === "！" || ch === "？") && left - 1 < safeStart) {
        const nextCh = fullText[left] || " ";
        const before = fullText.slice(Math.max(0, left - 8), left - 1);
        if (/\s/.test(nextCh) && !ABBREV_RE.test(before)) break;
      }
      left -= 1;
      if (safeStart - left > 260) break;
    }

    let right = safeEnd;
    while (right < fullText.length) {
      const ch = fullText[right];
      if (ch === "\n") break;
      if (ch === "." || ch === "!" || ch === "?" || ch === "。" || ch === "！" || ch === "？") {
        const nextCh = fullText[right + 1] || " ";
        const before = fullText.slice(Math.max(0, right - 7), right);
        if ((right + 1 >= fullText.length || /\s/.test(nextCh)) && !ABBREV_RE.test(before)) {
          right += 1;
          break;
        }
      }
      right += 1;
      if (right - safeEnd > 260) break;
    }
    return fullText.slice(left, right).replace(/\s+/g, " ").trim();
  }

  function candidateLemmas(word) {
    const norm = normalizeWord(word);
    const out = new Set();
    if (!norm) return out;
    out.add(norm);
    if (IRREGULAR_LEMMAS.has(norm)) out.add(IRREGULAR_LEMMAS.get(norm));
    if (norm.length > 4 && (norm.endsWith("ies") || norm.endsWith("ied"))) out.add(norm.slice(0, -3) + "y");
    if (norm.length > 4 && norm.endsWith("ves")) {
      out.add(norm.slice(0, -3) + "f");
      out.add(norm.slice(0, -3) + "fe");
    }
    if (norm.length > 4 && (norm.endsWith("ches") || norm.endsWith("shes") || norm.endsWith("xes") || norm.endsWith("zes") || norm.endsWith("sses"))) {
      out.add(norm.slice(0, -2));
    } else if (norm.length > 3 && norm.endsWith("es")) {
      out.add(norm.slice(0, -1));
      out.add(norm.slice(0, -2));
    } else if (norm.length > 3 && norm.endsWith("s") && !norm.endsWith("ss") && !norm.endsWith("us") && !norm.endsWith("is")) {
      out.add(norm.slice(0, -1));
    }
    if (norm.length > 5 && norm.endsWith("ing")) {
      const stem = norm.slice(0, -3);
      out.add(stem);
      out.add(stem + "e");
      if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2]) out.add(stem.slice(0, -1));
    }
    if (norm.length > 4 && norm.endsWith("ed")) {
      const stem = norm.slice(0, -2);
      out.add(stem);
      out.add(norm.slice(0, -1));
      if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2]) out.add(stem.slice(0, -1));
    }
    return out;
  }

  function buildVocabMatcher(entries = []) {
    const byKey = new Map();
    const allByKey = new Map();
    for (const entry of entries) {
      if (!entry) continue;
      const w = normalizeWord(entry.word);
      const l = normalizeWord(entry.lemma || entry.word);
      if (w) allByKey.set(w, entry);
      if (l) allByKey.set(l, entry);
      if (!entry.mastered) {
        if (w) byKey.set(w, entry);
        if (l) byKey.set(l, entry);
      }
    }
    return {
      size: byKey.size,
      matchWord(surface) {
        if (byKey.size === 0) return null;
        for (const c of candidateLemmas(surface)) {
          if (byKey.has(c)) return byKey.get(c);
        }
        return null;
      },
      findAny(surface) {
        if (allByKey.size === 0) return null;
        for (const c of candidateLemmas(surface)) {
          if (allByKey.has(c)) return allByKey.get(c);
        }
        return null;
      }
    };
  }

  // --- Runtime State ---
  let settings = {
    enabled: true,
    activeProvider: "deepseek",
    pageTranslateEngine: "google_fast",
    autoExpandAiInCard: false,
    targetLang: "简体中文",
    triggerMode: "icon",
    altClickLookup: true,
    autoHighlightVocab: true,
    highlightStyle: "color",
    highlightColor: "#F97352",
    bilingualStyle: "bar",
    bilingualDisplay: "dual",
    dictionaryPhonetic: true,
    floatingPagePill: false,
    disabledDomains: [],
    shortcuts: {
      selectionLookup: { kind: "tap", modifier: "Alt" },
      toggleBilingual: { kind: "combo", alt: true, ctrl: false, shift: false, meta: false, code: "KeyT", key: "T" },
      inputSilentTranslate: { kind: "double_tap", modifier: "Alt" },
      holdModifier: "Alt",
      holdDragForceLookup: true,
      holdClickLookup: true,
      holdHoverLookup: false,
      cardQuickKeys: true
    },
    providers: { deepseek: { apiKey: "" }, openai: { apiKey: "" } }
  };
  let vocabList = [];
  let vocabMatcher = buildVocabMatcher([]);
  let highlightedHits = [];
  let highlightedUniqueWords = new Set();
  let isApplyingHighlights = false;

  function normalizeHexColor(hex, fallback = "#F97352") {
    const clean = String(hex || "").trim();
    if (/^#[0-9a-fA-F]{6}$/.test(clean)) return clean.toUpperCase();
    if (/^#[0-9a-fA-F]{3}$/.test(clean)) {
      return `#${clean[1]}${clean[1]}${clean[2]}${clean[2]}${clean[3]}${clean[3]}`.toUpperCase();
    }
    return fallback;
  }

  function hexToRgbTuple(hex) {
    const norm = normalizeHexColor(hex);
    const r = parseInt(norm.slice(1, 3), 16);
    const g = parseInt(norm.slice(3, 5), 16);
    const b = parseInt(norm.slice(5, 7), 16);
    return `${r}, ${g}, ${b}`;
  }

  function normalizeHighlightStyle(style) {
    if (style === "tint") return "opacity";
    if (["gloss", "color", "opacity", "underline", "bold"].includes(style)) return style;
    return "color";
  }

  function extractShortGloss(entry) {
    const raw = String(entry?.contextMeaning || entry?.coreMeanings?.[0] || "")
      .replace(/^[a-zA-Z]{1,7}\.\s*/g, "")
      .replace(/（[^）]*）|\([^)]*\)/g, "")
      .trim();
    if (!raw) return "";
    const first = raw.split(/[；;，,、/]/)[0].replace(/^[a-zA-Z]{1,7}\.\s*/, "").trim();
    return first.length > 8 ? first.slice(0, 8) : first;
  }

  // Bilingual State
  let bilingualActive = false;
  let bilingualTotal = 0;
  let bilingualCompleted = 0;
  let bilingualObserver = null;
  let bilingualQueue = [];
  let bilingualWorkers = 0;
  let bilingualRunId = 0;

  // Shadow DOM UI
  let shadowHost = null;
  let shadowRoot = null;
  let triggerBtn = null;
  let cardEl = null;
  let pillEl = null;
  let topPanelEl = null;
  let topPanelOpen = false;
  let pendingSelection = null;
  let activeLookupToken = 0;
  let currentAudio = null;

  const WREN_ICON_DATA_URI =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAJB0lEQVR42qWXbWyV5RnHf/f9PM956enbOX2h0EJtC4UJRcHqBKeiSBCzqXNTt6hbNpVsiZubH9xM/OAWEj8sRpMlM3FuOmVxcXMqMTgnmEZmGVgqLy2vfaFUoKUvh7anp6fnee772ofTAkVA4q6ck5NzknP/r/t6+f+fv+K80Fq71tpg+vuyurKyiIjDV4iMUuazzoGBi50NoGaCK22t2OtqyivX3Lj8kRWNS1bXz69Z5DjaAVDq8oBFcp/GWHO4o/tgc8u+rVu2ffbyzu5Tx7VS2orYLyQwnd0v7lv1y589fN/TFRUVCS8SQTtf6fJnwhqDn8nQ198//PTTz254Y+ex57VWrrUSADjngr/41A9fe3z9958srZgdxXECUKIU6v9JwBhrvaJie+Djj2LB4V1r5yWida0nJ97SWrsiYh3H0Y611jz2nZsef+InD/wqlF8YKBRaK0drrZVSCkQhqKmKqcsNQHnhsB7t79Mfvf6Kvf3ulWZ5bWJZKuud3tszuN1xtKOtFdtQU1b51GMPbQjnF1mF0lorrZRCrEUphRuJ4sbyc+9oHspxEGvPNvsSw6BCYQ7uaOabaxfruoVV+ujJlH1i/f0bGmrLK60Vq0VE7lx17fpEaWm+FWu1Vjr3X4ubF8NYw8lDB+hobuLIJ00cP7CPbGYCN7/gbCIXCcd1SA0lieskYxnDb595Qx/sGrL1Sxbn37Xq2vUiIq5SSq28ZslqHQrJVHUREdxIHl0t29n7wSaGP+/Fz2QQwAuHyS8tp6bxepauvp1IQSFBejzXHQUqlz8ignJCZJLHOHmsl9b9J7m6YS4qVq6ixQm5ftni1UptfsZdUVNSXl9XvdBxXCUi2hqDlxdjf9MHNL/xKoFvKCgro6x2PlopRgZOcbrvBDv+vpGOnc3c+MCPmduwLNcOazCTk2er4rocO9hO+8FjPPrwHcjEOL1So51wRNXXzV24oqak3BVQrpvbNUdrVHERIx2H2Lbxz0QKCmm89RZqGxsprJxHdnSUsWSS/q4u+o928/n+dj78w3PULmskMaeS8tp6ymrrcSNRgvQ41s+y57+fsm7NckZGUmx+v5V7n1gLfhbXdR0B5U6VSwQYGk7S19nL7s3vUlpTxy0PPsjBnkF+87uNNFQVoIdOgjXkFRRgsllcsYQjHsd376C31aIcj0R1DVfeegdXrLyJ3j17KQ5NksoY/rZxM/UL6yhKxDFBACAALgLKcUgOD7HnP01M9HfhpAdZceddFJWV8u+X3mIsnWHZokXEo9Uc2X+Yjn2HiIVdwiEHUeBF8xA0iGWop4umP77A4q5DfH5igExmkve27CMvpFj+jRXoaIxgPHVmUF0UiDGUJEpYffe9KAIk2UN6NEn29BC//vn9YLJoP40CxkZT9Hd2E/JcjLW5TRQBTI5RQ2FEu+z+13uoUJiBSY1vhPKYR0FZBVg7g9ncMysLmMCgHA8prMZzwmAMSgS0i3HzsMEkJ7qPIdZi5Nx1FwIrBIEhEvYoKS8iFC1nZHgMGcmQTPvE4iWUVdcifhZ1jqi4M5RJgZIcqDGWczQDFIQiEaoW1NHfdfSM6IiABYoKI9TVzaJ6/hwc12VkJM1nuzpQg6PEnYCKBYsoKJ+Fn0rN0Bf3wgzigRMGf3xKAiX3EiguL8VqBSJYIORp5lTEKCnJRxxFa0snqbEM+UV51CyoorquitbmvcRLSmCKI2Yo8MVYTCmNzg0quR0R/MksJbMrWLD8asZS4zBV+r5TaY50DtLbM0C8MMTKG+q5+po6ohGPIAiIlyXoamkmPTiA43kzKPwCFZBpHsVaCyqXQI77Lf6kz1U3XItyXPbv2oOfyhByNSVFEcKew/DwOB3d7QwNj5PJZAGF4yjMxCidLZ+wZO1d2Blb8MW7A4Ly8nKpWIOVHDhisdYgQcDSxgaq5lXQdeQoJ3r76B8dp/d0CgFcVxOO5RNPhAiyk5TXL2Vy0udgaytXrlqL0vpLZkAsyo2gInFMqi/XKWswxiDGItaSyWSJxaIsuWoh9Qvmkk6lmMxkCPwAExhsYAiMIZkcYeW6dRRUz6fv8KEcgXnelySQIwfc/BJsNo1JDSFTfCHWYo1BxOJnfQLfx/g+Siu8qf6KNQQoRpKnSVyxiFjpbILkMBVz5xJk/amZ+pIhnN6zULwKHS3CTGawJsBai7V2ak1laj7AWjBm6nc0E+MpwsWlLL71W7m50pogmz07Y+dWQKlLP26Gy2pRXpSJwR5MdgKxgjUGK5LjAhRWwIigHYexkVEiJbO58rZvEy0owviTM2T6XExXgQSBMZeuhCUcr8SNJcgMHyeTPEnYM4yPnibIZgiCABMEuK7H4Mk+KhZfR3XjTWjtzAA/N4LAGAWit3cPnTrc2XPImECsFXvhTggmyKJcj7xZdZQtX8OOtl4OHB2mbOnNlH5tJTW33EN7zwgjToLaG28HARP4XwC3VqwxgRzu7Dm0vXvolBYRad7VttVms0rOCPNMcNfz8PLycF0XpzBG09tvEeBy8/d+RDQxm/iCBk709pEcm2D1Q49gJtKIWM7vrIggiNhsVjXvatsqIqKVUmpT06cvDQ8OprTS+vwquCGPgf5TdLa1MZxM8s6LL9Le0sJ1t62BwEdrCNIpdm55n3sfXU+oqDCneBcYK2vFaqX18OBgalPTpy8ppZTjONrpGx4fyaZG0quuX7pOh0Jmiv4UjsO2j7ez9d132PL2P+loa0MrTUPjNbTv209ghZLKSj549WWsCYjPqeLw7n3MqpyD1mrmzQUriM2OjzrPPPfyk+81H/jQcbSjzjcmD3x33UPRwmKsSBD4Rvkm0P19pxDjM++KaiLxOH3HjrPptVfwB08wOZEmvzjBwsavo0SQWJyGZVcRLy7ABGYaWByt3YnR0/z1H++//tNn//KDacxLWrNQNIrrebknXNfF+j4W2Lu7nUQ8n/bd+3D8NKvuvodIYVFOZBTYdPrMup2xZn19w7//05sbXniz6flzTeplmVOt1ZSFUyDghDzQDqmRMfILCxCTY8Tp46b7P21Ot7e0bf1wW2vOnE5hXNAdX7Y9lxm6dZGTLs+e/w/V3uRY2jMkFAAAAABJRU5ErkJggg==";

  function isSiteEnabled() {
    if (!settings.enabled) return false;
    const host = (location.hostname || "").toLowerCase();
    return !(settings.disabledDomains || []).some((d) => d.toLowerCase() === host);
  }

  function sendBg(type, extra = {}) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({ type, ...extra }, (resp) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: chrome.runtime.lastError.message });
          } else {
            resolve(resp || { ok: false, error: "后台未响应" });
          }
        });
      } catch (err) {
        resolve({ ok: false, error: err?.message || "扩展已更新，请刷新当前网页" });
      }
    });
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function highlightWordInSentenceHtml(sentence, targetWord) {
    if (!sentence) return "";
    if (!targetWord) return escapeHtml(sentence);
    const escapedTarget = targetWord.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`(${escapedTarget})`, "ig");
    return escapeHtml(sentence).replace(re, `<mark class="wren-ctx-mark">$1</mark>`);
  }

  function ensurePageStyle() {
    let styleEl = document.getElementById("wren-page-style");
    if (!styleEl) {
      styleEl = document.createElement("style");
      styleEl.id = "wren-page-style";
      (document.head || document.documentElement).appendChild(styleEl);
    }

    const hlStyle = normalizeHighlightStyle(settings.highlightStyle);
    const rgb = hexToRgbTuple(settings.highlightColor);
    let hlCss = `color: rgb(${rgb}); background-color: transparent; text-decoration: none;`;
    if (hlStyle === "opacity") {
      hlCss = `background-color: rgba(${rgb}, 0.22); color: inherit; text-decoration: none;`;
    } else if (hlStyle === "underline") {
      hlCss = `text-decoration: underline solid rgb(${rgb}) 2px; background-color: transparent; color: inherit;`;
    }

    const biStyleCss =
      settings.bilingualStyle === "dashed"
        ? `border-top: 1px dashed rgba(200, 90, 35, 0.4); padding-top: 6px; margin-top: 6px;`
        : settings.bilingualStyle === "plain"
          ? `margin-top: 5px;`
          : `border-left: 3px solid #d9652b; padding-left: 10px; margin-top: 6px;`;

    const hideOrigCss =
      bilingualActive && settings.bilingualDisplay === "target_only"
        ? `
          [data-wren-bi-host="1"]:not([data-wren-bi-inline="1"]) { font-size: 0 !important; line-height: 0 !important; }
          [data-wren-bi-host="1"]:not([data-wren-bi-inline="1"]) > *:not(.wren-bilingual-trans) { display: none !important; }
          [data-wren-bi-host="1"]:not([data-wren-bi-inline="1"]) > .wren-bilingual-trans {
            font-size: var(--wren-bi-fs, 15px) !important;
            line-height: 1.68 !important;
            opacity: 1 !important;
            border: none !important;
            padding: 0 !important;
            margin-top: 0 !important;
          }
        `
        : "";

    styleEl.textContent = `
      :root {
        --wren-hl-rgb: ${rgb};
      }
      ::highlight(wren-vocab) {
        ${hlCss}
      }
      wren-hl.wren-hl-underline {
        display: inline;
        text-decoration-line: underline !important;
        text-decoration-style: solid !important;
        text-decoration-color: rgb(var(--wren-hl-rgb)) !important;
        text-decoration-thickness: 2px !important;
        text-decoration-skip-ink: none !important;
        text-underline-offset: 3.5px !important;
        cursor: pointer;
      }
      wren-hl.wren-hl-bold {
        display: inline;
        font-weight: 700 !important;
        color: rgb(var(--wren-hl-rgb));
        cursor: pointer;
      }
      wren-hl.wren-hl-gloss {
        display: inline;
        color: rgb(var(--wren-hl-rgb));
        cursor: pointer;
      }
      wren-hl.wren-hl-gloss[data-wren-gloss]:not([data-wren-gloss=""])::after {
        content: attr(data-wren-gloss);
        display: inline-block;
        font-size: 0.78em;
        line-height: 1.35;
        font-weight: 500;
        color: rgb(var(--wren-hl-rgb));
        background-color: rgba(var(--wren-hl-rgb), 0.14);
        padding: 0 6.5px;
        margin: 0 2px 0 3px;
        border-radius: 999px;
        vertical-align: baseline;
      }
      .wren-bilingual-trans {
        display: block;
        font-size: 0.95em;
        line-height: 1.65;
        color: inherit;
        opacity: 0.88;
        font-weight: normal;
        ${biStyleCss}
      }
      .wren-bilingual-inline {
        display: inline;
        margin-left: 6px;
        opacity: 0.95;
        font-weight: inherit;
      }
      .wren-bilingual-loading {
        opacity: 0.45;
        font-size: 0.85em;
      }
      ${hideOrigCss}
    `;
  }

  // --- SVG Icons matching Screenshot 3 ---
  const SVG_CHECK_SQUARE = (active) => `
    <svg width="19" height="19" viewBox="0 0 24 24" fill="${active ? "rgba(16,185,129,0.14)" : "none"}" stroke="${active ? "#10b981" : "currentColor"}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <rect x="3" y="3" width="18" height="18" rx="5"></rect>
      <path d="M9 12l2 2 4-4"></path>
    </svg>`;

  const SVG_HEART = (active) => `
    <svg width="19" height="19" viewBox="0 0 24 24" fill="${active ? "#ef4444" : "none"}" stroke="${active ? "#ef4444" : "currentColor"}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path>
    </svg>`;

  const SVG_SPEAKER = `
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>
    </svg>`;

  const SVG_CLOCK = `
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="12" cy="12" r="9"></circle>
      <polyline points="12 7 12 12 15 14"></polyline>
    </svg>`;

  const SVG_AI_FOCUS = `
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M8 3H5a2 2 0 0 0-2 2v3"></path>
      <path d="M16 3h3a2 2 0 0 1 2 2v3"></path>
      <path d="M8 21H5a2 2 0 0 1-2-2v-3"></path>
      <path d="M16 21h3a2 2 0 0 0 2-2v-3"></path>
      <circle cx="12" cy="12" r="2.2"></circle>
    </svg>`;

  const SVG_BOOK_SPARK = `
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"></path>
      <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"></path>
      <path d="M12 7v4"></path>
      <path d="M10 9h4"></path>
    </svg>`;

  const SVG_SLIDERS = `
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
      <line x1="4" y1="8" x2="20" y2="8"></line>
      <line x1="4" y1="16" x2="20" y2="16"></line>
      <circle cx="9" cy="8" r="2.3" fill="var(--bg)"></circle>
      <circle cx="15" cy="16" r="2.3" fill="var(--bg)"></circle>
    </svg>`;

  function ensureShadowUI() {
    if (shadowRoot) return;
    shadowHost = document.createElement("div");
    shadowHost.id = "wren-ext-host";
    shadowHost.style.cssText =
      "all: initial; position: fixed; top: 0; left: 0; width: 0; height: 0; z-index: 2147483646; pointer-events: none;";
    shadowRoot = shadowHost.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = `
      :host {
        --bg: #ffffff;
        --bg-soft: #f4eee7;
        --bg-drawer: #faf6f1;
        --panel-canvas: #faf7f3;
        --panel-card: #ffffff;
        --panel-subtle: #f2ece4;
        --panel-slider: #dcd3ca;
        --panel-card-shadow: 0 1px 2px rgba(62, 36, 20, 0.045), 0 0 0 1px rgba(62, 36, 20, 0.085);
        --panel-shadow: 0 24px 56px -10px rgba(46, 24, 12, 0.28), 0 6px 18px -4px rgba(46, 24, 12, 0.1), 0 0 0 1px rgba(140, 62, 20, 0.14);
        --text: #1f1a17;
        --text-muted: #7c6f65;
        --border: rgba(62, 36, 20, 0.085);
        --pos-bg: #fdece0;
        --pos-text: #a84516;
        --brand: #c85a23;
        --ok: #10b981;
        --warn: #f59e0b;
        --shadow: 0 18px 46px -8px rgba(46, 24, 12, 0.19), 0 3px 12px -2px rgba(46, 24, 12, 0.08), 0 0 0 1px rgba(62, 36, 20, 0.06);
        font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
      }
      @media (prefers-color-scheme: dark) {
        :host {
          --bg: #1c1815;
          --bg-soft: #2a231f;
          --bg-drawer: #231d1a;
          --panel-canvas: #14110f;
          --panel-card: #1e1916;
          --panel-subtle: #2a231f;
          --panel-slider: #423832;
          --panel-card-shadow: 0 2px 8px rgba(0, 0, 0, 0.38), 0 0 0 1px rgba(255, 238, 220, 0.09);
          --panel-shadow: 0 28px 64px -10px rgba(0, 0, 0, 0.78), 0 0 0 1px rgba(255, 238, 220, 0.14);
          --text: #f7f3ef;
          --text-muted: #a3968c;
          --border: rgba(255, 238, 220, 0.1);
          --pos-bg: rgba(232, 125, 68, 0.2);
          --pos-text: #fac196;
          --brand: #ee844b;
          --shadow: 0 22px 50px -8px rgba(0, 0, 0, 0.7), 0 0 0 1px rgba(255, 238, 220, 0.12);
        }
      }
      * { box-sizing: border-box; }
      .wren-card, .wren-trigger, .wren-page-pill, .wren-top-panel {
        font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
        -webkit-font-smoothing: antialiased;
      }
      .wren-trigger {
        position: fixed;
        width: 30px;
        height: 30px;
        padding: 0;
        border-radius: 8px;
        background: transparent;
        border: none;
        filter: drop-shadow(0 5px 12px rgba(120, 53, 15, 0.28));
        display: none;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        pointer-events: auto;
        user-select: none;
        transition: transform 0.14s ease, filter 0.14s ease;
      }
      .wren-trigger:hover {
        transform: translateY(-1px) scale(1.06);
        filter: drop-shadow(0 7px 16px rgba(120, 53, 15, 0.36));
      }
      .wren-trigger img {
        width: 30px;
        height: 30px;
        display: block;
        pointer-events: none;
      }

      /* Compact rounded word card */
      .wren-card {
        position: fixed;
        width: 344px;
        max-width: calc(100vw - 24px);
        max-height: min(520px, calc(100vh - 28px));
        display: none;
        flex-direction: column;
        background: var(--bg);
        color: var(--text);
        border-radius: 24px;
        box-shadow: var(--shadow);
        pointer-events: auto;
        overflow-y: auto;
        padding: 18px 20px 15px;
        font-size: 14px;
        line-height: 1.5;
        animation: wrenPop 0.13s cubic-bezier(0.16, 1, 0.3, 1);
      }
      @keyframes wrenPop {
        from { opacity: 0; transform: translateY(4px) scale(0.98); }
        to { opacity: 1; transform: translateY(0) scale(1); }
      }
      .wren-top-row {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 10px;
        cursor: move;
      }
      .wren-headword-wrap {
        display: flex;
        align-items: baseline;
        flex-wrap: wrap;
        gap: 7px;
      }
      .wren-headword {
        font-size: 23px;
        font-weight: 700;
        letter-spacing: -0.02em;
        line-height: 1.22;
        color: var(--text);
      }
      .wren-lemma-chip {
        font-size: 11.5px;
        color: var(--text-muted);
        background: var(--bg-soft);
        padding: 1px 7px;
        border-radius: 999px;
      }
      .wren-top-icons {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-shrink: 0;
      }
      .wren-ghost-icon {
        appearance: none;
        border: none;
        background: transparent;
        color: var(--text-muted);
        width: 30px;
        height: 30px;
        border-radius: 50%;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        padding: 0;
        transition: background 0.12s, color 0.12s, transform 0.1s;
      }
      .wren-ghost-icon:hover {
        background: var(--bg-soft);
        color: var(--text);
      }
      .wren-ghost-icon:active { transform: scale(0.93); }

      .wren-audio-row {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 7px;
        margin-top: 11px;
      }
      .wren-accent-pill {
        appearance: none;
        border: none;
        background: var(--bg-soft);
        color: var(--text);
        font-size: 12.5px;
        font-weight: 700;
        padding: 5px 12px;
        border-radius: 999px;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 5px;
      }
      .wren-accent-pill:hover { opacity: 0.86; }
      .wren-speaker-circle {
        appearance: none;
        border: none;
        background: var(--bg-soft);
        color: var(--text);
        width: 31px;
        height: 31px;
        border-radius: 50%;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        padding: 0;
      }
      .wren-speaker-circle:hover { color: var(--pos-text); }
      .wren-ipa {
        font-size: 12.5px;
        color: var(--text-muted);
        margin-left: 2px;
      }

      .wren-defs-list {
        display: flex;
        flex-direction: column;
        gap: 9px;
        margin-top: 14px;
      }
      .wren-def-row {
        display: flex;
        align-items: baseline;
        gap: 10px;
      }
      .wren-pos-pill {
        background: var(--pos-bg);
        color: var(--pos-text);
        font-size: 12.2px;
        font-weight: 700;
        padding: 2px 10.5px;
        border-radius: 999px;
        min-width: 44px;
        text-align: center;
        flex-shrink: 0;
      }
      .wren-def-meaning {
        font-size: 15px;
        font-weight: 500;
        color: var(--text);
        line-height: 1.48;
      }

      .wren-bottom-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-top: 16px;
        padding-top: 2px;
      }
      .wren-count-pill {
        background: var(--pos-bg);
        color: var(--pos-text);
        border-radius: 999px;
        padding: 3px 10px;
        font-size: 12px;
        font-weight: 700;
        display: inline-flex;
        align-items: center;
        gap: 4px;
      }
      .wren-bottom-actions {
        display: flex;
        align-items: center;
        gap: 8px;
      }
      /* Rainbow gradient border AI button matching Screenshot 3 */
      .wren-rainbow-btn {
        appearance: none;
        width: 30px;
        height: 30px;
        padding: 2px;
        border: none;
        border-radius: 11.5px;
        background: conic-gradient(from 45deg, #f97316, #f59e0b, #10b981, #06b6d4, #ec4899, #f97316);
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        transition: transform 0.12s;
      }
      .wren-rainbow-btn:hover { transform: scale(1.07); }
      .wren-rainbow-inner {
        width: 100%;
        height: 100%;
        border-radius: 9.5px;
        background: var(--bg);
        color: var(--text);
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .wren-rainbow-btn.active .wren-rainbow-inner {
        background: transparent;
        color: #ffffff;
      }

      .wren-drawer {
        margin-top: 13px;
        padding: 12px 14px;
        border-radius: 18px;
        background: var(--bg-drawer);
        border: 1px solid var(--border);
        font-size: 13px;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .wren-drawer-label {
        font-size: 11px;
        font-weight: 700;
        color: var(--pos-text);
        display: flex;
        align-items: center;
        justify-content: space-between;
      }
      .wren-ctx-mark {
        background: rgba(200, 90, 35, 0.16);
        color: inherit;
        padding: 0 4px;
        border-radius: 6px;
        font-weight: 600;
      }
      .wren-loading {
        display: flex;
        align-items: center;
        gap: 8px;
        color: var(--text-muted);
        font-size: 12.5px;
      }
      .wren-spinner {
        width: 13px;
        height: 13px;
        border-radius: 50%;
        border: 2px solid var(--border);
        border-top-color: var(--brand);
        animation: wrenSpin 0.65s linear infinite;
      }
      @keyframes wrenSpin { to { transform: rotate(360deg); } }
      .wren-primary-btn {
        margin-top: 6px;
        appearance: none;
        border: none;
        background: linear-gradient(135deg, #d9652b, #b44918);
        color: #ffffff;
        font-weight: 600;
        font-size: 12.3px;
        padding: 7.5px 14px;
        border-radius: 999px;
        cursor: pointer;
        width: 100%;
      }
      .wren-kw-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 6px 10px;
        border-radius: 14px;
        background: var(--bg);
        border: 1px solid var(--border);
        font-size: 12.3px;
      }
      .wren-mini-save {
        appearance: none;
        border: 1px solid var(--border);
        background: var(--bg-soft);
        color: var(--text);
        border-radius: 999px;
        padding: 2.5px 10px;
        font-size: 11px;
        font-weight: 600;
        cursor: pointer;
        white-space: nowrap;
      }
      .wren-page-pill {
        position: fixed;
        right: 16px;
        bottom: 24px;
        display: none;
        align-items: center;
        gap: 6px;
        padding: 7px 13px;
        border-radius: 999px;
        background: var(--bg);
        color: var(--text);
        border: 1px solid var(--border);
        box-shadow: var(--shadow);
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        pointer-events: auto;
        user-select: none;
      }
      .wren-page-pill.active {
        border-color: var(--brand);
        color: var(--brand);
      }

      /* True 26px Large-Rounded Floating Extension Popup Layer (Toolbar Icon Toggle) */
      .wren-top-panel {
        position: fixed;
        top: 12px;
        right: 14px;
        width: 358px;
        max-width: calc(100vw - 24px);
        max-height: calc(100vh - 24px);
        overflow-y: auto;
        display: none;
        flex-direction: column;
        gap: 10px;
        padding: 14px 14px 15px;
        background: var(--panel-canvas);
        color: var(--text);
        border-radius: 26px;
        box-shadow: var(--panel-shadow);
        pointer-events: auto;
        user-select: none;
        font-size: 12.8px;
        line-height: 1.45;
        transform-origin: top right;
        animation: wrenPanelPop 0.16s cubic-bezier(0.16, 1, 0.3, 1);
      }
      @keyframes wrenPanelPop {
        from { opacity: 0; transform: translateY(-6px) scale(0.96); }
        to { opacity: 1; transform: translateY(0) scale(1); }
      }
      .wtp-topbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 0 2px 2px;
      }
      .wtp-brand {
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .wtp-brand img {
        width: 28px;
        height: 28px;
        display: block;
        filter: drop-shadow(0 3px 7px rgba(140, 62, 20, 0.22));
      }
      .wtp-title {
        font-size: 15.5px;
        font-weight: 760;
        letter-spacing: -0.02em;
      }
      .wtp-ver {
        font-size: 10.2px;
        font-weight: 650;
        color: var(--pos-text);
        background: var(--pos-bg);
        padding: 1px 7px;
        border-radius: 999px;
      }
      .wtp-right {
        display: flex;
        align-items: center;
        gap: 6px;
      }
      .wtp-host-pill {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        background: var(--panel-card);
        box-shadow: var(--panel-card-shadow);
        padding: 4px 8px 4px 10px;
        border-radius: 999px;
        font-size: 11.3px;
        color: var(--text-muted);
        max-width: 154px;
        min-height: 28px;
      }
      .wtp-host-name {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-weight: 550;
      }
      .wtp-circle-btn {
        appearance: none;
        border: none;
        width: 28px;
        height: 28px;
        border-radius: 50%;
        background: var(--panel-card);
        box-shadow: var(--panel-card-shadow);
        color: var(--text-muted);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        padding: 0;
        transition: color 0.14s, transform 0.1s;
      }
      .wtp-circle-btn:hover { color: var(--text); }
      .wtp-circle-btn:active { transform: scale(0.93); }
      .wtp-switch {
        position: relative;
        display: inline-block;
        width: 32px;
        height: 18px;
        flex-shrink: 0;
      }
      .wtp-switch input { opacity: 0; width: 0; height: 0; margin: 0; }
      .wtp-slider {
        position: absolute;
        inset: 0;
        cursor: pointer;
        background: var(--panel-slider);
        border-radius: 999px;
        transition: background 0.18s ease;
      }
      .wtp-slider::before {
        content: "";
        position: absolute;
        width: 14px;
        height: 14px;
        left: 2px;
        top: 2px;
        background: #ffffff;
        border-radius: 50%;
        box-shadow: 0 1px 2px rgba(0, 0, 0, 0.22);
        transition: transform 0.18s cubic-bezier(0.2, 0.85, 0.32, 1.2);
      }
      .wtp-switch input:checked + .wtp-slider {
        background: linear-gradient(135deg, #d9652b, #b44918);
      }
      .wtp-switch input:checked + .wtp-slider::before {
        transform: translateX(14px);
      }
      .wtp-search {
        display: flex;
        align-items: center;
        background: var(--panel-card);
        box-shadow: var(--panel-card-shadow);
        border-radius: 999px;
        padding: 4px 5px 4px 13px;
        gap: 7px;
      }
      .wtp-search svg { color: var(--text-muted); flex-shrink: 0; }
      .wtp-search input {
        border: none;
        outline: none;
        background: transparent;
        color: var(--text);
        font-size: 12.6px;
        flex: 1;
        padding: 4.5px 0;
        font-family: inherit;
      }
      .wtp-search input::placeholder { color: var(--text-muted); }
      .wtp-pill-btn {
        appearance: none;
        border: none;
        background: var(--panel-subtle);
        color: var(--text);
        font-weight: 650;
        font-size: 11.4px;
        padding: 5px 12px;
        border-radius: 999px;
        cursor: pointer;
        transition: background 0.13s, color 0.13s;
      }
      .wtp-pill-btn:hover { background: var(--pos-bg); color: var(--pos-text); }
      .wtp-quick-res {
        display: none;
        background: var(--panel-card);
        box-shadow: var(--panel-card-shadow);
        border-radius: 20px;
        padding: 11px 14px;
        user-select: text;
      }
      .wtp-pos-tag {
        display: inline-block;
        background: var(--pos-bg);
        color: var(--pos-text);
        font-size: 11px;
        font-weight: 700;
        padding: 1.5px 8px;
        border-radius: 999px;
        margin-right: 6px;
      }
      .wtp-card {
        background: var(--panel-card);
        border-radius: 22px;
        box-shadow: var(--panel-card-shadow);
        padding: 12px 13px;
      }
      .wtp-hero-btn {
        appearance: none;
        border: none;
        width: 100%;
        padding: 10.5px 15px;
        border-radius: 999px;
        background: linear-gradient(135deg, #d9652b 0%, #b44918 100%);
        box-shadow: 0 5px 14px -4px rgba(168, 69, 22, 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.22);
        color: #ffffff;
        font-weight: 650;
        font-size: 13.2px;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: space-between;
        transition: transform 0.12s, filter 0.15s;
      }
      .wtp-hero-btn:hover { filter: brightness(1.05); }
      .wtp-hero-btn:active { transform: scale(0.988); }
      .wtp-hero-btn.active {
        background: linear-gradient(135deg, #3b2114 0%, #592e18 100%);
        box-shadow: 0 0 0 1.5px #eb8d58;
        color: #fdeee0;
      }
      .wtp-hero-left {
        display: inline-flex;
        align-items: center;
        gap: 8px;
      }
      .wtp-keycap {
        font-size: 10.8px;
        font-weight: 650;
        padding: 1.5px 8px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.2);
        letter-spacing: 0.03em;
      }
      .wtp-grid-row {
        display: grid;
        grid-template-columns: 60px minmax(0, 1fr);
        align-items: center;
        gap: 10px;
        margin-top: 9px;
      }
      .wtp-flex-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        margin-top: 9px;
      }
      .wtp-label {
        font-size: 11.8px;
        font-weight: 560;
        color: var(--text-muted);
        white-space: nowrap;
      }
      .wtp-seg {
        display: grid;
        grid-auto-flow: column;
        grid-auto-columns: 1fr;
        width: 100%;
        background: var(--panel-subtle);
        padding: 3px;
        border-radius: 999px;
        gap: 2px;
      }
      .wtp-seg button {
        appearance: none;
        border: none;
        background: transparent;
        color: var(--text-muted);
        font-size: 11.4px;
        font-weight: 620;
        padding: 4.5px 7px;
        border-radius: 999px;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 3.5px;
        white-space: nowrap;
        font-family: inherit;
        transition: background 0.14s, color 0.14s, box-shadow 0.14s;
      }
      .wtp-seg button:hover { color: var(--text); }
      .wtp-seg button.active {
        background: var(--panel-card);
        color: var(--pos-text);
        box-shadow: 0 1px 2.5px rgba(0, 0, 0, 0.08);
      }
      .wtp-link-pill {
        appearance: none;
        border: none;
        background: var(--panel-subtle);
        color: var(--pos-text);
        font-size: 11px;
        font-weight: 650;
        padding: 2.5px 9px;
        border-radius: 999px;
        margin-left: 6px;
        cursor: pointer;
        font-family: inherit;
      }
      .wtp-link-pill:hover { background: var(--pos-bg); }
      .wtp-bento {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 9px;
      }
      .wtp-bento-card {
        appearance: none;
        border: none;
        text-align: left;
        background: var(--panel-card);
        box-shadow: var(--panel-card-shadow);
        border-radius: 22px;
        padding: 11px 14px;
        cursor: pointer;
        display: flex;
        flex-direction: column;
        gap: 3px;
        color: var(--text);
        font-family: inherit;
        transition: transform 0.12s, box-shadow 0.14s;
      }
      .wtp-bento-card:hover {
        transform: translateY(-1px);
        box-shadow: 0 6px 16px -6px rgba(200, 90, 35, 0.22), 0 0 0 1px rgba(200, 90, 35, 0.3);
      }
      .wtp-bento-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 11.4px;
        font-weight: 600;
        color: var(--text-muted);
      }
      .wtp-bento-val {
        font-size: 16.5px;
        font-weight: 760;
        letter-spacing: -0.02em;
        margin-top: 1px;
      }
      .wtp-bento-sub {
        font-size: 11.1px;
        color: var(--text-muted);
        display: flex;
        align-items: center;
        gap: 5px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .wtp-dot {
        width: 6.5px;
        height: 6.5px;
        border-radius: 50%;
        background: var(--warn);
        flex-shrink: 0;
      }
      .wtp-dot.ok { background: var(--ok); }
    `;

    triggerBtn = document.createElement("button");
    triggerBtn.className = "wren-trigger";
    triggerBtn.title = "Wren 查词 / 翻译 (Alt+W)";
    triggerBtn.innerHTML = `<img src="${WREN_ICON_DATA_URI}" alt="" aria-hidden="true" />`;

    triggerBtn.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    triggerBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (pendingSelection) {
        const sel = pendingSelection;
        hideTrigger();
        openLookupCard(sel);
      }
    });

    cardEl = document.createElement("div");
    cardEl.className = "wren-card";
    cardEl.addEventListener("mousedown", (e) => e.stopPropagation());
    cardEl.addEventListener("mouseup", (e) => e.stopPropagation());

    pillEl = document.createElement("button");
    pillEl.className = "wren-page-pill";
    pillEl.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      toggleBilingualPage();
    });

    topPanelEl = document.createElement("div");
    topPanelEl.className = "wren-top-panel";
    topPanelEl.addEventListener("mousedown", (e) => e.stopPropagation());
    topPanelEl.addEventListener("mouseup", (e) => e.stopPropagation());
    topPanelEl.addEventListener("click", (e) => e.stopPropagation());
    initTopPanelDOM();

    shadowRoot.append(style, triggerBtn, cardEl, pillEl, topPanelEl);
    document.documentElement.appendChild(shadowHost);
    updateFloatingPill();
  }

  function formatCompactMod(mod, mac) {
    if (mod === "Control") return mac ? "⌃" : "Ctrl";
    if (mod === "Shift") return mac ? "⇧" : "Shift";
    if (mod === "Meta") return mac ? "⌘" : "Win";
    return mac ? "⌥" : "Alt";
  }

  function formatCompactBinding(binding, mac) {
    if (!binding || binding.kind === "none") return "已关闭";
    if (binding.kind === "tap") return `按 ${formatCompactMod(binding.modifier || "Alt", mac)}`;
    if (binding.kind === "double_tap") return `双击 ${formatCompactMod(binding.modifier || "Alt", mac)}`;
    if (binding.kind === "combo") {
      const parts = [];
      if (binding.ctrl) parts.push(mac ? "⌃" : "Ctrl");
      if (binding.alt) parts.push(mac ? "⌥" : "Alt");
      if (binding.shift) parts.push(mac ? "⇧" : "Shift");
      if (binding.meta) parts.push(mac ? "⌘" : "Win");
      const k = String(binding.key || binding.code?.replace(/^Key/, "") || "").toUpperCase();
      if (k) parts.push(k);
      return mac ? parts.join("") : parts.join("+");
    }
    return "快捷键";
  }

  function initTopPanelDOM() {
    if (!topPanelEl) return;
    topPanelEl.innerHTML = `
      <header class="wtp-topbar">
        <div class="wtp-brand">
          <img src="${WREN_ICON_DATA_URI}" alt="Wren" />
          <span class="wtp-title">Wren</span>
          <span class="wtp-ver">0.0.12</span>
        </div>
        <div class="wtp-right">
          <div class="wtp-host-pill" title="在当前网站启用或暂停 Wren">
            <span class="wtp-host-name" data-wtp="host"></span>
            <label class="wtp-switch">
              <input type="checkbox" data-wtp="site-toggle" checked />
              <span class="wtp-slider"></span>
            </label>
          </div>
          <button type="button" class="wtp-circle-btn" data-wtp-opt="#prefs" title="打开 Wren 设置中心">
            <svg width="14.5" height="14.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="3"></circle>
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
            </svg>
          </button>
        </div>
      </header>

      <div class="wtp-search">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="11" cy="11" r="8"></circle>
          <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
        </svg>
        <input type="text" data-wtp="q-input" placeholder="输入单词或句子即时查词翻译…" />
        <button type="button" class="wtp-pill-btn" data-wtp="q-btn">查询</button>
      </div>
      <div class="wtp-quick-res" data-wtp="q-res"></div>

      <section class="wtp-card">
        <button type="button" class="wtp-hero-btn" data-wtp="bi-btn">
          <span class="wtp-hero-left">
            <svg width="15.5" height="15.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
              <path d="m5 8 6 6"></path>
              <path d="m4 14 6-6 2-3"></path>
              <path d="M2 5h12"></path>
              <path d="M7 2h1"></path>
              <path d="m22 22-5-10-5 10"></path>
              <path d="M14 18h6"></path>
            </svg>
            <span data-wtp="bi-text">开启本页双语对照</span>
          </span>
          <span class="wtp-keycap" data-wtp="bi-key">⌥T</span>
        </button>

        <div class="wtp-grid-row" style="margin-top:11px;">
          <span class="wtp-label">全文引擎</span>
          <div class="wtp-seg" data-wtp-seg="engine">
            <button type="button" data-val="google_fast">
              <svg width="11.5" height="11.5" viewBox="0 0 24 24" fill="currentColor" stroke="none">
                <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon>
              </svg>
              <span>极速</span>
            </button>
            <button type="button" data-val="deepseek">DeepSeek</button>
            <button type="button" data-val="openai">OpenAI</button>
          </div>
        </div>

        <div class="wtp-grid-row">
          <span class="wtp-label">对照模式</span>
          <div class="wtp-seg" data-wtp-seg="display">
            <button type="button" data-val="dual">双语对照</button>
            <button type="button" data-val="target_only">仅看译文</button>
          </div>
        </div>
      </section>

      <section class="wtp-card" style="padding:10px 13px;">
        <div class="wtp-grid-row" style="margin-top:0;">
          <span class="wtp-label">划词触发</span>
          <div class="wtp-seg" data-wtp-seg="trigger">
            <button type="button" data-val="icon">浮标</button>
            <button type="button" data-val="instant">即弹</button>
            <button type="button" data-val="alt_only" data-wtp="alt-only-label">仅 ⌥触发</button>
          </div>
        </div>

        <div class="wtp-flex-row">
          <span class="wtp-label">
            选后查词
            <button type="button" class="wtp-link-pill" data-wtp-opt="#shortcuts">
              <span data-wtp="sel-sc">按 ⌥</span> ↗
            </button>
          </span>
          <span style="font-size:11.2px;color:var(--text-muted);" data-wtp="hold-hint">按住 ⌥ 点词/划词</span>
        </div>

        <div class="wtp-flex-row">
          <span class="wtp-label">
            生词高亮
            <button type="button" class="wtp-link-pill" data-wtp-opt="#highlight">
              <span data-wtp="hl-style">高亮</span> ↗
            </button>
          </span>
          <label class="wtp-switch">
            <input type="checkbox" data-wtp="hl-toggle" checked />
            <span class="wtp-slider"></span>
          </label>
        </div>
      </section>

      <div class="wtp-bento">
        <button type="button" class="wtp-bento-card" data-wtp-opt="#vocab">
          <div class="wtp-bento-head">
            <span>生词本与闪卡</span>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
              <path d="M5 12h14"></path>
              <path d="m12 5 7 7-7 7"></path>
            </svg>
          </div>
          <div class="wtp-bento-val"><span data-wtp="vocab-count">0</span> 词</div>
          <div class="wtp-bento-sub" data-wtp="hl-stat">本页命中 0 词</div>
        </button>

        <button type="button" class="wtp-bento-card" data-wtp-opt="#api">
          <div class="wtp-bento-head">
            <span>卡片 AI 引擎</span>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 2v4"></path>
              <path d="M12 18v4"></path>
              <path d="m4.93 4.93 2.83 2.83"></path>
              <path d="m16.24 16.24 2.83 2.83"></path>
              <path d="M2 12h4"></path>
              <path d="M18 12h4"></path>
            </svg>
          </div>
          <div class="wtp-bento-val" data-wtp="ai-label">DeepSeek</div>
          <div class="wtp-bento-sub">
            <span class="wtp-dot" data-wtp="key-dot"></span>
            <span data-wtp="key-text">检查本地密钥</span>
          </div>
        </button>
      </div>
    `;

    topPanelEl.querySelectorAll("[data-wtp-opt]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const hash = btn.getAttribute("data-wtp-opt") || "";
        hideTopPanel();
        sendBg("WREN_OPEN_OPTIONS", { hash });
      });
    });

    const savePanelPatch = async (patch) => {
      const resp = await sendBg("WREN_SAVE_SETTINGS", { settings: patch });
      if (resp?.ok && resp.data) {
        settings = { ...settings, ...resp.data };
      } else {
        settings = { ...settings, ...patch };
      }
      renderTopPanelState();
    };

    topPanelEl.querySelector('[data-wtp-seg="engine"]').addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-val]");
      if (!btn) return;
      const engine = btn.dataset.val;
      const patch = { pageTranslateEngine: engine };
      if (engine === "deepseek" || engine === "openai") patch.activeProvider = engine;
      savePanelPatch(patch);
    });

    topPanelEl.querySelector('[data-wtp-seg="display"]').addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-val]");
      if (!btn) return;
      savePanelPatch({ bilingualDisplay: btn.dataset.val });
    });

    topPanelEl.querySelector('[data-wtp-seg="trigger"]').addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-val]");
      if (!btn) return;
      savePanelPatch({ triggerMode: btn.dataset.val });
    });

    topPanelEl.querySelector('[data-wtp="bi-btn"]').addEventListener("click", () => {
      toggleBilingualPage();
      renderTopPanelState();
    });

    topPanelEl.querySelector('[data-wtp="site-toggle"]').addEventListener("change", (e) => {
      const host = (location.hostname || "").toLowerCase();
      if (!host) return;
      const set = new Set((settings.disabledDomains || []).map((d) => d.toLowerCase()));
      if (e.target.checked) set.delete(host);
      else set.add(host);
      savePanelPatch({ disabledDomains: [...set] });
    });

    topPanelEl.querySelector('[data-wtp="hl-toggle"]').addEventListener("change", (e) => {
      savePanelPatch({ autoHighlightVocab: Boolean(e.target.checked) });
    });

    const qInput = topPanelEl.querySelector('[data-wtp="q-input"]');
    const qBtn = topPanelEl.querySelector('[data-wtp="q-btn"]');
    const qRes = topPanelEl.querySelector('[data-wtp="q-res"]');

    const runPanelQuickLookup = async () => {
      const raw = qInput.value.trim();
      if (!raw) return;
      const cls = classifySelection(raw);
      qRes.style.display = "block";
      qRes.textContent = "查询中…";

      if (cls.kind === "word" || cls.kind === "phrase") {
        const resp = await sendBg("WREN_QUICK_WORD", { payload: { word: cls.text } });
        if (!resp?.ok) {
          qRes.textContent = resp?.error || "查询失败";
          return;
        }
        const d = resp.data;
        const summaryMeaning = (d.defs || []).map((x) => `${x.pos} ${x.meaning}`).join("  ");
        qRes.innerHTML = "";

        const headRow = document.createElement("div");
        headRow.style.cssText =
          "display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;";
        const leftTitle = document.createElement("div");
        const strong = document.createElement("strong");
        strong.style.fontSize = "15px";
        strong.textContent = d.word;
        const ipa = document.createElement("span");
        ipa.style.cssText = "color:var(--text-muted);font-size:11.5px;margin-left:6px;";
        ipa.textContent = d.usPhonetic || "";
        leftTitle.append(strong, ipa);

        const saveBtn = document.createElement("button");
        saveBtn.type = "button";
        saveBtn.className = "wtp-pill-btn";
        const alreadySaved = Boolean(vocabMatcher?.matchWord?.(d.lemma || d.word));
        saveBtn.textContent = alreadySaved ? "♥ 已收藏" : "♡ 收藏";
        saveBtn.disabled = alreadySaved;
        saveBtn.addEventListener("click", async () => {
          const saved = await sendBg("WREN_SAVE_VOCAB", {
            payload: {
              word: d.word,
              lemma: d.lemma,
              phonetic: d.usPhonetic,
              pos: d.defs?.[0]?.pos || "",
              contextMeaning: summaryMeaning,
              coreMeanings: (d.defs || []).map((x) => `${x.pos} ${x.meaning}`),
              sourceUrl: location.href,
              sourceTitle: document.title
            }
          });
          if (saved?.ok && Array.isArray(saved.data?.list)) {
            vocabList = saved.data.list;
            vocabMatcher = buildVocabMatcher(vocabList);
            renderTopPanelState();
          }
          saveBtn.textContent = "♥ 已收藏";
          saveBtn.disabled = true;
        });
        headRow.append(leftTitle, saveBtn);
        qRes.appendChild(headRow);

        if (d.defs?.length) {
          for (const def of d.defs.slice(0, 3)) {
            const line = document.createElement("div");
            line.style.marginTop = "4px";
            const tag = document.createElement("span");
            tag.className = "wtp-pos-tag";
            tag.textContent = def.pos || "释义";
            const txt = document.createElement("span");
            txt.textContent = def.meaning;
            line.append(tag, txt);
            qRes.appendChild(line);
          }
        } else {
          qRes.appendChild(document.createTextNode("未查到简明词义"));
        }
      } else {
        const resp = await sendBg("WREN_QUICK_SENTENCE", { payload: { text: cls.text } });
        qRes.textContent = resp?.ok ? resp.data.translation : resp?.error || "翻译失败";
      }
    };

    qBtn.addEventListener("click", runPanelQuickLookup);
    qInput.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") {
        e.preventDefault();
        runPanelQuickLookup();
      } else if (e.key === "Escape") {
        e.preventDefault();
        hideTopPanel();
      }
    });
  }

  function renderTopPanelState() {
    if (!topPanelEl) return;
    const mac = /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || "");
    const sc = getShortcuts();
    const holdSym = formatCompactMod(sc.holdModifier || "Alt", mac);

    topPanelEl.querySelector('[data-wtp="host"]').textContent = location.hostname || "当前页面";
    topPanelEl.querySelector('[data-wtp="site-toggle"]').checked = isSiteEnabled();

    const biBtn = topPanelEl.querySelector('[data-wtp="bi-btn"]');
    const biText = topPanelEl.querySelector('[data-wtp="bi-text"]');
    biBtn.classList.toggle("active", bilingualActive);
    biText.textContent = bilingualActive
      ? `恢复原文 (${bilingualCompleted}/${bilingualTotal})`
      : "开启本页双语对照";
    topPanelEl.querySelector('[data-wtp="bi-key"]').textContent = formatCompactBinding(sc.toggleBilingual, mac);

    const setSeg = (segName, val) => {
      topPanelEl.querySelectorAll(`[data-wtp-seg="${segName}"] button`).forEach((b) => {
        b.classList.toggle("active", b.dataset.val === val);
      });
    };
    setSeg("engine", settings.pageTranslateEngine || "google_fast");
    setSeg("display", settings.bilingualDisplay || "dual");
    setSeg("trigger", settings.triggerMode || "icon");

    topPanelEl.querySelector('[data-wtp="alt-only-label"]').textContent = `仅 ${holdSym}触发`;
    topPanelEl.querySelector('[data-wtp="sel-sc"]').textContent = formatCompactBinding(sc.selectionLookup, mac);
    topPanelEl.querySelector('[data-wtp="hold-hint"]').textContent = `按住 ${holdSym} 点词/划词`;

    const HL_LABELS = {
      gloss: "右侧注解",
      color: "高亮",
      opacity: "透明度",
      underline: "下划线",
      bold: "粗体"
    };
    topPanelEl.querySelector('[data-wtp="hl-style"]').textContent =
      HL_LABELS[normalizeHighlightStyle(settings.highlightStyle)] || "高亮";
    topPanelEl.querySelector('[data-wtp="hl-toggle"]').checked = Boolean(settings.autoHighlightVocab);

    topPanelEl.querySelector('[data-wtp="vocab-count"]').textContent = String(vocabList.length);
    topPanelEl.querySelector('[data-wtp="hl-stat"]').textContent =
      highlightedUniqueWords.size > 0
        ? `本页命中 ${highlightedUniqueWords.size} 词 · ${highlightedHits.length} 处`
        : "本页命中 0 词";

    const providerId = settings.activeProvider === "openai" ? "openai" : "deepseek";
    const providerLabel = providerId === "openai" ? "OpenAI" : "DeepSeek";
    const hasKey = Boolean((settings.providers?.[providerId]?.apiKey || "").trim());
    topPanelEl.querySelector('[data-wtp="ai-label"]').textContent = providerLabel;
    topPanelEl.querySelector('[data-wtp="key-dot"]').classList.toggle("ok", hasKey);
    topPanelEl.querySelector('[data-wtp="key-text"]').textContent = hasKey ? "本地密钥已就绪" : "点击配置本地 Key";
  }

  function showTopPanel() {
    ensureShadowUI();
    hideTrigger();
    renderTopPanelState();
    topPanelEl.style.display = "flex";
    topPanelOpen = true;
  }

  function hideTopPanel() {
    if (!topPanelEl) return;
    topPanelEl.style.display = "none";
    topPanelOpen = false;
  }

  function toggleTopPanel() {
    if (topPanelOpen && topPanelEl?.style.display !== "none") {
      hideTopPanel();
    } else {
      showTopPanel();
    }
    return topPanelOpen;
  }

  function updateFloatingPill() {
    if (topPanelOpen) renderTopPanelState();
    if (!pillEl) return;
    if (!isSiteEnabled() || !settings.floatingPagePill) {
      pillEl.style.display = "none";
      return;
    }
    pillEl.style.display = "inline-flex";
    pillEl.classList.toggle("active", bilingualActive);
    pillEl.textContent = bilingualActive
      ? `Wren 双语 ${bilingualCompleted}/${bilingualTotal}`
      : "Wren 双语阅读";
  }

  let cardAnchor = null; // { getRect: () => DOMRect|null, lastRect: {left,top,right,bottom}, userDragged: boolean }

  function getTightRangeRect(range) {
    if (!range) return null;
    const clientRects = Array.from(range.getClientRects?.() || []).filter(
      (r) => r.width > 0.5 && r.height > 0.5
    );
    if (clientRects.length > 0) {
      // Anchor to the first line's rect horizontally, and tight vertical bounds
      const first = clientRects[0];
      const last = clientRects[clientRects.length - 1];
      return {
        left: first.left,
        top: first.top,
        right: Math.max(first.right, last.right),
        bottom: last.bottom,
        width: Math.max(first.width, 1),
        height: Math.max(last.bottom - first.top, first.height)
      };
    }
    const r = range.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return null;
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
  }

  function toHostCoords(viewportX, viewportY) {
    if (!shadowHost) return { x: viewportX, y: viewportY };
    const hr = shadowHost.getBoundingClientRect();
    return {
      x: viewportX - hr.left,
      y: viewportY - hr.top
    };
  }

  function hideTrigger() {
    if (triggerBtn) triggerBtn.style.display = "none";
  }

  function hideCard() {
    activeLookupToken += 1;
    cardAnchor = null;
    if (cardEl) cardEl.style.display = "none";
  }

  function positionFloatingElement(el, anchorX, anchorY, estWidth = 34, estHeight = 34) {
    const pad = 10;
    const vx = Math.min(Math.max(pad, anchorX), window.innerWidth - estWidth - pad);
    let vy = anchorY + 6;
    if (vy + estHeight > window.innerHeight - pad) {
      vy = Math.max(pad, anchorY - estHeight - 8);
    }
    const { x, y } = toHostCoords(vx, vy);
    el.style.left = `${Math.round(x)}px`;
    el.style.top = `${Math.round(y)}px`;
  }

  function repositionCardToAnchor() {
    if (!cardEl || cardEl.style.display === "none" || !cardAnchor || cardAnchor.userDragged) {
      return;
    }
    const live = cardAnchor.getRect?.();
    if (live && (live.width > 0 || live.height > 0)) {
      cardAnchor.lastRect = live;
    }
    const ar = cardAnchor.lastRect;
    if (!ar) return;

    // If scrolled completely far out of viewport, hide cleanly
    if (ar.bottom < -40 || ar.top > window.innerHeight + 40) {
      return;
    }

    const pad = 12;
    const gap = 8;
    const cw = cardEl.offsetWidth || 344;
    const ch = cardEl.offsetHeight || 220;

    let vx = Math.min(Math.max(pad, ar.left), Math.max(pad, window.innerWidth - cw - pad));
    let vy = ar.bottom + gap;

    // Flip above the word if overflowing bottom and there is more room above; otherwise clamp inside viewport
    if (vy + ch > window.innerHeight - pad) {
      const aboveY = ar.top - ch - gap;
      if (aboveY >= pad) {
        vy = aboveY;
      } else {
        vy = Math.max(pad, window.innerHeight - ch - pad);
      }
    }

    const { x, y } = toHostCoords(vx, vy);
    cardEl.style.left = `${Math.round(x)}px`;
    cardEl.style.top = `${Math.round(y)}px`;
  }

  function scheduleCardReposition() {
    repositionCardToAnchor();
    requestAnimationFrame(() => {
      repositionCardToAnchor();
    });
  }

  function attachHeaderDrag(dragEl) {
    let dragging = false;
    let startX = 0;
    let startY = 0;
    let origLeft = 0;
    let origTop = 0;
    dragEl.addEventListener("mousedown", (e) => {
      if (e.target.closest("button")) return;
      dragging = true;
      if (cardAnchor) cardAnchor.userDragged = true;
      startX = e.clientX;
      startY = e.clientY;
      const rect = cardEl.getBoundingClientRect();
      const { x, y } = toHostCoords(rect.left, rect.top);
      origLeft = x;
      origTop = y;
      e.preventDefault();
    });
    window.addEventListener("mousemove", (e) => {
      if (!dragging) return;
      const cw = cardEl.offsetWidth || 344;
      const minPos = toHostCoords(6, 6);
      const maxPos = toHostCoords(window.innerWidth - Math.min(cw, 160), window.innerHeight - 60);
      const nx = Math.min(Math.max(minPos.x, origLeft + e.clientX - startX), maxPos.x);
      const ny = Math.min(Math.max(minPos.y, origTop + e.clientY - startY), maxPos.y);
      cardEl.style.left = `${Math.round(nx)}px`;
      cardEl.style.top = `${Math.round(ny)}px`;
    });
    window.addEventListener("mouseup", () => {
      dragging = false;
    });
  }

  function speakText(word, audioUrl = "", lang = "en-US") {
    if (currentAudio) {
      try {
        currentAudio.pause();
      } catch {}
      currentAudio = null;
    }
    const fallbackTts = () => {
      if (globalThis.speechSynthesis) {
        speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(word);
        u.lang = lang;
        u.rate = 0.96;
        speechSynthesis.speak(u);
      }
    };
    if (audioUrl) {
      const audio = new Audio(audioUrl);
      currentAudio = audio;
      audio.play().catch(fallbackTts);
      return;
    }
    fallbackTts();
  }

  // --- Tier-1 Instant + Tier-2 Local-Key AI Word & Sentence Card ---
  async function openLookupCard(selectionInfo) {
    ensureShadowUI();
    const token = ++activeLookupToken;
    const { kind, text, contextSentence, x, y, anchorRect, getAnchorRect, savedEntry } = selectionInfo;
    const aiProviderLabel = settings.activeProvider === "openai" ? "OpenAI" : "DeepSeek";

    const initialRect =
      anchorRect || {
        left: x,
        top: Math.max(0, y - 22),
        right: x + 40,
        bottom: y,
        width: 40,
        height: 22
      };
    cardAnchor = {
      getRect: getAnchorRect || null,
      lastRect: initialRect,
      userDragged: false
    };

    cardEl.style.display = "flex";
    scheduleCardReposition();

    // 1. Word or Short Phrase Mode
    if (kind === "word" || kind === "phrase") {
      const anyRecord = savedEntry || vocabMatcher.findAny(text);
      let quickData = {
        word: text,
        lemma: anyRecord?.lemma || normalizeWord(text),
        usPhonetic: anyRecord?.phonetic || "",
        ukPhonetic: "",
        usAudioUrl: `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(text)}&type=2`,
        ukAudioUrl: `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(text)}&type=1`,
        defs: anyRecord?.contextMeaning
          ? [{ pos: anyRecord.pos || "已存", meaning: anyRecord.contextMeaning }]
          : [],
        wordForms: [],
        examples: [],
        lookupCount: 1
      };

      let quickLoading = quickData.defs.length === 0;
      let aiOpen = Boolean(settings.autoExpandAiInCard);
      let aiLoading = false;
      let aiError = "";
      let aiData = null;
      let dictMoreOpen = false;

      const triggerAiAnalysis = async () => {
        if (aiLoading || aiData) return;
        aiLoading = true;
        aiError = "";
        renderCard();
        const resp = await sendBg("WREN_LOOKUP_WORD", {
          payload: {
            word: text,
            contextSentence,
            pageTitle: document.title
          }
        });
        if (token !== activeLookupToken) return;
        aiLoading = false;
        if (!resp.ok) {
          aiError = resp.error || "AI 语境解析失败";
        } else {
          aiData = resp.data;
          if (aiData.lemma) quickData.lemma = aiData.lemma;
          if (!quickData.usPhonetic && aiData.phonetic) quickData.usPhonetic = aiData.phonetic;
          if (quickData.defs.length === 0 && aiData.contextMeaning) {
            quickData.defs = [{ pos: aiData.pos || "释义", meaning: aiData.contextMeaning }];
          }
        }
        renderCard();
      };

      const renderCard = () => {
        if (token !== activeLookupToken) return;
        const record = vocabMatcher.findAny(quickData.lemma || quickData.word);
        const isFavorited = Boolean(record && !record.mastered);
        const isMastered = Boolean(record && record.mastered);
        const showLemma =
          quickData.lemma &&
          quickData.lemma !== quickData.word.toLowerCase() &&
          !quickData.word.includes(" ");

        cardEl.innerHTML = `
          <div class="wren-top-row">
            <div class="wren-headword-wrap">
              <span class="wren-headword">${escapeHtml(quickData.word)}</span>
              ${showLemma ? `<span class="wren-lemma-chip">${escapeHtml(quickData.lemma)}</span>` : ""}
            </div>
            <div class="wren-top-icons">
              <button class="wren-ghost-icon" data-act="toggle-mastered" title="${isMastered ? "取消已掌握" : "标为已掌握（网页不再高亮）"}">
                ${SVG_CHECK_SQUARE(isMastered)}
              </button>
              <button class="wren-ghost-icon" data-act="toggle-fav" title="${isFavorited ? "从生词本移除" : "加入生词本并跨网页高亮"}">
                ${SVG_HEART(isFavorited)}
              </button>
            </div>
          </div>

          <div class="wren-audio-row">
            <button class="wren-accent-pill" data-act="speak-us" title="美式发音">US</button>
            <button class="wren-speaker-circle" data-act="speak-us" title="播放发音">${SVG_SPEAKER}</button>
            ${quickData.usPhonetic ? `<span class="wren-ipa">${escapeHtml(quickData.usPhonetic)}</span>` : ""}
            ${
              quickData.ukPhonetic
                ? `<button class="wren-accent-pill" data-act="speak-uk" title="英式发音" style="margin-left:4px;">UK</button>`
                : ""
            }
          </div>

          <div class="wren-defs-list">
            ${
              quickLoading
                ? `<div class="wren-loading"><span class="wren-spinner"></span><span>查词中…</span></div>`
                : quickData.defs.length > 0
                  ? quickData.defs
                      .map(
                        (d) => `
                        <div class="wren-def-row">
                          <span class="wren-pos-pill">${escapeHtml(d.pos || "释义")}</span>
                          <span class="wren-def-meaning">${escapeHtml(d.meaning)}</span>
                        </div>`
                      )
                      .join("")
                  : `<div style="color:var(--text-muted);font-size:13px;">点右下角彩色 AI 按钮获取上下文语境释义</div>`
            }
          </div>

          ${
            dictMoreOpen
              ? `<div class="wren-drawer">
                  <div class="wren-drawer-label"><span>词形变化与双语例句</span></div>
                  ${
                    quickData.wordForms?.length
                      ? `<div style="font-size:12px;color:var(--text-muted);">${escapeHtml(quickData.wordForms.join(" · "))}</div>`
                      : ""
                  }
                  ${
                    quickData.examples?.length
                      ? quickData.examples
                          .map(
                            (ex) => `
                            <div style="font-size:12.4px;">
                              <div>${escapeHtml(ex.en)}</div>
                              <div style="color:var(--text-muted);">${escapeHtml(ex.zh)}</div>
                            </div>`
                          )
                          .join("")
                      : !quickData.wordForms?.length
                        ? `<div style="color:var(--text-muted);font-size:12.3px;">暂无更多词典扩展条，可点左侧彩色 AI 按钮看当前原句精析。</div>`
                        : ""
                  }
                </div>`
              : ""
          }

          ${
            aiOpen
              ? `<div class="wren-drawer">
                  <div class="wren-drawer-label">
                    <span>✨ ${escapeHtml(aiData?.provider || aiProviderLabel)} 语境精析</span>
                    ${aiData?.pos ? `<span>${escapeHtml(aiData.pos)}</span>` : ""}
                  </div>
                  ${
                    aiLoading
                      ? `<div class="wren-loading"><span class="wren-spinner"></span><span>正在结合当前句子解析…</span></div>`
                      : aiError
                        ? `<div style="color:#dc2626;font-size:12.4px;">
                            <div>${escapeHtml(aiError)}</div>
                            ${
                              /API Key|密钥|401/.test(aiError)
                                ? `<button class="wren-primary-btn" data-act="open-api">去填入本地 ${escapeHtml(aiProviderLabel)} API Key →</button>`
                                : ""
                            }
                          </div>`
                        : aiData
                          ? `
                            <div style="font-size:14.5px;font-weight:700;color:var(--text);">
                              ${escapeHtml(aiData.contextMeaning)}
                            </div>
                            ${
                              contextSentence
                                ? `<div style="font-size:12.4px;line-height:1.52;">
                                    <div>${highlightWordInSentenceHtml(contextSentence, quickData.word)}</div>
                                    ${aiData.contextTranslation ? `<div style="color:var(--text-muted);margin-top:3px;">${escapeHtml(aiData.contextTranslation)}</div>` : ""}
                                  </div>`
                                : ""
                            }
                            ${
                              aiData.grammarNote
                                ? `<div style="font-size:12px;color:var(--text-muted);border-left:2px solid var(--brand);padding-left:8px;">${escapeHtml(aiData.grammarNote)}</div>`
                                : ""
                            }
                          `
                          : ""
                  }
                </div>`
              : ""
          }

          <div class="wren-bottom-bar">
            <span class="wren-count-pill" title="你在本机累计查询该词的次数">
              ${SVG_CLOCK}
              <span>${Number(quickData.lookupCount || 1)}</span>
            </span>
            <div class="wren-bottom-actions">
              <button class="wren-rainbow-btn ${aiOpen ? "active" : ""}" data-act="toggle-ai" title="调用本地 ${escapeHtml(aiProviderLabel)} Key 做上下文语境精析">
                <span class="wren-rainbow-inner">${SVG_AI_FOCUS}</span>
              </button>
              <button class="wren-ghost-icon" data-act="toggle-dict" title="查看词形变化与词典例句">
                ${SVG_BOOK_SPARK}
              </button>
              <button class="wren-ghost-icon" data-act="open-settings" title="Wren 本地 API 与阅读偏好设置">
                ${SVG_SLIDERS}
              </button>
            </div>
          </div>
        `;

        const dragRow = cardEl.querySelector(".wren-top-row");
        if (dragRow) attachHeaderDrag(dragRow);

        cardEl.querySelectorAll('[data-act="speak-us"]').forEach((b) => {
          b.addEventListener("click", () => speakText(quickData.word, quickData.usAudioUrl, "en-US"));
        });
        cardEl.querySelector('[data-act="speak-uk"]')?.addEventListener("click", () => {
          speakText(quickData.word, quickData.ukAudioUrl, "en-GB");
        });

        cardEl.querySelector('[data-act="toggle-ai"]')?.addEventListener("click", () => {
          aiOpen = !aiOpen;
          if (aiOpen && !aiData && !aiLoading) {
            triggerAiAnalysis();
          } else {
            renderCard();
          }
        });

        cardEl.querySelector('[data-act="toggle-dict"]')?.addEventListener("click", () => {
          dictMoreOpen = !dictMoreOpen;
          renderCard();
        });

        cardEl.querySelector('[data-act="open-settings"]')?.addEventListener("click", () => {
          sendBg("WREN_OPEN_OPTIONS", { hash: "#prefs" });
        });
        cardEl.querySelector('[data-act="open-api"]')?.addEventListener("click", () => {
          sendBg("WREN_OPEN_OPTIONS", { hash: "#api" });
        });

        const buildSavePayload = (masteredFlag) => ({
          word: quickData.word,
          lemma: quickData.lemma || normalizeWord(quickData.word),
          phonetic: quickData.usPhonetic,
          pos: aiData?.pos || quickData.defs?.[0]?.pos || "",
          contextMeaning:
            aiData?.contextMeaning ||
            quickData.defs.map((d) => `${d.pos} ${d.meaning}`).slice(0, 2).join("；") ||
            "已收藏",
          coreMeanings: quickData.defs.map((d) => `${d.pos} ${d.meaning}`),
          contextSentence: contextSentence || "",
          contextTranslation: aiData?.contextTranslation || "",
          sourceUrl: location.href,
          sourceTitle: document.title,
          mastered: masteredFlag
        });

        cardEl.querySelector('[data-act="toggle-fav"]')?.addEventListener("click", async () => {
          if (isFavorited && record) {
            const resp = await sendBg("WREN_REMOVE_VOCAB", { idOrWord: record.id });
            if (resp.ok) {
              vocabList = resp.data;
              vocabMatcher = buildVocabMatcher(vocabList);
              refreshPageHighlights();
              renderCard();
            }
          } else {
            const resp = await sendBg("WREN_SAVE_VOCAB", { payload: buildSavePayload(false) });
            if (resp.ok) {
              vocabList = resp.data.list;
              vocabMatcher = buildVocabMatcher(vocabList);
              refreshPageHighlights();
              renderCard();
            }
          }
        });

        cardEl.querySelector('[data-act="toggle-mastered"]')?.addEventListener("click", async () => {
          if (isMastered && record) {
            const resp = await sendBg("WREN_REMOVE_VOCAB", { idOrWord: record.id });
            if (resp.ok) {
              vocabList = resp.data;
              vocabMatcher = buildVocabMatcher(vocabList);
              refreshPageHighlights();
              renderCard();
            }
          } else {
            const resp = await sendBg("WREN_SAVE_VOCAB", { payload: buildSavePayload(true) });
            if (resp.ok) {
              vocabList = resp.data.list;
              vocabMatcher = buildVocabMatcher(vocabList);
              refreshPageHighlights();
              renderCard();
            }
          }
        });
        scheduleCardReposition();
      };

      renderCard();

      //  Tier-1 Dictionary Lookup
      sendBg("WREN_QUICK_WORD", { payload: { word: text } }).then((qResp) => {
        if (token !== activeLookupToken) return;
        quickLoading = false;
        if (qResp?.ok && qResp.data) {
          quickData = {
            ...quickData,
            ...qResp.data,
            defs: qResp.data.defs?.length ? qResp.data.defs : quickData.defs
          };
        }
        renderCard();
      });

      if (aiOpen) {
        triggerAiAnalysis();
      }
      return;
    }

    // 2. Sentence / Paragraph Selection Mode (Fast Translation  + Rainbow AI Syntax Breakdown!)
    let fastTrans = "";
    let fastLoading = true;
    let aiOpen = Boolean(settings.autoExpandAiInCard);
    let aiLoading = false;
    let aiData = null;
    let aiError = "";

    const runSentenceAi = async () => {
      if (aiLoading || aiData) return;
      aiLoading = true;
      aiError = "";
      renderSentence();
      const resp = await sendBg("WREN_LOOKUP_SENTENCE", {
        payload: { text, pageTitle: document.title }
      });
      if (token !== activeLookupToken) return;
      aiLoading = false;
      if (!resp.ok) aiError = resp.error || "AI 解析失败";
      else aiData = resp.data;
      renderSentence();
    };

    const renderSentence = () => {
      if (token !== activeLookupToken) return;
      const shownTrans = aiData?.translation || fastTrans;
      cardEl.innerHTML = `
        <div class="wren-top-row">
          <span style="font-size:13px;font-weight:700;color:var(--text-muted);">
            ${aiData ? `✨ ${escapeHtml(aiData.provider)} 精译` : "⚡ 极速译文"}
          </span>
          <div class="wren-top-icons">
            ${
              shownTrans
                ? `<button class="wren-accent-pill" data-act="copy" style="padding:3px 9px;font-size:11.5px;">复制</button>`
                : ""
            }
          </div>
        </div>

        <div style="margin-top:10px;font-size:14.5px;line-height:1.6;color:var(--text);">
          ${
            fastLoading && !shownTrans
              ? `<div class="wren-loading"><span class="wren-spinner"></span><span>极速翻译中…</span></div>`
              : escapeHtml(shownTrans || "点击下方彩色 AI 按钮使用所选模型翻译")
          }
        </div>

        ${
          aiOpen
            ? `<div class="wren-drawer">
                <div class="wren-drawer-label"><span>✨ ${escapeHtml(aiProviderLabel)} 句法拆解与生词提取</span></div>
                ${
                  aiLoading
                    ? `<div class="wren-loading"><span class="wren-spinner"></span><span>正在拆解长难句…</span></div>`
                    : aiError
                      ? `<div style="color:#dc2626;font-size:12.4px;">
                          <div>${escapeHtml(aiError)}</div>
                          ${
                            /API Key|密钥|401/.test(aiError)
                              ? `<button class="wren-primary-btn" data-act="open-api">去配置本地 API Key →</button>`
                              : ""
                          }
                        </div>`
                      : aiData
                        ? `
                          ${aiData.structure ? `<div style="font-size:12.4px;color:var(--text-muted);border-left:2px solid var(--brand);padding-left:8px;">${escapeHtml(aiData.structure)}</div>` : ""}
                          ${(aiData.keyWords || [])
                            .map((kw, idx) => {
                              const saved = Boolean(vocabMatcher.matchWord(kw.lemma || kw.word));
                              return `<div class="wren-kw-row">
                                <div><strong>${escapeHtml(kw.word)}</strong> <span style="color:var(--text-muted);">${escapeHtml(kw.pos || "")}</span> — ${escapeHtml(kw.meaning)}</div>
                                <button class="wren-mini-save" data-kw-idx="${idx}">${saved ? "♥ 已存" : "+ 生词"}</button>
                              </div>`;
                            })
                            .join("")}
                        `
                        : ""
                }
              </div>`
            : ""
        }

        <div class="wren-bottom-bar">
          <span style="font-size:11.5px;color:var(--text-muted);">点彩色按钮拆解句法</span>
          <div class="wren-bottom-actions">
            <button class="wren-rainbow-btn ${aiOpen ? "active" : ""}" data-act="toggle-ai" title="调用 ${escapeHtml(aiProviderLabel)} 拆解句法并提炼生词">
              <span class="wren-rainbow-inner">${SVG_AI_FOCUS}</span>
            </button>
            <button class="wren-ghost-icon" data-act="open-settings" title="设置">
              ${SVG_SLIDERS}
            </button>
          </div>
        </div>
      `;

      const dragRow = cardEl.querySelector(".wren-top-row");
      if (dragRow) attachHeaderDrag(dragRow);
      cardEl.querySelector('[data-act="copy"]')?.addEventListener("click", (e) => {
        navigator.clipboard?.writeText(shownTrans);
        e.currentTarget.textContent = "✓ 已复制";
      });
      cardEl.querySelector('[data-act="toggle-ai"]')?.addEventListener("click", () => {
        aiOpen = !aiOpen;
        if (aiOpen && !aiData && !aiLoading) runSentenceAi();
        else renderSentence();
      });
      cardEl.querySelector('[data-act="open-settings"]')?.addEventListener("click", () => {
        sendBg("WREN_OPEN_OPTIONS", { hash: "#prefs" });
      });
      cardEl.querySelector('[data-act="open-api"]')?.addEventListener("click", () => {
        sendBg("WREN_OPEN_OPTIONS", { hash: "#api" });
      });
      cardEl.querySelectorAll("[data-kw-idx]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const kw = aiData?.keyWords?.[Number(btn.dataset.kwIdx)];
          if (!kw) return;
          const resp = await sendBg("WREN_SAVE_VOCAB", {
            payload: {
              word: kw.word,
              lemma: normalizeWord(kw.lemma || kw.word),
              pos: kw.pos || "",
              contextMeaning: kw.meaning || "",
              contextSentence: text.slice(0, 320),
              contextTranslation: (aiData.translation || fastTrans).slice(0, 320),
              sourceUrl: location.href,
              sourceTitle: document.title
            }
          });
          if (resp.ok) {
            vocabList = resp.data.list;
            vocabMatcher = buildVocabMatcher(vocabList);
            refreshPageHighlights();
            renderSentence();
          }
        });
      });
      scheduleCardReposition();
    };

    renderSentence();
    sendBg("WREN_QUICK_SENTENCE", { payload: { text } }).then((resp) => {
      if (token !== activeLookupToken) return;
      fastLoading = false;
      if (resp?.ok && resp.data?.translation) {
        fastTrans = resp.data.translation;
      }
      renderSentence();
    });
    if (aiOpen) runSentenceAi();
  }

  // --- Caret Point Word Extraction ---
  function caretPointToTextOffset(clientX, clientY) {
    if (document.caretRangeFromPoint) {
      const range = document.caretRangeFromPoint(clientX, clientY);
      if (range && range.startContainer?.nodeType === Node.TEXT_NODE) {
        return { node: range.startContainer, offset: range.startOffset };
      }
    } else if (document.caretPositionFromPoint) {
      const pos = document.caretPositionFromPoint(clientX, clientY);
      if (pos && pos.offsetNode?.nodeType === Node.TEXT_NODE) {
        return { node: pos.offsetNode, offset: pos.offset };
      }
    }
    return null;
  }

  function extractContextFromTextNode(textNode, wordStart, wordEnd) {
    const block =
      textNode.parentElement?.closest("p, li, blockquote, td, dd, h1, h2, h3, h4, article, div") ||
      textNode.parentElement;
    const nodeText = textNode.nodeValue || "";
    const localSentence = extractContextSentence(nodeText, wordStart, wordEnd);
    if (localSentence.split(/\s+/).length >= 5 || !block) {
      return localSentence;
    }
    const blockText = (block.innerText || block.textContent || "").replace(/\s+/g, " ").trim();
    const targetWord = nodeText.slice(wordStart, wordEnd);
    const idx = blockText.indexOf(targetWord);
    if (idx >= 0) {
      return extractContextSentence(blockText, idx, idx + targetWord.length);
    }
    return localSentence;
  }

  // --- Five-Mode Vocabulary Auto-Highlighter (CSS.highlights + Reversible <wren-hl> for Bold & Right-Gloss) ---
  function shouldSkipNode(node) {
    let el = node.parentElement;
    while (el) {
      if (SKIP_TAGS.has(el.tagName)) return true;
      if (el.tagName === "WREN-HL") return true;
      if (el.id === "wren-ext-host") return true;
      if (el.isContentEditable) return true;
      if (el.dataset?.wrenBilingual === "1") return true;
      el = el.parentElement;
    }
    return false;
  }

  function clearDomHighlights() {
    if (!document.body) return;
    const nodes = document.querySelectorAll("wren-hl");
    if (nodes.length === 0) return;
    isApplyingHighlights = true;
    try {
      const parents = new Set();
      nodes.forEach((el) => {
        const orig = el.dataset.wrenOrig || el.textContent || "";
        const p = el.parentNode;
        if (p) {
          parents.add(p);
          el.replaceWith(document.createTextNode(orig));
        }
      });
      parents.forEach((p) => {
        try {
          p.normalize();
        } catch {}
      });
    } finally {
      isApplyingHighlights = false;
      if (topPanelOpen) renderTopPanelState();
    }
  }

  function refreshPageHighlights() {
    ensurePageStyle();
    clearDomHighlights();
    if (CSS?.highlights) {
      CSS.highlights.delete("wren-vocab");
    }
    highlightedHits = [];
    highlightedUniqueWords = new Set();

    if (!isSiteEnabled() || !settings.autoHighlightVocab || vocabMatcher.size === 0 || !document.body) {
      return;
    }

    const mode = normalizeHighlightStyle(settings.highlightStyle);
    const useDomWrapper = mode === "bold" || mode === "gloss" || mode === "underline" || !CSS?.highlights;

    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || node.nodeValue.length < 2) return NodeFilter.FILTER_REJECT;
        if (!/[A-Za-z]/.test(node.nodeValue)) return NodeFilter.FILTER_REJECT;
        if (shouldSkipNode(node)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });

    const tokenRe = /[A-Za-z][A-Za-z'-]{1,44}/g;
    const textNodeMatches = [];
    let textNode;
    let count = 0;

    while ((textNode = walker.nextNode()) && count < 2200) {
      const text = textNode.nodeValue;
      tokenRe.lastIndex = 0;
      let m;
      const hitsInNode = [];
      while ((m = tokenRe.exec(text)) !== null) {
        const entry = vocabMatcher.matchWord(m[0]);
        if (entry) {
          hitsInNode.push({ start: m.index, end: m.index + m[0].length, word: m[0], entry });
          highlightedUniqueWords.add(entry.lemma || normalizeWord(entry.word));
          count += 1;
          if (count >= 2200) break;
        }
      }
      if (hitsInNode.length > 0) {
        textNodeMatches.push({ textNode, hitsInNode });
      }
    }

    if (!useDomWrapper) {
      const ranges = [];
      for (const { textNode: tn, hitsInNode } of textNodeMatches) {
        for (const h of hitsInNode) {
          const r = new Range();
          r.setStart(tn, h.start);
          r.setEnd(tn, h.end);
          ranges.push(r);
          highlightedHits.push({ range: r, entry: h.entry, word: h.word });
        }
      }
      if (ranges.length > 0) {
        CSS.highlights.set("wren-vocab", new Highlight(...ranges));
      }
      return;
    }

    // Reversible DOM wrapper path for "gloss" (右侧注解) and "bold" (粗体)
    isApplyingHighlights = true;
    try {
      for (const { textNode: tn, hitsInNode } of textNodeMatches) {
        const text = tn.nodeValue || "";
        const frag = document.createDocumentFragment();
        let cursor = 0;
        for (const h of hitsInNode) {
          if (h.start > cursor) {
            frag.appendChild(document.createTextNode(text.slice(cursor, h.start)));
          }
          const wrap = document.createElement("wren-hl");
          wrap.className =
            mode === "gloss"
              ? "wren-hl-gloss"
              : mode === "underline"
                ? "wren-hl-underline"
                : "wren-hl-bold";
          wrap.dataset.wrenOrig = h.word;
          if (mode === "gloss") {
            const gloss = extractShortGloss(h.entry);
            if (gloss) wrap.dataset.wrenGloss = gloss;
          }
          wrap.textContent = h.word;
          frag.appendChild(wrap);
          highlightedHits.push({ el: wrap, entry: h.entry, word: h.word });
          cursor = h.end;
        }
        if (cursor < text.length) {
          frag.appendChild(document.createTextNode(text.slice(cursor)));
        }
        tn.replaceWith(frag);
      }
    } finally {
      isApplyingHighlights = false;
      if (topPanelOpen) renderTopPanelState();
    }
  }

  let highlightTimer = null;
  function scheduleHighlightRefresh() {
    if (highlightTimer) clearTimeout(highlightTimer);
    highlightTimer = setTimeout(refreshPageHighlights, 420);
  }

  // --- Universal Leaf-Block & CTA Button Bilingual Scanner (covers Gmail HTML tables, divs, lists & buttons!) ---
  function hasMostlyChinese(text) {
    const cjk = (text.match(/[\u4e00-\u9fff]/g) || []).length;
    const latin = (text.match(/[A-Za-z]/g) || []).length;
    return cjk > 0 && cjk * 2 >= latin;
  }

  function hasSubstantialSubBlock(el) {
    const subBlocks = el.querySelectorAll(SUB_BLOCK_SELECTOR);
    for (const child of subBlocks) {
      if (child.dataset?.wrenBilingual === "1") continue;
      const t = (child.textContent || "").trim();
      if (/[A-Za-z]{2,}/.test(t)) return true;
    }
    return false;
  }

  function isStandaloneCtaButton(el, text) {
    if (el.tagName !== "A" && el.tagName !== "BUTTON") return false;
    if (text.length < 3 || text.length > 55) return false;
    if (el.querySelector(SUB_BLOCK_SELECTOR)) return false;

    if (el.tagName === "BUTTON") return true;
    const cs = window.getComputedStyle(el);
    const hasBg =
      cs.backgroundColor &&
      cs.backgroundColor !== "rgba(0, 0, 0, 0)" &&
      cs.backgroundColor !== "transparent";
    const isBtnDisplay =
      cs.display === "inline-block" ||
      cs.display === "block" ||
      cs.display === "inline-flex" ||
      cs.display === "flex";

    // Styled button link (like email CTA `<a style="background:#0284c7;display:inline-block">Get it reviewed sooner</a>`)
    if ((hasBg && isBtnDisplay) || el.getAttribute("role") === "button") {
      return true;
    }

    // Or standalone link occupying its own wrapper container
    const parent = el.parentElement;
    if (!parent) return false;
    const parentText = (parent.textContent || "").replace(/\s+/g, " ").trim();
    return parentText === text && isBtnDisplay;
  }

  function collectTranslatableBlocks() {
    if (!document.body) return [];
    const candidates = document.body.querySelectorAll(
      "p, h1, h2, h3, h4, h5, h6, li, blockquote, figcaption, dt, dd, td, th, div, a, button"
    );
    const blocks = [];
    const acceptedSet = new Set();

    for (const el of candidates) {
      if (el.dataset.wrenBiHost === "1") continue;
      if (
        el.closest(
          "#wren-ext-host, nav, [role='navigation'], pre, code, script, style, noscript, svg, [contenteditable='true']"
        )
      ) {
        continue;
      }

      // Skip if an ancestor was already queued as a leaf block
      let ancestorQueued = false;
      let p = el.parentElement;
      while (p) {
        if (acceptedSet.has(p)) {
          ancestorQueued = true;
          break;
        }
        p = p.parentElement;
      }
      if (ancestorQueued) continue;

      const rect = el.getBoundingClientRect();
      if (rect.width < 36 || rect.height < 10) continue;
      const cs = window.getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden") continue;

      const text = (el.innerText || "").replace(/\s+/g, " ").trim();
      if (text.length < 3 || !/[A-Za-z]{2,}/.test(text)) continue;
      if (/^(?:https?:\/\/\S+|\S+@\S+\.\S+)$/i.test(text)) continue;
      if (settings.targetLang.includes("中文") && hasMostlyChinese(text)) continue;

      // 1. Check standalone CTA button (e.g. "Get it reviewed sooner" -> inline "尽早审核")
      if (el.tagName === "A" || el.tagName === "BUTTON") {
        if (isStandaloneCtaButton(el, text)) {
          blocks.push({ el, text, inline: true });
          acceptedSet.add(el);
        }
        continue;
      }

      // 2. For container blocks (DIV, TD, TH, LI, BLOCKQUOTE, P, etc.), only accept true leaf text blocks!
      if (hasSubstantialSubBlock(el)) {
        continue;
      }

      // If this container ONLY holds a single standalone CTA button, let the button itself translate inline
      const onlyLink = el.children.length === 1 && (el.children[0].tagName === "A" || el.children[0].tagName === "BUTTON");
      if (onlyLink && (el.children[0].innerText || "").replace(/\s+/g, " ").trim() === text) {
        if (isStandaloneCtaButton(el.children[0], text)) {
          blocks.push({ el: el.children[0], text, inline: true });
          acceptedSet.add(el.children[0]);
          acceptedSet.add(el);
          continue;
        }
      }

      // Avoid translating 1-word Gmail/app chrome buttons inside generic divs unless inside main/article/table content
      if (el.tagName === "DIV" && text.length < 14 && !/\s/.test(text)) {
        continue;
      }

      blocks.push({ el, text: text.slice(0, 1800), inline: false });
      acceptedSet.add(el);
      if (blocks.length >= 420) break;
    }

    return blocks;
  }

  function clearBilingualPage() {
    bilingualRunId += 1;
    bilingualActive = false;
    bilingualQueue = [];
    bilingualTotal = 0;
    bilingualCompleted = 0;
    if (bilingualObserver) {
      bilingualObserver.disconnect();
      bilingualObserver = null;
    }
    document
      .querySelectorAll(".wren-bilingual-trans, .wren-bilingual-inline")
      .forEach((n) => n.remove());
    document.querySelectorAll("[data-wren-bi-host], [data-wren-bi-queued]").forEach((el) => {
      delete el.dataset.wrenBiHost;
      delete el.dataset.wrenBiInline;
      delete el.dataset.wrenBiQueued;
    });
    ensurePageStyle();
    updateFloatingPill();
  }

  async function pumpBilingualQueue(runId) {
    if (!bilingualActive || runId !== bilingualRunId) return;
    const isFast = (settings.pageTranslateEngine || "google_fast") === "google_fast";
    const maxWorkers = isFast ? 6 : 5;
    const batchSize = isFast ? 8 : 3;

    if (bilingualWorkers >= maxWorkers || bilingualQueue.length === 0) return;

    const batch = bilingualQueue.splice(0, batchSize);
    bilingualWorkers += 1;

    for (const item of batch) {
      const cls = item.inline ? "wren-bilingual-inline" : "wren-bilingual-trans";
      let ph = item.el.querySelector(`:scope > .${cls}`);
      if (!ph) {
        ph = document.createElement("span");
        ph.className = `${cls} wren-bilingual-loading`;
        ph.dataset.wrenBilingual = "1";
        ph.textContent = item.inline ? " …" : "翻译中…";
        item.el.appendChild(ph);
      }
    }

    try {
      const resp = await sendBg("WREN_TRANSLATE_BATCH", {
        payload: {
          engineId: settings.pageTranslateEngine || "google_fast",
          paragraphs: batch.map((b) => b.text),
          pageTitle: document.title
        }
      });

      if (runId !== bilingualRunId || !bilingualActive) return;

      if (!resp.ok) {
        batch.forEach((item, idx) => {
          const ph = item.el.querySelector(":scope > [data-wren-bilingual='1']");
          if (ph) {
            if (idx === 0 && !item.inline) {
              ph.classList.remove("wren-bilingual-loading");
              ph.style.color = "#dc2626";
              ph.textContent = `Wren: ${resp.error || "双语翻译失败"}`;
            } else {
              ph.remove();
            }
          }
        });
        bilingualQueue = [];
        return;
      }

      const translations = resp.data?.translations || [];
      batch.forEach((item, idx) => {
        const ph = item.el.querySelector(":scope > [data-wren-bilingual='1']");
        const trans = (translations[idx] || "").trim();
        if (trans && trans.toLowerCase() !== item.text.toLowerCase() && ph) {
          if (!item.inline) {
            const computedFs = window.getComputedStyle(item.el).fontSize;
            if (computedFs && parseFloat(computedFs) > 0) {
              ph.style.setProperty("--wren-bi-fs", computedFs);
            }
          } else {
            item.el.dataset.wrenBiInline = "1";
          }
          ph.classList.remove("wren-bilingual-loading");
          ph.textContent = item.inline ? ` ${trans}` : trans;
          item.el.dataset.wrenBiHost = "1";
        } else if (ph) {
          ph.remove();
        }
        bilingualCompleted += 1;
      });
      updateFloatingPill();
    } finally {
      bilingualWorkers = Math.max(0, bilingualWorkers - 1);
      if (bilingualActive && runId === bilingualRunId && bilingualQueue.length > 0) {
        pumpBilingualQueue(runId);
      }
    }
  }

  function startBilingualPage() {
    clearBilingualPage();
    const blocks = collectTranslatableBlocks();
    if (blocks.length === 0) return { active: false, total: 0 };

    const runId = ++bilingualRunId;
    bilingualActive = true;
    bilingualTotal = blocks.length;
    bilingualCompleted = 0;
    ensurePageStyle();
    updateFloatingPill();

    const enqueueItem = (item) => {
      if (item.el.dataset.wrenBiQueued === "1") return;
      item.el.dataset.wrenBiQueued = "1";
      bilingualQueue.push(item);
      for (let i = 0; i < 4; i++) pumpBilingualQueue(runId);
    };

    const blockMap = new Map(blocks.map((b) => [b.el, b]));
    bilingualObserver = new IntersectionObserver(
      (entries) => {
        if (!bilingualActive || runId !== bilingualRunId) return;
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const item = blockMap.get(entry.target);
            if (item) enqueueItem(item);
            bilingualObserver?.unobserve(entry.target);
          }
        }
      },
      { rootMargin: "520px 0px" }
    );

    for (const item of blocks) {
      bilingualObserver.observe(item.el);
    }

    return { active: true, total: blocks.length };
  }

  function toggleBilingualPage() {
    if (bilingualActive) {
      clearBilingualPage();
      return { active: false, total: 0, completed: 0 };
    }
    return startBilingualPage();
  }

  // --- Shortcut Helpers, Option-Key Interactions & Silent Input Translation ---
  const MOD_KEY_SET = new Set(["Alt", "Control", "Shift", "Meta"]);

  function getShortcuts() {
    const sc = settings.shortcuts || {};
    return {
      selectionLookup: sc.selectionLookup || { kind: "tap", modifier: "Alt" },
      toggleBilingual: sc.toggleBilingual || {
        kind: "combo",
        alt: true,
        ctrl: false,
        shift: false,
        meta: false,
        code: "KeyT",
        key: "T"
      },
      inputSilentTranslate: sc.inputSilentTranslate || { kind: "double_tap", modifier: "Alt" },
      holdModifier: sc.holdModifier || "Alt",
      holdDragForceLookup: sc.holdDragForceLookup !== false,
      holdClickLookup:
        sc.holdClickLookup !== undefined ? Boolean(sc.holdClickLookup) : Boolean(settings.altClickLookup),
      holdHoverLookup: Boolean(sc.holdHoverLookup),
      cardQuickKeys: sc.cardQuickKeys !== false
    };
  }

  function isHoldModActive(e, mod = getShortcuts().holdModifier) {
    if (mod === "Control") return Boolean(e.ctrlKey);
    if (mod === "Shift") return Boolean(e.shiftKey);
    if (mod === "Meta") return Boolean(e.metaKey);
    return Boolean(e.altKey);
  }

  function matchesCombo(e, binding) {
    if (!binding || binding.kind !== "combo") return false;
    if (MOD_KEY_SET.has(e.key)) return false;
    if (Boolean(e.altKey) !== Boolean(binding.alt)) return false;
    if (Boolean(e.ctrlKey) !== Boolean(binding.ctrl)) return false;
    if (Boolean(e.shiftKey) !== Boolean(binding.shift)) return false;
    if (Boolean(e.metaKey) !== Boolean(binding.meta)) return false;
    if (binding.code && e.code) return e.code === binding.code;
    return String(e.key || "").toUpperCase() === String(binding.key || "").toUpperCase();
  }

  function isEditableElement(el, ev = null) {
    const target = (ev && ev.composedPath?.()?.[0]) || el;
    if (!target || !target.closest) return false;
    const editable = target.closest("input, textarea, [contenteditable='true']");
    if (!editable) return false;
    if (editable.tagName === "INPUT") {
      const t = (editable.type || "text").toLowerCase();
      return ["text", "search", "email", "url", "tel", "password"].includes(t);
    }
    return true;
  }

  // Keep sensitive controls classified as editable so selection shortcuts skip them.
  function canTranslateInput(field) {
    if (!isEditableElement(field) || field.disabled || field.readOnly) return false;
    if (field.tagName === "INPUT" && !["text", "search"].includes(field.type)) return false;
    const hints = ["autocomplete", "name", "id", "aria-label", "placeholder"]
      .map(key => field.getAttribute(key) || "").join(" ");
    if (/pass(word|code|wd)?|pwd|secret|token|api[-_ ]?key|otp|one-time-code|cc-|credit.?card|cvc|cvv|username|密码|口令|验证码|密钥/i.test(hints)) return false;
    return !field.closest('[data-private], [data-sensitive]') &&
      !field.form?.querySelector('input[type="password" i]');
  }

  async function runInputSilentTranslate(event) {
    if (!event?.isTrusted) return false;
    const active = document.activeElement;
    if (!canTranslateInput(active)) return false;

    if (active.tagName === "INPUT" || active.tagName === "TEXTAREA") {
      const start = active.selectionStart ?? 0;
      const end = active.selectionEnd ?? 0;
      const hasRange = end > start;
      const sourceText = (hasRange ? active.value.slice(start, end) : active.value).trim();
      if (!sourceText) return false;

      const prevOpacity = active.style.opacity;
      active.style.opacity = "0.6";
      try {
        const resp = await sendBg("WREN_SILENT_TRANSLATE", { payload: { text: sourceText } });
        if (resp?.ok && resp.data?.translation) {
          if (hasRange) {
            active.setRangeText(resp.data.translation, start, end, "end");
          } else {
            active.value = resp.data.translation;
          }
          active.dispatchEvent(new Event("input", { bubbles: true }));
          active.dispatchEvent(new Event("change", { bubbles: true }));
          return true;
        }
      } finally {
        active.style.opacity = prevOpacity;
      }
      return false;
    }

    // ContentEditable (Gmail compose, Notion, GitHub, X/Twitter, etc.)
    const sel = window.getSelection();
    let sourceText = (sel?.toString() || "").trim();
    const hadSelection = Boolean(sourceText);
    if (!sourceText) {
      sourceText = (active.innerText || "").trim();
    }
    if (!sourceText) return false;

    const resp = await sendBg("WREN_SILENT_TRANSLATE", { payload: { text: sourceText } });
    if (resp?.ok && resp.data?.translation) {
      if (!hadSelection) {
        const range = document.createRange();
        range.selectNodeContents(active);
        sel?.removeAllRanges();
        sel?.addRange(range);
      }
      document.execCommand("insertText", false, resp.data.translation);
      return true;
    }
    return false;
  }

  // Pointer & Link-Drag Tracking for Hold-Modifier Drag Selection
  let mouseDownPos = null;
  let pointerDragged = false;
  let unlockedLinkEl = null;
  let unlockedLinkPrevDrag = null;
  let hoverTimer = null;
  let lastHoveredWord = "";

  // Modifier Tap & Double-Tap State Machine
  const modTapState = {
    key: "",
    downAt: 0,
    interrupted: false,
    lastTapKey: "",
    lastTapAt: 0
  };

  function restoreUnlockedLink() {
    if (unlockedLinkEl) {
      if (unlockedLinkPrevDrag === null) {
        unlockedLinkEl.removeAttribute("draggable");
      } else {
        unlockedLinkEl.setAttribute("draggable", unlockedLinkPrevDrag);
      }
      unlockedLinkEl = null;
      unlockedLinkPrevDrag = null;
    }
  }

  document.addEventListener(
    "dragstart",
    (e) => {
      if (!isSiteEnabled()) return;
      const sc = getShortcuts();
      if (sc.holdDragForceLookup && isHoldModActive(e, sc.holdModifier)) {
        e.preventDefault();
      }
    },
    true
  );

  document.addEventListener(
    "mousedown",
    (e) => {
      modTapState.interrupted = true;
      mouseDownPos = { x: e.clientX, y: e.clientY };
      pointerDragged = false;
      restoreUnlockedLink();

      if (isSiteEnabled()) {
        const sc = getShortcuts();
        if (sc.holdDragForceLookup && isHoldModActive(e, sc.holdModifier)) {
          const link = e.target?.closest?.("a[href]");
          if (link) {
            unlockedLinkEl = link;
            unlockedLinkPrevDrag = link.getAttribute("draggable");
            link.draggable = false;
          }
        }
      }

      if (e.target?.closest?.("#wren-ext-host")) return;
      if (shadowHost && e.composedPath?.().includes(shadowHost)) return;
      hideTrigger();
      hideCard();
      hideTopPanel();
    },
    true
  );

  document.addEventListener(
    "mousemove",
    (e) => {
      if (mouseDownPos && !pointerDragged) {
        if (Math.hypot(e.clientX - mouseDownPos.x, e.clientY - mouseDownPos.y) > 4) {
          pointerDragged = true;
        }
      }

      if (!isSiteEnabled()) return;
      const sc = getShortcuts();
      if (!sc.holdHoverLookup || !isHoldModActive(e, sc.holdModifier) || mouseDownPos) {
        if (hoverTimer) {
          clearTimeout(hoverTimer);
          hoverTimer = null;
        }
        if (!isHoldModActive(e, sc.holdModifier)) lastHoveredWord = "";
        return;
      }

      if (e.target?.closest?.("#wren-ext-host") || isEditableElement(e.target)) return;
      if (hoverTimer) clearTimeout(hoverTimer);
      const cx = e.clientX;
      const cy = e.clientY;
      hoverTimer = setTimeout(() => {
        const hit = caretPointToTextOffset(cx, cy);
        if (!hit) return;
        const wordHit = extractWordAtOffset(hit.node.nodeValue || "", hit.offset);
        if (!wordHit) return;
        const wordRange = new Range();
        wordRange.setStart(hit.node, wordHit.start);
        wordRange.setEnd(hit.node, wordHit.end);
        const tight = getTightRangeRect(wordRange);
        if (
          !tight ||
          cx < tight.left - 3 ||
          cx > tight.right + 3 ||
          cy < tight.top - 3 ||
          cy > tight.bottom + 3
        ) {
          return;
        }
        const sig = `${wordHit.word}:${Math.round(tight.left)}:${Math.round(tight.top)}`;
        if (sig === lastHoveredWord && cardEl && cardEl.style.display !== "none") return;
        lastHoveredWord = sig;

        hideTrigger();
        const ctx = extractContextFromTextNode(hit.node, wordHit.start, wordHit.end);
        openLookupCard({
          kind: "word",
          text: wordHit.word,
          contextSentence: ctx,
          x: tight.left,
          y: tight.bottom,
          anchorRect: tight,
          getAnchorRect: () => (hit.node.isConnected ? getTightRangeRect(wordRange) : null)
        });
      }, 170);
    },
    { passive: true }
  );

  document.addEventListener(
    "click",
    (e) => {
      if (!isSiteEnabled()) return;
      if (e.target?.closest?.("#wren-ext-host")) return;

      const sc = getShortcuts();
      const modHeld = isHoldModActive(e, sc.holdModifier);

      // Prevent link navigation if user held Option/Alt and dragged to select words inside an <a> link!
      if (pointerDragged && modHeld && sc.holdDragForceLookup) {
        const selText = (window.getSelection()?.toString() || "").trim();
        if (selText) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
      }

      // 1. Hold Modifier (default Option / Alt) + Stationary Click word recognition
      if (!pointerDragged && modHeld && sc.holdClickLookup) {
        const hit = caretPointToTextOffset(e.clientX, e.clientY);
        if (hit) {
          const wordHit = extractWordAtOffset(hit.node.nodeValue || "", hit.offset);
          if (wordHit) {
            e.preventDefault();
            e.stopPropagation();
            hideTrigger();
            const wordRange = new Range();
            wordRange.setStart(hit.node, wordHit.start);
            wordRange.setEnd(hit.node, wordHit.end);
            const tight = getTightRangeRect(wordRange);
            const ctx = extractContextFromTextNode(hit.node, wordHit.start, wordHit.end);
            openLookupCard({
              kind: "word",
              text: wordHit.word,
              contextSentence: ctx,
              x: tight ? tight.left : e.clientX,
              y: tight ? tight.bottom : e.clientY + 8,
              anchorRect: tight,
              getAnchorRect: () => (hit.node.isConnected ? getTightRangeRect(wordRange) : null)
            });
            return;
          }
        }
      }

      // 2. Direct click on auto-highlighted vocabulary word
      if (
        !modHeld &&
        settings.autoHighlightVocab &&
        vocabMatcher.size > 0 &&
        !(window.getSelection()?.toString() || "").trim() &&
        !e.target?.closest?.("a, button, input, textarea, select, label, [role='button'], [contenteditable='true']")
      ) {
        const hlWrap = e.target?.closest?.("wren-hl");
        if (hlWrap) {
          const surface = hlWrap.dataset.wrenOrig || hlWrap.textContent || "";
          const savedEntry = vocabMatcher.matchWord(surface);
          if (savedEntry) {
            const rect = hlWrap.getBoundingClientRect();
            const block = hlWrap.closest("p, li, blockquote, td, dd, h1, h2, h3, h4, article, div") || hlWrap.parentElement;
            const bt = (block?.innerText || "").replace(/\s+/g, " ").trim();
            const idx = bt.indexOf(surface);
            const ctx = idx >= 0 ? extractContextSentence(bt, idx, idx + surface.length) : bt.slice(0, 260);
            openLookupCard({
              kind: "word",
              text: surface,
              contextSentence: ctx,
              x: rect.left,
              y: rect.bottom,
              anchorRect: rect,
              getAnchorRect: () => (hlWrap.isConnected ? hlWrap.getBoundingClientRect() : null),
              savedEntry
            });
            return;
          }
        }

        const hit = caretPointToTextOffset(e.clientX, e.clientY);
        if (hit) {
          const wordHit = extractWordAtOffset(hit.node.nodeValue || "", hit.offset);
          if (wordHit) {
            const savedEntry = vocabMatcher.matchWord(wordHit.word);
            if (savedEntry) {
              const r = new Range();
              r.setStart(hit.node, wordHit.start);
              r.setEnd(hit.node, wordHit.end);
              const rect = r.getBoundingClientRect();
              if (
                e.clientX >= rect.left - 4 &&
                e.clientX <= rect.right + 4 &&
                e.clientY >= rect.top - 4 &&
                e.clientY <= rect.bottom + 4
              ) {
                const ctx = extractContextFromTextNode(hit.node, wordHit.start, wordHit.end);
                openLookupCard({
                  kind: "word",
                  text: wordHit.word,
                  contextSentence: ctx,
                  x: rect.left,
                  y: rect.bottom,
                  anchorRect: rect,
                  getAnchorRect: () => (hit.node.isConnected ? getTightRangeRect(r) : null),
                  savedEntry
                });
                return;
              }
            }
          }
        }
      }
    },
    true
  );

  document.addEventListener("mouseup", (e) => {
    const wasDragged = pointerDragged;
    mouseDownPos = null;
    restoreUnlockedLink();

    if (!isSiteEnabled()) return;
    if (e.target?.closest?.("#wren-ext-host")) return;

    const sc = getShortcuts();
    const modHeld = isHoldModActive(e, sc.holdModifier);
    // Stationary Option+Click is handled by the `click` listener; Option+Drag selection continues below!
    if (modHeld && !wasDragged) return;
    const forceInstantFromModDrag = Boolean(modHeld && wasDragged && sc.holdDragForceLookup);

    setTimeout(() => {
      const sel = window.getSelection();
      const raw = sel ? sel.toString() : "";
      const classified = classifySelection(raw);
      if (classified.kind === "empty" || !sel || sel.rangeCount === 0) return;

      const range = sel.getRangeAt(0);
      if (range.commonAncestorContainer?.parentElement?.closest?.("input, textarea, [contenteditable='true']")) {
        return;
      }

      const clonedRange = range.cloneRange();
      const rect = getTightRangeRect(clonedRange);
      if (!rect) return;

      let contextSentence = "";
      if (classified.kind === "word" || classified.kind === "phrase") {
        if (range.startContainer?.nodeType === Node.TEXT_NODE) {
          contextSentence = extractContextFromTextNode(range.startContainer, range.startOffset, range.endOffset);
        } else {
          const block = range.commonAncestorContainer?.parentElement?.closest?.("p, li, blockquote, td, div");
          if (block) {
            const bt = (block.innerText || "").replace(/\s+/g, " ").trim();
            const idx = bt.indexOf(classified.text);
            contextSentence = idx >= 0 ? extractContextSentence(bt, idx, idx + classified.text.length) : bt.slice(0, 260);
          }
        }
      }

      pendingSelection = {
        kind: classified.kind,
        text: classified.text,
        contextSentence,
        x: rect.left,
        y: rect.bottom,
        anchorRect: rect,
        getAnchorRect: () =>
          clonedRange.startContainer?.isConnected ? getTightRangeRect(clonedRange) : null
      };

      ensureShadowUI();
      if (forceInstantFromModDrag || settings.triggerMode === "instant") {
        hideTrigger();
        openLookupCard(pendingSelection);
      } else if (settings.triggerMode === "icon") {
        positionFloatingElement(triggerBtn, rect.right + 4, rect.bottom - 4, 34, 34);
        triggerBtn.style.display = "inline-flex";
      }
    }, 15);
  });

  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape") {
        modTapState.interrupted = true;
        hideTrigger();
        hideCard();
        hideTopPanel();
        return;
      }

      if (!isSiteEnabled()) return;
      const sc = getShortcuts();

      // 1. Card Quick Hotkeys (S = Favorite, A = AI Context, P = Pronounce) when lookup card is open
      if (
        sc.cardQuickKeys &&
        cardEl &&
        cardEl.style.display !== "none" &&
        !isEditableElement(e.target, e) &&
        !e.altKey &&
        !e.ctrlKey &&
        !e.metaKey
      ) {
        if (e.code === "KeyS") {
          const favBtn = cardEl.querySelector('[data-act="toggle-fav"]');
          if (favBtn) {
            e.preventDefault();
            favBtn.click();
            return;
          }
        } else if (e.code === "KeyA") {
          const aiBtn = cardEl.querySelector('[data-act="toggle-ai"]');
          if (aiBtn) {
            e.preventDefault();
            aiBtn.click();
            return;
          }
        } else if (e.code === "KeyP") {
          const spkBtn = cardEl.querySelector('[data-act="speak-us"]');
          if (spkBtn) {
            e.preventDefault();
            spkBtn.click();
            return;
          }
        }
      }

      // 2. Combo Shortcuts
      if (matchesCombo(e, sc.toggleBilingual)) {
        modTapState.interrupted = true;
        e.preventDefault();
        toggleBilingualPage();
        return;
      }
      if (matchesCombo(e, sc.selectionLookup)) {
        modTapState.interrupted = true;
        const selText = (window.getSelection()?.toString() || "").trim();
        if (selText && !isEditableElement(e.target, e)) {
          e.preventDefault();
          triggerLookupForCurrentSelection();
          return;
        }
      }
      if (matchesCombo(e, sc.inputSilentTranslate)) {
        modTapState.interrupted = true;
        if (isEditableElement(document.activeElement)) {
          e.preventDefault();
          runInputSilentTranslate(e);
          return;
        }
      }

      // 3. Modifier Tap / Double-Tap Tracking (e.g., Single-Tap Option after selecting word, Double-Tap Option in input)
      if (MOD_KEY_SET.has(e.key)) {
        if (e.repeat) return;
        const activeModCount = [e.altKey, e.ctrlKey, e.shiftKey, e.metaKey].filter(Boolean).length;
        if (activeModCount > 1) {
          modTapState.interrupted = true;
        } else {
          modTapState.key = e.key;
          modTapState.downAt = Date.now();
          modTapState.interrupted = false;
        }
      } else {
        modTapState.interrupted = true;
      }
    },
    true
  );

  document.addEventListener(
    "keyup",
    (e) => {
      if (!isSiteEnabled()) return;
      if (!MOD_KEY_SET.has(e.key)) return;
      if (modTapState.key !== e.key || modTapState.interrupted) {
        modTapState.key = "";
        return;
      }

      const now = Date.now();
      const heldMs = now - modTapState.downAt;
      modTapState.key = "";
      if (heldMs > 380) return;

      const sc = getShortcuts();
      const isDoubleTap = modTapState.lastTapKey === e.key && now - modTapState.lastTapAt <= 360;
      modTapState.lastTapKey = isDoubleTap ? "" : e.key;
      modTapState.lastTapAt = isDoubleTap ? 0 : now;

      const inEditable = isEditableElement(document.activeElement);
      const selText = (window.getSelection()?.toString() || "").trim();

      if (isDoubleTap) {
        if (
          inEditable &&
          sc.inputSilentTranslate?.kind === "double_tap" &&
          sc.inputSilentTranslate.modifier === e.key
        ) {
          runInputSilentTranslate(e);
          return;
        }
        if (
          !inEditable &&
          selText &&
          sc.selectionLookup?.kind === "double_tap" &&
          sc.selectionLookup.modifier === e.key
        ) {
          triggerLookupForCurrentSelection();
          return;
        }
        if (sc.toggleBilingual?.kind === "double_tap" && sc.toggleBilingual.modifier === e.key) {
          toggleBilingualPage();
          return;
        }
      }

      // Single-Tap Modifier (e.g. Select word -> tap Option `⌥` once -> instant lookup card!)
      if (!inEditable && selText && sc.selectionLookup?.kind === "tap" && sc.selectionLookup.modifier === e.key) {
        triggerLookupForCurrentSelection();
        return;
      }
      if (!inEditable && !selText && sc.toggleBilingual?.kind === "tap" && sc.toggleBilingual.modifier === e.key) {
        toggleBilingualPage();
      }
    },
    true
  );

  window.addEventListener(
    "scroll",
    () => {
      modTapState.interrupted = true;
      if (cardEl && cardEl.style.display !== "none" && cardAnchor && !cardAnchor.userDragged) {
        repositionCardToAnchor();
      }
      hideTrigger();
    },
    { passive: true, capture: true }
  );

  window.addEventListener(
    "resize",
    () => {
      if (cardEl && cardEl.style.display !== "none") {
        repositionCardToAnchor();
      }
    },
    { passive: true }
  );

  function triggerLookupForCurrentSelection(fallbackText = "") {
    const sel = window.getSelection();
    const raw = (sel?.toString() || fallbackText || "").trim();
    const classified = classifySelection(raw);
    if (classified.kind === "empty") return;

    let x = Math.round(window.innerWidth / 2 - 172);
    let y = 90;
    let contextSentence = "";
    let anchorRect = null;
    let getAnchorRect = null;

    if (sel && sel.rangeCount > 0) {
      const range = sel.getRangeAt(0).cloneRange();
      const rect = getTightRangeRect(range);
      if (rect) {
        x = rect.left;
        y = rect.bottom;
        anchorRect = rect;
        getAnchorRect = () => (range.startContainer?.isConnected ? getTightRangeRect(range) : null);
      }
      if ((classified.kind === "word" || classified.kind === "phrase") && range.startContainer?.nodeType === Node.TEXT_NODE) {
        contextSentence = extractContextFromTextNode(range.startContainer, range.startOffset, range.endOffset);
      }
    }

    hideTrigger();
    openLookupCard({
      kind: classified.kind,
      text: classified.text,
      contextSentence,
      x,
      y,
      anchorRect,
      getAnchorRect
    });
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg.type !== "string") return false;
    if (msg.type === "WREN_TOGGLE_PANEL") {
      if (document.contentType && !/html|xhtml/i.test(document.contentType)) {
        sendResponse({ ok: false });
        return false;
      }
      const open = toggleTopPanel();
      sendResponse({ ok: true, data: { open } });
      return false;
    }
    if (msg.type === "WREN_CMD_TOGGLE_BILINGUAL") {
      const status = toggleBilingualPage();
      sendResponse({ ok: true, data: status });
      return false;
    }
    if (msg.type === "WREN_CMD_LOOKUP_SELECTION") {
      triggerLookupForCurrentSelection(msg.selectionText || "");
      sendResponse({ ok: true });
      return false;
    }
    if (msg.type === "WREN_GET_PAGE_STATUS") {
      sendResponse({
        ok: true,
        data: {
          hostname: location.hostname,
          siteEnabled: isSiteEnabled(),
          bilingualActive,
          bilingualTotal,
          bilingualCompleted,
          highlightedHitCount: highlightedHits.length,
          highlightedWordCount: highlightedUniqueWords.size
        }
      });
      return false;
    }
    return false;
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes[STORAGE_KEYS.SETTINGS]) {
      settings = { ...settings, ...(changes[STORAGE_KEYS.SETTINGS].newValue || {}) };
      ensurePageStyle();
      updateFloatingPill();
      refreshPageHighlights();
      if (topPanelOpen) renderTopPanelState();
    }
    if (changes[STORAGE_KEYS.VOCAB]) {
      vocabList = Array.isArray(changes[STORAGE_KEYS.VOCAB].newValue)
        ? changes[STORAGE_KEYS.VOCAB].newValue
        : [];
      vocabMatcher = buildVocabMatcher(vocabList);
      refreshPageHighlights();
      if (topPanelOpen) renderTopPanelState();
    }
  });

  (async () => {
    const resp = await sendBg("WREN_GET_STATE");
    if (resp?.ok && resp.data) {
      settings = { ...settings, ...(resp.data.settings || {}) };
      vocabList = Array.isArray(resp.data.vocab) ? resp.data.vocab : [];
      vocabMatcher = buildVocabMatcher(vocabList);
    }
    ensurePageStyle();
    ensureShadowUI();
    refreshPageHighlights();

    if (document.body) {
      const mo = new MutationObserver((mutations) => {
        if (isApplyingHighlights) return;
        for (const m of mutations) {
          for (const n of m.addedNodes) {
            if (n.nodeName !== "WREN-HL" && !n.dataset?.wrenBilingual) {
              scheduleHighlightRefresh();
              return;
            }
          }
        }
      });
      mo.observe(document.body, { childList: true, subtree: true });
    }
  })();
})();
