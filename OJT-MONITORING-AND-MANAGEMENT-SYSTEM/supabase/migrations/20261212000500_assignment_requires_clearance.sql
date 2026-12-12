-- A placement needs the student's Pre-deployment Requirements cleared. The web service already checks this
-- (createAssignment -> checkStudentGatewayStatus), but the coordinator INSERT policy only checks role and
-- department, so a signed-in Coordinator calling the API directly could skip it. This is the same rule in the database.
-- Mirrors shared/gateway.ts getGatewayStatus: four approved documents, or one approved combined file, or the four legacy documents.
-- shortcut: matches the canonical report_type names exactly (trim, case-insensitive); older free-text names the app
-- normalises are not matched, so the Coordinator approves a current document instead. Revisit if legacy students are blocked.
CREATE OR REPLACE FUNCTION public.guard_assignment_requires_clearance()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
SET row_security = off
AS $$
DECLARE
  v_types text[];
BEGIN
  -- Only signed-in users are checked. The service role and migrations have no auth.uid(); the web app writes as the user.
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT coalesce(array_agg(DISTINCT lower(btrim(r.report_type))), ARRAY[]::text[]) INTO v_types
  FROM public.reports r
  WHERE r.student_id = NEW.student_id AND r.status = 'approved';

  IF 'pre-deployment requirements' = ANY (v_types)
     OR v_types @> ARRAY['ojt resume', 'ojt placement form', 'endorsement letter', 'parent/guardian consent waiver']
     OR v_types @> ARRAY['parent/guardian consent waiver', 'medical certificate', 'pre-ojt orientation certificate', 'endorsement letter'] THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Cannot assign trainee: the student has not cleared the pre-deployment requirements (4/4 approved).'
    USING ERRCODE = '22023';
END $$;

REVOKE ALL ON FUNCTION public.guard_assignment_requires_clearance() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS guard_assignment_requires_clearance ON public.student_assignments;
CREATE TRIGGER guard_assignment_requires_clearance BEFORE INSERT ON public.student_assignments
  FOR EACH ROW EXECUTE FUNCTION public.guard_assignment_requires_clearance();
