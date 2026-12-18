"use strict";

// Atlas editor: tools, selection, vertex editing and the undo/redo
// record stack. Pins guard the Phase 2 editing contract: every
// mutation is a reversible {before, after} history record with a
// revision-checked save, selection hits the STORED geometry (the
// painted world stays non-interactive), and edits change control
// points only - the derived coastline is never the source of truth.

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8").replace(/\r\n/g, "\n");

const coreSrc = read("scripts/atlas-core.html");
const assetsSrc = read("scripts/atlas-assets.html");
const renderSrc = read("scripts/atlas-render.html");
const historySrc = read("scripts/atlas-history.html");
const editorSrc = read("scripts/atlas-editor.html");
const workspaceSrc = read("scripts/atlas-workspace.html");
const canvasSrc = read("scripts/atlas-canvas.html");
const crudSrc = read("scripts/supabase-atlas.html");
const clientSrc = read("Client.html");
const indexSrc = read("Index.html");
const stylesSrc = read("Styles.html");

let passed = 0;
let failed = 0;

function log(name, ok, detail) {
  if (ok) passed++;
  else failed++;
  console.log((ok ? "PASS" : "FAIL") + ": " + name + (detail && !ok ? " -- " + detail : ""));
}

// ---- behavioral: the history stack (pure module, stubbed replay) ----

function loadHistory(applyImpl) {
  const state = { buttonsRefreshed: 0 };
  const load = new Function(
    "atlasHistoryApply_", "atlasRefreshHistoryButtons_",
    historySrc + "\nreturn { atlasHistory: atlasHistory, atlasHistoryPush_: atlasHistoryPush_," +
      " atlasUndo_: atlasUndo_, atlasRedo_: atlasRedo_ };"
  );
  const api = load(applyImpl, function () { state.buttonsRefreshed++; });
  return { api, state };
}

async function behavioralPins() {
  {
    const applied = [];
    const env = loadHistory(function (target, id) {
      applied.push({ target: target, id: id });
      return Promise.resolve();
    });
    env.api.atlasHistoryPush_({ label: "a", featureId: 1, before: null, after: { v: 1 } });
    env.api.atlasHistoryPush_({ label: "b", featureId: 2, before: { v: 2 }, after: null });
    log("push keeps a record stack and clears redo (SCE shape)",
      env.api.atlasHistory.undo.length === 2 &&
      env.api.atlasHistory.redo.length === 0 &&
      env.state.buttonsRefreshed === 2);

    await env.api.atlasUndo_();
    log("undo applies the record's BEFORE state and parks it for redo",
      applied.length === 1 && applied[0].target && applied[0].target.v === 2 && applied[0].id === 2 &&
      env.api.atlasHistory.undo.length === 1 && env.api.atlasHistory.redo.length === 1);

    await env.api.atlasRedo_();
    log("redo applies the record's AFTER state and parks it back for undo",
      applied.length === 2 && applied[1].target === null && applied[1].id === 2 &&
      env.api.atlasHistory.undo.length === 2 && env.api.atlasHistory.redo.length === 0);
  }

  {
    const env = loadHistory(function () { return Promise.resolve(); });
    for (let i = 0; i < 60; i++) {
      env.api.atlasHistoryPush_({ label: "op" + i, featureId: i, before: null, after: { v: i } });
    }
    log("the stack is capped at 50 records (oldest dropped first)",
      env.api.atlasHistory.undo.length === 50 &&
      env.api.atlasHistory.undo[0].featureId === 10);
  }

  {
    let failNext = true;
    const env = loadHistory(function () {
      if (failNext) { failNext = false; return Promise.reject(new Error("save failed")); }
      return Promise.resolve();
    });
    env.api.atlasHistoryPush_({ label: "x", featureId: 7, before: { v: 1 }, after: { v: 2 } });
    await env.api.atlasUndo_().catch(function () {});
    log("a failed replay puts the record back - history never swallows work",
      env.api.atlasHistory.undo.length === 1 &&
      env.api.atlasHistory.undo[0].featureId === 7 &&
      env.api.atlasHistory.busy === false);
  }

  {
    let release = null;
    const env = loadHistory(function () {
      return new Promise(function (r) { release = r; });
    });
    env.api.atlasHistoryPush_({ label: "x", featureId: 1, before: null, after: {} });
    env.api.atlasHistoryPush_({ label: "y", featureId: 2, before: null, after: {} });
    const first = env.api.atlasUndo_();
    const second = env.api.atlasUndo_();
    if (release) release();
    const results = await Promise.all([first, second]);
    log("replay is single-flight (a second undo is ignored while one runs)",
      results[0] === true && results[1] === false &&
      env.api.atlasHistory.undo.length === 1);
  }
}

// ---- behavioral: rivers end where they meet ----
// (the tools compile against the pure core/render stack; the editor
// only needs atlasWorkspace/atlasCanvas/el as free names)

function loadRiverEnv(features) {
  const world = { features: features, selectedLayerId: null };
  const load = new Function(
    "atlasWorkspace", "atlasCanvas", "el",
    coreSrc + "\n" + assetsSrc + "\n" + renderSrc + "\n" + editorSrc +
    "\nreturn { atlasEditorRiverEndAt_: atlasEditorRiverEndAt_," +
    " atlasEditorNearestPathPoint_: atlasEditorNearestPathPoint_," +
    " atlasEditorNearestControlSegmentIndex_: atlasEditorNearestControlSegmentIndex_ };"
  );
  return load(world, { map: null, record: null }, {});
}

