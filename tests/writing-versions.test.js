"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..");
const versionsSrc = fs.readFileSync(path.join(ROOT, "scripts", "writing-versions.html"), "utf8");
const crudSrc = fs.readFileSync(path.join(ROOT, "scripts", "supabase-crud.html"), "utf8");
const migrationSrc = fs.readFileSync(path.join(ROOT, "migrations", "20261221_create_writing_versions.sql"), "utf8");
const upgradeMigrationSrc = fs.readFileSync(path.join(ROOT, "migrations", "20261222_add_manual_writing_version_numbers.sql"), "utf8");
const resetMigrationSrc = fs.readFileSync(path.join(ROOT, "migrations", "20261223_add_writing_version_test_reset.sql"), "utf8");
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

const helperCode = [
  extractFunction(versionsSrc, "writingVersionChapterPayload_"),
  extractFunction(versionsSrc, "writingVersionManuscriptPayload_"),
  extractFunction(versionsSrc, "writingVersionWordCount_"),
  extractFunction(versionsSrc, "writingManualVersionNumber_"),
  extractFunction(versionsSrc, "writingVersionDisplayNumber_"),
  extractFunction(versionsSrc, "refreshWritingWorkspaceVersionBadge_"),
  extractFunction(versionsSrc, "versioningScopeIsLoaded_"),
  extractFunction(versionsSrc, "createWritingVersionRecord_"),
  extractFunction(versionsSrc, "changedWritingSegmentsForVersion_"),
  extractFunction(versionsSrc, "recordAutoWritingVersions_"),
  extractFunction(versionsSrc, "lockWritingVersion_"),
  extractFunction(versionsSrc, "handleWritingVersionsListClick_"),
  extractFunction(versionsSrc, "resetWritingVersionsForTest_"),
  extractFunction(versionsSrc, "mergeNewerChaptersIntoOutline_"),
  extractFunction(versionsSrc, "restoreWritingVersionIntoWorkspace_")
].join("\n\n");

let passed = 0;
let failed = 0;
function log(name, ok) {
  if (ok) passed++;
  else failed++;
  console.log((ok ? "PASS" : "FAIL") + ": " + name);
}

