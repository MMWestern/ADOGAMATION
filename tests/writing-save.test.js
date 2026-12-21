"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..");
const clientSrc = fs.readFileSync(path.join(ROOT, "Client.html"), "utf8");
const crudSrc = fs.readFileSync(path.join(ROOT, "scripts", "supabase-crud.html"), "utf8");
const dataOpsSrc = fs.readFileSync(path.join(ROOT, "scripts", "data-operations.html"), "utf8");
const markdownSrc = fs.readFileSync(path.join(ROOT, "scripts", "markdown-utils.html"), "utf8");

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

function extractVar(src, name) {
  const start = src.indexOf("var " + name + " ");
  if (start < 0) throw new Error("Missing var: " + name);
  const end = src.indexOf(";", start);
  return src.slice(start, end + 1);
}

const coreCode = [
  extractVar(clientSrc, "_writingWorkspaceSaveChains"),
  extractFunction(clientSrc, "cloneWritingWorkspaceValue_"),
  extractFunction(clientSrc, "writingWorkspaceMapValue_"),
  extractFunction(clientSrc, "mergeWritingWorkspaceForceDocuments_"),
  extractFunction(clientSrc, "writingPendingDocumentKeys_"),
  extractFunction(clientSrc, "writingBackupHasPendingMap_"),
  extractFunction(clientSrc, "writingBackupPendingMapDiffers_"),
  extractFunction(clientSrc, "enqueueWritingWorkspaceSave_"),
  extractFunction(clientSrc, "getWritingProjectSaveLedger_"),
  extractFunction(clientSrc, "writingSaveStageAlreadyCommitted_"),
  extractFunction(clientSrc, "rememberWritingSaveStageCommitted_"),
  extractFunction(clientSrc, "uncommittedWritingMapKeys_"),
  extractFunction(clientSrc, "getWritingWorkspaceChangedMapKeys_"),
  extractFunction(clientSrc, "writingWorkspaceHasUnforcedMapChanges_"),
  extractFunction(clientSrc, "isWritingPayloadCurrent_"),
  extractFunction(clientSrc, "persistWritingWorkspaceMap_"),
  extractFunction(clientSrc, "updateSavedWritingWorkspaceMap_"),
  extractFunction(clientSrc, "updateSavedWritingWorkspaceSegments_"),
  extractFunction(clientSrc, "updateSavedWritingWorkspaceOutline_"),
  extractFunction(clientSrc, "makeWritingSaveStage_"),
  extractFunction(clientSrc, "writingRecoveryNote_"),
  extractFunction(clientSrc, "executeWritingWorkspaceSavePayload_"),
  extractFunction(clientSrc, "saveWritingWorkspaceDraft"),
  extractFunction(clientSrc, "captureWritingWorkspaceSavePayload"),
  extractFunction(clientSrc, "stableWritingWorkspaceValue_"),
  extractFunction(clientSrc, "writingWorkspaceSegmentsForRecovery_"),
  extractFunction(clientSrc, "writingWorkspaceMapsMatch_"),
  extractFunction(clientSrc, "writingBackupDiffersFromServer_"),
  extractFunction(clientSrc, "writingBackupHasUnavailableServerFields_"),
  extractFunction(clientSrc, "applyWritingWorkspaceRecoveryState_"),
  extractFunction(clientSrc, "scheduleWritingWorkspaceAutoSave")
].join("\n\n");

let passed = 0;
let failed = 0;
function log(name, ok, detail) {
  if (ok) passed++;
  else failed++;
  console.log((ok ? "PASS" : "FAIL") + ": " + name + (detail && !ok ? " -- " + detail : ""));
}

