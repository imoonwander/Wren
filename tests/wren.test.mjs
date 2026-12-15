import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  DEFAULT_HIGHLIGHT_COLOR,
  DEFAULT_SETTINGS,
  WREN_VERSION,
  extractShortGloss,
  hexToRgb,
  mergeSettings,
  normalizeHexColor,
  normalizeHighlightStyle
} from "../extension/shared/defaults.js";
import {
  DEFAULT_SHORTCUTS,
  eventKeyToComboBinding,
  findShortcutConflict,
  formatShortcut,
  isHoldModifierActive,
  matchesComboEvent,
  mergeShortcuts
} from "../extension/shared/shortcuts.js";
import {
  parseGoogleGtxResponse,
  parseYoudaoDictResponse,
  splitPosAndMeaning
} from "../extension/shared/fast_dict.js";
import {
  buildVocabMatcher,
  candidateLemmas,
  classifySelection,
  extractContextSentence,
  extractWordAtOffset,
  findVocabMatchesInText,
  isSingleLookupWord,
  normalizeWord
} from "../extension/shared/text.js";
import {
  buildBatchParagraphMessages,
  buildChatEndpoint,
  buildWordLookupMessages,
  callChatCompletion,
  extractJsonObject
} from "../extension/shared/llm.js";
import {
  exportVocabToAnkiTsv,
  exportVocabToMarkdown,
  incrementLookupCount,
  loadSettings,
  loadVocab,
  removeVocabEntry,
  saveSettings,
  upsertVocabEntry
} from "../extension/shared/storage.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

function createMemoryStorage() {
  const store = {};
  return {
    async get(key) {
      return { [key]: store[key] };
    },
    async set(obj) {
      Object.assign(store, obj);
    }
  };
}

test("version consistency across manifest.json, package.json, and defaults.js", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "extension/manifest.json"), "utf8"));
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  assert.equal(manifest.version, "0.0.12");
  assert.equal(pkg.version, "0.0.12");
  assert.equal(WREN_VERSION, "0.0.12");
});

test("Option/Alt shortcut model: tap, double_tap, combo formatting, matching, and conflict check", () => {
  assert.equal(formatShortcut(DEFAULT_SHORTCUTS.selectionLookup, { mac: true, compact: false }), "单按 ⌥ Option");
  assert.equal(formatShortcut(DEFAULT_SHORTCUTS.selectionLookup, { mac: true, compact: true }), "按 ⌥");
  assert.equal(formatShortcut(DEFAULT_SHORTCUTS.selectionLookup, { mac: false, compact: false }), "单按 Alt");
  assert.equal(formatShortcut(DEFAULT_SHORTCUTS.inputSilentTranslate, { mac: true, compact: false }), "双击 ⌥ Option");
  assert.equal(formatShortcut(DEFAULT_SHORTCUTS.toggleBilingual, { mac: true, compact: false }), "⌥ + T");
  assert.equal(formatShortcut(DEFAULT_SHORTCUTS.toggleBilingual, { mac: true, compact: true }), "⌥T");

  const comboEvent = { key: "t", code: "KeyT", altKey: true, ctrlKey: false, shiftKey: false, metaKey: false };
  assert.equal(matchesComboEvent(comboEvent, DEFAULT_SHORTCUTS.toggleBilingual), true);
  assert.equal(matchesComboEvent({ ...comboEvent, shiftKey: true }, DEFAULT_SHORTCUTS.toggleBilingual), false);

  const recorded = eventKeyToComboBinding({
    key: "p",
    code: "KeyP",
    altKey: true,
    ctrlKey: false,
    shiftKey: false,
    metaKey: false
  });
  assert.equal(formatShortcut(recorded, { mac: true, compact: true }), "⌥P");
  assert.equal(isHoldModifierActive({ altKey: true }, "Alt"), true);
  assert.equal(isHoldModifierActive({ ctrlKey: true }, "Control"), true);

  const sc = mergeShortcuts({});
  assert.equal(
    findShortcutConflict(sc, "selectionLookup", DEFAULT_SHORTCUTS.toggleBilingual),
    "开启 / 关闭全文双语"
  );
});

