"use strict";

// Atlas data layer: schema, CRUD and the autosave channel. The pins
// guard the data-security house rules (spec A.16 + app-wide): deletes
// are soft and all-or-nothing, every save is revision-checked, Codex
// rows are only ever REFERENCED (never removed through Atlas), and
// the migrations stay purely additive.

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8").replace(/\r\n/g, "\n");

const schemaSql = read("migrations/20261211_create_atlas_tables.sql");
const rlsSql = read("migrations/20261211_enable_atlas_rls.sql");
const assetsSql = read("migrations/20261211_create_atlas_assets.sql");
const styleSql = read("migrations/20261214_add_atlas_maps_style_overrides.sql");
const atlasStorageSql = read("migrations/20261217_create_atlas_storage_bucket.sql");
const crudSrc = read("scripts/supabase-atlas.html");
const saveMgrSrc = read("scripts/save-manager.html");
const workspaceSrc = read("scripts/atlas-workspace.html");
const indexSrc = read("Index.html");
const clientSrc = read("Client.html");

let passed = 0;
let failed = 0;

function log(name, ok, detail) {
  if (ok) passed++;
  else failed++;
  console.log((ok ? "PASS" : "FAIL") + ": " + name + (detail && !ok ? " -- " + detail : ""));
}

// ---- schema ----

log("atlas_maps carries ownership, calibration, style and safety columns",
  /CREATE TABLE IF NOT EXISTS atlas_maps/.test(schemaSql) &&
  /series_id BIGINT NOT NULL REFERENCES series\(id\)/.test(schemaSql) &&
  /owner_location_id BIGINT REFERENCES codex_entities\(id\) ON DELETE SET NULL/.test(schemaSql) &&
  /units_per_map_unit NUMERIC/.test(schemaSql) &&
  /style_preset TEXT NOT NULL DEFAULT 'natural'/.test(schemaSql) &&
  /deleted_at TIMESTAMPTZ/.test(schemaSql) &&
  /revision INT NOT NULL DEFAULT 1/.test(schemaSql));

log("atlas_layers is the AE-style display stack (type/order/visibility/lock/opacity/zoom-range)",
  /CREATE TABLE IF NOT EXISTS atlas_layers/.test(schemaSql) &&
  /layer_type TEXT NOT NULL DEFAULT 'artwork'/.test(schemaSql) &&
  /position INT NOT NULL DEFAULT 0/.test(schemaSql) &&
  /visible BOOLEAN NOT NULL DEFAULT TRUE/.test(schemaSql) &&
  /locked BOOLEAN NOT NULL DEFAULT FALSE/.test(schemaSql) &&
  /opacity NUMERIC NOT NULL DEFAULT 1/.test(schemaSql) &&
  /zoom_min NUMERIC/.test(schemaSql) &&
  /zoom_max NUMERIC/.test(schemaSql));

log("atlas_features stores engine-independent geometry (JSONB) with style kept separate",
  /CREATE TABLE IF NOT EXISTS atlas_features/.test(schemaSql) &&
  /geometry JSONB NOT NULL/.test(schemaSql) &&
  /style JSONB NOT NULL DEFAULT '\{\}'/.test(schemaSql) &&
  /distance_units NUMERIC/.test(schemaSql) &&
  /distance_override NUMERIC/.test(schemaSql));

log("features only REFERENCE Codex (ON DELETE SET NULL - never cascade, never copy)",
  /codex_entity_id BIGINT REFERENCES codex_entities\(id\) ON DELETE SET NULL/.test(schemaSql) &&
  !/REFERENCES codex_entities\(id\) ON DELETE CASCADE/.test(schemaSql));

// The G4 sweep rules, re-run on the Atlas files specifically.
{
  const lossy = /\b(DELETE\s+FROM|TRUNCATE|DROP\s+TABLE|DROP\s+COLUMN)\b/i;
  const rewrites = /\b(UPDATE\s+[a-z_]+|DELETE\s+FROM|TRUNCATE|DROP\s+(TABLE|COLUMN)|ALTER\s+TABLE[^\n]*\bDROP\s+COLUMN)\b/i;
  log("the Atlas migrations are purely additive (202612* rules)",
    !lossy.test(schemaSql) && !rewrites.test(schemaSql) &&
    !lossy.test(rlsSql) && !rewrites.test(rlsSql) &&
    !lossy.test(assetsSql) && !rewrites.test(assetsSql) &&
    !lossy.test(styleSql) && !rewrites.test(styleSql) &&
    !lossy.test(atlasStorageSql) && !rewrites.test(atlasStorageSql));
}

