"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const clientSrc = fs.readFileSync(path.join(ROOT, "Client.html"), "utf8");
const planSrc = fs.readFileSync(path.join(ROOT, "scripts", "plan-outline.html"), "utf8");
const sceCoreSrc = fs.readFileSync(path.join(ROOT, "scripts", "sce-core.html"), "utf8");
const indexSrc = fs.readFileSync(path.join(ROOT, "Index.html"), "utf8");
const bindEventsSrc = fs.readFileSync(path.join(ROOT, "scripts", "bind-events.html"), "utf8");

function extractFunction(src, name) {
  const marker = "function " + name + "(";
  const startIdx = src.indexOf(marker);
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

function extractVar(src, name) {
  const startIdx = src.indexOf("var " + name + " ");
  if (startIdx === -1) throw new Error("var not found: " + name);
  const endIdx = src.indexOf(";", startIdx);
  return src.slice(startIdx, endIdx + 1);
}

const code = [
  extractVar(planSrc, "_outlineIdCounter"),
  extractFunction(planSrc, "generateOutlineNodeId"),
  extractFunction(planSrc, "getPlanOutline"),
  extractFunction(planSrc, "renumberOutlineChapters"),
  extractFunction(planSrc, "initOutlineFromSegments"),
  extractFunction(planSrc, "syncOutlineToSegments"),
  extractFunction(clientSrc, "snapshotOutlineChapterStates"),
  extractFunction(clientSrc, "writingRecoveryNote_"),
  extractFunction(clientSrc, "savePlanOutline"),
  extractFunction(clientSrc, "schedulePlanOutlineSave"),
  extractFunction(clientSrc, "buildWritingWorkspaceTextFromSections"),
  extractFunction(clientSrc, "reconcileLegacyKeysIfNeeded"),
  extractFunction(clientSrc, "chapterDisplayLabel"),
].join("\n\n");

let passed = 0;
let failed = 0;

function log(name, ok, detail) {
  if (ok) passed++;
  else failed++;
  console.log((ok ? "PASS" : "FAIL") + ": " + name + (detail && !ok ? " -- " + detail : ""));
}

function buildSandbox() {
  const calls = { executePlanOutlineSave: [], schedule: [], callAppsScriptJson: [], setStatus: [] };
  const appState = {
    _outlineLoadState: {},
    _syntheticOutlineFor: "",
    _legacyKeyWarning: "",
    writingWorkspace: {
      outline: { acts: [], brainstorming: "", characterArcs: "", worldBuilding: "" },
      segments: [],
      outlineSnapshot: "",
      loadedProjectId: "12345",
      writingDataLoaded: true,
      projectEpoch: 0,
      savedOutlineChapterStates: {},
      savedSegmentTexts: {},
      scope: "",
      draftText: "",
      version: 0,
    },
  };
  const sandbox = {
    appState,
    calls,
    getSelectedProject: () => ({ project_id: 12345, rowNumber: 1, title: "Test Project" }),
    saveManager: {
      _registered: { planOutline: true },
      getConfig: () => ({ enabled: true, areas: { planOutline: { enabled: true } } }),
      schedule: (key, payload) => { calls.schedule.push([key, payload]); return true; }
    },
    updateAllPlanChapterDots: () => { calls.planDots = (calls.planDots || 0) + 1; },
    refreshWritingWorkspaceSaveState: () => { calls.saveState = (calls.saveState || 0) + 1; },
    executePlanOutlineSave: (projectId, snapshot) => {
      calls.executePlanOutlineSave.push([projectId, snapshot]);
      return calls.outlineFailure ? Promise.reject(new Error("outline offline")) : Promise.resolve({ ok: true });
    },
    captureWritingWorkspaceSavePayload: () => {
      const ws = appState.writingWorkspace;
      const snapshot = JSON.stringify(ws.outline || {});
      return {
        _writingWorkspaceSnapshot: true,
        projectId: "12345",
        projectRow: 1,
        projectTitle: "Test Project",
        projectEpoch: 0,
        sequence: 1,
        autosave: true,
        outlineLoaded: !!appState._outlineLoadState["12345"],
        syntheticOutline: appState._syntheticOutlineFor === "12345",
        outlineChanged: snapshot !== String(ws.outlineSnapshot || ""),
        outlineSnapshot: snapshot
      };
    },
    backupWorkspaceToLocalStorage: (payload) => { calls.backups = (calls.backups || 0) + 1; calls.lastBackup = payload; },
    clearWorkspaceBackupIfMatches_: () => {},
    enqueueWritingWorkspaceSave_: (projectId, operation) => Promise.resolve().then(operation),
    isWritingPayloadCurrent_: () => true,
    writingSaveStageAlreadyCommitted_: () => false,
    writingAutosaveEnabled_: () => true,
    updateSavedWritingWorkspaceOutline_: (payload) => { appState.writingWorkspace.outlineSnapshot = payload.outlineSnapshot; },
    updateSidebarSaveBadge: () => {},
    touchProjectRecency: () => {},
    writingSegmentActivityLabel_: () => "Chapter 1",
    setWritingWorkspaceMeta: () => {},
    renderWritingWorkspaceScopeOptions: () => {},
    renderWritingWorkspaceInspector: () => {},
    setStatus: (msg, mode) => { calls.setStatus.push([msg, mode]); },
    flushCurrentWorkspaceEdits: () => { calls.flushCurrentWorkspaceEdits = (calls.flushCurrentWorkspaceEdits || 0) + 1; },
    renderWritingChapterList: () => {},
    renderWritingWorkspaceScopeOptions: () => {},
    renderWritingWorkspaceEditor: () => {},
    renderPlanOutline: () => {},
    callAppsScriptJson: (fn, args) => { calls.callAppsScriptJson.push([fn, args]); return Promise.resolve({ ok: true }); },
    setStatus: (msg, mode) => { calls.setStatus.push([msg, mode]); },
    escapeHtml: (s) => String(s),
  };
  const fn = new Function(
    "appState",
    "getSelectedProject",
    "saveManager",
    "captureWritingWorkspaceSavePayload",
    "backupWorkspaceToLocalStorage",
    "clearWorkspaceBackupIfMatches_",
    "enqueueWritingWorkspaceSave_",
    "isWritingPayloadCurrent_",
    "writingSaveStageAlreadyCommitted_",
    "writingAutosaveEnabled_",
    "updateSavedWritingWorkspaceOutline_",
    "updateAllPlanChapterDots",
    "refreshWritingWorkspaceSaveState",
    "executePlanOutlineSave",
    "updateSidebarSaveBadge",
    "touchProjectRecency",
    "writingSegmentActivityLabel_",
    "setWritingWorkspaceMeta",
    "renderWritingWorkspaceScopeOptions",
    "renderWritingWorkspaceInspector",
    "flushCurrentWorkspaceEdits",
    "renderWritingChapterList",
    "renderWritingWorkspaceScopeOptions",
    "renderWritingWorkspaceEditor",
    "renderPlanOutline",
    "callAppsScriptJson",
    "setStatus",
    "escapeHtml",
    code + "\nreturn { initOutlineFromSegments, savePlanOutline, schedulePlanOutlineSave, getPlanOutline, renumberOutlineChapters, syncOutlineToSegments, reconcileLegacyKeysIfNeeded, chapterDisplayLabel };"
  );
  sandbox.api = fn(
    appState,
    sandbox.getSelectedProject,
    sandbox.saveManager,
    sandbox.captureWritingWorkspaceSavePayload,
    sandbox.backupWorkspaceToLocalStorage,
    sandbox.clearWorkspaceBackupIfMatches_,
    sandbox.enqueueWritingWorkspaceSave_,
    sandbox.isWritingPayloadCurrent_,
    sandbox.writingSaveStageAlreadyCommitted_,
    sandbox.writingAutosaveEnabled_,
    sandbox.updateSavedWritingWorkspaceOutline_,
    sandbox.updateAllPlanChapterDots,
    sandbox.refreshWritingWorkspaceSaveState,
    sandbox.executePlanOutlineSave,
    sandbox.updateSidebarSaveBadge,
    sandbox.touchProjectRecency,
    sandbox.writingSegmentActivityLabel_,
    sandbox.setWritingWorkspaceMeta,
    sandbox.renderWritingWorkspaceScopeOptions,
    sandbox.renderWritingWorkspaceInspector,
    sandbox.flushCurrentWorkspaceEdits,
    sandbox.renderWritingChapterList,
    sandbox.renderWritingWorkspaceScopeOptions,
    sandbox.renderWritingWorkspaceEditor,
    sandbox.renderPlanOutline,
    sandbox.callAppsScriptJson,
    sandbox.setStatus,
    sandbox.escapeHtml
  );
  return sandbox;
}

function seg(key, title, sortOrder) {
  return { key: key, title: title, sortOrder: sortOrder, text: "<div>body</div>", wordCount: 10 };
}

function flatten(sandbox, segments) {
  sandbox.appState.writingWorkspace.segments = segments.slice();
  sandbox.api.initOutlineFromSegments();
  return sandbox.appState.writingWorkspace.outline;
}

async function main() {
  console.log("== initOutlineFromSegments ==");

  let s = buildSandbox();
  s.appState._outlineLoadState["12345"] = "loaded";
  let outline = flatten(s, [seg("k1", "A", 0), seg("k2", "B", 1)]);
  log("loaded state: no flatten (acts stay empty)", outline.acts.length === 0);
  log("loaded state: synthetic flag NOT set", s.appState._syntheticOutlineFor === "");

  s = buildSandbox();
  s.appState._outlineLoadState["12345"] = "empty";
  outline = flatten(s, [seg("k1", "A", 0), seg("k2", "B", 1)]);
  log("empty state: flattens into 1 act", outline.acts.length === 1 && outline.acts[0].title === "Act 1");
  log("empty state: chapters preserve segment keys", outline.acts[0].children.length === 2 && outline.acts[0].children[0].id === "k1" && outline.acts[0].children[1].id === "k2");
  log("empty state: synthetic flag set for project", s.appState._syntheticOutlineFor === "12345");

  const firstPassAct = s.appState.writingWorkspace.outline.acts[0];
  const firstPassIds = firstPassAct.children.map(function (c) { return c.id; });
  outline = flatten(s, [seg("k1", "A", 0), seg("k2", "B", 1)]);
  log("empty state + synthetic set: no re-flatten", s.appState.writingWorkspace.outline.acts[0] === firstPassAct);
  log("empty state + synthetic set: chapter ids stable", JSON.stringify(s.appState.writingWorkspace.outline.acts[0].children.map(function (c) { return c.id; })) === JSON.stringify(firstPassIds));

  s = buildSandbox();
  outline = flatten(s, [seg("k1", "A", 0)]);
  log("undefined state: no flatten", outline.acts.length === 0);

  s = buildSandbox();
  s.appState._outlineLoadState["12345"] = "empty";
  outline = flatten(s, []);
  log("empty state + no segments: no flatten", outline.acts.length === 0);

  s = buildSandbox();
  s.appState._outlineLoadState["12345"] = "empty";
  outline = flatten(s, [seg("k2", "B", 1), seg("k1", "A", 0)]);
  log("empty state: chapters sorted by sortOrder", outline.acts[0].children[0].id === "k1" && outline.acts[0].children[1].id === "k2");

  s = buildSandbox();
  s.appState._outlineLoadState["12345"] = "empty";
  outline = flatten(s, [seg("k1", "", 0)]);
  log("empty state: fallback chapter title", outline.acts[0].children[0].title === "Chapter 1");

  s = buildSandbox();
  s.appState._outlineLoadState["12345"] = "empty";
  outline = flatten(s, [seg("k2", "B", 1), seg("k1", "A", 0)]);
  s.appState._outlineLoadState["12345"] = "loaded";
  outline = flatten(s, [seg("k2", "B", 1), seg("k1", "A", 0), seg("k3", "C", 2)]);
  log("loaded after empty: no flatten, acts preserved", s.appState.writingWorkspace.outline.acts[0].children.length === 2);

  console.log("\n== savePlanOutline ==");

  s = buildSandbox();
  s.appState._outlineLoadState["12345"] = "loaded";
  s.appState._syntheticOutlineFor = "12345";
  s.appState.writingWorkspace.outline.acts = [{ id: "a1", children: [{ id: "k1", title: "A" }] }];
  let result = await s.api.savePlanOutline();
  log("synthetic: resolves without DB write", s.calls.executePlanOutlineSave.length === 0);
  log("synthetic: reported as an intentional no-op", result && result.ok && result.unchanged);
  log("synthetic: baseline not advanced without a DB write", s.appState.writingWorkspace.outlineSnapshot === "");

  s = buildSandbox();
  s.appState._outlineLoadState["12345"] = "loaded";
  s.appState.writingWorkspace.outlineSnapshot = JSON.stringify(s.appState.writingWorkspace.outline);
  result = s.api.savePlanOutline();
  await result;
  log("unchanged snapshot: no DB write", s.calls.executePlanOutlineSave.length === 0);

  s = buildSandbox();
  s.appState._outlineLoadState["12345"] = "loaded";
  s.appState.writingWorkspace.outlineSnapshot = "{}";
  s.appState.writingWorkspace.outline.acts = [{ id: "a1", children: [{ id: "k1", title: "A" }] }];
  result = s.api.savePlanOutline();
  await result;
  log("changed snapshot: executes DB save", s.calls.executePlanOutlineSave.length === 1);
  log("changed snapshot: passes project id", s.calls.executePlanOutlineSave[0][0] === "12345");
  log("changed snapshot: passes serialized outline", JSON.parse(s.calls.executePlanOutlineSave[0][1]).acts.length === 1);

  s = buildSandbox();
  s.appState._outlineLoadState["12345"] = "loaded";
  s.appState.writingWorkspace.outlineSnapshot = "{}";
  s.appState.writingWorkspace.outline.acts = [{ id: "a1", children: [{ id: "k1", title: "A" }] }];
  s.calls.outlineFailure = true;
  result = await s.api.savePlanOutline();
  log("failed outline save is returned as failure", result && result.ok === false);
  log("failed outline save keeps its recovery copy", s.calls.backups >= 2);
  log("failed outline save does not advance its snapshot", s.appState.writingWorkspace.outlineSnapshot === "{}");
  log("failed outline save reports the error", s.calls.setStatus.some(function (call) { return call[1] === "error"; }));

  console.log("\n== schedulePlanOutlineSave ==");

  s = buildSandbox();
  s.appState._syntheticOutlineFor = "12345";
  s.appState._outlineLoadState["12345"] = "empty";
  s.api.schedulePlanOutlineSave();
  log("synthetic: clears synthetic flag", s.appState._syntheticOutlineFor === "");
  log("synthetic: state promoted to loaded", s.appState._outlineLoadState["12345"] === "loaded");
  log("synthetic: save scheduled via saveManager", s.calls.schedule.length === 1 && s.calls.schedule[0][0] === "planOutline");

  console.log("\n== renumberOutlineChapters (Phase 2d) ==");

  s = buildSandbox();
  s.appState.writingWorkspace.outline.acts = [{
    id: "a1", sortOrder: 0, children: [
      { id: "ol-1", sortOrder: 0, title: "Chapter 5: The Beginning" },
      { id: "ol-2", sortOrder: 1, title: "My Custom Title" }
    ]
  }];
  s.api.renumberOutlineChapters();
  log("renumber: sortOrder updated", s.appState.writingWorkspace.outline.acts[0].children[0].sortOrder === 0 && s.appState.writingWorkspace.outline.acts[0].children[1].sortOrder === 1);
  log("renumber: title NOT changed", s.appState.writingWorkspace.outline.acts[0].children[0].title === "Chapter 5: The Beginning");
  log("renumber: custom title preserved", s.appState.writingWorkspace.outline.acts[0].children[1].title === "My Custom Title");

  console.log("\n== syncOutlineToSegments (Phase 2b) ==");

  s = buildSandbox();
  s.appState.writingWorkspace.outline.acts = [{
    id: "a1", sortOrder: 0, children: [
      { id: "ol-1", sortOrder: 0, title: "Chapter 1" },
      { id: "ol-2", sortOrder: 1, title: "Chapter 2" }
    ]
  }];
  s.appState.writingWorkspace.segments = [
    seg("ol-1", "Chapter 1", 0),
    seg("ol-2", "Chapter 2", 1),
    seg("old-ch-3", "Chapter 3", 2)
  ];
  s.api.syncOutlineToSegments();
  var syncedSegs = s.appState.writingWorkspace.segments;
  log("sync: outline chapters present", syncedSegs.length === 3 && syncedSegs[0].key === "ol-1" && syncedSegs[1].key === "ol-2");
  log("sync: unknown segment preserved", syncedSegs[2].key === "old-ch-3" && syncedSegs[2].title === "Chapter 3");
  log("sync: unknown segment text preserved", syncedSegs[2].text === "<div>body</div>");

  s = buildSandbox();
  s.appState.writingWorkspace.outline.acts = [{
    id: "a1", sortOrder: 0, children: [
      { id: "ol-1", sortOrder: 0, title: "Chapter 1" }
    ]
  }];
  s.appState.writingWorkspace.segments = [seg("ol-1", "Chapter 1", 0)];
  s.api.syncOutlineToSegments();
  log("sync: no unknown segments, length unchanged", s.appState.writingWorkspace.segments.length === 1);

  s = buildSandbox();
  s.appState.writingWorkspace.outline.acts = [{
    id: "a1", sortOrder: 0, children: [
      { id: "ol-1", sortOrder: 0, title: "Chapter 1" }
    ]
  }];
  s.appState.writingWorkspace.segments = [seg("ol-1", "Chapter 1", 0), seg("extra-1", "Extra", 1)];
  s.appState.writingWorkspace.scope = "extra-1";
  s.api.syncOutlineToSegments();
  log("sync: scope preserved for unknown segment", s.appState.writingWorkspace.scope === "extra-1");

  s = buildSandbox();
  s.appState.writingWorkspace.outline.acts = [{
    id: "a1", sortOrder: 0, children: [
      { id: "ol-1", sortOrder: 0, title: "Chapter 1" }
    ]
  }];
  s.appState.writingWorkspace.segments = [seg("ol-1", "Chapter 1", 0), seg("ol-99", "Deleted Chapter", 1)];
  s.api.syncOutlineToSegments();
  log("sync: ol-* segment not in outline is dropped", s.appState.writingWorkspace.segments.length === 1 && s.appState.writingWorkspace.segments[0].key === "ol-1");

  s = buildSandbox();
  s.appState.writingWorkspace.outline.acts = [];
  s.appState.writingWorkspace.segments = [seg("ol-1", "Chapter 1", 0), seg("ol-2", "Chapter 2", 1)];
  s.api.syncOutlineToSegments();
  log("sync: delete all drops ol-* segments", s.appState.writingWorkspace.segments.length === 0);

  s = buildSandbox();
  s.appState.writingWorkspace.outline.acts = [{ id: "a1", children: [{ id: "ol-new", title: "Imported Chapter" }] }];
  s.appState.writingWorkspace.segments = [];
  s.api.syncOutlineToSegments({ skipFlush: true });
  log("template sync can skip flushing a stale hidden Writing editor", !s.calls.flushCurrentWorkspaceEdits && s.appState.writingWorkspace.segments[0].title === "Imported Chapter");

  console.log("\n== reconcileLegacyKeysIfNeeded (Phase 2c) ==");

  s = buildSandbox();
  s.appState.writingWorkspace.outline.acts = [{
    id: "a1", sortOrder: 0, children: [
      { id: "ol-1724", sortOrder: 0, title: "Chapter 1" },
      { id: "ol-1725", sortOrder: 1, title: "Chapter 2" }
    ]
  }];
  s.appState.writingWorkspace.segments = [
    seg("chapter-1", "Chapter 1", 0),
    seg("chapter-2", "Chapter 2", 1)
  ];
  s.appState.writingWorkspace.savedSegmentTexts = {
    "chapter-1": { text: "t1", title: "Chapter 1" },
    "chapter-2": { text: "t2", title: "Chapter 2" }
  };
  s.api.reconcileLegacyKeysIfNeeded({ project_id: 12345 });
  log("reconcile: keys remapped to ol-*", s.appState.writingWorkspace.segments[0].key === "ol-1724" && s.appState.writingWorkspace.segments[1].key === "ol-1725");
  log("reconcile: savedSegmentTexts remapped", !!s.appState.writingWorkspace.savedSegmentTexts["ol-1724"] && !!s.appState.writingWorkspace.savedSegmentTexts["ol-1725"]);
  log("reconcile: old savedSegmentTexts removed", !s.appState.writingWorkspace.savedSegmentTexts["chapter-1"]);
  log("reconcile: draftText updated", s.appState.writingWorkspace.draftText.length > 0);
  log("reconcile: rename calls sent (draft+notes+fixes)", s.calls.callAppsScriptJson.length === 6);
  log("reconcile: warning cleared", s.appState._legacyKeyWarning === "");
  log("reconcile: status ok", s.calls.setStatus.length === 1 && s.calls.setStatus[0][1] === "ok");

  s = buildSandbox();
  s.appState.writingWorkspace.outline.acts = [{
    id: "a1", sortOrder: 0, children: [
      { id: "ol-1", sortOrder: 0, title: "Chapter 1" },
      { id: "ol-2", sortOrder: 1, title: "Chapter 2" },
      { id: "ol-3", sortOrder: 2, title: "Chapter 3" }
    ]
  }];
  s.appState.writingWorkspace.segments = [
    seg("chapter-1", "Chapter 1", 0),
    seg("chapter-2", "Chapter 2", 1)
  ];
  s.api.reconcileLegacyKeysIfNeeded({ project_id: 12345 });
  log("reconcile mismatch: keys NOT remapped", s.appState.writingWorkspace.segments[0].key === "chapter-1");
  log("reconcile mismatch: no rename calls", s.calls.callAppsScriptJson.length === 0);
  log("reconcile mismatch: warning set", s.appState._legacyKeyWarning.indexOf("mismatch") !== -1);

  s = buildSandbox();
  s.appState.writingWorkspace.outline.acts = [{
    id: "a1", sortOrder: 0, children: [
      { id: "ol-1", sortOrder: 0, title: "Chapter 1" }
    ]
  }];
  s.appState.writingWorkspace.segments = [seg("ol-1", "Chapter 1", 0)];
  s.api.reconcileLegacyKeysIfNeeded({ project_id: 12345 });
  log("reconcile: no-op when keys already ol-*", s.calls.callAppsScriptJson.length === 0);

  console.log("\n== chapterDisplayLabel (Phase 2d) ==");

  log("display: plain chapter number", s.api.chapterDisplayLabel(0, "Chapter 1") === "CHAPTER 1");
  log("display: chapter with subtitle", s.api.chapterDisplayLabel(2, "Chapter 5: The Finale") === "CHAPTER 3 - The Finale");
  log("display: chapter with dash subtitle", s.api.chapterDisplayLabel(0, "Chapter 3 - Intro") === "CHAPTER 1 - Intro");
  log("display: custom title no prefix", s.api.chapterDisplayLabel(1, "My Title") === "CHAPTER 2 - My Title");
  log("display: empty title", s.api.chapterDisplayLabel(0, "") === "CHAPTER 1");

  console.log("\n== Plan template import refreshes Writing and SCE ==");
  const importHelperStart = planSrc.indexOf("function applyOutlineTemplateToCurrentProject_(");
  const importHelperEnd = planSrc.indexOf("function applyGenreGuideTemplate(", importHelperStart);
  const importHelperSrc = planSrc.slice(importHelperStart, importHelperEnd);
  log("quick, manual, and pasted templates share the Plan/Writing/SCE import finalizer",
    /return applyOutlineTemplateToCurrentProject_\(acts, null\)/.test(planSrc) &&
    /return applyOutlineTemplateToCurrentProject_\(acts, genreGuide/.test(planSrc));
  log("template import refreshes chapter scopes and views and force-saves the new outline and draft",
    /loadWritingWorkspaceDraft\(true\)/.test(importHelperSrc) &&
    /syncOutlineToSegments\(\{ skipFlush: skipInitialFlush \}\)/.test(importHelperSrc) &&
    /renderWritingChapterList\(project\)/.test(importHelperSrc) &&
    /renderWritingWorkspaceScopeOptions\(\)/.test(importHelperSrc) &&
    /saveWritingWorkspaceDraft\(\{ autosave: false, forceDraft: true, forceOutline: true \}\)/.test(importHelperSrc));
  log("template import schedules SCE sync only after the Plan/Writing save succeeds",
    importHelperSrc.indexOf("saveWritingWorkspaceDraft(") < importHelperSrc.indexOf("storyScheduleOutlineSceSync_(projectId)") &&
    /storySyncPlanOutlineToSce_\(id\)/.test(sceCoreSrc) &&
    /storyCreatePlacementForChapter_\(chapter\)/.test(sceCoreSrc) &&
    /storyCreatePlacementForScene_\(scene, planChapter/.test(sceCoreSrc) &&
    /storyHasPendingOutlineSceSync_\(bookId\)/.test(sceCoreSrc));

  const importedOutline = { acts: [{ id: "act-new", children: [
    { id: "chapter-new-1", type: "chapter", title: "Chapter 1: Arrival", children: [{ id: "scene-new-1", type: "scene", title: "Scene 1: Arrival" }] },
    { id: "chapter-new-2", type: "chapter", title: "Chapter 2: Choice", children: [] }
  ] }] };
  const importedSceState = {
    composition: { id: 8 },
    bookId: 12345,
    rowsLoaded: true,
    chapters: [{ id: 81, chapter_key: "old-chapter-key", title: "Chapter 1: Arrival", start_state: 1, end_state: 1 }],
    sceneCache: { 81: [{ id: 91, scene_key: "old-scene-key", title: "Scene 1: Arrival", chapter_id: 81 }] }
  };
  let scePlacementId = 100;
  let sceRenders = 0;
  const syncImportedOutlineToSce = new Function(
    "getSelectedProject", "_sceState", "getPlanOutline", "sceChapterMatchKey_", "sceSceneMatchKey_",
    "sceSceneCache", "sceWriteChapterRow", "storyCreatePlacementForChapter_", "sceWriteSceneRow",
    "storyCreatePlacementForScene_", "storyRepairChapterPlacement_", "renderSCETimeline", "renderSCEInspector",
    extractFunction(sceCoreSrc, "storySyncPlanOutlineToSce_") + "\nreturn storySyncPlanOutlineToSce_;"
  )(
    () => ({ project_id: 12345 }),
    importedSceState,
    () => importedOutline,
    (row, chapters) => {
      const match = chapters.find((chapter) => chapter.title === row.title);
      return match && match.id;
    },
    (row, scenes) => {
      const match = scenes.find((scene) => scene.title === row.title);
      return match && match.id;
    },
    () => importedSceState.sceneCache,
    (row, callback) => callback(),
    (chapter) => {
      const row = { id: ++scePlacementId, chapter_key: chapter.id, title: chapter.title, start_state: 1, end_state: 1 };
      importedSceState.chapters.push(row);
      return Promise.resolve(row);
    },
    (row, callback) => callback(),
    (scene, chapter, callback) => callback({ id: 92, scene_key: scene.id, title: scene.title, chapter_id: 81 }),
    () => {},
    () => { sceRenders++; },
    () => {}
  );
  const sceImportResult = await syncImportedOutlineToSce(12345);
  log("SCE template sync relinks matching rows and creates missing chapter placements without dropping legacy rows",
    sceImportResult.ok && sceImportResult.relinked === 1 && sceImportResult.created === 1 &&
    importedSceState.chapters.length === 2 && importedSceState.chapters[0].chapter_key === "chapter-new-1" &&
    importedSceState.chapters[1].chapter_key === "chapter-new-2");
  log("SCE template sync also relinks matching scene rows and re-renders the timeline",
    sceImportResult.scenesRelinked === 1 && importedSceState.sceneCache[81][0].scene_key === "scene-new-1" && sceRenders > 0);

  console.log("\n== fresh Plan outline actions and SCE-created chapters ==");
  const planEmptyStart = indexSrc.indexOf('id="planOutlineEmpty"');
  const planEmptyEnd = indexSrc.indexOf('id="planOutlineContent"', planEmptyStart);
  const planEmptyMarkup = indexSrc.slice(planEmptyStart, planEmptyEnd);
  log("fresh projects can create an act or import a template from the empty Plan state",
    planEmptyMarkup.includes('id="planOutlineEmptyAddAct"') &&
    planEmptyMarkup.includes('id="planOutlineEmptyCreateFromOutline"') &&
    /planOutlineEmptyAddAct/.test(bindEventsSrc) && /planOutlineEmptyCreateFromOutline/.test(bindEventsSrc) &&
    /planOutlineEmptyActions\.hidden = !project \|\| acts\.length > 0/.test(planSrc));
  const sceCreateChapter = extractFunction(sceCoreSrc, "sceCreateLinkedChapter");
  log("an SCE-created chapter marks the outline loaded, refreshes Plan, and saves the Plan node",
    /appState\._outlineLoadState\[planProjectId\] = "loaded"/.test(sceCreateChapter) &&
    /syncOutlineToSegments\(\);[\s\S]*?renderPlanOutline\(\);[\s\S]*?savePlanOutline\(\);/.test(sceCreateChapter));

  console.log("\n" + passed + " passed, " + failed + " failed");
  if (failed > 0) process.exit(1);
}

main().catch(function (err) {
  console.error("Harness crashed:", err);
  process.exit(1);
});
