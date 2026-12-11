-- Migration: Enable RLS on the Atlas tables
-- Date: 2026-12-11
-- Phase 1: Core Atlas framework
--
-- Follows the Codex RLS model (20260604_enable_codex_rls.sql):
-- authenticated users get full access. Purely additive. If the tables
-- were created with the SQL editor's "Run and enable RLS", the ALTER
-- TABLE lines below are harmless no-ops and the policies are the part
-- that matters.

ALTER TABLE atlas_maps ENABLE ROW LEVEL SECURITY;
ALTER TABLE atlas_layers ENABLE ROW LEVEL SECURITY;
ALTER TABLE atlas_features ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated full access" ON atlas_maps
  FOR ALL USING (auth.uid() IS NOT NULL) WITH CHECK (auth.uid() IS NOT NULL);

CREATE POLICY "Authenticated full access" ON atlas_layers
  FOR ALL USING (auth.uid() IS NOT NULL) WITH CHECK (auth.uid() IS NOT NULL);

CREATE POLICY "Authenticated full access" ON atlas_features
  FOR ALL USING (auth.uid() IS NOT NULL) WITH CHECK (auth.uid() IS NOT NULL);

-- Tell PostgREST to drop its schema cache so policies apply without a
-- stale schema behind them.
NOTIFY pgrst, 'reload schema';
