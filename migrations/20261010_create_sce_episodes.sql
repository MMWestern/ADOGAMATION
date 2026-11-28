-- Episodes: groups of 1-5 adjacent states that share one set of chapters/scenes.
CREATE TABLE IF NOT EXISTS sce_episodes (
  id BIGSERIAL PRIMARY KEY,
  composition_id BIGINT NOT NULL REFERENCES sce_compositions(id) ON DELETE CASCADE,
  start_state INT NOT NULL,
  end_state INT NOT NULL,
  name TEXT DEFAULT 'Episode',
  color TEXT DEFAULT '#3b82f6',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT sce_episodes_range CHECK (end_state >= start_state AND end_state - start_state < 5)
);

CREATE INDEX IF NOT EXISTS idx_sce_episodes_composition ON sce_episodes(composition_id);

ALTER TABLE sce_episodes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Allow all on sce_episodes" ON sce_episodes FOR ALL USING (true);
