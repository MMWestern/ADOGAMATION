-- Idea triage pipeline: inbox -> sorted -> archived
-- IDEABOX INBOX tab shows status='inbox', SORTED shows 'sorted', ARCHIVED shows 'archived'.

ALTER TABLE idea_notes ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'inbox';

ALTER TABLE idea_notes DROP CONSTRAINT IF EXISTS idea_notes_status_check;
ALTER TABLE idea_notes ADD CONSTRAINT idea_notes_status_check
  CHECK (status IN ('inbox', 'sorted', 'archived'));

-- Ideas that already landed in a project are considered sorted.
UPDATE idea_notes SET status = 'sorted' WHERE project_id IS NOT NULL AND status = 'inbox';

CREATE INDEX IF NOT EXISTS idx_idea_notes_status ON idea_notes (status);
CREATE INDEX IF NOT EXISTS idx_idea_notes_series_id ON idea_notes (series_id);

-- Move legacy URL strings out of documents.markdown_content so real series
-- document content (Series Workspace editors) can live in markdown_content.
UPDATE documents
SET legacy_google_doc_url = markdown_content,
    markdown_content = ''
WHERE series_id IS NOT NULL
  AND doc_type IN ('series_outline', 'series_brainstorm', 'series_characters', 'series_world_build', 'series_notes')
  AND markdown_content ~ '^https?://\S+$';
