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
  " atlasCalibrationSchematic, atlasDistance, atlasPathLength };"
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

console.log("");
console.log(passed + " passed, " + failed + " failed");
if (failed) process.exit(1);
