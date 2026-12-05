-- ADR 0012: a student can have only one requirement document waiting for review per type. The BFF checks the
-- step first, but two concurrent requests (a double tap) both passed that check and inserted two `submitted`
-- rows. The partial index is the lock; the routes turn its refusal (23505) into a 409.
-- Rejected and approved rows are not covered, so a student can resubmit after a return.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM public.reports
    WHERE status = 'submitted'
      AND report_type IN ('OJT Resume', 'OJT Placement Form', 'Endorsement Letter', 'Parent/Guardian Consent Waiver')
    GROUP BY student_id, report_type HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate submitted requirement documents exist; reject or remove the extra rows first' USING ERRCODE = '23505';
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS reports_one_pending_requirement
  ON public.reports (student_id, report_type)
  WHERE status = 'submitted'
    AND report_type IN ('OJT Resume', 'OJT Placement Form', 'Endorsement Letter', 'Parent/Guardian Consent Waiver');

COMMIT;
