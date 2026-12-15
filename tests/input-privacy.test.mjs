import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

// Exercise the actual content-script handler without a browser or external requests.
const script = fs.readFileSync(new URL("../extension/content.js", import.meta.url), "utf8");
const body = script.slice(script.indexOf("function isEditableElement("), script.indexOf("// Pointer & Link-Drag"));
function fixture(type, hints = {}, login = false) {
  const sent = [];
  let reads = 0;
  const field = {
    tagName: "INPUT", type, style: {}, selectionStart: 0, selectionEnd: 0,
    get value() { reads++; return "sample"; },
    getAttribute: key => hints[key],
    closest: selector => selector.startsWith("input,") ? field : null,
    form: { querySelector: () => login ? {} : null }
  };
  const run = vm.runInNewContext(body + "\nrunInputSilentTranslate", {
    document: { activeElement: field },
    sendBg: (_, message) => { sent.push(message.payload.text); return { ok: false }; }
  });
  return { run, sent, reads: () => reads };
}

test("credential fields are skipped before reading or sending their values", async () => {
  for (const args of [["password"], ["text", { autocomplete: "one-time-code" }],
    ["text", { name: "api_key" }], ["text", { autocomplete: "cc-number" }],
    ["text", { id: "password" }], ["text", {}, true]]) {
    const f = fixture(...args);
    await f.run({ isTrusted: true });
    assert.equal(f.reads(), 0);
    assert.deepEqual(f.sent, []);
  }
});

test("only a trusted shortcut can request ordinary input translation", async () => {
  const f = fixture("text");
  await f.run({ isTrusted: false });
  assert.equal(f.reads(), 0);
  await f.run({ isTrusted: true });
  assert.deepEqual(f.sent, ["sample"]);
});
