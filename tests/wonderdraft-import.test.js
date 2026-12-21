"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8").replace(/\r\n/g, "\n");
const adapter = new Function(read("scripts/wonderdraft-import.html") + "\nreturn { parseWonderdraft, buildWonderdraftCandidates, buildWonderdraftReviewCandidates, buildWonderdraftImportFeatures, readWonderdraftImageFormat, readWonderdraftPngDimensions };\n")();
const fixture = read("tests/fixtures/wonderdraft/Blotchen.wonderdraft_map.txt");
const migration = [
  "migrations/20261219_add_wonderdraft_map_revisions.sql",
  "migrations/20261219_commit_wonderdraft_map_revision.sql",
  "migrations/20261219_set_wonderdraft_candidate_link.sql"
].map(read).join("\n");
const atlasService = read("scripts/supabase-atlas.html");
const importUi = read("scripts/atlas-wonderdraft.html");

let passed = 0;
let failed = 0;

function log(name, ok) {
  if (ok) passed++;
  else failed++;
  console.log((ok ? "PASS" : "FAIL") + ": " + name);
}

let parsed = null;
try { parsed = adapter.parseWonderdraft(fixture); } catch (error) {
  console.error("Fixture parse failed:", error.message, "at", error.offset);
}

log("the extracted Blotchen v15 file parses without eval as the verified map structure",
  !!parsed && parsed.sourceVersion === 15 && parsed.width === 3840 && parsed.height === 2160 &&
  parsed.labels.length === 5 && parsed.symbols.length === 17 && parsed.paths.length === 4 &&
  parsed.territories.length === 1 && parsed.scale === null);

log("Vector2 positions, quoted path point strings, and path offsets normalize to source pixels",
  !!parsed && Math.abs(parsed.labels[0].x - 2458.1) < 0.001 &&
  parsed.paths.map((path) => path.points.length).join(",") === "20,11,13,11" &&
  Math.abs(parsed.paths[0].lengthPixels - 1684.86) < 0.02 &&
  Math.abs(parsed.paths[0].points[0].x - 2429.53846) < 0.01);

if (parsed) {
  const review = adapter.buildWonderdraftCandidates(parsed);
  const settlementCandidates = review.candidates.filter((candidate) => candidate.kind === "settlement");
  const labels = review.candidates.filter((candidate) => candidate.kind === "label");
  const territory = review.candidates.filter((candidate) => candidate.kind === "territory")[0];
  log("candidate building keeps decorative trees out of location creation and suggests reviewable pairs",
    review.decorativeSymbolCount === 15 && settlementCandidates.length === 2 &&
    settlementCandidates.every((candidate) => !!candidate.suggestedLabelId) && labels.length === 5 &&
    !!territory && territory.suggestedLabelIds.indexOf("label:2") !== -1);

  const firstReview = adapter.buildWonderdraftReviewCandidates(parsed, []);
  const placeCandidates = firstReview.candidates.filter((candidate) => candidate.kind === "place");
  log("the Blotchen review presents five named places, pairs the two settlement icons, and retains territory review",
    placeCandidates.length === 5 && placeCandidates.filter((candidate) => candidate.symbolIndex != null).length === 2 &&
    placeCandidates[0].symbolIndex === 0 && !!firstReview.candidates.filter((candidate) => candidate.kind === "territory").length &&
    firstReview.decorativeSymbolCount === 15 && firstReview.diff.added === 27);
  const existingRows = adapter.buildWonderdraftImportFeatures(parsed, {
    candidates: firstReview.candidates.map((candidate) => Object.assign({}, candidate, { action: "ignore" })),
    fingerprints: firstReview.fingerprints
  }).map((row, index) => Object.assign({}, row, {
    id: index + 1,
    map_id: 1,
    source_revision_id: 10,
    codex_entity_id: row.feature_type === "wonderdraft_label" ? 77 : null
  }));
  const nextReview = adapter.buildWonderdraftReviewCandidates(parsed, existingRows);
  const firstPlace = nextReview.candidates.filter((candidate) => candidate.kind === "place")[0];
  const reimportRows = adapter.buildWonderdraftImportFeatures(parsed, {
    candidates: nextReview.candidates.map((candidate) => Object.assign({}, candidate, { action: "keep" })),
    fingerprints: nextReview.fingerprints
  });
  log("reimport matches source fingerprints, reports diffs, and preserves Codex links only by explicit mode",
    nextReview.diff.added === 0 && nextReview.diff.changed === 0 && nextReview.diff.removed === 0 &&
    nextReview.diff.unchanged === existingRows.length && firstPlace.existingCodexId === 77 &&
    reimportRows.filter((row) => row.codex_link_mode === "preserve").length === reimportRows.length);

  const labelFeature = reimportRows.filter((row) => row.feature_type === "wonderdraft_label")[0];
  const pathFeature = reimportRows.filter((row) => row.feature_type === "wonderdraft_path")[0];
  log("stored Atlas geometry flips Wonderdraft top-origin Y into Atlas bottom-origin coordinates",
    Math.abs(labelFeature.geometry.coordinates[0][1] - (parsed.height - parsed.labels[0].y)) < 0.001 &&
    Math.abs(pathFeature.geometry.coordinates[0][1] - (parsed.height - parsed.paths[0].points[0].y)) < 0.001);

  const renamedFixture = fixture.replace('"text": "Razoredge"', '"text": "Razoredge North"');
  const renamedMap = adapter.parseWonderdraft(renamedFixture);
  const renamedReview = adapter.buildWonderdraftReviewCandidates(renamedMap, existingRows);
  const renamedPlace = renamedReview.candidates.filter((candidate) => candidate.labelIndex === 0)[0];
  let renamedCandidateNeedsReview = false;
  try {
    adapter.buildWonderdraftImportFeatures(renamedMap, {
      candidates: renamedReview.candidates.map((candidate) => Object.assign({}, candidate, {
        action: candidate.id === "place-label:0" ? "review" : "ignore"
      })),
      fingerprints: renamedReview.fingerprints
    });
  } catch (_) { renamedCandidateNeedsReview = true; }
  log("renaming a Wonderdraft label creates a review-required candidate instead of silently inheriting its old Codex link",
    renamedReview.diff.added === 1 && renamedReview.diff.removed === 1 &&
    !!renamedPlace && renamedPlace.pairChanged && renamedPlace.diffStatus === "changed" && renamedCandidateNeedsReview);

  const unresolvedReview = adapter.buildWonderdraftReviewCandidates(parsed, []);
  let unresolvedRejected = false;
  try { adapter.buildWonderdraftImportFeatures(parsed, { candidates: unresolvedReview.candidates, fingerprints: unresolvedReview.fingerprints }); }
  catch (_) { unresolvedRejected = true; }
  log("feature generation refuses to persist candidates that have not been explicitly reviewed",
    unresolvedRejected);
}

