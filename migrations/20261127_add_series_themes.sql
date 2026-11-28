-- Series-level theme library for book formatting.
-- Custom themes are shared by every book of the series; each book keeps its
-- own applied settings snapshot, so edits here never change a book on their own.
alter table public.series add column if not exists themes jsonb not null default '[]'::jsonb;
