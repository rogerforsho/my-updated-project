-- Student profile photo: one private object per user at profile-photos/<user_id>/avatar.jpg.
-- No table column: the path is fixed, so the phone just asks for a signed URL of its own file.
-- Uploads are mediated by /api/mobile/profile-photo (rate limited, upload token), like the other student uploads.
BEGIN;
SET LOCAL lock_timeout = '5s';

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('profile-photos', 'profile-photos', false, 2097152, ARRAY['image/jpeg'])
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 2097152,
  allowed_mime_types = ARRAY['image/jpeg'];

-- A signed-in user can read only their own folder.
DROP POLICY IF EXISTS profile_photos_read_own ON storage.objects;
CREATE POLICY profile_photos_read_own ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'profile-photos' AND (storage.foldername(name))[1] = auth.uid()::text);

-- Direct authenticated writes would bypass the rate limit; upload tokens come from the server route.
DROP POLICY IF EXISTS profile_photos_server_insert_boundary ON storage.objects;
CREATE POLICY profile_photos_server_insert_boundary ON storage.objects
  AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (bucket_id <> 'profile-photos');
DROP POLICY IF EXISTS profile_photos_server_update_boundary ON storage.objects;
CREATE POLICY profile_photos_server_update_boundary ON storage.objects
  AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (bucket_id <> 'profile-photos')
  WITH CHECK (bucket_id <> 'profile-photos');

-- Same function as 20261205000700 with one more allowed action: 'avatar_upload'.
CREATE OR REPLACE FUNCTION public.claim_auth_rate_limit(
  p_action text, p_subject_hash text, p_max_attempts integer, p_window_seconds integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path = '' SET row_security = off AS $$
DECLARE
  v_window_start timestamptz;
  v_attempts integer;
BEGIN
  IF p_action IS NULL
     OR p_action NOT IN (
       'login', 'register', 'password_reset_request', 'password_reset_verify', 'id_card_upload',
       'report_upload', 'report_submit', 'attendance_submit', 'selfie_upload',
       'password_reset_admin', 'student_import', 'group_chat_post',
       'advisor_message', 'advisor_broadcast', 'avatar_upload'
     )
     OR p_subject_hash IS NULL OR p_subject_hash !~ '^[0-9a-f]{64}$'
     OR p_max_attempts IS NULL OR p_max_attempts < 1 OR p_max_attempts > 100
     OR p_window_seconds IS NULL OR p_window_seconds < 60 OR p_window_seconds > 86400 THEN
    RAISE EXCEPTION 'Invalid rate limit parameters';
  END IF;

  v_window_start := to_timestamp(floor(extract(epoch FROM clock_timestamp()) / p_window_seconds) * p_window_seconds);

  INSERT INTO public.auth_rate_limits AS limits (action, subject_hash, window_start, attempts)
  VALUES (p_action, p_subject_hash, v_window_start, 1)
  ON CONFLICT (action, subject_hash, window_start)
  DO UPDATE SET attempts = limits.attempts + 1
  RETURNING attempts INTO v_attempts;

  IF v_attempts = p_max_attempts + 1 THEN
    INSERT INTO public.audit_logs (actor_user_id, action, entity_type, details)
    VALUES (NULL, 'RATE_LIMIT_BLOCKED', 'auth', jsonb_build_object('action', p_action));
  END IF;

  IF random() < 0.01 THEN
    DELETE FROM public.auth_rate_limits WHERE window_start < now() - interval '7 days';
  END IF;

  RETURN v_attempts <= p_max_attempts;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_auth_rate_limit(text, text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_auth_rate_limit(text, text, integer, integer) TO service_role;

COMMIT;
