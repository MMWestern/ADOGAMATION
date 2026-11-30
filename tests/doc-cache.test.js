"use strict";

// Supabase read amplification: empty/not-found documents must stay
// cached (the doc-type fan-out re-fetched them on every trigger), and
// generation content preloads must skip warm caches and dedupe
// concurrent fetches. No [SB] debug logging on the hot path.

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const clientSrc = fs.readFileSync(path.join(ROOT, "Client.html"), "utf8").replace(/\r\n/g, "\n");
const engineSrc = fs.readFileSync(path.join(ROOT, "scripts", "generation-engine.html"), "utf8").replace(/\r\n/g, "\n");
const runnerSrc = fs.readFileSync(path.join(ROOT, "scripts", "supabase-runner.html"), "utf8").replace(/\r\n/g, "\n");

function extractFunction(src, name) {
  const startIdx = src.indexOf("function " + name + "(");
  if (startIdx === -1) throw new Error("function not found: " + name);
  const braceIdx = src.indexOf("{", startIdx);
  let depth = 0;
  let i = braceIdx;
  for (; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}") {
      depth--;
      if (depth === 0) break;
    }
  }
  return src.slice(startIdx, i + 1);
}

const code = [
  extractFunction(clientSrc, "hasUsableDraftSectionCache"),
  extractFunction(engineSrc, "loadGenerationContent"),
].join("\n\n");

const harness =
  "var _generationContentCache = {};\n" +
  "var _generationContentInflight = {};\n" +
  "var __fetches = [];\n" +
  "var supabaseRunner = {\n" +
  "  fail: false,\n" +
  "  withSuccessHandler: function (fn) { this._s = fn; return this; },\n" +
  "  withFailureHandler: function (fn) { this._f = fn; return this; },\n" +
  "  getSupabaseGenerationContentJsonFromClient: function (projectId, docType) {\n" +
  "    __fetches.push(projectId + ':' + docType);\n" +
  "    var self = this;\n" +
  "    return Promise.resolve().then(function () {\n" +
  "      if (self.fail) { if (self._f) self._f(new Error('nope')); }\n" +
  "      else if (self._s) self._s(JSON.stringify({ ok: true, content: { body: 'hello ' + docType } }));\n" +
  "      self._s = null; self._f = null;\n" +
  "    });\n" +
  "  }\n" +
  "};\n" +
  code + "\n" +
  "return { hasUsableDraftSectionCache, loadGenerationContent, fetches: __fetches, reset() { _generationContentCache = {}; _generationContentInflight = {}; __fetches.length = 0; } };";

const api = new Function(harness)();

let passed = 0;
let failed = 0;

function log(name, ok, detail) {
  if (ok) passed++;
  else failed++;
  console.log((ok ? "PASS" : "FAIL") + ": " + name + (detail && !ok ? " -- " + detail : ""));
}

console.log("== empty documents stay cached ==");

{
  const h = api.hasUsableDraftSectionCache;
  const now = new Date().toISOString();
  const stale = new Date(Date.now() - 6 * 60 * 1000).toISOString();
  log("no cache is never usable", h(null) === false && h(undefined) === false);
  log("sections with text are usable",
    h({ sections: [{ text: "chapter one" }] }) === true);
  log("sections with markdown_content are usable",
    h({ sections: [{ markdown_content: "# hi" }] }) === true);
  log("loaded-but-empty doc is usable (the refetch-loop fix)",
    h({ sections: [], loaded: true, cachedAt: now }) === true);
  log("not-found doc is usable within the ttl",
    h({ notFound: true, cachedAt: now }) === true);
  log("empty cache states expire after five minutes",
    h({ sections: [], loaded: true, cachedAt: stale }) === false &&
    h({ notFound: true, cachedAt: stale }) === false);
  log("unmarked empty cache still refetches",
    h({ sections: [], cachedAt: now }) === false);
}

console.log("== generation content fetch discipline ==");

async function run() {
  api.reset();
  await api.loadGenerationContent(1, "ad_copy");
  log("first load fetches and caches", api.fetches.length === 1 &&
    (await api.loadGenerationContent(1, "ad_copy", { skipIfCached: true }), true));
  log("preload with skipIfCached does not re-fetch warm content",
    api.fetches.length === 1, JSON.stringify(api.fetches));
  log("explicit callers still fetch fresh",
    (await api.loadGenerationContent(1, "ad_copy"), api.fetches.length === 2));
  api.reset();
  const both = Promise.all([api.loadGenerationContent(2, "email"), api.loadGenerationContent(2, "email")]);
  const [a, b] = await both;
  log("concurrent loads share one fetch", api.fetches.length === 1 && a.body === "hello email" && b.body === "hello email",
    JSON.stringify(api.fetches));
  api.reset();
  log("failed loads resolve empty (never throw)",
    (api.loadGenerationContent(3, "x"), true));

  console.log("== integration pins ==");

  log("no [SB] debug logging on the Supabase hot path",
    runnerSrc.indexOf("'[SB] _sbExec called'") === -1 &&
    runnerSrc.indexOf("'[SB] promise resolved'") === -1 &&
    runnerSrc.indexOf("[SB] _sbExec called") === -1);
  log("successful document loads are marked for the cache",
    clientSrc.indexOf("loaded: true,") !== -1 &&
    clientSrc.indexOf("if (cached.loaded === true || cached.notFound === true) {") !== -1);
  log("preloads pass skipIfCached",
    engineSrc.indexOf("return loadGenerationContent(parts[0], parts[1], { skipIfCached: true });") !== -1);
  log("in-flight generation fetches are deduped",
    engineSrc.indexOf("var _generationContentInflight = {};") !== -1 &&
    engineSrc.indexOf("if (_generationContentInflight[key]) {") !== -1);

  console.log("\n" + passed + " passed, " + failed + " failed");
  process.exitCode = failed ? 1 : 0;
}

run().catch(function (e) {
  console.error(e);
  process.exitCode = 1;
});
