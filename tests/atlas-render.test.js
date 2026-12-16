"use strict";

// Atlas render: the coastline pipeline, seeded scatter brush, asset
// registry and textures. Style code must DERIVE from source geometry
// (originals stay editable), scatter must be deterministic per seed,
// and the bundled asset library must stay well-formed.

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const coreSrc = fs.readFileSync(path.join(ROOT, "scripts", "atlas-core.html"), "utf8").replace(/\r\n/g, "\n");
const assetsSrc = fs.readFileSync(path.join(ROOT, "scripts", "atlas-assets.html"), "utf8").replace(/\r\n/g, "\n");
const renderSrc = fs.readFileSync(path.join(ROOT, "scripts", "atlas-render.html"), "utf8").replace(/\r\n/g, "\n");

let passed = 0;
let failed = 0;

function log(name, ok, detail) {
  if (ok) passed++;
  else failed++;
  console.log((ok ? "PASS" : "FAIL") + ": " + name + (detail && !ok ? " -- " + detail : ""));
}

// Core + assets + render are self-contained; only function BODIES
// touch L/document, so the files evaluate cleanly with a stub L.
const api = new Function(
  "var __riverPolygonCalls = [];\n" +
  "var L = { latLng: function (lat, lng) { return { lat: lat, lng: lng }; }," +
  " layerGroup: function () { return { addTo: function () { return this; } }; }," +
  " polygon: function (latlngs, opts) { __riverPolygonCalls.push({ latlngs: latlngs, opts: opts });" +
  " return { addTo: function () { return this; }, setStyle: function () { return this; } }; } };\n" +
  coreSrc + "\n" + assetsSrc + "\n" + renderSrc +
  "\nreturn { atlasCoastlineDerived, atlasLineDerived, atlasRoughenPathEndSection_, atlasRiverThinSection_, atlasRiverSourceOpacity_, atlasRiverFillOpacities_, atlasRiverRibbon, atlasRiverFlipWidths_, atlasRiverQuadRings_, atlasRiverFillRings_," +
  " atlasRiverPolygonCalls_: function () { return __riverPolygonCalls; }," +
  " atlasRiverStyle_, atlasRiverShape_, atlasRiverMouth_, atlasRiverParts_, atlasRiverSides_, atlasDistance, atlasLandStyle_," +
  " atlasGappedRing_, atlasLandmassMouthGaps_, atlasRiverJunction_," +
  " atlasRiverCut_, atlasRiverFadeQuads_, atlasDefoldPolyline_," +
  " atlasRiverNearestIntersection_, atlasRiverGapRuns_, atlasRiverBodySides_, atlasRiverCutSidesAt_," +
  " atlasRegionGroup, atlasPointInRing," +
  " atlasScatterInRegion, atlasScatterStamps_, atlasPathLength," +
  " atlasFeatureZRank_, atlasAssetCategoryRank_," +
  " atlasRegisterUserAssets_, atlasAssetById_, atlasAssetSrc_," +
  " ATLAS_ASSETS, ATLAS_TEXTURE_DEFS, ATLAS_STYLE_PRESETS, ATLAS_ASSET_PACKS," +
  " atlasAssetPackId, atlasAssetPackSummary, atlasSmoothPath, atlasRoughenPath };"
)();

console.log("== coastline pipeline (p8: control points -> smooth -> organic) ==");

const ctrl = [
  { x: 100, y: 100 }, { x: 300, y: 80 }, { x: 420, y: 200 }, { x: 360, y: 340 },
  { x: 200, y: 360 }, { x: 90, y: 260 }
];
const snap = JSON.stringify(ctrl);

const coast = api.atlasCoastlineDerived(ctrl, { segments: 6, roughness: 4, seed: "isle", levels: 2 });

log("derivation never mutates the stored control points",
  JSON.stringify(ctrl) === snap);

log("the derived shoreline is deterministic per seed",
  JSON.stringify(api.atlasCoastlineDerived(ctrl, { segments: 6, roughness: 4, seed: "isle", levels: 2 })) === JSON.stringify(coast) &&
  JSON.stringify(api.atlasCoastlineDerived(ctrl, { segments: 6, roughness: 4, seed: "other", levels: 2 })) !== JSON.stringify(coast));

log("without roughness the pipeline is exactly the smoothed path, closed with its start point",
  JSON.stringify(api.atlasCoastlineDerived(ctrl, { segments: 6 })) ===
  JSON.stringify(api.atlasSmoothPath(ctrl, { segments: 6, closed: true }).concat([{ x: ctrl[0].x, y: ctrl[0].y }])));

log("derived coastlines close at the start/end seam (the outline draws where it meets)",
  coast[0].x === coast[coast.length - 1].x && coast[0].y === coast[coast.length - 1].y &&
  coast.length === ctrl.length * 6 * 4 + 1);

// ---- behavioral: open paths (roads, rivers) ----
{
  const road = [{ x: 0, y: 0 }, { x: 100, y: 30 }, { x: 220, y: 20 }, { x: 300, y: 120 }];
  const line = api.atlasLineDerived(road, { segments: 6, tension: 0.5 });
  log("open derivations stay open (roads/rivers gain no closing edge)",
    !(line[0].x === line[line.length - 1].x && line[0].y === line[line.length - 1].y));

  const through = road.every(function (p) {
    return line.some(function (q) { return q.x === p.x && q.y === p.y; });
  });
  log("the drawn curve passes THROUGH every stored control point",
    through && line.length > road.length);

  const straight = api.atlasPathLength(road, 1);
  const alongCurve = api.atlasPathLength(line, 1);
  log("length follows the actual curve - measured along the path, not the endpoints",
    alongCurve > straight && alongCurve < straight * 1.5,
    "curve=" + alongCurve.toFixed(1) + " polyline=" + straight.toFixed(1));

  log("line derivation is deterministic and never mutates the control points",
    JSON.stringify(api.atlasLineDerived(road, { segments: 6, tension: 0.5 })) === JSON.stringify(line) &&
    JSON.stringify(road) === JSON.stringify([{ x: 0, y: 0 }, { x: 100, y: 30 }, { x: 220, y: 20 }, { x: 300, y: 120 }]));
}