function loadPointEditEnv(feature) {
  const world = { features: feature ? [feature] : [], selectedLayerId: null };
  const history = [];
  const calls = [];
  const statuses = [];
  const rafQueue = [];
  const map = {
    latLngToContainerPoint: function (latlng) { return { x: latlng.lng, y: latlng.lat }; }
  };
  const load = new Function(
    "atlasWorkspace", "atlasCanvas", "el", "atlasCall_", "atlasHistoryPush_",
    "atlasPaintFeatures_", "atlasSetStatus_", "atlasCalibrationOf", "requestAnimationFrame", "L",
    coreSrc + "\n" + assetsSrc + "\n" + renderSrc + "\n" + editorSrc +
    "\nreturn { atlasEditor: atlasEditor, atlasEditorInsertVertexAt_: atlasEditorInsertVertexAt_," +
    " atlasEditorDeleteVertex_: atlasEditorDeleteVertex_," +
    " atlasEditorSuppressNextClick_: atlasEditorSuppressNextClick_," +
    " atlasEditorShouldSelectMapClick_: atlasEditorShouldSelectMapClick_," +
    " atlasEditorShouldPlaceLabel_: atlasEditorShouldPlaceLabel_," +
    " atlasEditorCommitLabel_: atlasEditorCommitLabel_," +
    " atlasEditorCommitDrawing_: atlasEditorCommitDrawing_ };"
  );
  const api = load(world, { map: map, record: { id: 77, style_preset: "natural" } }, {},
    function (method, args) {
      calls.push({ method: method, payload: args && args[0] });
      if (method === "saveAtlasFeature") {
        const row = JSON.parse(args[0]);
        row.id = row.id || 99;
        row.revision = (row.revision || 0) + 1;
        return Promise.resolve({ feature: row });
      }
      return Promise.resolve({});
    },
    function (record) { history.push(record); },
    function () {},
    function (message) { statuses.push(message); },
    function () { return { scale: null, unit: "map" }; },
    function (callback) { rafQueue.push(callback); },
    { latLng: function (lat, lng) { return { lat: lat, lng: lng }; } });
  return { api: api, world: world, history: history, calls: calls, statuses: statuses, rafQueue: rafQueue };
}

function riverEndPins() {
  const river = {
    id: 1, feature_type: "river",
    geometry: { schemaVersion: 1, type: "LineString", coordinates: [[0, 50], [500, 50]], params: { closed: false } }
  };
  const landmass = {
    id: 2, feature_type: "landmass",
    geometry: {
      schemaVersion: 1, type: "Polygon",
      coordinates: [[0, 0], [100, 0], [100, 100], [0, 100]],
      params: { segments: 1, tension: 0, closed: true }
    }
  };

  const a = loadRiverEnv([river]);
  const hitA = a.atlasEditorRiverEndAt_({ x: 100, y: 0 }, { x: 100, y: 100 });
  log("a river ends where it meets another river (cut at the crossing)",
    !!hitA && Math.abs(hitA.x - 100) < 1e-6 && Math.abs(hitA.y - 50) < 1e-6,
    JSON.stringify(hitA));

  const b = loadRiverEnv([landmass]);
  const hitB = b.atlasEditorRiverEndAt_({ x: 50, y: 50 }, { x: 150, y: 50 });
  log("a river ends where it reaches the shoreline (cut at the coast)",
    !!hitB && Math.abs(hitB.x - 100) < 1e-6 && Math.abs(hitB.y - 50) < 1e-6,
    JSON.stringify(hitB));

  log("an unconnected segment keeps drawing (no phantom meetings)",
    a.atlasEditorRiverEndAt_({ x: 100, y: -200 }, { x: 100, y: -100 }) === null &&
    b.atlasEditorRiverEndAt_({ x: 300, y: 300 }, { x: 400, y: 300 }) === null);

  log("drawing FROM a confluence does not end the river on the spot",
    a.atlasEditorRiverEndAt_({ x: 100, y: 50 }, { x: 100, y: 200 }) === null);

  const editor = loadRiverEnv([]);
  const nearest = editor.atlasEditorNearestPathPoint_({ x: 15, y: 2 }, [
    { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }
  ]);
  log("point insertion snaps to the nearest drawn curve position and its control span",
    nearest.distance === 2 && nearest.point.x === 15 &&
    editor.atlasEditorNearestControlSegmentIndex_(nearest.point,
      [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }]) === 1,
    JSON.stringify(nearest));
}

