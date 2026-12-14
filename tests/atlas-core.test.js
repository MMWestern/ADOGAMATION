"use strict";

// Atlas core: coordinates, scale calibration, measurement (spec 5).
// The core must stay engine-independent - no DOM, no Leaflet - so the
// coordinate and distance math is testable and zoom/pixel-invariant.

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const coreSrc = fs.readFileSync(path.join(ROOT, "scripts", "atlas-core.html"), "utf8").replace(/\r\n/g, "\n");

let passed = 0;
let failed = 0;

function log(name, ok, detail) {
  if (ok) passed++;
  else failed++;
  console.log((ok ? "PASS" : "FAIL") + ": " + name + (detail && !ok ? " -- " + detail : ""));
}

// The whole core file is self-contained pure JS; evaluate it directly.
// (The two adapter wrappers reference L but never run at load time.)
const api = new Function(
  "var L = { latLng: function (a, b) { return { lat: a, lng: b, __leaf: true }; } };\n" +
  coreSrc +
  "\nreturn { atlasToLeafletArray, atlasFromLeafletArray, atlasToLeaflet, atlasFromLeaflet," +
  " atlasNormalizeUnit, atlasConvertDistance, atlasFormatDistance," +
  " atlasValidateCalibration, atlasCalibrationFromDimensions, atlasCalibrationFromLine," +
  " atlasCalibrationSchematic, atlasDistance, atlasPathLength, atlasSegmentIntersection," +
  " atlasSeededRandom, atlasSmoothPath, atlasRoughenPath };"
)();

function throws(fn) {
  try { fn(); return false; } catch (e) { return true; }
}

console.log("== coordinate adapter (spec 5.1: Atlas {x,y} vs Leaflet [y,x]) ==");

const p = { x: 420.5, y: 183.7 };
log("adapter round-trips an Atlas point through Leaflet ordering",
  JSON.stringify(api.atlasFromLeafletArray.apply(null, api.atlasToLeafletArray(p))) === JSON.stringify(p));

log("toLeaflet orders [y, x] - the CRS.Simple quirk lives here only",
  JSON.stringify(api.atlasToLeafletArray({ x: 5, y: 9 })) === "[9,5]");

log("fromLeaflet maps lat -> y and lng -> x",
  JSON.stringify(api.atlasFromLeafletArray(183.7, 420.5)) === JSON.stringify(p));

log("the Leaflet wrappers swap the axes too (L.latLng(y, x))",
  /return L\.latLng\(point\.y, point\.x\)/.test(coreSrc) &&
  /\{ x: latlng\.lng, y: latlng\.lat \}/.test(coreSrc));

log("the wrapper returns a real L.latLng object",
  api.atlasToLeaflet({ x: 5, y: 9 }).__leaf === true);

console.log("\n== engine independence (zoom/resize cannot change distances) ==");

