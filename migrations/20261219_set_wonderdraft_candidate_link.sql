-- Apply after 20261219_commit_wonderdraft_map_revision.sql.
-- Keeps a paired imported label/symbol linked to the same Codex location.

CREATE OR REPLACE FUNCTION set_atlas_wonderdraft_candidate_link(
  p_map_id BIGINT,
  p_candidate_key TEXT,
  p_codex_entity_id BIGINT
)
RETURNS JSONB
LANGUAGE plpgsql
AS $candidate_link$
DECLARE
  target_series_id BIGINT;
  changed_count INT := 0;
BEGIN
  IF COALESCE(p_candidate_key, '') = '' THEN
    RAISE EXCEPTION 'Wonderdraft candidate key is required';
  END IF;

  SELECT series_id INTO target_series_id
  FROM atlas_maps
  WHERE id = p_map_id AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Atlas map % not found', p_map_id; END IF;

  IF p_codex_entity_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM codex_entities entity
    JOIN codex_entity_types entity_type
      ON entity_type.id = entity.entity_type_id
    WHERE entity.id = p_codex_entity_id
      AND entity.series_id = target_series_id
      AND entity.deleted_at IS NULL
      AND entity_type.key = 'location'
  ) THEN
    RAISE EXCEPTION 'Codex location must be active and belong to this series';
  END IF;

  UPDATE atlas_features
  SET codex_entity_id = p_codex_entity_id,
      updated_at = NOW(),
      revision = revision + 1
  WHERE map_id = p_map_id
    AND source_origin = 'wonderdraft'
    AND deleted_at IS NULL
    AND source_attributes->>'candidate_key' = p_candidate_key;
  GET DIAGNOSTICS changed_count = ROW_COUNT;
  IF changed_count = 0 THEN
    RAISE EXCEPTION 'No active imported features match candidate %', p_candidate_key;
  END IF;

  RETURN jsonb_build_object('updated_features', changed_count, 'codex_entity_id', p_codex_entity_id);
END;
$candidate_link$;

REVOKE ALL ON FUNCTION set_atlas_wonderdraft_candidate_link(BIGINT, TEXT, BIGINT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION set_atlas_wonderdraft_candidate_link(BIGINT, TEXT, BIGINT) TO authenticated;

NOTIFY pgrst, 'reload schema';
