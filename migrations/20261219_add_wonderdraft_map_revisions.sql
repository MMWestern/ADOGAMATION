-- Wonderdraft import schema and private storage.
-- Apply this file first, then commit_wonderdraft_map_revision, then
-- set_wonderdraft_candidate_link. The RPCs are separate files so each
-- dollar-quoted function can be run as one complete query in SQL Editor.

CREATE TABLE IF NOT EXISTS atlas_map_revisions (
  id BIGSERIAL PRIMARY KEY,
  map_id BIGINT NOT NULL REFERENCES atlas_maps(id) ON DELETE CASCADE,
  revision_number INT NOT NULL,
  source_version INT NOT NULL,
  source_hash TEXT NOT NULL,
  image_hash TEXT NOT NULL,
  source_file_name TEXT NOT NULL,
  image_file_name TEXT NOT NULL,
  source_storage_path TEXT NOT NULL,
  image_storage_path TEXT NOT NULL,
  width INT NOT NULL CHECK (width > 0),
  height INT NOT NULL CHECK (height > 0),
  scale_value NUMERIC CHECK (scale_value IS NULL OR scale_value > 0),
  scale_unit TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'archived', 'failed')),
  error_text TEXT,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(map_id, revision_number)
);

CREATE INDEX IF NOT EXISTS idx_atlas_map_revisions_map
  ON atlas_map_revisions(map_id, revision_number DESC);

ALTER TABLE atlas_maps
  ADD COLUMN IF NOT EXISTS active_revision_id BIGINT
  REFERENCES atlas_map_revisions(id) ON DELETE SET NULL;

ALTER TABLE atlas_features
  ADD COLUMN IF NOT EXISTS source_origin TEXT NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS source_fingerprint TEXT,
  ADD COLUMN IF NOT EXISTS source_attributes JSONB NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS source_revision_id BIGINT
  REFERENCES atlas_map_revisions(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_atlas_features_source_revision
  ON atlas_features(source_revision_id);
CREATE INDEX IF NOT EXISTS idx_atlas_features_source_fingerprint
  ON atlas_features(map_id, source_fingerprint);
CREATE UNIQUE INDEX IF NOT EXISTS idx_atlas_features_wonderdraft_fingerprint
  ON atlas_features(map_id, source_fingerprint)
  WHERE source_origin = 'wonderdraft' AND source_fingerprint IS NOT NULL;

CREATE TABLE IF NOT EXISTS atlas_feature_versions (
  id BIGSERIAL PRIMARY KEY,
  feature_id BIGINT NOT NULL REFERENCES atlas_features(id) ON DELETE CASCADE,
  map_revision_id BIGINT NOT NULL REFERENCES atlas_map_revisions(id) ON DELETE CASCADE,
  feature_type TEXT NOT NULL,
  name TEXT,
  geometry JSONB NOT NULL,
  style JSONB NOT NULL DEFAULT '{}',
  label JSONB,
  codex_entity_id BIGINT REFERENCES codex_entities(id) ON DELETE SET NULL,
  source_fingerprint TEXT,
  source_attributes JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(feature_id, map_revision_id)
);

CREATE INDEX IF NOT EXISTS idx_atlas_feature_versions_revision
  ON atlas_feature_versions(map_revision_id);
CREATE INDEX IF NOT EXISTS idx_atlas_feature_versions_feature
  ON atlas_feature_versions(feature_id);

ALTER TABLE atlas_map_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE atlas_feature_versions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated full access" ON atlas_map_revisions;
CREATE POLICY "Authenticated full access" ON atlas_map_revisions
  FOR ALL TO authenticated USING (auth.uid() IS NOT NULL) WITH CHECK (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "Authenticated full access" ON atlas_feature_versions;
CREATE POLICY "Authenticated full access" ON atlas_feature_versions
  FOR ALL TO authenticated USING (auth.uid() IS NOT NULL) WITH CHECK (auth.uid() IS NOT NULL);

CREATE OR REPLACE FUNCTION fail_atlas_map_revision(p_map_id BIGINT, p_revision_id BIGINT, p_error TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
AS $fail_revision$
BEGIN
  UPDATE atlas_map_revisions
  SET status = 'failed', error_text = left(COALESCE(p_error, 'Import failed'), 2000)
  WHERE id = p_revision_id AND map_id = p_map_id AND status = 'pending';
  RETURN FOUND;
END;
$fail_revision$;

REVOKE ALL ON FUNCTION fail_atlas_map_revision(BIGINT, BIGINT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION fail_atlas_map_revision(BIGINT, BIGINT, TEXT) TO authenticated;

-- Private because map PNGs and source TXT files can contain unpublished
-- worldbuilding. Project-scoped ownership remains to be added when Atlas
-- has a series/project membership policy to reference.
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('wonderdraft-maps', 'wonderdraft-maps', FALSE, 104857600)
ON CONFLICT (id) DO UPDATE SET public = FALSE, file_size_limit = 104857600;

DROP POLICY IF EXISTS "Authenticated Wonderdraft map files" ON storage.objects;
CREATE POLICY "Authenticated Wonderdraft map files" ON storage.objects
  FOR ALL TO authenticated
  USING (bucket_id = 'wonderdraft-maps' AND auth.uid() IS NOT NULL)
  WITH CHECK (bucket_id = 'wonderdraft-maps' AND auth.uid() IS NOT NULL);

NOTIFY pgrst, 'reload schema';
