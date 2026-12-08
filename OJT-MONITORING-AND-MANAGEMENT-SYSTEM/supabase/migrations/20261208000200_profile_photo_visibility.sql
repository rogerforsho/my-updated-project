-- ADR 0016: a Profile Photo is readable by its owner and by the people the owner is linked to, and by nobody else.
-- The bucket and its fixed path (profile-photos/<user_id>/avatar.jpg) are unchanged (20261206000200); this adds the
-- rule that decides who may read someone else's file, so the web and the mobile app cannot disagree.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.profile_photo_visible_to(p_owner uuid, p_viewer uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER STABLE
SET search_path = public SET row_security = off AS $$
  -- A signed-in caller may only ask about themselves, so the function cannot be used to probe who is linked to whom.
  SELECT p_owner IS NOT NULL AND p_viewer IS NOT NULL AND (auth.uid() IS NULL OR auth.uid() = p_viewer) AND (
    p_owner = p_viewer
    OR (
      EXISTS (SELECT 1 FROM public.users o WHERE o.user_id = p_owner AND o.account_status = 'active')
      AND EXISTS (SELECT 1 FROM public.users v WHERE v.user_id = p_viewer AND v.account_status = 'active')
      AND (
        -- Coordinator and Supervisor: an Eligible Pair, or a Conversation kept as read-only history.
        EXISTS (
          SELECT 1 FROM public.chat_conversations cc
          WHERE (cc.coordinator_user_id = p_owner AND cc.supervisor_user_id = p_viewer)
             OR (cc.coordinator_user_id = p_viewer AND cc.supervisor_user_id = p_owner))
        OR public.chat_pair_is_eligible(p_owner, p_viewer)
        OR public.chat_pair_is_eligible(p_viewer, p_owner)
        -- Advisor and advisee (the active link only).
        OR EXISTS (
          SELECT 1 FROM public.advisor_students l JOIN public.students s ON s.student_id = l.student_id
          WHERE l.ended_at IS NULL
            AND ((l.advisor_user_id = p_owner AND s.user_id = p_viewer) OR (l.advisor_user_id = p_viewer AND s.user_id = p_owner)))
        -- Student and the Supervisor they are actively placed with.
        OR EXISTS (
          SELECT 1 FROM public.student_assignments sa
          JOIN public.supervisors sp ON sp.supervisor_id = sa.supervisor_id
          JOIN public.students s ON s.student_id = sa.student_id
          WHERE sa.assignment_status = 'active'
            AND ((sp.user_id = p_owner AND s.user_id = p_viewer) OR (sp.user_id = p_viewer AND s.user_id = p_owner)))
        -- Student and a Coordinator whose grant covers the student's department and program.
        OR EXISTS (
          SELECT 1 FROM public.students s
          JOIN public.staff_capability_grants g ON g.capability = 'academic_workflows' AND g.revoked_at IS NULL
            AND g.department_scope = public.course_department(s.course)
            AND (g.program_scope IS NULL OR public.program_key_for_course(s.course) = ANY (g.program_scope))
          JOIN public.users cu ON cu.user_id = g.user_id AND cu.role = 'Coordinator' AND cu.account_status = 'active'
          WHERE (s.user_id = p_owner AND g.user_id = p_viewer) OR (s.user_id = p_viewer AND g.user_id = p_owner))
        -- Members of the same department group chat.
        OR EXISTS (
          SELECT 1 FROM (VALUES ('ICS'), ('IBE')) d(department)
          WHERE public.group_chat_has_member(p_owner, d.department) AND public.group_chat_has_member(p_viewer, d.department))
      )
    )
  );
$$;
REVOKE ALL ON FUNCTION public.profile_photo_visible_to(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.profile_photo_visible_to(uuid, uuid) TO authenticated, service_role;

-- Linked people read the photo; the owner-only policy from 20261206000200 stays. The folder name is checked
-- before it is cast so a stray object name can never raise an error.
DROP POLICY IF EXISTS profile_photos_read_linked ON storage.objects;
CREATE POLICY profile_photos_read_linked ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'profile-photos'
    AND CASE WHEN (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
             THEN public.profile_photo_visible_to(((storage.foldername(name))[1])::uuid, auth.uid())
             ELSE false END
  );

COMMIT;
