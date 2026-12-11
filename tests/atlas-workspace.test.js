"use strict";

// Atlas workspace: the three-pane tab shell (spec p4 - Map explorer |
// map canvas | Properties/Journey inspector, map visible while
// editing). This suite pins the WIRING ANCHORS: the ATLAS main tab is
// registered everywhere the shell requires (checklist:
// docs/LIFECYCLE_ENGINE_PLAN.md), the shell side panels stay hidden so
// the Atlas panes own the screen, and project changes reload Atlas
// data. UI content pins follow as the workspace binds to real data.

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8").replace(/\r\n/g, "\n");

const indexSrc = read("Index.html");
const clientSrc = read("Client.html");
const elCacheSrc = read("scripts/el-cache.html");
const bindEventsSrc = read("scripts/bind-events.html");
const appStateSrc = read("scripts/app-state.html");
const stylesSrc = read("Styles.html");
const workspaceSrc = read("scripts/atlas-workspace.html");

let passed = 0;
let failed = 0;

function log(name, ok, detail) {
  if (ok) passed++;
  else failed++;
  console.log((ok ? "PASS" : "FAIL") + ": " + name + (detail && !ok ? " -- " + detail : ""));
}

log("ATLAS is a real main tab and the Phase 0 proto link is retired",
  /id="mainTabAtlas" class="main-tab" type="button" data-main-tab="atlas"/.test(indexSrc) &&
  !/atlasProtoLink/.test(indexSrc));

log("the three-pane workspace exists (explorer | canvas | inspector)",
  /id="mainTabContentAtlas"[\s\S]*?id="atlasExplorerPane"[\s\S]*?id="atlasMapStage"[\s\S]*?id="atlasInspectorPane"/.test(indexSrc));

log("tab wiring covers every anchor: whitelist, buttons, content, init hook",
  /\["writing", "lifecycle", "plan", "sce", "workspace", "publishing", "marketing", "codex", "atlas", "chat"\]/.test(clientSrc) &&
  /el\.mainTabCodex, el\.mainTabAtlas, el\.mainTabChat/.test(clientSrc) &&
  /el\.mainTabContentCodex, el\.mainTabContentAtlas, el\.mainTabContentChat/.test(clientSrc) &&
  /if \(safeTab === "atlas" && typeof initAtlasTab === "function"\)/.test(clientSrc));

log("switching project reloads Atlas data (selectProject hook)",
  /if \(activeMainTab === "atlas" && typeof loadAtlasDataForSelectedProject === "function"\)/.test(clientSrc));

log("shell side panels stay hidden on ATLAS (the Atlas panes own the screen)",
  (clientSrc.match(/el\.projectInspectorPanel\.hidden = \(safeTab === [^;]*"atlas"\)/g) || []).length === 2 &&
  /el\.searchPanelContent\.hidden = \(safeTab === [^;]*"atlas"\)/.test(clientSrc));

log("el-cache and bind-events know the tab and its panes",
  /mainTabAtlas: document\.getElementById\("mainTabAtlas"\)/.test(elCacheSrc) &&
  /atlasMapList: document\.getElementById\("atlasMapList"\)/.test(elCacheSrc) &&
  /el\.mainTabCodex, el\.mainTabAtlas, el\.mainTabChat/.test(bindEventsSrc));

log("the workspace module is included exactly once",
  (clientSrc.match(/include\('scripts\/atlas-workspace'\)/g) || []).length === 1);

log("app state has an atlas slice (maps, activeMapId, layers, features, calibration)",
  /atlas: \{/.test(appStateSrc) &&
  /activeMapId: null/.test(appStateSrc) &&
  /selectedFeatureId: null/.test(appStateSrc) &&
  /calibration: null/.test(appStateSrc));

log("the workspace exposes the lazy-entry hooks the shell calls",
  /function initAtlasTab\(\)/.test(workspaceSrc) &&
  /function loadAtlasDataForSelectedProject\(\)/.test(workspaceSrc) &&
  /function renderAtlasWorkspace\(\)/.test(workspaceSrc));

log("map names are set via textContent, never HTML (house XSS rule)",
  /querySelector\("\.atlas-map-name"\)\.textContent = String\(m\.name/.test(workspaceSrc) &&
  !/innerHTML = String\(m\.name/.test(workspaceSrc));

log("workspace layout styles live in Styles.html (three panes, full height)",
  /\.atlas-workspace \{/.test(stylesSrc) &&
  /grid-template-columns: 230px minmax\(0, 1fr\) 300px/.test(stylesSrc) &&
  /\.atlas-map-stage \{/.test(stylesSrc));

log("the shell wires ATLAS without touching any other tab's panel rules",
  /el\.writingInspectorPanel\.hidden = \(safeTab !== "workspace"\)/.test(clientSrc) &&
  /el\.codexTreePanel\.hidden = \(safeTab !== "codex"\)/.test(clientSrc));

log("ATLAS has a focus mode like the WRITING tab (canvas full width)",
  /id="atlasCanvasToolbar"[\s\S]*?id="atlasWorkspaceFocusButton"/.test(indexSrc) &&
  /bindUiOnce\(el\.atlasWorkspaceFocusButton, "atlas-focus-toggle"/.test(bindEventsSrc) &&
  /document\.body\.classList\.toggle\("atlas-focus-mode", next\)/.test(bindEventsSrc) &&
  /"Exit Focus" : "Focus"/.test(bindEventsSrc) &&
  /function atlasOnFocusModeChanged/.test(workspaceSrc));

log("focus mode collapses the shell columns to full screen and resets on leaving the tab",
  /body\.atlas-focus-mode \.sidebar,/.test(stylesSrc) &&
  /body\.atlas-focus-mode \.layout \{\s*grid-template-columns: 1fr;/.test(stylesSrc) &&
  /if \(safeTab !== "atlas"\) \{\s*document\.body\.classList\.remove\("atlas-focus-mode"\);/.test(clientSrc));

log("focus mode KEEPS the Maps and Properties sections (never hides the workspace panes)",
  !/body\.atlas-focus-mode \.atlas-(explorer|inspector|workspace)/.test(stylesSrc));

log("atlas focus collapses the SAME shell columns as the writing focus (full-screen map)",
  /body\.writing-focus-mode \.sidebar,\s*body\.writing-focus-mode \.details \{\s*display: none;/.test(stylesSrc) &&
  /body\.atlas-focus-mode \.sidebar,\s*body\.atlas-focus-mode \.details \{\s*display: none;/.test(stylesSrc));

console.log("");
console.log(passed + " passed, " + failed + " failed");
if (failed) process.exit(1);
