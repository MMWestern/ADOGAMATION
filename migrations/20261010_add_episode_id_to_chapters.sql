-- Add episode_id to sce_chapters so chapters can belong to an episode group.
ALTER TABLE sce_chapters ADD COLUMN IF NOT EXISTS episode_id BIGINT REFERENCES sce_episodes(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_sce_chapters_episode ON sce_chapters(episode_id);
