-- A department-targeted announcement is read only by students of that department.
-- Before this, the student read path checked target_role and target_program only, so an ICS announcement
-- with no program (the usual whole-department case) reached IBE students too, and the other way round.
BEGIN;
SET LOCAL lock_timeout = '5s';

DROP POLICY IF EXISTS announcement_student_department_boundary ON public.announcements;
CREATE POLICY announcement_student_department_boundary ON public.announcements AS RESTRICTIVE
  FOR SELECT TO authenticated USING (
    private.get_my_role() <> 'Student'
    OR upper(trim(coalesce(target_department, ''))) = 'ALL'
    OR EXISTS (
      SELECT 1 FROM public.students s
      WHERE s.user_id = auth.uid()
        AND public.course_department(s.course) = upper(trim(target_department))));

COMMIT;