// ---- behavioral: river ribbons (water widens downstream) ----
{
  const src = [{ x: 0, y: 0 }, { x: 100, y: 0 }];
  const snap = JSON.stringify(src);
  const ribbon = api.atlasRiverRibbon(src, { segments: 4, tension: 0.5 }, { sourceWidth: 2, mouthWidth: 8 });
  const cap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const first = ribbon[0];
  const last = ribbon[ribbon.length - 1];

  log("a river ribbon is narrow at the source and widens toward the mouth",
    ribbon.length > 3 &&
    Math.abs(cap(first[0], first[3]) - 2) < 0.01 &&
    Math.abs(cap(last[1], last[2]) - 8) < 0.01,
    "start=" + cap(first[0], first[3]).toFixed(2) +
    " end=" + cap(last[1], last[2]).toFixed(2));

  log("the ribbon hugs the drawn curve (its midpoint rides the centerline)",
    Math.abs(first[0].y - 1) < 0.01 && Math.abs(first[3].y + 1) < 0.01 &&
    Math.abs(last[1].y - 4) < 0.01);

  log("the ribbon is pure derivation - deterministic, originals untouched",
    JSON.stringify(src) === snap &&
    JSON.stringify(api.atlasRiverRibbon(src, { segments: 4, tension: 0.5 }, { sourceWidth: 2, mouthWidth: 8 })) === JSON.stringify(ribbon));

  log("flow flip swaps the effective widths (style only - geometry never moves)",
    JSON.stringify(api.atlasRiverFlipWidths_({}, { sourceWidth: 1.6, mouthWidth: 4.5 })) ===
      JSON.stringify({ sourceWidth: 4.5, mouthWidth: 1.6 }) &&
    JSON.stringify(api.atlasRiverFlipWidths_({ sourceWidth: 3, mouthWidth: 9 }, { sourceWidth: 1.6, mouthWidth: 4.5 })) ===
      JSON.stringify({ sourceWidth: 9, mouthWidth: 3 }));

  log("rivers read as WATER in both presets (blue-dominant, widening downstream)",
    ["natural", "parchment"].every(function (k) {
      const r = api.ATLAS_STYLE_PRESETS[k].river;
      const blue = parseInt(r.color.slice(5, 7), 16);
      const red = parseInt(r.color.slice(1, 3), 16);
      return blue > red && r.sourceWidth < r.mouthWidth &&
        typeof r.bankColor === "string" && r.bankWidth > 0;
    }));

  log("a ribbon that folds at a tight bend stays SOLID (each band quad is a standalone polygon)",
    (renderSrc.match(/fillRule: "nonzero"/g) || []).length >= 2 &&
    /combining[\s\S]*?folded spans into one compound path/.test(renderSrc) &&
    /function atlasRiverFillRings_/.test(renderSrc) &&
    /atlasRiverFillRings_\(group, bodyRings/.test(renderSrc));

  log("confluence water skips the per-bank chord; shoreline water still uses it",
    /function atlasRiverBodySides_/.test(renderSrc) &&
    /var bodySides = atlasRiverBodySides_\(sides, parts, opts\)/.test(renderSrc) &&
    /if \(bodySides\.joinQuad\) bodyRings\.push\(bodySides\.joinQuad\)/.test(renderSrc));

  log("source fade controls fill opacity along the thin section (not roughness amplitude)",
    /atlasRiverFillOpacities_\(bodyRings, pts, opts\.sourceWidth, opts\.mouthWidth, sourceFade\)/.test(renderSrc) &&
    /atlasRiverSourceOpacity_\(\(ta \+ tb\) \/ 2, sourceWidth, mouthWidth, sourceFade\)/.test(renderSrc));

  log("junction cuts use the crossing nearest the river endpoint (not the last ring hit)",
    /atlasRiverNearestIntersection_\(polyExt, ring, line\[line\.length - 1\]\)/.test(renderSrc) &&
    !/a >= cross\.a/.test(renderSrc));

  log("the river cuts away from the landmass (a bank band that hugs the water, fading out at the mouth)",
    /function atlasRiverGroup[\s\S]*?THE CUT: a pale bank band/.test(renderSrc) &&
    /p\.width \+ bank \* 2 \* \(1 - p\.t\) \* \(p\.width \/ mouthW\)/.test(renderSrc) &&
    /stroke: false,[\s\S]*?fillColor: opts\.bankColor/.test(renderSrc));

  log("the sea end dissolves - no hard cut, no outlined cap (the stroke shows through)",
    /THE DISSOLVE: stacked slices with falling opacity/.test(renderSrc) &&
    /fadeMul = Number\(opts\.mouthFade\)/.test(renderSrc) &&
    /fadeLen = fadeMul > 0/.test(renderSrc) &&
    /fillOpacity: q\.opacity/.test(renderSrc) &&
    /edgePts = atlasDefoldPolyline_\(atlasRiverCut_\(edge, bodyCount, jn\.at\)\)/.test(renderSrc) &&
    /if \(!\(Number\(opts\.mouthExtension\) > 0\)\) \{[\s\S]*?atlasWorldStroke_\(map, tip/.test(renderSrc) &&
    /stroke: false,[\s\S]*?fillColor: opts\.color \|\| "#8fb9cc"/.test(renderSrc));
}

// ---- behavioral: the river master control (preset <- map <- feature) ----
{
  const mapRecord = {
    style_preset: "natural",
    style_overrides: { river: { color: "#112233", roughness: 3, sourceRoughness: 0.25, mouthWidth: 9 } }
  };
  const path2 = [{ x: 0, y: 0 }, { x: 100, y: 0 }];
  const eff = api.atlasRiverStyle_(mapRecord, { mouthWidth: 12 });

  log("the master sits over the preset and under per-feature style",
    eff.color === "#112233" &&          // master over preset
    eff.mouthWidth === 12 &&            // feature over both
    eff.edgeColor === "#4c7488",        // preset fills what nobody sets
    JSON.stringify({ c: eff.color, m: eff.mouthWidth, e: eff.edgeColor }));

  log("a map without overrides is exactly the preset",
    JSON.stringify(api.atlasRiverStyle_({ style_preset: "parchment" }, null)) ===
    JSON.stringify(api.ATLAS_STYLE_PRESETS.parchment.river));

  const shape = api.atlasRiverShape_(mapRecord, { segments: 8, tension: 0.5, roughness: 0, closed: true }, { sourceWidth: 0, mouthWidth: 10 });
  log("wiggliness is a master derivation control (stored params stay, closed stays false)",
    shape.roughness === 3 && shape.sourceRoughness === 0.25 &&
    shape.sourceWidth === 0 && shape.mouthWidth === 10 &&
    shape.sourceFade === true &&
    shape.segments === 8 && shape.tension === 0.5 && shape.closed === false);

  const noSourceFadeShape = api.atlasRiverShape_({
    style_preset: "natural", style_overrides: { river: { sourceRoughness: 0.4, sourceFade: false } }
  }, {}, { sourceWidth: 0, mouthWidth: 10 });
  log("the River master can disable the thin-end fade without disabling wiggle",
    noSourceFadeShape.sourceRoughness === 0.4 && noSourceFadeShape.sourceFade === false);

  const plain = api.atlasLineDerived(path2, { segments: 8, tension: 0.5, closed: false });
  const wiggly = api.atlasLineDerived(path2, shape);
  log("turning up wiggliness makes the drawn path wigglier (and longer)",
    api.atlasPathLength(wiggly, 1) > api.atlasPathLength(plain, 1) &&
    JSON.stringify(path2) === JSON.stringify([{ x: 0, y: 0 }, { x: 100, y: 0 }]));
}

// ---- behavioral: river mouths open into the sea ----
{
  const land = {
    id: 5, feature_type: "landmass",
    geometry: {
      schemaVersion: 1, type: "Polygon",
      coordinates: [[100, 0], [300, 0], [300, 200], [100, 200]],
      params: { segments: 1, tension: 0, closed: true }
    },
    style: { haloWidths: [12, 6], halo: ["#ffffff", "#eeeeee"] }
  };
  const rec = { style_preset: "natural" };

  const mouth = api.atlasRiverMouth_({ x: 100, y: 100 }, { x: 90, y: 100 }, [land], rec, 99);
  log("a mouth at the shoreline extends through the sea bands (to their outer edge)",
    !!mouth && Math.abs(mouth.extension - 6) < 0.01 && mouth.kind === "shore",
    JSON.stringify(mouth));

  const shallow = api.atlasRiverMouth_({ x: 100, y: 100 }, { x: 98, y: 90 }, [land], rec, 99);
  log("a shallow-angled mouth extends further (it still crosses the bands exactly)",
    !!shallow && shallow.extension > 6.01,
    JSON.stringify(shallow));

  log("an inland river end gets no sea extension (the tip stays as drawn)",
    api.atlasRiverMouth_({ x: 250, y: 100 }, { x: 250, y: 90 }, [land], rec, 99) === null);

  const mainRiver = {
    id: 7, feature_type: "river",
    geometry: { schemaVersion: 1, type: "LineString", coordinates: [[0, 50], [300, 50]], params: { closed: false } }
  };
  const confluence = api.atlasRiverMouth_({ x: 150, y: 50 }, { x: 150, y: 40 }, [mainRiver], rec, 99);
  log("a confluence merges into the other river (a short extension, no outlined cap)",
    !!confluence && confluence.extension === 6 && confluence.kind === "river",
    JSON.stringify(confluence));

  log("a river never meets itself (self matches are skipped)",
    api.atlasRiverMouth_({ x: 150, y: 50 }, { x: 150, y: 40 }, [mainRiver], rec, 7) === null);
}

// ---- behavioral: the mouth dissolve (blend, never a hard cut) ----
{
  const src = [{ x: 0, y: 0 }, { x: 100, y: 0 }];
  const opts = { sourceWidth: 2, mouthWidth: 8, mouthExtension: 11, mouthKind: "shore" };
  const parts = api.atlasRiverParts_(src, { segments: 8, tension: 0.5 }, opts);
  const at = (i) => parts.points[i].x;

  log("a shoreline mouth dissolves: opaque body, then a fading tail past the mouth",
    parts.bodyCount < parts.points.length &&
    at(parts.points.length - 1) > 100,
    JSON.stringify({ bodyCount: parts.bodyCount, len: parts.points.length }));

  log("the dissolve never covers land - the opaque water reaches the coastline",
    Math.abs(at(parts.bodyCount - 1) - 100) < 0.01 &&
    parts.points.slice(parts.bodyCount).every(function (p) { return p.x >= 100 - 0.01; }),
    "bodyEnd=" + at(parts.bodyCount - 1));

  log("the ink side strokes end AT the mouth - syncing with the land's edge stroke",
    Math.abs(at(parts.inkEnd) - 100) < 0.01,
    "inkEnd=" + at(parts.inkEnd));

  const conf = api.atlasRiverParts_(src, { segments: 8, tension: 0.5 },
    { sourceWidth: 2, mouthWidth: 8, mouthExtension: 6, mouthKind: "river", mouthFadeLead: 4 });
  log("a confluence keeps original path samples; the junction renderer owns the bank cut",
    conf.bodyCount === conf.points.length && conf.points.length === api.atlasLineDerived(src, { segments: 8, tension: 0.5 }).length &&
    conf.bankCount < conf.bodyCount && conf.inkEnd === conf.bankCount - 1);

  const inland = api.atlasRiverParts_(src, { segments: 8, tension: 0.5 },
    { sourceWidth: 2, mouthWidth: 8, mouthExtension: 0 });
  log("an inland end has no dissolve - the painter closes the tip instead",
    inland.bodyCount === inland.points.length && inland.inkEnd === inland.points.length - 1);

  log("the dissolve geometry is pure derivation (deterministic, originals untouched)",
    JSON.stringify(api.atlasRiverParts_(src, { segments: 8, tension: 0.5 }, opts)) === JSON.stringify(parts) &&
    JSON.stringify(src) === JSON.stringify([{ x: 0, y: 0 }, { x: 100, y: 0 }]));
}

// ---- behavioral: the mouth junction (strokes meet flush, never cross) ----
{
  const land = {
    id: 5, feature_type: "landmass",
    geometry: {
      schemaVersion: 1, type: "Polygon",
      coordinates: [[100, 0], [300, 0], [300, 200], [100, 200]],
      params: { segments: 1, tension: 0, closed: true }
    },
    style: { coastWidth: 4, haloWidths: [12, 6], halo: ["#ffffff", "#eeeeee"] }
  };
  const river = {
    id: 7, feature_type: "river",
    geometry: { schemaVersion: 1, type: "LineString", coordinates: [[150, 100], [100, 100]], params: { closed: false } }
  };
  const rec = { style_preset: "natural" };
  const coastW = 4;

  // distance from a point to a segment (the ring's outer edge test)
  const distSeg = (p, a, b) => {
    const dx = b.x - a.x, dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / ((dx * dx + dy * dy) || 1)));
    return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
  };
  const distRing = (p, ring) => {
    let best = Infinity;
    for (let i = 1; i < ring.length; i++) best = Math.min(best, distSeg(p, ring[i - 1], ring[i]));
    return best;
  };

  const gaps = api.atlasLandmassMouthGaps_(land, [land, river], rec);
  log("the coast stroke is cut where a river crosses it (one gap at the mouth)",
    gaps.length === 1 && !!gaps[0].from && !!gaps[0].to,
    JSON.stringify(gaps));

  const gapYs = [gaps[0].from.y, gaps[0].to.y].sort((a, b) => a - b);
  log("the gap runs BANK LINE to bank line (the river's own width at the mouth)",
    Math.abs(gaps[0].from.x - 100) < 0.5 && Math.abs(gaps[0].to.x - 100) < 0.5 &&
    Math.abs(gapYs[0] - 97.75) < 0.3 && Math.abs(gapYs[1] - 102.25) < 0.3,
    JSON.stringify(gaps[0]));

  const jn = api.atlasRiverJunction_(river, land, rec);
  const ring = [[100, 0], [300, 0], [300, 200], [100, 200], [100, 0]]
    .map(function (p) { return { x: p[0], y: p[1] }; });
  log("each bank's ink ends ON the outer edge of the land stroke (never past it)",
    !!jn.left && !!jn.right &&
    Math.abs(distRing(jn.left.target, ring) - coastW / 2) < 0.05 &&
    Math.abs(distRing(jn.right.target, ring) - coastW / 2) < 0.05,
    JSON.stringify(jn));

  // a ROTATED river: each side corrects at its own crossing angle -
  // the ink runs LONGER along the bank to reach the same outer edge.
  const rotated = {
    id: 8, feature_type: "river",
    geometry: { schemaVersion: 1, type: "LineString", coordinates: [[150, 150], [100, 100]], params: { segments: 1, tension: 0, closed: false } }
  };
  const jr = api.atlasRiverJunction_(rotated, land, rec);
  const extL = Math.hypot(jr.left.target.x - jr.left.at.x, jr.left.target.y - jr.left.at.y);
  const extR = Math.hypot(jr.right.target.x - jr.right.at.x, jr.right.target.y - jr.right.at.y);
  log("a rotated river's ink still ends exactly on the outer edge - each side individually",
    Math.abs(distRing(jr.left.target, ring) - coastW / 2) < 0.05 &&
    Math.abs(distRing(jr.right.target, ring) - coastW / 2) < 0.05 &&
    extL > coastW / 2 && extR > coastW / 2 &&
    Math.abs(extL - extR) > 0.05,
    JSON.stringify({ extL: extL.toFixed(2), extR: extR.toFixed(2) }));

  // a BENT coast: the two banks see different tangents - and get
  // DIFFERENT corrections (each side individually).
  const bent = {
    id: 9, feature_type: "landmass",
    geometry: {
      schemaVersion: 1, type: "Polygon",
      coordinates: [[100, 0], [300, 0], [300, 200], [100, 200], [100, 130], [70, 100], [100, 80]],
      params: { segments: 1, tension: 0, closed: true }
    },
    style: { coastWidth: 4 }
  };
  const intoNotch = {
    id: 10, feature_type: "river",
    geometry: { schemaVersion: 1, type: "LineString", coordinates: [[150, 100], [70, 100]], params: { closed: false } }
  };
  const jb = api.atlasRiverJunction_(intoNotch, bent, rec);
  const bentRing = [[100, 0], [300, 0], [300, 200], [100, 200], [100, 130], [70, 100], [100, 80], [100, 0]]
    .map(function (p) { return { x: p[0], y: p[1] }; });
  const extB = [jb.left, jb.right].map(function (s) {
    return Math.hypot(s.target.x - s.at.x, s.target.y - s.at.y);
  }).sort((a, b) => a - b);
  log("on a bent coast the sides get DIFFERENT corrections (still each on the outer edge)",
    Math.abs(distRing(jb.left.target, bentRing) - coastW / 2) < 0.05 &&
    Math.abs(distRing(jb.right.target, bentRing) - coastW / 2) < 0.05 &&
    extB[1] - extB[0] > 0.5,
    JSON.stringify(extB.map(function (v) { return v.toFixed(2); })));

  const runs = api.atlasGappedRing_(
    [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }, { x: 0, y: 0 }],
    [{ from: { x: 100, y: 45 }, to: { x: 100, y: 55 } }]);
  const flat = [].concat.apply([], runs);
  log("a gapped coast keeps no stroke between the bank lines (and still covers the rest)",
    runs.length === 2 && flat.length > 10 &&
    flat.every(function (p) {
      return !(Math.abs(p.x - 100) < 0.01 && p.y > 46 && p.y < 54);
    }),
    "runs=" + runs.length + " pts=" + flat.length);

  const ends = runs.map(function (r) {
    return [r[0], r[r.length - 1]];
  }).reduce(function (a, b) { return a.concat(b); }, []);
  log("the coast ends EXACTLY at the bank crossings (the strokes meet, no notch)",
    ends.some(function (p) { return p.x === 100 && p.y === 45; }) &&
    ends.some(function (p) { return p.x === 100 && p.y === 55; }),
    JSON.stringify(ends));

  const riverEdge = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }];
  const riverRuns = api.atlasRiverGapRuns_(riverEdge, [
    { from: { x: 8, y: 0 }, to: { x: 12, y: 0 } }
  ]);
  log("a tributary mouth cuts a gap in the main river's near-bank outline (no transverse line)",
    riverRuns.length === 2 &&
    Math.abs(riverRuns[0][riverRuns[0].length - 1].x - 8) < 0.001 &&
    Math.abs(riverRuns[1][0].x - 12) < 0.001 &&
    riverRuns.every(function (run) { return run.length >= 2; }),
    JSON.stringify(riverRuns));

  log("an uncapped coast strokes as one run (no rivers, no gaps)",
    api.atlasGappedRing_([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }], []).length === 1);

  const twoCuts = api.atlasGappedRing_(
    [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }, { x: 0, y: 0 }],
    [{ from: { x: 100, y: 20 }, to: { x: 100, y: 30 } }, { from: { x: 50, y: 100 }, to: { x: 60, y: 100 } }]);
  log("two mouths cut two clean spans (each bank-to-bank, no hairs)",
    twoCuts.length === 3,
    "runs=" + twoCuts.length);
}

