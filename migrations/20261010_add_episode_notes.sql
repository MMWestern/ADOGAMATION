-- Add notes column to sce_episodes for per-episode notes.
ALTER TABLE sce_episodes ADD COLUMN IF NOT EXISTS notes TEXT;
