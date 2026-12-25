-- ojt_staff_announcement_write was FOR ALL, so as a restrictive policy it also filtered SELECT: a Coordinator holds
-- no grant for department 'All', so institution-wide announcements were hidden from every Coordinator.
-- Split it into write-only policies with the same rule; reads stay governed by ojt_staff_announcement_read.
BEGIN;
SET LOCAL lock_timeout = '5s';

DROP POLICY IF EXISTS ojt_staff_announcement_write ON public.announcements;

DROP POLICY IF EXISTS ojt_staff_announcement_insert ON public.announcements;
CREATE POLICY ojt_staff_announcement_insert ON public.announcements AS RESTRICTIVE
  FOR INSERT TO authenticated WITH CHECK (
    private.get_my_role() <> 'Coordinator'
    OR (private.staff_has_department(target_department)
        AND (target_program IS NULL OR private.staff_has_program(target_program))));

DROP POLICY IF EXISTS ojt_staff_announcement_update ON public.announcements;
CREATE POLICY ojt_staff_announcement_update ON public.announcements AS RESTRICTIVE
  FOR UPDATE TO authenticated USING (
    private.get_my_role() <> 'Coordinator'
    OR (private.staff_has_department(target_department)
        AND (target_program IS NULL OR private.staff_has_program(target_program))))
  WITH CHECK (
    private.get_my_role() <> 'Coordinator'
    OR (private.staff_has_department(target_department)
        AND (target_program IS NULL OR private.staff_has_program(target_program))));

DROP POLICY IF EXISTS ojt_staff_announcement_delete ON public.announcements;
CREATE POLICY ojt_staff_announcement_delete ON public.announcements AS RESTRICTIVE
  FOR DELETE TO authenticated USING (
    private.get_my_role() <> 'Coordinator'
    OR (private.staff_has_department(target_department)
        AND (target_program IS NULL OR private.staff_has_program(target_program))));

COMMIT;