const coreWithoutAdapters = coreSrc
  .split("\n").filter(function (line) { return !/^\s*\/\//.test(line); }).join("\n")
  .replace(/function atlasToLeaflet\([\s\S]*?\n    \}/, "")
  .replace(/function atlasFromLeaflet\([\s\S]*?\n    \}/, "");
log("core never touches the DOM",
  !/document\.|window\./.test(coreWithoutAdapters));
log("core never touches Leaflet outside the two adapter wrappers",
  !/\bL\./.test(coreWithoutAdapters));

console.log("\n== scale calibration (spec 5.2 / 5.3) ==");

const cal = api.atlasCalibrationFromDimensions(100, 50, "mi");
log("spec acceptance: 100 map units = 50 miles gives scale 0.5 mi/unit",
  cal.scale === 0.5 && cal.unit === "mi" && cal.method === "dimensions");

const cal2 = api.atlasCalibrationFromLine(250, 125, "miles");
log("the p7 worked example: 250-unit line = 125 mi gives the same 0.5",
  cal2.scale === 0.5 && cal2.unit === "mi" && cal2.method === "line");

log("non-positive or NaN calibration values are rejected, not coerced",
  throws(function () { api.atlasCalibrationFromDimensions(0, 50, "mi"); }) &&
  throws(function () { api.atlasCalibrationFromDimensions(100, -50, "mi"); }) &&
  throws(function () { api.atlasCalibrationFromDimensions(NaN, 50, "mi"); }) &&
  throws(function () { api.atlasCalibrationFromLine(-5, 125, "mi"); }) &&
  throws(function () { api.atlasValidateCalibration({ method: "dimensions", scale: 0, unit: "mi" }); }) &&
  throws(function () { api.atlasValidateCalibration({ method: "dimensions", scale: -1, unit: "mi" }); }));

const schematic = api.atlasCalibrationSchematic("light-years");
log("unscaled schematics carry no scale (connections declare distances)",
  schematic.method === "schematic" && schematic.scale === null && schematic.unit === "ly");

console.log("\n== units (spec 5.2 / 11: canonical units, convert for display) ==");

log("unit aliases normalize (miles -> mi, kilometres -> km, light-years -> ly)",
  api.atlasNormalizeUnit("Miles") === "mi" &&
  api.atlasNormalizeUnit("kilometres") === "km" &&
  api.atlasNormalizeUnit("Light-Years") === "ly" &&
  throws(function () { api.atlasNormalizeUnit("furlongs"); }));

log("distance converts between units canonically",
  Math.abs(api.atlasConvertDistance(1, "mi", "km") - 1.609344) < 1e-9 &&
  Math.abs(api.atlasConvertDistance(api.atlasConvertDistance(42, "mi", "km"), "km", "mi") - 42) < 1e-9);

log("display formatting rounds and groups",
  api.atlasFormatDistance(125, "mi") === "125 mi" &&
  api.atlasFormatDistance(1000, "mi") === "1,000 mi" &&
  api.atlasFormatDistance(28.994, "mi") === "28.99 mi");

console.log("\n== measurement (spec 5.4) ==");

log("spec acceptance: a 3-4-5 triangle measures five units before scaling",
  api.atlasDistance({ x: 0, y: 0 }, { x: 3, y: 4 }, 1) === 5);

log("spec acceptance: scaled, the same triangle is 2.5 mi at 0.5 mi/unit",
  api.atlasDistance({ x: 0, y: 0 }, { x: 3, y: 4 }, 0.5) === 2.5);

log("path length follows the actual path, not the endpoints",
  api.atlasPathLength([{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 4 }], 1) === 7 &&
  api.atlasDistance({ x: 0, y: 0 }, { x: 3, y: 4 }, 1) === 5);

log("a curvy road's length grows with its bends (roads measure along geometry)",
  api.atlasPathLength([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 20, y: 10 }], 1) === 30);

log("an empty or single-point path measures zero",
  api.atlasPathLength([], 1) === 0 && api.atlasPathLength([{ x: 1, y: 1 }], 1) === 0);

log("invalid scales are rejected, never treated as 1",
  throws(function () { api.atlasDistance({ x: 0, y: 0 }, { x: 1, y: 0 }, 0); }) &&
  throws(function () { api.atlasDistance({ x: 0, y: 0 }, { x: 1, y: 0 }, -2); }) &&
  throws(function () { api.atlasPathLength([{ x: 0, y: 0 }, { x: 1, y: 0 }], NaN); }));

console.log("\n== segment crossings (rivers end where they meet) ==");

{
  const hit = api.atlasSegmentIntersection(
    { x: 0, y: 5 }, { x: 10, y: 5 }, { x: 5, y: 0 }, { x: 5, y: 10 });
  log("crossing segments report the crossing point and both walk positions",
    hit && hit.x === 5 && hit.y === 5 && hit.t === 0.5 && hit.u === 0.5,
    JSON.stringify(hit));

  log("non-crossing and parallel segments report no crossing",
    api.atlasSegmentIntersection({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 5 }, { x: 10, y: 5 }) === null &&
    api.atlasSegmentIntersection({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: -5 }, { x: 20, y: 5 }) === null);

  log("a crossing beyond either segment is not a crossing (segments only)",
    api.atlasSegmentIntersection({ x: 0, y: 5 }, { x: 3, y: 5 }, { x: 5, y: 0 }, { x: 5, y: 10 }) === null &&
    api.atlasSegmentIntersection({ x: 0, y: 5 }, { x: 10, y: 5 }, { x: 5, y: 8 }, { x: 5, y: 10 }) === null);

  log("a crossing at the segment's own start is reported (the caller filters it)",
    api.atlasSegmentIntersection({ x: 5, y: 5 }, { x: 10, y: 5 }, { x: 5, y: 0 }, { x: 5, y: 10 }).t === 0);
}

console.log("\n== path geometry (spec 6.1: smooth/roughen without destroying originals) ==");

const anchor = { x: 420.5, y: 183.7 };

log("seeded random is deterministic for number and string seeds",
  api.atlasSeededRandom(48291)() === api.atlasSeededRandom(48291)() &&
  api.atlasSeededRandom("temperate_forest")() === api.atlasSeededRandom("temperate_forest")() &&
  api.atlasSeededRandom(1)() !== api.atlasSeededRandom(2)());

log("seeded random stays in [0, 1)",
  (function () {
    var rnd = api.atlasSeededRandom("forest");
    for (var i = 0; i < 200; i++) { var v = rnd(); if (!(v >= 0 && v < 1)) return false; }
    return true;
  })());

const ctrl = [{ x: 0, y: 0 }, { x: 10, y: 5 }, { x: 20, y: 0 }, { x: 10, y: -5 }];
const ctrlSnapshot = JSON.stringify(ctrl);

const smooth = api.atlasSmoothPath(ctrl, { segments: 6, closed: true });
log("smoothing is pure derivation - the control points are never mutated",
  JSON.stringify(ctrl) === ctrlSnapshot);

log("the smoothed path passes THROUGH every control point (Catmull-Rom)",
  ctrl.every(function (c) {
    return smooth.some(function (p) { return Math.abs(p.x - c.x) < 1e-9 && Math.abs(p.y - c.y) < 1e-9; });
  }));

log("smoothing densifies between control points",
  smooth.length === ctrl.length * 6);

const rough = api.atlasRoughenPath(ctrl, 4, "coast-1", { levels: 3, closed: true });
log("roughening is pure derivation too - originals survive untouched",
  JSON.stringify(ctrl) === ctrlSnapshot);

log("roughening is deterministic per seed and free between seeds",
  JSON.stringify(api.atlasRoughenPath(ctrl, 4, "coast-1", { levels: 3, closed: true })) === JSON.stringify(rough) &&
  JSON.stringify(api.atlasRoughenPath(ctrl, 4, "coast-2", { levels: 3, closed: true })) !== JSON.stringify(rough));

log("roughened detail stays inside the source bounding box + amplitude envelope",
  (function () {
    var minX = Math.min.apply(null, ctrl.map(function (p) { return p.x; }));
    var maxX = Math.max.apply(null, ctrl.map(function (p) { return p.x; }));
    var minY = Math.min.apply(null, ctrl.map(function (p) { return p.y; }));
    var maxY = Math.max.apply(null, ctrl.map(function (p) { return p.y; }));
    var pad = 4 * 2;
    return rough.every(function (p) {
      return p.x >= minX - pad && p.x <= maxX + pad && p.y >= minY - pad && p.y <= maxY + pad;
    });
  })());

log("roughening inserts one midpoint per segment per level (derivation is structural)",
  api.atlasRoughenPath(ctrl, 4, "coast-1", { levels: 3, closed: true }).length === ctrl.length * 8 &&
  api.atlasRoughenPath(ctrl, 4, "coast-1", { levels: 1, closed: true }).length === ctrl.length * 2);

log("zero amplitude or tiny paths return their own copy unchanged",
  JSON.stringify(api.atlasRoughenPath(ctrl, 0, 1, { levels: 3 })) === JSON.stringify(ctrl) &&
  api.atlasRoughenPath(ctrl, 0, 1, {})[0] !== ctrl[0] &&
  api.atlasRoughenPath([{ x: 1, y: 1 }], 5, 1, {}).length === 1);

console.log("");
console.log(passed + " passed, " + failed + " failed");
if (failed) process.exit(1);
