-- A company (HTE) now belongs to the department that created it. A Coordinator sees, edits and deletes only the
-- companies (and their branches) of the departments they are granted. Before this, every Coordinator saw every company.
-- department NULL = legacy company whose owner could not be worked out (used by both departments, or by neither).
-- NULL stays visible to every Coordinator so no existing placement loses its company name; new companies always get a department.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $$ BEGIN
  IF to_regprocedure('public.ojt_security_revision()') IS NULL OR public.ojt_security_revision() < 46 THEN
    RAISE EXCEPTION 'Apply and verify migrations through 20261123000100 first';
  END IF;
END $$;

ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS department text;
ALTER TABLE public.companies DROP CONSTRAINT IF EXISTS companies_department_valid;
ALTER TABLE public.companies ADD CONSTRAINT companies_department_valid CHECK (department IS NULL OR department IN ('ICS', 'IBE'));
CREATE INDEX IF NOT EXISTS idx_companies_department ON public.companies(department);

-- ---------------------------------------------------------------- backfill
-- Placements decide first (students of one department -> that department; both -> stays shared).
-- With no placements, the Coordinator who created or approved the company decides, if they hold one department.
WITH placed AS (
  SELECT x.company_id, array_agg(DISTINCT x.dept) AS depts FROM (
    SELECT sa.company_id, public.course_department(s.course) AS dept
      FROM public.student_assignments sa JOIN public.students s ON s.student_id = sa.student_id
    UNION ALL
    SELECT ps.company_id, public.course_department(s.course)
      FROM public.practicum_schedules ps JOIN public.students s ON s.student_id = ps.student_id WHERE ps.company_id IS NOT NULL
    UNION ALL
    SELECT cr.company_id, public.course_department(s.course)
      FROM public.company_requests cr JOIN public.students s ON s.student_id = cr.student_id WHERE cr.company_id IS NOT NULL
  ) x WHERE x.company_id IS NOT NULL AND x.dept IS NOT NULL GROUP BY x.company_id
), creators AS (
  SELECT c.company_id, array_agg(DISTINCT g.department_scope) AS depts
  FROM public.companies c
  JOIN public.audit_logs a ON (a.action = 'COMPANY_CREATED' AND a.entity_id::text = c.company_id::text)
    OR (a.action = 'HTE_REQUEST_APPROVE' AND a.details->>'company_id' = c.company_id::text)
  JOIN public.staff_capability_grants g ON g.user_id = a.actor_user_id
    AND g.capability = 'academic_workflows' AND g.department_scope IN ('ICS', 'IBE')
  GROUP BY c.company_id
)
UPDATE public.companies c SET department = CASE
    WHEN cardinality(p.depts) = 1 THEN p.depts[1]
    WHEN p.depts IS NULL AND cardinality(k.depts) = 1 THEN k.depts[1]
  END
FROM public.companies c2
LEFT JOIN placed p ON p.company_id = c2.company_id
LEFT JOIN creators k ON k.company_id = c2.company_id
WHERE c.company_id = c2.company_id AND c.department IS NULL;

DO $$ DECLARE v_open integer; BEGIN
  SELECT count(*) INTO v_open FROM public.companies WHERE department IS NULL;
  RAISE NOTICE 'Companies left without a department (shared by both until assigned): %', v_open;
END $$;

-- ---------------------------------------------------------------- the rule
-- A company's department never changes once set. NULL -> a department is allowed (assigning a legacy company).
CREATE OR REPLACE FUNCTION public.guard_company_department()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF OLD.department IS NOT NULL AND NEW.department IS DISTINCT FROM OLD.department THEN
    RAISE EXCEPTION 'A company stays in the department that created it' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_company_department() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS guard_company_department ON public.companies;
CREATE TRIGGER guard_company_department BEFORE UPDATE OF department ON public.companies
  FOR EACH ROW EXECUTE FUNCTION public.guard_company_department();