function buildSaveSandbox(overrides) {
  const calls = { db: [], statuses: [], backups: [], cleared: 0 };
  let selected = { project_id: 101, rowNumber: 1, title: "A" };
  const appState = {
    _outlineLoadState: { "101": "loaded" },
    _syntheticOutlineFor: "",
    _latestWritingWorkspaceSnapshots: {},
    writingWorkspace: {
      loadedProjectId: "101",
      writingDataLoaded: true,
      projectEpoch: 0,
      isSaving: false,
      segments: [],
      savedSnapshot: "[]",
      savedSegmentTexts: {},
      outline: { acts: [] },
      outlineSnapshot: JSON.stringify({ acts: [] }),
      savedOutlineChapterStates: {},
      chapterNotes: {},
      chapterFixes: {},
      chapterHeaderImages: {},
      bookSettings: {},
      savedChapterNotes: {},
      savedChapterFixes: {},
      savedChapterHeaderImages: {},
      savedBookSettings: {},
      chapterNotesLoaded: true,
      chapterFixesLoaded: true,
      chapterHeaderImagesLoaded: true,
      bookSettingsLoaded: true,
      draftCache: {},
      lastSavedAt: "",
      saveSequence: 0
    }
  };
  const sandbox = Object.assign({
    appState,
    calls,
    el: { writingWorkspaceEditor: null },
    getSelectedProject: () => selected,
    setSelectedProject: (project) => { selected = project; },
    writingAutosaveEnabled_: () => true,
    isWritingPayloadCurrent_: () => true,
    setWritingWorkspaceMeta: (project, message) => { calls.meta = [project && project.project_id, message]; },
    refreshWritingWorkspaceSaveState: () => { calls.refresh = (calls.refresh || 0) + 1; },
    setStatus: (message, mode) => calls.statuses.push([message, mode]),
    callAppsScriptJson: (method, args) => {
      calls.db.push([method, args]);
      if (overrides && overrides.failDraft && method === "saveSupabaseProjectSectionDocumentJsonFromClient") return Promise.reject(new Error("draft offline"));
      if (overrides && overrides.failNotes && method === "upsertSupabaseProjectSectionNoteFromClient" && args[1] === "notes") return Promise.reject(new Error("note offline"));
      return Promise.resolve({ ok: true });
    },
    executePlanOutlineSave: (projectId, snapshot) => {
      calls.outline = [projectId, snapshot];
      return overrides && overrides.failOutline ? Promise.reject(new Error("outline offline")) : Promise.resolve({ ok: true });
    },
    backupWorkspaceToLocalStorage: (payload) => calls.backups.push(payload),
    clearWorkspaceBackupIfMatches_: () => { calls.cleared++; return true; },
    cacheWritingWorkspaceDraft: () => { calls.cached = (calls.cached || 0) + 1; },
    renderWritingWorkspaceScopeOptions: () => {},
    renderWritingWorkspaceInspector: () => {},
    renderWritingChapterList: () => {},
    renderPlanOutline: () => {},
    updateAllPlanChapterDots: () => {},
    updateSidebarSaveBadge: () => {},
    snapshotOutlineChapterStates: () => {},
    touchProjectRecency: () => {},
    writingSegmentActivityLabel_: () => "Chapter 1",
    buildWritingWorkspaceSegmentsFromSections: (segments) => segments,
    buildWritingWorkspaceTextFromSections: (segments) => segments.map((segment) => segment.text || "").join("\n\n"),
    getWritingWorkspaceEditorHtml: () => "",
    countWritingWorkspaceWords: () => 0,
    stripWritingWorkspaceMarkdown: (text) => text,
    stripHtmlTags: (text) => text,
    loadWorkspaceBackupFromLocalStorage: () => null,
    clearWorkspaceBackup: () => {},
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    Date,
    console
  }, overrides && overrides.globals || {});
  vm.runInNewContext(coreCode + "\nthis.api = { enqueueWritingWorkspaceSave_, executeWritingWorkspaceSavePayload_, saveWritingWorkspaceDraft, captureWritingWorkspaceSavePayload, writingBackupDiffersFromServer_, writingBackupHasUnavailableServerFields_, applyWritingWorkspaceRecoveryState_, scheduleWritingWorkspaceAutoSave };", sandbox);
  return { sandbox, calls, appState, getSelectedProject: () => selected, setSelectedProject: (project) => { selected = project; } };
}