test("5-mode vocabulary highlight styles, color normalization, legacy migration, and short gloss extraction", () => {
  assert.equal(DEFAULT_SETTINGS.highlightStyle, "color");
  assert.equal(DEFAULT_SETTINGS.highlightColor, "#F97352");
  assert.equal(normalizeHighlightStyle("tint"), "opacity");
  assert.equal(normalizeHighlightStyle("gloss"), "gloss");
  assert.equal(normalizeHighlightStyle("bold"), "bold");
  assert.equal(normalizeHighlightStyle("unknown"), "color");

  assert.equal(normalizeHexColor("#f97352"), "#F97352");
  assert.equal(normalizeHexColor("#abc"), "#AABBCC");
  assert.equal(normalizeHexColor("invalid"), DEFAULT_HIGHLIGHT_COLOR);
  assert.deepEqual(hexToRgb("#F97352"), { r: 249, g: 115, b: 82 });

  assert.equal(extractShortGloss("adj. 重要的；重大的（常用）"), "重要的");
  assert.equal(extractShortGloss("n. 数独；数独游戏"), "数独");

  const migrated = mergeSettings({ highlightStyle: "tint", highlightColor: "#7c3aed" });
  assert.equal(migrated.highlightStyle, "opacity");
  assert.equal(migrated.highlightColor, "#7C3AED");
});

test("Tier-1 Youdao POS + Web dictionary parser and Google GTX parser + lookup count", async () => {
  assert.deepEqual(splitPosAndMeaning("n. 数独；数独游戏"), {
    pos: "n.",
    meaning: "数独；数独游戏"
  });

  const youdaoSample = {
    ec: {
      word: [
        {
          usphone: "suːˈdoʊkuː",
          ukphone: "suːˈdɒkuː",
          trs: [{ pos: "n.", tran: "数独；数独游戏" }],
          wfs: [{ wf: { name: "复数", value: "sudokus" } }]
        }
      ]
    },
    web_trans: {
      "web-translation": [
        {
          trans: [{ value: "游戏" }, { value: "数独" }]
        }
      ]
    }
  };
  const parsedYd = parseYoudaoDictResponse(youdaoSample, "Sudoku");
  assert.equal(parsedYd.usPhonetic, "/suːˈdoʊkuː/");
  assert.deepEqual(parsedYd.defs, [
    { pos: "n.", meaning: "数独；数独游戏" },
    { pos: "web.", meaning: "游戏；数独" }
  ]);
  assert.deepEqual(parsedYd.wordForms, ["复数：sudokus"]);

  const gtxSample = [
    [["尽早审核", "Get it reviewed sooner", null, null, 10]],
    [["名词", ["审核", "审查"]], ["动词", ["复习", "回顾"]]]
  ];
  const parsedGtx = parseGoogleGtxResponse(gtxSample);
  assert.equal(parsedGtx.translation, "尽早审核");
  assert.deepEqual(parsedGtx.defs, [
    { pos: "n.", meaning: "审核；审查" },
    { pos: "v.", meaning: "复习；回顾" }
  ]);

  const mem = createMemoryStorage();
  assert.equal(await incrementLookupCount("Sudoku", mem), 1);
  assert.equal(await incrementLookupCount("sudoku!", mem), 2);
});

test("word normalization and selection classification", () => {
  assert.equal(normalizeWord("  Resilient! "), "resilient");
  assert.equal(normalizeWord("Wren's"), "wren");
  assert.equal(isSingleLookupWord("unprecedented"), true);
  assert.equal(isSingleLookupWord("state-of-the-art"), true);
  assert.equal(isSingleLookupWord("hello world"), false);

  assert.equal(classifySelection("ephemeral").kind, "word");
  assert.equal(classifySelection("take into account").kind, "phrase");
  assert.equal(
    classifySelection("Language models become dramatically more useful when keys remain local.").kind,
    "sentence"
  );
});

test("extractWordAtOffset and abbreviation-safe extractContextSentence", () => {
  const para = "First intro. Dr. Smith noted that resilient systems recover quickly from unexpected faults! Next line.";
  const targetIdx = para.indexOf("resilient") + 3;
  const hit = extractWordAtOffset(para, targetIdx);
  assert.deepEqual(hit, {
    word: "resilient",
    start: para.indexOf("resilient"),
    end: para.indexOf("resilient") + "resilient".length
  });

  const sentence = extractContextSentence(para, hit.start, hit.end);
  assert.equal(
    sentence,
    "Dr. Smith noted that resilient systems recover quickly from unexpected faults!"
  );
});