-- A Coordinator who holds exactly one department gets it by default, so the web app deployed before this migration
-- (which sends no department) keeps creating companies. A Coordinator holding both must say which; the policy below rejects NULL.
CREATE OR REPLACE FUNCTION public.default_company_department()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET row_security = off AS $$
BEGIN
  IF NEW.department IS NULL AND auth.uid() IS NOT NULL THEN
    SELECT CASE WHEN count(DISTINCT g.department_scope) = 1 THEN min(g.department_scope) END INTO NEW.department
    FROM public.users u JOIN public.staff_capability_grants g ON g.user_id = u.user_id
    WHERE u.user_id = auth.uid() AND u.role = 'Coordinator' AND u.account_status = 'active'
      AND g.capability = 'academic_workflows' AND g.revoked_at IS NULL AND g.department_scope IN ('ICS', 'IBE');
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.default_company_department() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS default_company_department ON public.companies;
CREATE TRIGGER default_company_department BEFORE INSERT ON public.companies
  FOR EACH ROW EXECUTE FUNCTION public.default_company_department();

CREATE OR REPLACE FUNCTION private.coordinator_can_see_company(p_company_id uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER STABLE
SET search_path = public SET row_security = off AS $$
  SELECT EXISTS (SELECT 1 FROM public.companies c
    WHERE c.company_id = p_company_id AND (c.department IS NULL OR private.staff_has_department(c.department)));
$$;
REVOKE ALL ON FUNCTION private.coordinator_can_see_company(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.coordinator_can_see_company(uuid) TO authenticated, service_role;

-- RESTRICTIVE: ANDed with every existing policy, and only Coordinators are narrowed (students and Supervisors read as before).
DROP POLICY IF EXISTS company_department_boundary ON public.companies;
CREATE POLICY company_department_boundary ON public.companies AS RESTRICTIVE
  FOR ALL TO authenticated
  USING (private.get_my_role() <> 'Coordinator' OR department IS NULL OR private.staff_has_department(department))
  WITH CHECK (private.get_my_role() <> 'Coordinator' OR department IS NULL OR private.staff_has_department(department));

-- A Coordinator can only create a company for a department they hold.
DROP POLICY IF EXISTS company_department_insert ON public.companies;
CREATE POLICY company_department_insert ON public.companies AS RESTRICTIVE
  FOR INSERT TO authenticated
  WITH CHECK (private.get_my_role() <> 'Coordinator' OR (department IS NOT NULL AND private.staff_has_department(department)));

DROP POLICY IF EXISTS company_branch_department_boundary ON public.company_branches;
CREATE POLICY company_branch_department_boundary ON public.company_branches AS RESTRICTIVE
  FOR ALL TO authenticated
  USING (private.get_my_role() <> 'Coordinator' OR private.coordinator_can_see_company(company_id))
  WITH CHECK (private.get_my_role() <> 'Coordinator' OR private.coordinator_can_see_company(company_id));

-- ---------------------------------------------------------------- approving a student's HTE request
-- Same body as 20261024000700 except the new company takes the requesting student's department, and the duplicate-name
-- check only looks at that department's companies (and unassigned legacy ones).
CREATE OR REPLACE FUNCTION public.review_company_request(
  p_request_id uuid, p_decision text, p_feedback text DEFAULT NULL,
  p_latitude numeric DEFAULT NULL, p_longitude numeric DEFAULT NULL, p_radius integer DEFAULT 150
)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER
SET search_path = '' SET row_security = off AS $$
DECLARE v_actor public.users%ROWTYPE; v_request public.company_requests%ROWTYPE; v_company_id uuid; v_branch_id uuid; v_department text;
BEGIN
  IF auth.uid() IS NULL OR p_request_id IS NULL OR p_decision IS NULL OR p_decision NOT IN ('approve', 'reject') THEN RETURN 'invalid_request'; END IF;
  SELECT * INTO v_actor FROM public.users WHERE user_id = auth.uid() AND role = 'Coordinator' AND account_status = 'active';
  IF NOT FOUND THEN RETURN 'forbidden'; END IF;
  SELECT * INTO v_request FROM public.company_requests WHERE request_id = p_request_id AND status = 'pending' FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  IF NOT private.staff_has_student(v_request.student_id) THEN RETURN 'forbidden'; END IF;
  IF p_decision = 'reject' AND length(trim(coalesce(p_feedback, ''))) = 0 THEN RETURN 'feedback_required'; END IF;
  IF p_decision = 'reject' THEN
    UPDATE public.company_requests SET status = 'rejected', feedback = left(trim(p_feedback), 3000), reviewed_by = auth.uid()
    WHERE request_id = p_request_id;
  ELSE
    IF p_latitude IS NULL OR p_longitude IS NULL OR p_radius IS NULL
       OR (p_latitude IS NULL) <> (p_longitude IS NULL)
       OR (p_latitude IS NOT NULL AND (p_latitude < -90 OR p_latitude > 90 OR p_longitude < -180 OR p_longitude > 180))
       OR p_radius NOT BETWEEN 30 AND 50 THEN RETURN 'invalid_geofence'; END IF;
    SELECT public.course_department(s.course) INTO v_department FROM public.students s WHERE s.student_id = v_request.student_id;
    IF v_department IS NULL THEN RETURN 'forbidden'; END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(lower(trim(v_request.requested_company_name)), 0));
    IF EXISTS (SELECT 1 FROM public.companies c WHERE lower(trim(c.company_name)) = lower(trim(v_request.requested_company_name))
               AND (c.department IS NULL OR c.department = v_department))
      THEN RETURN 'duplicate_company'; END IF;
    INSERT INTO public.companies(
      company_name, address, contact_person, contact_email, contact_number, status,
      latitude, longitude, geofence_radius_meters, geofence_enabled, department
    ) VALUES (
      trim(v_request.requested_company_name), trim(v_request.company_address), trim(v_request.contact_person),
      lower(trim(v_request.contact_email)), trim(v_request.contact_number), 'active',
      p_latitude, p_longitude, p_radius, p_latitude IS NOT NULL, v_department
    ) RETURNING company_id INTO v_company_id;
    UPDATE public.company_branches SET branch_name = trim(v_request.requested_branch_name),
      address = trim(v_request.branch_address), latitude = p_latitude, longitude = p_longitude,
      geofence_radius_meters = p_radius, geofence_enabled = p_latitude IS NOT NULL,
      updated_at = now() WHERE company_id = v_company_id AND is_primary RETURNING branch_id INTO v_branch_id;
    UPDATE public.company_requests SET status = 'approved', feedback = nullif(left(trim(coalesce(p_feedback, '')), 3000), ''),
      reviewed_by = auth.uid(), company_id = v_company_id, branch_id = v_branch_id
    WHERE request_id = p_request_id;
  END IF;
  INSERT INTO public.notifications(receiver_user_id, message, status, notification_date)
  SELECT s.user_id, CASE WHEN p_decision = 'approve'
    THEN 'Your HTE request was approved. Your OJT Coordinator will complete branch and supervisor placement.'
    ELSE 'Your HTE request needs changes. Review your OJT Coordinator feedback in the mobile app.' END,
    'unread', now() FROM public.students s WHERE s.student_id = v_request.student_id;
  INSERT INTO public.audit_logs(actor_user_id, action, entity_type, entity_id, details)
  VALUES (auth.uid(), 'HTE_REQUEST_' || upper(p_decision), 'company_request', p_request_id::text,
    jsonb_build_object('company_id', v_company_id, 'branch_id', v_branch_id));
  RETURN 'ok';
END;
$$;
REVOKE ALL ON FUNCTION public.review_company_request(uuid, text, text, numeric, numeric, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_company_request(uuid, text, text, numeric, numeric, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.ojt_security_revision()
RETURNS integer LANGUAGE sql IMMUTABLE AS $$ SELECT 47 $$;
REVOKE ALL ON FUNCTION public.ojt_security_revision() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ojt_security_revision() TO service_role;

COMMIT;