function buildContext(globals) {
  const context = Object.assign({
    countWritingWorkspaceWords: (text) => String(text || "").replace(/<[^>]*>/g, " ").trim().split(/\s+/).filter(Boolean).length,
    cloneWritingWorkspaceValue_: (value, fallback) => JSON.parse(JSON.stringify(value == null ? (fallback == null ? {} : fallback) : value)),
    buildWritingWorkspaceSegmentsFromSections: (segments) => segments.map((segment) => Object.assign({}, segment)),
    buildWritingWorkspaceTextFromSections: (segments) => segments.map((segment) => String(segment.text || "")).join("\n\n"),
    stripWritingWorkspaceMarkdown: (text) => text,
    stripHtmlTags: (text) => String(text || "").replace(/<[^>]*>/g, " "),
    getSelectedProject: () => ({ project_id: 501, rowNumber: 1, title: "The Book" }),
    getWritingWorkspaceCurrentSegment: () => null,
    loadWritingManualVersionHeads_: () => Promise.resolve([]),
    setStatus: () => {},
    setWritingVersionsStatus_: () => {},
    loadWritingVersions_: () => Promise.resolve([]),
    setWritingWorkspaceMeta: () => {},
    refreshWritingWorkspaceSaveState: () => {},
    renderWritingWorkspaceScopeOptions: () => {},
    renderWritingWorkspaceEditor: () => {},
    renderWritingWorkspaceNotes: () => {},
    renderWritingWorkspaceFixes: () => {},
    renderWritingChapterList: () => {},
    renderPlanOutline: () => {},
    refreshWorkspaceTabDisabledState: () => {},
    syncSegmentTitleToOutline: () => {},
    snapshotOutlineChapterStates: () => {},
    appState: {
      _outlineLoadState: { "501": "loaded" },
      _syntheticOutlineFor: "",
      writingWorkspace: {
        projectEpoch: 0,
        loadedProjectId: "501",
        writingDataLoaded: true,
        projectRow: 1,
        scope: "ch1",
        segments: [],
        outline: { acts: [] },
        chapterNotes: {},
        chapterFixes: {},
        chapterHeaderImages: {},
        bookSettings: {},
        versionHistory: {}
      }
    },
    el: { writingVersionsModal: null },
    callAppsScriptJson: () => Promise.resolve({ ok: true }),
    captureWritingWorkspaceSavePayload: () => null,
    saveWritingWorkspaceDraft: () => Promise.resolve({ ok: true }),
    flushCurrentWorkspaceEdits: () => {},
    saveManager: { cancelAutosave: () => {} },
    window: { prompt: () => "Checkpoint", confirm: () => true },
    WRITING_AUTO_VERSION_LIMIT: 20,
    formatWordCount: (count) => String(count),
    escapeHtml: (value) => String(value).replace(/[&<>"']/g, "")
  }, globals || {});
  vm.runInNewContext(helperCode + "\nthis.api={writingVersionChapterPayload_,writingVersionManuscriptPayload_,writingVersionWordCount_,writingVersionDisplayNumber_,refreshWritingWorkspaceVersionBadge_,versioningScopeIsLoaded_,changedWritingSegmentsForVersion_,recordAutoWritingVersions_,lockWritingVersion_,handleWritingVersionsListClick_,resetWritingVersionsForTest_,mergeNewerChaptersIntoOutline_,restoreWritingVersionIntoWorkspace_};", context);
  return context;
}

async function main() {
  console.log("== Writing version payloads and auto history ==");
  let context = buildContext();
  const chapter = context.api.writingVersionChapterPayload_({ key: "ch1", title: "The Door", text: "<p>Open it.</p>", sortOrder: 2 });
  log("chapter snapshot has stable identity, title, rich text, order, and word count",
    chapter.key === "ch1" && chapter.title === "The Door" && chapter.text === "<p>Open it.</p>" && chapter.sortOrder === 2 && chapter.wordCount === 2);

  const manuscriptPayload = context.api.writingVersionManuscriptPayload_({
    projectTitle: "The Book",
    segments: [chapter],
    outline: { acts: [] },
    chapterNotes: { ch1: "Remember the key." },
    chapterFixes: { ch1: "Check the timeline." },
    chapterHeaderImages: { __default__: "https://img.test/cover.png" },
    bookSettings: { trim: "6x9" }
  });
  log("manuscript snapshot includes text, outline, notes, fixes, headers, and book settings",
    manuscriptPayload.segments.length === 1 && manuscriptPayload.outline.acts.length === 0 &&
    manuscriptPayload.chapterNotes.ch1 === "Remember the key." && manuscriptPayload.chapterFixes.ch1 === "Check the timeline." &&
    manuscriptPayload.chapterHeaderImages.__default__ && manuscriptPayload.bookSettings.trim === "6x9");

  const payload = {
    projectId: "501",
    projectTitle: "The Book",
    workspaceLoaded: true,
    outlineLoaded: true,
    notesLoaded: true,
    fixesLoaded: true,
    headersLoaded: true,
    bookSettingsLoaded: true,
    savedSnapshot: JSON.stringify([{ key: "ch1", title: "Old title", text: "same body", sortOrder: 0 }]),
    segments: [
      { key: "ch1", title: "New title", text: "same body", sortOrder: 0 },
      { key: "ch2", title: "New chapter", text: "<p>Fresh</p>", sortOrder: 1 }
    ],
    outline: { acts: [] },
    chapterNotes: {}, chapterFixes: {}, chapterHeaderImages: {}, bookSettings: {}
  };
  const changed = context.api.changedWritingSegmentsForVersion_(payload);
  log("auto history catches title-only changes and new chapters, not order-only changes",
    changed.length === 2 && changed[0].key === "ch1" && changed[1].key === "ch2");

  const versionCalls = [];
  context = buildContext({
    callAppsScriptJson: (method, args) => {
      versionCalls.push({ method, args });
      return Promise.resolve({ ok: true, version: { id: versionCalls.length } });
    }
  });
  const errors = await context.api.recordAutoWritingVersions_(payload, { draft: { ok: true } }, { fullSaveSucceeded: true, wrote: true });
  log("successful saves create chapter autosaves and one full-manuscript autosave",
    !errors.length && versionCalls.filter((call) => call.method === "createWritingVersionJsonFromClient" && call.args[1] === "chapter").length === 2 &&
    versionCalls.filter((call) => call.method === "createWritingVersionJsonFromClient" && call.args[1] === "manuscript").length === 1);
  log("auto versions are unlocked and use the configured retention limit",
    versionCalls.every((call) => call.args[3] === "" && call.args[4] === "auto" && call.args[7] === 20));
  log("visible chapter version labels use manual checkpoints, not hidden auto revision numbers",
    context.api.writingVersionDisplayNumber_({ is_locked: true, manual_version_number: 2, version_number: 18 }) === "v2" &&
    context.api.writingVersionDisplayNumber_({ is_locked: false, manual_version_number: null, version_number: 19 }) === "Auto snapshot");

  const badge = { textContent: "" };
  const lockButton = { textContent: "", disabled: false };
  context = buildContext({
    appState: { writingWorkspace: {
      scope: "ch1",
      projectEpoch: 0,
      segments: [{ key: "ch1", title: "The Door", sortOrder: 0 }],
      manualVersionHeads: { "501:chapter:ch1": 1 }
    } },
    el: { writingWorkspaceVersionBadge: badge, writingWorkspaceLockChapterButton: lockButton }
  });
  context.api.refreshWritingWorkspaceVersionBadge_();
  log("chapter header shows the active working version after a manual lock",
    badge.textContent === "WORKING V2" && lockButton.textContent === "Lock Ch. 1 · V2");

  context = buildContext({
    callAppsScriptJson: () => Promise.reject(new Error("version RPC unavailable"))
  });
  const versionErrors = await context.api.recordAutoWritingVersions_(payload, { draft: { ok: true } }, { fullSaveSucceeded: true, wrote: true });
  log("version RPC failures are reported without rejecting the save pipeline", versionErrors.length === 3);

  let lockedSavePayload = null;
  let lockedVersionArgs = null;
  context = buildContext({
    appState: {
      _outlineLoadState: { "501": "loaded" },
      _syntheticOutlineFor: "",
      writingWorkspace: {
        projectEpoch: 0, loadedProjectId: "501", writingDataLoaded: true, projectRow: 1,
        scope: "ch1", segments: [{ key: "ch1", title: "The Door", text: "<p>Open it.</p>", sortOrder: 0 }],
        outline: { acts: [] }, chapterNotes: {}, chapterFixes: {}, chapterHeaderImages: {}, bookSettings: {}, versionHistory: {}
      }
    },
    getWritingWorkspaceCurrentSegment: () => ({ key: "ch1", title: "The Door", text: "<p>Open it.</p>", sortOrder: 0 }),
    captureWritingWorkspaceSavePayload: (options) => {
      lockedSavePayload = options;
      return Object.assign({}, payload, { scope: "ch1", suppressAutoVersion: !!options.suppressAutoVersion });
    },
    saveWritingWorkspaceDraft: (savePayload) => {
      lockedSavePayload = savePayload;
      return Promise.resolve({ ok: true, outcomes: [{ name: "draft", ok: true }] });
    },
    callAppsScriptJson: (method, args) => {
      if (method === "createWritingVersionJsonFromClient") lockedVersionArgs = args;
      return Promise.resolve({ ok: true, version: { id: 77, version_number: 4, manual_version_number: 1 } });
    },
    window: { prompt: () => "Before the reveal", confirm: () => true },
    setStatus: () => {}
  });
  const lockedVersion = await context.api.lockWritingVersion_("chapter");
  log("manual chapter lock saves first, then creates a named locked version",
    lockedVersion && lockedVersion.id === 77 && lockedSavePayload.suppressAutoVersion && lockedVersionArgs &&
    lockedVersionArgs[1] === "chapter" && lockedVersionArgs[2] === "ch1" && lockedVersionArgs[3] === "Before the reveal" && lockedVersionArgs[4] === "manual");

  let deleteArgs = null;
  const lockedRow = {
    id: 88,
    project_id: 501,
    scope: "chapter",
    section_key: "ch1",
    version_number: 14,
    manual_version_number: 2,
    label: "Before — the ‘strange’ name",
    kind: "manual",
    is_locked: true,
    payload: { chapter: { title: "The Door" } }
  };
  context = buildContext({
    appState: { writingWorkspace: { versionHistory: { scope: "chapter", versions: [lockedRow] } } },
    getSelectedProject: () => ({ project_id: 501, title: "The Book" }),
    window: { prompt: () => "The Door", confirm: () => true },
    callAppsScriptJson: (method, args) => {
      if (method === "deleteWritingVersionJsonFromClient") deleteArgs = args;
      return Promise.resolve({ ok: true });
    }
  });
  const fakeButton = {
    getAttribute: (name) => name === "data-writing-version-id" ? "88" : (name === "data-writing-version-action" ? "delete" : "")
  };
  await context.api.handleWritingVersionsListClick_({ target: { closest: () => fakeButton } });
  await new Promise((resolve) => setTimeout(resolve, 0));
  log("locked chapter deletion confirms by chapter title, not hard-to-type version label",
    deleteArgs && deleteArgs[0] === 88 && deleteArgs[1] === "The Door");

  console.log("\n== restore and retention rules ==");
  context = buildContext();
  const mergedOutline = context.api.mergeNewerChaptersIntoOutline_(
    { acts: [{ id: "act-1", title: "Act I", sortOrder: 0, children: [{ id: "ch1", type: "chapter", title: "Old chapter", children: [] }] }] },
    { acts: [{ id: "act-1", title: "Act I", sortOrder: 0, children: [
      { id: "ch1", type: "chapter", title: "Current chapter", children: [] },
      { id: "ch2", type: "chapter", title: "New chapter", children: [] }
    ] }] },
    ["ch2"]
  );
  log("manuscript restore preserves newer chapter nodes without duplicating old ones",
    mergedOutline.acts[0].children.length === 2 && mergedOutline.acts[0].children[0].id === "ch1" && mergedOutline.acts[0].children[1].id === "ch2");

  const restoreState = {
    project_id: 501,
    rowNumber: 1,
    title: "The Book"
  };
  context = buildContext({
    getSelectedProject: () => restoreState,
    appState: {
      _outlineLoadState: { "501": "loaded" },
      _syntheticOutlineFor: "",
      writingWorkspace: {
        projectEpoch: 0,
        loadedProjectId: "501",
        writingDataLoaded: true,
        projectRow: 1,
        scope: "ch1",
        segments: [
          { key: "ch1", title: "Current title", text: "current body", sortOrder: 0 },
          { key: "ch2", title: "New chapter", text: "new body", sortOrder: 1 }
        ],
        outline: { acts: [{ id: "act-1", title: "Act I", sortOrder: 0, children: [
          { id: "ch1", type: "chapter", title: "Current title", children: [] },
          { id: "ch2", type: "chapter", title: "New chapter", children: [] }
        ] }] },
        chapterNotes: { ch1: "current note", ch2: "new note" },
        chapterFixes: { ch1: "current fix", ch2: "new fix" },
        chapterHeaderImages: { __default__: "https://img.test/current.png", ch2: "https://img.test/new.png" },
        bookSettings: { trim: "5x8" },
        savedChapterNotes: { ch1: "current note", ch2: "new note" },
        savedChapterFixes: { ch1: "current fix", ch2: "new fix" },
        savedChapterHeaderImages: { __default__: "https://img.test/current.png", ch2: "https://img.test/new.png" },
        savedBookSettings: { trim: "5x8" },
        versionHistory: { sectionKey: "ch1" }
      }
    }
  });
  const retained = context.api.restoreWritingVersionIntoWorkspace_({
    project_id: 501,
    scope: "manuscript",
    payload: {
      segments: [{ key: "ch1", title: "Earlier title", text: "earlier body", sortOrder: 0 }],
      outline: { acts: [{ id: "act-1", title: "Act I", sortOrder: 0, children: [{ id: "ch1", type: "chapter", title: "Earlier title", children: [] }] }] },
      chapterNotes: { ch1: "earlier note" },
      chapterFixes: { ch1: "earlier fix" },
      chapterHeaderImages: { __default__: "https://img.test/earlier.png" },
      bookSettings: { trim: "6x9" }
    }
  });
  const restored = context.appState.writingWorkspace;
  log("manuscript restore overwrites old chapters but keeps and reports newer chapters",
    retained === 1 && restored.segments.some((segment) => segment.key === "ch1" && segment.text === "earlier body") &&
    restored.segments.some((segment) => segment.key === "ch2" && segment.text === "new body"));
  log("manuscript restore preserves newer chapter notes and restores the old chapter notes",
    restored.chapterNotes.ch1 === "earlier note" && restored.chapterNotes.ch2 === "new note");
  log("manuscript restore carries outline, header image, and book settings",
    restored.outline.acts[0].children.some((chapterNode) => chapterNode.id === "ch2") &&
    restored.chapterHeaderImages.__default__ === "https://img.test/earlier.png" && restored.bookSettings.trim === "6x9");

  console.log("\n== migration and UI integration ==");
  log("revision numbers are unique per project/scope/chapter and payloads are immutable JSON",
    /UNIQUE \(project_id, scope, section_key, version_number\)/.test(migrationSrc) && /payload JSONB NOT NULL/.test(migrationSrc));
  log("manual versions are locked and excluded from auto pruning",
    /safe_kind = 'manual'/.test(migrationSrc) && /kind = 'auto'[\s\S]*?is_locked = FALSE[\s\S]*?row_rank > safe_limit/.test(migrationSrc));
  log("visible manual V numbers are separate from automatic revision numbers and never reused",
    /manual_version_number INTEGER/.test(migrationSrc) &&
    /MAX\(manual_version_number\), 0\) \+ 1/.test(migrationSrc) &&
    /manual_version_number IS NOT NULL/.test(migrationSrc));
  log("upgrade migration safely adds and backfills manual numbering for an already-created table",
    /ADD COLUMN IF NOT EXISTS manual_version_number/.test(upgradeMigrationSrc) &&
    /ROW_NUMBER\(\) OVER/.test(upgradeMigrationSrc) &&
    /CREATE OR REPLACE FUNCTION create_writing_version/.test(upgradeMigrationSrc) &&
    /DROP FUNCTION IF EXISTS public\.delete_writing_version\(BIGINT, BOOLEAN\)/.test(upgradeMigrationSrc) &&
    /p_confirmation_name TEXT/.test(upgradeMigrationSrc));
  log("test reset RPC requires RESET and only hard-clears the selected scope",
    /CREATE OR REPLACE FUNCTION public\.reset_writing_versions_for_test/.test(upgradeMigrationSrc) &&
    /p_confirmation IS DISTINCT FROM 'RESET'/.test(upgradeMigrationSrc) &&
    /DELETE FROM public\.writing_versions[\s\S]*?AND scope = p_scope[\s\S]*?AND section_key = safe_section_key/.test(upgradeMigrationSrc));
  log("standalone reset migration refreshes PostgREST for databases that already ran the upgrade",
    /CREATE OR REPLACE FUNCTION public\.reset_writing_versions_for_test/.test(resetMigrationSrc) &&
    /NOTIFY pgrst, 'reload schema'/.test(resetMigrationSrc));
  log("soft deletion never reuses a version number and requires confirmation for a locked version",
    /SET deleted_at = NOW\(\)/.test(migrationSrc) && /target_version\.is_locked[\s\S]*?p_confirmation_name/.test(migrationSrc));
  log("Writing exposes chapter locks, manuscript locks, and a Versions panel",
    indexSrc.includes('id="writingWorkspaceLockChapterButton"') && indexSrc.includes('id="writingWorkspaceLockManuscriptButton"') &&
    indexSrc.includes('id="writingVersionsModal"') && bindSrc.includes('lockWritingVersion_("chapter")') && bindSrc.includes('lockWritingVersion_("manuscript")'));
  log("chapter lock block and Writing chapter header show the current working version",
    indexSrc.includes('id="writingWorkspaceVersionBadge"') && /"Lock Ch\. " \+ chapterNumber/.test(versionsSrc) && /"WORKING V" \+ \(Number\(head\) \+ 1\)/.test(versionsSrc));
  log("the editor header places the chapter name after its working version",
    indexSrc.indexOf('id="writingWorkspaceChapterNumber"') < indexSrc.indexOf('id="writingWorkspaceVersionBadge"') &&
    indexSrc.indexOf('id="writingWorkspaceVersionBadge"') < indexSrc.indexOf('id="writingWorkspaceChapterTitle"'));

  let resetArgs = null;
  let resetNotice = "";
  context = buildContext({
    appState: { writingWorkspace: {
      versionHistory: { scope: "chapter", sectionKey: "ch1" },
      segments: [{ key: "ch1", title: "The Door", text: "current body" }],
      manualVersionHeads: { "501:chapter:ch1": 3 },
      versionHeadRequestKey: "",
      versionHeadRequestSerial: 0
    } },
    window: { confirm: () => true, prompt: () => "RESET" },
    callAppsScriptJson: (method, args) => {
      if (method === "resetWritingVersionsForTestJsonFromClient") resetArgs = args;
      return Promise.resolve({ ok: true, deleted_count: 7 });
    },
    loadWritingVersions_: () => Promise.resolve([]),
    refreshWritingWorkspaceVersionBadge_: () => {},
    setStatus: (message) => { resetNotice = message; }
  });
  await context.api.resetWritingVersionsForTest_();
  log("test reset targets only the selected chapter scope and leaves chapter content alone",
    resetArgs && resetArgs[1] === "chapter" && resetArgs[2] === "ch1" && resetArgs[3] === "RESET" &&
    context.appState.writingWorkspace.segments[0].text === "current body");

  console.log("\n" + passed + " passed, " + failed + " failed");
  if (failed) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
