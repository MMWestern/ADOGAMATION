"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const indexSrc = fs.readFileSync(path.join(ROOT, "Index.html"), "utf8");
const viewModelsSrc = fs.readFileSync(path.join(ROOT, "scripts", "codex-view-models.html"), "utf8");
const modalSrc = fs.readFileSync(path.join(ROOT, "scripts", "writing-codex-entity-modal.html"), "utf8");
const seriesSrc = fs.readFileSync(path.join(ROOT, "scripts", "series-knowledge.html"), "utf8");
const dualWriteSrc = fs.readFileSync(path.join(ROOT, "scripts", "codex-v2-dual-write.html"), "utf8");
const supabaseCodexSrc = fs.readFileSync(path.join(ROOT, "scripts", "supabase-codex.html"), "utf8");

function extractFunction(src, name) {
  const marker = "function " + name + "(";
  const start = src.indexOf(marker);
  if (start < 0) throw new Error("Missing function: " + name);
  const brace = src.indexOf("{", start);
  let depth = 0;
  for (let i = brace; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}" && --depth === 0) return src.slice(start, i + 1);
  }
  throw new Error("Unclosed function: " + name);
}

let passed = 0;
let failed = 0;
function log(name, ok) {
  if (ok) passed++;
  else failed++;
  console.log((ok ? "PASS" : "FAIL") + ": " + name);
}

const splitReferenceNames = new Function(
  extractFunction(viewModelsSrc, "splitCodexReferenceNames_") +
  "\nreturn splitCodexReferenceNames_;"
)();
const findMatches = new Function(
  extractFunction(modalSrc, "codexReferencePlainText_") + "\n" +
  extractFunction(modalSrc, "codexReferenceRegexEscape_") + "\n" +
  extractFunction(modalSrc, "codexReferenceIsWordChar_") + "\n" +
  extractFunction(modalSrc, "findCodexReferenceMatches_") +
  "\nreturn findCodexReferenceMatches_;"
)();
const chapterTitleResolver = new Function(
  "getSelectedProject", "appState",
  extractFunction(modalSrc, "codexReferenceLabelIsOpaque_") + "\n" +
  extractFunction(modalSrc, "codexReferenceChapterTitle_") +
  "\nreturn codexReferenceChapterTitle_;"
)(
  () => ({ project_id: 7 }),
  { writingWorkspace: { outline: { acts: [{ children: [{ id: "ol-1787932048-107", type: "chapter", title: "A Clear Chapter" }] }] },
    segments: [{ key: "ol-1787932048-107", title: "ol-1787932048-107" }] } }
);
const findScanResults = new Function(
  "getSelectedProject", "appState",
  extractFunction(modalSrc, "codexReferencePlainText_") + "\n" +
  extractFunction(modalSrc, "codexReferenceRegexEscape_") + "\n" +
  extractFunction(modalSrc, "codexReferenceIsWordChar_") + "\n" +
  extractFunction(modalSrc, "findCodexReferenceMatches_") + "\n" +
  extractFunction(modalSrc, "codexReferenceLabelIsOpaque_") + "\n" +
  extractFunction(modalSrc, "codexReferenceChapterTitle_") + "\n" +
  extractFunction(modalSrc, "findCodexReferenceScanResults_") +
  "\nreturn findCodexReferenceScanResults_;"
)(
  () => ({ project_id: 7 }),
  { writingWorkspace: { outline: { acts: [] }, segments: [] } }
);
const savedCodexViewRefreshCalls = [];
const refreshSavedCodexEntityView = new Function(
  "renderCodexCategoryOverview", "refreshCurrentCodexView", "skCurrentSeriesId",
  extractFunction(seriesSrc, "refreshSavedCodexEntityView_") +
  "\nreturn refreshSavedCodexEntityView_;"
)(
  function (typeKey, seriesId, entityId) { savedCodexViewRefreshCalls.push(["category", typeKey, seriesId, entityId]); },
  function () { savedCodexViewRefreshCalls.push(["detail"]); },
  3
);
const timelineGraph = {
  children: [],
  attrs: {},
  set innerHTML(value) { this.children = []; },
  setAttribute: function (key, value) { this.attrs[key] = value; },
  appendChild: function (node) { this.children.push(node); }
};
const timelineLabels = { count: { textContent: "" }, start: { textContent: "" }, end: { textContent: "" } };
const renderTimeline = new Function(
  "el", "document",
  extractFunction(modalSrc, "codexReferenceLabelIsOpaque_") + "\n" +
  extractFunction(modalSrc, "renderCodexReferenceTimeline_") + "\nreturn renderCodexReferenceTimeline_;"
)({
  writingCodexEntityModalTimelineGraph: timelineGraph,
  writingCodexEntityModalTimelineCount: timelineLabels.count,
  writingCodexEntityModalTimelineStart: timelineLabels.start,
  writingCodexEntityModalTimelineEnd: timelineLabels.end
}, {
  createElement: function (tag) { return { tagName: tag, style: {}, attrs: {}, setAttribute: function (key, value) { this.attrs[key] = value; } }; }
});

