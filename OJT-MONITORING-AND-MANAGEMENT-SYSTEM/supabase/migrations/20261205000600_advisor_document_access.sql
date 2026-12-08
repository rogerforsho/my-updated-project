-- ADR 0013: an Advisor may open the private documents of their own active advisees.
-- Identical to the definition in 20261019211849_four_account_roles.sql plus one clause
-- (private.advisor_has_student); the owner, Coordinator and Supervisor branches are unchanged.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION private.can_read_private_document(p_name text)
RETURNS boolean LANGUAGE sql SECURITY DEFINER STABLE
SET search_path = public SET row_security = off AS $$
  SELECT coalesce(private.get_my_role() IS NOT NULL AND (
    split_part(p_name, '/', 1) = auth.uid()::text
    OR EXISTS (SELECT 1 FROM public.students s
      WHERE split_part(p_name, '/', 1) IN (s.user_id::text, s.student_id::text)
        AND (s.user_id = auth.uid() OR private.staff_has_student(s.student_id)
          OR private.advisor_has_student(s.student_id)
          OR (private.get_my_role() = 'Supervisor' AND EXISTS (
            SELECT 1 FROM public.student_assignments sa
            JOIN public.supervisors sp ON sp.supervisor_id = sa.supervisor_id
            WHERE sa.student_id = s.student_id AND sa.assignment_status = 'active'
              AND sp.user_id = auth.uid()))))
  ), false);
$$;

COMMIT;