function makePayload(overrides) {
  const segments = [{ key: "ch1", title: "Chapter One", text: "<p>Body</p>", wordCount: 2, sortOrder: 1 }];
  const outline = { acts: [{ id: "a1", children: [{ id: "ch1", title: "Chapter One" }] }] };
  return Object.assign({
    _writingWorkspaceSnapshot: true,
    projectId: "101",
    projectRow: 1,
    projectTitle: "A",
    projectEpoch: 0,
    sequence: 1,
    snapshotId: "101:1:1",
    autosave: false,
    onlyDocuments: false,
    forceDocuments: {},
    workspaceLoaded: true,
    outlineLoaded: true,
    notesLoaded: true,
    fixesLoaded: true,
    headersLoaded: true,
    bookSettingsLoaded: true,
    segments,
    snapshot: JSON.stringify(segments),
    savedSnapshot: "[]",
    draftChanged: true,
    outline,
    outlineSnapshot: JSON.stringify(outline),
    savedOutlineSnapshot: "{}",
    outlineChanged: true,
    syntheticOutline: false,
    scope: "ch1",
    chapterNotes: {},
    chapterFixes: {},
    chapterHeaderImages: {},
    bookSettings: {},
    savedChapterNotes: {},
    savedChapterFixes: {},
    savedChapterHeaderImages: {},
    savedBookSettings: {},
    capturedAt: 1
  }, overrides || {});
}

