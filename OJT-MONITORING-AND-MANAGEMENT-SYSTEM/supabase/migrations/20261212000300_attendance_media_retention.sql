-- Retention (ADR 0017): selfies and raw GPS are removed 12 months after a student's last attendance record.
-- Two steps so storage bytes are never orphaned: the cron route lists expired rows, deletes the objects through the
-- Storage API, then calls scrub to null the paths and coordinates. A failed run simply retries next week.

-- Scrubbed rows keep their dates and credited hours but no photo path.
ALTER TABLE public.attendance ALTER COLUMN time_in_selfie_path DROP NOT NULL;

CREATE OR REPLACE FUNCTION public.list_expired_attendance_media(p_months integer DEFAULT 12, p_limit integer DEFAULT 200)
RETURNS TABLE (attendance_id uuid, time_in_selfie_path text, time_out_selfie_path text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public SET row_security = off AS $$
  SELECT a.attendance_id, a.time_in_selfie_path, a.time_out_selfie_path
  FROM public.attendance a
  WHERE (a.time_in_selfie_path IS NOT NULL OR a.time_out_selfie_path IS NOT NULL
         OR a.time_in_lat IS NOT NULL OR a.time_in_lng IS NOT NULL OR a.time_out_lat IS NOT NULL OR a.time_out_lng IS NOT NULL)
    AND (SELECT max(l.attendance_date) FROM public.attendance l WHERE l.student_id = a.student_id)
        < (now() AT TIME ZONE 'Asia/Manila')::date - make_interval(months => greatest(p_months, 1))
  ORDER BY a.attendance_date
  LIMIT least(greatest(coalesce(p_limit, 200), 1), 1000);
$$;

CREATE OR REPLACE FUNCTION public.scrub_attendance_media(p_ids uuid[])
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public SET row_security = off AS $$
DECLARE n integer;
BEGIN
  UPDATE public.attendance
     SET time_in_selfie_path = NULL, time_out_selfie_path = NULL,
         time_in_lat = NULL, time_in_lng = NULL, time_out_lat = NULL, time_out_lng = NULL
   WHERE attendance_id = ANY (p_ids);
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

-- Only the cron route (service role) may call these.
REVOKE ALL ON FUNCTION public.list_expired_attendance_media(integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.scrub_attendance_media(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_expired_attendance_media(integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.scrub_attendance_media(uuid[]) TO service_role;
