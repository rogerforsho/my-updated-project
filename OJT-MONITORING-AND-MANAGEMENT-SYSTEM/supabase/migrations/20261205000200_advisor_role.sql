-- ADR 0013: OJT Advisor role. Additive and forward-only.
-- An Advisor gets SELECT on its own active advisees (and nothing else), may leave
-- feedback on a document through one narrow function, and chats with advisees
-- through service_role functions. No existing role gains access: every existing
-- permissive policy names its roles, and the restrictive staff boundaries only
-- constrain Coordinators and Admins.
-- Companies and Supervisor names for the dashboard are read by the web service
-- (service client) after advisorOwnsStudent(); they are not exposed through RLS here.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Role ---------------------------------------------------------------------
ALTER TABLE public.users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE public.users ADD CONSTRAINT users_role_check
  CHECK (role IN ('Student', 'Coordinator', 'Supervisor', 'Admin', 'Advisor'));

ALTER TABLE public.users DROP COLUMN account_category;
ALTER TABLE public.users ADD COLUMN account_category text
  GENERATED ALWAYS AS (
    CASE role
      WHEN 'Student' THEN 'OJT Student'
      WHEN 'Coordinator' THEN 'OJT Coordinator'
      WHEN 'Supervisor' THEN 'Supervisor'
      WHEN 'Admin' THEN 'Super Admin'
      WHEN 'Advisor' THEN 'OJT Advisor'
    END
  ) STORED;
COMMENT ON COLUMN public.users.account_category IS
  'User-facing category label for the five supported account roles.';

CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role text := coalesce(new.raw_app_meta_data->>'role', 'Student');
  v_student_num text;
  v_id_card text := new.raw_user_meta_data->>'id_card_path';
BEGIN
  IF v_role NOT IN ('Student', 'Coordinator', 'Supervisor', 'Admin', 'Advisor') THEN
    RAISE EXCEPTION 'Unsupported account role' USING ERRCODE = '23514';
  END IF;

  IF nullif(trim(new.email), '') IS NULL THEN
    RAISE EXCEPTION 'Account email is required' USING ERRCODE = '23514';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.users u
    WHERE lower(u.email) = lower(trim(new.email)) AND u.user_id <> new.id
  ) THEN
    RAISE EXCEPTION 'Account email is already in use' USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.users (user_id, full_name, email, role, account_status)
  VALUES (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), ''),
    lower(trim(new.email)),
    v_role,
    'pending'
  )
  ON CONFLICT (user_id) DO UPDATE SET
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role;

  IF v_role = 'Student' THEN
    v_student_num := coalesce(
      nullif(trim(new.raw_user_meta_data->>'student_number'), ''),
      'PENDING-' || substr(new.id::text, 1, 8)
    );

    IF EXISTS (
      SELECT 1 FROM public.students s
      WHERE s.student_number = v_student_num AND s.user_id <> new.id
    ) THEN
      RAISE EXCEPTION 'Student number is already linked to an account' USING ERRCODE = '23505';
    END IF;

    INSERT INTO public.students (
      user_id, student_number, course, year_level, status, id_card_path
    )
    VALUES (
      new.id,
      v_student_num,
      coalesce(nullif(trim(new.raw_user_meta_data->>'course'), ''), 'BSIT'),
      coalesce((new.raw_user_meta_data->>'year_level')::integer, 4),
      'active',
      v_id_card
    )
    ON CONFLICT (user_id) DO UPDATE SET
      student_number = CASE
        WHEN excluded.student_number LIKE 'PENDING-%'
          AND students.student_number NOT LIKE 'PENDING-%'
        THEN students.student_number
        ELSE excluded.student_number
      END,
      course = excluded.course,
      year_level = excluded.year_level,
      id_card_path = coalesce(excluded.id_card_path, students.id_card_path);
  END IF;

  RETURN new;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.handle_new_auth_user() FROM PUBLIC, anon, authenticated;

