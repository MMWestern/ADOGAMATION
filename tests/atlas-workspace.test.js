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
const canvasSrc = read("scripts/atlas-canvas.html");
const engineSrc = read("scripts/atlas-engine.html");
const editorSrc = read("scripts/atlas-editor.html");
const seriesKnowledgeSrc = read("scripts/series-knowledge.html");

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
  /body\.atlas-focus-mode \.layout \{[^}]*grid-template-columns: minmax\(0, 1fr\) !important;/.test(stylesSrc) &&
  /layout\.style\.gridTemplateColumns = sidebarW/.test(bindEventsSrc) &&
  /if \(safeTab !== "atlas"\) \{\s*document\.body\.classList\.remove\("atlas-focus-mode"\);/.test(clientSrc));

log("leaving the Studio hub also exits Atlas focus mode and resets its button",
  /function atlasExitFocusMode_\(\)[\s\S]*?atlasWorkspaceFocusButton\.textContent = "Focus"/.test(clientSrc) &&
  /document\.body\.dataset\.hubTab = safeTab;\s*if \(safeTab !== "studio"\) atlasExitFocusMode_\(\);\s*if \(activeHubTab === safeTab\) return;/.test(clientSrc));

log("focus mode KEEPS the Maps and Properties sections (never hides the workspace panes)",
  !/body\.atlas-focus-mode \.atlas-(explorer|inspector|workspace)/.test(stylesSrc));

// ---- Phase 1c: the workspace works on real map records ----

