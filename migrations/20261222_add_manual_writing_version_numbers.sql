-- Upgrade databases that created writing_versions before manual checkpoint
-- numbering was added. Existing locked rows are numbered in their creation
-- order; future manual V numbers remain separate from automatic revisions.

BEGIN;

ALTER TABLE public.writing_versions
  ADD COLUMN IF NOT EXISTS manual_version_number INTEGER;

ALTER TABLE public.writing_versions
  DROP CONSTRAINT IF EXISTS writing_versions_lock_kind_check;

UPDATE public.writing_versions
SET is_locked = TRUE
WHERE kind = 'manual' AND is_locked IS DISTINCT FROM TRUE;

UPDATE public.writing_versions
SET is_locked = FALSE, manual_version_number = NULL
WHERE kind = 'auto';

WITH existing_max AS (
  SELECT project_id, scope, section_key, MAX(manual_version_number) AS max_number
  FROM public.writing_versions
  WHERE kind = 'manual' AND manual_version_number IS NOT NULL
  GROUP BY project_id, scope, section_key
), missing_manual AS (
  SELECT id, project_id, scope, section_key,
         ROW_NUMBER() OVER (
           PARTITION BY project_id, scope, section_key
           ORDER BY version_number, created_at, id
         ) AS manual_ordinal
  FROM public.writing_versions
  WHERE kind = 'manual' AND manual_version_number IS NULL
)
UPDATE public.writing_versions AS versions
SET manual_version_number = COALESCE(existing_max.max_number, 0) + missing_manual.manual_ordinal
FROM missing_manual
LEFT JOIN existing_max
  ON existing_max.project_id = missing_manual.project_id
 AND existing_max.scope = missing_manual.scope
 AND existing_max.section_key = missing_manual.section_key
WHERE versions.id = missing_manual.id;

ALTER TABLE public.writing_versions
  ADD CONSTRAINT writing_versions_lock_kind_check CHECK (
    (kind = 'manual' AND is_locked AND manual_version_number > 0) OR
    (kind = 'auto' AND NOT is_locked AND manual_version_number IS NULL)
  );

CREATE UNIQUE INDEX IF NOT EXISTS idx_writing_versions_manual_number
  ON public.writing_versions(project_id, scope, section_key, manual_version_number)
  WHERE manual_version_number IS NOT NULL;

REVOKE ALL ON public.writing_versions FROM anon, authenticated;
GRANT SELECT, INSERT ON public.writing_versions TO authenticated;
GRANT UPDATE (label, updated_at, deleted_at) ON public.writing_versions TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.writing_versions_id_seq TO authenticated;

CREATE OR REPLACE FUNCTION create_writing_version(
  p_project_id BIGINT,
  p_scope TEXT,
  p_section_key TEXT,
  p_label TEXT,
  p_kind TEXT,
  p_payload JSONB,
  p_word_count INTEGER,
  p_auto_limit INTEGER DEFAULT 20
)
RETURNS JSONB
LANGUAGE plpgsql
AS $create_writing_version$
DECLARE
  safe_section_key TEXT := COALESCE(p_section_key, '');
  safe_label TEXT := LEFT(COALESCE(BTRIM(p_label), ''), 160);
  safe_kind TEXT := COALESCE(p_kind, '');
  safe_limit INTEGER := GREATEST(1, LEAST(COALESCE(p_auto_limit, 20), 100));
  next_number INTEGER;
  next_manual_number INTEGER;
  latest_version public.writing_versions%ROWTYPE;
  inserted_version public.writing_versions%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to create Writing versions';
  END IF;
  IF p_scope IS NULL OR p_scope NOT IN ('chapter', 'manuscript') THEN
    RAISE EXCEPTION 'Writing version scope must be chapter or manuscript';
  END IF;
  IF (p_scope = 'chapter' AND safe_section_key = '') OR
     (p_scope = 'manuscript' AND safe_section_key <> '') THEN
    RAISE EXCEPTION 'Writing version scope and section key do not match';
  END IF;
  IF safe_kind NOT IN ('auto', 'manual') THEN
    RAISE EXCEPTION 'Writing version kind must be auto or manual';
  END IF;
  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' THEN
    RAISE EXCEPTION 'Writing version payload must be a JSON object';
  END IF;
  IF COALESCE(p_word_count, 0) < 0 THEN
    RAISE EXCEPTION 'Writing version word count cannot be negative';
  END IF;

  -- The project lock serializes internal and visible version-number allocation.
  PERFORM 1 FROM public.projects WHERE id = p_project_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Project % does not exist or is not accessible', p_project_id;
  END IF;

  SELECT * INTO latest_version
  FROM public.writing_versions
  WHERE project_id = p_project_id
    AND scope = p_scope
    AND section_key = safe_section_key
    AND deleted_at IS NULL
  ORDER BY version_number DESC
  LIMIT 1;

  IF safe_kind = 'auto' AND latest_version.id IS NOT NULL
     AND latest_version.payload = p_payload THEN
    RETURN jsonb_build_object('ok', TRUE, 'created', FALSE, 'version', to_jsonb(latest_version));
  END IF;

  SELECT COALESCE(MAX(version_number), 0) + 1 INTO next_number
  FROM public.writing_versions
  WHERE project_id = p_project_id
    AND scope = p_scope
    AND section_key = safe_section_key;

  IF safe_kind = 'manual' THEN
    SELECT COALESCE(MAX(manual_version_number), 0) + 1 INTO next_manual_number
    FROM public.writing_versions
    WHERE project_id = p_project_id
      AND scope = p_scope
      AND section_key = safe_section_key;
  END IF;

  INSERT INTO public.writing_versions (
    project_id, scope, section_key, version_number, manual_version_number,
    label, kind, is_locked, payload, word_count, created_by
  ) VALUES (
    p_project_id, p_scope, safe_section_key, next_number, next_manual_number,
    safe_label, safe_kind, safe_kind = 'manual', p_payload,
    COALESCE(p_word_count, 0), auth.uid()
  )
  RETURNING * INTO inserted_version;

  IF safe_kind = 'auto' THEN
    WITH ranked_auto_versions AS (
      SELECT id, ROW_NUMBER() OVER (ORDER BY version_number DESC) AS row_rank
      FROM public.writing_versions
      WHERE project_id = p_project_id
        AND scope = p_scope
        AND section_key = safe_section_key
        AND kind = 'auto'
        AND is_locked = FALSE
        AND deleted_at IS NULL
    )
    UPDATE public.writing_versions AS versions
    SET deleted_at = NOW(), updated_at = NOW()
    FROM ranked_auto_versions AS ranked
    WHERE versions.id = ranked.id AND ranked.row_rank > safe_limit;
  END IF;

  RETURN jsonb_build_object('ok', TRUE, 'created', TRUE, 'version', to_jsonb(inserted_version));
