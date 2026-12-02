"use strict";

// Story Matrix pins (Phase 0/1).
//
// The Claire landmark spans are the shared stage axis: the Plot view uses the
// span titles as row titles ("What changes" texts as row guides), SCE state
// rows show the same titles as linking text. One axis, two zoom levels.
//
// Run: node tests/story-matrix.test.js

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const clientSrc = fs.readFileSync(path.join(ROOT, "Client.html"), "utf8");
const coreSrc = fs.readFileSync(path.join(ROOT, "scripts", "sce-core.html"), "utf8");
const timelineSrc = fs.readFileSync(path.join(ROOT, "scripts", "sce-timeline.html"), "utf8");
const stylesSrc = fs.readFileSync(path.join(ROOT, "Styles.html"), "utf8");

let passed = 0;
let failed = 0;
function log(name, ok, extra) {
  if (ok) { passed++; console.log("PASS: " + name); }
  else {
    failed++;
    console.log("FAIL: " + name);
    if (extra !== undefined) console.log("   -> " + String(extra));
  }
}

function extractFunction(src, name) {
  const marker = "function " + name + "(";
  const startIdx = src.indexOf(marker);
  if (startIdx === -1) throw new Error("function not found: " + name);
  const braceIdx = src.indexOf("{", startIdx);
  let depth = 0;
  for (let i = braceIdx; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}") {
      depth--;
      if (depth === 0) return src.slice(startIdx, i + 1);
    }
  }
  throw new Error("unbalanced braces: " + name);
}

function extractVar(src, name) {
  const marker = "var " + name + " ";
  const startIdx = src.indexOf(marker);
  if (startIdx === -1) throw new Error("var not found: " + name);
  const eqIdx = src.indexOf("=", startIdx);
  let depth = 0;
  for (let i = eqIdx; i < src.length; i++) {
    const ch = src[i];
    if (ch === "{" || ch === "[") depth++;
    else if (ch === "}" || ch === "]") {
      depth--;
      if (depth === 0) return src.slice(startIdx, i + 1);
    } else if (ch === ";" && depth === 0) {
      return src.slice(startIdx, i + 1);
    }
  }
  throw new Error("unterminated var: " + name);
}

// --- the span model, exercised from real source text ---

const spanSandbox = new Function(
  extractVar(coreSrc, "SCE_LANDMARK_SPANS") + "\n" +
  extractFunction(coreSrc, "sceSpanForStatePosition") + "\n" +
  "return { SCE_LANDMARK_SPANS: SCE_LANDMARK_SPANS, sceSpanForStatePosition: sceSpanForStatePosition };"
)();

const spans = spanSandbox.SCE_LANDMARK_SPANS;
const spanFor = spanSandbox.sceSpanForStatePosition;

console.log("== Claire landmark spans ==");
log("exactly 4 landmark spans", Array.isArray(spans) && spans.length === 4);
log("titles are Claire's span titles", spans.map(function (s) { return s.title; }).join("|") === [
  "Opening \u2192 Inciting incident",
  "Inciting incident \u2192 Midpoint",
  "Midpoint \u2192 Climax",
  "Climax \u2192 Resolution"
].join("|"));
log("keys are stable", spans.map(function (s) { return s.key; }).join("|") ===
  "opening_inciting|inciting_midpoint|midpoint_climax|climax_resolution");
log("spans partition states 1-15 with no gaps or overlaps",
  spans[0].from === 1 && spans[0].to === 3 &&
  spans[1].from === 4 && spans[1].to === 8 &&
  spans[2].from === 9 && spans[2].to === 14 &&
  spans[3].from === 15 && spans[3].to === 15);
log("'What changes' texts are pinned", spans.map(function (s) { return s.change; }).join("|") === [
  "We see the old normal, why it's already under strain, and what disrupts it.",
  "The character tackles the problem they can see. The consequences of that attempt expose the problem underneath.",
  "The character pursues a harder plan, faces what it costs, and finally acts on what they've learned.",
  "We see what the climactic action changed, often by echoing the opening."
].join("|"));

