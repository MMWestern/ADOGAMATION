"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..");
const planSrc = fs.readFileSync(path.join(ROOT, "scripts", "plan-outline.html"), "utf8");
const clientSrc = fs.readFileSync(path.join(ROOT, "Client.html"), "utf8");
const addUiSrc = fs.readFileSync(path.join(ROOT, "scripts", "writing-chapter-add.html"), "utf8");
const bindSrc = fs.readFileSync(path.join(ROOT, "scripts", "bind-events.html"), "utf8");
const indexSrc = fs.readFileSync(path.join(ROOT, "Index.html"), "utf8");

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

const outlineCode = [
  "var _outlineIdCounter = 0;",
  extractFunction(planSrc, "generateOutlineNodeId"),
  extractFunction(planSrc, "getPlanOutline"),
  extractFunction(planSrc, "renumberOutlineChapters"),
  extractFunction(planSrc, "addPlanChapter")
].join("\n\n");

const appState = {
  _outlineLoadState: { "501": "loaded" },
  _syntheticOutlineFor: "",
  writingWorkspace: {
    outline: { acts: [
      { id: "act-1", title: "Act I", sortOrder: 0, children: [
        { id: "ch1", type: "chapter", title: "Chapter 1", sortOrder: 0, children: [] },
        { id: "ch2", type: "chapter", title: "The Door", sortOrder: 1, children: [] }
      ] },
      { id: "act-2", title: "Act II", sortOrder: 1, children: [
        { id: "ch3", type: "chapter", title: "Chapter 3", sortOrder: 2, children: [] }
      ] }
    ] },
    segments: [],
    scope: "ch1"
  }
};
const sideEffects = { notes: [], placements: [], rendered: 0, synced: 0, outlineSaves: 0, autosaves: 0 };
const context = {
  appState,
  getSelectedProject: () => ({ project_id: 501, title: "The Book" }),
  initNotesAndFixesForChapter: (projectId, chapterKey) => sideEffects.notes.push([projectId, chapterKey]),
  storyCreatePlacementForChapter_: (chapter) => sideEffects.placements.push(chapter.id),
  renderPlanOutline: () => { sideEffects.rendered++; },
  syncOutlineToSegments: () => { sideEffects.synced++; },
  savePlanOutline: () => { sideEffects.outlineSaves++; },
  scheduleWritingWorkspaceAutoSave: () => { sideEffects.autosaves++; },
  Date
};
vm.runInNewContext(outlineCode + "\nthis.add=addPlanChapter;", context);

console.log("== Chapter insertion ==");
const chapter = context.add("act-1", 1);
const acts = appState.writingWorkspace.outline.acts;
log("the selected act receives the new chapter at the chosen insertion position",
  acts[0].children[1].id === chapter.id && acts[0].children[0].id === "ch1" && acts[0].children[2].id === "ch2");
log("new chapter numbers remain global across acts and sort order is renumbered",
  chapter.title === "Chapter 4" && acts[0].children[1].sortOrder === 1 && acts[1].children[0].sortOrder === 3);
log("new chapter still initializes metadata and Story placement through existing paths",
  sideEffects.notes.length === 1 && sideEffects.notes[0][0] === 501 && sideEffects.notes[0][1] === chapter.id &&
  sideEffects.placements[0] === chapter.id);
log("new chapter still syncs and schedules the normal saves",
  sideEffects.synced === 1 && sideEffects.outlineSaves === 1 && sideEffects.autosaves === 1);

console.log("\n== Writing sidebar entry point ==");
log("the inert gear is replaced by a visible Add Chapter action",
  indexSrc.includes('id="writingChapterAddButton"') && indexSrc.includes("+ Add Chapter") &&
  !/writingChapterSearchInput[\s\S]{0,400}aria-label="Settings"/.test(indexSrc));
log("the popup asks for both Act and position", indexSrc.includes('id="writingAddChapterActSelect"') &&
  indexSrc.includes('id="writingAddChapterPositionSelect"'));
log("the controls open and confirm the new chapter flow", bindSrc.includes("openWritingAddChapterModal_") &&
  bindSrc.includes("confirmWritingAddChapter_"));
log("the position menu offers beginning and after-chapter insertion points",
  /At beginning/.test(addUiSrc) && /After Chapter/.test(addUiSrc));

console.log("\n" + passed + " passed, " + failed + " failed");
if (failed) process.exit(1);