// ---- behavioral: the coast chord (the water covers land, the
// dissolve never does) ----
{
  // an edge stopping SHORT of its crossing is extended to it
  const edge = [{ x: 0, y: 0 }, { x: 8, y: 0 }];
  const cut = api.atlasRiverCut_(edge, 2, { x: 10, y: 0 });
  log("the water's edge reaches its coast crossing exactly (extended to it)",
    cut.length === 3 && cut[2].x === 10 && cut[2].y === 0,
    JSON.stringify(cut));

  // an edge OVERSHOOTING its crossing is trimmed back to it
  const over = [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 12, y: 0 }, { x: 15, y: 0 }];
  const trimmed = api.atlasRiverCut_(over, 4, { x: 10, y: 0 });
  const lastT = trimmed[trimmed.length - 1];
  log("an overshooting edge is shed back to the crossing (never past it)",
    lastT.x === 10 && lastT.y === 0 &&
    trimmed.every(function (p) { return p.x <= 10.01; }),
    JSON.stringify(trimmed));

  log("the cut is pure derivation (deterministic, the edge untouched)",
    JSON.stringify(edge) === JSON.stringify([{ x: 0, y: 0 }, { x: 8, y: 0 }]) &&
    JSON.stringify(api.atlasRiverCut_(edge, 2, { x: 10, y: 0 })) === JSON.stringify(cut));

  const multiPath = [{ x: 0, y: 0 }, { x: 100, y: 0 }];
  // Deliberately list the farther crossing last. Selection must follow
  // proximity to the mouth endpoint, not ring traversal order.
  const multiRing = [
    { x: 90, y: -2 }, { x: 90, y: 2 },
    { x: 20, y: -2 }, { x: 20, y: 2 }
  ];
  const nearest = api.atlasRiverNearestIntersection_(multiPath, multiRing, { x: 100, y: 0 });
  log("a folded bank chooses the coast crossing nearest its endpoint (not the last ring hit)",
    !!nearest && Math.abs(nearest.x - 90) < 0.001 && Math.abs(nearest.y) < 0.001,
    JSON.stringify(nearest));

  // the dissolve runs from the COAST CHORD seaward - land never
  // shows through it. A vertical coast at x=100 (chord on it), the
  // extension end out at x=111.
  const quads = api.atlasRiverFadeQuads_(
    { x: 100, y: 97 }, { x: 100, y: 103 },
    { x: 111, y: 96 }, { x: 111, y: 104 }, 8);
  const qpts = [].concat.apply([], quads.map(function (q) { return q.points; }));
  log("the dissolve starts AT the chord and covers no land (nothing inland of the coast)",
    quads.length === 8 &&
    qpts.every(function (p) { return p.x >= 99.999; }),
    "minX=" + Math.min.apply(null, qpts.map(function (p) { return p.x; })));

  log("the fade ramp falls from opaque at the chord to a whisper at the sea",
    quads[0].opacity === 1 && quads[7].opacity === 1 / 8 &&
    quads.every(function (q, i) { return i === 0 || q.opacity < quads[i - 1].opacity; }));

  log("the first slice begins exactly at the chord (the water meets the strokes' shared points)",
    quads[0].points[0].x === 100 && quads[0].points[0].y === 97 &&
    quads[0].points[3].x === 100 && quads[0].points[3].y === 103);

  log("the last slice ends at the extension cross-section",
    quads[7].points[1].x === 111 && quads[7].points[2].x === 111);

  log("mouth fade flows through the style chain (preset <- master <- feature)",
    api.atlasRiverStyle_({ style_preset: "natural" }, null).mouthFade === 3 &&
    api.atlasRiverStyle_({ style_preset: "natural", style_overrides: { river: { mouthFade: 6 } } }, null).mouthFade === 6 &&
    api.atlasRiverStyle_({ style_preset: "natural", style_overrides: { river: { mouthFade: 6 } } }, { mouthFade: 0 }).mouthFade === 0,
    JSON.stringify([
      api.atlasRiverStyle_({ style_preset: "natural" }, null).mouthFade,
      api.atlasRiverStyle_({ style_preset: "natural", style_overrides: { river: { mouthFade: 6 } } }, null).mouthFade,
      api.atlasRiverStyle_({ style_preset: "natural", style_overrides: { river: { mouthFade: 6 } } }, { mouthFade: 0 }).mouthFade
    ]));
}

