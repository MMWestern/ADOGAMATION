-- Migration: Create the Atlas asset library table (user uploads)
-- Date: 2026-12-11
-- Phase 2c: asset library + stamping + scatter brushes
--
-- Spec 7.1: uploaded artwork joins the BUNDLED registry shape - one
-- row per source file, reused across every placement instance (spec
-- 6.5). The file itself lives in the atlas-assets Storage bucket
-- under assets/ (spec 14.6); this row carries the searchable
-- metadata. Purely additive; deletes stay soft (deleted_at).

CREATE TABLE IF NOT EXISTS atlas_assets (
  id BIGSERIAL PRIMARY KEY,
  series_id BIGINT NOT NULL REFERENCES series(id),
  name TEXT NOT NULL DEFAULT 'Asset',
  category TEXT NOT NULL DEFAULT 'uploads',
  w NUMERIC NOT NULL DEFAULT 24,
  h NUMERIC NOT NULL DEFAULT 24,
  source_url TEXT NOT NULL,
  storage_path TEXT,
  pack TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_atlas_assets_series ON atlas_assets(series_id);

-- RLS follows the Codex model (20260604_enable_codex_rls.sql):
-- authenticated users get full access. Harmless no-op if the table
-- was created with "Run and enable RLS".
ALTER TABLE atlas_assets ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated full access" ON atlas_assets
  FOR ALL USING (auth.uid() IS NOT NULL) WITH CHECK (auth.uid() IS NOT NULL);

-- Tell PostgREST to drop its schema cache so the new table and its
-- policy apply without a stale schema behind them.
NOTIFY pgrst, 'reload schema';