async function main() {
  console.log("== Writing save snapshots and recovery ==");

  let state = buildSaveSandbox();
  state.appState.writingWorkspace.segments = [{ key: "ch1", title: "Renamed", text: "same body", sortOrder: 1 }];
  state.appState.writingWorkspace.savedSnapshot = JSON.stringify([{ key: "ch1", title: "Old title", text: "same body", sortOrder: 1 }]);
  state.appState.writingWorkspace.scope = "ch1";
  state.appState.writingWorkspace.outline = { acts: [] };
  state.appState.writingWorkspace.outlineSnapshot = JSON.stringify({ acts: [] });
  const capture = state.sandbox.api.captureWritingWorkspaceSavePayload();
  log("title-only edit marks the draft section dirty", capture.draftChanged && JSON.parse(capture.snapshot)[0].title === "Renamed");

  const titleOnlySegments = [{ key: "ch1", title: "Renamed title", text: "same body", wordCount: 2, sortOrder: 1 }];
  const oldProjectPayload = makePayload({
    projectId: "101",
    projectTitle: "A",
    projectRow: 1,
    segments: titleOnlySegments,
    snapshot: JSON.stringify(titleOnlySegments),
    savedSnapshot: JSON.stringify([{ key: "ch1", title: "Old title", text: "same body", wordCount: 2, sortOrder: 1 }]),
    draftChanged: true,
    outlineChanged: false
  });
  state.setSelectedProject({ project_id: 202, rowNumber: 2, title: "B" });
  state.appState.writingWorkspace.loadedProjectId = "202";
  state.appState.writingWorkspace.projectEpoch = 1;
  await state.sandbox.api.saveWritingWorkspaceDraft(oldProjectPayload);
  const draftCall = state.calls.db.find((call) => call[0] === "saveSupabaseProjectSectionDocumentJsonFromClient");
  log("project switch keeps a queued save bound to its captured project", draftCall && String(draftCall[1][0]) === "101");
  log("title-only changes are present in the saved section snapshot", draftCall && JSON.parse(draftCall[1][3])[0].title === "Renamed title");

  console.log("\n== partial writes and serialization ==");
  state = buildSaveSandbox({ failOutline: true });
  const partialPayload = makePayload();
  state.appState.writingWorkspace.segments = partialPayload.segments;
  state.appState.writingWorkspace.outline = partialPayload.outline;
  state.appState.writingWorkspace.savedSnapshot = partialPayload.savedSnapshot;
  state.appState.writingWorkspace.outlineSnapshot = partialPayload.savedOutlineSnapshot;
  let partialFailed = false;
  try { await state.sandbox.api.executeWritingWorkspaceSavePayload_(partialPayload); }
  catch (error) { partialFailed = /outline/.test(error.message); }
  log("outline failure rejects the combined save even when draft succeeds", partialFailed);
  log("successful draft stage advances only its own baseline", state.appState.writingWorkspace.savedSnapshot === partialPayload.snapshot);
  log("partial failure retains the recovery snapshot", state.calls.cleared === 0);
  log("partial failure is visible in the status", state.calls.statuses.some((entry) => entry[1] === "error"));

  state = buildSaveSandbox({ failNotes: true });
  const notePayload = makePayload({
    draftChanged: false,
    outlineChanged: false,
    chapterNotes: { ch1: "new note" },
    savedChapterNotes: { ch1: "old note" }
  });
  let noteFailed = false;
  try { await state.sandbox.api.executeWritingWorkspaceSavePayload_(notePayload); }
  catch (error) { noteFailed = /notes/.test(error.message); }
  log("note-save failure is surfaced and keeps recovery data", noteFailed && state.calls.cleared === 0 && state.calls.statuses.some((entry) => entry[1] === "error"));

  state = buildSaveSandbox();
  const duplicatePayload = makePayload();
  state.appState.writingWorkspace.segments = duplicatePayload.segments;
  state.appState.writingWorkspace.outline = duplicatePayload.outline;
  state.appState.writingWorkspace.savedSnapshot = duplicatePayload.savedSnapshot;
  state.appState.writingWorkspace.outlineSnapshot = duplicatePayload.savedOutlineSnapshot;
  await state.sandbox.api.executeWritingWorkspaceSavePayload_(duplicatePayload);
  const firstWriteCount = state.calls.db.filter((call) => call[0] === "saveSupabaseProjectSectionDocumentJsonFromClient").length;
  const firstStatusCount = state.calls.statuses.length;
  const duplicateResult = await state.sandbox.api.executeWritingWorkspaceSavePayload_(duplicatePayload);
  const finalWriteCount = state.calls.db.filter((call) => call[0] === "saveSupabaseProjectSectionDocumentJsonFromClient").length;
  log("repeated queued snapshots don't rewrite unchanged draft or duplicate save notices",
    firstWriteCount === 1 && finalWriteCount === 1 && duplicateResult.unchanged &&
    state.calls.statuses.length === firstStatusCount);

  state = buildSaveSandbox();
  const order = [];
  let releaseFirst;
  const first = state.sandbox.api.enqueueWritingWorkspaceSave_("101", () => new Promise((resolve) => {
    order.push("A1-start");
    releaseFirst = () => { order.push("A1-end"); resolve(); };
  }));
  const second = state.sandbox.api.enqueueWritingWorkspaceSave_("101", () => { order.push("A2"); });
  const otherProject = state.sandbox.api.enqueueWritingWorkspaceSave_("202", () => { order.push("B1"); });
  await new Promise((resolve) => setTimeout(resolve, 0));
  log("different projects can save independently", order.indexOf("B1") !== -1);
  log("same-project writes wait for the in-flight snapshot", order.indexOf("A2") === -1);
  releaseFirst();
  await Promise.all([first, second, otherProject]);
  log("same-project writes preserve invocation order", order.indexOf("A1-end") < order.indexOf("A2"));

  console.log("\n== recovery, autosave, counts and image safety ==");
  const recovery = buildSaveSandbox();
  const backup = {
    workspaceLoaded: true,
    segments: [{ key: "ch1", title: "Chapter One", text: "local newer", sortOrder: 1 }],
    outlineLoaded: true,
    outline: { acts: [] },
    chapterNotesLoaded: true,
    chapterNotes: { ch1: "local note" }
  };
  const server = {
    workspaceLoaded: true,
    segments: [{ key: "ch1", title: "Chapter One", text: "server stale", sortOrder: 1 }],
    displaySegments: [{ key: "ch1", title: "Chapter One", text: "server stale", sortOrder: 1 }],
    savedSnapshot: "server-baseline",
    outlineLoaded: true,
    outline: { acts: [] },
    savedOutlineSnapshot: "server-outline-baseline",
    notesLoaded: true,
    chapterNotes: { ch1: "server note" },
    fixesLoaded: true,
    headersLoaded: true,
    bookSettingsLoaded: true
  };
  log("newer local backup is detected when server answers with stale content", recovery.sandbox.api.writingBackupDiffersFromServer_(backup, server));
  log("unavailable server records are distinguished from confirmed stale data",
    recovery.sandbox.api.writingBackupHasUnavailableServerFields_(backup, Object.assign({}, server, { notesLoaded: false })));
  const pendingNoteBackup = {
    chapterNotesLoaded: false,
    chapterNotes: { ch1: "local unsaved note" },
    savedChapterNotes: { ch1: "old value" },
    pendingDocuments: { notes: ["ch1"] }
  };
  const notesServer = Object.assign({}, server, {
    notesLoaded: true,
    chapterNotes: { ch1: "server value", ch2: "other chapter note" }
  });
  log("failed note writes are recovered per chapter without replacing other notes",
    recovery.sandbox.api.writingBackupDiffersFromServer_(pendingNoteBackup, notesServer));
  recovery.sandbox.api.applyWritingWorkspaceRecoveryState_(pendingNoteBackup, { project_id: 101, rowNumber: 1 }, notesServer, false);
  log("per-chapter restore preserves other server notes and retains its baseline",
    recovery.appState.writingWorkspace.chapterNotes.ch1 === "local unsaved note" &&
    recovery.appState.writingWorkspace.chapterNotes.ch2 === "other chapter note" &&
    recovery.appState.writingWorkspace.savedChapterNotes.ch1 === "server value");
  recovery.sandbox.api.applyWritingWorkspaceRecoveryState_(backup, { project_id: 101, rowNumber: 1 }, server, false);
  log("restoring local content keeps the server snapshot as the save baseline",
    recovery.appState.writingWorkspace.segments[0].text === "local newer" &&
    recovery.appState.writingWorkspace.savedSnapshot === "server-baseline");
  log("restored note retains server baseline for a follow-up save",
    recovery.appState.writingWorkspace.chapterNotes.ch1 === "local note" &&
    recovery.appState.writingWorkspace.savedChapterNotes.ch1 === "server note");

  let autoSaveScheduled = 0;
  let backups = 0;
  const disabledAuto = buildSaveSandbox({ globals: {
    saveManager: {
      _registered: { workspace: true },
      getConfig: () => ({ enabled: false, areas: { workspace: { enabled: true } } }),
      schedule: () => { autoSaveScheduled++; return true; }
    },
    captureWritingWorkspaceSavePayload: () => makePayload({ workspaceLoaded: true }),
    backupWorkspaceToLocalStorage: () => { backups++; }
  } });
  const scheduleResult = disabledAuto.sandbox.api.scheduleWritingWorkspaceAutoSave();
  log("disabled autosave does not schedule an automatic server write", scheduleResult === false && autoSaveScheduled === 0);
  log("disabled autosave still writes a local recovery copy", backups === 1);
  log("periodic autosave selects the actual main-tab class", markdownSrc.includes('querySelector(".main-tab.is-active")') && !markdownSrc.includes(".main-tab-button.is-active"));

  const countContext = {};
  vm.runInNewContext(extractFunction(crudSrc, "countWritingWordsFromHtml_") + "\nthis.count=countWritingWordsFromHtml_;", countContext);
  log("saved word count excludes rich-text markup", countContext.count("<p>Once <strong>upon</strong> a time.</p><div>Two words</div>") === 6);

  const imageContext = {};
  vm.runInNewContext(
    extractFunction(dataOpsSrc, "_normalizeWritingImageReference_") + "\n" +
    extractFunction(dataOpsSrc, "_writingSectionReferencesImage_") +
    "\nthis.references=_writingSectionReferencesImage_;",
    imageContext
  );
  const imageUrl = "https://example.test/storage/project-images/originals/story.png";
  log("inline manuscript image URL is detected", imageContext.references('<p><img src="' + imageUrl + '" alt=""></p>', ["originals/story.png"], imageUrl));
  log("chapter-header URL is detected", imageContext.references(imageUrl, ["originals/story.png"], imageUrl));
  log("unrelated manuscript text does not block image deletion", !imageContext.references("No image here", ["originals/story.png"], imageUrl));
  log("server-side delete checks Writing references before removing storage", /_assertWritingImageAssetUnused_\(row, safeImageUrl\)\.then/.test(dataOpsSrc));

  console.log("\n" + passed + " passed, " + failed + " failed");
  if (failed) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