log("the asset library table joins the bundled registry shape (spec 7.1)",
  /CREATE TABLE IF NOT EXISTS atlas_assets/.test(assetsSql) &&
  /series_id BIGINT NOT NULL REFERENCES series\(id\)/.test(assetsSql) &&
  /source_url TEXT NOT NULL/.test(assetsSql) &&
  /w NUMERIC NOT NULL DEFAULT 24/.test(assetsSql) &&
  /h NUMERIC NOT NULL DEFAULT 24/.test(assetsSql) &&
  /deleted_at TIMESTAMPTZ/.test(assetsSql) &&
  /ENABLE ROW LEVEL SECURITY/.test(assetsSql) &&
  /CREATE POLICY "Authenticated full access" ON atlas_assets/.test(assetsSql) &&
  /NOTIFY pgrst, 'reload schema';/.test(assetsSql));

log("map style_overrides is a style block - additive, never geometry",
  /ALTER TABLE atlas_maps ADD COLUMN IF NOT EXISTS style_overrides JSONB NOT NULL DEFAULT '\{\}'/.test(styleSql) &&
  /NOTIFY pgrst, 'reload schema';/.test(styleSql) &&
  !/coordinates|geometry/i.test(styleSql) &&
  (crudSrc.match(/style_overrides: m\.style_overrides \|\| \{\}/g) || []).length === 2);

log("RLS is enabled with the standard authenticated policy on all three tables",
  (rlsSql.match(/ENABLE ROW LEVEL SECURITY/g) || []).length === 3 &&
  (rlsSql.match(/CREATE POLICY "Authenticated full access"/g) || []).length === 3 &&
  /auth\.uid\(\) IS NOT NULL/.test(rlsSql));

// ---- CRUD (scripts/supabase-atlas.html) ----

const crudNames = ["listAtlasMaps", "listArchivedAtlasMaps", "getAtlasMap", "saveAtlasMap", "deleteAtlasMap", "restoreAtlasMap",
  "listAtlasLayers", "saveAtlasLayer", "deleteAtlasLayer",
  "listAtlasFeatures", "saveAtlasFeature", "saveAtlasFeaturesBulk", "deleteAtlasFeature",
  "listAtlasReferencesForCodexEntity", "uploadAtlasBackground", "listAtlasAssets", "uploadAtlasAsset"];
log("every Atlas CRUD endpoint is registered",
  crudNames.every(function (n) { return crudSrc.indexOf("_sbDefine('" + n + "'") !== -1; }),
  crudNames.filter(function (n) { return crudSrc.indexOf("_sbDefine('" + n + "'") === -1; }).join(", "));