console.log("== Codex reference names ==");
log("comma-separated references trim whitespace and remove case-insensitive duplicates",
  JSON.stringify(splitReferenceNames(" Bob, The Guardian , bob,,").sort()) === JSON.stringify(["Bob", "The Guardian"].sort()));
const matches = findMatches("Bob met Bobby. The   Guardian returned; THE GUARDIAN waited.", "The Guardian");
log("reference scanning matches phrases case-insensitively without matching longer words",
  matches.count === 2 && matches.snippets.length === 2 && matches.snippets.every((snippet) => /Guardian/i.test(snippet)));
renderTimeline([
  { title: "Chapter 1", sortOrder: 1, count: 1 },
  { title: "Chapter 2", sortOrder: 2, count: 0 },
  { title: "Chapter 3", sortOrder: 3, count: 2 }
], 3, true);
log("the Mentions graph draws spikes at chapters with reference hits across the whole book",
  timelineGraph.children.length === 2 &&
  timelineGraph.children[0].style.left === "0%" && timelineGraph.children[1].style.left === "100%" &&
  timelineGraph.children[1].style.height > timelineGraph.children[0].style.height &&
    timelineLabels.count.textContent === "3 mentions · 3 chapters" &&
    timelineLabels.start.textContent === "Chapter 1" && timelineLabels.end.textContent === "Chapter 3");
renderTimeline([
  { title: "ol-1787932048-107", sortOrder: 1, count: 1 },
  { title: "Another chapter", sortOrder: 2, count: 1 }
], 2, true);
log("opaque timeline keys display friendly chapter labels instead of internal IDs",
  timelineLabels.start.textContent === "Chapter 1" &&
  timelineLabels.end.textContent === "Another chapter" &&
  timelineGraph.children[0].title.startsWith("Chapter 1 ·"));
const mainTimeline = { graph: { children: [], attrs: {}, set innerHTML(value) { this.children = []; }, setAttribute(key, value) { this.attrs[key] = value; }, appendChild(node) { this.children.push(node); } },
  count: { textContent: "" }, start: { textContent: "" }, end: { textContent: "" } };
renderTimeline([{ title: "Opening", sortOrder: 1, count: 1 }], 1, true, mainTimeline);
log("the same timeline renderer can target the main Codex Appearances panel",
  mainTimeline.graph.children.length === 1 &&
  mainTimeline.count.textContent === "1 mention · 1 chapter" &&
  mainTimeline.start.textContent === "Opening");
log("timeline labels resolve opaque section keys to chapter titles instead of exposing IDs",
  chapterTitleResolver(7, "ol-1787932048-107", "ol-1787932048-107", 1) === "A Clear Chapter" &&
  chapterTitleResolver(7, "missing-key", "1787932048-999", 2) === "");
const groupedScan = findScanResults([
  { kind: "Manuscript", label: "Book · Opening", text: "Rook met Rook.", timeline: true, projectId: 7, chapterKey: "one", chapterTitle: "Opening", sortOrder: 1 },
  { kind: "Notes", label: "Book · Opening notes", text: "Rook is mentioned.", timeline: true, projectId: 7, chapterKey: "one", chapterTitle: "Opening", sortOrder: 1 },
  { kind: "Manuscript", label: "Book · Later", text: "No match here.", timeline: true, projectId: 7, chapterKey: "two", chapterTitle: "Later", sortOrder: 2 },
  { kind: "Manuscript", label: "Other book · Chapter", text: "Rook appears.", timeline: true, projectId: 8, chapterKey: "other", chapterTitle: "Other chapter", sortOrder: 1 },
  { kind: "Codex description", label: "Codex · Description", text: "Rook is brave." }
], ["Rook"], 7);
log("the shared scan counts series-wide results but graphs only the selected book's chapter matches",
  groupedScan.total === 5 && groupedScan.matches.length === 4 &&
  groupedScan.timelinePoints.length === 2 && groupedScan.timelineTotal === 3 &&
  groupedScan.timelinePoints.find((point) => point.key === "one").count === 3 &&
  groupedScan.timelinePoints.find((point) => point.key === "two").count === 0);

