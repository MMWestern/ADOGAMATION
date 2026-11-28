-- Add Before/What Happens/After/Next text fields to sce_chapters so the
-- chapter inspector can use the same four-prompt structure as scenes.
ALTER TABLE sce_chapters ADD COLUMN IF NOT EXISTS before_text TEXT;
ALTER TABLE sce_chapters ADD COLUMN IF NOT EXISTS what_happens TEXT;
ALTER TABLE sce_chapters ADD COLUMN IF NOT EXISTS after_text TEXT;
ALTER TABLE sce_chapters ADD COLUMN IF NOT EXISTS next_text TEXT;