// ---- behavioral: the ink traces the true outer contour ----
{
  const cross = (a1, a2, b1, b2) => {
    const dax = a2.x - a1.x, day = a2.y - a1.y;
    const dbx = b2.x - b1.x, dby = b2.y - b1.y;
    const den = dax * dby - day * dbx;
    if (!den) return false;
    const t = ((b1.x - a1.x) * dby - (b1.y - a1.y) * dbx) / den;
    const u = ((b1.x - a1.x) * day - (b1.y - a1.y) * dax) / den;
    return t > 0.002 && t < 0.998 && u > 0.002 && u < 0.998;
  };
  const selfCrosses = (pts) => {
    for (let i = 1; i < pts.length - 1; i++) {
      for (let j = i + 1; j < pts.length - 1; j++) {
        if (cross(pts[i - 1], pts[i], pts[j], pts[j + 1])) return true;
      }
    }
    return false;
  };

  // a bowtie: two segments crossing at (5,5) = one fold loop
  const bow = [{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 10, y: 0 }, { x: 0, y: 10 }];
  const flat = api.atlasDefoldPolyline_(bow);
  log("a fold loop is spliced out of the ink (it runs under the water)",
    !selfCrosses(flat) && flat.length < bow.length,
    JSON.stringify(flat));

  log("the ink's ends never move (the mouth junction point survives)",
    flat[0].x === 0 && flat[0].y === 0 &&
    flat[flat.length - 1].x === 0 && flat[flat.length - 1].y === 10);

  const clean = [{ x: 0, y: 0 }, { x: 5, y: 1 }, { x: 10, y: 0 }, { x: 15, y: 2 }];
  log("a clean edge is untouched (no fold, no change)",
    JSON.stringify(api.atlasDefoldPolyline_(clean)) === JSON.stringify(clean));

  log("the defold is pure derivation (deterministic, the edge untouched)",
    JSON.stringify(bow) === JSON.stringify([{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 10, y: 0 }, { x: 0, y: 10 }]) &&
    JSON.stringify(api.atlasDefoldPolyline_(bow)) === JSON.stringify(flat));
}

