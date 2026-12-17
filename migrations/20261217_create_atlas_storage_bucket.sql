-- Migration: Create the public Atlas Storage bucket used by map assets
-- and background images.
-- Date: 2026-12-17
--
-- The Atlas client stores public URLs in atlas_assets / atlas_maps.
-- Upload and rollback-delete operations are restricted to authenticated
-- users and objects in this bucket.

INSERT INTO storage.buckets (id, name, public)
VALUES ('atlas-assets', 'atlas-assets', TRUE)
ON CONFLICT (id) DO NOTHING;

-- If atlas-assets was created manually before this migration, verify it
-- is marked public in Storage settings; an existing bucket is preserved.

DROP POLICY IF EXISTS "Authenticated Atlas asset object access" ON storage.objects;
CREATE POLICY "Authenticated Atlas asset object access" ON storage.objects
  FOR ALL TO authenticated
  USING (bucket_id = 'atlas-assets')
  WITH CHECK (bucket_id = 'atlas-assets');

DROP POLICY IF EXISTS "Authenticated Atlas bucket metadata read" ON storage.buckets;
CREATE POLICY "Authenticated Atlas bucket metadata read" ON storage.buckets
  FOR SELECT TO authenticated
  USING (id = 'atlas-assets');