test("morphological lemma matching and vocabulary highlighting scan", () => {
  assert.equal(candidateLemmas("adapting").has("adapt"), true);
  assert.equal(candidateLemmas("studies").has("study"), true);
  assert.equal(candidateLemmas("ran").has("run"), true);
  assert.equal(candidateLemmas("phenomena").has("phenomenon"), true);

  const matcher = buildVocabMatcher([
    { id: "1", word: "adapt", lemma: "adapt", mastered: false },
    { id: "2", word: "study", lemma: "study", mastered: false },
    { id: "3", word: "obsolete", lemma: "obsolete", mastered: true }
  ]);

  const sample = "Teams adapting rapidly studied obsolete patterns and adapted well.";
  const matches = findVocabMatchesInText(sample, matcher);
  assert.deepEqual(
    matches.map((m) => m.surface),
    ["adapting", "studied", "adapted"]
  );
});

test("OpenAI and DeepSeek endpoint normalization and JSON extraction", () => {
  assert.equal(buildChatEndpoint("https://api.deepseek.com"), "https://api.deepseek.com/chat/completions");
  assert.equal(buildChatEndpoint("https://api.openai.com/v1/"), "https://api.openai.com/v1/chat/completions");
  assert.equal(
    buildChatEndpoint("https://custom.gateway.local/v1/chat/completions"),
    "https://custom.gateway.local/v1/chat/completions"
  );

  // Handles deepseek-reasoner <think> blocks + markdown json fences
  const rawReasoner = `<think>Analyzing context sentence...</think>\n\`\`\`json\n{"lemma":"ubiquitous","contextMeaning":"无处不在的"}\n\`\`\``;
  assert.deepEqual(extractJsonObject(rawReasoner), {
    lemma: "ubiquitous",
    contextMeaning: "无处不在的"
  });
});

test("callChatCompletion works with DeepSeek & OpenAI and retries if json_object rejected", async () => {
  let calls = 0;
  const mockFetch = async (url, opts) => {
    calls += 1;
    const body = JSON.parse(opts.body);
    assert.equal(url, "https://api.deepseek.com/chat/completions");
    assert.equal(opts.headers.Authorization, "Bearer sk-test-local");
    if (calls === 1) {
      assert.deepEqual(body.response_format, { type: "json_object" });
      return {
        ok: false,
        status: 400,
        async text() {
          return JSON.stringify({ error: { message: "response_format is not supported" } });
        }
      };
    }
    assert.equal(body.response_format, undefined);
    return {
      ok: true,
      status: 200,
      async text() {
        return JSON.stringify({
          model: "deepseek-chat",
          choices: [{ message: { content: '{"contextMeaning":"短暂的"}' } }]
        });
      }
    };
  };

  const resp = await callChatCompletion({
    providerId: "deepseek",
    providerConfig: {
      apiKey: "sk-test-local",
      baseUrl: "https://api.deepseek.com",
      model: "deepseek-chat"
    },
    messages: buildWordLookupMessages({ word: "ephemeral", contextSentence: "Fame is ephemeral." }),
    fetchImpl: mockFetch
  });

  assert.equal(calls, 2);
  assert.equal(resp.provider, "DeepSeek");
  assert.deepEqual(extractJsonObject(resp.content), { contextMeaning: "短暂的" });
});

test("batch paragraph prompt structure", () => {
  const msgs = buildBatchParagraphMessages({
    paragraphs: ["First paragraph.", "Second paragraph."],
    pageTitle: "Tech Post",
    targetLang: "简体中文"
  });
  assert.equal(msgs.length, 2);
  const payload = JSON.parse(msgs[1].content);
  assert.equal(payload.items.length, 2);
  assert.equal(payload.items[0].id, 0);
  assert.equal(payload.items[1].text, "Second paragraph.");
});

