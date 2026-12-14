-- Migration: Map-level style overrides (the river master control)
-- Date: 2026-12-14
-- Phase 2 polish: rivers get a map-wide master control for colour,
-- stroke and wiggliness - sitting above the style preset and below
-- per-feature style. The block is STYLE plus derivation feel only;
-- the stored control points stay in atlas_features, untouched.
-- Purely additive.

ALTER TABLE atlas_maps ADD COLUMN IF NOT EXISTS style_overrides JSONB NOT NULL DEFAULT '{}';

-- Tell PostgREST to drop its schema cache so the new column applies
-- without a stale schema behind it.
NOTIFY pgrst, 'reload schema';