async function pointEditPins() {
  const feature = {
    id: 44, feature_type: "river", name: "Test river", style: {}, revision: 1,
    geometry: { schemaVersion: 1, type: "LineString", coordinates: [[0, 0], [100, 0], [200, 0]], params: { segments: 8, tension: 0.5, roughness: 0 } }
  };
  const env = loadPointEditEnv(feature);
  env.api.atlasEditor.selectedFeatureId = 44;
  const inserted = env.api.atlasEditorInsertVertexAt_({ x: 150, y: 1 });
  await Promise.resolve();
  log("double-click insertion adds one stored point on the nearest river span",
    inserted && env.world.features[0].geometry.coordinates.length === 4 &&
    env.world.features[0].geometry.coordinates[2][0] === 150 &&
    env.history.length === 1 && env.history[0].label === "Add vertex",
    JSON.stringify(env.world.features[0].geometry.coordinates));

  const removed = env.api.atlasEditorDeleteVertex_();
  await Promise.resolve();
  log("Delete removes the selected vertex, saves once, and records undoable history",
    removed && env.world.features[0].geometry.coordinates.length === 3 &&
    env.history.length === 2 && env.history[1].label === "Remove vertex" &&
    env.calls.filter(function (c) { return c.method === "saveAtlasFeature"; }).length === 2);

  const minEnv = loadPointEditEnv({
    id: 45, feature_type: "river", style: {},
    geometry: { schemaVersion: 1, type: "LineString", coordinates: [[0, 0], [100, 0]], params: {} }
  });
  minEnv.api.atlasEditor.selectedFeatureId = 45;
  minEnv.api.atlasEditor.selectedVertexIndex = 0;
  minEnv.api.atlasEditorDeleteVertex_();
  log("a path cannot lose its last two points or accidentally delete the feature",
    minEnv.world.features[0].geometry.coordinates.length === 2 &&
    minEnv.calls.length === 0 && minEnv.statuses.length === 1);

  env.api.atlasEditorSuppressNextClick_();
  const ignoredReleaseClick = !env.api.atlasEditorShouldSelectMapClick_();
  const nextIntentionalClick = env.api.atlasEditorShouldSelectMapClick_();
  log("releasing a dragged vertex consumes its click without changing feature selection",
    ignoredReleaseClick && nextIntentionalClick && env.rafQueue.length === 1);
}

async function labelPins() {
  const env = loadPointEditEnv(null);
  env.api.atlasEditorCommitLabel_({ x: 42, y: 17 });
  await Promise.resolve();
  const saved = env.calls.filter(function (c) { return c.method === "saveAtlasFeature"; })[0];
  const feature = saved && JSON.parse(saved.payload);
  log("placing a label saves a single point feature with editable label defaults",
    !!feature && feature.map_id === 77 && feature.feature_type === "label" &&
    feature.name === "Label 1" && feature.label.text === "Label 1" &&
    feature.label.size === "place" && feature.label.rotate === 0 &&
    feature.geometry.type === "Point" && JSON.stringify(feature.geometry.coordinates) === "[[42,17]]" &&
    env.history.length === 1 && env.history[0].label === "Draw label");
  log("label placement ignores the second click of a double-click",
    env.api.atlasEditorShouldPlaceLabel_({ originalEvent: { detail: 1 } }) &&
    !env.api.atlasEditorShouldPlaceLabel_({ originalEvent: { detail: 2 } }) &&
    env.api.atlasEditorShouldPlaceLabel_({}));
}

async function fieldPins() {
  const env = loadPointEditEnv(null);
  env.api.atlasEditor.tool = "field";
  env.api.atlasEditor.drawing = [{ x: 10, y: 20 }, { x: 80, y: 18 }, { x: 72, y: 65 }];
  env.api.atlasEditorCommitDrawing_();
  await Promise.resolve();
  const saved = env.calls.filter(function (c) { return c.method === "saveAtlasFeature"; })[0];
  const feature = saved && JSON.parse(saved.payload);
  log("Field tool commits a named polygon using the existing field painter",
    !!feature && feature.feature_type === "field" && feature.name === "Field 1" &&
    feature.geometry.type === "Polygon" && feature.geometry.params.closed === true &&
    JSON.stringify(feature.geometry.coordinates) === "[[10,20],[80,18],[72,65]]" &&
    env.history.length === 1 && env.history[0].label === "Draw field");
}

