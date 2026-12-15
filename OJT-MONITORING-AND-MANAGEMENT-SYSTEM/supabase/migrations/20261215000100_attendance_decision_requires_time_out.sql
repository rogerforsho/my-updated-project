-- A supervisor or coordinator cannot verify or reject a shift that has no time-out yet.
-- The student can still be on duty; review starts once the time-out (or the auto time-out) is recorded.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.block_attendance_decision_before_time_out()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.verification_status IN ('verified', 'rejected') AND NEW.time_out IS NULL THEN
    RAISE EXCEPTION 'Attendance cannot be verified or rejected before the student times out'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.block_attendance_decision_before_time_out() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS block_attendance_decision_before_time_out ON public.attendance;
-- Updates only: existing open rows and seed inserts are untouched.
CREATE TRIGGER block_attendance_decision_before_time_out
  BEFORE UPDATE OF verification_status ON public.attendance
  FOR EACH ROW WHEN (NEW.verification_status IS DISTINCT FROM OLD.verification_status)
  EXECUTE FUNCTION public.block_attendance_decision_before_time_out();

COMMIT;
