-- Privacy (RA 10173): store consent with the notice version, and stop Advisors reading raw GPS/selfie columns.
-- ADR 0017.

ALTER TABLE public.students
  ADD COLUMN IF NOT EXISTS privacy_consent_at timestamptz,
  ADD COLUMN IF NOT EXISTS privacy_notice_version text;

-- Advisors may see hours and times, never coordinates or photo paths. RLS is row-level, so the policy that
-- exposed whole attendance rows is replaced by a function that returns only the safe columns.
DROP POLICY IF EXISTS advisor_read_advisee_attendance ON public.attendance;

CREATE OR REPLACE FUNCTION public.advisor_advisee_attendance(p_student_id uuid, p_limit integer DEFAULT 30)
RETURNS TABLE (attendance_date date, time_in timestamptz, time_out timestamptz, verification_status text, credited_hours numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public SET row_security = off AS $$
  SELECT a.attendance_date, a.time_in, a.time_out, a.verification_status, a.credited_hours
  FROM public.attendance a
  WHERE a.student_id = p_student_id AND private.advisor_has_student(p_student_id)
  ORDER BY a.attendance_date DESC
  LIMIT least(greatest(coalesce(p_limit, 30), 1), 100);
$$;

REVOKE ALL ON FUNCTION public.advisor_advisee_attendance(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.advisor_advisee_attendance(uuid, integer) TO authenticated;