console.log("\n== sceSpanForStatePosition ==");
log("boundary states map to their spans",
  spanFor(1).key === "opening_inciting" && spanFor(3).key === "opening_inciting" &&
  spanFor(4).key === "inciting_midpoint" && spanFor(8).key === "inciting_midpoint" &&
  spanFor(9).key === "midpoint_climax" && spanFor(14).key === "midpoint_climax" &&
  spanFor(15).key === "climax_resolution");
log("mid-span states map to their spans",
  spanFor(2).key === "opening_inciting" &&
  spanFor(7).key === "inciting_midpoint" &&
  spanFor(12).key === "midpoint_climax");
log("positions outside 1-15 return null", spanFor(0) === null && spanFor(16) === null && spanFor(null) === null);
log("numeric strings are accepted", spanFor("5").key === "inciting_midpoint");

console.log("\n== plot grid seeds (Claire rows) ==");
const gridFactory = new Function(
  "SCE_LANDMARK_SPANS",
  extractVar(clientSrc, "BOOK_PLOT_COL_ID") + "\n" +
  extractVar(clientSrc, "PLOT_SEED_BEATS") + "\n" +
  extractVar(clientSrc, "PLOT_BEAT_GUIDES") + "\n" +
  extractFunction(clientSrc, "newPlotGridData") + "\n" +
  "return newPlotGridData;"
);
const grid = gridFactory(spans)();
log("Reset grid seeds the 4 Claire span rows",
  grid.rows.length === 4 &&
  grid.rows.map(function (r) { return r.label; }).join("|") === spans.map(function (s) { return s.title; }).join("|"));
log("row guides are the 'What changes' texts",
  grid.rows.map(function (r) { return r.guide; }).join("|") === spans.map(function (s) { return s.change; }).join("|"));
log("rows carry their spanKey",
  grid.rows.map(function (r) { return r.spanKey; }).join("|") === spans.map(function (s) { return s.key; }).join("|"));
log("seed row ids stay stable",
  grid.rows.map(function (r) { return r.id; }).join("|") === "row-seed-1|row-seed-2|row-seed-3|row-seed-4");

const legacyGrid = gridFactory(undefined)();
log("without the span model the legacy 5 beats seed (guard)",
  legacyGrid.rows.length === 5 && legacyGrid.rows[0].label === "Entry point");
log("legacy grids keep their guide fallback", /PLOT_BEAT_GUIDES\[r\.label\]/.test(clientSrc));

log("thread columns: series + book kinds",
  grid.columns.length === 2 && grid.columns[0].kind === "series" && grid.columns[1].kind === "book");
log("column ids are stable",
  grid.columns[0].id === "col-series-plot" && grid.columns[1].id === "book-plot");
log("columns carry label/description/color/width",
  grid.columns.every(function (c) {
    return "label" in c && "description" in c && "color" in c && "width" in c;
  }));
log("grid carries cells/viewPrefs/rowsByScope/strips",
  !!grid.cells && !!grid.viewPrefs && !!grid.rowsByScope && !!grid.strips);

console.log("\n== SCE linking text ==");
log("both state-label branches render the span link",
  (timelineSrc.match(/sce-state-span-link/g) || []).length === 2);
log("the link is derived from the state position",
  (timelineSrc.match(/sceSpanForStatePosition\(state\.position\)/g) || []).length === 2);
log("the link text is escaped",
  (timelineSrc.match(/escapeHtml\(spanLink\w*\.title\)/g) || []).length === 2);
log("renders are guarded for partial evals",
  timelineSrc.indexOf('typeof sceSpanForStatePosition === "function"') !== -1);
log("state names/purposes are untouched by the link",
  timelineSrc.indexOf("escapeHtml(state.name)") !== -1 &&
  timelineSrc.indexOf("escapeHtml(state.purpose)") !== -1);

console.log("\n== styles ==");
log("span link is styled", /\.sce-state-span-link\s*\{/.test(stylesSrc));
log("span link can never grow a row",
  /\.sce-state-span-link\s*\{[^}]*white-space:\s*nowrap[^}]*text-overflow:\s*ellipsis/s.test(stylesSrc));

console.log("");
console.log(passed + " passed, " + failed + " failed");
if (failed) process.exit(1);