console.log("\n== Reference field and scan coverage ==");
  log("the main Codex editor places a Reference field beside Name and saves it in custom_data",
    /id='codexDetailReferenceNames'/.test(seriesSrc) &&
    seriesSrc.indexOf("id='codexDetailName'") < seriesSrc.indexOf("id='codexDetailReferenceNames'") &&
    /mergedCustom\.reference_names/.test(seriesSrc));
  log("the modal places Reference in Tracking and keeps scan results in Mentions",
    indexSrc.includes('id="writingCodexEntityModalReferenceNames"') &&
    indexSrc.includes('id="writingCodexEntityModalScanReferencesButton"') &&
    indexSrc.includes('id="writingCodexEntityModalReferenceResults"') &&
    indexSrc.indexOf('id="writingCodexEntityModalTrackingPanel"') < indexSrc.indexOf('id="writingCodexEntityModalReferenceNames"'));
  const appearancesStart = seriesSrc.indexOf("id='codexSectionAppearances'");
  const appearancesEnd = seriesSrc.indexOf("// State/Progression tab", appearancesStart);
  const appearancesMarkup = appearancesStart >= 0 && appearancesEnd > appearancesStart
    ? seriesSrc.slice(appearancesStart, appearancesEnd)
    : "";
  log("the main Codex Appearances section uses the reference graph instead of manual records",
    appearancesMarkup.includes("codexAppearanceTimelineGraph") &&
    appearancesMarkup.includes("codexAppearanceScanBtn") &&
    appearancesMarkup.includes("codexAppearanceReferenceResults") &&
    !appearancesMarkup.includes("codexAppearanceAddBtn") &&
    !appearancesMarkup.includes("codexAppearanceBackfillBtn") &&
    !/function showAppearanceEditForm\(/.test(seriesSrc) &&
    /collectCodexReferenceSources_\(seriesId\)/.test(seriesSrc) &&
    /findCodexReferenceScanResults_\(sources, aliases, currentProjectId\)/.test(seriesSrc) &&
    /document\.getElementById\("codexDetailReferenceNames"\)/.test(seriesSrc));
  const codexSaveStart = seriesSrc.indexOf("function wireCodexDetailSave_(");
  const codexSaveEnd = seriesSrc.indexOf("function showCodexFeaturePage(", codexSaveStart);
  const codexSaveSource = seriesSrc.slice(codexSaveStart, codexSaveEnd);
  refreshSavedCodexEntityView("character", 42);
  log("saving main Codex details refreshes the category before restoring the active detail panel",
    JSON.stringify(savedCodexViewRefreshCalls) === JSON.stringify([["category", "character", 3, 42], ["detail"]]) &&
    /refreshSavedCodexEntityView_\(entityTypeKey, savedId \|\| currentEntityId\)/.test(codexSaveSource));
  log("unused manual appearance backfill/read/delete paths are removed without dropping automatic book-link tracking",
    !/codexV2BackfillAppearances|listCodexEntityAppearances/.test(dualWriteSrc + supabaseCodexSrc) &&
    !/deleteCodexEntityAppearance/.test(supabaseCodexSrc) &&
    /codexV2RecordAppearance\(safeSeriesId, savedId, pid, "appears"\)/.test(supabaseCodexSrc) &&
    /saveCodexEntityAppearance/.test(supabaseCodexSrc));
  log("the Mentions tab starts with a whole-book chapter timeline and reference spikes",
    indexSrc.indexOf('id="writingCodexEntityModalTimelineGraph"') < indexSrc.indexOf('id="writingCodexEntityModalReferenceNames"') &&
    /function renderCodexReferenceTimeline_\(/.test(modalSrc) &&
    /writing-codex-reference-timeline-spike/.test(modalSrc) &&
    /source\.timeline/.test(modalSrc) &&
    /Number\(source\.projectId \|\| 0\) !== currentProjectId/.test(modalSrc));
  log("the scanner covers Codex text, manuscripts, notes and fixes across series books",
    /add\("Codex description"/.test(modalSrc) &&
    /add\("Manuscript"/.test(modalSrc) &&
    /addSectionMap_\("Notes"/.test(modalSrc) &&
    /addSectionMap_\("Fixes"/.test(modalSrc) &&
    /kind === "Manuscript" \|\| kind === "Notes" \|\| kind === "Fixes"/.test(modalSrc) &&
    /getSupabaseProjectSectionDocumentJsonFromClient/.test(modalSrc));
log("the modal saves reference aliases through the existing canonical entity model",
  /custom\.reference_names/.test(modalSrc) &&
  /callAppsScriptJson\("saveCodexEntity"/.test(modalSrc));

console.log("\n" + passed + " passed, " + failed + " failed");
if (failed) process.exit(1);
