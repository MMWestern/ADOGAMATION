-- Migration: Create the Atlas tables (illustrated maps)
-- Date: 2026-12-11
-- Phase 1: Core Atlas framework (spec A.4 map records, A.14 data model)
--
-- APPLYING THIS FILE: the SQL editor will warn "creates tables without
-- enabling Row Level Security" (it only sees this one query). Choose
-- "Run and enable RLS" - then run 20261211_enable_atlas_rls.sql, which
-- is safe on already-enabled tables and adds the access policies.
--
-- Purely additive. Geometry is engine-independent (spec A.14.4):
-- features store {schemaVersion, type, coordinates} in Atlas {x, y}
-- map units inside JSONB - Leaflet never dictates stored data.
-- Codex stays authoritative: features REFERENCE codex_entities and the
-- link is never a copy; the FK is ON DELETE SET NULL so removing a
-- Codex record can only unlink, never remove map artwork.

-- 1. Maps - one illustrated map (region/continent/world/local/
--    star-system/deck/schematic). series_id is the v1 ownership
--    column (Series = universe); owner_location_id nests maps below a
--    Codex location (spec "universe -> region -> room").
CREATE TABLE IF NOT EXISTS atlas_maps (
  id BIGSERIAL PRIMARY KEY,
  series_id BIGINT NOT NULL REFERENCES series(id) ON DELETE CASCADE,
  owner_location_id BIGINT REFERENCES codex_entities(id) ON DELETE SET NULL,
  name TEXT NOT NULL DEFAULT 'Untitled map',
  map_type TEXT NOT NULL DEFAULT 'region',
  units TEXT NOT NULL DEFAULT 'mi',
  map_width NUMERIC NOT NULL DEFAULT 1200,
  map_height NUMERIC NOT NULL DEFAULT 800,
  units_per_map_unit NUMERIC,
  calibration_note TEXT,
  background_image_url TEXT,
  style_preset TEXT NOT NULL DEFAULT 'natural',
  zoom_min NUMERIC DEFAULT -2,
  zoom_max NUMERIC DEFAULT 4,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  revision INT NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_atlas_maps_series ON atlas_maps(series_id);
CREATE INDEX IF NOT EXISTS idx_atlas_maps_owner_location ON atlas_maps(owner_location_id);

-- 2. Layers - the AE-style display stack (spec p11). Layers hide
--    display only: hidden layers stay in data and in routing later.
CREATE TABLE IF NOT EXISTS atlas_layers (
  id BIGSERIAL PRIMARY KEY,
  map_id BIGINT NOT NULL REFERENCES atlas_maps(id) ON DELETE CASCADE,
  name TEXT NOT NULL DEFAULT 'Layer',
  layer_type TEXT NOT NULL DEFAULT 'artwork',
  position INT NOT NULL DEFAULT 0,
  visible BOOLEAN NOT NULL DEFAULT TRUE,
  locked BOOLEAN NOT NULL DEFAULT FALSE,
  opacity NUMERIC NOT NULL DEFAULT 1,
  zoom_min NUMERIC,
  zoom_max NUMERIC,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  revision INT NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_atlas_layers_map ON atlas_layers(map_id);

-- 3. Features - the drawn objects: landmass, region, water, road,
--    asset stamp, label, route node. Style is separate from geometry
--    (style changes never change coordinates or distances).
CREATE TABLE IF NOT EXISTS atlas_features (
  id BIGSERIAL PRIMARY KEY,
  map_id BIGINT NOT NULL REFERENCES atlas_maps(id) ON DELETE CASCADE,
  layer_id BIGINT REFERENCES atlas_layers(id) ON DELETE SET NULL,
  feature_type TEXT NOT NULL,
  name TEXT,
  geometry JSONB NOT NULL,
  style JSONB NOT NULL DEFAULT '{}',
  label JSONB,
  codex_entity_id BIGINT REFERENCES codex_entities(id) ON DELETE SET NULL,
  parent_feature_id BIGINT REFERENCES atlas_features(id) ON DELETE SET NULL,
  distance_units NUMERIC,
  distance_override NUMERIC,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  revision INT NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_atlas_features_map ON atlas_features(map_id);
CREATE INDEX IF NOT EXISTS idx_atlas_features_layer ON atlas_features(layer_id);
CREATE INDEX IF NOT EXISTS idx_atlas_features_codex ON atlas_features(codex_entity_id);

-- Tell PostgREST to drop its schema cache so the tables are visible
-- to clients immediately after applying this file.
NOTIFY pgrst, 'reload schema';
