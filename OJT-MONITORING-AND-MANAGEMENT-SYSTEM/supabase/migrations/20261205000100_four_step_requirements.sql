-- ADR 0012: four ordered pre-deployment requirements. The four documents stay `reports` rows (same
-- review, remarks, audit and storage rules); this adds only the data they need:
--   * reports.details: the company details a student enters with the OJT Placement Form. Advisory only,
--     the Coordinator still verifies and assigns the placement.
--   * student_resume_details: the resume fields registration does not hold (contact, address, education,
--     skills, certifications). One row per student, written by the web BFF (service role), never by a
--     client. The student and the department's OJT Coordinator can read it; Supervisors get no policy.
-- Deliberately NOT in the completion-freeze trigger list (20261021000100).
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $$ BEGIN
  IF to_regprocedure('private.get_my_student_id()') IS NULL
     OR to_regprocedure('private.staff_has_student(uuid)') IS NULL THEN
    RAISE EXCEPTION 'Apply and verify the four-role authorization migrations first';
  END IF;
END $$;

ALTER TABLE public.reports
  ADD COLUMN IF NOT EXISTS details jsonb;
ALTER TABLE public.reports DROP CONSTRAINT IF EXISTS reports_details_valid;
ALTER TABLE public.reports ADD CONSTRAINT reports_details_valid
  CHECK (details IS NULL OR (jsonb_typeof(details) = 'object' AND length(details::text) <= 2000));

CREATE TABLE IF NOT EXISTS public.student_resume_details (
  student_id uuid PRIMARY KEY REFERENCES public.students(student_id) ON DELETE CASCADE,
  mobile_number text NOT NULL CHECK (mobile_number ~ '^[0-9+() -]{7,20}$'),
  address text NOT NULL CHECK (length(trim(address)) BETWEEN 1 AND 300),
  -- [{ level, school, address, year_graduated }]; the shape is checked by the BFF.
  education jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(education) = 'array' AND jsonb_array_length(education) <= 8 AND length(education::text) <= 4000),
  skills text NOT NULL DEFAULT '' CHECK (length(skills) <= 1500),
  certifications text NOT NULL DEFAULT '' CHECK (length(certifications) <= 1500),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.student_resume_details ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.student_resume_details FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.student_resume_details TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.student_resume_details TO service_role;

DROP POLICY IF EXISTS resume_details_read_student_or_coordinator ON public.student_resume_details;
CREATE POLICY resume_details_read_student_or_coordinator ON public.student_resume_details
  FOR SELECT TO authenticated USING (
    (private.get_my_role() = 'Student' AND student_id = private.get_my_student_id())
    OR (private.get_my_role() = 'Coordinator' AND private.staff_has_student(student_id))
  );

NOTIFY pgrst, 'reload schema';
COMMIT;