END;
$create_writing_version$;

REVOKE ALL ON FUNCTION create_writing_version(BIGINT, TEXT, TEXT, TEXT, TEXT, JSONB, INTEGER, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION create_writing_version(BIGINT, TEXT, TEXT, TEXT, TEXT, JSONB, INTEGER, INTEGER) TO authenticated;

-- Replace the earlier boolean confirmation RPC signature. The UI now confirms
-- protected deletions with the chapter or project name instead of the label.
DROP FUNCTION IF EXISTS public.delete_writing_version(BIGINT, BOOLEAN);

CREATE OR REPLACE FUNCTION public.delete_writing_version(
  p_version_id BIGINT,
  p_confirmation_name TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
AS $delete_writing_version$
DECLARE
  target_version public.writing_versions%ROWTYPE;
  expected_name TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to delete Writing versions';
  END IF;

  SELECT * INTO target_version
  FROM public.writing_versions
  WHERE id = p_version_id AND deleted_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Writing version % was not found', p_version_id;
  END IF;
  IF target_version.is_locked THEN
    expected_name := CASE
      WHEN target_version.scope = 'chapter' THEN COALESCE(NULLIF(target_version.payload #>> '{chapter,title}', ''), target_version.section_key, 'Chapter')
      ELSE COALESCE(NULLIF(target_version.payload->>'projectTitle', ''), 'Manuscript')
    END;
    IF lower(regexp_replace(btrim(COALESCE(p_confirmation_name, '')), '[[:space:]]+', ' ', 'g')) IS DISTINCT FROM
       lower(regexp_replace(btrim(COALESCE(expected_name, '')), '[[:space:]]+', ' ', 'g')) THEN
      RAISE EXCEPTION 'The chapter or project name did not match; the locked version was kept';
    END IF;
  END IF;

  UPDATE public.writing_versions
  SET deleted_at = NOW(), updated_at = NOW()
  WHERE id = p_version_id;

  RETURN jsonb_build_object('ok', TRUE, 'deleted', TRUE, 'version_id', p_version_id);
END;
$delete_writing_version$;

REVOKE ALL ON FUNCTION public.delete_writing_version(BIGINT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_writing_version(BIGINT, TEXT) TO authenticated;

-- Explicit testing-only escape hatch: this hard-deletes history for exactly
-- one chapter or one manuscript scope, after the UI asks the user to type RESET.
CREATE OR REPLACE FUNCTION public.reset_writing_versions_for_test(
  p_project_id BIGINT,
  p_scope TEXT,
  p_section_key TEXT,
  p_confirmation TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $reset_writing_versions_for_test$
DECLARE
  safe_section_key TEXT := COALESCE(p_section_key, '');
  removed_count INTEGER := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to reset Writing test history';
  END IF;
  IF p_confirmation IS DISTINCT FROM 'RESET' THEN
    RAISE EXCEPTION 'Reset confirmation did not match';
  END IF;
  IF p_scope IS NULL OR p_scope NOT IN ('chapter', 'manuscript') OR
     (p_scope = 'chapter' AND safe_section_key = '') OR
     (p_scope = 'manuscript' AND safe_section_key <> '') THEN
    RAISE EXCEPTION 'Writing version reset scope is invalid';
  END IF;

  PERFORM 1 FROM public.projects WHERE id = p_project_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Project % does not exist or is not accessible', p_project_id;
  END IF;

  DELETE FROM public.writing_versions
  WHERE project_id = p_project_id
    AND scope = p_scope
    AND section_key = safe_section_key;
  GET DIAGNOSTICS removed_count = ROW_COUNT;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'deleted_count', removed_count,
    'scope', p_scope,
    'section_key', safe_section_key
  );
END;
$reset_writing_versions_for_test$;

REVOKE ALL ON FUNCTION public.reset_writing_versions_for_test(BIGINT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reset_writing_versions_for_test(BIGINT, TEXT, TEXT, TEXT) TO authenticated;

COMMIT;
