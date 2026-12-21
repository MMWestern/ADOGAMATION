"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8").replace(/\r\n/g, "\n");
const core = new Function(read("scripts/atlas-core.html") + "\nreturn { atlasSeededRandom: atlasSeededRandom };\n")();
const terrain = new Function("atlasSeededRandom", read("scripts/atlas-terrain.html") + "\nreturn {" +
  " atlasTerrainCreateField_: atlasTerrainCreateField_," +
  " atlasTerrainGenerateField_: atlasTerrainGenerateField_," +
  " atlasTerrainApplySegment_: atlasTerrainApplySegment_," +
  " atlasTerrainApplyStroke_: atlasTerrainApplyStroke_," +
  " atlasTerrainSnapshotParams_: atlasTerrainSnapshotParams_," +
  " atlasTerrainApplySnapshot_: atlasTerrainApplySnapshot_," +
  " atlasTerrainUnbakedStrokes_: atlasTerrainUnbakedStrokes_," +
  " atlasTerrainContourSegments_: atlasTerrainContourSegments_," +
  " atlasTerrainRebuildField_: atlasTerrainRebuildField_" +
  "};\n")(core.atlasSeededRandom);

let passed = 0;
let failed = 0;

function log(name, ok) {
  if (ok) passed++;
  else failed++;
  console.log((ok ? "PASS" : "FAIL") + ": " + name);
}

function stroke(id, layerId, operation, coordinates, params, sortOrder) {
  return {
    id: id,
    layer_id: layerId,
    feature_type: "terrain_stroke",
    sort_order: sortOrder == null ? id : sortOrder,
    geometry: {
      schemaVersion: 1,
      type: "TerrainStroke",
      coordinates: coordinates || [],
      params: Object.assign({ operation: operation, seed: 11, radius: 16, strength: 0.5, roughness: 0 }, params || {})
    }
  };
}

function countWhere(field, predicate) {
  let count = 0;
  field.values.forEach((value) => { if (predicate(value)) count++; });
  return count;
}

function valueAt(field, x, y) {
  const gx = Math.max(0, Math.min(field.width - 1, Math.floor(x / field.cellSize)));
  const gy = Math.max(0, Math.min(field.height - 1, Math.floor(y / field.cellSize)));
  return field.values[gy * field.width + gx];
}

{
  const field = terrain.atlasTerrainCreateField_(2400, 900);
  log("terrain grids keep their resolution bounded while preserving map-space dimensions",
    field.width <= 3072 && field.height <= 3072 && field.mapWidth === 2400 && field.mapHeight === 900 &&
    field.values[0] === -1);
}

{
  const field = terrain.atlasTerrainCreateField_(10, 10);
  for (let y = 5; y < 10; y++) {
    for (let x = 5; x < 10; x++) field.values[y * field.width + x] = 1;
  }
  const segments = terrain.atlasTerrainContourSegments_(field, 0);
  log("the matte contour is emitted as sub-cell vector segments for crisp zoomed coastlines",
    segments.length === 20 && segments.every((line) => line.length === 2 &&
      line.every((point) => Number.isFinite(point.x) && Number.isFinite(point.y))));
}

{
  const a = terrain.atlasTerrainCreateField_(240, 160);
  const b = terrain.atlasTerrainCreateField_(240, 160);
  const c = terrain.atlasTerrainCreateField_(240, 160);
  terrain.atlasTerrainGenerateField_(a, { seed: 4102, islandCount: 3, roughness: 0.8 });
  terrain.atlasTerrainGenerateField_(b, { seed: 4102, islandCount: 3, roughness: 0.8 });
  terrain.atlasTerrainGenerateField_(c, { seed: 4103, islandCount: 3, roughness: 0.8 });
  let same = true;
  let different = false;
  for (let i = 0; i < a.values.length; i++) {
    if (a.values[i] !== b.values[i]) same = false;
    if (a.values[i] !== c.values[i]) different = true;
  }
  log("random generation is seed-stable and creates both land and sea",
    same && different && countWhere(a, (value) => value > 0) > 0 && countWhere(a, (value) => value < 0) > 0);
}

{
  const field = terrain.atlasTerrainCreateField_(160, 100);
  terrain.atlasTerrainApplyStroke_(field, stroke(1, 7, "draw", [[12, 50], [148, 50]], { radius: 9 }));
  const onLand = valueAt(field, 80, 50) > 0;
  const outsideLand = valueAt(field, 80, 5) < 0;
  terrain.atlasTerrainApplyStroke_(field, stroke(2, 7, "erase", [[72, 50], [88, 50]], { radius: 10 }));
  const erased = valueAt(field, 80, 50) < 0;
  log("draw paints a continuous matte and erase removes it locally", onLand && outsideLand && erased);
}