function sourcePins() {
  log("selection hit-tests the stored geometry (the painted world stays non-interactive)",
    /function atlasEditorHitTest_\(at\)/.test(editorSrc) &&
    /atlasPointInRing\(at, pts\)/.test(editorSrc) &&
    /function atlasEditorDistanceToPath_\(at, pts\)/.test(editorSrc) &&
    !/interactive: true/.test(editorSrc));

  log("feature categories scope selection and creation while visibility eyes only hide their group",
    /id: "water", label: "Water", types: \["river", "lake"\]/.test(workspaceSrc) &&
    /id: "symbols", label: "Symbols", types: \["asset", "scatter"\]/.test(workspaceSrc) &&
    /id: "regions", label: "Regions", types: \["region", "field"\], tools: \["select", "region", "field"\]/.test(workspaceSrc) &&
    /id: "labels", label: "Labels", types: \["label"\], tools: \["select", "label"\]/.test(workspaceSrc) &&
    /if \(!atlasEditorFeatureAllowedInCategory_\(f\)\) continue;/.test(editorSrc) &&
    /atlasFeatureCategoryIsVisible_\(f\.feature_type\)/.test(canvasSrc) &&
    /function atlasSetFeatureCategory_\(id, fromTool\)/.test(workspaceSrc));

  log("Project is a separate left-nav mode for map settings, not feature editing",
    /id="atlasProjectTab"/.test(indexSrc) &&
    /function atlasSetProjectMode_\(\)/.test(workspaceSrc) &&
    /leftSelectionMode: "project"/.test(workspaceSrc) &&
    /atlasWorkspace\.leftSelectionMode !== "project"/.test(editorSrc));

  log("Project owns map settings; category inspectors show only feature or saved-layer properties",
    /if \(atlasWorkspace\.leftSelectionMode === "project"\)[\s\S]*?renderAtlasMapForm_\(atlasWorkspace\.activeMap, false, false, false\)/.test(workspaceSrc) &&
    /function atlasFeatureCategoryHasMapSettings_\(category\)/.test(workspaceSrc) &&
    /if \(selectedFeature\) \{[\s\S]*?renderAtlasFeatureSection_\(\)/.test(workspaceSrc) &&
    /Map settings are in Project/.test(workspaceSrc) &&
    !/atlasInspectorMapSettings/.test(indexSrc) &&
    /data-atlas-property-category="water"/.test(workspaceSrc) &&
    /data-atlas-property-category="land"/.test(workspaceSrc) &&
    /data-atlas-property-category="overlay"/.test(workspaceSrc) &&
    /function atlasFilterMapPropertySections_\(\)/.test(workspaceSrc));

  const explorerMarkup = indexSrc.match(/<aside id="atlasExplorerPane"[\s\S]*?<\/aside>/);
  log("the asset library is rendered in right Properties alongside Symbols properties",
    !!explorerMarkup && !/atlasSymbolLibrary/.test(explorerMarkup[0]) &&
    /function renderAtlasInspector\(\)[\s\S]*?renderAtlasInspectorContent_\(\);[\s\S]*?atlasRenderSymbolLibrary_\(\);/.test(workspaceSrc) &&
    /function atlasRenderSymbolLibrary_\(\)[\s\S]*?atlasWorkspace\.activeFeatureCategory === "symbols"[\s\S]*?body\.appendChild\(host\)/.test(workspaceSrc) &&
    /var host = el\.atlasInspectorBody && el\.atlasInspectorBody\.querySelector\("#atlasSymbolLibrary"\)/.test(workspaceSrc) &&
    !/atlasAssetSection/.test(workspaceSrc));

  log("vertex handles edit the stored CONTROL points (originals preserved, spec p8)",
    /function atlasEditorHandleAt_\(at, containerPoint\)/.test(editorSrc) &&
    /atlasEditorHandleAt_\(at, ev\.containerPoint\)/.test(editorSrc) &&
    /atlasEditorNearestHandleIndex_\(screenPoints, clickPoint, ATLAS_HANDLE_HIT_PX\)/.test(editorSrc) &&
    /map\.latLngToContainerPoint\(atlasToLeaflet\(point\)\)/.test(editorSrc) &&
    /f\.geometry\.coordinates\[atlasEditor\.drag\.index\] = \[at\.x, at\.y\]/.test(editorSrc) &&
    /function atlasEditorDrawnPoints_\(f\)[\s\S]*?atlasCoastlineDerived\(coords, g\.params \|\| \{\}\)/.test(editorSrc));

  const nearestSource = editorSrc.match(/function atlasEditorNearestHandleIndex_\([\s\S]*?\n    \}/);
  let nearestHandle = null;
  try {
    nearestHandle = nearestSource && new Function(nearestSource[0] + "\nreturn atlasEditorNearestHandleIndex_;")();
  } catch (e) {}
  log("when close handle hit regions overlap, the nearest visible vertex wins",
    !!nearestHandle && nearestHandle([{ x: 0, y: 0 }, { x: 7, y: 0 }], { x: 6.5, y: 0 }, 8) === 1 &&
    nearestHandle([{ x: 0, y: 0 }, { x: 7, y: 0 }], { x: 30, y: 0 }, 8) === -1);

  log("ring and path commits store control points + derivation params, never derived geometry",
    /function atlasEditorCommitRing_\(featureType, mode\)/.test(editorSrc) &&
    /function atlasEditorCommitPath_\(featureType\)/.test(editorSrc) &&
    /schemaVersion: 1/.test(editorSrc) &&
    /coordinates: pts\.map\(function \(p\) \{ return \[p\.x, p\.y\]; \}\)/.test(editorSrc) &&
    /params: params/.test(editorSrc) &&
    /params: \{ segments: 8, tension: 0\.5, roughness: 0, closed: false \}/.test(editorSrc));

  log("freehand drawing is the Pro-gap alternative (pointer trail -> simplified polygon)",
    /atlasEditor\.tool === "freehand"/.test(editorSrc) &&
    /map\.dragging\.disable\(\)/.test(editorSrc) &&
    /atlasEditorCommitRing_\("landmass", "freehand"\)/.test(editorSrc));

  log("every mutation is a {before, after} history record with featureId",
    /atlasHistoryPush_\(\{\s*label: "Draw " \+ row\.feature_type,[\s\S]*?before: null,[\s\S]*?after:/.test(editorSrc) &&
    /label: "Delete feature",[\s\S]*?before: JSON\.parse\(JSON\.stringify\(f\)\),[\s\S]*?after: null/.test(editorSrc) &&
    /label: "Move vertex"/.test(editorSrc));

  log("undo of a delete restores the same row (restorable, no re-insert drift)",
    /atlasCall_\("restoreAtlasFeature", \[featureId\]\)/.test(editorSrc) &&
    /_sbDefine\('restoreAtlasFeature'/.test(crudSrc));

  log("the editor keyboard covers cancel/commit/delete/undo/redo",
    /key === "Escape"/.test(editorSrc) &&
    /key === "Enter"/.test(editorSrc) &&
    /key === "Delete" \|\| ev\.key === "Backspace"/.test(editorSrc) &&
    /key\.toLowerCase\(\) === "z"/.test(editorSrc) &&
    /key\.toLowerCase\(\) === "y"/.test(editorSrc));

  log("length is measured along the ACTUAL derived path, never endpoint-to-endpoint",
    /function atlasMeasureFeature_\(f\)/.test(editorSrc) &&
    /atlasPathLength\(atlasEditorDrawnPoints_\(f\), cal\.scale\)/.test(editorSrc) &&
    /atlasLineDerived\(coords, shape\);/.test(editorSrc));

  log("schematic maps never invent distances (explicit only, spec 5.2)",
    /if \(!cal\.scale\) return null;/.test(editorSrc) &&
    /if \(f\.feature_type !== "road" && f\.feature_type !== "river"\) return null;/.test(editorSrc));

  log("vertex drags re-measure before snapshotting the AFTER state",
    /atlasEditorRefreshMeasure_\(f\);[\s\S]{0,80}var after = JSON\.parse\(JSON\.stringify\(f\)\)/.test(editorSrc) &&
    /function atlasEditorRefreshMeasure_\(f\)[\s\S]*?f\.distance_units = atlasMeasureFeature_\(f\)/.test(editorSrc));

  log("inspector edits re-measure and display live measurements",
    /atlasEditorRefreshMeasure_\(f\);[\s\S]{0,120}saveAtlasFeature/.test(workspaceSrc) &&
    /var measured = typeof atlasMeasureFeature_ === "function" \? atlasMeasureFeature_\(f\) : null;/.test(workspaceSrc));

  log("lakes and regions are rings everywhere (derivation, hit tests, inspector)",
    /atlasEditorIsRingType_\(f\.feature_type\)/.test(editorSrc) &&
    /t === "region"/.test(editorSrc) &&
    /atlasEditorIsRingType_\(f\.feature_type\)/.test(workspaceSrc) &&
    /case "region":/.test(canvasSrc) &&
    /atlasRegionGroup\(map/.test(canvasSrc));

  log("roads and rivers paint their derived curve (control points -> smooth path)",
    /case "road":[\s\S]*?atlasRoadGroup\(map, coords,[\s\S]*?shape: g\.params \|\| \{\}/.test(canvasSrc) &&
    /case "river":[\s\S]*?riverOpts = \{[\s\S]*?shape: atlasRiverShape_\(atlasCanvas\.record, g\.params \|\| \{\}, style\)[\s\S]*?atlasRiverGroup\(map, coords,[\s\S]*?riverOpts\)\)/.test(canvasSrc));

  log("a confluence removes the main river's bank stroke under the tributary mouth",
    /riverInkGapsById\[main\.id\]\.push/.test(canvasSrc) &&
    /side: jn\.joinBank/.test(canvasSrc) &&
    /inkGaps: riverInkGapsById\[f\.id\] \|\| \[\]/.test(canvasSrc) &&
    /atlasRiverGapRuns_\(edgePts, edgeGaps\)/.test(renderSrc));

  log("a double click commits through one dispatcher for every drawing tool",
    /function atlasEditorCommitDrawing_\(\)/.test(editorSrc) &&
    /map\.on\("dblclick", function \(ev\) \{[\s\S]*?atlasEditorInsertVertexAt_[\s\S]*?atlasEditorCommitDrawing_\(\);/.test(editorSrc) &&
    /function atlasEditorPushPoint_\(at\)/.test(editorSrc));

  log("a vertex drag release suppresses the map click that would auto-select another feature",
    /atlasEditorSuppressNextClick_\(\)/.test(editorSrc) &&
    /if \(!atlasEditorShouldSelectMapClick_\(\)\) return;/.test(editorSrc) &&
    /requestAnimationFrame\(function \(\) \{ atlasEditor\.suppressNextClick = false; \}\)/.test(editorSrc));

  log("rivers auto-end at meetings and commit themselves",
    /function atlasEditorRiverEndAt_\(p1, p2\)/.test(editorSrc) &&
    /atlasEditorRiverEndAt_\(last, at\)/.test(editorSrc) &&
    /atlasEditorCommitPath_\("river"\)/.test(editorSrc) &&
    /atlasSegmentIntersection\(p1, p2, pts\[i - 1\], pts\[i\]\)/.test(editorSrc));

  log("paint order is z-ranked, never creation order",
    /atlasFeatureZRank_\(a\.f\) - atlasFeatureZRank_\(b\.f\)/.test(canvasSrc) &&
    /function atlasFeatureZRank_\(f\)/.test(renderSrc));

  log("editor chrome rides the top editor pane (highlight, handles, previews)",
    (editorSrc.match(/pane: "atlasEditorPane"/g) || []).length >= 5);

  log("double-click inserts a path point; selected handles can be deleted without deleting the feature",
    /map\.on\("dblclick", function \(ev\) \{[\s\S]*?atlasEditorInsertVertexAt_\(atlasFromLeaflet\(ev\.latlng\)\)/.test(editorSrc) &&
    /atlasEditor\.selectedVertexIndex != null[\s\S]*?atlasEditorDeleteVertex_\(\)/.test(editorSrc) &&
    /atlasEditorPersistGeometryEdit_\(f, before, "Add vertex"/.test(editorSrc) &&
    /atlasEditorPersistGeometryEdit_\(f, before, "Remove vertex"/.test(editorSrc));

  log("the river preview paints the real ribbon with its bank cut (the taper is judged while drawing)",
    /atlasRiverRibbon\(pts, shape, \{/.test(editorSrc) &&
    /atlasRiverFillRings_\(atlasEditor\.previewLayer, ring/.test(editorSrc) &&
    /rs = typeof atlasRiverStyle_ === "function"/.test(editorSrc) &&
    /shape = typeof atlasRiverShape_ === "function"/.test(editorSrc) &&
    /sourceWidth: pw0 \+ pbank \* 2,[\s\S]*?mouthWidth: pw1 \+ pbank \* 2/.test(editorSrc));

  log("hit tests and measured lengths follow the master derivation (what is painted)",
    /shape = atlasRiverShape_\(atlasCanvas\.record, shape, f\.style\);/.test(editorSrc) &&
    /return atlasLineDerived\(coords, shape\);/.test(editorSrc));

  log("the river master panel exposes colour, stroke and wiggliness controls",
    /id="atlasRiverMasterWater"/.test(workspaceSrc) &&
    /id="atlasRiverMasterBankW"/.test(workspaceSrc) &&
    /id="atlasRiverMasterMouthW"/.test(workspaceSrc) &&
    /id="atlasRiverMasterRough"/.test(workspaceSrc) &&
    /Wiggliness \(x spacing\)[\s\S]*?id="atlasRiverMasterRough" type="number" min="0" max="0\.6" step="0\.05"/.test(workspaceSrc) &&
    /Thin-end wiggle \(x spacing\)[\s\S]*?id="atlasRiverMasterSourceRough" type="number" min="0" max="0\.6" step="0\.05"/.test(workspaceSrc) &&
    /\["atlasRiverMasterSourceRough", "sourceRoughness", "num"\]/.test(workspaceSrc) &&
    /id="atlasRiverMasterTension"/.test(workspaceSrc) &&
    /id="atlasRiverMasterFade"/.test(workspaceSrc) &&
    /\["atlasRiverMasterFade", "mouthFade", "num"\]/.test(workspaceSrc) &&
    /id="atlasRiverMasterReset"/.test(workspaceSrc));

  log("the mouth dissolve is adjustable (master + per-feature, 0 = a hard mouth)",
    /id="atlasRiverFade"/.test(workspaceSrc) &&
    /riverFadeEl\.value = String\(riverStyle\.mouthFade != null \? riverStyle\.mouthFade :/.test(workspaceSrc) &&
    /f\.style\.mouthFade = isFinite\(fadeV\) && fadeV >= 0 \? fadeV : 3;/.test(workspaceSrc));

  log("master edits write sparse style_overrides and repaint (geometry untouched)",
    /function setRiverMaster\(key, value\)/.test(workspaceSrc) &&
    /record\.style_overrides\.river = river;/.test(workspaceSrc) &&
    /atlasScheduleMapSave_\(record\);/.test(workspaceSrc) &&
    /record\.style_overrides\.river = \{\};/.test(workspaceSrc));

  log("settings preview LIVE on input and commit once on change",
    /function liveFeatureEdit_\(\)/.test(workspaceSrc) &&
    /elm\.addEventListener\("input", liveFeatureEdit_\);[\s\S]*?elm\.addEventListener\("change", saveFeatureFields\);/.test(workspaceSrc) &&
    /elm\.addEventListener\("input", apply\);[\s\S]*?elm\.addEventListener\("change", apply\);/.test(workspaceSrc));

  log("the BEFORE snapshot is taken at the first live edit (undo restores the true pre-edit state)",
    /if \(!editBefore\) editBefore = JSON\.parse\(JSON\.stringify\(f\)\);[\s\S]*?var before = editBefore;[\s\S]*?editBefore = null;/.test(workspaceSrc));

  log("row identity survives saves (consecutive edits can never phantom-conflict)",
    /function atlasEditorReplaceLocal_\(row\)[\s\S]*?Object\.keys\(row\)\.forEach\(function \(k\) \{ target\[k\] = row\[k\]; \}\)/.test(editorSrc));

  log("river mouths are computed at paint time (shore chords, flush river joins)",
    /atlasRiverMouth_\(mouthAt, mouthPrev, features, atlasCanvas\.record, f\.id\)/.test(canvasSrc) &&
    /mouthExtension: mouth \? mouth\.extension : 0/.test(canvasSrc) &&
    /mouthKind: mouth \? mouth\.kind : null/.test(canvasSrc) &&
    /inkJunctions: jn \? \[jn\.left, jn\.right\] : null/.test(canvasSrc) &&
    /mouthFadeLead: mouth && mouth\.kind === "river" \? 4 : 0/.test(canvasSrc) &&
    /riverOpts\.mouthWidth = jn\.joinWidth/.test(canvasSrc) &&
    /atlasRiverJunction_\(f, landF, atlasCanvas\.record\)/.test(canvasSrc) &&
    /\[jn\.left, jn\.right\]/.test(canvasSrc) &&
    /centerJunction: jn && jn\.centerAt \? jn\.centerAt : null/.test(canvasSrc) &&
    /atlasRiverCutSidesAt_\(sides, opts\.centerJunction\)/.test(renderSrc) &&
    /atlasDefoldPolyline_\(atlasRiverCut_\(edge, bodyCount, jn\.at\)\)/.test(renderSrc) &&
    /var chord = !isConfluence && !!\(jnL && jnR && Number\(opts\.mouthExtension\) > 0\)/.test(renderSrc) &&
    /fadeLen = fadeMul > 0[\s\S]*?\(Number\(opts\.mouthWidth\) \|\| 4\.5\) \* fadeMul/.test(renderSrc) &&
    /atlasRiverFadeQuads_\(fromL, fromR, endL, endR, parts\.fadeCount\)/.test(renderSrc));

  log("rivers show their vertex POINTS only while editing (no connector lines)",
    /if \(pts\.length > 1 && f\.feature_type !== "river"\)/.test(editorSrc) &&
    /dot\.atlasHandle_ = true/.test(editorSrc));

  log("coast strokes are cut at river mouths (the stroke ends at the banks)",
    /mouthGaps: atlasLandmassMouthGaps_\(f, features, atlasCanvas\.record\)/.test(canvasSrc) &&
    /atlasGappedRing_\(derived, feature\.mouthGaps\)/.test(renderSrc) &&
    /THE CUT: a pale bank band/.test(renderSrc));

  log("the land master panel drives the edge stroke and the sea bands",
    /id="atlasLandMasterCoast"/.test(workspaceSrc) &&
    /id="atlasLandMasterCoastW"/.test(workspaceSrc) &&
    /id="atlasLandMasterBand1"/.test(workspaceSrc) &&
    /id="atlasLandMasterBandW3"/.test(workspaceSrc) &&
    /function setLandMaster\(key, value\)/.test(workspaceSrc) &&
    /record\.style_overrides\.land = land;/.test(workspaceSrc));

  log("the taper is 0 at the source and a styled width at the mouth (flip swaps the ends)",
    /id="atlasRiverMouthW"/.test(workspaceSrc) &&
    /id="atlasRiverFlip"/.test(workspaceSrc) &&
    /atlasRiverFlipWidths_\(f\.style, baseRiver\)/.test(workspaceSrc) &&
    /f\.style\.sourceWidth = flipped\.sourceWidth;/.test(workspaceSrc) &&
    !/id="atlasRiverSourceW"/.test(workspaceSrc) &&
    !/id="atlasRiverMasterSourceW"/.test(workspaceSrc));

  log("stamps store placement params only - the artwork source is never copied (spec 6.5)",
    /function atlasEditorCommitStamp_\(at\)/.test(editorSrc) &&
    /feature_type: "asset"/.test(editorSrc) &&
    /type: "Point"/.test(editorSrc) &&
    /assetId: a\.assetId \|\| null,[\s\S]*?src: a\.src \|\| null,[\s\S]*?scale: 1,[\s\S]*?rotation: 0/.test(editorSrc));

  log("scatter features store ring + brush params with a persistent seed (spec 7.2)",
    /function atlasEditorCommitScatter_\(\)/.test(editorSrc) &&
    /feature_type: "scatter"/.test(editorSrc) &&
    /scatter: \{[\s\S]*?seed: Math\.floor\(Math\.random\(\) \* 1000000\),[\s\S]*?density: 0\.5,[\s\S]*?spacing: 26,/.test(editorSrc));

  log("scatter areas are rings in derivation, hit tests and selection",
    /t === "scatter"/.test(editorSrc) &&
    /atlasScatterStamps_\(coords, g\.params \|\| \{\}\)/.test(canvasSrc));

  log("the inspector exposes stamp placement and brush controls with reseed",
    /id="atlasFeatureScale"/.test(workspaceSrc) &&
    /id="atlasBrushSeed"/.test(workspaceSrc) &&
    /id="atlasBrushReseed"/.test(workspaceSrc) &&
    /sc\.seed = Number\(host\.querySelector\("#atlasBrushSeed"\)\.value\)/.test(workspaceSrc));

  log("Labels can be placed and their text, style, rotation and colour edited in Properties",
    /id="atlasToolLabel"[^>]*>Label<\/button>/.test(indexSrc) &&
    /atlas-tool-label": el\.atlasToolLabel/.test(workspaceSrc) &&
    /button\.disabled = isProject \|\| !atlasWorkspace\.activeMap \|\| !visible/.test(workspaceSrc) &&
    /t: "label"/.test(editorSrc) &&
    /function atlasEditorCommitLabel_\(at\)/.test(editorSrc) &&
    /id="atlasFeatureLabelSize"/.test(workspaceSrc) &&
    /id="atlasFeatureLabelFont"/.test(workspaceSrc) &&
    /id="atlasFeatureLabelFontSize"/.test(workspaceSrc) &&
    /id="atlasFeatureLabelLetterSpacing"/.test(workspaceSrc) &&
    /id="atlasFeatureLabelRotation"/.test(workspaceSrc) &&
    /id="atlasFeatureLabelStrokeSize"/.test(workspaceSrc) &&
    /id="atlasFeatureLabelCurvature"/.test(workspaceSrc) &&
    /id="atlasFeatureLabelColor"/.test(workspaceSrc) &&
    /id="atlasFeatureLabelColorMode"/.test(workspaceSrc) &&
    /id="atlasFeatureLabelStrokeColor"/.test(workspaceSrc) &&
    /id="atlasFeatureLabelStrokeMode"/.test(workspaceSrc) &&
    /option value="off">Off<\/option>/.test(workspaceSrc) &&
    /id="atlasFeatureLabelShadowEnabled"/.test(workspaceSrc) &&
    /id="atlasFeatureLabelShadowBlur"/.test(workspaceSrc) &&
    /id="atlasFeatureLabelShadowSize"/.test(workspaceSrc) &&
    /id="atlasFeatureLabelShadowOpacity"/.test(workspaceSrc) &&
    /id="atlasFeatureLabelShadowAngle"/.test(workspaceSrc) &&
    /label\.text = labelText;[\s\S]*?label\.font = labelFontEl\.value[\s\S]*?label\.fontSize = isFinite\(fontSize\)[\s\S]*?label\.strokeSize = isFinite\(width\)[\s\S]*?label\.curvature = isFinite\(curve\)/.test(workspaceSrc) &&
    /label\.strokeMode = "off"/.test(workspaceSrc) &&
    /label\.shadow = \{[\s\S]*?enabled: shadowEnabled,[\s\S]*?blur:[\s\S]*?size:[\s\S]*?opacity:[\s\S]*?angle:/.test(workspaceSrc) &&
    /function atlasLabelDescriptor_\(feature, at\)[\s\S]*?font: label\.font[\s\S]*?letterSpacing: label\.letterSpacing[\s\S]*?curvature: label\.curvature[\s\S]*?strokeMode: label\.strokeMode[\s\S]*?strokeColor: label\.strokeColor[\s\S]*?shadow: label\.shadow/.test(canvasSrc) &&
    /label: draft\.label \|\| null/.test(editorSrc));

  const labelPaintSource = canvasSrc.match(/function atlasPaintLabelFeature_\(feature\) \{[\s\S]*?\n    \}/);
  log("label edits repaint only the affected label overlay",
    !!labelPaintSource && !/atlasPaintFeatures_\(/.test(labelPaintSource[0]) &&
    /atlasRemoveLabelFeature_\(feature\.id\)/.test(labelPaintSource[0]) &&
    /entry\.stampLayer\.upsertLabel\(feature\.id, descriptor/.test(labelPaintSource[0]) &&
    /function atlasEditorRepaintFeature_\(feature\)[\s\S]*?atlasPaintLabelFeature_\(feature\)/.test(editorSrc) &&
    /function liveFeatureEdit_\(\)[\s\S]*?atlasEditorRepaintFeature_\(f\)/.test(workspaceSrc));

  log("fantasy map font families are loaded and available to label text",
    /family=Cinzel\+Decorative/.test(stylesSrc) &&
    /family=IM\+Fell\+English\+SC/.test(stylesSrc) &&
    /family=Uncial\+Antiqua/.test(stylesSrc) &&
    /family=Pirata\+One/.test(stylesSrc) &&
    /value="cinzelDecorative">Cinzel Decorative/.test(workspaceSrc) &&
    /value="imFell">IM Fell English SC/.test(workspaceSrc) &&
    /value="uncial">Uncial Antiqua/.test(workspaceSrc) &&
    /value="pirata">Pirata One/.test(workspaceSrc) &&
    /cinzelDecorative: "'Cinzel Decorative'/.test(renderSrc) &&
    /imFell: "'IM Fell English SC'/.test(renderSrc) &&
    /uncial: "'Uncial Antiqua'/.test(renderSrc) &&
    /pirata: "'Pirata One'/.test(renderSrc));

  log("the library offers categories, search, arming and upload (spec 7.1)",
    /function renderAtlasAssetSection_\(\)/.test(workspaceSrc) &&
    /id="atlasAssetSearch"/.test(workspaceSrc) &&
    /id="atlasAssetCategory"/.test(workspaceSrc) &&
    /atlasEditor\.asset = \{/.test(workspaceSrc) &&
    /function atlasUploadAsset_\(file, dataUrl\)/.test(workspaceSrc));

  log("uploading measures the intrinsic size (SVG viewBox, images naturally)",
    /viewBox\\s\*=\\s\*\['"\]/.test(workspaceSrc) &&
    /img\.naturalWidth \|\| 24/.test(workspaceSrc));

  log("the toolbar exposes the tools and history buttons the workspace needs",
    /id="atlasToolSelect"/.test(indexSrc) &&
    /id="atlasToolLandmass"/.test(indexSrc) &&
    /id="atlasToolLake"/.test(indexSrc) &&
    /id="atlasToolRegion"/.test(indexSrc) &&
    /id="atlasToolField"/.test(indexSrc) &&
    /id="atlasToolRoad"/.test(indexSrc) &&
    /id="atlasToolRiver"/.test(indexSrc) &&
    /id="atlasToolStamp"/.test(indexSrc) &&
    /id="atlasToolScatter"/.test(indexSrc) &&
    /id="atlasToolLabel"/.test(indexSrc) &&
    /id="atlasUndoBtn"/.test(indexSrc) &&
    /function atlasRefreshToolButtons_\(\)/.test(workspaceSrc) &&
    /function atlasRefreshHistoryButtons_\(\)/.test(workspaceSrc));

  log("the tool single-key shortcuts are real (the toolbar titles advertise them)",
    /v: "select", l: "landmass", f: "freehand"/.test(editorSrc) &&
    /k: "lake", g: "region", p: "field", d: "road", w: "river",/.test(editorSrc) &&
    /s: "stamp", b: "scatter", t: "label"/.test(editorSrc));

  log("the history and editor modules load before the workspace",
    clientSrc.indexOf("include('scripts/atlas-history')") < clientSrc.indexOf("include('scripts/atlas-editor')") &&
    clientSrc.indexOf("include('scripts/atlas-editor')") < clientSrc.indexOf("include('scripts/atlas-workspace')"));
}

(async function () {
  await behavioralPins();
  riverEndPins();
  await pointEditPins();
  await labelPins();
  await fieldPins();
  sourcePins();
  console.log("");
  console.log(passed + " passed, " + failed + " failed");
  if (failed) process.exit(1);
})();
