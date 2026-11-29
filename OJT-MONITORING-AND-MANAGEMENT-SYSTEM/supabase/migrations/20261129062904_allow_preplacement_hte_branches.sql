-- An HTE's branches must be prepared before a student can be placed there.
-- Creation follows the same active Coordinator grant as HTE management; edits to
-- branches already in use keep their existing student-scoped policy.
CREATE OR REPLACE FUNCTION private.coordinator_can_create_company_branch(p_company_id uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER STABLE
SET search_path = '' SET row_security = off AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.users u
    JOIN public.staff_capability_grants g ON g.user_id = u.user_id
      AND g.capability = 'academic_workflows' AND g.revoked_at IS NULL
    JOIN public.companies c ON c.company_id = p_company_id AND c.status = 'active'
    WHERE u.user_id = auth.uid() AND u.role = 'Coordinator' AND u.account_status = 'active'
  )
$$;
REVOKE ALL ON FUNCTION private.coordinator_can_create_company_branch(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.coordinator_can_create_company_branch(uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS coordinator_create_company_branches ON public.company_branches;
CREATE POLICY coordinator_create_company_branches ON public.company_branches FOR INSERT TO authenticated
  WITH CHECK (private.coordinator_can_create_company_branch(company_id));

DROP POLICY IF EXISTS active_company_branches_read ON public.company_branches;
CREATE POLICY active_company_branches_read ON public.company_branches FOR SELECT TO authenticated
  USING (private.student_owns_company_branch(branch_id, company_id)
    OR private.coordinator_has_company_branch_context(company_id)
    OR (status = 'active' AND private.coordinator_can_create_company_branch(company_id))
    OR (private.get_my_role() = 'Supervisor' AND EXISTS (
      SELECT 1 FROM public.student_assignments sa
      WHERE sa.company_id = company_branches.company_id AND sa.branch_id = company_branches.branch_id
        AND sa.assignment_status = 'active'
        AND sa.supervisor_id = private.get_my_supervisor_id()
        AND private.supervisor_has_active_student(sa.student_id)
    )));