function rejects(input) {
  try { adapter.parseWonderdraft(input); return false; } catch (_) { return true; }
}

log("the parser rejects malformed, non-finite, oversized and unsupported-version input",
  rejects("{ \"version\": 15, \"map_width\": Vector2(1,2) }") &&
  rejects("{ \"version\": 99, \"map_width\": 100, \"map_height\": 100 }") &&
  rejects("{ \"version\": 15, \"map_width\": NaN, \"map_height\": 100 }") &&
  rejects("{ \"version\": 15, \"map_width\": 100, \"map_height\": 100, \"labels\": [") &&
  rejects("{ \"version\": 15, \"map_width\": 100, \"map_height\": 100, \"labels\": {} }") &&
  rejects("{ \"version\": 15, \"map_width\": 100, \"map_height\": 100, \"territories\": [] }"));

log("the additive migration retains source hashes/files, revision history, and a private map bucket",
  /CREATE TABLE IF NOT EXISTS atlas_map_revisions/.test(migration) &&
  /source_hash TEXT NOT NULL/.test(migration) &&
  /image_hash TEXT NOT NULL/.test(migration) &&
  /source_storage_path TEXT NOT NULL/.test(migration) &&
  /CREATE TABLE IF NOT EXISTS atlas_feature_versions/.test(migration) &&
  /VALUES \('wonderdraft-maps', 'wonderdraft-maps', FALSE/.test(migration));

log("revision feature changes and activation commit atomically while Codex links are preserved unless explicitly changed",
  /CREATE OR REPLACE FUNCTION commit_atlas_map_revision/.test(migration) &&
  /ON CONFLICT \(feature_id, map_revision_id\) DO NOTHING/.test(migration) &&
  /WHEN link_mode = 'clear' THEN NULL\s+ELSE existing_feature\.codex_entity_id/.test(migration) &&
  /CREATE OR REPLACE FUNCTION set_atlas_wonderdraft_candidate_link/.test(migration) &&
  /_sbDefine\('commitAtlasMapRevision'/.test(atlasService) &&
  /_sbDefine\('setAtlasWonderdraftCandidateLink'/.test(atlasService));

log("the UI uploads private source files and opens the same map for reviewed reimport",
  /wonderdraft-maps"\)\.upload\(path, file/.test(importUi) &&
  /createSignedUrl\(revision\.image_storage_path/.test(atlasService) &&
  /function atlasBeginWonderdraftImport_\(mapId\)/.test(importUi) &&
  /function atlasSaveWonderdraftImport_\(\)/.test(importUi) &&
  /candidate\.pairChanged/.test(importUi));

log("the import UI accepts PNG, JPEG, and WebP and uploads with detected MIME types",
  /accept="\.png,\.jpg,\.jpeg,\.webp,image\/png,image\/jpeg,image\/webp"/.test(importUi) &&
  /imageFormat === "jpeg" \? "jpg" : imageFormat/.test(importUi) &&
  /imageFormat === "jpeg" \? "image\/jpeg" : "image\/" \+ imageFormat/.test(importUi) &&
  /atlasDecodeWonderdraftImage_\(state\.imageUrl\)/.test(importUi));

{
  const png = new Uint8Array(24);
  png.set([137, 80, 78, 71, 13, 10, 26, 10], 0);
  png.set([73, 72, 68, 82], 12);
  png.set([0, 0, 15, 0], 16); // 3840
  png.set([0, 0, 8, 112], 20); // 2160
  const dimensions = adapter.readWonderdraftPngDimensions(png);
log("PNG dimension validation reads the full-canvas IHDR for pixel registration",
    dimensions.width === 3840 && dimensions.height === 2160);
}

{
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const jpeg = new Uint8Array([255, 216, 255, 224]);
  const webp = new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80]);
  log("image format detection accepts PNG, JPEG, and WebP signatures",
    adapter.readWonderdraftImageFormat(png) === "png" &&
    adapter.readWonderdraftImageFormat(jpeg) === "jpeg" &&
    adapter.readWonderdraftImageFormat(webp) === "webp");
}

console.log("");
console.log(passed + " passed, " + failed + " failed");
if (failed) process.exit(1);
