-- Install or refresh the explicit Writing-version test reset RPC. This is
-- separate so projects that already ran the manual-number upgrade can apply
-- this small follow-up without rerunning the whole upgrade.

BEGIN;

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

-- Ask PostgREST to refresh its RPC signature cache immediately.
NOTIFY pgrst, 'reload schema';

COMMIT;
