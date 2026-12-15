/**
 * Tier-1 dictionary & fast neural machine translation adapters:
 * 1. Youdao Dictionary JSON parser (instant POS definitions like `n.`, `v.`, `adj.`, `web.` + US/UK real audio + word forms)
 * 2. Google Translate GTX fast NMT & dictionary fallback (`dt=t&dt=bd`)
 */

const GOOGLE_POS_MAP = {
  noun: "n.",
  "名词": "n.",
  verb: "v.",
  "动词": "v.",
  adjective: "adj.",
  "形容词": "adj.",
  adverb: "adv.",
  "副词": "adv.",
  preposition: "prep.",
  "介词": "prep.",
  pronoun: "pron.",
  "代词": "pron.",
  conjunction: "conj.",
  "连词": "conj.",
  interjection: "int.",
  "感叹词": "int.",
  abbreviation: "abbr.",
  "缩写": "abbr."
};

export function mapTargetLangToGoogleCode(targetLang = "简体中文") {
  if (targetLang.includes("繁")) return "zh-TW";
  if (targetLang.includes("日")) return "ja";
  if (/english/i.test(targetLang)) return "en";
  return "zh-CN";
}

/**
 * Splits a Youdao concise translation line like "n. 数独；数独游戏" or "vt. 适应；改编"
 * into `{ pos: "n.", meaning: "数独；数独游戏" }`.
 */
export function splitPosAndMeaning(rawLine) {
  const line = String(rawLine || "").trim();
  if (!line) return null;
  const m = line.match(/^([a-zA-Z]{1,7}\.)\s*(.+)$/);
  if (m) {
    return { pos: m[1].toLowerCase(), meaning: m[2].trim() };
  }
  return { pos: "释义", meaning: line };
}

/**
 * Parses Youdao `jsonapi_s` response into structured POS entries, phonetics, word forms, and bilingual examples.
 */
export function parseYoudaoDictResponse(json, queryWord = "") {
  if (!json || typeof json !== "object") return null;
  const defs = [];
  let usPhonetic = "";
  let ukPhonetic = "";
  let lemma = "";
  const wordForms = [];
  const examples = [];

  const ecWord = json?.ec?.word?.[0] || json?.ec?.word;
  const wordObj = Array.isArray(ecWord) ? ecWord[0] : ecWord;

  if (wordObj && typeof wordObj === "object") {
    usPhonetic = wordObj.usphone ? `/${wordObj.usphone.replace(/^\/|\/$/g, "")}/` : "";
    ukPhonetic = wordObj.ukphone ? `/${wordObj.ukphone.replace(/^\/|\/$/g, "")}/` : "";
    if (wordObj["return-phrase"]?.l?.i) {
      const rp = wordObj["return-phrase"].l.i;
      lemma = Array.isArray(rp) ? String(rp[0] || "") : String(rp || "");
    }
    const trs = Array.isArray(wordObj.trs) ? wordObj.trs : [];
    for (const trItem of trs) {
      // jsonversion=4 shape: { pos: "n.", tran: "数独" } OR older shape: { tr: [{ l: { i: ["n. 数独"] } }] }
      if (trItem?.tran) {
        defs.push({
          pos: (trItem.pos || "释义").toLowerCase(),
          meaning: String(trItem.tran).trim()
        });
      } else {
        const inner = trItem?.tr?.[0]?.l?.i;
        const rawText = Array.isArray(inner) ? inner.join("；") : inner;
        const parsed = splitPosAndMeaning(rawText);
        if (parsed) defs.push(parsed);
      }
    }

    const wfs = Array.isArray(wordObj.wfs) ? wordObj.wfs : [];
    for (const wfItem of wfs) {
      const wf = wfItem?.wf;
      if (wf?.name && wf?.value) {
        wordForms.push(`${wf.name}：${wf.value}`);
      }
    }
  }

  // Web translations (`web.` pill)
  const webTrans = json?.web_trans?.["web-translation"];
  if (Array.isArray(webTrans) && webTrans.length > 0) {
    const firstWeb = webTrans[0];
    const values = Array.isArray(firstWeb?.trans)
      ? firstWeb.trans.map((t) => t?.value?.trim()).filter(Boolean)
      : [];
    if (values.length > 0) {
      defs.push({
        pos: "web.",
        meaning: [...new Set(values)].slice(0, 3).join("；")
      });
    }
  }

  // Bilingual sentence examples (`blng_sents_part`)
  const sents = json?.blng_sents_part?.["sentence-pair"];
  if (Array.isArray(sents)) {
    for (const sp of sents.slice(0, 2)) {
      if (sp?.sentence && sp?.["sentence-translation"]) {
        examples.push({
          en: String(sp.sentence).trim(),
          zh: String(sp["sentence-translation"]).trim()
        });
      }
    }
  }

  if (defs.length === 0 && !usPhonetic && !ukPhonetic) {
    return null;
  }

  const cleanWord = encodeURIComponent((lemma || queryWord || "").trim());
  return {
    word: queryWord,
    lemma: (lemma || queryWord || "").toLowerCase(),
    usPhonetic,
    ukPhonetic,
    usAudioUrl: cleanWord ? `https://dict.youdao.com/dictvoice?audio=${cleanWord}&type=2` : "",
    ukAudioUrl: cleanWord ? `https://dict.youdao.com/dictvoice?audio=${cleanWord}&type=1` : "",
    defs: defs.slice(0, 5),
    wordForms: wordForms.slice(0, 5),
    examples
  };
}