// ---- behavioral: the feel knobs are tied to the drawing's scale ----
{
  // the biggest distance of a derived line from its chord = the
  // meander amplitude
  const deviation = (a, b, params) => {
    const line = api.atlasLineDerived([a, b], params);
    const dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    return Math.max.apply(null, line.map(function (p) {
      return Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / len;
    }));
  };

  const small = deviation({ x: 0, y: 0 }, { x: 10, y: 0 }, { segments: 8, tension: 0.5, roughness: 0.4, seed: 5 });
  const big = deviation({ x: 0, y: 0 }, { x: 100, y: 0 }, { segments: 8, tension: 0.5, roughness: 0.4, seed: 5 });
  log("the wiggle is tied to the point spacing (10x the spacing, 10x the meander)",
    small > 0.01 && Math.abs(big / small - 10) < 0.6,
    JSON.stringify({ small: small.toFixed(2), big: big.toFixed(2) }));

  const wild = deviation({ x: 0, y: 0 }, { x: 10, y: 0 }, { segments: 8, tension: 0.5, roughness: 50, seed: 5 });
  log("a wild wiggle value can never break the geometry (clamped to the scale)",
    wild <= 10 * 0.6 * 1.35,
    "wild=" + wild.toFixed(2));

  // samples per point spacing: a long span beside a short one
  const uneven = api.atlasLineDerived(
    [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 100, y: 0 }],
    { segments: 4, tension: 0.5, roughness: 0 });
  const in1 = uneven.filter(function (p) { return p.x > 0.001 && p.x < 19.999; }).length;
  const in2 = uneven.filter(function (p) { return p.x > 20.001 && p.x < 99.999; }).length;
  log("curve detail samples uniformly by point spacing (long spans never go faceted)",
    in2 / in1 > 2.5 && in2 / in1 < 6,
    JSON.stringify({ shortSpan: in1, longSpan: in2 }));

  log("roughness 0 derives exactly as before (the curve is unchanged)",
    api.atlasLineDerived([{ x: 0, y: 0 }, { x: 10, y: 0 }], { segments: 8, tension: 0.5 }).length === 9);

  const thinFromSource = api.atlasRiverThinSection_(0, 10);
  const thinFromMouth = api.atlasRiverThinSection_(10, 0);
  log("thin-end section follows the half-width threshold, including flipped flow",
    thinFromSource.fromStart && Math.abs(thinFromSource.fraction - 0.5) < 0.001 &&
    thinFromMouth.fromStart === false && Math.abs(thinFromMouth.fraction - 0.5) < 0.001,
    JSON.stringify({ source: thinFromSource, flipped: thinFromMouth }));

  const straight = [{ x: 0, y: 0 }, { x: 100, y: 0 }];
  const sourceOnly = api.atlasRoughenPathEndSection_(straight, 8, "thin-source", 0.5, true);
  const mouthOnly = api.atlasRoughenPathEndSection_(straight, 8, "thin-mouth", 0.5, false);
  const sourceBoundary = sourceOnly.findIndex(function (p) { return p.x === 50 && p.y === 0; });
  log("source-only wiggle keeps endpoints and leaves the thick half unchanged",
    sourceOnly[0].x === 0 && sourceOnly[sourceOnly.length - 1].x === 100 && sourceBoundary >= 0 &&
    JSON.stringify(sourceOnly.slice(sourceBoundary)) === JSON.stringify([{ x: 50, y: 0 }, { x: 100, y: 0 }]) &&
    JSON.stringify(straight) === JSON.stringify([{ x: 0, y: 0 }, { x: 100, y: 0 }]),
    "points=" + sourceOnly.length);
  const mouthBoundary = mouthOnly.findIndex(function (p) { return p.x === 50 && p.y === 0; });
  log("after flow flip, thin-end wiggle moves to the opposite end only",
    mouthOnly[0].x === 0 && mouthOnly[mouthOnly.length - 1].x === 100 && mouthBoundary >= 0 &&
    JSON.stringify(mouthOnly.slice(0, mouthBoundary + 1)) === JSON.stringify([{ x: 0, y: 0 }, { x: 50, y: 0 }]),
    "points=" + mouthOnly.length);
  const sourceFadeOpacity = [
    api.atlasRiverSourceOpacity_(0, 0, 10, true),
    api.atlasRiverSourceOpacity_(0.25, 0, 10, true),
    api.atlasRiverSourceOpacity_(0.5, 0, 10, true),
    api.atlasRiverSourceOpacity_(0, 0, 10, false)
  ];
  const flippedFadeOpacity = [
    api.atlasRiverSourceOpacity_(1, 10, 0, true),
    api.atlasRiverSourceOpacity_(0.75, 10, 0, true),
    api.atlasRiverSourceOpacity_(0.5, 10, 0, true)
  ];
  log("opacity fades to transparent at the thin tip and reaches full by the half-width boundary",
    sourceFadeOpacity[0] === 0 && sourceFadeOpacity[1] > 0 && sourceFadeOpacity[1] < 1 &&
    sourceFadeOpacity[2] === 1 && sourceFadeOpacity[3] === 1 &&
    flippedFadeOpacity[0] === 0 && flippedFadeOpacity[1] > 0 && flippedFadeOpacity[1] < 1 && flippedFadeOpacity[2] === 1,
    JSON.stringify({ source: sourceFadeOpacity, flipped: flippedFadeOpacity }));
  const fillAlpha = api.atlasRiverFillOpacities_([{}, {}, {}, {}],
    [{ t: 0 }, { t: 0.25 }, { t: 0.5 }, { t: 0.75 }, { t: 1 }], 0, 10, true);
  log("river span fills use the source opacity ramp; fade can be switched off",
    fillAlpha[0] > 0 && fillAlpha[0] < fillAlpha[1] && fillAlpha[1] < 1 && fillAlpha[2] === 1 &&
    api.atlasRiverFillOpacities_([{}], [{ t: 0 }, { t: 1 }], 0, 10, false)[0] === 1,
    JSON.stringify(fillAlpha));

  const thinDraw = api.atlasLineDerived(straight, {
    segments: 8, tension: 0.5, roughness: 0, sourceRoughness: 0.4,
    sourceWidth: 0, mouthWidth: 10, seed: 5
  });
  const noThinDraw = api.atlasLineDerived(straight, {
    segments: 8, tension: 0.5, roughness: 0, sourceRoughness: 0,
    sourceWidth: 0, mouthWidth: 10, seed: 5
  });
  log("thin-end wiggle changes the derived river without moving either endpoint",
    api.atlasPathLength(thinDraw, 1) > api.atlasPathLength(noThinDraw, 1) &&
    thinDraw[0].x === 0 && thinDraw[0].y === 0 &&
    thinDraw[thinDraw.length - 1].x === 100 && thinDraw[thinDraw.length - 1].y === 0,
    "length=" + api.atlasPathLength(thinDraw, 1).toFixed(2));

  log("the scale-linked derivation is pure (deterministic, controls untouched)",
    JSON.stringify(api.atlasLineDerived([{ x: 0, y: 0 }, { x: 10, y: 0 }], { segments: 8, tension: 0.5, roughness: 0.4, seed: 5 })) ===
      JSON.stringify(api.atlasLineDerived([{ x: 0, y: 0 }, { x: 10, y: 0 }], { segments: 8, tension: 0.5, roughness: 0.4, seed: 5 })));
}

// ---- behavioral: an over-dragged point can never balloon the river ----
{
  const cross = (a1, a2, b1, b2) => {
    const dax = a2.x - a1.x, day = a2.y - a1.y;
    const dbx = b2.x - b1.x, dby = b2.y - b1.y;
    const den = dax * dby - day * dbx;
    if (!den) return false;
    const t = ((b1.x - a1.x) * dby - (b1.y - a1.y) * dbx) / den;
    const u = ((b1.x - a1.x) * day - (b1.y - a1.y) * dax) / den;
    return t > 0.002 && t < 0.998 && u > 0.002 && u < 0.998;
  };
  const selfCrosses = (pts) => {
    for (let i = 1; i < pts.length - 1; i++) {
      for (let j = i + 1; j < pts.length - 1; j++) {
        if (cross(pts[i - 1], pts[i], pts[j], pts[j + 1])) return true;
      }
    }
    return false;
  };

  // a reversal dragged past a long span: the classic overshoot fold
  const folded = api.atlasLineDerived(
    [{ x: 0, y: 0 }, { x: 80, y: 0 }, { x: 30, y: 2 }],
    { segments: 24, tension: 0.5, roughness: 0 });
  log("an over-dragged point can never balloon the river (fold loops are spliced out)",
    !selfCrosses(folded) && folded.length > 4,
    "points=" + folded.length);

  log("the fold guard never moves the ends (the drawn ends survive)",
    Math.hypot(folded[0].x, folded[0].y) < 0.001 &&
    Math.hypot(folded[folded.length - 1].x - 30, folded[folded.length - 1].y - 2) < 0.001);

  const clean = api.atlasLineDerived(
    [{ x: 0, y: 0 }, { x: 50, y: 20 }, { x: 100, y: 0 }],
    { segments: 8, tension: 0.5, roughness: 0 });
  log("a clean curve is untouched by the fold guard (no fold, no change)",
    !selfCrosses(clean) &&
    JSON.stringify(clean) === JSON.stringify(api.atlasLineDerived(
      [{ x: 0, y: 0 }, { x: 50, y: 20 }, { x: 100, y: 0 }],
      { segments: 8, tension: 0.5, roughness: 0 })));
}

