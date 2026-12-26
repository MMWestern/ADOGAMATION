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
const inspector = fs.readFileSync(path.join(ROOT, "scripts", "sce-inspector.html"), "utf8");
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
log("Reset grid seeds the classic 5 plot beats",
  grid.rows.length === 5 &&
  grid.rows.map(function (r) { return r.label; }).join("|") === "Entry point|Inciting incident|Mid point|Climax|Resolution");
log("row guides are Claire's 'What changes' texts (each beat shows what builds INTO it)",
  grid.rows[1].guide === spans[0].change && grid.rows[2].guide === spans[1].change &&
  grid.rows[3].guide === spans[2].change && grid.rows[4].guide === spans[3].change &&
  /reader enters/.test(grid.rows[0].guide));
log("beat rows carry the spanKey of the span that builds into the beat",
  grid.rows.map(function (r) { return r.spanKey || "-"; }).join("|") === "-|" + spans.map(function (s) { return s.key; }).join("|"));
log("seed row ids stay stable",
  grid.rows.map(function (r) { return r.id; }).join("|") === "row-seed-1|row-seed-2|row-seed-3|row-seed-4|row-seed-5");

// Untouched old 4-span scaffolds upgrade to the 5 beats; author content wins.
const upSeed = new Function("SCE_LANDMARK_SPANS", "BOOK_PLOT_COL_ID", "PLOT_SEED_BEATS", "PLOT_BEAT_GUIDES",
  extractFunction(clientSrc, "newPlotGridData") + "\n\n" +
  extractFunction(clientSrc, "plotGridUpgradeSeed_") + "\n" +
  "return plotGridUpgradeSeed_;")(
  spans, "book-plot",
  ["Entry point", "Inciting incident", "Mid point", "Climax", "Resolution"],
  { "Entry point": "Where the reader enters the story.", "Inciting incident": "x", "Mid point": "x", "Climax": "x", "Resolution": "The aftermath." });
function spanScaffoldDoc() {
  return {
    columns: [{ id: "col-series-plot" }, { id: "book-plot" }],
    rows: spans.map(function (s, i) { return { id: "row-seed-" + (i + 1), scope: 0, label: s.title, spanKey: s.key, chapter: "", guide: s.change }; }),
    cells: { series: { "row-seed-1": { "col-series-plot": "SETUP BEAT" }, "row-seed-4": { "col-series-plot": "END BEAT" } } },
    rowsByScope: { "7": spans.map(function (s, i) { return { id: "row-seed-" + (i + 1), scope: 0, label: s.title, spanKey: s.key, chapter: "", guide: s.change }; }) },
    viewPrefs: {}, strips: { corner: 30, guide: 216 }
  };
}
const upDoc = spanScaffoldDoc();
upSeed(upDoc);
log("an untouched old scaffold upgrades to the 5 beats (cells ride to their beat)",
  upDoc.rows.length === 5 &&
  upDoc.rows.map(function (r) { return r.label; }).join("|") === "Entry point|Inciting incident|Mid point|Climax|Resolution" &&
  upDoc.cells.series["row-seed-2"]["col-series-plot"] === "SETUP BEAT" &&
  upDoc.cells.series["row-seed-5"]["col-series-plot"] === "END BEAT" &&
  upDoc.rowsByScope["7"].length === 5);
log("the Entry point row starts clean (no inherited cells)",
  !upDoc.cells.series["row-seed-1"]);
const boundDoc = spanScaffoldDoc();
boundDoc.rowsByScope["7"][0].chapter = "ol-1";
upSeed(boundDoc);
log("chapter bindings count as author content (never silently rebound)",
  boundDoc.rows.length === 4 && boundDoc.rowsByScope["7"][0].chapter === "ol-1");
const renamedDoc = spanScaffoldDoc();
renamedDoc.rows[0].label = "MY OWN ROW";
upSeed(renamedDoc);
log("a renamed row marks the grid as customized (renders as-is, never rewritten)",
  renamedDoc.rows.length === 4 && renamedDoc.rows[0].label === "MY OWN ROW");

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

console.log("\n== story threads (Phase 2): one thread list ==");
const threadSandbox = new Function(
  [
    "plotThreadNormalize_",
    "plotThreadsFromData_",
    "plotThreadForLayer_",
    "plotThreadUnbind_",
    "plotThreadBind_",
    "plotThreadRegister_",
    "plotThreadMatchByLabel_"
  ].map(function (n) { return extractFunction(clientSrc, n); }).join("\n\n") +
  "\nreturn { plotThreadNormalize_, plotThreadsFromData_, plotThreadForLayer_, plotThreadUnbind_, plotThreadBind_, plotThreadRegister_, plotThreadMatchByLabel_ };"
)();
const th = threadSandbox;

function threadData() {
  return { columns: [
    { id: "colA", label: "Romance", kind: "series" },
    { id: "colB", label: "Mystery", kind: "book" }
  ] };
}
const lane = { id: 11, composition_id: 7, name: "Sub Plot 1", color: "#123456" };

log("normalize stamps layerBindings on old columns",
  JSON.stringify(th.plotThreadNormalize_({ id: "x" }).layerBindings) === "{}");
log("threads come from the plot grid columns",
  th.plotThreadsFromData_(threadData()).length === 2 &&
  th.plotThreadsFromData_(null).length === 0);

let d = threadData();
th.plotThreadBind_(d, "colA", 7, 11);
log("bind links a lane to a thread",
  th.plotThreadForLayer_(d, 7, 11) && th.plotThreadForLayer_(d, 7, 11).id === "colA");
log("the link is scoped to one composition",
  th.plotThreadForLayer_(d, 8, 11) === null);
th.plotThreadBind_(d, "colB", 7, 11);
log("a lane belongs to at most one thread (bind moves)",
  th.plotThreadForLayer_(d, 7, 11).id === "colB" &&
  JSON.stringify(d.columns[0].layerBindings) === "{}");
log("binding to an unknown thread is a no-op",
  th.plotThreadBind_(d, "nope", 7, 21) === null && th.plotThreadForLayer_(d, 7, 21) === null);
log("unbind clears the lane",
  th.plotThreadUnbind_(d, 7, 11) === true &&
  th.plotThreadForLayer_(d, 7, 11) === null &&
  th.plotThreadUnbind_(d, 7, 11) === false);

d = threadData();
const laneBefore = JSON.stringify(lane);
const reg = th.plotThreadRegister_(d, lane, "book");
log("register creates a thread from a lane (name + colour carried over)",
  reg.label === "Sub Plot 1" && reg.color === "#123456" && reg.kind === "book" &&
  d.columns.length === 3 && reg.id.indexOf("col-") === 0);
log("register honours an explicit kind",
  th.plotThreadRegister_(threadData(), lane, "series").kind === "series");
log("registering never renames or edits the lane (export guard)",
  JSON.stringify(lane) === laneBefore);

log("label match is exact and case-insensitive",
  th.plotThreadMatchByLabel_(d, { name: " romance " }).id === "colA" &&
  th.plotThreadMatchByLabel_(d, { name: "Rom" }) === null &&
  th.plotThreadMatchByLabel_(d, { name: "" }) === null);

log("registry writes prefer the live workspace grid (one in-memory copy)",
  /function plotThreadRegistry_\(scope, mutator\)[\s\S]*?_plotThreadLiveCtx\(scope\)[\s\S]*?schedulePlotGridSave\(live\)/.test(clientSrc));
