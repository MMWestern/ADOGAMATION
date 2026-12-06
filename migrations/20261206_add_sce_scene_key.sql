-- Story Spine Phase A: one scene identity.
-- A sce_scenes row is a PLACEMENT + construction fields; the scene itself
-- lives in projects.outline (plan/writing, "ol-*" ids, child of its chapter).
-- scene_key is the link between the two. Nullable and additive: existing
-- rows keep working unlinked.
ALTER TABLE public.sce_scenes ADD COLUMN IF NOT EXISTS scene_key TEXT;

-- ADD COLUMN IF NOT EXISTS only - this migration never drops, deletes or
-- rewrites existing rows.
-- No RLS change is needed: the existing full-access policy on sce_scenes
-- covers the new column.
