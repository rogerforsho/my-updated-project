-- ADR 0013: one row per student with the current advisor, for the Coordinator's
-- assignment page (paging and the "unassigned" filter). security_invoker keeps the
-- caller's row-level security: a Coordinator sees only students in scope, an Advisor
-- only their own advisees.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE VIEW public.advisor_assignment_overview WITH (security_invoker = true) AS
SELECT s.student_id, s.student_number, s.course, s.section,
       u.full_name, u.account_status, a.advisor_user_id
FROM public.students s
JOIN public.users u ON u.user_id = s.user_id
LEFT JOIN public.advisor_students a ON a.student_id = s.student_id AND a.ended_at IS NULL;

REVOKE ALL ON public.advisor_assignment_overview FROM PUBLIC, anon;
GRANT SELECT ON public.advisor_assignment_overview TO authenticated, service_role;

COMMIT;