// ---- behavioral: the source tapers to a single outline; a
// confluence joins flush with no fade ----
{
  const ribbon = api.atlasRiverRibbon([{ x: 0, y: 0 }, { x: 100, y: 0 }],
    { segments: 1, tension: 0, closed: false },
    { sourceWidth: 0, mouthWidth: 4.5 });
  log("the source tapers to a single outline (the two ink edges meet at the tip)",
    ribbon.length >= 2 &&
    Math.hypot(ribbon[0][0].x - ribbon[0][3].x, ribbon[0][0].y - ribbon[0][3].y) < 0.001,
    JSON.stringify([ribbon[0][0], ribbon[0][3]]));

  const flippedParts = api.atlasRiverParts_([{ x: 0, y: 0 }, { x: 100, y: 0 }],
    { segments: 1, tension: 0, closed: false },
    { sourceWidth: 4.5, mouthWidth: 0, mouthExtension: 0 });
  log("flow-flipped rivers preserve a real zero-width endpoint (the thin end moves)",
    flippedParts.points[0].width === 4.5 && flippedParts.points[flippedParts.points.length - 1].width === 0 &&
    api.atlasRiverShape_({ style_preset: "natural" }, {}, { sourceWidth: 4.5, mouthWidth: 0 }).mouthWidth === 0);

  // a tributary joining a wider main river
  const main = {
    id: 21, feature_type: "river",
    geometry: { schemaVersion: 1, type: "LineString", coordinates: [[0, 0], [200, 0]], params: { segments: 1, tension: 0, closed: false } },
    style: { sourceWidth: 0.4, mouthWidth: 10 }
  };
  const trib = {
    id: 22, feature_type: "river",
    geometry: { schemaVersion: 1, type: "LineString", coordinates: [[100, -60], [100, -2]], params: { segments: 1, tension: 0, closed: false } },
    style: { sourceWidth: 0.4, mouthWidth: 4.5 }
  };
  const jn = api.atlasRiverJunction_(trib, main, { style_preset: "natural" });
  log("a confluence cuts at the other river's NEAR bank (both banks, flush)",
    !!jn.left && !!jn.right &&
    jn.joinBank === "right" &&
    !!jn.centerAt && Math.abs(jn.centerAt.x - 100) < 0.1 &&
    jn.centerAt.y < 0 &&
    jn.left.at.y > -3.5 && jn.left.at.y < -1.5 &&
    jn.right.at.y > -3.5 && jn.right.at.y < -1.5 &&
    Math.abs(jn.left.at.x - jn.right.at.x) > 2,
    JSON.stringify(jn));

  log("a confluence has no stroke target - the ink simply ends at the bank",
    !!jn.left && !!jn.right && !jn.left.target && !jn.right.target);

  log("a confluence joins flush - no fade across the other river's water",
    /out\[key\] = \{[\s\S]*?at: at,[\s\S]*?station: \{ a: cross\.a, t: cross\.t/.test(renderSrc) &&
    /Number\(opts\.mouthExtension\) > 0 && opts\.mouthKind !== "river"/.test(renderSrc));

  log("the mouth side is the SAME width as the river it joins (one shared width at the merge)",
    isFinite(jn.joinWidth) && Math.abs(jn.joinWidth - 5.2) < 0.4,
    "joinWidth=" + (jn.joinWidth != null ? Number(jn.joinWidth).toFixed(2) : "none"));

  const angledPastCenter = {
    id: 23, feature_type: "river",
    geometry: { schemaVersion: 1, type: "LineString", coordinates: [[40, -80], [65, -38], [100, 2]], params: { segments: 1, tension: 0, closed: false } },
    style: { sourceWidth: 0, mouthWidth: 4.5 }
  };
  const angledJunction = api.atlasRiverJunction_(angledPastCenter, main, { style_preset: "natural" });
  log("a tributary keeps the ENTRY bank when its endpoint moves past the main centreline",
    angledJunction.joinBank === "right" &&
    angledJunction.left.at.y < 0 && angledJunction.right.at.y < 0,
    JSON.stringify(angledJunction));

  log("the source is always the hairline 0 (single outline; only the mouth end is styled)",
    api.atlasRiverStyle_({ style_preset: "natural" }, null).sourceWidth === 0 &&
    api.atlasRiverStyle_({ style_preset: "parchment" }, null).sourceWidth === 0);

  const testSides = {
    left: [{ x: 0, y: 1 }, { x: 1, y: 1 }, { x: 2, y: 1 }, { x: 3, y: 1 }, { x: 4, y: 1 }],
    right: [{ x: 0, y: -1 }, { x: 1, y: -1 }, { x: 2, y: -1 }, { x: 3, y: -1 }, { x: 4, y: -1 }]
  };
  const testParts = { points: [{}, {}, {}, {}, {}], bodyCount: 5, bankCount: 3 };
  const confluenceBody = api.atlasRiverBodySides_(testSides, testParts, {
    mouthKind: "river", mouthExtension: 6,
    centerJunction: { a: 3, t: 0.5, probe: 6 },
    inkJunctions: [{ at: { x: 2, y: 1 } }, { at: { x: 2, y: -1 } }]
  });
  log("a confluence cuts both fill sides at one shared centerline station (no angle-dependent wedge)",
    confluenceBody.bodyCount === 5 && !confluenceBody.chord &&
    confluenceBody.left.length === 4 && confluenceBody.right.length === 4 &&
    confluenceBody.left[3].x === 2.5 && confluenceBody.right[3].x === 2.5 &&
    !!confluenceBody.joinQuad && confluenceBody.joinQuad.length === 4 &&
    confluenceBody.joinQuad[1].x === 2 && confluenceBody.joinQuad[2].x === 2,
    JSON.stringify({ count: confluenceBody.bodyCount, chord: confluenceBody.chord, leftEnd: confluenceBody.left[3], joinQuad: confluenceBody.joinQuad }));

  const extendedCut = api.atlasRiverCutSidesAt_(testSides, { a: 5, t: 0.5, probe: 6 });
  log("a near-bank crossing just past the endpoint extends both fill edges by the same station",
    extendedCut.left.length === 6 && extendedCut.right.length === 6 &&
    extendedCut.left[5].x === 7 && extendedCut.right[5].x === 7,
    JSON.stringify(extendedCut.left[5]));

  const nearTail = api.atlasRiverMouth_({ x: 100, y: -4 }, { x: 100, y: -30 }, [main, trib], { style_preset: "natural" }, 22);
  log("a tributary joins anywhere across the other's water band (not just its centreline)",
    !!nearTail && nearTail.kind === "river" && nearTail.landId === 21 &&
    api.atlasRiverMouth_({ x: 100, y: -20 }, { x: 100, y: -40 }, [main, trib], { style_preset: "natural" }, 22) === null,
    JSON.stringify(nearTail));

  const overrunTrib = {
    id: 24, feature_type: "river",
    geometry: { schemaVersion: 1, type: "LineString", coordinates: [[100, -60], [100, 30]], params: { segments: 1, tension: 0, closed: false } },
    style: { sourceWidth: 0, mouthWidth: 4.5 }
  };
  const overrunMouth = api.atlasRiverMouth_({ x: 100, y: 30 }, { x: 100, y: -60 }, [main, overrunTrib], { style_preset: "natural" }, 24);
  const overrunJunction = api.atlasRiverJunction_(overrunTrib, main, { style_preset: "natural" });
  const overrunShape = api.atlasRiverShape_({ style_preset: "natural" }, overrunTrib.geometry.params);
  const overrunLine = api.atlasLineDerived(
    overrunTrib.geometry.coordinates.map(function (p) { return { x: p[0], y: p[1] }; }), overrunShape);
  const overrunTotal = api.atlasPathLength(overrunLine, 1) || 1;
  var overrunWalked = 0;
  const overrunPts = overrunLine.map(function (p, i) {
    if (i > 0) overrunWalked += api.atlasDistance(overrunLine[i - 1], p, 1);
    return { x: p.x, y: p.y, width: overrunJunction.joinWidth * (overrunWalked / overrunTotal) };
  });
  const overrunSides = api.atlasRiverSides_(overrunPts, overrunPts.map(function (p) { return p.width; }));
  const overrunParts = api.atlasRiverParts_(
    overrunTrib.geometry.coordinates.map(function (p) { return { x: p[0], y: p[1] }; }),
    overrunShape,
    { sourceWidth: 0, mouthWidth: overrunJunction.joinWidth, mouthExtension: 6, mouthKind: "river", mouthFadeLead: 4 });
  const overrunBody = api.atlasRiverBodySides_(overrunSides, overrunParts, {
    mouthKind: overrunMouth.kind,
    mouthExtension: 6,
    centerJunction: overrunJunction.centerAt,
    inkJunctions: [overrunJunction.left, overrunJunction.right]
  });
  log("a mouth dragged beyond the receiver is still detected at the final-span crossing",
    !!overrunMouth && overrunMouth.kind === "river" && overrunMouth.landId === 21 &&
    !!overrunJunction.centerAt && overrunJunction.centerAt.y < 0,
    JSON.stringify({ mouth: overrunMouth, centerAt: overrunJunction.centerAt }));
  log("confluence parts preserve original path indices for the centerline cutoff",
    overrunParts.points.length === overrunLine.length &&
    overrunParts.bodyCount === overrunLine.length &&
    overrunParts.bankCount < overrunParts.bodyCount,
    JSON.stringify({ parts: overrunParts.points.length, line: overrunLine.length, bank: overrunParts.bankCount }));
  log("the overrun fixture's painted fill ends at the near bank, not at the dragged endpoint",
    overrunBody.left[overrunBody.left.length - 1].y < 0 &&
    overrunBody.right[overrunBody.right.length - 1].y < 0 &&
    overrunBody.left[overrunBody.left.length - 1].y < 5 &&
    overrunBody.right[overrunBody.right.length - 1].y < 5,
    JSON.stringify({ leftEnd: overrunBody.left[overrunBody.left.length - 1], rightEnd: overrunBody.right[overrunBody.right.length - 1] }));
}

// ---- behavioral: the painted band is a QUAD UNION - it can never
// balloon into blobs, however the ribbon folds or widens ----
{
  // the band as the painter builds it: left/right cut sides -> rings
  const quads = api.atlasRiverQuadRings_(
    [{ x: 0, y: 1 }, { x: 10, y: 1 }, { x: 20, y: 1 }],
    [{ x: 0, y: -1 }, { x: 10, y: -1 }, { x: 20, y: -1 }]);
  log("the band paints overlapping span quads (no antialias hairlines between fills)",
    quads.length === 2 && quads.every(function (r) { return r.length === 4; }) &&
    quads[0][1].x > quads[1][0].x,
    "rings=" + quads.length + " overlap=" + (quads[0][1].x - quads[1][0].x).toFixed(2));

  const callStart = api.atlasRiverPolygonCalls_().length;
  api.atlasRiverFillRings_({ addLayer: function () {} }, quads, { fillColor: "#123456" });
  const painted = api.atlasRiverPolygonCalls_().slice(callStart);
  log("each quad is passed to Leaflet as its own flat polygon (never as a hole ring)",
    painted.length === quads.length && painted.every(function (call) {
      return call.latlngs.length === 4 && call.latlngs.every(function (p) {
        return p && !Array.isArray(p) && isFinite(p.lat) && isFinite(p.lng);
      });
    }),
    "polygonCalls=" + painted.length);

  // a folded ribbon's fill is segmented: no primitive spans the whole
  // path, so a path-wide lobe cannot be filled as one giant shape.
  const folded = api.atlasRiverQuadRings_(
    [{ x: 0, y: 5 }, { x: 40, y: 5 }, { x: 4, y: 6 }, { x: 4, y: 30 }],
    [{ x: 0, y: -5 }, { x: 40, y: -5 }, { x: 4, y: -4 }, { x: 4, y: 20 }]);
  const maxSpan = folded.reduce(function (max, r) {
    const xs = r.map(function (p) { return p.x; });
    const ys = r.map(function (p) { return p.y; });
    return Math.max(max, Math.max.apply(null, xs) - Math.min.apply(null, xs),
      Math.max.apply(null, ys) - Math.min.apply(null, ys));
  }, 0);
  log("a fold is painted as local spans, not one path-wide lobe",
    folded.length > 2 && folded.every(function (r) { return r.length === 4; }) && maxSpan <= 42,
    "rings=" + folded.length + " maxSpan=" + maxSpan.toFixed(1));

  // the sliver: sides cut at different crossings still close exactly
  const sliver = api.atlasRiverQuadRings_(
    [{ x: 0, y: 5 }, { x: 40, y: 5 }, { x: 42, y: 5 }],
    [{ x: 0, y: -5 }, { x: 40, y: -5 }]);
  log("sides cut at their own crossings close with one sliver ring (the chord)",
    sliver.length === 2 && sliver[1].length === 3 &&
    sliver[1][sliver[1].length - 1].x === 40 && sliver[1][sliver[1].length - 1].y === -5,
    JSON.stringify(sliver[1]));
}

// ---- behavioral: the land master (edge stroke + sea bands) ----
{
  const land = api.atlasLandStyle_({
    style_preset: "natural",
    style_overrides: { land: { coast: "#112233", haloWidths: [30, 10] } }
  }, { coastWidth: 9 }, "land");
  log("the land master sits over the preset and under per-feature style",
    land.coast === "#112233" &&
    land.coastWidth === 9 &&
    JSON.stringify(land.haloWidths) === JSON.stringify([30, 10]) &&
    land.texture === api.ATLAS_STYLE_PRESETS.natural.land.texture,
    JSON.stringify({ c: land.coast, w: land.coastWidth, hw: land.haloWidths }));

  log("band edits never mutate the preset arrays (style swaps touch no data)",
    JSON.stringify(api.ATLAS_STYLE_PRESETS.natural.land.haloWidths) === JSON.stringify([22, 13, 6]) &&
    JSON.stringify(api.atlasLandStyle_({ style_preset: "natural" }, null, "land").haloWidths) ===
      JSON.stringify([22, 13, 6]));
}

// ---- source contracts: painted curves and regions ----
{
  log("roads and rivers derive from control points (curves for roads, ribbons for rivers)",
    /function atlasRoadGroup\(map, coords, opts\)[\s\S]*?opts\.shape \? atlasLineDerived\(coords, opts\.shape\) : coords/.test(renderSrc) &&
    /function atlasRiverGroup\(map, coords, opts\)[\s\S]*?atlasRiverParts_\(coords, opts\.shape \|\| \{\}/.test(renderSrc) &&
    /function atlasRiverParts_\(controlPoints, params, opts\)[\s\S]*?center = atlasLineDerived\(controlPoints, params \|\| \{\}\)/.test(renderSrc));

  log("regions paint a translucent wash under a dashed world-unit boundary",
    /function atlasRegionGroup\(map, feature\)/.test(renderSrc) &&
    /stroke: false/.test(renderSrc) &&
    /fillOpacity: style\.washOpacity/.test(renderSrc) &&
    /atlasWorldStroke_\(map, boundary, style\.boundaryWidth \|\| 1\.3, style\.boundaryDash \|\| "9 6"\)/.test(renderSrc) &&
    /noClip: true/.test(renderSrc));

  log("both style presets carry a region style (style swaps never touch geometry)",
    !!api.ATLAS_STYLE_PRESETS.natural.region && !!api.ATLAS_STYLE_PRESETS.parchment.region &&
    !("coordinates" in api.ATLAS_STYLE_PRESETS.natural.region));
}

// ---- behavioral: scatter brush (spec 7.2: persistent seed) ----
{
  const area = [
    { x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }, { x: 0, y: 300 }
  ];
  const params = {
    segments: 4, tension: 0.5, roughness: 0, closed: true,
    scatter: { assetId: "pine_green", seed: "western-wood", density: 0.6, spacing: 30 }
  };
  const a = api.atlasScatterStamps_(area, params);
  const b = api.atlasScatterStamps_(area, params);
  log("a scatter feature re-derives its arrangement exactly from the stored seed",
    a.length > 0 && JSON.stringify(a) === JSON.stringify(b));

  log("scattered stamps carry the brush asset (the feature never stores generated positions)",
    a.every(function (p) { return p.assetId === "pine_green" && p.at && p.scale > 0; }) &&
    !("coordinates" in params.scatter));

  const reseeded = api.atlasScatterStamps_(area, Object.assign({}, params, {
    scatter: Object.assign({}, params.scatter, { seed: "eastern-pines" })
  }));
  log("a different seed scatters differently (the seed is the arrangement)",
    JSON.stringify(reseeded) !== JSON.stringify(a));
}

// ---- uploads join the bundled registry shape (spec 7.1) ----
{
  api.atlasRegisterUserAssets_([
    { id: 7, name: "My tower", category: "uploads", w: 60, h: 90, source_url: "https://x.test/tower.svg" }
  ]);
  const up = api.atlasAssetById_(7);
  const bundled = api.atlasAssetById_("pine_green") || api.atlasAssetById_(Object.keys(api.ATLAS_ASSETS)[0]);
  log("uploaded assets resolve through the same lookup as bundled ones",
    up && up.w === 60 && up.h === 90 && api.atlasAssetSrc_(up) === "https://x.test/tower.svg" &&
    !!bundled && api.atlasAssetSrc_(bundled).indexOf("data:image/svg+xml") === 0);
}

// ---- behavioral: the paint stack (sea -> land -> water -> terrain ->
// trees -> buildings -> overlays), ranked NEVER by creation order ----
{
  const byCat = (c) => Object.keys(api.ATLAS_ASSETS).find(function (id) {
    return api.ATLAS_ASSETS[id].category === c;
  });
  const rank = (f) => api.atlasFeatureZRank_(f);
  const asset = (id) => ({ feature_type: "asset", geometry: { params: { assetId: id } } });
  const scatter = (id) => ({ feature_type: "scatter", geometry: { params: { scatter: { assetId: id } } } });
  const ranks = [
    rank({ feature_type: "landmass" }),
    rank({ feature_type: "river" }),
    rank({ feature_type: "lake" }),
    rank({ feature_type: "road" }),
    rank(asset(byCat("terrain"))),
    rank(asset(byCat("vegetation"))),
    rank(asset(byCat("settlements"))),
    rank({ feature_type: "region" }),
    rank({ feature_type: "label" })
  ];
  log("the stacking is sea < land < rivers/lakes < mountains < trees < buildings < overlays",
    ranks.every(function (v, i) { return i === 0 || ranks[i - 1] < v; }),
    ranks.join(","));

  log("scatter brushes stack with their asset's category (trees scatter with trees)",
    rank(scatter(byCat("vegetation"))) === rank(asset(byCat("vegetation"))) &&
    rank(scatter(byCat("terrain"))) === rank(asset(byCat("terrain"))));

  log("unknown and uploaded assets stack just under buildings",
    api.atlasAssetCategoryRank_("uploads") === 75 &&
    rank(asset("no-such-asset")) === 75);
}

// ---- source contracts: the pane stack ----
{
  log("panes stack sea < vectors/stamps < overlays < editor chrome",
    /map\.createPane\("atlasWaterHalo"\)\.style\.zIndex = 390;/.test(renderSrc) &&
    /map\.createPane\("atlasOverlay"\)\.style\.zIndex = 650;/.test(renderSrc) &&
    /map\.createPane\("atlasEditorPane"\)\.style\.zIndex = 660;/.test(renderSrc));

  log("coast strokes share the vector group (a river cuts the coast, stamps cover it)",
    !/pane: "atlasShore"/.test(renderSrc) &&
    /function atlasLandmassGroup[\s\S]*?3\. crisp shoreline on top of the fill[\s\S]*?atlasWorldStroke_\(map, shore/.test(renderSrc));

  log("region washes and boundaries are OVERLAYS above the painting",
    /function atlasRegionGroup[\s\S]*?pane: "atlasOverlay"[\s\S]*?pane: "atlasOverlay"/.test(renderSrc));

  log("painted labels live in the overlay pane's SVG (text reads over the washes)",
    /var labelRoot = overlayPane\.querySelector\("svg"\)/.test(renderSrc) &&
    /labelRoot\.appendChild\(el\)/.test(renderSrc) &&
    !/placeLabel_\(el\);\s*svgRoot\.appendChild/.test(renderSrc));
}

console.log("\n== scatter brush (spec 7.2: persistent seed) ==");

const region = [
  { x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }, { x: 0, y: 300 }
];

const s1 = api.atlasScatterInRegion(region, { seed: "western-wood", density: 0.5, spacing: 30 });
const s2 = api.atlasScatterInRegion(region, { seed: "western-wood", density: 0.5, spacing: 30 });
const s3 = api.atlasScatterInRegion(region, { seed: "eastern-pines", density: 0.5, spacing: 30 });

log("the same seed reproduces the identical arrangement after reload",
  JSON.stringify(s1) === JSON.stringify(s2));

log("different seeds scatter differently",
  JSON.stringify(s1) !== JSON.stringify(s3));

log("every scattered item lands inside the region",
  s1.length > 0 && s1.every(function (p) { return api.atlasPointInRing(p.at, region); }));

log("spacing is respected (items never overlap)",
  s1.every(function (p, i) {
    return s1.every(function (q, j) {
      return i === j || Math.hypot(p.at.x - q.at.x, p.at.y - q.at.y) >= 30 * 0.999;
    });
  }));

log("size and rotation variation stay inside their envelopes",
  s1.every(function (p) { return p.scale >= 0.7 && p.scale <= 1.3 && Math.abs(p.rotation) <= 6; }));

log("point-in-ring separates inside from outside",
  api.atlasPointInRing({ x: 200, y: 150 }, region) &&
  !api.atlasPointInRing({ x: 500, y: 150 }, region));

log("empty or degenerate regions scatter nothing",
  api.atlasScatterInRegion([], { seed: 1 }).length === 0 &&
  api.atlasScatterInRegion([{ x: 0, y: 0 }], { seed: 1 }).length === 0);

console.log("\n== bundled asset library (spec 7.1: licence-safe, well-formed) ==");

const assetIds = Object.keys(api.ATLAS_ASSETS);
log("the starter library covers terrain, vegetation, settlements, landmarks",
  new Set(assetIds.map(function (id) { return api.ATLAS_ASSETS[id].category; })).size >= 3 &&
  assetIds.length >= 8);

log("every asset is a complete standalone SVG with a viewBox and size",
  assetIds.every(function (id) {
    var a = api.ATLAS_ASSETS[id];
    return /^<svg /.test(a.svg) && /viewBox=/.test(a.svg) && a.svg.slice(-6) === "</svg>" &&
      a.w > 0 && a.h > 0 && a.name && a.category;
  }));

log("assets carry no external references (they must load from data URIs)",
  assetIds.every(function (id) {
    return !/href=|url\(|http/.test(api.ATLAS_ASSETS[id].svg.replace(/xmlns='[^']*'/, ""));
  }));

console.log("\n== terrain textures (spec 7.3) ==");

const texIds = Object.keys(api.ATLAS_TEXTURE_DEFS);
log("the texture set covers grass, forest, sand, water, mountain",
  ["grass", "forest", "sand", "water", "mountain"].every(function (k) {
    return texIds.indexOf(k) !== -1;
  }));

log("every texture is authored in 0-1 tile space with a positive world-unit tile",
  texIds.every(function (k) {
    var t = api.ATLAS_TEXTURE_DEFS[k];
    return Number(t.tileUnits) > 0 && t.content.length > 0 && !/<pattern/.test(t.content);
  }));

log("textures are data, not markup fragments (the renderer builds patterns)",
  texIds.every(function (k) { return typeof api.ATLAS_TEXTURE_DEFS[k].content === "string"; }));

console.log("\n== asset packs (imported artwork joins the same registry) ==");

log("the registry is pack-aware (bundled starter pack exists)",
  Array.isArray(api.ATLAS_ASSET_PACKS) &&
  api.ATLAS_ASSET_PACKS.some(function (p) { return p.id === "starter" && p.builtin; }));

log("every asset resolves to a registered pack",
  assetIds.every(function (id) {
    var packId = api.atlasAssetPackId(api.ATLAS_ASSETS[id]);
    return api.ATLAS_ASSET_PACKS.some(function (p) { return p.id === packId; });
  }));

log("pack summaries carry ids, names and counts for the library UI",
  api.atlasAssetPackSummary().every(function (s) {
    return s.id && s.name && s.count >= 0 && Array.isArray(s.assetIds);
  }) && api.atlasAssetPackSummary().reduce(function (n, s) { return n + s.count; }, 0) === assetIds.length);

console.log("\n== visual style presets (spec 7.6) ==");

const presets = api.ATLAS_STYLE_PRESETS;
log("natural and parchment presets exist (spec: prioritise these two)",
  presets.natural && presets.parchment);

log("every preset carries the full style surface (sea/land/lake/field/river/road/labels)",
  ["natural", "parchment"].every(function (k) {
    var p = presets[k];
    return p.sea && p.land && p.lake && p.field && p.river && p.road &&
      p.labelTone && typeof p.assetFilter === "string" && p.styleClass;
  }));

log("every preset texture reference resolves to a real texture",
  ["natural", "parchment"].every(function (k) {
    var p = presets[k];
    return [p.land, p.lake, p.field].every(function (s) {
      return !!api.ATLAS_TEXTURE_DEFS[s.texture];
    });
  }));

// THE spec 7/7.6 rule: changing style must never change coordinates,
// road lengths or Codex relationships. Presets are PURE STYLE - if a
// coordinate ever sneaks into one, this pin fails.
log("style presets are pure style - they carry NO coordinates or lengths",
  ["natural", "parchment"].every(function (k) {
    var str = JSON.stringify(presets[k]);
    return !/"x"\s*:|"y"\s*:|coordinates|controlPoints|distance|codex/i.test(str);
  }));

console.log("\n== painted map world (artwork and type live in the SVG) ==");

log("stamps and labels are painted into the map's SVG world",
  /function atlasStampLayer\(/.test(renderSrc) &&
  /createElementNS\("http:\/\/www\.w3\.org\/2000\/svg", "image"\)/.test(renderSrc) &&
  /createElementNS\("http:\/\/www\.w3\.org\/2000\/svg", "text"\)/.test(renderSrc));

log("no HTML markers or divIcons carry artwork or labels (they pop on zoom)",
  !/function atlasAssetMarker|function atlasLabelMarker|L\.divIcon|L\.marker\(/.test(renderSrc));

log("painted labels scale in map units with stroke halos (spec 7.5)",
  /ATLAS_LABEL_STYLES/.test(renderSrc) &&
  /paint-order/.test(renderSrc) &&
  /fontSize: style\.fontSize/.test(renderSrc) &&
  /var fontSize = d\.fontSize \* ppu/.test(renderSrc));

log("the paint layer keeps sizes exact after zoom animations",
  /map\.on\("zoomend viewreset atlasreproject"/.test(renderSrc));

log("stamps and labels resize IN PLACE on zoom (no rebuild, no image re-decode)",
  /function reposition_\(\)/.test(renderSrc) &&
  /el\.__atlas = \{/.test(renderSrc) &&
  /map\.on\("zoomend viewreset atlasreproject", function \(\) \{\s*if \(elements\.length\) reposition_\(\);/.test(renderSrc));

log("every drawn stroke is sized in map units and rescales on zoom (no px pops)",
  /function atlasWorldStroke_\(/.test(renderSrc) &&
  /map\.on\("zoomend", function \(\) \{[\s\S]*?setStyle\(atlasStrokeStyle_/.test(renderSrc) &&
  (renderSrc.match(/atlasWorldStroke_\(map, /g) || []).length >= 6);

log("every stroke is sized in map units - road casing/fill and the river's ink edges",
  /function atlasRoadGroup\([\s\S]*?atlasWorldStroke_\(map, casing, weight \+ 2\.5, opts\.dashArray[\s\S]*?atlasWorldStroke_\(map, fill, weight, opts\.dashArray/.test(renderSrc) &&
  /function atlasRiverGroup\([\s\S]*?atlasWorldStroke_\(map, ink, opts\.edgeWidth \|\| 0\.7\)/.test(renderSrc));

log("vector geometry is never view-clipped (clipping re-anchors texture patterns and re-phases dashes)",
  (renderSrc.match(/noClip: true/g) || []).length >= 8,
  (renderSrc.match(/noClip: true/g) || []).length + " shapes");

// ---- behavioral: the derived ring closes where it starts ----
{
  const square = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
  const closedOk = function (r) {
    return r.length > 2 && r[0].x === r[r.length - 1].x && r[0].y === r[r.length - 1].y;
  };
  const plain = api.atlasCoastlineDerived(square, {});
  const rough = api.atlasCoastlineDerived(square, { roughness: 2, seed: 3 });
  log("closed rings close their outline with and without roughness",
    closedOk(plain) && closedOk(rough),
    "plain=" + closedOk(plain) + " rough=" + closedOk(rough));
  log("open paths stay open (roads/rivers gain no closing edge)",
    !closedOk(api.atlasCoastlineDerived(square, { closed: false })));
}

console.log("");
console.log(passed + " passed, " + failed + " failed");
if (failed) process.exit(1);
