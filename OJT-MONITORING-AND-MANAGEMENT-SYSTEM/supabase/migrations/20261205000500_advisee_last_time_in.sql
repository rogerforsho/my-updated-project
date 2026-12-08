-- ADR 0013: last attendance date per student for the Advisor dashboard. SECURITY INVOKER,
-- so row-level security decides which students the caller sees (an Advisor: only advisees).
-- A SQL aggregate avoids reading thousands of attendance rows past the API row limit.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.advisee_last_time_in()
RETURNS TABLE(student_id uuid, last_time_in date)
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = public AS $$
  SELECT a.student_id, max(a.attendance_date) FROM public.attendance a GROUP BY a.student_id
$$;
REVOKE ALL ON FUNCTION public.advisee_last_time_in() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.advisee_last_time_in() TO authenticated;

COMMIT;
