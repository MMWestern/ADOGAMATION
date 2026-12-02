-- Story Matrix Phase 3: one chapter identity.
-- A sce_chapters row is a PLACEMENT (which story states a chapter covers);
-- the chapter itself lives in projects.outline (plan/writing, "ol-*" ids).
-- chapter_key is the link between the two. Nullable and additive: existing
-- rows keep working unlinked.
ALTER TABLE public.sce_chapters ADD COLUMN IF NOT EXISTS chapter_key TEXT;

-- ADD COLUMN IF NOT EXISTS only - this migration never drops, deletes or
-- rewrites existing rows.
-- No RLS change is needed: the existing full-access policy on sce_chapters
-- covers the new column.
