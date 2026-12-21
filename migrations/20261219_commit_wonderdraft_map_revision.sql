-- Apply after 20261219_add_wonderdraft_map_revisions.sql.
-- Feature snapshots, changes, and revision activation happen in this one RPC
-- transaction. Links are preserved unless the review UI explicitly sends
-- codex_link_mode='set' or 'clear'.

CREATE OR REPLACE FUNCTION commit_atlas_map_revision(
  p_map_id BIGINT,
  p_revision_id BIGINT,
  p_features JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
AS $commit_revision$
DECLARE
  target_map atlas_maps%ROWTYPE;
  target_revision atlas_map_revisions%ROWTYPE;
  item JSONB;
  existing_feature atlas_features%ROWTYPE;
  saved_feature_id BIGINT;
  old_revision_id BIGINT;
  imported_count INT := 0;
  removed_count INT := 0;
  link_mode TEXT;
  linked_entity_id BIGINT;
BEGIN
  IF p_features IS NULL
     OR COALESCE(jsonb_typeof(p_features), '') <> 'array'
     OR jsonb_array_length(p_features) > 20000 THEN
    RAISE EXCEPTION 'Wonderdraft feature payload must be an array of at most 20000 rows';
  END IF;

  SELECT * INTO target_map
  FROM atlas_maps
  WHERE id = p_map_id AND deleted_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Atlas map % not found', p_map_id; END IF;

  SELECT * INTO target_revision
  FROM atlas_map_revisions
  WHERE id = p_revision_id AND map_id = p_map_id AND status = 'pending'
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pending Wonderdraft revision not found for map %', p_map_id; END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_features) AS rows(feature)
    WHERE COALESCE(rows.feature->>'source_fingerprint', '') = ''
       OR COALESCE(rows.feature->>'feature_type', '') NOT LIKE 'wonderdraft_%'
       OR COALESCE(jsonb_typeof(rows.feature->'geometry'), '') <> 'object'
  ) THEN
    RAISE EXCEPTION 'Wonderdraft features require a type, fingerprint, and geometry object';
  END IF;

  IF EXISTS (
    SELECT rows.feature->>'source_fingerprint'
    FROM jsonb_array_elements(p_features) AS rows(feature)
    GROUP BY rows.feature->>'source_fingerprint'
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'Wonderdraft feature fingerprints must be unique within an import';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_features) AS rows(feature)
    JOIN codex_entities entity
      ON entity.id = NULLIF(rows.feature->>'codex_entity_id', '')::BIGINT
    JOIN codex_entity_types entity_type
      ON entity_type.id = entity.entity_type_id
    WHERE rows.feature->>'codex_link_mode' = 'set'
      AND (entity.series_id <> target_map.series_id
        OR entity.deleted_at IS NOT NULL
        OR entity_type.key <> 'location')
  ) OR EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_features) AS rows(feature)
    WHERE rows.feature->>'codex_link_mode' = 'set'
      AND NOT EXISTS (
        SELECT 1
        FROM codex_entities entity
        JOIN codex_entity_types entity_type
          ON entity_type.id = entity.entity_type_id
        WHERE entity.id = NULLIF(rows.feature->>'codex_entity_id', '')::BIGINT
          AND entity.series_id = target_map.series_id
          AND entity.deleted_at IS NULL
          AND entity_type.key = 'location'
      )
  ) THEN
    RAISE EXCEPTION 'Linked Codex locations must be active entities in this series';
  END IF;

  old_revision_id := target_map.active_revision_id;

  IF old_revision_id IS NOT NULL THEN
    INSERT INTO atlas_feature_versions (
      feature_id, map_revision_id, feature_type, name, geometry, style,
      label, codex_entity_id, source_fingerprint, source_attributes
    )
    SELECT feature.id, old_revision_id, feature.feature_type, feature.name,
      feature.geometry, feature.style, feature.label, feature.codex_entity_id,
      feature.source_fingerprint, feature.source_attributes
    FROM atlas_features feature
    WHERE feature.map_id = p_map_id
      AND feature.source_origin = 'wonderdraft'
      AND feature.deleted_at IS NULL
    ON CONFLICT (feature_id, map_revision_id) DO NOTHING;
  END IF;

  UPDATE atlas_features feature
  SET deleted_at = NOW(), updated_at = NOW(), revision = feature.revision + 1
  WHERE feature.map_id = p_map_id
    AND feature.source_origin = 'wonderdraft'
    AND feature.deleted_at IS NULL
    AND NOT EXISTS (
      SELECT 1
      FROM jsonb_array_elements(p_features) AS rows(feature_json)
      WHERE rows.feature_json->>'source_fingerprint' = feature.source_fingerprint
    );
  GET DIAGNOSTICS removed_count = ROW_COUNT;

  FOR item IN SELECT value FROM jsonb_array_elements(p_features)
  LOOP
    link_mode := COALESCE(item->>'codex_link_mode', 'preserve');
    linked_entity_id := CASE
      WHEN link_mode = 'set' THEN NULLIF(item->>'codex_entity_id', '')::BIGINT
      ELSE NULL
    END;

    SELECT * INTO existing_feature
    FROM atlas_features
    WHERE map_id = p_map_id
      AND source_origin = 'wonderdraft'
      AND source_fingerprint = item->>'source_fingerprint'
    ORDER BY id
    LIMIT 1
    FOR UPDATE;

    IF FOUND THEN
      UPDATE atlas_features
      SET feature_type = item->>'feature_type',
          name = NULLIF(item->>'name', ''),
          geometry = item->'geometry',
          style = COALESCE(item->'style', '{}'::JSONB),
          label = NULLIF(item->'label', 'null'::JSONB),
          codex_entity_id = CASE
            WHEN link_mode = 'set' THEN linked_entity_id
            WHEN link_mode = 'clear' THEN NULL
            ELSE existing_feature.codex_entity_id
          END,
          source_origin = 'wonderdraft',
          source_fingerprint = item->>'source_fingerprint',
          source_attributes = COALESCE(item->'source_attributes', '{}'::JSONB),
          source_revision_id = p_revision_id,
          deleted_at = NULL,
          updated_at = NOW(),
          revision = existing_feature.revision + 1
      WHERE id = existing_feature.id
      RETURNING id INTO saved_feature_id;
    ELSE
      INSERT INTO atlas_features (
        map_id, feature_type, name, geometry, style, label, codex_entity_id,
        source_origin, source_fingerprint, source_attributes, source_revision_id
      ) VALUES (
        p_map_id,
        item->>'feature_type',
        NULLIF(item->>'name', ''),
        item->'geometry',
        COALESCE(item->'style', '{}'::JSONB),
        NULLIF(item->'label', 'null'::JSONB),
        CASE WHEN link_mode = 'set' THEN linked_entity_id ELSE NULL END,
        'wonderdraft',
        item->>'source_fingerprint',
        COALESCE(item->'source_attributes', '{}'::JSONB),
        p_revision_id
      ) RETURNING id INTO saved_feature_id;
    END IF;

    INSERT INTO atlas_feature_versions (
      feature_id, map_revision_id, feature_type, name, geometry, style,
      label, codex_entity_id, source_fingerprint, source_attributes
    )
    SELECT feature.id, p_revision_id, feature.feature_type, feature.name,
      feature.geometry, feature.style, feature.label, feature.codex_entity_id,
      feature.source_fingerprint, feature.source_attributes
    FROM atlas_features feature
    WHERE feature.id = saved_feature_id
    ON CONFLICT (feature_id, map_revision_id) DO NOTHING;

    imported_count := imported_count + 1;
  END LOOP;

  UPDATE atlas_map_revisions
  SET status = 'archived'
  WHERE map_id = p_map_id AND status = 'active' AND id <> p_revision_id;

  UPDATE atlas_map_revisions
  SET status = 'active', error_text = NULL
  WHERE id = p_revision_id;

  UPDATE atlas_maps
  SET active_revision_id = p_revision_id,
      map_width = target_revision.width,
      map_height = target_revision.height,
      units_per_map_unit = target_revision.scale_value,
      calibration_method = CASE
        WHEN target_revision.scale_value > 0 THEN 'dimensions'
        ELSE 'schematic'
      END,
      units = COALESCE(target_revision.scale_unit, units),
      background_image_url = NULL,
      updated_at = NOW(),
      revision = revision + 1
  WHERE id = p_map_id;

  RETURN jsonb_build_object(
    'map_id', p_map_id,
    'revision_id', p_revision_id,
    'imported_features', imported_count,
    'archived_features', removed_count
  );
END;
$commit_revision$;

REVOKE ALL ON FUNCTION commit_atlas_map_revision(BIGINT, BIGINT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION commit_atlas_map_revision(BIGINT, BIGINT, JSONB) TO authenticated;