log("Codex reverse lookup returns live Atlas maps and features within the same series",
  /_sbDefine\('listAtlasReferencesForCodexEntity'/.test(crudSrc) &&
  /\.eq\('series_id', sid\)/.test(crudSrc) &&
  /\.eq\('codex_entity_id', eid\)/.test(crudSrc) &&
  /select\('id,name,map_type,owner_location_id'\)/.test(crudSrc) &&
  /var ownedMaps = maps\.filter\(function \(map\) \{ return Number\(map\.owner_location_id\) === eid; \}\)/.test(crudSrc) &&
  /map_name: map\.name/.test(crudSrc));

log("map and feature lists are series/map scoped and exclude soft-deleted rows",
  /\.eq\('series_id', Number\(seriesId\) \|\| 0\)/.test(crudSrc) &&
  /\.eq\('map_id', Number\(mapId\) \|\| 0\)/.test(crudSrc) &&
  (crudSrc.match(/\.is\('deleted_at', null\)/g) || []).length >= 6);

log("every save is revision-checked (stale writes fail as conflicts)",
  (crudSrc.match(/\.eq\('revision', Number\([a-z]+\.revision\) \|\| 1\)/g) || []).length === 3 &&
  (crudSrc.match(/return JSON\.stringify\(\{ ok: false, conflict: true \}\)/g) || []).length === 3);

log("deletes are soft everywhere - no hard deletes in the service layer",
  !/\.delete\(\)/.test(crudSrc) &&
  /\.update\(\{ deleted_at: now, updated_at: now \}\)/.test(crudSrc));

log("deleting a map takes layers and features together and rolls back on failure",
  /_sbDefine\('deleteAtlasMap'[\s\S]*?\['atlas_features'[\s\S]*?\['atlas_layers'[\s\S]*?\['atlas_maps'/.test(crudSrc) &&
  /Roll back the legs that landed/.test(crudSrc) &&
  /_sbDefine\('restoreAtlasMap'[\s\S]*?deleted_at: null/.test(crudSrc));

log("map saves reject non-positive calibration (spec: reject invalid calibration)",
  /Calibration must be positive/.test(crudSrc) &&
  /units_per_map_unit != null && !\(Number\(m\.units_per_map_unit\) > 0\)/.test(crudSrc));

log("the calibration method is persisted (spec 5.2 dimensions/line/schematic)",
  /ADD COLUMN IF NOT EXISTS calibration_method TEXT NOT NULL DEFAULT 'schematic'/.test(
    read("migrations/20261211_add_atlas_maps_calibration_method.sql")) &&
  /calibration_method: m\.calibration_method \|\| 'schematic'/.test(crudSrc) &&
  (crudSrc.match(/calibration_method: m\.calibration_method \|\| 'schematic'/g) || []).length === 2);

log("deleting a layer takes its features together and rolls back on failure",
  /_sbDefine\('deleteAtlasLayer'[\s\S]*?from\('atlas_features'\)[\s\S]*?from\('atlas_layers'\)/.test(crudSrc) &&
  /rollback\.push\(sbClient\.from\('atlas_layers'\)/.test(crudSrc));

log("background images land in the atlas-assets bucket under backgrounds/ (spec 14.6)",
  /_sbDefine\('uploadAtlasBackground'/.test(crudSrc) &&
  /storage\.from\('atlas-assets'\)\.upload\(path/.test(crudSrc) &&
  /'backgrounds\/' \+ Date\.now\(\)/.test(crudSrc) &&
  /getPublicUrl\(path\)/.test(crudSrc));

log("asset uploads are all-or-nothing (a failed row rolls the file back - no orphans)",
  /_sbDefine\('uploadAtlasAsset'/.test(crudSrc) &&
  /'assets\/' \+ Date\.now\(\)/.test(crudSrc) &&
  /Roll back the leg that landed - the file goes too\./.test(crudSrc) &&
  /storage\.from\('atlas-assets'\)\.remove\(\[path\]\)/.test(crudSrc));

log("the Atlas Storage bucket is public for URLs and write access is authenticated",
  /INSERT INTO storage\.buckets \(id, name, public\)[\s\S]*?VALUES \('atlas-assets', 'atlas-assets', TRUE\)[\s\S]*?ON CONFLICT \(id\) DO NOTHING/.test(atlasStorageSql) &&
  /CREATE POLICY "Authenticated Atlas asset object access" ON storage\.objects[\s\S]*?FOR ALL TO authenticated[\s\S]*?bucket_id = 'atlas-assets'/.test(atlasStorageSql) &&
  /CREATE POLICY "Authenticated Atlas bucket metadata read" ON storage\.buckets[\s\S]*?FOR SELECT TO authenticated[\s\S]*?id = 'atlas-assets'/.test(atlasStorageSql));

log("the asset list is series-scoped and excludes soft-deleted rows",
  /_sbDefine\('listAtlasAssets'[\s\S]*?\.eq\('series_id', Number\(seriesId\) \|\| 0\)[\s\S]*?\.is\('deleted_at', null\)/.test(crudSrc));

// ---- autosave channel (save-manager + workspace) ----

log("the saveManager has an atlas area in all its config lists",
  (saveMgrSrc.match(/atlas: \{ debounceMs: 1000, enabled: true \}/g) || []).length === 1 &&
  /atlas: \{\s*debounceMs: p\.atlasDebounceMs/.test(saveMgrSrc) &&
  /atlasDebounceMs: c\.areas\.atlas\.debounceMs/.test(saveMgrSrc) &&
  (saveMgrSrc.match(/"writingCodex", "atlas"\]/g) || []).length === 2);

log("the auto-save settings modal exposes the Atlas area",
  /id="smEnableAtlas"/.test(indexSrc) &&
  /id="smDebounceAtlas"/.test(indexSrc));

log("the workspace registers the atlas channel and schedules debounced saves",
  /saveManager\.register\("atlas", \{/.test(workspaceSrc) &&
  /function atlasScheduleMapSave_\(mapRecord\)/.test(workspaceSrc) &&
  /saveManager\.schedule\("atlas", mapRecord\)/.test(workspaceSrc));

log("the save channel keeps the bound record fresh (no phantom conflicts on edit 2+)",
  /payload\.revision = res\.map\.revision;/.test(workspaceSrc) &&
  /payload\.updated_at = res\.map\.updated_at;/.test(workspaceSrc));

log("the supabase-atlas service is included exactly once",
  (clientSrc.match(/include\('scripts\/supabase-atlas'\)/g) || []).length === 1);

console.log("");
console.log(passed + " passed, " + failed + " failed");
if (failed) process.exit(1);