{
  const saved = terrain.atlasTerrainCreateField_(180, 120);
  const live = terrain.atlasTerrainCreateField_(180, 120);
  const params = { operation: "raise", seed: 208, radius: 21, strength: 0.6, roughness: 0.8 };
  const points = [{ x: 12, y: 58 }, { x: 74, y: 62 }, { x: 158, y: 48 }];
  terrain.atlasTerrainApplyStroke_(saved, stroke(3, 5, "raise", points.map((p) => [p.x, p.y]), params));
  terrain.atlasTerrainApplySegment_(live, points[0], points[1], params, true);
  terrain.atlasTerrainApplySegment_(live, points[1], points[2], params, false);
  let matches = true;
  for (let i = 0; i < saved.values.length; i++) {
    if (saved.values[i] !== live.values[i]) { matches = false; break; }
  }
  log("live brush segments produce the same heightfield as the committed stroke", matches);
}

{
  const field = terrain.atlasTerrainCreateField_(100, 100);
  const index = Math.floor(50 / field.cellSize) * field.width + Math.floor(50 / field.cellSize);
  const sea = field.values[index];
  terrain.atlasTerrainApplyStroke_(field, stroke(1, 7, "raise", [[50, 50]], { radius: 18, strength: 0.8 }));
  const raised = field.values[index];
  terrain.atlasTerrainApplyStroke_(field, stroke(2, 7, "lower", [[50, 50]], { radius: 18, strength: 0.8 }));
  const lowered = field.values[index];
  log("land raise and land lower move the same heightfield in opposite directions",
    raised > sea && lowered < raised);
}

{
  const generate = stroke(4, 9, "generate", [], { seed: 23, islandCount: 2, roughness: 0.7 }, 4);
  const draw = stroke(2, 9, "draw", [[60, 40]], { radius: 18 }, 2);
  const onlyGenerated = terrain.atlasTerrainRebuildField_([generate], 9, 120, 80);
  const resetAfterDraw = terrain.atlasTerrainRebuildField_([draw, generate], 9, 120, 80);
  const otherLayer = terrain.atlasTerrainRebuildField_([
    generate,
    stroke(5, 10, "draw", [[60, 40]], { radius: 25 }, 5)
  ], 9, 120, 80);
  let resetMatches = true;
  let layerMatches = true;
  for (let i = 0; i < onlyGenerated.values.length; i++) {
    if (onlyGenerated.values[i] !== resetAfterDraw.values[i]) resetMatches = false;
    if (onlyGenerated.values[i] !== otherLayer.values[i]) layerMatches = false;
  }
  log("terrain strokes replay in saved order, generation replaces earlier matte, and layers stay isolated",
    resetMatches && layerMatches);
}

{
  const first = stroke(1, 13, "generate", [], { seed: 88, islandCount: 2, roughness: 0.7 }, 1);
  const second = stroke(2, 13, "draw", [[30, 30]], { radius: 16 }, 207);
  // A new stroke after compaction can have a lower sort_order because
  // archived rows no longer count toward the current feature-array size.
  const third = stroke(101, 13, "lower", [[45, 30]], { radius: 12, strength: 0.4 }, 29);
  const bakedField = terrain.atlasTerrainRebuildField_([first, second], 13, 80, 60);
  const snapshot = {
    id: 100,
    revision: 1,
    feature_type: "terrain_base",
    layer_id: 13,
    geometry: { params: terrain.atlasTerrainSnapshotParams_(bakedField, second) }
  };
  const original = terrain.atlasTerrainRebuildField_([first, second, third], 13, 80, 60);
  const restored = terrain.atlasTerrainRebuildField_([first, second, snapshot, third], 13, 80, 60);
  const remaining = terrain.atlasTerrainUnbakedStrokes_([first, second, snapshot, third], 13);
  let maxError = 0;
  for (let i = 0; i < original.values.length; i++) {
    maxError = Math.max(maxError, Math.abs(original.values[i] - restored.values[i]));
  }
  log("baked 8-bit matte snapshots replay with bounded quantization and retain only newer undoable strokes",
    maxError <= 0.008 && remaining.length === 1 && remaining[0].id === third.id);
}

console.log("");
console.log(passed + " passed, " + failed + " failed");
if (failed) process.exit(1);