-- 2. Optional section (ADR 0012 addendum) -------------------------------------
ALTER TABLE public.students ADD COLUMN IF NOT EXISTS section text;
ALTER TABLE public.students DROP CONSTRAINT IF EXISTS students_section_valid;
ALTER TABLE public.students ADD CONSTRAINT students_section_valid
  CHECK (section IS NULL OR (section = btrim(section) AND char_length(section) BETWEEN 1 AND 40));

-- 3. Advisors and advisee links -----------------------------------------------
CREATE TABLE public.advisors (
  user_id uuid PRIMARY KEY REFERENCES public.users(user_id) ON DELETE CASCADE,
  department text NOT NULL CHECK (department IN ('ICS', 'IBE')),
  created_by uuid REFERENCES public.users(user_id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.advisor_students (
  assignment_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.students(student_id) ON DELETE CASCADE,
  advisor_user_id uuid NOT NULL REFERENCES public.advisors(user_id) ON DELETE RESTRICT,
  assigned_by uuid REFERENCES public.users(user_id) ON DELETE SET NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  CONSTRAINT advisor_students_period CHECK (ended_at IS NULL OR ended_at >= assigned_at)
);
CREATE UNIQUE INDEX advisor_students_one_active ON public.advisor_students (student_id) WHERE ended_at IS NULL;
CREATE INDEX advisor_students_advisor_active ON public.advisor_students (advisor_user_id) WHERE ended_at IS NULL;

-- Feedback lives beside, not inside, the Coordinator's remarks.
ALTER TABLE public.reports
  ADD COLUMN IF NOT EXISTS advisor_feedback text,
  ADD COLUMN IF NOT EXISTS advisor_feedback_by uuid REFERENCES public.users(user_id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS advisor_feedback_at timestamptz;

-- 4. Access helpers ------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.advisor_has_student(p_student_id uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER STABLE
SET search_path = public SET row_security = off AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.advisor_students a
    JOIN public.users u ON u.user_id = a.advisor_user_id
    WHERE a.student_id = p_student_id AND a.advisor_user_id = auth.uid() AND a.ended_at IS NULL
      AND u.role = 'Advisor' AND u.account_status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION private.advisor_has_user(p_user_id uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER STABLE
SET search_path = public SET row_security = off AS $$
  SELECT EXISTS (SELECT 1 FROM public.students s
    WHERE s.user_id = p_user_id AND private.advisor_has_student(s.student_id));
$$;

CREATE OR REPLACE FUNCTION private.is_own_student(p_student_id uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER STABLE
SET search_path = public SET row_security = off AS $$
  SELECT EXISTS (SELECT 1 FROM public.students s WHERE s.student_id = p_student_id AND s.user_id = auth.uid());
$$;

REVOKE ALL ON FUNCTION private.advisor_has_student(uuid), private.advisor_has_user(uuid), private.is_own_student(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.advisor_has_student(uuid), private.advisor_has_user(uuid), private.is_own_student(uuid) TO authenticated, service_role;

-- 5. Advisor read policies (permissive, SELECT only) ---------------------------
ALTER TABLE public.advisors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.advisor_students ENABLE ROW LEVEL SECURITY;

CREATE POLICY advisor_read_own_profile ON public.advisors FOR SELECT TO authenticated
  USING (user_id = auth.uid());
CREATE POLICY advisor_read_own_links ON public.advisor_students FOR SELECT TO authenticated
  USING (advisor_user_id = auth.uid() AND ended_at IS NULL);
CREATE POLICY student_read_own_advisor_link ON public.advisor_students FOR SELECT TO authenticated
  USING (ended_at IS NULL AND private.is_own_student(student_id));
CREATE POLICY coordinator_read_advisor_links ON public.advisor_students FOR SELECT TO authenticated
  USING (private.get_my_role() = 'Coordinator' AND private.staff_has_student(student_id));
CREATE POLICY coordinator_read_advisors ON public.advisors FOR SELECT TO authenticated
  USING (private.get_my_role() = 'Coordinator' AND private.staff_has_department(department));
CREATE POLICY student_read_own_advisor ON public.advisors FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.advisor_students a WHERE a.advisor_user_id = advisors.user_id AND private.is_own_student(a.student_id)));

CREATE POLICY advisor_read_advisee_students ON public.students FOR SELECT TO authenticated
  USING (private.advisor_has_student(student_id));
CREATE POLICY advisor_read_advisee_users ON public.users FOR SELECT TO authenticated
  USING (private.advisor_has_user(user_id));
CREATE POLICY advisor_read_advisee_reports ON public.reports FOR SELECT TO authenticated
  USING (private.advisor_has_student(student_id));
CREATE POLICY advisor_read_advisee_attendance ON public.attendance FOR SELECT TO authenticated
  USING (private.advisor_has_student(student_id));
CREATE POLICY advisor_read_advisee_assignments ON public.student_assignments FOR SELECT TO authenticated
  USING (private.advisor_has_student(student_id));
CREATE POLICY advisor_read_advisee_progress ON public.internship_progress FOR SELECT TO authenticated
  USING (private.advisor_has_student(student_id));

-- Writes only through the functions below.
REVOKE INSERT, UPDATE, DELETE ON public.advisors, public.advisor_students FROM authenticated, anon;

-- A student also needs to see the name of their advisor's user row.
CREATE POLICY student_read_own_advisor_user ON public.users FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.advisor_students a
    WHERE a.advisor_user_id = users.user_id AND a.ended_at IS NULL AND private.is_own_student(a.student_id)));

-- 6. Assignment (Coordinator) --------------------------------------------------
CREATE OR REPLACE FUNCTION private.assign_advisor_core(p_actor uuid, p_student_ids uuid[], p_advisor uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off AS $$
DECLARE
  v_dept text; v_sid uuid; v_course text; v_n integer := 0;
BEGIN
  SELECT a.department INTO v_dept FROM public.advisors a
  JOIN public.users u ON u.user_id = a.user_id
  WHERE a.user_id = p_advisor AND u.role = 'Advisor' AND u.account_status = 'active';
  IF v_dept IS NULL THEN
    RAISE EXCEPTION 'Advisor not found or not active' USING ERRCODE = '22023';
  END IF;
  FOR v_sid IN SELECT DISTINCT x FROM unnest(coalesce(p_student_ids, '{}')) AS x LOOP
    SELECT s.course INTO v_course FROM public.students s WHERE s.student_id = v_sid;
    IF v_course IS NULL THEN
      RAISE EXCEPTION 'Student not found' USING ERRCODE = '22023';
    END IF;
    IF NOT private.staff_has_course(v_course) THEN
      RAISE EXCEPTION 'Student is outside your department scope' USING ERRCODE = '42501';
    END IF;
    IF public.course_department(v_course) IS DISTINCT FROM v_dept THEN
      RAISE EXCEPTION 'Advisor and student are in different departments' USING ERRCODE = '22023';
    END IF;
    IF EXISTS (SELECT 1 FROM public.advisor_students WHERE student_id = v_sid AND ended_at IS NULL AND advisor_user_id = p_advisor) THEN
      CONTINUE;
    END IF;
    UPDATE public.advisor_students SET ended_at = now() WHERE student_id = v_sid AND ended_at IS NULL;
    INSERT INTO public.advisor_students (student_id, advisor_user_id, assigned_by) VALUES (v_sid, p_advisor, p_actor);
    INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, details)
    VALUES (p_actor, 'advisor_assigned', 'student', v_sid::text, jsonb_build_object('advisor_user_id', p_advisor));
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END;
$$;
REVOKE ALL ON FUNCTION private.assign_advisor_core(uuid, uuid[], uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.assign_advisor(p_student_ids uuid[], p_advisor uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off AS $$
BEGIN
  IF private.get_my_role() IS DISTINCT FROM 'Coordinator' THEN
    RAISE EXCEPTION 'OJT Coordinator access required' USING ERRCODE = '42501';
  END IF;
  RETURN private.assign_advisor_core(auth.uid(), p_student_ids, p_advisor);
END;
$$;

-- Bulk by course + section. Only students without an advisor unless p_only_unassigned is false.
CREATE OR REPLACE FUNCTION public.assign_advisor_by_section(p_course text, p_section text, p_advisor uuid, p_only_unassigned boolean DEFAULT true)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off AS $$
DECLARE v_ids uuid[];
BEGIN
  IF private.get_my_role() IS DISTINCT FROM 'Coordinator' THEN
    RAISE EXCEPTION 'OJT Coordinator access required' USING ERRCODE = '42501';
  END IF;
  IF nullif(btrim(coalesce(p_section, '')), '') IS NULL OR nullif(btrim(coalesce(p_course, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Course and section are required' USING ERRCODE = '22023';
  END IF;
  SELECT array_agg(s.student_id) INTO v_ids
  FROM public.students s JOIN public.users u ON u.user_id = s.user_id
  WHERE s.course = btrim(p_course) AND lower(s.section) = lower(btrim(p_section))
    AND u.account_status = 'active' AND private.staff_has_course(s.course)
    AND (NOT p_only_unassigned OR NOT EXISTS (
      SELECT 1 FROM public.advisor_students a WHERE a.student_id = s.student_id AND a.ended_at IS NULL));
  RETURN private.assign_advisor_core(auth.uid(), v_ids, p_advisor);
END;
$$;

CREATE OR REPLACE FUNCTION public.unassign_advisor(p_student_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off AS $$
DECLARE v_n integer;
BEGIN
  IF private.get_my_role() IS DISTINCT FROM 'Coordinator' OR NOT private.staff_has_student(p_student_id) THEN
    RAISE EXCEPTION 'OJT Coordinator access required' USING ERRCODE = '42501';
  END IF;
  UPDATE public.advisor_students SET ended_at = now() WHERE student_id = p_student_id AND ended_at IS NULL;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n > 0 THEN
    INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, details)
    VALUES (auth.uid(), 'advisor_unassigned', 'student', p_student_id::text, '{}'::jsonb);
  END IF;
  RETURN v_n > 0;
END;
$$;

REVOKE ALL ON FUNCTION public.assign_advisor(uuid[], uuid), public.assign_advisor_by_section(text, text, uuid, boolean), public.unassign_advisor(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_advisor(uuid[], uuid), public.assign_advisor_by_section(text, text, uuid, boolean), public.unassign_advisor(uuid) TO authenticated;

-- An advisor with active advisees cannot be deactivated or rejected.
CREATE OR REPLACE FUNCTION private.block_advisor_removal()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF new.role = 'Advisor' AND new.account_status IN ('inactive', 'rejected')
     AND old.account_status IS DISTINCT FROM new.account_status
     AND EXISTS (SELECT 1 FROM public.advisor_students a WHERE a.advisor_user_id = new.user_id AND a.ended_at IS NULL) THEN
    RAISE EXCEPTION 'Advisor still has active advisees; reassign them first' USING ERRCODE = '23503';
  END IF;
  RETURN new;
END;
$$;
DROP TRIGGER IF EXISTS advisor_removal_guard ON public.users;
CREATE TRIGGER advisor_removal_guard BEFORE UPDATE OF account_status ON public.users
  FOR EACH ROW EXECUTE FUNCTION private.block_advisor_removal();

-- 7. Document feedback (never changes status) ----------------------------------
CREATE OR REPLACE FUNCTION public.advisor_add_document_feedback(p_report_id uuid, p_feedback text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off AS $$
DECLARE
  v_student uuid; v_type text; v_user uuid;
  v_text text := btrim(coalesce(p_feedback, ''));
BEGIN
  IF v_text = '' OR char_length(v_text) > 2000 THEN
    RAISE EXCEPTION 'Feedback must be 1 to 2000 characters' USING ERRCODE = '22023';
  END IF;
  SELECT r.student_id, r.report_type INTO v_student, v_type FROM public.reports r WHERE r.report_id = p_report_id;
  IF v_student IS NULL OR NOT private.advisor_has_student(v_student) THEN
    RAISE EXCEPTION 'Not your advisee''s document' USING ERRCODE = '42501';
  END IF;
  UPDATE public.reports SET advisor_feedback = v_text, advisor_feedback_by = auth.uid(), advisor_feedback_at = now()
  WHERE report_id = p_report_id;
  SELECT s.user_id INTO v_user FROM public.students s WHERE s.student_id = v_student;
  INSERT INTO public.notifications (sender_user_id, receiver_user_id, message)
  VALUES (auth.uid(), v_user, 'Your advisor left feedback on your ' || v_type || '.');
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.advisor_add_document_feedback(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.advisor_add_document_feedback(uuid, text) TO authenticated;

-- 8. Messaging -----------------------------------------------------------------
CREATE TABLE public.advisor_conversations (
  conversation_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  advisor_user_id uuid NOT NULL REFERENCES public.advisors(user_id) ON DELETE RESTRICT,
  student_id uuid NOT NULL REFERENCES public.students(student_id) ON DELETE CASCADE,
  advisor_last_read_at timestamptz,
  student_last_read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (advisor_user_id, student_id)
);
CREATE TABLE public.advisor_messages (
  message_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.advisor_conversations(conversation_id) ON DELETE CASCADE,
  sender_user_id uuid REFERENCES public.users(user_id) ON DELETE SET NULL,
  content text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 4000),
  kind text NOT NULL DEFAULT 'message' CHECK (kind IN ('message', 'template', 'broadcast')),
  client_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (sender_user_id, client_id)
);
CREATE INDEX advisor_messages_conversation_created ON public.advisor_messages (conversation_id, created_at DESC);

CREATE OR REPLACE FUNCTION private.advisor_chat_can_read(p_conversation_id uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER STABLE
SET search_path = public SET row_security = off AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.advisor_conversations c
    WHERE c.conversation_id = p_conversation_id
      AND (private.is_own_student(c.student_id)
        OR (c.advisor_user_id = auth.uid() AND private.advisor_has_student(c.student_id)))
  );
$$;
REVOKE ALL ON FUNCTION private.advisor_chat_can_read(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.advisor_chat_can_read(uuid) TO authenticated, service_role;

ALTER TABLE public.advisor_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.advisor_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY advisor_chat_read_conversations ON public.advisor_conversations FOR SELECT TO authenticated
  USING (private.advisor_chat_can_read(conversation_id));
CREATE POLICY advisor_chat_read_messages ON public.advisor_messages FOR SELECT TO authenticated
  USING (private.advisor_chat_can_read(conversation_id));
REVOKE INSERT, UPDATE, DELETE ON public.advisor_conversations, public.advisor_messages FROM authenticated, anon;

-- service_role only: the web/mobile BFF authenticates the caller, then passes p_sender.
CREATE OR REPLACE FUNCTION public.post_advisor_message(
  p_sender uuid, p_student_id uuid, p_content text, p_kind text DEFAULT 'message', p_client_id uuid DEFAULT NULL)
RETURNS TABLE(message_id uuid, conversation_id uuid, created_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off AS $$
DECLARE
  v_text text := btrim(coalesce(p_content, ''));
  v_role text; v_advisor uuid; v_student_user uuid; v_conv uuid; v_id uuid; v_at timestamptz; v_receiver uuid;
BEGIN
  IF v_text = '' OR char_length(v_text) > 4000 OR p_kind NOT IN ('message', 'template', 'broadcast') THEN
    RAISE EXCEPTION 'Invalid advisor message' USING ERRCODE = '22023';
  END IF;
  SELECT u.role INTO v_role FROM public.users u WHERE u.user_id = p_sender AND u.account_status = 'active';
  SELECT s.user_id INTO v_student_user FROM public.students s WHERE s.student_id = p_student_id;
  SELECT a.advisor_user_id INTO v_advisor FROM public.advisor_students a
  WHERE a.student_id = p_student_id AND a.ended_at IS NULL;
  IF v_advisor IS NULL OR v_student_user IS NULL THEN
    RAISE EXCEPTION 'Student has no active advisor' USING ERRCODE = '42501';
  END IF;
  IF v_role = 'Advisor' AND p_sender = v_advisor THEN
    v_receiver := v_student_user;
  ELSIF v_role = 'Student' AND p_sender = v_student_user AND p_kind = 'message' THEN
    v_receiver := v_advisor;
  ELSE
    RAISE EXCEPTION 'Not allowed to message in this conversation' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.advisor_conversations AS c (advisor_user_id, student_id) VALUES (v_advisor, p_student_id)
  ON CONFLICT (advisor_user_id, student_id) DO NOTHING;
  SELECT c.conversation_id INTO v_conv FROM public.advisor_conversations c
  WHERE c.advisor_user_id = v_advisor AND c.student_id = p_student_id;

  INSERT INTO public.advisor_messages AS m (conversation_id, sender_user_id, content, kind, client_id)
  VALUES (v_conv, p_sender, v_text, p_kind, p_client_id)
  ON CONFLICT (sender_user_id, client_id) DO NOTHING
  RETURNING m.message_id, m.created_at INTO v_id, v_at;
  IF v_id IS NULL THEN
    SELECT m.message_id, m.created_at INTO v_id, v_at FROM public.advisor_messages m
    WHERE m.sender_user_id = p_sender AND m.client_id = p_client_id;
  ELSE
    -- One unread notification per sender and receiver, so a chat does not flood the feed.
    IF NOT EXISTS (SELECT 1 FROM public.notifications n
      WHERE n.sender_user_id = p_sender AND n.receiver_user_id = v_receiver AND n.status = 'unread') THEN
      INSERT INTO public.notifications (sender_user_id, receiver_user_id, message)
      VALUES (p_sender, v_receiver, CASE WHEN p_kind = 'broadcast' THEN 'New announcement from your advisor.'
        WHEN v_role = 'Advisor' THEN 'New message from your advisor.' ELSE 'New message from your advisee.' END);
    END IF;
    IF v_role = 'Advisor' THEN
      UPDATE public.advisor_conversations ac SET advisor_last_read_at = v_at WHERE ac.conversation_id = v_conv;
    ELSE
      UPDATE public.advisor_conversations ac SET student_last_read_at = v_at WHERE ac.conversation_id = v_conv;
    END IF;
  END IF;
  RETURN QUERY SELECT v_id, v_conv, v_at;
END;
$$;

-- Fan-out to every active advisee. A repeated p_client_id never double-posts.
CREATE OR REPLACE FUNCTION public.broadcast_advisor_message(p_sender uuid, p_content text, p_client_id uuid DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off AS $$
DECLARE v_sid uuid; v_n integer := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.user_id = p_sender AND u.role = 'Advisor' AND u.account_status = 'active') THEN
    RAISE EXCEPTION 'Advisor access required' USING ERRCODE = '42501';
  END IF;
  FOR v_sid IN SELECT a.student_id FROM public.advisor_students a WHERE a.advisor_user_id = p_sender AND a.ended_at IS NULL LOOP
    PERFORM public.post_advisor_message(p_sender, v_sid, p_content, 'broadcast',
      CASE WHEN p_client_id IS NULL THEN NULL ELSE md5(p_client_id::text || v_sid::text)::uuid END);
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_advisor_conversation_read(p_conversation_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off AS $$
DECLARE v_student uuid; v_advisor uuid;
BEGIN
  SELECT c.student_id, c.advisor_user_id INTO v_student, v_advisor FROM public.advisor_conversations c WHERE c.conversation_id = p_conversation_id;
  IF v_student IS NULL OR NOT private.advisor_chat_can_read(p_conversation_id) THEN
    RAISE EXCEPTION 'Conversation not available' USING ERRCODE = '42501';
  END IF;
  IF v_advisor = auth.uid() THEN
    UPDATE public.advisor_conversations SET advisor_last_read_at = now() WHERE conversation_id = p_conversation_id;
  ELSE
    UPDATE public.advisor_conversations SET student_last_read_at = now() WHERE conversation_id = p_conversation_id;
  END IF;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.post_advisor_message(uuid, uuid, text, text, uuid), public.broadcast_advisor_message(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.post_advisor_message(uuid, uuid, text, text, uuid), public.broadcast_advisor_message(uuid, text, uuid) TO service_role;
REVOKE ALL ON FUNCTION public.mark_advisor_conversation_read(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_advisor_conversation_read(uuid) TO authenticated;

COMMIT;
