/**
 * Core English word recognition, sentence context extraction,
 * and morphological lemma / inflection matching for vocabulary highlighting.
 */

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

export function normalizeWord(raw) {
  if (!raw || typeof raw !== "string") return "";
  const cleaned = raw
    .trim()
    .replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, "")
    .replace(/['’]s$/i, "");
  return cleaned.toLowerCase();
}

export function isSingleLookupWord(text) {
  if (!text || typeof text !== "string") return false;
  const trimmed = text.trim().replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, "");
  if (!trimmed || /\s/.test(trimmed)) return false;
  return ENGLISH_WORD_RE.test(trimmed);
}

export function classifySelection(text) {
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
    return {
      kind: "phrase",
      text: clean,
      normalized: clean.toLowerCase()
    };
  }
  return {
    kind: "sentence",
    text: clean.slice(0, 1600)
  };
}

/**
 * Given a text string and a character offset inside it, extracts the clicked English word
 * and its start/end offsets.
 */
export function extractWordAtOffset(text, offset) {
  if (!text || typeof text !== "string" || offset < 0 || offset > text.length) {
    return null;
  }
  let idx = offset;
  if (idx === text.length || !WORD_CHAR_RE.test(text[idx])) {
    if (idx > 0 && WORD_CHAR_RE.test(text[idx - 1])) {
      idx -= 1;
    } else {
      return null;
    }
  }
  let start = idx;
  let end = idx + 1;
  while (start > 0 && WORD_CHAR_RE.test(text[start - 1])) start -= 1;
  while (end < text.length && WORD_CHAR_RE.test(text[end])) end += 1;

  // Trim leading/trailing hyphens or apostrophes
  while (start < end && !/[A-Za-z]/.test(text[start])) start += 1;
  while (end > start && !/[A-Za-z]/.test(text[end - 1])) end -= 1;

  const word = text.slice(start, end);
  if (!isSingleLookupWord(word)) return null;
  return { word, start, end };
}

/**
 * Extracts the surrounding natural sentence from paragraph text around [focusStart, focusEnd].
 */
export function extractContextSentence(fullText, focusStart = 0, focusEnd = focusStart) {
  if (!fullText || typeof fullText !== "string") return "";
  const text = fullText;
  const safeStart = Math.max(0, Math.min(focusStart, text.length));
  const safeEnd = Math.max(safeStart, Math.min(focusEnd, text.length));

  let left = safeStart;
  while (left > 0) {
    const ch = text[left - 1];
    if (ch === "\n") break;
    if ((ch === "." || ch === "!" || ch === "?" || ch === "。" || ch === "！" || ch === "？") && left - 1 < safeStart) {
      const nextCh = text[left] || " ";
      const before = text.slice(Math.max(0, left - 8), left - 1);
      if (/\s/.test(nextCh) && !ABBREV_RE.test(before)) {
        break;
      }
    }
    left -= 1;
    if (safeStart - left > 260) break;
  }

  let right = safeEnd;
  while (right < text.length) {
    const ch = text[right];
    if (ch === "\n") break;
    if (ch === "." || ch === "!" || ch === "?" || ch === "。" || ch === "！" || ch === "？") {
      const nextCh = text[right + 1] || " ";
      const before = text.slice(Math.max(0, right - 7), right);
      if ((right + 1 >= text.length || /\s/.test(nextCh)) && !ABBREV_RE.test(before)) {
        right += 1;
        break;
      }
    }
    right += 1;
    if (right - safeEnd > 260) break;
  }

  return text.slice(left, right).replace(/\s+/g, " ").trim();
}

/**
 * Lightweight deterministic English lemmatizer / candidate base generator.
 * Returns a Set of candidate base forms for a surface word so vocabulary lookup
 * matches inflections (e.g. "adapting" -> {"adapting", "adapt"}, "studies" -> {"studies", "study"}).
 */
export function candidateLemmas(word) {
  const norm = normalizeWord(word);
  const out = new Set();
  if (!norm) return out;
  out.add(norm);

  if (IRREGULAR_LEMMAS.has(norm)) {
    out.add(IRREGULAR_LEMMAS.get(norm));
  }

  if (norm.length > 4 && norm.endsWith("ies")) {
    out.add(norm.slice(0, -3) + "y");
  }
  if (norm.length > 4 && norm.endsWith("ied")) {
    out.add(norm.slice(0, -3) + "y");
  }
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
    if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2]) {
      out.add(stem.slice(0, -1));
    }
  }

  if (norm.length > 4 && norm.endsWith("ed")) {
    const stem = norm.slice(0, -2);
    out.add(stem);
    out.add(norm.slice(0, -1)); // e.g. "created" -> "create"
    if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2]) {
      out.add(stem.slice(0, -1));
    }
  }

  return out;
}

/**
 * Builds an O(1) lookup index from a list of saved vocabulary entries.
 */
export function buildVocabMatcher(vocabEntries = []) {
  const byKey = new Map();
  for (const entry of vocabEntries) {
    if (!entry || entry.mastered) continue;
    const w = normalizeWord(entry.word);
    const l = normalizeWord(entry.lemma || entry.word);
    if (w) byKey.set(w, entry);
    if (l) byKey.set(l, entry);
  }

  return {
    size: byKey.size,
    matchWord(surfaceWord) {
      if (byKey.size === 0) return null;
      const cands = candidateLemmas(surfaceWord);
      for (const c of cands) {
        if (byKey.has(c)) return byKey.get(c);
      }
      return null;
    }
  };
}

/**
 * Scans a plain text node value for all English word occurrences matching the user's vocabulary.
 * Returns [{ start, end, surface, entry }].
 */
export function findVocabMatchesInText(text, matcher) {
  const hits = [];
  if (!text || !matcher || matcher.size === 0) return hits;
  const tokenRe = /[A-Za-z][A-Za-z'-]{1,44}/g;
  let m;
  while ((m = tokenRe.exec(text)) !== null) {
    const raw = m[0];
    const entry = matcher.matchWord(raw);
    if (entry) {
      hits.push({
        start: m.index,
        end: m.index + raw.length,
        surface: raw,
        entry
      });
    }
  }
  return hits;
}