/**
 * Parses Google Translate GTX (`client=gtx&dt=t&dt=bd`) JSON array for both fast translation and POS dictionary.
 */
export function parseGoogleGtxResponse(data) {
  if (!Array.isArray(data)) return { translation: "", defs: [] };
  const segs = Array.isArray(data[0]) ? data[0] : [];
  const translation = segs
    .map((s) => (Array.isArray(s) && typeof s[0] === "string" ? s[0] : ""))
    .join("")
    .trim();

  const defs = [];
  if (Array.isArray(data[1])) {
    for (const group of data[1]) {
      const rawPos = String(group?.[0] || "").trim().toLowerCase();
      const terms = Array.isArray(group?.[1]) ? group[1].filter(Boolean).slice(0, 4) : [];
      if (terms.length > 0) {
        defs.push({
          pos: GOOGLE_POS_MAP[rawPos] || (rawPos ? `${rawPos}.` : "释义"),
          meaning: terms.join("；")
        });
      }
    }
  }
  return { translation, defs: defs.slice(0, 5) };
}

export async function fetchYoudaoQuickDict(word, fetchImpl = fetch, timeoutMs = 2400) {
  const q = (word || "").trim();
  if (!q) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const body = new URLSearchParams({
      q,
      le: "en",
      t: "2",
      client: "web",
      keyfrom: "webdict"
    });
    const res = await fetchImpl(
      "https://dict.youdao.com/jsonapi_s?doctype=json&jsonversion=4",
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
        signal: controller.signal
      }
    );
    if (!res.ok) return null;
    const json = await res.json();
    return parseYoudaoDictResponse(json, q);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchGoogleFastTranslate(
  text,
  targetLang = "简体中文",
  { withDict = false, fetchImpl = fetch, timeoutMs = 4500 } = {}
) {
  const clean = (text || "").trim();
  if (!clean) return { translation: "", defs: [] };
  const tl = mapTargetLangToGoogleCode(targetLang);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const params = new URLSearchParams({
      client: "gtx",
      sl: "auto",
      tl,
      hl: tl,
      q: clean
    });
    let url = `https://translate.googleapis.com/translate_a/single?dt=t`;
    if (withDict) url += "&dt=bd";
    url += `&${params.toString()}`;

    const res = await fetchImpl(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`极速翻译接口响应异常 (HTTP ${res.status})`);
    }
    const json = await res.json();
    return parseGoogleGtxResponse(json);
  } finally {
    clearTimeout(timer);
  }
}
