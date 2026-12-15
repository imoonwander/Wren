/**
 * Local-only storage layer for settings, personal vocabulary book, and word lookup counts (`chrome.storage.local`).
 */
import { STORAGE_KEYS, mergeSettings } from "./defaults.js";
import { normalizeWord } from "./text.js";

export async function loadSettings(storageArea = globalThis.chrome?.storage?.local) {
  if (!storageArea) return mergeSettings({});
  const data = await storageArea.get(STORAGE_KEYS.SETTINGS);
  return mergeSettings(data?.[STORAGE_KEYS.SETTINGS] || {});
}

export async function saveSettings(partialOrFull, storageArea = globalThis.chrome?.storage?.local) {
  const current = await loadSettings(storageArea);
  const next = mergeSettings({
    ...current,
    ...partialOrFull,
    shortcuts: {
      ...(current.shortcuts || {}),
      ...(partialOrFull?.shortcuts || {})
    },
    providers: {
      deepseek: {
        ...current.providers.deepseek,
        ...(partialOrFull?.providers?.deepseek || {})
      },
      openai: {
        ...current.providers.openai,
        ...(partialOrFull?.providers?.openai || {})
      }
    }
  });
  if (storageArea) {
    await storageArea.set({ [STORAGE_KEYS.SETTINGS]: next });
  }
  return next;
}

export async function incrementLookupCount(word, storageArea = globalThis.chrome?.storage?.local) {
  const key = normalizeWord(word);
  if (!key || !storageArea) return 1;
  const data = await storageArea.get(STORAGE_KEYS.LOOKUP_COUNTS);
  const counts =
    data?.[STORAGE_KEYS.LOOKUP_COUNTS] && typeof data[STORAGE_KEYS.LOOKUP_COUNTS] === "object"
      ? { ...data[STORAGE_KEYS.LOOKUP_COUNTS] }
      : {};
  const nextCount = (Number(counts[key]) || 0) + 1;
  counts[key] = nextCount;
  const keys = Object.keys(counts);
  if (keys.length > 5000) {
    delete counts[keys[0]];
  }
  await storageArea.set({ [STORAGE_KEYS.LOOKUP_COUNTS]: counts });
  return nextCount;
}

export async function loadVocab(storageArea = globalThis.chrome?.storage?.local) {
  if (!storageArea) return [];
  const data = await storageArea.get(STORAGE_KEYS.VOCAB);
  const list = data?.[STORAGE_KEYS.VOCAB];
  return Array.isArray(list) ? list : [];
}

export async function saveVocabList(list, storageArea = globalThis.chrome?.storage?.local) {
  const clean = Array.isArray(list) ? list : [];
  if (storageArea) {
    await storageArea.set({ [STORAGE_KEYS.VOCAB]: clean });
  }
  return clean;
}

export function createVocabEntry(payload) {
  const word = (payload.word || "").trim();
  const lemma = normalizeWord(payload.lemma || word) || normalizeWord(word);
  const now = Date.now();
  return {
    id: payload.id || `${lemma || word.toLowerCase()}-${now}`,
    word,
    lemma,
    phonetic: (payload.phonetic || "").trim(),
    pos: (payload.pos || "").trim(),
    contextMeaning: (payload.contextMeaning || "").trim(),
    coreMeanings: Array.isArray(payload.coreMeanings) ? payload.coreMeanings : [],
    contextSentence: (payload.contextSentence || "").trim(),
    contextTranslation: (payload.contextTranslation || "").trim(),
    sourceUrl: (payload.sourceUrl || "").trim(),
    sourceTitle: (payload.sourceTitle || "").trim(),
    createdAt: payload.createdAt || now,
    updatedAt: now,
    reviewCount: Number(payload.reviewCount || 0),
    lastReviewedAt: payload.lastReviewedAt || null,
    mastered: Boolean(payload.mastered)
  };
}

export async function upsertVocabEntry(payload, storageArea = globalThis.chrome?.storage?.local) {
  const list = await loadVocab(storageArea);
  const targetKey = normalizeWord(payload.lemma || payload.word);
  if (!targetKey) {
    throw new Error("无效的单词内容");
  }

  const idx = list.findIndex(
    (item) =>
      normalizeWord(item.lemma || item.word) === targetKey ||
      normalizeWord(item.word) === normalizeWord(payload.word)
  );

  let savedEntry;
  if (idx >= 0) {
    const prev = list[idx];
    savedEntry = {
      ...prev,
      ...createVocabEntry({ ...prev, ...payload, id: prev.id, createdAt: prev.createdAt }),
      mastered: payload.mastered !== undefined ? Boolean(payload.mastered) : false
    };
    list[idx] = savedEntry;
  } else {
    savedEntry = createVocabEntry(payload);
    list.unshift(savedEntry);
  }

  await saveVocabList(list, storageArea);
  return { entry: savedEntry, list };
}

export async function removeVocabEntry(idOrWord, storageArea = globalThis.chrome?.storage?.local) {
  const list = await loadVocab(storageArea);
  const norm = normalizeWord(idOrWord);
  const next = list.filter(
    (item) =>
      item.id !== idOrWord &&
      normalizeWord(item.word) !== norm &&
      normalizeWord(item.lemma) !== norm
  );
  await saveVocabList(next, storageArea);
  return next;
}

export function exportVocabToMarkdown(list = []) {
  const lines = [
    `# Wren 生词本（共 ${list.length} 词）`,
    "",
    "| 单词 | 音标 / 词性 | 语境释义 | 来源原句 & 译文 |",
    "| --- | --- | --- | --- |"
  ];
  for (const item of list) {
    const esc = (s) => String(s || "").replace(/\|/g, "\\|").replace(/\n+/g, " ");
    const head =
      item.lemma && item.lemma !== item.word.toLowerCase()
        ? `**${esc(item.word)}** (${esc(item.lemma)})`
        : `**${esc(item.word)}**`;
    const meta = [item.phonetic, item.pos].filter(Boolean).join(" ");
    const ctx = [item.contextSentence, item.contextTranslation].filter(Boolean).join(" / ");
    lines.push(`| ${head} | ${esc(meta)} | ${esc(item.contextMeaning)} | ${esc(ctx)} |`);
  }
  return lines.join("\n");
}

export function exportVocabToAnkiTsv(list = []) {
  return list
    .map((item) => {
      const clean = (s) => String(s || "").replace(/[\t\r\n]+/g, " ").trim();
      const front = clean(item.word);
      const back = clean(
        [item.phonetic, item.pos, item.contextMeaning, (item.coreMeanings || []).join("；")]
          .filter(Boolean)
          .join(" · ")
      );
      const context = clean(
        [item.contextSentence, item.contextTranslation].filter(Boolean).join(" — ")
      );
      const source = clean(item.sourceTitle || item.sourceUrl);
      return [front, back, context, source].join("\t");
    })
    .join("\n");
}