test("local storage settings isolation and vocabulary CRUD + Anki/Markdown exports", async () => {
  const mem = createMemoryStorage();
  const initial = await loadSettings(mem);
  assert.equal(initial.activeProvider, DEFAULT_SETTINGS.activeProvider);

  await saveSettings(
    {
      activeProvider: "openai",
      providers: {
        deepseek: { apiKey: "ds-local-1" },
        openai: { apiKey: "oa-local-2", model: "gpt-4.1-mini" }
      }
    },
    mem
  );

  const loaded = await loadSettings(mem);
  assert.equal(loaded.activeProvider, "openai");
  assert.equal(loaded.providers.deepseek.apiKey, "ds-local-1");
  assert.equal(loaded.providers.openai.apiKey, "oa-local-2");
  assert.equal(loaded.providers.openai.model, "gpt-4.1-mini");

  await upsertVocabEntry(
    {
      word: "serendipity",
      lemma: "serendipity",
      phonetic: "/ˌserənˈdɪpəti/",
      pos: "n.",
      contextMeaning: "意外发现珍宝的机缘",
      contextSentence: "Science is full of serendipity.",
      contextTranslation: "科学充满了意外机缘。"
    },
    mem
  );

  // Upserting inflected or same lemma updates instead of duplicating
  await upsertVocabEntry(
    {
      word: "Serendipity",
      lemma: "serendipity",
      contextMeaning: "机缘巧合"
    },
    mem
  );

  const list = await loadVocab(mem);
  assert.equal(list.length, 1);
  assert.equal(list[0].contextMeaning, "机缘巧合");

  const md = exportVocabToMarkdown(list);
  assert.match(md, /serendipity/i);
  assert.match(md, /机缘巧合/);

  const tsv = exportVocabToAnkiTsv(list);
  assert.equal(tsv.split("\t").length, 4);

  const afterRemove = await removeVocabEntry("serendipity", mem);
  assert.equal(afterRemove.length, 0);
});

test("popup.html and options.html contain every DOM id referenced by popup.js and options.js", () => {
  const checkDomIds = (htmlRel, jsRel) => {
    const html = fs.readFileSync(path.join(ROOT, htmlRel), "utf8");
    const js = fs.readFileSync(path.join(ROOT, jsRel), "utf8");
    const declaredIds = new Set([
      ...[...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]),
      ...[...js.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1])
    ]);
    const jsIds = [...js.matchAll(/getElementById\("([^"]+)"\)/g)].map((m) => m[1]);
    assert.ok(jsIds.length > 0, `Expected getElementById calls in ${jsRel}`);
    for (const id of jsIds) {
      assert.ok(declaredIds.has(id), `Missing id="${id}" in ${htmlRel}/${jsRel}`);
    }
  };
  checkDomIds("extension/popup.html", "extension/popup.js");
  checkDomIds("extension/options.html", "extension/options.js");
});