log("ensure lazily backfills lanes to same-named threads",
  /function plotThreadsEnsure\(scope, layers\)[\s\S]*?plotThreadMatchByLabel_\(data, layer\)[\s\S]*?plotThreadBind_\(data, match\.id/.test(clientSrc));
log("thread creation stamps layerBindings on new columns",
  /kind: cfg\.kind,\s*layerBindings: \{\}/.test(clientSrc));

const layersSrc = fs.readFileSync(path.join(ROOT, "scripts", "sce-layers.html"), "utf8");
log("the layer editor manages lanes only - no thread dropdowns",
  layersSrc.indexOf("sce-layer-thread-select") === -1 &&
  layersSrc.indexOf("__register__") === -1 &&
  layersSrc.indexOf("+ add this lane to the thread list") === -1 &&
  !/function sceThreadSelectHtml_/.test(layersSrc));
log("lanes still auto-bind to same-named threads (silent registry backfill)",
  /function plotThreadsEnsure\(scope, layers\)[\s\S]*?plotThreadMatchByLabel_\(data, layer\)[\s\S]*?plotThreadBind_\(data, match\.id/.test(clientSrc) &&
  /plotThreadsEnsure\(threadScope, layers\)/.test(layersSrc));
log("the stored layerBindings data is retained untouched (never cleaned)",
  /function plotThreadNormalize_\(col\)[\s\S]*?col\.layerBindings = \{\}/.test(clientSrc) &&
  !/delete col\.layerBindings[^[]/.test(clientSrc) &&
  clientSrc.indexOf("layerBindings: {}") !== -1);
log("thread columns are created in the Plot tab, not the layer editor",
  /Shared wiring for the add-column buttons/.test(clientSrc) &&
  /live\.data\.columns\.push\(\{/.test(clientSrc) &&
  layersSrc.indexOf("plotThreadRegister_(") === -1);

log("both plot column headers render the codex link button",
  (clientSrc.match(/plot-col-link' data-col-link=/g) || []).length === 2);
log("both plot column headers render the codex chip",
  (clientSrc.match(/plotThreadCodexChipHtml_\(col, opts\.seriesId\)/g) || []).length === 2);
log("link clicks are wired to the picker and the chip to the codex page",
  clientSrc.indexOf("plotOpenThreadCodexPicker(host, colLink, t)") !== -1 &&
  clientSrc.indexOf("plotOpenThreadCodexPage(ctx, colCodex)") !== -1);
log("the picker offers subplots and characters",
  /plotOpenThreadCodexPicker[\s\S]*?\[\["subplots", "Subplot"\], \["characters", "Character"\]\]/.test(clientSrc));

console.log("\n== story chapters (Phase 3): one chapter identity ==");
const migration = fs.existsSync(path.join(ROOT, "migrations", "20261202_add_sce_chapter_key.sql"))
  ? fs.readFileSync(path.join(ROOT, "migrations", "20261202_add_sce_chapter_key.sql"), "utf8")
  : "";
log("chapter_key migration exists and is additive only",
  migration.length > 0 &&
  /ADD COLUMN IF NOT EXISTS chapter_key TEXT/i.test(migration) &&
  !/DROP\s+(TABLE|COLUMN)/i.test(migration) &&
  !/DELETE\s+FROM/i.test(migration) &&
  !/UPDATE\s+/i.test(migration));
log("the migration states its RLS position", /No RLS change is needed/i.test(migration));

const codexSrc = fs.readFileSync(path.join(ROOT, "scripts", "supabase-codex.html"), "utf8");
log("chapter_key is probed like sce_states.notes",
  /function sceHasChapterKeyColumn\(\)[\s\S]*?return Promise\.resolve\(_sceChapterKeyColumn\)[\s\S]*?select\('chapter_key'\)/.test(codexSrc) &&
  codexSrc.indexOf("20261202_add_sce_chapter_key.sql") !== -1);
log("a readiness endpoint exists for the probe",
  /_sbDefine\('sceChapterKeyScopeReady'/.test(codexSrc));
log("sceSaveChapter gates chapter_key on the probe with a fallback retry",
  /_sbDefine\('sceSaveChapter'[\s\S]*?sceHasChapterKeyColumn\(\)\.then[\s\S]*?return write\(withKey\)\.catch[\s\S]*?return write\(payload\)[\s\S]*?chapterKeyFailed: true/.test(codexSrc));
log("partial saves can never wipe an existing link",
  /hasOwnProperty\.call\(parsed, 'chapter_key'\)/.test(codexSrc) &&
  /if \(hasColumn && hasKeyField\) withKey\.chapter_key = chapterKeyText/.test(codexSrc));

log("chapter snapshots carry every saved column (undo cannot unlink or blank)",
  /function sceChapterOrderSnapshot\(chapters\)[\s\S]*?chapter_key:[\s\S]*?before_text:[\s\S]*?next_text:/.test(timelineSrc) &&
  /function sceSnapshotChapter\(chapterId\)[\s\S]*?chapter_key:[\s\S]*?before_text:[\s\S]*?next_text:/.test(coreSrc));

const chapSandbox = new Function(
  "appState", "getPlanOutline", "_sceState", "sceWriteChapterRow", "escapeHtml",
  extractVar(coreSrc, "SCE_ACT_FRAMEWORK") + "\n" +
  extractFunction(coreSrc, "sceActFrameworkActs_") + "\n\n" +
  extractFunction(coreSrc, "sceOutlineIndexMap_") + "\n\n" +
  extractFunction(coreSrc, "sceOutlineChapters_") + "\n\n" +
  extractFunction(coreSrc, "sceChapterMatchKey_") + "\n\n" +
  extractFunction(coreSrc, "storyRepairChapterPlacement_") + "\n\n" +
  extractFunction(coreSrc, "sceLinkChaptersToOutline_") + "\n" +
  "return { sceOutlineChapters_, sceChapterMatchKey_, sceLinkChaptersToOutline_, storyRepairChapterPlacement_ };"
);
const fakeOutline = {
  acts: [{ id: "a1", children: [
    { id: "ol-1", title: "Chapter 1" },
    { id: "ol-2", title: "Chapter 2: Rising" },
    { id: "ol-3", title: "The Betrayal" }
  ] }]
};
const writes = [];
const ch = chapSandbox(
  { writingWorkspace: { outline: fakeOutline } },
  function () { return fakeOutline; },
  { chapters: [] },
  function (row, cb) { writes.push(row.chapter_key); if (cb) cb(); },
  function (s) { return String(s); }
);
const match = ch.sceChapterMatchKey_;
log("match keeps an existing link", match({ chapter_key: "ol-9", title: "Chapter 1" }, [{ id: "ol-1", title: "Chapter 1" }]) === "ol-9");
log("match finds exact titles", match({ title: "The Betrayal" }, ch.sceOutlineChapters_()) === "ol-3");
log("match falls back to the Chapter N number", match({ title: "Chapter 2" }, ch.sceOutlineChapters_()) === "ol-2");
log("match accepts shared numbers when one subtitle is empty", match({ title: "Chapter 2: Rising" }, ch.sceOutlineChapters_()) === "ol-2");
log("match rejects conflicting subtitles", match({ title: "Chapter 2: Falling" }, [{ id: "ol-2", title: "Chapter 2: Rising" }]) === null);
log("match rejects unrelated titles", match({ title: "Chapter 9" }, ch.sceOutlineChapters_()) === null && match({ title: "" }, ch.sceOutlineChapters_()) === null);

const linkState = { chapters: [
  { id: 1, title: "The Betrayal", chapter_key: null, start_state: 1, sort_order: 3 },
  { id: 2, title: "Chapter 1", chapter_key: null, start_state: 1, sort_order: 1 },
  { id: 3, title: "Chapter 404", chapter_key: null, start_state: 1, sort_order: 2 },
  { id: 4, title: "Linked", chapter_key: "ol-7", start_state: 1, sort_order: 4 }
] };
const ch2 = chapSandbox(
  { writingWorkspace: { outline: fakeOutline } },
  function () { return fakeOutline; },
  linkState,
  function (row, cb) { writes.push(row.id + "->" + row.chapter_key); if (cb) cb(); },
  function (s) { return String(s); }
);
writes.length = 0;
ch2.sceLinkChaptersToOutline_(null);
log("backfill links matching rows and writes only those",
  linkState.chapters[0].chapter_key === "ol-3" &&
  linkState.chapters[1].chapter_key === "ol-1" &&
  linkState.chapters[2].chapter_key === null &&
  writes.length === 2);
log("backfill never touches an existing link", linkState.chapters[3].chapter_key === "ol-7");

log("SCE add-chapter routes through the linked creator (the prompt variant was retired)",
  /function quickCreateChapterFast\(statePos\)[\s\S]*?sceCreateLinkedChapter\(statePos, ""\)/.test(timelineSrc));
log("the linked creator makes a plan chapter and a placement row",
  /function sceCreateLinkedChapter\(statePos, title, onDone\)[\s\S]*?act\.children\.push\(chapter\)[\s\S]*?syncOutlineToSegments\(\)[\s\S]*?savePlanOutline\(\)[\s\S]*?chapter_key: key \|\| null/.test(coreSrc));
log("the chapter inspector links to plan/writing chapters",
  /id='sceChapterLink'[\s\S]*?sceChapterLinkOptionsHtml_\(chapter\)/.test(inspector) &&
  /chapter\.chapter_key = document\.getElementById\("sceChapterLink"\)\.value \|\| null/.test(inspector));
log("renaming a linked chapter renames the plan/writing chapter",
  /if \(chapter\.chapter_key && typeof syncSegmentTitleToOutline === "function"\)[\s\S]*?syncSegmentTitleToOutline\(String\(chapter\.chapter_key\), chapter\.title\)/.test(inspector));
log("deleting a chapter placement never deletes the plan chapter",
  !/sceDeleteChapter[\s\S]{0,400}?(deletePlanNode|deleteSupabaseProjectSectionsByKeys)/.test(coreSrc + inspector));
log("beat rows can bind to a chapter",
  /plot-row-chapter' data-row-chapter=/.test(clientSrc) &&
  /plotRowChapterOptionsHtml_\(r\)/.test(clientSrc) &&
  /rcRow\.chapter = String\(t\.value \|\| ""\)/.test(clientSrc));
log("the link pass re-runs when the outline arrives",
  /sceLinkChaptersToOutline_\(function \(\) \{[\s\S]*?renderSCETimeline/.test(clientSrc) &&
  /_sceState\.chapters = result\.chapters \|\| \[\];[\s\S]*?sceLinkChaptersToOutline_\(null\)/.test(coreSrc));

console.log("\n== cleanup (Phase 4): dead code removed, nothing lost ==");
const gone = [
  "parseDraftChapterTitleParts", "buildDraftChapterLabel", "parseWritingWorkspaceSegments",
  "getWritingWorkspaceSectionPayloadsCurrent", "updateSectionSortOrders",
  "createWritingWorkspaceNewChapter", "deleteWritingWorkspaceChapter",
  "moveWritingWorkspaceChapter", "createWritingWorkspaceNewScene"
];
log("the dormant writing chapter CRUD and its helpers are gone",
  gone.every(function (name) {
    return !new RegExp("function\\s+" + name + "\\s*\\(").test(clientSrc);
  }));
log("auto-save (the live writer) survives",
  (clientSrc.match(/function\s+scheduleWritingWorkspaceAutoSave\s*\(/g) || []).length === 1);
log("live helpers of the writing pipeline survive",
  /function\s+getDraftStructureTemplate\s*\(/.test(clientSrc) &&
  /function\s+inferWritingWorkspaceSegmentKind\s*\(/.test(clientSrc) &&
  /function\s+buildWritingWorkspaceSegmentsFromSections\s*\(/.test(clientSrc) &&
  /function\s+renderWritingChapterList\s*\(/.test(clientSrc));
log("no pin or wiring references the removed functions",
  gone.every(function (name) {
    return !new RegExp("\\b" + name + "\\b").test(clientSrc);
  }));
log("the inspector points at Plan/Story for growth, not removed buttons",
  /Use the Plan tab \(or the Story tab\) to add or move chapters\./.test(clientSrc) &&
  clientSrc.indexOf("Use New Chapter or New Scene") === -1);

const planSrc = fs.readFileSync(path.join(ROOT, "scripts", "plan-outline.html"), "utf8");
const outlineSandbox = new Function(
  "appState",
  extractFunction(planSrc, "getPlanOutline") + "\nreturn getPlanOutline;"
);
const legacyOutline = { acts: [], brainstorming: "keep me", characterArcs: "and me", worldBuilding: "me too" };
const withLegacy = outlineSandbox({ writingWorkspace: { outline: legacyOutline } })();
log("legacy outline fields still round-trip untouched",
  withLegacy.brainstorming === "keep me" &&
  withLegacy.characterArcs === "and me" &&
  withLegacy.worldBuilding === "me too");
const fresh = outlineSandbox({ writingWorkspace: { outline: null } })();
log("fresh outlines no longer grow the dead fields",
  !("brainstorming" in fresh) && !("characterArcs" in fresh) && !("worldBuilding" in fresh) &&
  Array.isArray(fresh.acts));

console.log("\n== scene identity (Phase A): one scene model ==");
const sceneMigration = fs.existsSync(path.join(ROOT, "migrations", "20261206_add_sce_scene_key.sql"))
  ? fs.readFileSync(path.join(ROOT, "migrations", "20261206_add_sce_scene_key.sql"), "utf8")
  : "";
log("scene_key migration exists and is additive only",
  sceneMigration.length > 0 &&
  /ADD COLUMN IF NOT EXISTS scene_key TEXT/i.test(sceneMigration) &&
  !/DROP\s+(TABLE|COLUMN)/i.test(sceneMigration) &&
  !/DELETE\s+FROM/i.test(sceneMigration) &&
  !/UPDATE\s+/i.test(sceneMigration));
log("the scene migration states its RLS position", /No RLS change is needed/i.test(sceneMigration));

log("scene_key is probed like sce_chapters.chapter_key",
  /function sceHasSceneKeyColumn\(\)[\s\S]*?return Promise\.resolve\(_sceSceneKeyColumn\)[\s\S]*?select\('scene_key'\)/.test(codexSrc) &&
  codexSrc.indexOf("20261206_add_sce_scene_key.sql") !== -1 &&
  /_sbDefine\('sceSceneKeyScopeReady'/.test(codexSrc));
log("sceSaveScene gates scene_key on the probe with a fallback retry",
  /_sbDefine\('sceSaveScene'[\s\S]*?sceHasSceneKeyColumn\(\)\.then[\s\S]*?return write\(withKey\)\.catch[\s\S]*?return write\(payload\)[\s\S]*?sceneKeyFailed: true/.test(codexSrc));
log("partial scene saves can never wipe an existing link",
  /hasOwnProperty\.call\(parsed, 'scene_key'\)/.test(codexSrc) &&
  /if \(hasColumn && hasKeyField\) withKey\.scene_key = sceneKeyText/.test(codexSrc));
log("scene snapshots carry scene_key and every saved column",
  /function sceSnapshotScene\(sceneId\)[\s\S]*?scene_key:[\s\S]*?before_text:[\s\S]*?next_text:/.test(coreSrc));

const sceneSandbox = new Function(
  "appState", "getPlanOutline", "_sceState", "sceSceneCache", "sceWriteSceneRow", "escapeHtml",
  extractFunction(coreSrc, "sceOutlineScenesForChapter_") + "\n\n" +
  extractFunction(coreSrc, "sceSceneMatchKey_") + "\n\n" +
  extractFunction(coreSrc, "sceLinkScenesToOutline_") + "\n" +
  "return { sceOutlineScenesForChapter_, sceSceneMatchKey_, sceLinkScenesToOutline_ };"
);
const sceneOutline = {
  acts: [{ id: "a1", children: [
    { id: "ol-c1", type: "chapter", title: "Chapter 1", children: [
      { id: "ol-s1", type: "scene", title: "Scene 1" },
      { id: "ol-s2", type: "scene", title: "Scene 2: The Letter" },
      { id: "ol-s3", type: "scene", title: "The Betrayal" }
    ] },
    { id: "ol-c2", type: "chapter", title: "Chapter 2", children: [
      { id: "ol-s4", type: "scene", title: "Scene 1" }
    ] }
  ] }]
};
const sceneWrites = [];
const sceneCache = { 11: [], 12: [] };
const sc = sceneSandbox(
  { writingWorkspace: { outline: sceneOutline } },
  function () { return sceneOutline; },
  { chapters: [
    { id: 11, title: "Chapter 1", chapter_key: "ol-c1" },
    { id: 12, title: "Chapter 2", chapter_key: "ol-c2" }
  ] },
  function () { return sceneCache; },
  function (row, cb) { sceneWrites.push(row.id + "->" + row.scene_key); if (cb) cb(); },
  function (s) { return String(s); }
);
const sceneMatch = sc.sceSceneMatchKey_;
log("scene match keeps an existing link",
  sceneMatch({ scene_key: "ol-s9", title: "Scene 1" }, [{ id: "ol-s1", title: "Scene 1" }]) === "ol-s9");
log("scene match finds exact titles",
  sceneMatch({ title: "The Betrayal" }, sc.sceOutlineScenesForChapter_({ chapter_key: "ol-c1" })) === "ol-s3");
log("scene match falls back to the Scene N number within the chapter",
  sceneMatch({ title: "Scene 2" }, sc.sceOutlineScenesForChapter_({ chapter_key: "ol-c1" })) === "ol-s2" &&
  sceneMatch({ title: "Scene 1" }, sc.sceOutlineScenesForChapter_({ chapter_key: "ol-c2" })) === "ol-s4");
log("two 'Scene 1's in different chapters cannot collide",
  sc.sceOutlineScenesForChapter_({ chapter_key: "ol-c1" }).map(function (s) { return s.id; }).join() === "ol-s1,ol-s2,ol-s3");
log("scene match rejects conflicting subtitles",
  sceneMatch({ title: "Scene 2: Falling" }, [{ id: "ol-s2", title: "Scene 2: The Letter" }]) === null);

sceneCache[11] = [
  { id: 1, chapter_id: 11, title: "The Betrayal", scene_key: null },
  { id: 2, chapter_id: 11, title: "Scene 1", scene_key: null },
  { id: 3, chapter_id: 11, title: "Scene 404", scene_key: null },
  { id: 4, chapter_id: 11, title: "Linked", scene_key: "ol-s7" }
];
sceneCache[12] = [{ id: 5, chapter_id: 12, title: "Scene 1", scene_key: null }];
sceneWrites.length = 0;
sc.sceLinkScenesToOutline_(null);
log("scene backfill links within the chapter and writes only gains",
  sceneCache[11][0].scene_key === "ol-s3" &&
  sceneCache[11][1].scene_key === "ol-s1" &&
  sceneCache[11][2].scene_key === null &&
  sceneCache[12][0].scene_key === "ol-s4" &&
  sceneWrites.length === 3);
log("scene backfill never touches an existing link", sceneCache[11][3].scene_key === "ol-s7");

log("SCE add-scene routes through the linked creator",
  /function quickCreateScene\(chapterId\)[\s\S]*?sceCreateLinkedScene\(chapter, ""\)/.test(timelineSrc) &&
  /sceCreateLinkedScene\(chapter, title, function \(\)/.test(inspector));
log("the linked scene creator makes a plan scene and an SCE row",
  /function sceCreateLinkedScene\(chapter, title, onDone\)[\s\S]*?chapterNode\.children\.push\(scene\)[\s\S]*?scene_key: key \|\| null/.test(coreSrc));
log("the scene inspector links to plan/writing scenes",
  /id='sceSceneLink'[\s\S]*?sceSceneLinkOptionsHtml_\(scene, sceneChapter\)/.test(inspector) &&
  /scene\.scene_key = document\.getElementById\("sceSceneLink"\)\.value \|\| null/.test(inspector));
log("renaming a linked scene renames the plan/writing scene",
  /if \(scene\.scene_key && typeof updatePlanNodeTitle === "function"\)[\s\S]*?updatePlanNodeTitle\(String\(scene\.scene_key\), scene\.title\)/.test(inspector));
log("the scene link pass runs when scenes finish loading",
  /sceLinkScenesToOutline_\(null\);[\s\S]{0,80}?finish\(\)/.test(coreSrc));

const planSrc2 = fs.readFileSync(path.join(ROOT, "scripts", "plan-outline.html"), "utf8");
const povSandbox = new Function(
  extractFunction(planSrc2, "scenePovType_") + "\nreturn scenePovType_;"
)();
log("one POV model: povType/povCharacterId are what scene creators write",
  /type: "scene"[\s\S]{0,240}?povType: ""[\s\S]{0,80}?povCharacterId: ""/.test(planSrc2) &&
  !/type: "scene"[\s\S]{0,240}?pov: ""/.test(planSrc2));
log("legacy pov values normalize on read",
  povSandbox({ povType: "First Person", pov: "ignored" }) === "First Person" &&
  povSandbox({ pov: "Third Person Limited" }) === "Third Person Limited" &&
  povSandbox({}) === "" && povSandbox(null) === "");
log("renderers read POV through the normalizer",
  /scenePovType_\(scene\) \|\| "Type"/.test(planSrc2) &&
  /scenePovType_\(scene\) === t/.test(planSrc2) &&
  /var scenePovType = scenePovType_\(scene\)/.test(planSrc2));

console.log("\n== one structure API (Phase B): edits propagate both ways ==");
log("renames flow Plan -> SCE through one path",
  /function storyRenamePushToSce_\(nodeId, title\)/.test(coreSrc) &&
  /storyRenamePushToSce_\(nodeId, node\.title\)/.test(planSrc2));
log("the rename push carries title only - never text fields",
  /function storyRenamePushToSce_\(nodeId, title\)[\s\S]*?chapter\.title = safeTitle[\s\S]*?sceWriteChapterRow\(chapter\)/.test(coreSrc) &&
  !/function storyRenamePushToSce_\(nodeId, title\)[\s\S]{0,900}?(before_text|what_happens|after_text|next_text)\s*=/.test(coreSrc));
log("renames find the linked row by chapter_key and scene_key",
  /String\(c\.chapter_key\) === safeKey/.test(coreSrc) &&
  /String\(s\.scene_key\) === safeKey/.test(coreSrc));
log("renames flow Writing -> outline -> SCE in one path (no refresh needed)",
  /function syncSegmentTitleToOutline\(segmentKey, newTitle\)[\s\S]{0,1200}?storyRenamePushToSce_\(segmentKey, chapters\[j\]\.title\)/.test(planSrc2));
log("the rename push re-renders SCE in BOTH branches (chapter path included)",
  /if \(chapter\) \{[\s\S]{0,260}?sceWriteChapterRow\(chapter\);[\s\S]{0,180}?\} else \{/.test(coreSrc) &&
  /function storyRenamePushToSce_[\s\S]{0,1600}?renderSCETimeline\(\);[\s\S]{0,140}?renderSCEInspector\(\);/.test(coreSrc));
const renameFn = new Function(
  "getPlanOutline", "storyRenamePushToSce_",
  extractFunction(planSrc2, "syncSegmentTitleToOutline") + "\nreturn syncSegmentTitleToOutline;"
);
const renameOutline = { acts: [{ id: "a1", children: [{ id: "k1", title: "Old" }] }] };
let renamePush = null;
const renameOk = renameFn(
  function () { return renameOutline; },
  function (id, title) { renamePush = id + "->" + title; }
)("k1", "New Title");
log("a Writing rename updates the outline AND pushes to SCE (behavioral)",
  renameOk === true && renameOutline.acts[0].children[0].title === "New Title" && renamePush === "k1->New Title");
log("creates flow Plan -> SCE (chapters and scenes)",
  /function storyCreatePlacementForChapter_\(chapterNode\)/.test(coreSrc) &&
  /function storyCreatePlacementForScene_\(sceneNode, chapterNode, onDone\)/.test(coreSrc) &&
  /storyCreatePlacementForChapter_\(newChapter\)/.test(planSrc2) &&
  /storyCreatePlacementForScene_\(newScene, chapter\)/.test(planSrc2));
log("placement follows the outline-global predecessor across acts",
  /for \(var fi = 0; fi < flat\.length; fi\+\+\)/.test(coreSrc) &&
  /for \(var fj = idx - 1; fj >= 0; fj--\)/.test(coreSrc) &&
  /prevRow\.end_state \|\| prevRow\.start_state \|\| 1/.test(coreSrc));
log("auto chapter numbers are global across acts (never restart at 1)",
  /totalChapters = \(outline\.acts \|\| \[\]\)\.reduce/.test(coreSrc) &&
  /title: String\(title \|\| ""\)\.trim\(\) \|\| \("Chapter " \+ \(totalChapters \+ 1\)\)/.test(coreSrc) &&
  /title: "Chapter " \+ \(totalChapters \+ 1\)/.test(planSrc2));

console.log("\n== one source of truth: outline owns order and titles ==");
log("canonical sort exists and is outline-ordered for linked chapters",
  /function sceSortChaptersCanonically_\(chs\)[\s\S]*?sceChapterOrderKey_\(a, map\) - sceChapterOrderKey_\(b, map\)/.test(coreSrc) &&
  /indexMap\[String\(ch\.chapter_key\)\] != null\) \{\s*return indexMap\[String\(ch\.chapter_key\)\]/.test(coreSrc));
log("display titles come from the outline for linked chapters",
  /function sceChapterDisplayTitle_\(chapter\)[\s\S]*?String\(ch\.id\) === String\(chapter\.chapter_key\)\) found = String\(ch\.title/.test(coreSrc) &&
  /sceChapterDisplayTitle_\(chapter\)/.test(timelineSrc));
log("the timeline renders in canonical order in BOTH group branches",
  (timelineSrc.match(/chs = sceSortChaptersCanonically_\(chs\);/g) || []).length === 2 &&
  !/chs\.sort\(function \(a, b\)/.test(timelineSrc));
log("the ChN numbering is canonical too",
  /function getChapterNumber\(chapterId\) \{[\s\S]*?sceSortChaptersCanonically_\(_sceState\.chapters/.test(timelineSrc));
log("placements that contradict outline order self-repair (text untouched)",
  /function storyRepairChapterPlacement_\(\)[\s\S]*?var floor = prevStart != null \? prevStart : start;[\s\S]*?wantSort = map\[String\(row\.chapter_key\)\] \+ 1/.test(coreSrc) &&
  !/function storyRepairChapterPlacement_\(\)[\s\S]{0,1600}?(before_text|what_happens|after_text|next_text)\s*=/.test(coreSrc));
log("the repair pass runs on every load (idempotent, writes only changes)",
  /if \(!pending\.length\) \{[\s\S]{0,220}?storyRepairChapterPlacement_\(\);/.test(coreSrc) &&
  /changed\.forEach\(function \(row\) \{ sceWriteChapterRow\(row\); \}\)/.test(coreSrc));

console.log("\n== drags move one source of truth (both views) ==");
log("Plan drag-between-acts pushes the new order to SCE and re-renders",
  /targetAct\.children = newChildren;[\s\S]{0,700}?storyMovePushToSce_\(flatKeys\);[\s\S]{0,240}?storyRepairChapterPlacement_\(\);[\s\S]{0,200}?renderSCETimeline\(\)/.test(planSrc2));
log("SCE drops move the outline node between its new neighbors (cross-act)",
  /function storyMoveOutlineChapterBetween_\(chapterKey, beforeKey, afterKey, targetActId, statePos\)/.test(coreSrc) &&
  /var targetAct = \(before && before\.act\) \|\| \(after && after\.act\) \|\| nodeAct;/.test(coreSrc) &&
  /storyMoveOutlineChapterBetween_\(String\(chapter\.chapter_key\), beforeKey/.test(timelineSrc));
log("the outline move keeps sortOrder fresh for segments and export",
  /storyMoveOutlineChapterBetween_[\s\S]{0,4200}?renumberOutlineChapters\(\);[\s\S]{0,160}?syncOutlineToSegments\(\);[\s\S]{0,160}?schedulePlanOutlineSave\(\)/.test(coreSrc));
log("repair pulls a reordered chapter into its gap (never moves neighbors)",
  /newStart = Math\.max\(start, floor\);[\s\S]{0,320}?newStart > nextStart && nextStart >= floor\) newStart = nextStart;/.test(coreSrc));
log("SCE drops push the outline move (the retired twin path is pinned as gone)",
  (timelineSrc.match(/storyMoveOutlineChapterBetween_\(String\(/g) || []).length === 1);
log("mirrored creates stamp the link and never duplicate (idempotent)",
  /if \(exists\) \{ resolve\(exists\); return; \}[\s\S]*?chapter_key: String\(chapterNode\.id\)/.test(coreSrc) &&
  /if \(exists\) \{ if \(onDone\) onDone\(exists\); return; \}[\s\S]*?scene_key: String\(sceneNode\.id\)/.test(coreSrc));
log("moves flow Plan -> SCE (chapter and scene order)",
  /function storyMovePushToSce_\(chapterKeysInOrder\)[\s\S]*?row\.sort_order = idx \+ 1/.test(coreSrc) &&
  /function storyMovePushScenesToSce_\(chapterNodeId, sceneKeysInOrder\)/.test(coreSrc) &&
  /storyMovePushToSce_\(chapters\.map/.test(planSrc2) &&
  /storyMovePushScenesToSce_\(chapter\.id, scenes\.map/.test(planSrc2));
log("moves travel as sort_order only - placement states untouched",
  /storyMovePushToSce_[\s\S]{0,600}?row\.sort_order = idx \+ 1;[\s\S]{0,200}?\}/.test(coreSrc) &&
  !/function storyMovePushToSce_[\s\S]{0,600}?(start_state|end_state)\s*=/.test(coreSrc));
log("mirrors work without the Story tab ever being opened (lazy composition)",
  /function storyEnsureSceComposition_\(cb\)[\s\S]*?sceGetComposition\(bookId\)/.test(coreSrc) &&
  /loadSCEChaptersAndScenes\(function \(\) \{ cb\(composition\); \}\)/.test(coreSrc));
log("rename/move pushes cannot be lost when rows are not loaded yet",
  /storyRenamePushToSce_[\s\S]*?storyEnsureSceComposition_\(function \(composition\) \{ if \(composition\) push\(\); \}\)/.test(coreSrc) &&
  /storyMovePushToSce_[\s\S]*?storyEnsureSceComposition_\(function \(composition\) \{ if \(composition\) push\(\); \}\)/.test(coreSrc) &&
  /storyMovePushScenesToSce_[\s\S]*?storyEnsureSceComposition_\(function \(composition\) \{ if \(composition\) push\(\); \}\)/.test(coreSrc));
log("double-click inline edits in SCE rename the plan node too (both kinds)",
  /sceStartInlineEditChapter[\s\S]*?chapter\.title = titleInput\.value;[\s\S]*?updatePlanNodeTitle\(String\(chapter\.chapter_key\), chapter\.title\)/.test(timelineSrc) &&
  /sceStartInlineEditScene[\s\S]*?scene\.title = titleInput\.value;[\s\S]*?updatePlanNodeTitle\(String\(scene\.scene_key\), scene\.title\)/.test(timelineSrc));
log("the rename push re-renders SCE immediately - no refresh needed",
  /storyRenamePushToSce_[\s\S]*?renderSCETimeline\(\);/.test(coreSrc));
log("height sync refuses to measure a hidden timeline (zero-height poisoning)",
  /function sceSyncSceneGroupHeights\(\)[\s\S]{0,640}?getClientRects\(\)\.length\) return;/.test(timelineSrc));
log("a ResizeObserver re-syncs heights when the timeline shows or resizes",
  /function sceWatchTimelineHeights_\(\)[\s\S]*?ResizeObserver[\s\S]*?sceSyncSceneGroupHeights\(\)/.test(timelineSrc) &&
  /sceSyncSceneGroupHeights\(\);[\s\S]{0,80}?sceWatchTimelineHeights_\(\);/.test(timelineSrc));

console.log("\n== universal 4-act framework: acts sit at fixed points ==");
const actFn = new Function(
  "appState", "getPlanOutline",
  extractVar(coreSrc, "SCE_ACT_FRAMEWORK") + "\n" +
  extractFunction(coreSrc, "sceActBandForState_") + "\n\n" +
  extractFunction(coreSrc, "sceActFrameworkActs_") + "\n\n" +
  extractFunction(coreSrc, "sceActBandTitle_") + "\n" +
  "return { SCE_ACT_FRAMEWORK: SCE_ACT_FRAMEWORK, sceActBandForState_: sceActBandForState_, sceActFrameworkActs_: sceActFrameworkActs_, sceActBandTitle_: sceActBandTitle_ };"
);
const fwOutline = { acts: [
  { id: "fa1", title: "Act I \u2014 Establish", children: [{ id: "c1" }] },
  { id: "fa2", title: "Act IIa \u2014 My Explore", children: [] },
  { id: "fa3", title: "Act IIb \u2014 Escalate", children: [] },
  { id: "fa4", title: "Act III \u2014 Resolve", children: [] }
] };
const actApi = actFn({ writingWorkspace: { outline: fwOutline } }, function () { return fwOutline; });
const bandFor = actApi.sceActBandForState_;

log("four acts on fixed states with the universal names and guides",
  actApi.SCE_ACT_FRAMEWORK.length === 4 &&
  actApi.SCE_ACT_FRAMEWORK.map(function (b) { return b.from + "-" + b.to; }).join("|") === "1-4|5-8|9-12|13-15" &&
  actApi.SCE_ACT_FRAMEWORK.map(function (b) { return b.roman + " " + b.name; }).join("|") ===
    "Act I Establish|Act IIa Explore|Act IIb Escalate|Act III Resolve" &&
  actApi.SCE_ACT_FRAMEWORK.map(function (b) { return b.guide; }).join("|") === [
    "Who are we following, what is their situation and what disrupts it?",
    "The character engages with the problem, experiments, discovers and learns.",
    "Understanding changes, consequences accumulate and difficult choices emerge.",
    "The character applies what they have learned, confronts the problem and experiences the consequences."
  ].join("|"));
log("every state maps to exactly one act band (boundaries at 5, 9, 13)",
  bandFor(1).key === "act1" && bandFor(4).key === "act1" &&
  bandFor(5).key === "act2a" && bandFor(8).key === "act2a" &&
  bandFor(9).key === "act2b" && bandFor(12).key === "act2b" &&
  bandFor(13).key === "act3" && bandFor(15).key === "act3");
log("the framework is active only for exactly four acts",
  actApi.sceActFrameworkActs_(fwOutline) === fwOutline.acts &&
  actApi.sceActFrameworkActs_({ acts: [{ id: "x" }] }) === null &&
  actApi.sceActFrameworkActs_({ acts: [] }) === null);
log("band titles are outline-owned, with the framework label as fallback",
  actApi.sceActBandTitle_(1) === "Act IIa \u2014 My Explore" &&
  actApi.sceActBandTitle_(0) === "Act I \u2014 Establish" &&
  actApi.sceActBandTitle_(2, { acts: [{ id: "x" }] }) === "Act IIb \u2014 Escalate");
log("acts are never stored on SCE rows (the fixed track owns them)",
  !/sceSaveChapter\([\s\S]{0,400}?act_id/.test(coreSrc) &&
  !/entry\.actStarts/.test(timelineSrc) && !/sce-act-sep/.test(timelineSrc));

// --- adoption: split by placement, nothing deleted ---
const adoptFn = new Function(
  "getPlanOutline", "generateOutlineNodeId", "renumberOutlineChapters",
  "syncOutlineToSegments", "schedulePlanOutlineSave", "storyRepairChapterPlacement_", "_sceState",
  extractVar(coreSrc, "SCE_ACT_FRAMEWORK") + "\n" +
  extractFunction(coreSrc, "sceActBandForState_") + "\n\n" +
  extractFunction(coreSrc, "storyAdoptActFramework_") + "\n" +
  "return { storyAdoptActFramework_: storyAdoptActFramework_ };"
);
const adoptOutline = { acts: [
  { id: "a1", title: "Act 1: Setup", children: [
    { id: "c1", title: "Chapter 1" },
    { id: "c2", title: "Chapter 2" }
  ] },
  { id: "a2", title: "Act 2: Confrontation", children: [
    { id: "c3", title: "Chapter 3" },
    { id: "c4", title: "Chapter 4" }
  ] },
  { id: "a3", title: "Act 3: Resolution", children: [
    { id: "c5", title: "Chapter 5" }
  ] }
] };
const adoptC1 = adoptOutline.acts[0].children[0];
const adoptC5 = adoptOutline.acts[2].children[0];
const adoptCalls = { renumber: 0, sync: 0, save: 0, repair: 0 };
let adoptId = 0;
const adoptApi = adoptFn(
  function () { return adoptOutline; },
  function () { return "new-act-" + (++adoptId); },
  function () { adoptCalls.renumber++; },
  function () { adoptCalls.sync++; },
  function () { adoptCalls.save++; },
  function () { adoptCalls.repair++; },
  { chapters: [
    { chapter_key: "c1", start_state: 2 },
    { chapter_key: "c2", start_state: 6 },
    { chapter_key: "c3", start_state: 10 },
    { chapter_key: "c5", start_state: 14 }
  ] }
);
adoptApi.storyAdoptActFramework_();
const adopted = adoptOutline.acts;
const idsOf = function (a) { return (a.children || []).map(function (c) { return c.id; }).join(","); };
log("adoption creates the four acts with the universal labels",
  adopted.length === 4 &&
  adopted.map(function (a) { return a.title; }).join("|") ===
    "Act I \u2014 Establish|Act IIa \u2014 Explore|Act IIb \u2014 Escalate|Act III \u2014 Resolve");
log("chapters land in the act whose states they sit in (not their old act)",
  idsOf(adopted[0]) === "c1" && idsOf(adopted[1]) === "c2" &&
  idsOf(adopted[2]) === "c3,c4" && idsOf(adopted[3]) === "c5");
log("unplaced chapters follow their neighbours (c4 joins c3 in IIb)",
  idsOf(adopted[2]) === "c3,c4");
log("chapters are re-parented, never recreated (identity and count preserved)",
  adopted[0].children[0] === adoptC1 && adopted[3].children[0] === adoptC5 &&
  adopted.reduce(function (n, a) { return n + a.children.length; }, 0) === 5);
log("old act titles survive in the new acts' notes",
  adopted[0].notes === "Previously: Act 1: Setup" &&
  adopted[1].notes === "Previously: Act 1: Setup" &&
  adopted[2].notes === "Previously: Act 2: Confrontation" &&
  adopted[3].notes === "Previously: Act 3: Resolution");
log("adoption keeps order fresh, persists, and snaps placements",
  adoptCalls.renumber === 1 && adoptCalls.sync === 1 && adoptCalls.save === 1 && adoptCalls.repair === 1);

// --- the check: adopt once, never forced ---
const checkFn = new Function(
  "appState", "getPlanOutline", "getSelectedProject", "confirm",
  "storyAdoptActFramework_", "renderPlanOutline", "renderSCETimeline",
  extractVar(coreSrc, "SCE_ACT_FRAMEWORK") + "\n" +
  extractFunction(coreSrc, "storyActFrameworkCheck_") + "\n" +
  "return { storyActFrameworkCheck_: storyActFrameworkCheck_ };"
);
let freshAdopted = 0, freshAsked = 0;
const freshOutline = { acts: [] };
checkFn(
  { writingWorkspace: { outline: freshOutline, segments: [] } },
  function () { return freshOutline; },
  function () { return { project_id: "p-fresh" }; },
  function () { freshAsked++; return true; },
  function () { freshAdopted++; }, function () {}, function () {}
).storyActFrameworkCheck_();
log("a fresh empty project starts on the framework without asking",
  freshAdopted === 1 && freshAsked === 0);
let asked = 0, adopted2 = 0;
const oldOutline = { acts: [{ id: "a1", children: [] }] };
const checkApi2 = checkFn(
  { writingWorkspace: { outline: oldOutline, segments: [{ key: "s1" }] } },
  function () { return oldOutline; },
  function () { return { project_id: "p-ask" }; },
  function () { asked++; return true; },
  function () { adopted2++; }, function () {}, function () {}
);
checkApi2.storyActFrameworkCheck_();
checkApi2.storyActFrameworkCheck_();
log("an existing outline is asked once per project and converges on yes",
  asked === 1 && adopted2 === 1);
let asked3 = 0, adopted3 = 0;
const declineOutline = { acts: [{ id: "a1", children: [] }] };
const checkApi3 = checkFn(
  { writingWorkspace: { outline: declineOutline, segments: [{ key: "s1" }] } },
  function () { return declineOutline; },
  function () { return { project_id: "p-decline" }; },
  function () { asked3++; return false; },
  function () { adopted3++; }, function () {}, function () {}
);
checkApi3.storyActFrameworkCheck_();
checkApi3.storyActFrameworkCheck_();
log("declining leaves the outline alone and never re-asks",
  asked3 === 1 && adopted3 === 0 && declineOutline.acts.length === 1);

console.log("\n== act headers on the timeline: fixed, not floating ==");
log("act headers render at fixed band boundaries, never at chapter positions",
  /sceActBandForState_\(representativePos\)/.test(timelineSrc) &&
  /_lastBandKey/.test(timelineSrc) &&
  !/entry\.actStarts/.test(timelineSrc) && !/sce-act-sep/.test(timelineSrc));
log("one full-width band row per boundary (no per-column copies to align)",
  (timelineSrc.match(/class='sce-act-band'/g) || []).length === 1 &&
  /\.sce-act-band \{[\s\S]{0,240}?border-top: 1px solid var\(--border\);/.test(stylesSrc));
log("the band header carries the outline's title, its states and its guide",
  /sceActBandTitle_\(bandIdx\)/.test(timelineSrc) &&
  /sce-act-band-states/.test(timelineSrc) && /actBand\.guide/.test(timelineSrc));
log("Plan act headers show the act's fixed territory and guide",
  /plan-act-guide/.test(planSrc2) && /band\.guide/.test(planSrc2));
log("the four acts are structure: add/delete hidden while the framework is active",
  /el\.planOutlineAddAct\.hidden = !!acts4/.test(planSrc2) &&
  /\(acts4 \? '' : '<button type="button" class="plan-act-action" data-action="delete-act"/.test(planSrc2) &&
  /storyActFrameworkCheck_\(\)/.test(planSrc2));
log("fresh outlines and imports start on the four framework acts",
  /function sceCreateLinkedChapter[\s\S]{0,1800}?outline\.acts = SCE_ACT_FRAMEWORK\.map\(function \(band, bi\)/.test(coreSrc) &&
  /function splitIntoFrameworkActs\(chapters\)/.test(planSrc2) &&
  (planSrc2.match(/splitIntoFrameworkActs\(chapters\);/g) || []).length === 2);

console.log("\n== territory: placements live inside their act's states ==");
log("the repair knows each linked chapter's band when the framework is active",
  /bandByKey\[String\(ch\.id\)\] = SCE_ACT_FRAMEWORK\[bi\]/.test(coreSrc) &&
  /var acts4 = sceActFrameworkActs_\(/.test(coreSrc));
log("placements clamp into the act's states (span preserved where it fits)",
  /s = Math\.min\(Math\.max\(s, band\.from\), Math\.max\(band\.from, band\.to - span \+ 1\)\);/.test(coreSrc) &&
  /if \(band\) newStart = Math\.min\(Math\.max\(newStart, band\.from\)/.test(coreSrc) &&
  /if \(band && newEnd > band\.to\) newEnd = band\.to;/.test(coreSrc));
log("the gap walk compares pre-clamped neighbors (no cross-act dragging)",
  /var clampInfo = linked\.map\(function \(row\) \{[\s\S]{0,760}?return \{ start: s, end: e, span: e - s \+ 1, band: band \};/.test(coreSrc) &&
  /var nextStart = next \? next\.start : null;/.test(coreSrc));
log("territory repair still never touches text",
  !/function storyRepairChapterPlacement_\(\)[\s\S]{0,2600}?(before_text|what_happens|after_text|next_text)\s*=/.test(coreSrc));
log("SCE drops parent the chapter into the drop state's act (empty rows too)",
  /bandAct \? String\(bandAct\.id\) : null, statePos\)/.test(timelineSrc) &&
  /if \(targetActId\) \{[\s\S]{0,240}?if \(forced\) targetAct = forced;/.test(coreSrc) &&
  /else if \(statePos != null && typeof _sceState !== "undefined"\)/.test(coreSrc));
log("without the framework, SCE creates still land in the nearest act",
  /function sceInferActForPlacement_\(outline, statePos, sortOrder\)/.test(coreSrc) &&
  /sceInferActForPlacement_\(outline, statePos, sortOrder\) \|\| outline\.acts\[outline\.acts\.length - 1\]/.test(coreSrc) &&
  /before && actOfKey\(before\.chapter_key\)[\s\S]{0,80}?after && actOfKey\(after\.chapter_key\)/.test(coreSrc));

console.log("\n== empty acts and states are valid drop targets ==");
log("an empty act grid is a real drop target (hoverable height + hint)",
  /\.plan-chapter-grid:empty \{[\s\S]{0,200}?min-height:/.test(stylesSrc) &&
  /\.plan-chapter-grid:empty::after/.test(stylesSrc));
log("hovering an empty act pulls the card in so the drop can find it",
  /chapter !== dragged && !g\.querySelector\("\.plan-chapter:not\(\.dragging\)"\) && dragged\.parentNode !== g/.test(planSrc2) &&
  /_flipMulti\(gridsE, function \(\) \{ g\.appendChild\(dragged\); \}\)/.test(planSrc2));
log("the Plan drop can never swallow the dragged chapter (auto-append)",
  /if \(_draggedChapterId && domIds\.indexOf\(_draggedChapterId\) === -1\) domIds\.push\(_draggedChapterId\);/.test(planSrc2));
log("the chapter cell accepts drops anywhere (not just blocks and the +)",
  /document\.querySelectorAll\("\.sce-state-cell-chapters"\)\.forEach/.test(timelineSrc) &&
  /if \(e\.target\.closest\("\.sce-chapter-block, \.sce-chapter-drop-zone"\)\) return;/.test(timelineSrc) &&
  /moveChapterToStateAt\(draggedId, appendState, targetChapters\.length\);/.test(timelineSrc) &&
  /targetChapters = _sceState\.chapters\.filter\(function \(c\) \{[\s\S]{0,120}?Number\(c\.id\) !== draggedId;/.test(timelineSrc));
log("zone drops stop propagation (no double move under the cell handler)",
  /zone\.addEventListener\("drop", function \(e\) \{\s*e\.preventDefault\(\);\s*e\.stopPropagation\(\);/.test(timelineSrc));
log("the cell drop highlight exists",
  /\.sce-state-cell-chapters\.is-drop-target/.test(stylesSrc));

console.log("\n== creation and destruction respect the whole story spine ==");
log("a Plan-created chapter is placed inside its ACT's states (band clamp)",
  /statePos = Math\.min\(Math\.max\(statePos, band0\.from\), band0\.to\);/.test(coreSrc) &&
  /\(\(outline && outline\.acts\) \|\| \[\]\)\.forEach\(function \(act, ai\) \{[\s\S]{0,200}?actIdx = ai;/.test(coreSrc));
const createFn = new Function(
  "storyEnsureSceComposition_", "_sceState", "getPlanOutline", "SCE_ACT_FRAMEWORK",
  "supabaseRunner", "sceUndoAddChapter", "renderSCETimeline",
  extractFunction(coreSrc, "storyCreatePlacementForChapter_") + "\nreturn storyCreatePlacementForChapter_;"
);
let createPayload = null;
const createRunner = {
  withSuccessHandler: function () { return this; },
  withFailureHandler: function () { return this; },
  sceSaveChapter: function (json) { createPayload = JSON.parse(json); }
};
const createOutline = { acts: [
  { id: "ca1", children: [{ id: "cA", title: "A" }] },
  { id: "ca2a", children: [] },
  { id: "ca2b", children: [{ id: "cC", title: "C" }] },
  { id: "ca3", children: [{ id: "cNew", title: "New" }] }
] };
const createApi = createFn(
  function (cb) { cb({ id: 99 }); },
  { chapters: [] },
  function () { return createOutline; },
  actApi.SCE_ACT_FRAMEWORK,
  createRunner,
  function () {},
  undefined
);
createApi({ id: "cNew", title: "New" });
log("with no SCE rows loaded, a chapter created in Act III lands at 13-15 (not state 1)",
  !!createPayload && createPayload.start_state >= 13 && createPayload.start_state <= 15 &&
  createPayload.chapter_key === "cNew");
createPayload = null;
const createOutline2 = { acts: [
  { id: "ca1", children: [{ id: "cA", title: "A" }] },
  { id: "ca2a", children: [] },
  { id: "ca2b", children: [{ id: "cC", title: "C" }, { id: "cNew2", title: "New2" }] },
  { id: "ca3", children: [] }
] };
const createApi2 = createFn(
  function (cb) { cb({ id: 99 }); },
  { chapters: [{ id: 7, chapter_key: "cC", start_state: 11, end_state: 11 }] },
  function () { return createOutline2; },
  actApi.SCE_ACT_FRAMEWORK,
  createRunner,
  function () {},
  undefined
);
createApi2({ id: "cNew2", title: "New2" });
log("the predecessor still fine-tunes position WITHIN the act's band",
  !!createPayload && createPayload.start_state === 11);
log("Plan 'Delete all' and SCE 'Reset' both wipe the whole story spine",
  /function storyWipeStorySpine_\(\)/.test(coreSrc) &&
  /function deleteAllPlanOutline\(\)[\s\S]{0,1600}?storyWipeStorySpine_\(\); return;/.test(planSrc2) &&
  /function sceResetAll\(\) \{\s*storyWipeStorySpine_\(\);\s*\}/.test(coreSrc));
log("the wipe clears BOTH stores: SCE rows + outline + sections + notes",
  /function storyWipeStorySpine_\(\)[\s\S]*?sceDeleteChapter\(ch\.id\)/.test(coreSrc) &&
  /function storyWipeStorySpine_\(\)[\s\S]*?sceDeleteEpisode\(ep\.id\)/.test(coreSrc) &&
  /function storyWipeStorySpine_\(\)[\s\S]*?outline\.acts = \[\];/.test(coreSrc) &&
  /function storyWipeStorySpine_\(\)[\s\S]*?deleteSupabaseProjectSectionsByKeysFromClient/.test(coreSrc) &&
  /function storyWipeStorySpine_\(\)[\s\S]*?savedOutlineChapterStates = \{\};/.test(coreSrc));
log("the wipe loads DB rows first (Plan-created rows can never survive it)",
  /storyEnsureSceComposition_\(function \(\) \{ deleteRows\(\); \}\);/.test(coreSrc));
log("both confirms name the cross-store scope (no silent surprises)",
  /DELETE ALL STORY DATA\?[\s\S]{0,400}?Story \(SCE\) tab/.test(planSrc2) &&
  /Plan outline and writing sections/.test(fs.readFileSync(path.join(ROOT, "Index.html"), "utf8")));

console.log("\n== drops move what the user SEES (canonical order) ==");
log("moves insert in canonical order, never raw sort_order order",
  /var stateChapters = sceSortChaptersCanonically_\(_sceState\.chapters\.filter\(function \(c\) \{ return c\.start_state === statePos && Number\(c\.id\) !== chapterId; \}\)\)/.test(timelineSrc) &&
  /var withoutDragged = sceSortChaptersCanonically_\(_sceState\.chapters\.filter/.test(timelineSrc));
log("episode-row drops land at the TARGET chapter's state (no silent no-op)",
  /var targetRow = _sceState\.chapters\.find\(function \(c\) \{ return Number\(c\.id\) === targetId; \}\);[\s\S]{0,200}?var statePos = Number\(targetRow\.start_state\);/.test(timelineSrc) &&
  /function sceRowChapters_\(stateRow, draggedId\)/.test(timelineSrc));
log("row-level drops append at the end of what the row shows (episodes too)",
  /var rowChs = sceRowChapters_\(stateRow, draggedId\);[\s\S]{0,480}?moveChapterToStateAt\(draggedId, appendState, targetChapters\.length\);/.test(timelineSrc) &&
  (timelineSrc.match(/sceRowChapters_\(stateRow, draggedId\);/g) || []).length === 2);
log("moves preserve spans (end_state follows the drop, never collapses)",
  /var spanLen = Math\.max\(0, Number\(chapter\.end_state[\s\S]{0,200}?chapter\.end_state = Number\(statePos\) \+ spanLen;/.test(timelineSrc));
log("the reload callback never calls a boolean as a function",
  /sceWriteChapterRows\(after, function \(\) \{ sceReloadAndRender\(\); \}\);/.test(timelineSrc));

console.log("\n== Phase C: one delete flow (data security) ==");
const delFn = new Function(
  "appState", "getPlanOutline", "getSelectedProject", "_sceState", "sceSceneCache",
  "sceSnapshotChapter", "sceSnapshotScene", "confirm", "supabaseRunner", "callAppsScriptJson",
  "plotThreadLoad_", "plotThreadData", "plotThreadScopeForProject_", "plotThreadRegistry_",
  "renumberOutlineChapters", "syncOutlineToSegments", "schedulePlanOutlineSave",
  "renderPlanOutline", "sceReloadAndRender", "sceRenderPlot",
  "localStorage", "sceWriteChapterRow", "sceWriteSceneRow",
  "sceOutlineChapters_", "alert",
  "renderSCETimeline", "renderSCEInspector",
  extractFunction(coreSrc, "storyDeletedStashKey_") + "\n\n" +
  extractFunction(coreSrc, "storyDeletedStash_") + "\n\n" +
  extractFunction(coreSrc, "storyDeletedStashPush_") + "\n\n" +
  extractFunction(coreSrc, "storyDeletedStashDrop_") + "\n\n" +
  extractFunction(coreSrc, "storyPlotRefsMutate_") + "\n\n" +
  extractFunction(coreSrc, "sceChapterMatchKey_") + "\n\n" +
  extractFunction(coreSrc, "storySceRunWrites_") + "\n\n" +
  extractFunction(coreSrc, "storySceRemoveLocal_") + "\n\n" +
  extractFunction(coreSrc, "storySceRestoreLocal_") + "\n\n" +
  extractFunction(coreSrc, "storyDeleteNode_") + "\n\n" +
  extractFunction(coreSrc, "storyCleanupOrphanRows_") + "\n\n" +
  extractFunction(coreSrc, "storyRestoreDeleted_") + "\n" +
  "return { storyDeleteNode_: storyDeleteNode_, storyCleanupOrphanRows_: storyCleanupOrphanRows_, storyRestoreDeleted_: storyRestoreDeleted_ };"
);

// A supabaseRunner fake that CAPTURES each op's settle callbacks, so tests
// can prove the confirming reload waits for the server writes to land.
function makeRunner(calls, sceOps) {
  function chain() {
    const c = {
      ok: null, err: null,
      withSuccessHandler: function (h) { c.ok = h; return c; },
      withFailureHandler: function (h) { c.err = h; return c; },
      sceDeleteBlock: (id) => { calls.push("block:" + id); sceOps.push(c); },
      sceDeleteChapter: (id) => { calls.push("chapter:" + id); sceOps.push(c); },
      sceDeleteScene: (id) => { calls.push("scene:" + id); sceOps.push(c); },
      sceSaveBlock: (j) => { calls.push("saveblock:" + JSON.parse(j).id); sceOps.push(c); },
      sceSaveChapter: (j) => { calls.push("savechapter:" + JSON.parse(j).id); sceOps.push(c); },
      sceSaveScene: (j) => { calls.push("savescene:" + JSON.parse(j).id); sceOps.push(c); }
    };
    return c;
  }
  return {
    withSuccessHandler: function (h) { const c = chain(); c.ok = h; return c; },
    withFailureHandler: function (h) { const c = chain(); c.err = h; return c; }
  };
}

function flushSceOps(sceOps) {
  sceOps.splice(0).forEach((c) => { if (typeof c.ok === "function") c.ok(); });
}

function makeDeleteWorld(confirmResult, opts) {
  opts = opts || {};
  const delOutline = { acts: [{ id: "actA", title: "Act", children: [
    { id: "k1", title: "The Storm", children: [{ id: "sk1", title: "S1" }] }
  ] }] };
  const delState = {
    chapters: [{ id: 1, composition_id: 9, title: "The Storm", start_state: 5, end_state: 5, sort_order: 1, chapter_key: opts.unlinkedRow ? null : "k1" }],
    blocks: [{ id: 9, scene_id: 5, layer_id: 1 }]
  };
  const delCache = { "1": [{ id: 5, chapter_id: 1, title: "S1", sort_order: 1, scene_key: "sk1" }] };
  const plotData = { rows: [{ id: "r1", chapter: "k1", label: "Entry point" }], rowsByScope: {} };
  const store = {};
  const calls = [];
  const sceOps = [];
  let confirmMsg = "";
  const plotLoad = opts.plotLoadFails
    ? () => ({ then: function (res, rej) { rej(new Error("no plot doc")); return this; } })
    : () => ({ then: function (res) { res(null); return this; } });
  const api = delFn(
    { writingWorkspace: {
      segments: [{ key: "k1", title: "The Storm", text: "PROSE", wordCount: 2, sortOrder: 1 }],
      chapterNotes: { k1: "NOTE" },
      chapterFixes: { k1: "FIX" }
    } },
    () => delOutline,
    () => ({ project_id: 7 }),
    delState,
    () => delCache,
    (id) => {
      const ch = delState.chapters.find((c) => Number(c.id) === Number(id));
      return ch ? { id: ch.id, composition_id: ch.composition_id, title: ch.title, start_state: ch.start_state,
        end_state: ch.end_state, sort_order: ch.sort_order, notes: ch.notes, color: ch.color,
        chapter_key: ch.chapter_key, episode_id: ch.episode_id, before_text: ch.before_text,
        what_happens: ch.what_happens, after_text: ch.after_text, next_text: ch.next_text,
        scenes: (delCache[ch.id] || []).map((s) => ({ id: s.id, chapter_id: s.chapter_id, title: s.title, sort_order: s.sort_order, scene_key: s.scene_key })),
        blocks: [] } : null;
    },
    (id) => ({ scene: { id: Number(id) }, blocks: [] }),
    (msg) => { confirmMsg = msg; return confirmResult; },
    makeRunner(calls, sceOps),
    (fn, args) => { calls.push("sections:" + args[1]); return { catch: function () {} }; },
    plotLoad,
    () => plotData,
    () => ({ projectId: 7 }),
    (scope, mutator) => { mutator(plotData); return { then: function () { return this; } }; },
    () => { calls.push("renumber"); },
    () => { calls.push("sync"); },
    () => { calls.push("save"); },
    () => { calls.push("renderPlan"); },
    () => { calls.push("renderSCE"); },
    () => { calls.push("renderPlot"); },
    { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } },
    (row, cb) => { calls.push("sceWriteChapterRow:" + row.id); if (cb) sceOps.push({ ok: cb }); },
    (row, cb) => { calls.push("sceWriteSceneRow:" + row.id); if (cb) sceOps.push({ ok: cb }); },
    () => (delOutline.acts[0] || {}).children || [],
    () => {},
    () => calls.push("paintSCE"),
    () => calls.push("paintSCE")
  );
  return { api, delOutline, delState, delCache, plotData, store, calls, getConfirmMsg: () => confirmMsg, flushSce: () => flushSceOps(sceOps) };
}

let wDel = makeDeleteWorld(false);
wDel.api.storyDeleteNode_("k1");
log("cancel touches NOTHING (all-or-nothing: no store is written first)",
  wDel.calls.length === 0 && wDel.delOutline.acts[0].children.length === 1 &&
  Object.keys(wDel.store).length === 0 && wDel.plotData.rows[0].chapter === "k1");

wDel = makeDeleteWorld(true);
wDel.api.storyDeleteNode_("k1");
const delMsg = wDel.getConfirmMsg();
log("the dialog names EVERYTHING that goes (prose, notes, blocks, plot refs)",
  /draft text/.test(delMsg) && /note\(s\) and 1 fix\(es\)/.test(delMsg) &&
  /timeline idea block\(s\)/.test(delMsg) && /plot beat reference\(s\)/.test(delMsg) &&
  /Recently deleted/.test(delMsg));
log("confirming removes it from EVERY store (outline + rows + blocks + sections)",
  wDel.delOutline.acts[0].children.length === 0 &&
  wDel.calls.indexOf("block:9") !== -1 && wDel.calls.indexOf("chapter:1") !== -1 &&
  wDel.calls.indexOf("sections:draft") !== -1 && wDel.calls.indexOf("sections:notes") !== -1 &&
  wDel.calls.indexOf("sections:fixes") !== -1 && wDel.plotData.rows[0].chapter === "");
log("scene rows ride along with their chapter (no separate scene delete)",
  wDel.calls.indexOf("scene:5") === -1);
log("the bundle is stashed BEFORE anything is removed (restore always possible)",
  Object.keys(wDel.store).some((k) => k.indexOf("story_deleted_") === 0) &&
  wDel.store["story_deleted_7"].indexOf("PROSE") !== -1 &&
  wDel.store["story_deleted_7"].indexOf("The Storm") !== -1);
const delStamp = JSON.parse(wDel.store["story_deleted_7"])[0].stamp;
wDel.api.storyRestoreDeleted_(delStamp);
log("restore brings back the subtree, prose and rows (ids preserved)",
  wDel.delOutline.acts[0].children.length === 1 &&
  wDel.delOutline.acts[0].children[0].id === "k1" &&
  wDel.delOutline.acts[0].children[0].children[0].id === "sk1" &&
  wDel.calls.indexOf("sceWriteChapterRow:1") !== -1 &&
  wDel.calls.indexOf("sceWriteSceneRow:5") !== -1 &&
  JSON.parse(wDel.store["story_deleted_7"] || "[]").length === 0);
log("restore paints instantly too (its reload waits for the writes)",
  wDel.delState.chapters.length === 1 && wDel.calls.indexOf("renderSCE") === -1);
log("restore returns the plot references too",
  wDel.plotData.rows[0].chapter === "k1");
log("Plan and the Story tab route the SAME delete flow",
  /function deletePlanNode\(nodeId\) \{[\s\S]{0,500}?storyDeleteNode_\(nodeId\);/.test(planSrc2) &&
  /storyDeleteNode_\(String\(chapter\.chapter_key\)/.test(inspector) &&
  /storyDeleteNode_\(String\(scene\.scene_key\)/.test(inspector));
log("blocks anchored to deleted scenes are removed, never orphaned unscoped",
  /blocks\.forEach\(function \(b\) \{[\s\S]{0,200}?sceDeleteBlock\(b\.id\);/.test(coreSrc) &&
  /return b\.scene_id != null && sceneRowIds\[Number\(b\.scene_id\)\];/.test(coreSrc));
log("the phase-C recovery surface exists (Recently Deleted)",
  /function storyOpenDeletedModal\(\)/.test(coreSrc) &&
  fs.readFileSync(path.join(ROOT, "Index.html"), "utf8").indexOf("storyDeletedModal") !== -1 &&
  fs.readFileSync(path.join(ROOT, "scripts", "el-cache.html"), "utf8").indexOf("planOutlineDeletedBtn") !== -1);

// Unlinked rows (pre-migration saves, earlier incarnations) must leave with
// their chapter too - matched by the backfill's own title/number rules.
wDel = makeDeleteWorld(true, { unlinkedRow: true });
wDel.api.storyDeleteNode_("k1");
log("unlinked placement rows leave with their chapter too (title/number fallback)",
  wDel.calls.indexOf("chapter:1") !== -1 && wDel.calls.indexOf("block:9") !== -1);
const wCount = makeDeleteWorld(true);
wCount.api.storyDeleteNode_("k1");
log("the dialog counts the rows it actually found (a mismatch is visible before confirm)",
  /1 chapter\(s\): 1 Story placement row\(s\), 1 scene row\(s\)/.test(wCount.getConfirmMsg()));

// --- orphan cleanup: the leftovers of earlier deletes / incarnations ---
function makeCleanupWorld(confirmResult) {
  const clOutline = { acts: [{ id: "actA", title: "Act", children: [
    { id: "k1", title: "Keep Me", children: [] }
  ] }] };
  const clState = {
    chapters: [
      { id: 1, composition_id: 9, title: "Keep Me", start_state: 1, end_state: 1, sort_order: 1, chapter_key: "k1" },
      { id: 2, composition_id: 9, title: "Chapter 5", start_state: 5, end_state: 5, sort_order: 1, chapter_key: "deadKey" },
      { id: 3, composition_id: 9, title: "Old Standalone", start_state: 9, end_state: 9, sort_order: 1, chapter_key: null },
      { id: 4, composition_id: 9, title: "Keep Me", start_state: 2, end_state: 2, sort_order: 1, chapter_key: null }
    ],
    blocks: [{ id: 7, scene_id: 90, layer_id: 1 }]
  };
  const clCache = { "2": [{ id: 90, chapter_id: 2, title: "G", sort_order: 1 }] };
  const store = {};
  const calls = [];
  const sceOps = [];
  const plotLoad = () => ({ then: function (res) { res(null); return this; } });
  let confirmMsg = "";
  const api = delFn(
    { writingWorkspace: { segments: [], chapterNotes: {}, chapterFixes: {} } },
    () => clOutline,
    () => ({ project_id: 7 }),
    clState,
    () => clCache,
    (id) => {
      const ch = clState.chapters.find((c) => Number(c.id) === Number(id));
      return ch ? { id: ch.id, composition_id: ch.composition_id, title: ch.title, start_state: ch.start_state,
        end_state: ch.end_state, sort_order: ch.sort_order, chapter_key: ch.chapter_key,
        scenes: (clCache[ch.id] || []).map((s) => ({ id: s.id, chapter_id: s.chapter_id, title: s.title, sort_order: s.sort_order })),
        blocks: [] } : null;
    },
    (id) => ({ scene: { id: Number(id) }, blocks: [] }),
    (msg) => { confirmMsg = msg; return confirmResult; },
    makeRunner(calls, sceOps),
    (fn, args) => { calls.push("sections:" + args[1]); return { catch: function () {} }; },
    plotLoad,
    () => ({ rows: [], rowsByScope: {} }),
    () => ({ projectId: 7 }),
    (scope, mutator) => { mutator({ rows: [], rowsByScope: {} }); return { then: function () { return this; } }; },
    () => { calls.push("renumber"); },
    () => { calls.push("sync"); },
    () => { calls.push("save"); },
    () => { calls.push("renderPlan"); },
    () => { calls.push("renderSCE"); },
    () => { calls.push("renderPlot"); },
    { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } },
    (row, cb) => { calls.push("sceWriteChapterRow:" + row.id); if (cb) sceOps.push({ ok: cb }); },
    (row, cb) => { calls.push("sceWriteSceneRow:" + row.id); if (cb) sceOps.push({ ok: cb }); },
    () => clOutline.acts[0].children || [],
    () => {},
    () => calls.push("paintSCE"),
    () => calls.push("paintSCE")
  );
  return { api, clOutline, clState, store, calls, getConfirmMsg: () => confirmMsg, flushSce: () => flushSceOps(sceOps) };
}

let wCl = makeCleanupWorld(false);
wCl.api.storyCleanupOrphanRows_();
log("cleanup cancel touches NOTHING", wCl.calls.length === 0 && wCl.clState.chapters.length === 4);

wCl = makeCleanupWorld(true);
wCl.api.storyCleanupOrphanRows_();
const clMsg = wCl.getConfirmMsg();
log("the cleanup NAMES every orphan row (old data is never swept silently)",
  /"Chapter 5" \(state 5\)/.test(clMsg) && /"Old Standalone" \(state 9\)/.test(clMsg) &&
  !/Keep Me/.test(clMsg) && /Recently deleted/.test(clMsg));
log("orphans go (dangling key + unmatched unlinked), rows with a live match stay",
  wCl.calls.indexOf("chapter:2") !== -1 && wCl.calls.indexOf("chapter:3") !== -1 &&
  wCl.calls.indexOf("chapter:1") === -1 && wCl.calls.indexOf("chapter:4") === -1);
log("their anchored blocks go too (never orphaned unscoped)",
  wCl.calls.indexOf("block:7") !== -1);
log("the cleanup bundle lands in Recently Deleted first (restorable)",
  wCl.store["story_deleted_7"].indexOf("Chapter 5") !== -1 &&
  JSON.parse(wCl.store["story_deleted_7"])[0].kind === "cleanup");
const clStamp = JSON.parse(wCl.store["story_deleted_7"])[0].stamp;
wCl.api.storyRestoreDeleted_(clStamp);
log("cleanup restore puts rows back under their original ids, outline untouched",
  wCl.calls.indexOf("sceWriteChapterRow:2") !== -1 && wCl.calls.indexOf("sceWriteChapterRow:3") !== -1 &&
  wCl.calls.indexOf("saveblock:7") !== -1 && wCl.clOutline.acts[0].children.length === 1 &&
  wCl.calls.indexOf("sceWriteChapterRow:1") === -1 && wCl.calls.indexOf("sceWriteChapterRow:4") === -1);

log("the key-column probes never cache a failure (a pre-migration tab self-heals)",
  !/_sceChapterKeyColumn = false;/.test(codexSrc) && !/_sceSceneKeyColumn = false;/.test(codexSrc) &&
  /Only SUCCESS is cached/.test(codexSrc));
log("the integrity sweep is wired to Clean Orphans (writing sections + Story rows)",
  /cleanupOrphanedSections\(\);[\s\S]{0,200}?storyCleanupOrphanRows_\(\);/.test(
    fs.readFileSync(path.join(ROOT, "scripts", "bind-events.html"), "utf8")));

// --- the one-behind lag: paint NOW, confirming reload after the writes land ---
wDel = makeDeleteWorld(true);
wDel.api.storyDeleteNode_("k1");
log("the timeline paints the removal instantly (never one delete behind)",
  wDel.delState.chapters.length === 0 && wDel.delCache["1"].length === 0 &&
  wDel.delState.blocks.length === 0 && wDel.calls.indexOf("paintSCE") !== -1);
log("the confirming reload waits for the server deletes to settle",
  wDel.calls.indexOf("renderSCE") === -1);
wDel.flushSce();
log("...and repaints from server truth once they land",
  wDel.calls.indexOf("renderSCE") !== -1);

const wPlotFail = makeDeleteWorld(true, { plotLoadFails: true });
wPlotFail.api.storyDeleteNode_("k1");
log("a failed plot-doc load can no longer silently kill the delete",
  wPlotFail.calls.indexOf("chapter:1") !== -1 && wPlotFail.delOutline.acts[0].children.length === 0);

// --- Phase F: one codex chip renderer ---
console.log("\n== Phase F: one codex chip renderer ==");
const viewModelsSrc = fs.readFileSync(path.join(ROOT, "scripts", "codex-view-models.html"), "utf8");
const chipFn = new Function("escapeHtml", extractFunction(viewModelsSrc, "codexChipHtml_") + "\nreturn codexChipHtml_;");
const chipHtml = chipFn(function (s) {
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
});

const chipOut = chipHtml({ type: "characters", id: 12, name: 'A "B" <x>', color: "#aabbcc", cls: "codex-chip plan-scene-tag", attrs: [["data-scene-id", "ol-1"]] });
log("one chip contract: classes + data attrs + the --chip-color slot (escaped)",
  /class="codex-chip plan-scene-tag"/.test(chipOut) &&
  /data-codex-type="characters"/.test(chipOut) && /data-codex-id="12"/.test(chipOut) &&
  /data-color="#aabbcc"/.test(chipOut) && /style="--chip-color:#aabbcc"/.test(chipOut) &&
  /data-scene-id="ol-1"/.test(chipOut) && chipOut.indexOf("&quot;") !== -1 && chipOut.indexOf("<x>") === -1);
log("the color slot is the ONLY inline style any chip carries",
  (chipOut.match(/style="/g) || []).length === 1 && !/style="[^"]*;/.test(chipOut));
const bareOut = chipHtml({ type: "characters", id: "narrator", name: "Who", color: "", cls: "plan-scene-pov-who" });
log("colorless chips carry no color slot at all",
  bareOut.indexOf("data-color") === -1 && bareOut.indexOf("style=") === -1);
log("every chip site builds through the one renderer (no style copies left)",
  /codexChipHtml_\(\{[\s\S]{0,400}?cls: "codex-chip plan-scene-tag"/.test(planSrc2) &&
  /codexChipHtml_\(\{ type: "characters", id: scene\.povCharacterId/.test(planSrc2) &&
  /plan-codex-tag-dot", labelHtml: ""/.test(planSrc2) &&
  /codexChipHtml_\(\{[\s\S]{0,300}?cls: "plot-col-codex-chip"/.test(clientSrc) &&
  !/style="background:' \+ escapeHtml\(/.test(planSrc2));
log("the chip look lives in CSS and consumes --chip-color",
  /\.codex-chip\[data-color\][^{]*\{[^}]*var\(--chip-color\)/.test(stylesSrc) &&
  /\.codex-chip-group-label/.test(stylesSrc) &&
  /\.plan-scene-pov-who\[data-color\][^{]*\{[^}]*var\(--chip-color\)/.test(stylesSrc));

// --- Phase F2: the unified scene card (both field sets, one home each) ---
console.log("\n== Phase F2: unified scene card ==");
const cardFn = new Function(
  "escapeHtml", "stripHtmlTags", "_sceState", "sceSceneCache", "getPlanSceneCodexTags",
  extractFunction(viewModelsSrc, "codexChipHtml_") + "\n\n" +
  extractFunction(planSrc2, "storyExcerptHtml_") + "\n\n" +
  extractFunction(planSrc2, "scenePovType_") + "\n\n" +
  extractFunction(planSrc2, "storyPovPillsHtml_") + "\n\n" +
  extractFunction(planSrc2, "storyPovChipHtml_") + "\n\n" +
  extractFunction(coreSrc, "storySceneRowForSceneKey_") + "\n\n" +
  extractFunction(planSrc2, "storyUnifiedSceneCardHtml_") + "\n" +
  "return storyUnifiedSceneCardHtml_;"
);
const cardState = {
  chapters: [{ id: 1, chapter_key: "k1" }],
  sceneCache: { "1": [{ id: 77, chapter_id: 1, scene_key: "ol-sc1", before_text: "BEFORE", what_happens: "BEAT", after_text: "AFTER", next_text: "NEXT", notes: "SNOTES" }] }
};
const cardRender = cardFn(
  (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"),
  (h) => String(h == null ? "" : h).replace(/<[^>]*>/g, " "),
  cardState,
  () => cardState.sceneCache,
  () => "<span class='codex-chip plan-scene-tag'>TAG</span>"
);
const cardOut = cardRender(
  { id: "ol-sc1", title: "The Storm", type: "scene", text: "Details line", purpose: "PURPOSE", mainPlotFunction: "PLOT", targetWordCount: 3000,
    povType: "Third Person Limited", povCharacterId: "c1" },
  0,
  { characters: [{ id: "c1", name: "Kael", color: "#aabbcc" }] }
);
log("the card shows BOTH field sets (plan fields AND construction fields)",
  /data-scene-card-field='plan:targetWordCount'/.test(cardOut) &&
  /data-scene-card-field='plan:purpose'/.test(cardOut) &&
  /data-scene-card-field='plan:mainPlotFunction'/.test(cardOut) &&
  /data-scene-card-field='plan:text'/.test(cardOut) &&
  /data-scene-card-field='sce:before_text'/.test(cardOut) &&
  /data-scene-card-field='sce:what_happens'/.test(cardOut) &&
  /data-scene-card-field='sce:after_text'/.test(cardOut) &&
  /data-scene-card-field='sce:next_text'/.test(cardOut) &&
  /data-scene-card-field='sce:notes'/.test(cardOut));
log("construction values come from the sce_scenes row (scene_key lookup)",
  cardOut.indexOf(">BEFORE<") !== -1 && cardOut.indexOf(">BEAT<") !== -1 && cardOut.indexOf(">SNOTES<") !== -1);
log("POV chip + shared excerpt + codex chips ride on the card",
  /plan-scene-pov-chip/.test(cardOut) && /Kael/.test(cardOut) && /--chip-color:#aabbcc/.test(cardOut) &&
  /scene-card-glance/.test(cardOut) && cardOut.indexOf("Details line") !== -1);

const saveCalls = [];
const saveState = {
  chapters: [{ id: 1, chapter_key: "k1" }],
  sceneCache: { "1": [{ id: 77, scene_key: "ol-sc1", what_happens: "OLD" }] }
};
const saveOutline = { acts: [{ id: "a", children: [{ id: "k1", title: "Ch", children: [{ id: "ol-sc1", title: "S" }] }] }] };
const saveFn = new Function(
  "_sceState", "sceSceneCache", "storyEnsureSceComposition_", "getPlanOutline", "findPlanNodeById",
  "sceWriteSceneRow", "storyCreatePlacementForScene_", "renderSCETimeline",
  extractFunction(coreSrc, "storySceneRowForSceneKey_") + "\n\n" +
  extractFunction(coreSrc, "storySaveSceneFieldForSceneKey_") + "\n" +
  "return storySaveSceneFieldForSceneKey_;"
);
const ensureOk = (cb) => cb({});
const findNode = (outline, id) => {
  let found = null;
  (outline.acts || []).forEach((a) => (a.children || []).forEach((ch) => (ch.children || []).forEach((s) => {
    if (String(s.id) === String(id)) found = s;
  })));
  return found;
};
const saveExisting = saveFn(saveState, () => saveState.sceneCache, ensureOk, () => saveOutline, findNode,
  (row) => saveCalls.push("write:" + row.id + ":" + row.what_happens),
  (sn, ch, onDone) => { saveCalls.push("create:" + sn.id); onDone({ id: 99, scene_key: sn.id }); },
  () => {});
saveExisting("ol-sc1", "what_happens", "NEW BEAT");
log("construction fields edit the sce_scenes row (their ONE home), by scene_key",
  saveCalls.indexOf("write:77:NEW BEAT") !== -1 && saveCalls.indexOf("create:ol-sc1") === -1);

const saveCalls2 = [];
const saveEmptyState = { chapters: [{ id: 1, chapter_key: "k1" }], sceneCache: { "1": [] } };
const saveMissing = saveFn(saveEmptyState, () => saveEmptyState.sceneCache, ensureOk, () => saveOutline, findNode,
  (row) => saveCalls2.push("write:" + row.id + ":" + row.what_happens),
  (sn, ch, onDone) => { saveCalls2.push("create:" + sn.id); onDone({ id: 99, scene_key: sn.id }); },
  () => {});
saveMissing("ol-sc1", "what_happens", "NEW BEAT");
log("a scene with no placement row materializes one on edit (never a silent no-op)",
  saveCalls2.indexOf("create:ol-sc1") !== -1 && saveCalls2.indexOf("write:99:NEW BEAT") !== -1);

log("the Writing inspector renders the unified card and routes field edits to their homes",
  /getUnifiedSceneCardsForChapterHtml\(segment\.key\)/.test(clientSrc) &&
  /storyExcerptHtml_\(segment\.cleanText/.test(clientSrc) &&
  /updatePlanSceneField\(sceneId, planKey, value\)/.test(fs.readFileSync(path.join(ROOT, "scripts", "bind-events.html"), "utf8")) &&
  /storySaveSceneFieldForSceneKey_\(sceneId, field\.slice\(4\), value\)/.test(fs.readFileSync(path.join(ROOT, "scripts", "bind-events.html"), "utf8")) &&
  /openPlanScenePovPopup\(povSceneId, povChip\)/.test(fs.readFileSync(path.join(ROOT, "scripts", "bind-events.html"), "utf8")));
log("the scene card keeps the shared-chip contract (no inline style copies)",
  !/style="background:/.test(extractFunction(planSrc2, "storyUnifiedSceneCardHtml_")) &&
  /codexChipHtml_\(\{ type: "characters", id: cid/.test(planSrc2) &&
  /\.scene-card-field/.test(stylesSrc));

// Regression (user hit 'Maximum call stack size exceeded' on chapter switch):
// the lazy row loader fired its re-render callback SYNCHRONOUSLY when rows
// were loaded, re-entering renderWritingWorkspaceInspector forever.
const ensureFn = new Function("_sceState", "storyEnsureSceComposition_",
  "var storySceRowsLoadPending_ = false;\n" +
  extractFunction(coreSrc, "storyEnsureSceRowsLoaded_") + "\n" +
  "return storyEnsureSceRowsLoaded_;");
let loadedCb = 0;
ensureFn({ rowsLoaded: true }, (cb) => cb({}))(() => loadedCb++);
log("loaded rows never call back (the chapter-switch render recursion is gone)",
  loadedCb === 0);
const stPending = { rowsLoaded: false };
let loads = 0, renders = 0, ensurePending;
ensurePending = ensureFn(stPending, (cb) => { loads++; cb({}); });
const renderBounded = () => { renders++; if (renders < 5) ensurePending(renderBounded); };
ensurePending(renderBounded);
log("the row load kicks once and the re-render bottoms out (exactly one pass)",
  loads === 1 && renders === 1 && stPending.rowsLoaded === true);

// --- Phase F3: the Story scene inspector shows both field sets too ---
console.log("\n== Phase F3: scene inspector = both field sets ==");
const inspectorPlanSection = inspector.slice(
  inspector.indexOf("function renderSCEInspectorScene("),
  inspector.indexOf("function saveSCEChapter("));
log("the Story scene inspector shows the PLAN fields (POV, target, purpose, plot, details)",
  /data-plan-field='targetWordCount'/.test(inspectorPlanSection) &&
  /data-plan-field='purpose'/.test(inspectorPlanSection) &&
  /data-plan-field='mainPlotFunction'/.test(inspectorPlanSection) &&
  /data-plan-field='text'/.test(inspectorPlanSection) &&
  /storyPovChipHtml_\(planScene, planChars\)/.test(inspectorPlanSection) &&
  /sceSceneBefore/.test(inspectorPlanSection) && /sceSceneWhat/.test(inspectorPlanSection));
log("plan-field edits go through updatePlanSceneField (their ONE home), not the row save",
  /updatePlanSceneField\(String\(scene\.scene_key\), field, value\)/.test(inspectorPlanSection) &&
  /querySelectorAll\("\[data-plan-field\]"\)/.test(inspectorPlanSection));
log("unlinked legacy rows say so instead of faking empty plan fields",
  /Link this row to a Plan \/ Writing scene/.test(inspectorPlanSection) &&
  /\} else \{\s*html \+= "<div class='sce-inspector-hint'>/.test(inspectorPlanSection));
log("all three views share ONE POV control (same popup, all views refresh)",
  /openPlanScenePovPopup\(String\(scene\.scene_key\), povChipEl\)/.test(inspectorPlanSection) &&
  /sceRefreshInspectorSceneIfOpen_\(\);/.test(planSrc2) &&
  /function sceRefreshInspectorSceneIfOpen_\(\)/.test(inspector) &&
  /renderSCEInspectorScene\(row, rowChapterId\)/.test(inspector));

// --- Phase F4: one entity card behind every chip ---
console.log("\n== Phase F4: one entity card ==");
const openFn = new Function(
  "getSelectedProject", "getCodexEntitiesForType_", "showCodexEntityDetail",
  "switchHubTab", "switchMainTab", "loadSeriesKnowledgeForSelectedProject",
  extractVar(viewModelsSrc, "CODEX_GROUP_TO_TYPE_KEY") + "\n\n" +
  extractFunction(viewModelsSrc, "codexResolveEntityRef_") + "\n\n" +
  extractFunction(viewModelsSrc, "codexOpenEntityRef_") + "\n" +
  "return codexOpenEntityRef_;"
);
const openCalls = [];
const openRef = openFn(
  () => ({ project_id: 7, series_id: 3 }),
  (sid, key) => (key === "character" || key === "characters" ? [{ id: 12, name: "Kael" }] : []),
  (ent, typeKey) => openCalls.push("card:" + ent.id + ":" + typeKey),
  (t) => openCalls.push("hub:" + t),
  (t) => openCalls.push("tab:" + t),
  null
);
log("a chip ref opens the ONE entity card (group key normalized for the card)",
  openRef("characters", 12) === true &&
  openCalls.indexOf("card:12:character") !== -1 &&
  openCalls.indexOf("hub:studio") !== -1 && openCalls.indexOf("tab:codex") !== -1);
const openCalls2 = [];
const openRef2 = openFn(
  () => ({ project_id: 7, series_id: 3 }),
  () => [],
  (ent, typeKey) => openCalls2.push("card"),
  () => {}, () => {}, null
);
log("an unresolvable ref reports false and opens nothing (caller can flag it)",
  openRef2("characters", 99) === false && openCalls2.length === 0 &&
  openRef("characters", 0) === false);
const bindSrc = fs.readFileSync(path.join(ROOT, "scripts", "bind-events.html"), "utf8");
log("EVERY chip site routes through the one open path",
  /codexOpenEntityRef_\(codexType, codexId\);/.test(bindSrc) &&
  /codexOpenEntityRef_\(codexType, codexId\);/.test(planSrc2) &&
  /codexOpenEntityRef_\(String\(col\.codexType \|\| "subplots"\), col\.codexId, seriesId\)/.test(clientSrc) &&
  /function codexOpenEntityRef_\(type, id, seriesId\)[\s\S]{0,1600}?showCodexEntityDetail\(ent, typeKey\)/.test(viewModelsSrc));

// --- Phase D1: Plot is a mode of the Story section (Timeline | Plot) ---
console.log("\n== Phase D1: Story mode toggle ==");
// The surface switcher (Phase E) decides what the Story tab shows - both
// the mode and scope setters route through it, so the sandbox takes all
// three functions plus the series-track renderer and the project lookup.
const modeFn = new Function("_sceState", "document", "flushPlotGridSave", "sceRenderPlot",
  "renderSceSeriesTrack_", "getSelectedProject",
  extractFunction(coreSrc, "setSCEMode") + "\n\n" +
  extractFunction(coreSrc, "setSceScope") + "\n\n" +
  extractFunction(coreSrc, "sceApplyStorySurface_") + "\n" +
  "return { setSCEMode: setSCEMode, setSceScope: setSceScope };");
function makeModeWorld() {
  const wraps = {
    sceTimelineWrap: { hidden: false },
    sceSeriesTrackWrap: { hidden: true },
    scePlotWrap: { hidden: true }
  };
  const btnState = {};
  const scopeState = { book: true, series: false };
  const modeBtns = ["timeline", "plot"].map((m) => ({
    getAttribute: () => m,
    classList: { toggle: (cls, on) => { if (cls === "is-active") btnState[m] = on; } }
  }));
  const scopeBtns = ["book", "series"].map((s) => ({
    getAttribute: () => s,
    classList: { toggle: (cls, on) => { if (cls === "is-active") scopeState[s] = on; } }
  }));
  // The two selectors MUST return different button sets: one shared set
  // would let the scope toggle overwrite the mode toggles' state and
  // silently break D1's pins below.
  const doc = {
    getElementById: (id) => wraps[id] || null,
    querySelectorAll: (sel) =>
      sel === "[data-sce-mode]" ? modeBtns : sel === "[data-sce-scope]" ? scopeBtns : []
  };
  const calls = [];
  const state = { plotCtx: { scope: {}, data: {} }, mode: "timeline", scope: "book", plotView: "7" };
  const api = modeFn(
    state,
    doc,
    () => calls.push("flush"),
    () => calls.push("renderPlot"),
    () => calls.push("renderSeriesTrack"),
    () => ({ rowNumber: 7, project_id: "p7", series: "Saga", series_id: 3 })
  );
  return { setMode: api.setSCEMode, setScope: api.setSceScope, state, wraps, btnState, scopeState, calls };
}
const wMode = makeModeWorld();
wMode.setMode("plot");
log("Plot mode swaps the timeline for the plot grid (and renders it)",
  wMode.wraps.sceTimelineWrap.hidden === true && wMode.wraps.scePlotWrap.hidden === false &&
  wMode.btnState.plot === true && wMode.btnState.timeline === false &&
  wMode.calls.indexOf("renderPlot") !== -1 && wMode.calls.indexOf("flush") === -1);
wMode.setMode("timeline");
log("leaving Plot mode flushes the in-flight grid edits first",
  wMode.calls.indexOf("flush") !== -1 && wMode.wraps.scePlotWrap.hidden === true &&
  wMode.wraps.sceTimelineWrap.hidden === false && wMode.btnState.timeline === true);
const wMode2 = makeModeWorld();
wMode2.setMode("bogus");
log("an unknown mode falls back to the timeline (never a blank Story tab)",
  wMode2.wraps.sceTimelineWrap.hidden === false && wMode2.wraps.scePlotWrap.hidden === true);
const indexSrc = fs.readFileSync(path.join(ROOT, "Index.html"), "utf8");
log("the Story section hosts the toggle and the plot grid",
  /data-sce-mode="timeline"/.test(indexSrc) && /data-sce-mode="plot"/.test(indexSrc) &&
  /id="scePlotGrid"/.test(indexSrc) && /id="scePlotAddSeriesCol"/.test(indexSrc) &&
  /id="scePlotReset"/.test(indexSrc));
log("sceRenderPlot is the same grid engine on the same documents (as-is rendering)",
  /function sceRenderPlot\(\)/.test(clientSrc) &&
  /renderPlotGrid\(host, ctx\.data, \{/.test(clientSrc) &&
  /plotWireAllColButtons\(_sceState, sceRenderPlot, "scePlotAddSeriesCol", "scePlotAddSubCol"\)/.test(clientSrc) &&
  /plotGridLoad\(ctx\.scope\)/.test(clientSrc));
log("thread edits hit the live Story grid and tab switches flush saves",
  /_sceState\.plotCtx\) states\.push\(_sceState\.plotCtx\)/.test(clientSrc) &&
  /flushPlotGridSave\(_sceState\.plotCtx\)/.test(clientSrc) &&
  /data-sce-mode/.test(coreSrc));

// --- Phase E3: Series <-> Book in the Story section (the series track) ---
console.log("\n== Phase E3: Story Series track ==");
const trackHtmlFn = new Function("escapeHtml",
  extractVar(coreSrc, "SCE_ACT_FRAMEWORK") + "\n" +
  extractFunction(coreSrc, "sceSeriesTrackHtml_") + "\nreturn sceSeriesTrackHtml_;")(
  (s) => String(s == null ? "" : s));
const trackHtml = trackHtmlFn([
  {
    rowNumber: 7, b_number: 1, title: "Book One", isCurrent: true, loaded: true,
    chapters: [
      { title: "Ch 1", start_state: 1, end_state: 4 },
      { title: "Ch 2", start_state: 5, end_state: 9 },
      { title: "Ch 3", start_state: 12, end_state: 20 }
    ]
  },
  { rowNumber: 8, b_number: 2, title: "Book Two", isCurrent: false, loaded: false, chapters: [] },
  { rowNumber: 9, b_number: 3, title: "Book Three", isCurrent: false, loaded: true, chapters: [] }
]);
log("the series track shows every book as its own strip (current marked, Open per book)",
  /class='sce-series-strip is-current'/.test(trackHtml) && /BOOK 1/.test(trackHtml) &&
  /Book Two/.test(trackHtml) && /data-sce-open-row='8'/.test(trackHtml) &&
  /data-sce-open-row='9'/.test(trackHtml));
log("each strip places its chapters on the 15-state track (act bands behind)",
  /sce-series-chip' style='grid-column:1 \/ span 4;'/.test(trackHtml) &&
  /sce-series-chip' style='grid-column:5 \/ span 5;'/.test(trackHtml) &&
  /title='Ch 1'/.test(trackHtml) &&
  /sce-series-band' style='grid-column:1 \/ span 4;'/.test(trackHtml) &&
  /sce-series-band' style='grid-column:13 \/ span 3;'/.test(trackHtml) &&
  /Act I \u00b7 Establish/.test(trackHtml) && /Act III \u00b7 Resolve/.test(trackHtml));
log("a chapter spilling past state 15 clamps to the track (no off-track chips)",
  /sce-series-chip' style='grid-column:12 \/ span 4;'/.test(trackHtml));
log("loading and empty books say so; no books at all says so too",
  /sce-series-loading'>loading/.test(trackHtml) && /no Story rows yet/.test(trackHtml) &&
  /sce-series-empty'>No books in this series yet./.test(trackHtmlFn([])));
const wScope2 = makeModeWorld();
wScope2.setScope("series");
log("Series scope swaps this book's timeline for the series track (plot stays hidden)",
  wScope2.wraps.sceSeriesTrackWrap.hidden === false && wScope2.wraps.sceTimelineWrap.hidden === true &&
  wScope2.wraps.scePlotWrap.hidden === true &&
  wScope2.scopeState.series === true && wScope2.scopeState.book === false &&
  wScope2.calls.indexOf("renderSeriesTrack") !== -1);
log("Series scope opens the plot to the whole series (plotView cleared)",
  wScope2.state.plotView === "");
wScope2.setScope("book");
log("Book scope returns to this book's timeline and its own blocks",
  wScope2.wraps.sceTimelineWrap.hidden === false && wScope2.wraps.sceSeriesTrackWrap.hidden === true &&
  wScope2.state.plotView === "7" && wScope2.scopeState.book === true);
const wScope3 = makeModeWorld();
wScope3.setMode("plot");
wScope3.setScope("series");
log("in Plot mode the scope follows the toggle but the plot stays the surface",
  wScope3.wraps.scePlotWrap.hidden === false && wScope3.wraps.sceSeriesTrackWrap.hidden === true &&
  wScope3.wraps.sceTimelineWrap.hidden === true && wScope3.state.plotView === "" &&
  wScope3.calls.indexOf("renderSeriesTrack") === -1 &&
  wScope3.calls.indexOf("renderPlot") !== -1);
const seriesPlotOptions = [];
const renderScePlot = new Function(
  "_sceState", "document", "getSelectedProject", "homeBookNumber", "getProjectsForSeries",
  "renderPlotGrid", "plotWireAllColButtons", "plotWireAddPointButton", "plotWireResetButton", "plotGridLoad",
  extractFunction(clientSrc, "sceRenderPlot") + "\nreturn sceRenderPlot;"
)(
  wScope3.state,
  { getElementById: (id) => id === "scePlotGrid" ? { innerHTML: "", _plotCtx: null } : null },
  () => ({ rowNumber: 7, project_id: "p7", title: "Book One", series: "Saga", series_id: 3 }),
  (book) => book.rowNumber === 7 ? 1 : 2,
  () => [{ rowNumber: 7, title: "Book One" }, { rowNumber: 8, title: "Book Two" }],
  (host, data, options) => seriesPlotOptions.push(options),
  () => {}, () => {}, () => {}, () => Promise.resolve({})
);
wScope3.state.plotCtx = { scopeKey: "s3", data: { columns: [], rows: [], cells: {}, viewPrefs: {}, rowsByScope: {} } };
renderScePlot();
log("the SCE Plot renderer keeps all books active when the Series toggle is selected",
  wScope3.state.plotView === "" && seriesPlotOptions.length === 1 &&
  seriesPlotOptions[0].activeBook === null && seriesPlotOptions[0].books.length === 2);
const wScope4 = makeModeWorld();
wScope4.setScope("bogus");
log("an unknown scope falls back to Book (never a blank Story tab)",
  wScope4.wraps.sceTimelineWrap.hidden === false && wScope4.wraps.sceSeriesTrackWrap.hidden === true &&
  wScope4.state.plotView === "7" && wScope4.scopeState.book === true);
log("the Story header wires Book | Series and the track sits under the timeline",
  /data-sce-scope="book"/.test(indexSrc) && /data-sce-scope="series"/.test(indexSrc) &&
  /id="sceSeriesTrackWrap"/.test(indexSrc) &&
  /setSceScope\(btn\.getAttribute\("data-sce-scope"\)\)/.test(coreSrc) &&
  /selectProject\(row\);[\s\S]{0,120}?setSceScope\("book"\)/.test(coreSrc) &&
  /sce-series-mini-track/.test(coreSrc));

// --- Plot <-> Timeline: one axis, two zoom levels, made visible ---
console.log("\n== Plot <-> Timeline connection ==");
const connFn = new Function("SCE_LANDMARK_SPANS", "_sceState",
  extractFunction(coreSrc, "scePlotRowLists_") + "\n" +
  extractFunction(coreSrc, "sceBeatLandmarks_") + "\n" +
  extractFunction(coreSrc, "sceBeatPinLabels_") + "\n" +
  "return { sceBeatLandmarks_: sceBeatLandmarks_, sceBeatPinLabels_: sceBeatPinLabels_ };");
function makeConnWorld(rows, rowsByScope, names) {
  const api = connFn(
    [{ key: "opening_inciting", title: "Opening \u2192 Inciting incident", from: 1, to: 3, change: "c1" },
     { key: "inciting_midpoint", title: "Inciting incident \u2192 Midpoint", from: 4, to: 8, change: "c2" },
     { key: "midpoint_climax", title: "Midpoint \u2192 Climax", from: 9, to: 14, change: "c3" },
     { key: "climax_resolution", title: "Climax \u2192 Resolution", from: 15, to: 15, change: "c4" }],
    { plotCtx: { data: { rows: rows || [], rowsByScope: rowsByScope || {} } } }
  );
  return {
    beats: api.sceBeatLandmarks_(names || ["Entry point", "Inciting incident", "Mid point", "Climax", "Resolution"]),
    pins: api.sceBeatPinLabels_()
  };
}
const wBeats = makeConnWorld([], {});
log("the 5 beats sit at the landmark boundaries on the track (1|3|8|14|15)",
  wBeats.beats.map(function (b) { return b.pos; }).join("|") === "1|3|8|14|15" &&
  wBeats.beats.map(function (b) { return b.name; }).join("|") ===
    "Entry point|Inciting incident|Mid point|Climax|Resolution");
const wBeats2 = makeConnWorld([
  { id: "row-seed-1", label: "The Opening", spanKey: "" },
  { id: "row-seed-3", label: "The Turn", spanKey: "inciting_midpoint" }
], {});
log("beat names follow the plot rows (the rows are the editing home)",
  wBeats2.beats.map(function (b) { return b.name; }).join("|") ===
    "The Opening|Inciting incident|The Turn|Climax|Resolution");
const wPins = makeConnWorld(
  [{ id: "row-seed-3", label: "Mid point", chapter: "ol-7", spanKey: "inciting_midpoint" }],
  { "7": [{ id: "row-seed-4", label: "Showdown", chapter: "ol-9", spanKey: "midpoint_climax" }] });
log("beat pins map the chapter key to the row label (every row list searched)",
  wPins.pins["ol-7"] === "Mid point" && wPins.pins["ol-9"] === "Showdown" &&
  Object.keys(makeConnWorld([], {}).pins).length === 0);
const hintFn = new Function("SCE_LANDMARK_SPANS", "_sceState", "sceOutlineChapters_", "chapterDisplayLabel", "escapeHtml",
  extractFunction(clientSrc, "plotChapterStateSpan_") + "\n" +
  extractFunction(clientSrc, "plotStatesLabel_") + "\n" +
  extractFunction(clientSrc, "plotRowTrackHint_") + "\n" +
  extractFunction(clientSrc, "plotRowChapterOptionsHtml_") + "\n" +
  "return { plotRowTrackHint_: plotRowTrackHint_, plotRowChapterOptionsHtml_: plotRowChapterOptionsHtml_ };");
function makeHintWorld(chapters, sceChapters) {
  const api = hintFn(
    [{ key: "opening_inciting", from: 1, to: 3, change: "c1" },
     { key: "inciting_midpoint", from: 4, to: 8, change: "c2" },
     { key: "midpoint_climax", from: 9, to: 14, change: "c3" },
     { key: "climax_resolution", from: 15, to: 15, change: "c4" }],
    { chapters: sceChapters || [] },
    function () { return chapters || []; },
    function (i, t) { return "CHAPTER " + (i + 1) + (t ? " - " + t : ""); },
    function (s) { return String(s == null ? "" : s); }
  );
  return { hint: api.plotRowTrackHint_, options: api.plotRowChapterOptionsHtml_ };
}
const wHint = makeHintWorld(
  [{ id: "ol-1", title: "First" }, { id: "ol-7", title: "Awakening" }],
  [{ chapter_key: "ol-7", start_state: 7, end_state: 9 }]);
const hintSpan = wHint.hint({ id: "row-seed-3", spanKey: "inciting_midpoint", chapter: "" });
log("a beat row says where it sits on the 15-state track (and jumps to the Timeline)",
  /states 4\u20138 build in \u00b7 lands at 8/.test(hintSpan) &&
  /class='plot-row-track' data-plot-jump='timeline'/.test(hintSpan));
log("the opening row says it opens the track",
  /opens the track at state 1/.test(wHint.hint({ id: "row-seed-1", spanKey: "", chapter: "" })));
log("a pinned beat names its chapter and that chapter's states",
  /in Ch 2 \(states 7\u20139\)/.test(wHint.hint({ id: "row-seed-3", spanKey: "inciting_midpoint", chapter: "ol-7" })));
const hintOpts = wHint.options({ id: "row-seed-3" });
log("the chapter dropdown carries each chapter's states (picking in track terms)",
  /CHAPTER 2 - Awakening \u00b7 states 7\u20139/.test(hintOpts) &&
  /CHAPTER 1 - First(?! \u00b7)/.test(hintOpts));
log("a row off the landmarks shows nothing (extra plot points stay free)",
  wHint.hint({ id: "row-x", spanKey: "", chapter: "" }) === "");
log("the Timeline draws the beats/pins and both surfaces jump between each other",
  /sce-beat-chip/.test(timelineSrc) && /sce-beat-pin/.test(timelineSrc) &&
  /data-sce-jump='plot'/.test(timelineSrc) &&
  /setSCEMode\(el\.getAttribute\("data-sce-jump"\)\)/.test(timelineSrc) &&
  /plotRowTrackHint_\(r\)/.test(clientSrc) && /data-plot-jump='timeline'/.test(clientSrc) &&
  /closest\("\[data-plot-jump\]"\)/.test(clientSrc) &&
  /beatByPos\[Number\(state\.position\)\] \? 18/.test(timelineSrc));

// Extra plot points are created in the Story section and appear as rows.
const scopeRowsFn = new Function(extractFunction(clientSrc, "plotGridScopeRows") + "\nreturn plotGridScopeRows;")();
const addPointFn = new Function("document", "plotGridScopeRows", "schedulePlotGridSave",
  extractFunction(clientSrc, "plotWireAddPointButton") + "\nreturn plotWireAddPointButton;");
function makeAddPointWorld(view) {
  const calls = [];
  const data = {
    rows: [],
    rowsByScope: {
      series: [{ id: "row-seed-1", scope: 0, label: "Entry point", chapter: "", guide: "" }],
      "7": [{ id: "row-seed-1", scope: 0, label: "Entry point", chapter: "", guide: "" }]
    }
  };
  let click = null;
  const btn = { addEventListener: (ev, fn) => { click = fn; } };
  const wire = addPointFn(
    { getElementById: (id) => (id === "scePlotAddPoint" ? btn : null) },
    scopeRowsFn,
    () => calls.push("save")
  );
  wire({ plotCtx: { data }, plotView: view }, () => calls.push("render"), "scePlotAddPoint");
  return { calls, data, fire: () => click() };
}
const wAdd = makeAddPointWorld("");
wAdd.fire();
log("extra plot points are created in the Story section and appear as rows (shared id across books)",
  wAdd.data.rowsByScope.series.length === 2 && wAdd.data.rowsByScope["7"].length === 2 &&
  wAdd.data.rowsByScope.series[1].id === wAdd.data.rowsByScope["7"][1].id &&
  wAdd.calls.indexOf("save") !== -1 && wAdd.calls.indexOf("render") !== -1);
const wAddBook = makeAddPointWorld("7");
wAddBook.fire();
log("book view adds the plot point to that book's rows only",
  wAddBook.data.rowsByScope["7"].length === 2 && wAddBook.data.rowsByScope.series.length === 1);
log("the Plot toolbar carries the extra-rows path",
  /plotWireAddPointButton\(_sceState, sceRenderPlot, "scePlotAddPoint"\)/.test(clientSrc) &&
  /id="scePlotAddPoint"/.test(indexSrc));

// --- Phase D3: the Workspace Plot tabs are retired ---
console.log("\n== Phase D3: workspace plot tabs retired ==");
log("the workspace Plot tabs are gone (their grids live in the Story section)",
  indexSrc.indexOf('data-sw-tab="plot"') === -1 && indexSrc.indexOf('data-pw-tab="plot"') === -1 &&
  indexSrc.indexOf("swPlotGrid") === -1 && indexSrc.indexOf("pwPlotGrid") === -1);
log("the workspace plot renderers are retired",
  !/function swRenderPlot\(/.test(clientSrc) && !/function pwRenderPlot\(/.test(clientSrc) &&
  !/function swPlotBooks\(/.test(clientSrc));
log("live re-renders route to the Story plot (delete, restore, mode switch)",
  !/swRenderPlot\(\);/.test(coreSrc) && !/pwRenderPlot\(\);/.test(coreSrc) &&
  (coreSrc.match(/typeof sceRenderPlot === "function"\) sceRenderPlot\(\);/g) || []).length === 3);
log("existing grids render as-is (same documents, same engine)",
  /function renderPlotGrid\(host, data, opts\)/.test(clientSrc) &&
  /series_plot_grid/.test(clientSrc) && /project_plot_grid/.test(clientSrc) &&
  /savePlotGridJsonFromClient/.test(clientSrc) && /function plotGridLoad\(/.test(clientSrc));
const wPlot = makeDeleteWorld(true);
wPlot.api.storyDeleteNode_("k1");
log("a Story delete refreshes the Story plot (the one live grid)",
  wPlot.calls.indexOf("renderPlot") !== -1);

// --- Phase E: Series <-> Book in Plan mode ---
console.log("\n== Phase E: Plan Series <-> Book ==");
const planScopeApi = new Function(
  "document", "renderPlanOutline", "getPlanOutline", "getSelectedProject",
  "getProjectsForSeries", "homeBookNumber", "escapeHtml", "appState", "callAppsScriptJson", "selectProject",
  "var _planScope = \"book\";\nvar _planSeriesCache = {};\nvar _planSeriesPending = {};\n" +
  extractFunction(planSrc2, "planScope") + "\n\n" +
  extractFunction(planSrc2, "setPlanScope") + "\n\n" +
  extractFunction(planSrc2, "renderPlanSeriesOverview_") + "\n\n" +
  extractFunction(planSrc2, "loadPlanSeriesOutline_") + "\n\n" +
  extractFunction(planSrc2, "planSeriesOutlineHtml_") + "\n" +
  "return { planScope: planScope, setPlanScope: setPlanScope, planSeriesOutlineHtml_: planSeriesOutlineHtml_ };"
);
function makePlanScopeWorld() {
  const els = {
    planOutlineGrid: { hidden: false },
    planSeriesOverview: { hidden: true, innerHTML: "", querySelectorAll: () => [] },
    planOutlineEmpty: { hidden: true },
    planOutlineContent: { hidden: false },
    planOutlineAddAct: { disabled: false },
    planOutlineCreateFromOutline: { disabled: false },
    planOutlineSaveButton: { disabled: false },
    planOutlineDeleteAll: { disabled: false }
  };
  const btnActive = { book: true, series: false };
  const btns = ["book", "series"].map((m) => ({
    getAttribute: () => m,
    classList: { toggle: (cls, on) => { if (cls === "is-active") btnActive[m] = on; } }
  }));
  const calls = [];
  const api = planScopeApi(
    { getElementById: (id) => els[id] || null, querySelectorAll: () => btns },
    () => calls.push("renderPlanOutline"),
    () => ({ acts: [{ id: "a", title: "Act I", children: [{ id: "c1", title: "Chapter 1", children: [{}, {}], targetWordCount: 3000 }] }] }),
    () => ({ rowNumber: 7, project_id: "p7", series: "Saga", series_id: 3 }),
    () => [
      { rowNumber: 7, project_id: "p7", title: "Book One", b_number: 1 },
      { rowNumber: 8, project_id: "p8", title: "Book Two", b_number: 2 }
    ],
    (b) => b.b_number,
    (s) => String(s == null ? "" : s),
    { projects: [] },
    () => ({ then: function (res) { return this; } }),
    (row) => calls.push("select:" + row)
  );
  return { api, els, btnActive, calls };
}
const wScope = makePlanScopeWorld();
wScope.api.setPlanScope("series");
log("Series mode shows every book of the series (grouped, current marked)",
  /BOOK 1/.test(wScope.els.planSeriesOverview.innerHTML) && /Book Two/.test(wScope.els.planSeriesOverview.innerHTML) &&
  /plan-series-book-badge/.test(wScope.els.planSeriesOverview.innerHTML) &&
  /data-plan-open-row='8'/.test(wScope.els.planSeriesOverview.innerHTML));
log("Series mode hides the book grid and disables this-book mutations",
  wScope.els.planOutlineGrid.hidden === true && wScope.els.planSeriesOverview.hidden === false &&
  wScope.els.planOutlineEmpty.hidden === true && wScope.els.planOutlineContent.hidden === false &&
  wScope.els.planOutlineAddAct.disabled === true && wScope.els.planOutlineDeleteAll.disabled === true &&
  wScope.btnActive.series === true);
const seriesHtml = wScope.api.planSeriesOutlineHtml_({ acts: [{ title: "Act I", children: [
  { title: "Chapter 1", children: [{}, {}], targetWordCount: 3000 },
  { title: "Chapter 2", children: [{}] }
] }] });
log("each book's outline reads at a glance (acts, chapters, scenes, targets)",
  /plan-series-act/.test(seriesHtml) && /Chapter 1/.test(seriesHtml) &&
  /2 scene\(s\)/.test(seriesHtml) && /3,?000 word target/.test(seriesHtml) &&
  /1 scene\(s\)/.test(seriesHtml));
wScope.api.setPlanScope("book");
log("Book mode restores the live outline (and re-enables its tools)",
  wScope.calls.indexOf("renderPlanOutline") !== -1 && wScope.els.planOutlineGrid.hidden === false &&
  wScope.els.planSeriesOverview.hidden === true && wScope.els.planOutlineDeleteAll.disabled === false &&
  wScope.btnActive.book === true);
log("Plan wires the Series <-> Book toggle (Open jumps to the book)",
  /data-plan-scope="series"/.test(indexSrc) && /id="planSeriesOverview"/.test(indexSrc) &&
  /setPlanScope\(btn\.getAttribute\("data-plan-scope"\)\)/.test(bindSrc) &&
  /selectProject\(row\);/.test(planSrc2) && /setPlanScope\("book"\);/.test(planSrc2));

// --- Phase G1: dead code gone (retired editor, orphaned twins, loose helpers) ---
console.log("\n== Phase G1: dead code gone ==");
const goneG1 = [
  "sceBlockHasTextBeyondTitle", "sceRenderBlockEditor", "toggleSCEBlockExpand",
  "sceBlockTextFields", "sceBlockCardHeight", "SCE_BLOCK_TEXT_FIELDS",
  "SCE_IDEA_BLOCK_TEXT_FIELDS", "sceRgbToHex", "sceSplitEpisodeAt",
  "reorderChapterToIndex", "quickCreateChapter", "splitIntoActs",
  "getOutlineChapterCount", "plotThreadsCached", "alignSectionsToDraftStructure",
  "isProjectSummaryMarkdownField", "usesSectionedReferencePanel",
  "getPreferredReferenceFieldForActiveEditor", "updateBackgroundSaveTabs",
  "openUrlFromInput", "getCanvas", "getWritingChapterSortOrder",
  "getWritingWorkspaceEditorText", "getWritingWorkspaceMergedDraftText",
  "setWritingWorkspaceEditorText", "getDashboardTopTasks",
  "getCachedDashboardWorkspaceLinks", "loadDashboardWorkspaceLinks",
  "sortProjects", "focusImageUrlField"
];
const g1Src = [clientSrc, timelineSrc, coreSrc, inspector,
  fs.readFileSync(path.join(ROOT, "scripts", "plan-outline.html"), "utf8"),
  fs.readFileSync(path.join(ROOT, "scripts", "sce-blocks.html"), "utf8"),
  fs.readFileSync(path.join(ROOT, "scripts", "sce-catalogue.html"), "utf8")].join("\n");
log("the retired inline block editor, its twin drop path and the dead helpers are gone",
  goneG1.every(function (name) {
    return !new RegExp("\\b" + name.replace(/\$/g, "\\$") + "\\b").test(g1Src);
  }));
log("the live editing homes survive (inline title edit + inspector fields)",
  /function sceStartInlineEdit\(/.test(timelineSrc) &&
  /function moveChapterToStateAt\(/.test(timelineSrc) &&
  /id='sceBlockTitle'/.test(inspector) && /id='sceBlockNext'/.test(inspector));
log("the Ideas | Catalogue | Story Mix switch never captures the mode/scope buttons",
  /\.sce-panel-view-tab\[data-sce-view\]/.test(coreSrc) &&
  /\.sce-panel-view-tab\[data-sce-view\]/.test(fs.readFileSync(path.join(ROOT, "scripts", "sce-catalogue.html"), "utf8")));

// --- Phase G3: Writing presents its compact Codex editor in a modal ---
console.log("\n== Phase G3: Writing Codex modal uses canonical entities ==");
const goneG3 = [
  "openWritingCodexModal", "saveWritingCodexModal", "openNewCodexModal",
  "populateWritingCodexModal", "closeWritingCodexModal", "scheduleCodexAutoSave",
  "getWritingCodexEntryByKey", "setWritingCodexModalTab", "renderWritingCodexRelations",
  "updateWritingCodexModalPreview", "updateWritingCodexModalWordCount",
  "getWritingCodexCachedPayload", "getWritingCodexCachedExtra",
  "mapCodexEntityToEditorModel_", "mapLegacyRecordToCodexPayload_",
  "mapCodexPayloadToLegacy_", "mapCodexEntityToSceneTag_"
];
const g3Src = [clientSrc, bindSrc, viewModelsSrc,
  fs.readFileSync(path.join(ROOT, "scripts", "el-cache.html"), "utf8"),
  fs.readFileSync(path.join(ROOT, "scripts", "app-state.html"), "utf8"),
  fs.readFileSync(path.join(ROOT, "scripts", "series-knowledge.html"), "utf8"),
  fs.readFileSync(path.join(ROOT, "scripts", "writing-codex-entity-modal.html"), "utf8"),
  indexSrc].join("\n");
log("the retired parallel quick-edit persistence and mapping functions stay removed",
  goneG3.every(function (name) {
    return !new RegExp("\\b" + name.replace(/\$/g, "\\$") + "\\b").test(g3Src);
  }) && g3Src.indexOf("writingCodexModal") === -1);
log("a Writing sidebar row opens the Codex modal and does not navigate tabs",
  /codexOpenEntityModalRef_\(groupKey, codexEntityId\)/.test(bindSrc) &&
  /var groupKey = \{ character: "characters"/.test(bindSrc) &&
  /writingCodexEntityModal/.test(indexSrc) &&
  !/switchMainTab\("codex"\)/.test(extractFunction(viewModelsSrc, "codexOpenEntityModalRef_")));
const writingCodexModalMarkup = indexSrc.slice(indexSrc.indexOf('id="writingCodexEntityModal"'), indexSrc.indexOf('id="writingAddChapterModal"'));
log("the compact modal has the expected tabs, no right-side Relationship History, and saves through saveCodexEntity",
  /data-writing-codex-modal-tab="details"/.test(writingCodexModalMarkup) &&
  /data-writing-codex-modal-tab="relations"/.test(writingCodexModalMarkup) &&
  !/Relationship History/.test(writingCodexModalMarkup) &&
  /callAppsScriptJson\("saveCodexEntity"/.test(fs.readFileSync(path.join(ROOT, "scripts", "writing-codex-entity-modal.html"), "utf8")));
log("New Entry creates in the one entity card (the Resources create path)",
  /showCodexEntityDetail\(newEntryEntity, newTypeKey\)/.test(bindSrc) &&
  /switchMainTab\("codex"\)/.test(bindSrc));
log("series lore keeps its home in the Resources editor (never a dead-end row)",
  /lore::series/.test(clientSrc) &&
  /resourceSeriesKnowledgeLore/.test(fs.readFileSync(path.join(ROOT, "scripts", "series-knowledge.html"), "utf8")));

// --- Phase G2: one chip renderer everywhere (colors ride on --chip-color) ---
console.log("\n== Phase G2: one chip renderer, one color slot ==");
const skSrc = fs.readFileSync(path.join(ROOT, "scripts", "series-knowledge.html"), "utf8");
const g2Src = [clientSrc, planSrc2, bindSrc, skSrc, indexSrc, stylesSrc].join("\n");
log("every entity color dot is built by the one chip renderer",
  /codexChipHtml_\(\{ type: entryKeyParts\[0\], id: entryKeyParts\[1\], color: color, cls: "writing-codex-entry-dot"/.test(clientSrc) &&
  /codexChipHtml_\(\{ type: "characters", id: cid, color: color, cls: "codex-picker-dot"/.test(planSrc2));
log("no renderer composes entity color strings any more",
  !/style="background:' \+ escapeHtml\(color\)/.test(g2Src) &&
  !/style='border-color:" \+ color/.test(g2Src) &&
  !/"color:" \+ color \+ ";"/.test(g2Src) &&
  !/"background:" \+ color/.test(g2Src) &&
  !/var dotStyle = color \?/.test(g2Src) &&
  !/style\.(background|borderColor|color) = (color|safe|safeColor|c)\b/.test(g2Src));
log("the --chip-color slot + [data-color] CSS carry every entity color",
  /style="--chip-color:' \+ escapeHtml\(color\)/.test(clientSrc) &&
  /setProperty\("--chip-color", safe\)/.test(skSrc) &&
  /\.writing-codex-entry-dot\[data-color\]/.test(stylesSrc) &&
  /\.world-entity-card-thumb\[data-color\]/.test(stylesSrc) &&
  /\.codex-picker-dot\[data-color\]/.test(stylesSrc) &&
  /\.writing-codex-entry-title\[data-color\]/.test(stylesSrc));
log("colorless chips stay colorless (guards + var fallbacks, never blank)",
  /\.writing-codex-entry-dot\[data-color\][^{]*\{[^}]*var\(--chip-color,/.test(stylesSrc) &&
  /\.sk-color-dot-trigger\[data-color\][^{]*\{[^}]*var\(--chip-color,/.test(stylesSrc));

// --- Phase G4: integrity pins (the invariants of the whole spine) ---
console.log("\n== Phase G4: integrity pins ==");
// Landmine #2: migrations are additive - 347 projects of real data may never
// be deleted or rewritten. Sweeps EVERY migration file: no DELETE / TRUNCATE /
// DROP TABLE / DROP COLUMN anywhere except the prototype cleanup and the
// explicit, typed, scope-limited Writing-version test reset. The original
// story-spine migrations remain additive; Writing's version-history upgrade
// has a scoped backfill and the reset RPC is checked separately below.
const migrationNames = fs.readdirSync(path.join(ROOT, "migrations")).filter(function (f) { return /\.sql$/i.test(f); });
const lossyMigrations = migrationNames.filter(function (f) {
  if (f === "20260605_drop_prototype_tables.sql" || f === "20261222_add_manual_writing_version_numbers.sql" ||
      f === "20261223_add_writing_version_test_reset.sql") return false;
  const sql = fs.readFileSync(path.join(ROOT, "migrations", f), "utf8");
  return /\b(DELETE\s+FROM|TRUNCATE|DROP\s+TABLE|DROP\s+COLUMN)\b/i.test(sql);
});
const spineMigrations = migrationNames.filter(function (f) {
  return /^202612/.test(f) && f !== "20261222_add_manual_writing_version_numbers.sql" &&
    f !== "20261223_add_writing_version_test_reset.sql";
});
const spineRewrites = spineMigrations.filter(function (f) {
  const sql = fs.readFileSync(path.join(ROOT, "migrations", f), "utf8");
  // Runtime RPC bodies may contain UPDATE statements that execute only
  // when a user imports/reimports data. Strip function bodies before
  // checking that the migration itself performs no backfill rewrite.
  const ddlOnly = sql.replace(/CREATE OR REPLACE FUNCTION[\s\S]*?\bAS\s+(\$[A-Za-z_0-9]*\$)[\s\S]*?\1\s*;/gi, "");
  return /\b(UPDATE\s+(?!SET\b)[a-z_]+|DELETE\s+FROM|TRUNCATE|DROP\s+(TABLE|COLUMN)|ALTER\s+TABLE[^\n]*\bDROP\s+COLUMN)\b/i.test(ddlOnly);
});
log("no migration deletes application rows or drops live tables (except the scoped Writing test reset)",
  migrationNames.length > 0 && lossyMigrations.length === 0, lossyMigrations.join(", "));
log("the story-spine migrations are purely additive (no rewrites at all)",
  spineMigrations.length > 0 && spineRewrites.length === 0, spineRewrites.join(", "));
const versionUpgradeSql = fs.readFileSync(path.join(ROOT, "migrations", "20261222_add_manual_writing_version_numbers.sql"), "utf8");
const versionResetSql = fs.readFileSync(path.join(ROOT, "migrations", "20261223_add_writing_version_test_reset.sql"), "utf8");
log("the Writing-version upgrade backfills only the new history numbering",
  /UPDATE\s+public\.writing_versions/i.test(versionUpgradeSql) &&
  !/UPDATE\s+public\.(projects|documents|document_sections)/i.test(versionUpgradeSql));
log("the destructive Writing test reset is project/scope/key limited and requires an exact RESET token",
  [versionUpgradeSql, versionResetSql].every(function (sql) {
    return /p_confirmation IS DISTINCT FROM 'RESET'/.test(sql) &&
      /DELETE FROM public\.writing_versions[\s\S]*?project_id = p_project_id[\s\S]*?scope = p_scope[\s\S]*?section_key = safe_section_key/.test(sql);
  }));
// Landmine #1: the export goldens' pins guard byte-identical exports; the
// guard itself must never shrink quietly.
const bookTypPinSites = (fs.readFileSync(path.join(ROOT, "tests", "book-typography.test.js"), "utf8").match(/\b(assert|equal|check|log|is)\(/g) || []).length;
const epubMetaPinSites = (fs.readFileSync(path.join(ROOT, "tests", "epub-metadata.test.js"), "utf8").match(/\b(assert|equal|check|log|is)\(/g) || []).length;
log("the export golden suites keep their pins (150 + 163 assertions)",
  bookTypPinSites >= 150 && epubMetaPinSites >= 163,
  bookTypPinSites + " + " + epubMetaPinSites);
// The gate is the spine's other guard: every suite in it has to exist.
const gateSuites = ["story-matrix", "state-column", "writing-ui", "docx-export", "plan-outline-sync",
  "book-typography", "epub-metadata", "print-setup", "print-paginator", "home-covers", "doc-cache",
  "atlas-core", "atlas-render", "atlas-engine", "atlas-workspace", "atlas-data", "atlas-editor"];
log("all 17 gate suites are present (nothing fell out of the gate)",
  gateSuites.every(function (name) {
    return fs.existsSync(path.join(ROOT, "tests", name + ".test.js"));
  }));

console.log("");
console.log(passed + " passed, " + failed + " failed");
if (failed) process.exit(1);