log("the canvas mounts real map records on the Phase 0 painting engine",
  /function atlasMountMap_\(record, features, layers\)/.test(canvasSrc) &&
  /atlasCreateMap\("atlasMapCanvas"/.test(canvasSrc) &&
  /atlasStampLayer\(map\)/.test(canvasSrc) &&
  /atlasScaleBar\(map, atlasCalibrationOf\(record\)/.test(canvasSrc));

log("stored features paint through the render stack (landmass/road/river/asset/label)",
  /function atlasPaintFeatures_\(features\)/.test(canvasSrc) &&
  /case "landmass":/.test(canvasSrc) &&
  /atlasRoadGroup\(map, coords/.test(canvasSrc) &&
  /atlasRiverGroup\(map, coords/.test(canvasSrc) &&
  /entry\.stampLayer\.render\(\{\s*stamps: entry\.stamps,\s*labels: entry\.labels/.test(canvasSrc));

const presetSwitchSource = canvasSrc.match(/function atlasApplyStylePreset_\(presetName\) \{[\s\S]*?\n    \}/);
const presetTestCenter = { lat: -245, lng: 510 };
const presetTestMap = {
  center: presetTestCenter,
  zoom: 1.75,
  container: { style: {} },
  getContainer: function () { return this.container; }
};
const presetTestCanvas = {
  record: { style_preset: "natural" },
  presetName: "natural",
  map: presetTestMap,
  features: []
};
const presetTestStage = { className: "" };
let presetPaintCalls = 0;
let presetSelectionCalls = 0;
let applyTestPreset = null;
try {
  applyTestPreset = new Function("atlasCanvas", "ATLAS_STYLE_PRESETS", "el",
    "atlasPaintFeatures_", "atlasEditorRenderSelection_",
    presetSwitchSource[0] + "\nreturn atlasApplyStylePreset_;")(
    presetTestCanvas,
    {
      natural: { styleClass: "atlas-style-natural", sea: "#aabbcc" },
      parchment: { styleClass: "atlas-style-parchment", sea: "#ddcbaa" }
    },
    { atlasMapStage: presetTestStage },
    function () { presetPaintCalls++; },
    function () { presetSelectionCalls++; }
  );
  applyTestPreset("parchment");
} catch (e) {}
log("style presets repaint in place and preserve map zoom, center, and selection",
  !!applyTestPreset && !/atlasMountMap_/.test(presetSwitchSource[0]) &&
  presetTestCanvas.map === presetTestMap && presetTestMap.center === presetTestCenter && presetTestMap.zoom === 1.75 &&
  presetTestCanvas.record.style_preset === "parchment" && presetTestCanvas.presetName === "parchment" &&
  presetTestMap.container.style.background === "#ddcbaa" &&
  presetTestStage.className === "atlas-map-stage atlas-style-parchment" &&
  presetPaintCalls === 1 && presetSelectionCalls === 1);

log("map CRUD is wired end to end (create/rename/duplicate/recoverable delete/restore)",
  /function atlasCreateMapFromForm_\(\)/.test(workspaceSrc) &&
  /function atlasDuplicateMap_\(\)/.test(workspaceSrc) &&
  /function atlasArchiveMap_\(mapId\)/.test(workspaceSrc) &&
  /function atlasRestoreMap_\(mapId\)/.test(workspaceSrc) &&
  /atlasCall_\("deleteAtlasMap", \[id\]\)/.test(workspaceSrc) &&
  /data-atlas-delete-id/.test(workspaceSrc) &&
  /deleted and moved to Archived/.test(workspaceSrc) &&
  /atlasCall_\("restoreAtlasMap", \[mapId\]\)/.test(workspaceSrc));

log("duplicate copies the layer stack and features (a copy is never an empty orphan)",
  /function atlasDuplicateMap_\(\)[\s\S]*?saveAtlasLayer[\s\S]*?saveAtlasFeaturesBulk/.test(workspaceSrc));

log("Atlas maps link to Codex locations and features link to canonical Codex entities",
  /id="atlasMapOwnerLocation"/.test(workspaceSrc) &&
  /owner_location_id: Number\(body\.querySelector\("#atlasMapOwnerLocation"\)\.value\) \|\| null/.test(workspaceSrc) &&
  /owner_location_id: src\.owner_location_id \|\| null/.test(workspaceSrc) &&
  /atlasPopulateCodexEntitySelect_\(ownerLocationEl,[\s\S]*?"location"/.test(workspaceSrc) &&
  /ownerLocationEl\.addEventListener\("change", function \(\) \{[\s\S]*?var ownerId = Number\(ownerLocationEl\.value\) \|\| null;[\s\S]*?record\.owner_location_id = ownerId;[\s\S]*?atlasScheduleMapSave_\(record\)/.test(workspaceSrc) &&
  /id="atlasMapOwnerOpenCodex"/.test(workspaceSrc) &&
  /ownerLocationOpenEl\.addEventListener\("click"[\s\S]*?atlasOpenCodexEntity_\(seriesId, ownerLocationEl\.value\)/.test(workspaceSrc) &&
  /id="atlasFeatureCodexEntity"/.test(workspaceSrc) &&
  /id="atlasFeatureOpenCodex"/.test(workspaceSrc) &&
  /atlasPopulateCodexEntitySelect_\(codexEntityEl,[\s\S]*?f\.codex_entity_id/.test(workspaceSrc) &&
  /f\.codex_entity_id = Number\(codexEntityEl\.value\) \|\| null/.test(workspaceSrc) &&
  /codexEntityOpenEl\.addEventListener\("click"[\s\S]*?atlasOpenCodexEntity_\(featureSeriesId, codexEntityEl\.value\)/.test(workspaceSrc) &&
  /function atlasOpenCodexEntity_\(seriesId, entityId\)[\s\S]*?codexOpenEntityRef_/.test(workspaceSrc) &&
  /loadCodexEntities\(seriesId\)/.test(workspaceSrc) &&
  /atlasBeginCreateMap_\(\)[\s\S]*?atlasSetProjectMode_\(\)/.test(workspaceSrc));

log("Codex entries list Atlas references with jumps back to maps or selected features",
  /id='codexAtlasReferences'/.test(seriesKnowledgeSrc) &&
  /function renderCodexAtlasReferences_\(entityId, seriesId\)/.test(seriesKnowledgeSrc) &&
  /atlasCall_\("listAtlasReferencesForCodexEntity"/.test(seriesKnowledgeSrc) &&
  /atlasOpenMapReference_\(mapId, featureId\)/.test(seriesKnowledgeSrc) &&
  /\.codex-atlas-reference-button/.test(stylesSrc) &&
  /function atlasOpenMapReference_\(mapId, featureId\)/.test(workspaceSrc) &&
  /atlasEditorSelectFeature_\(featureIdNum\)/.test(workspaceSrc));

log("calibration runs through atlas-core (rejects non-positive values, spec 5.2)",
  /atlasCalibrationFromDimensions\(/.test(workspaceSrc) &&
  /atlasCalibrationSchematic\(/.test(workspaceSrc) &&
  /atlasRefreshScale_\(\)/.test(workspaceSrc) &&
  /atlasFormatDistance\(cal\.scale, cal\.unit\)/.test(workspaceSrc));

log("map settings edits autosave debounced through the atlas channel",
  /function fieldChanged\(\)[\s\S]*?atlasScheduleMapSave_\(record\)/.test(workspaceSrc));

log("the vendored Leaflet and atlas modules load before the workspace",
  /vendor\/leaflet-1\.9\.4\/leaflet\.js/.test(indexSrc) &&
  indexSrc.indexOf('vendor/leaflet-1.9.4/leaflet.js') < indexSrc.indexOf("include('Client')") &&
  !/<script src=[^>]*>[^]*?include\('scripts\/atlas-/.test(clientSrc) &&
  /include\('scripts\/atlas-core'\)/.test(clientSrc) &&
  /include\('scripts\/atlas-canvas'\)/.test(clientSrc) &&
  clientSrc.indexOf("include('scripts/atlas-canvas')") < clientSrc.indexOf("include('scripts/atlas-workspace')") &&
  /vendor\/leaflet-1\.9\.4\/leaflet\.css/.test(indexSrc));

log("the terrain matte module loads with Atlas core before its canvas/editor consumers",
  /include\('scripts\/atlas-terrain'\)/.test(clientSrc) &&
  clientSrc.indexOf("include('scripts/atlas-core')") < clientSrc.indexOf("include('scripts/atlas-terrain')") &&
  clientSrc.indexOf("include('scripts/atlas-terrain')") < clientSrc.indexOf("include('scripts/atlas-canvas')"));

// ---- Phase 1d: layer stack + background import ----

log("the explorer lists imported map-data categories instead of an editable layer stack",
  !/id="atlasLayerList"/.test(indexSrc) &&
  !/id="atlasLayerNew"/.test(indexSrc) &&
  /id: "places", label: "Places"/.test(workspaceSrc) &&
  /id: "paths", label: "Paths"/.test(workspaceSrc) &&
  /id: "territories", label: "Territories"/.test(workspaceSrc));

log("selecting an imported object shows its linked Codex image and descriptive details in Properties",
  /atlasRenderWonderdraftCodexDetails_\(/.test(workspaceSrc) &&
  /function atlasPaintWonderdraftCodexDetails_\(host, entity\)/.test(workspaceSrc) &&
  /entity\.image_url/.test(workspaceSrc) &&
  /entity\.summary/.test(workspaceSrc) &&
  /entity\.description \|\| entity\.public_summary/.test(workspaceSrc) &&
  /atlas-codex-detail-card/.test(stylesSrc) &&
  /getCodexEntity/.test(workspaceSrc));

log("drawing and terrain-sculpt controls are retired from the viewer",
  /title="Import a Wonderdraft PNG, JPEG, or WebP image and extracted TXT"/.test(indexSrc) &&
  /id="atlasToolSelect"/.test(indexSrc) &&
  !/id="atlasTool(?:Landmass|Freehand|Lake|Region|Field|Road|River|Stamp|Scatter|Label|Terrain\w+)"/.test(indexSrc) &&
  /function atlasBeginWonderdraftImport_\(mapId\)/.test(read("scripts/atlas-wonderdraft.html")) &&
  /function atlasSaveWonderdraftImport_\(\)/.test(read("scripts/atlas-wonderdraft.html")) &&
  !/id: "terrain", label: "Land Sculpt"/.test(workspaceSrc));

const editorAttachSource = editorSrc.match(/function atlasEditorAttach_\(map\) \{[\s\S]*?\n    \}/);
log("legacy terrain rendering may remain, but no sculpt event handlers are attached",
  !!editorAttachSource && !/mousedown|mousemove|mouseup|atlasTerrain/.test(editorAttachSource[0]) &&
  !/id="atlasToolTerrain\w+"/.test(indexSrc) &&
  /function atlasPaintTerrainLayer_\(layerId, features\)/.test(canvasSrc));

log("legacy terrain mattes are display-only and no longer preview or create strokes",
  !!editorAttachSource && !/atlasTerrainPreviewSegment_|atlasEditorCommitTerrainOperation_/.test(editorAttachSource[0]) &&
  /function atlasTerrainCanvasLayer_\(mapWidth, mapHeight\)/.test(canvasSrc) &&
  /function atlasPaintTerrainLayer_\(layerId, features\)/.test(canvasSrc));

const terrainPreviewSource = canvasSrc.match(/function atlasTerrainBeginLivePreview_\(layerId, params, firstPoint\) \{[\s\S]*?\n    \}/);
log("the sharp vector coastline stays visible while a brush preview is active",
  !!terrainPreviewSource && !/removeLayer\(entry\.terrainCoastLayer\)/.test(terrainPreviewSource[0]) &&
  /function atlasTerrainCancelPreview_\(\)/.test(canvasSrc));

log("layers manage name/type/order/visibility/lock - display only, never the data",
  /function atlasLayerMove_\(layerId, dir\)/.test(workspaceSrc) &&
  /function atlasLayerToggleVisible_\(layerId\)/.test(workspaceSrc) &&
  /function atlasLayerToggleLocked_\(layerId\)/.test(workspaceSrc) &&
  /value="landmass">Landmass/.test(workspaceSrc) &&
  /function atlasRefreshLayerVisibility_\(\)[\s\S]*?entry\.visible = entry\.layer \? entry\.layer\.visible !== false : true/.test(canvasSrc) &&
  (function () {
    const m = canvasSrc.match(/function atlasRefreshLayerVisibility_\(\) \{[\s\S]*?\n    \}/);
    return !!m && !/(delete|\.remove\()/.test(m[0]);
  })());

log("layer zoom-ranges and opacity apply as display toggles on the painters",
  /function atlasApplyLayerZoomRanges_\(\)/.test(canvasSrc) &&
  /zoom_min == null \|\| z >= Number\(l\.zoom_min\)/.test(canvasSrc) &&
  /function atlasSetGroupOpacity_\(group, opacity\)/.test(canvasSrc) &&
  /id="atlasLayerZoomMin"/.test(workspaceSrc) &&
  /id="atlasLayerOpacity"/.test(workspaceSrc) &&
  /opacity: opacity/.test(canvasSrc));

log("deleting a layer goes through the cascading soft delete (restorable)",
  /function atlasLayerDelete_\(layerId\)/.test(workspaceSrc) &&
  /atlasCall_\("deleteAtlasLayer", \[l\.id\]\)/.test(workspaceSrc));

log("the background image is an underlay aligned to the coordinate bounds",
  /function atlasSetBackground_\(url\)/.test(canvasSrc) &&
  /var mapImageUrl = record\.wonderdraft_image_url \|\| record\.background_image_url;[\s\S]*?L\.imageOverlay\(mapImageUrl,/.test(canvasSrc) &&
  /\[\[0, 0\], \[Number\(record\.map_height\) \|\| 800, Number\(record\.map_width\) \|\| 1200\]\]/.test(canvasSrc) &&
  /atlasCall_\("uploadAtlasBackground"/.test(workspaceSrc) &&
  /id="atlasBgFile"/.test(workspaceSrc));

const imageOverlayZoomSource = canvasSrc.match(/function atlasImageOverlayZoomTransform_\(map, bounds, event\) \{[\s\S]*?\n    \}/);
let imageOverlayZoomTransform = null;
try {
  imageOverlayZoomTransform = new Function(
    imageOverlayZoomSource[0] + "\nreturn atlasImageOverlayZoomTransform_;"
  )();
} catch (e) {}
const transformTestMap = {
  _atlasZoomStartZoom: 0,
  _zoom: 1,
  getZoom: function () { return this._zoom; },
  getZoomScale: function (to, from) { return Math.pow(2, to - from); },
  _latLngToNewLayerPoint: function (northWest, zoom, center) { return { x: zoom, y: center.lat }; }
};
const transformTestBounds = { getNorthWest: function () { return { lat: 0, lng: 0 }; } };
const firstOverlayTransform = imageOverlayZoomTransform && imageOverlayZoomTransform(
  transformTestMap, transformTestBounds, { zoom: 2, center: { lat: 3 } });
transformTestMap._zoom = 2;
const secondOverlayTransform = imageOverlayZoomTransform && imageOverlayZoomTransform(
  transformTestMap, transformTestBounds, { zoom: 3, center: { lat: 4 } });
log("raster overlays retain the original zoom transform while wheel input retargets an animation",
  !!firstOverlayTransform && !!secondOverlayTransform &&
  firstOverlayTransform.scale === 4 && secondOverlayTransform.scale === 8 &&
  secondOverlayTransform.offset.x === 3 && secondOverlayTransform.offset.y === 4 &&
  /this\._atlasZoomStartZoom = this\._zoom/.test(engineSrc) &&
  /delete this\._atlasZoomStartZoom/.test(engineSrc) &&
  /atlasUseStableImageOverlayZoom_\(L\.imageOverlay\(mapImageUrl/.test(canvasSrc));

log("Wonderdraft maps use a zero-padding fit bound and a resize-aware minimum zoom",
  /minZoomToBounds: isWonderdraftMap/.test(canvasSrc) &&
  /fitBoundsPadding: isWonderdraftMap \? \[0, 0\] : \[24, 24\]/.test(canvasSrc) &&
  /map\.on\("resize", function \(\) \{ atlasUpdateBoundsMinZoom_\(map\); \}\)/.test(engineSrc));

log("atlas focus collapses the SAME shell columns as the writing focus (full-screen map)",
  /body\.writing-focus-mode \.sidebar,\s*body\.writing-focus-mode \.details \{\s*display: none;/.test(stylesSrc) &&
  /body\.atlas-focus-mode \.sidebar,\s*body\.atlas-focus-mode \.details \{\s*display: none;/.test(stylesSrc));

console.log("");
console.log(passed + " passed, " + failed + " failed");
if (failed) process.exit(1);