test("background.js message router handles word lookup, batch translate, vocab save, and connection test end-to-end", async () => {
  const store = {};
  let messageListener = null;

  globalThis.chrome = {
    storage: {
      local: {
        async get(k) {
          return { [k]: store[k] };
        },
        async set(obj) {
          Object.assign(store, obj);
        }
      }
    },
    contextMenus: {
      removeAll(cb) {
        cb?.();
      },
      create() {},
      onClicked: { addListener() {} }
    },
    commands: { onCommand: { addListener() {} } },
    action: {
      onClicked: {
        addListener(fn) {
          globalThis.__testActionClick = fn;
        }
      },
      async setPopup() {},
      async openPopup() {}
    },
    tabs: {
      async query() {
        return [{ id: 1, url: "https://example.com" }];
      },
      async get(id) {
        return { id, url: "https://example.com" };
      },
      async sendMessage(_tabId, msg) {
        if (msg?.type === "WREN_TOGGLE_PANEL") return { ok: true, data: { open: true } };
        return { ok: true };
      },
      onUpdated: { addListener() {} },
      onActivated: { addListener() {} }
    },
    runtime: {
      onInstalled: { addListener() {} },
      onStartup: { addListener() {} },
      onMessage: {
        addListener(fn) {
          messageListener = fn;
        }
      },
      async openOptionsPage() {}
    }
  };

  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes("dict.youdao.com")) {
      return {
        ok: true,
        async json() {
          return {
            ec: { word: [{ usphone: "suːˈdoʊkuː", trs: [{ pos: "n.", tran: "数独；数独游戏" }] }] },
            web_trans: { "web-translation": [{ trans: [{ value: "游戏" }] }] }
          };
        }
      };
    }
    if (u.includes("translate.googleapis.com")) {
      const q = new URL(u).searchParams.get("q") || "";
      return {
        ok: true,
        async json() {
          return [[[`极速译：${q}`, q]]];
        }
      };
    }
    if (u.includes("dictionaryapi.dev")) {
      return {
        ok: true,
        async json() {
          return [{ phonetic: "/rɪˈzɪliənt/", phonetics: [{ audio: "https://example.com/a.mp3" }], meanings: [{ partOfSpeech: "adj." }] }];
        }
      };
    }
    const body = JSON.parse(opts.body);
    const userContent = body.messages[body.messages.length - 1].content;
    let reply = "OK";
    if (userContent.includes("目标词")) {
      reply = JSON.stringify({
        lemma: "resilient",
        pos: "adj.",
        contextMeaning: "能快速恢复的；有韧性的",
        coreMeanings: ["adj. 有弹性的"],
        collocations: ["resilient architecture 高韧性架构"],
        contextTranslation: "高韧性系统能从故障中迅速恢复。",
        grammarNote: "修饰名词 systems"
      });
    } else if (userContent.includes('"items"')) {
      reply = JSON.stringify({
        translations: [
          { id: 0, text: "第一段译文。" },
          { id: 1, text: "第二段译文。" }
        ]
      });
    }
    return {
      ok: true,
      status: 200,
      async text() {
        return JSON.stringify({
          model: body.model,
          choices: [{ message: { content: reply } }]
        });
      }
    };
  };

  try {
    await import(`../extension/background.js?t=${Date.now()}`);
    assert.equal(typeof messageListener, "function");

    const callBg = (msg) =>
      new Promise((resolve) => {
        messageListener(msg, {}, resolve);
      });

    await callBg({
      type: "WREN_SAVE_SETTINGS",
      settings: {
        activeProvider: "deepseek",
        providers: { deepseek: { apiKey: "ds-e2e", baseUrl: "https://api.deepseek.com", model: "deepseek-chat" } }
      }
    });

    const ping = await callBg({
      type: "WREN_TEST_PROVIDER",
      payload: { providerId: "deepseek" }
    });
    assert.equal(ping.ok, true);
    assert.equal(ping.data.provider, "DeepSeek");

    const quickRes = await callBg({
      type: "WREN_QUICK_WORD",
      payload: { word: "Sudoku" }
    });
    assert.equal(quickRes.ok, true);
    assert.equal(quickRes.data.lookupCount, 1);
    assert.equal(quickRes.data.defs[0].pos, "n.");
    assert.equal(quickRes.data.defs[1].pos, "web.");

    const fastBatchRes = await callBg({
      type: "WREN_TRANSLATE_BATCH",
      payload: { engineId: "google_fast", paragraphs: ["It pays for a review.", "Get it reviewed sooner"] }
    });
    assert.equal(fastBatchRes.ok, true);
    assert.deepEqual(fastBatchRes.data.translations, [
      "极速译：It pays for a review.",
      "极速译：Get it reviewed sooner"
    ]);

    const wordRes = await callBg({
      type: "WREN_LOOKUP_WORD",
      payload: { word: "resilient", contextSentence: "Resilient systems recover fast." }
    });
    assert.equal(wordRes.ok, true);
    assert.equal(wordRes.data.contextMeaning, "能快速恢复的；有韧性的");

    const batchRes = await callBg({
      type: "WREN_TRANSLATE_BATCH",
      payload: { engineId: "deepseek", paragraphs: ["Para 1.", "Para 2."], pageTitle: "Doc" }
    });
    assert.equal(batchRes.ok, true);
    assert.deepEqual(batchRes.data.translations, ["第一段译文。", "第二段译文。"]);

    const silentRes = await callBg({
      type: "WREN_SILENT_TRANSLATE",
      payload: { text: "请尽快审核" }
    });
    assert.equal(silentRes.ok, true);
    assert.match(silentRes.data.translation, /请尽快审核/);

    const vocabRes = await callBg({
      type: "WREN_SAVE_VOCAB",
      payload: wordRes.data
    });
    assert.equal(vocabRes.ok, true);
    assert.equal(vocabRes.data.list.length, 1);

    assert.equal(typeof globalThis.__testActionClick, "function");
    await globalThis.__testActionClick({ id: 1, url: "https://example.com" });
  } finally {
    delete globalThis.__testActionClick;
    globalThis.fetch = origFetch;
    delete globalThis.chrome;
  }
});
