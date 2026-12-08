-- Coordinator/Supervisor Video Calls (ADR 0014).
-- A call belongs to one chat conversation (one Eligible OJT Coordinator-Supervisor Pair). Only the two
-- participants can read it; every write goes through the SECURITY DEFINER functions below, which re-check
-- the pair rule (chat_pair_is_eligible) on request, accept, propose and join. Nothing is recorded: the row
-- keeps only the pair, state, times and the signalling room id.
-- Windows: ring 60 s, join from 10 min before to 30 min after a scheduled time, reminder 15 min before,
-- an "active" call nobody ended is closed after 2 h so it cannot block the pair forever.

CREATE TABLE IF NOT EXISTS public.video_calls (
  call_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.chat_conversations(conversation_id) ON DELETE CASCADE,
  requested_by uuid NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  state text NOT NULL CONSTRAINT video_calls_state_valid CHECK (state IN
    ('requested','scheduled','declined','cancelled','ringing','active','ended','missed')),
  scheduled_for timestamptz,
  ring_expires_at timestamptz,
  room_id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  reminder_sent_at timestamptz,
  started_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT video_calls_time_required CHECK (state NOT IN ('requested','scheduled') OR scheduled_for IS NOT NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS video_calls_one_open_per_conversation
  ON public.video_calls(conversation_id) WHERE state IN ('requested','scheduled','ringing','active');
CREATE INDEX IF NOT EXISTS video_calls_conversation_created_idx ON public.video_calls(conversation_id, created_at DESC);

ALTER TABLE public.video_calls ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS video_calls_participant_read ON public.video_calls;
CREATE POLICY video_calls_participant_read ON public.video_calls
  FOR SELECT TO authenticated USING (public.chat_can_read_conversation(conversation_id));
REVOKE ALL ON public.video_calls FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.video_calls TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.video_calls TO service_role;

-- Generic in-app notice, linked to the conversation like chat notices; no content preview.
CREATE OR REPLACE FUNCTION public.video_call_notify(p_sender uuid, p_receiver uuid, p_message text, p_conversation_id uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER
SET search_path = public SET row_security = off AS $$
  INSERT INTO public.notifications(sender_user_id, receiver_user_id, message, related_conversation_id)
  VALUES (p_sender, p_receiver, p_message, p_conversation_id);
$$;
REVOKE ALL ON FUNCTION public.video_call_notify(uuid, uuid, text, uuid) FROM PUBLIC, anon, authenticated;

-- Persist time-based transitions. Called at the start of every call function (so a stale row can never be
-- joined) and by the cron housekeeping. p_conversation_id NULL = every conversation.
CREATE OR REPLACE FUNCTION public.expire_video_calls(p_conversation_id uuid DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off AS $$
DECLARE r record; v_count integer := 0; v_n integer;
BEGIN
  FOR r IN
    WITH u AS (
      UPDATE public.video_calls vc SET state = 'missed', ended_at = now(), updated_at = now()
      WHERE vc.state = 'ringing' AND vc.ring_expires_at < now()
        AND (p_conversation_id IS NULL OR vc.conversation_id = p_conversation_id)
      RETURNING vc.conversation_id, vc.requested_by)
    SELECT u.conversation_id, u.requested_by,
      CASE WHEN cc.coordinator_user_id = u.requested_by THEN cc.supervisor_user_id ELSE cc.coordinator_user_id END AS peer
    FROM u JOIN public.chat_conversations cc ON cc.conversation_id = u.conversation_id
  LOOP
    PERFORM public.video_call_notify(r.requested_by, r.peer, 'Missed video call', r.conversation_id);
    v_count := v_count + 1;
  END LOOP;

  FOR r IN
    WITH u AS (
      UPDATE public.video_calls vc SET state = 'missed', ended_at = now(), updated_at = now()
      WHERE vc.state = 'scheduled' AND vc.scheduled_for + interval '30 minutes' < now()
        AND (p_conversation_id IS NULL OR vc.conversation_id = p_conversation_id)
      RETURNING vc.conversation_id, vc.requested_by)
    SELECT u.conversation_id, cc.coordinator_user_id, cc.supervisor_user_id FROM u
    JOIN public.chat_conversations cc ON cc.conversation_id = u.conversation_id
  LOOP
    PERFORM public.video_call_notify(r.coordinator_user_id, r.supervisor_user_id, 'Missed video call', r.conversation_id);
    PERFORM public.video_call_notify(r.supervisor_user_id, r.coordinator_user_id, 'Missed video call', r.conversation_id);
    v_count := v_count + 1;
  END LOOP;

  -- An unanswered request whose time has passed simply lapses.
  FOR r IN
    WITH u AS (
      UPDATE public.video_calls vc SET state = 'cancelled', ended_at = now(), updated_at = now()
      WHERE vc.state = 'requested' AND vc.scheduled_for + interval '30 minutes' < now()
        AND (p_conversation_id IS NULL OR vc.conversation_id = p_conversation_id)
      RETURNING vc.conversation_id, vc.requested_by)
    SELECT u.conversation_id, u.requested_by FROM u
  LOOP
    PERFORM public.video_call_notify(r.requested_by, r.requested_by, 'Video call request expired', r.conversation_id);
    v_count := v_count + 1;
  END LOOP;

  UPDATE public.video_calls vc SET state = 'ended', ended_at = now(), updated_at = now()
  WHERE vc.state = 'active' AND vc.started_at < now() - interval '2 hours'
    AND (p_conversation_id IS NULL OR vc.conversation_id = p_conversation_id);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_count + v_n;
END;
$$;
REVOKE ALL ON FUNCTION public.expire_video_calls(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_video_calls(uuid) TO service_role;

-- Resolve the signed-in active Coordinator/Supervisor; anyone else (Student, Advisor, Admin) is refused.
CREATE OR REPLACE FUNCTION public.video_call_actor_role()
RETURNS text LANGUAGE sql SECURITY DEFINER STABLE
SET search_path = public SET row_security = off AS $$
  SELECT u.role FROM public.users u
  WHERE u.user_id = auth.uid() AND u.account_status = 'active' AND u.role IN ('Coordinator','Supervisor');
$$;
REVOKE ALL ON FUNCTION public.video_call_actor_role() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.request_video_call(p_counterpart_user_id uuid, p_scheduled_for timestamptz DEFAULT NULL)
RETURNS TABLE(call_id uuid, conversation_id uuid, state text, room_id uuid)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off AS $$
#variable_conflict use_column
DECLARE v_user uuid := auth.uid(); v_role text := public.video_call_actor_role();
  v_coord uuid; v_sup uuid; v_conv uuid; v_call uuid; v_state text; v_room uuid; v_name text;
BEGIN
  IF v_role IS NULL OR p_counterpart_user_id IS NULL THEN
    RAISE EXCEPTION 'Invalid video call participant' USING ERRCODE = '22023';
  END IF;
  IF v_role = 'Coordinator' THEN v_coord := v_user; v_sup := p_counterpart_user_id;
  ELSE v_coord := p_counterpart_user_id; v_sup := v_user; END IF;
  IF NOT public.chat_pair_is_eligible(v_coord, v_sup) THEN
    RAISE EXCEPTION 'This conversation is archived or the participant is not eligible' USING ERRCODE = '42501';
  END IF;
  IF p_scheduled_for IS NOT NULL AND (p_scheduled_for < now() - interval '1 minute' OR p_scheduled_for > now() + interval '60 days') THEN
    RAISE EXCEPTION 'Choose a time within the next 60 days' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.chat_conversations(coordinator_user_id, supervisor_user_id) VALUES (v_coord, v_sup)
    ON CONFLICT (coordinator_user_id, supervisor_user_id) DO NOTHING;
  SELECT c.conversation_id INTO v_conv FROM public.chat_conversations c
    WHERE c.coordinator_user_id = v_coord AND c.supervisor_user_id = v_sup;
  PERFORM public.expire_video_calls(v_conv);
  BEGIN
    INSERT INTO public.video_calls(conversation_id, requested_by, state, scheduled_for, ring_expires_at)
    VALUES (v_conv, v_user, CASE WHEN p_scheduled_for IS NULL THEN 'ringing' ELSE 'requested' END, p_scheduled_for,
      CASE WHEN p_scheduled_for IS NULL THEN now() + interval '60 seconds' END)
    RETURNING video_calls.call_id, video_calls.state, video_calls.room_id INTO v_call, v_state, v_room;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'This conversation already has an open video call' USING ERRCODE = '55006';
  END;
  SELECT u.full_name INTO v_name FROM public.users u WHERE u.user_id = v_user;
  PERFORM public.video_call_notify(v_user, p_counterpart_user_id,
    CASE WHEN v_state = 'ringing' THEN 'Incoming video call from ' ELSE 'Video call requested by ' END || coalesce(v_name, 'your counterpart'), v_conv);
  RETURN QUERY SELECT v_call, v_conv, v_state, v_room;
END;
$$;
REVOKE ALL ON FUNCTION public.request_video_call(uuid, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_video_call(uuid, timestamptz) TO authenticated;

-- accept | decline | propose (propose = counter with another time; the proposer becomes the requester).
CREATE OR REPLACE FUNCTION public.respond_video_call(p_call_id uuid, p_action text, p_scheduled_for timestamptz DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off AS $$
#variable_conflict use_column
DECLARE v_user uuid := auth.uid(); v_role text := public.video_call_actor_role(); v record; v_peer uuid; v_name text;
BEGIN
  IF v_role IS NULL OR p_action NOT IN ('accept','decline','propose') THEN
    RAISE EXCEPTION 'Invalid video call response' USING ERRCODE = '22023';
  END IF;
  SELECT vc.conversation_id INTO v FROM public.video_calls vc WHERE vc.call_id = p_call_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Video call unavailable' USING ERRCODE = '42501'; END IF;
  PERFORM public.expire_video_calls(v.conversation_id);
  SELECT vc.*, cc.coordinator_user_id, cc.supervisor_user_id INTO v
    FROM public.video_calls vc JOIN public.chat_conversations cc ON cc.conversation_id = vc.conversation_id
    WHERE vc.call_id = p_call_id FOR UPDATE OF vc;
  IF v_user NOT IN (v.coordinator_user_id, v.supervisor_user_id) THEN
    RAISE EXCEPTION 'Video call unavailable' USING ERRCODE = '42501';
  END IF;
  IF v.state <> 'requested' OR v.requested_by = v_user THEN
    RAISE EXCEPTION 'This request can no longer be answered' USING ERRCODE = '55000';
  END IF;
  v_peer := v.requested_by;
  SELECT u.full_name INTO v_name FROM public.users u WHERE u.user_id = v_user;
  IF p_action = 'decline' THEN
    UPDATE public.video_calls SET state = 'declined', ended_at = now(), updated_at = now() WHERE call_id = p_call_id;
    PERFORM public.video_call_notify(v_user, v_peer, 'Video call declined by ' || coalesce(v_name, 'your counterpart'), v.conversation_id);
    RETURN 'declined';
  END IF;
  IF NOT public.chat_pair_is_eligible(v.coordinator_user_id, v.supervisor_user_id) THEN
    RAISE EXCEPTION 'This conversation is archived or the participant is not eligible' USING ERRCODE = '42501';
  END IF;
  IF p_action = 'accept' THEN
    UPDATE public.video_calls SET state = 'scheduled', updated_at = now() WHERE call_id = p_call_id;
    PERFORM public.video_call_notify(v_user, v_peer, 'Video call accepted by ' || coalesce(v_name, 'your counterpart'), v.conversation_id);
    RETURN 'scheduled';
  END IF;
  IF p_scheduled_for IS NULL OR p_scheduled_for < now() - interval '1 minute' OR p_scheduled_for > now() + interval '60 days' THEN
    RAISE EXCEPTION 'Choose a time within the next 60 days' USING ERRCODE = '22023';
  END IF;
  UPDATE public.video_calls SET requested_by = v_user, scheduled_for = p_scheduled_for, reminder_sent_at = NULL, updated_at = now()
    WHERE call_id = p_call_id;
  PERFORM public.video_call_notify(v_user, v_peer, 'New video call time proposed by ' || coalesce(v_name, 'your counterpart'), v.conversation_id);
  RETURN 'requested';
END;
$$;
REVOKE ALL ON FUNCTION public.respond_video_call(uuid, text, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.respond_video_call(uuid, text, timestamptz) TO authenticated;

-- Cancel a request / scheduled call, the caller's own ringing call, or decline a call that is ringing for you.
CREATE OR REPLACE FUNCTION public.cancel_video_call(p_call_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off AS $$
#variable_conflict use_column
DECLARE v_user uuid := auth.uid(); v_role text := public.video_call_actor_role(); v record; v_peer uuid; v_new text; v_name text;
BEGIN
  IF v_role IS NULL THEN RAISE EXCEPTION 'Video call unavailable' USING ERRCODE = '42501'; END IF;
  SELECT vc.conversation_id INTO v FROM public.video_calls vc WHERE vc.call_id = p_call_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Video call unavailable' USING ERRCODE = '42501'; END IF;
  PERFORM public.expire_video_calls(v.conversation_id);
  SELECT vc.*, cc.coordinator_user_id, cc.supervisor_user_id INTO v
    FROM public.video_calls vc JOIN public.chat_conversations cc ON cc.conversation_id = vc.conversation_id
    WHERE vc.call_id = p_call_id FOR UPDATE OF vc;
  IF v_user NOT IN (v.coordinator_user_id, v.supervisor_user_id) THEN
    RAISE EXCEPTION 'Video call unavailable' USING ERRCODE = '42501';
  END IF;
  IF v.state NOT IN ('requested','scheduled','ringing') THEN
    RAISE EXCEPTION 'This video call can no longer be cancelled' USING ERRCODE = '55000';
  END IF;
  v_new := CASE WHEN v.state = 'ringing' AND v.requested_by <> v_user THEN 'declined' ELSE 'cancelled' END;
  v_peer := CASE WHEN v.coordinator_user_id = v_user THEN v.supervisor_user_id ELSE v.coordinator_user_id END;
  UPDATE public.video_calls SET state = v_new, ended_at = now(), updated_at = now() WHERE call_id = p_call_id;
  SELECT u.full_name INTO v_name FROM public.users u WHERE u.user_id = v_user;
  PERFORM public.video_call_notify(v_user, v_peer, 'Video call ' || v_new || ' by ' || coalesce(v_name, 'your counterpart'), v.conversation_id);
  RETURN v_new;
END;
$$;
REVOKE ALL ON FUNCTION public.cancel_video_call(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_video_call(uuid) TO authenticated;

-- Enter a call. Re-checks the pair rule, the ring window and the scheduled join window at join time.
-- Returns the signalling room; the client opens Realtime channel 'video-call:<room_id>'.
CREATE OR REPLACE FUNCTION public.join_video_call(p_call_id uuid)
RETURNS TABLE(call_id uuid, room_id uuid, state text, peer_user_id uuid)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off AS $$
#variable_conflict use_column
DECLARE v_user uuid := auth.uid(); v_role text := public.video_call_actor_role(); v record; v_state text;
BEGIN
  IF v_role IS NULL THEN RAISE EXCEPTION 'Video call unavailable' USING ERRCODE = '42501'; END IF;
  SELECT vc.conversation_id INTO v FROM public.video_calls vc WHERE vc.call_id = p_call_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Video call unavailable' USING ERRCODE = '42501'; END IF;
  PERFORM public.expire_video_calls(v.conversation_id);
  SELECT vc.*, cc.coordinator_user_id, cc.supervisor_user_id INTO v
    FROM public.video_calls vc JOIN public.chat_conversations cc ON cc.conversation_id = vc.conversation_id
    WHERE vc.call_id = p_call_id FOR UPDATE OF vc;
  IF v_user NOT IN (v.coordinator_user_id, v.supervisor_user_id) THEN
    RAISE EXCEPTION 'Video call unavailable' USING ERRCODE = '42501';
  END IF;
  IF NOT public.chat_pair_is_eligible(v.coordinator_user_id, v.supervisor_user_id) THEN
    RAISE EXCEPTION 'This conversation is archived or the participant is not eligible' USING ERRCODE = '42501';
  END IF;
  v_state := v.state;
  IF v.state = 'ringing' THEN
    IF v.requested_by <> v_user THEN v_state := 'active'; END IF;
  ELSIF v.state = 'scheduled' THEN
    IF now() < v.scheduled_for - interval '10 minutes' THEN
      RAISE EXCEPTION 'This video call has not opened yet' USING ERRCODE = '55000';
    END IF;
    v_state := 'active';
  ELSIF v.state <> 'active' THEN
    RAISE EXCEPTION 'This video call is not open' USING ERRCODE = '55000';
  END IF;
  IF v_state <> v.state THEN
    UPDATE public.video_calls SET state = v_state, started_at = coalesce(started_at, now()), ring_expires_at = NULL, updated_at = now()
      WHERE call_id = p_call_id;
  END IF;
  RETURN QUERY SELECT v.call_id, v.room_id, v_state,
    CASE WHEN v.coordinator_user_id = v_user THEN v.supervisor_user_id ELSE v.coordinator_user_id END;
END;
$$;
REVOKE ALL ON FUNCTION public.join_video_call(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.join_video_call(uuid) TO authenticated;

-- Either participant may end an active call, even if the placement has since ended. Idempotent.
CREATE OR REPLACE FUNCTION public.end_video_call(p_call_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off AS $$
#variable_conflict use_column
DECLARE v_user uuid := auth.uid(); v record;
BEGIN
  IF public.video_call_actor_role() IS NULL THEN RAISE EXCEPTION 'Video call unavailable' USING ERRCODE = '42501'; END IF;
  SELECT vc.*, cc.coordinator_user_id, cc.supervisor_user_id INTO v
    FROM public.video_calls vc JOIN public.chat_conversations cc ON cc.conversation_id = vc.conversation_id
    WHERE vc.call_id = p_call_id FOR UPDATE OF vc;
  IF NOT FOUND OR v_user NOT IN (v.coordinator_user_id, v.supervisor_user_id) THEN
    RAISE EXCEPTION 'Video call unavailable' USING ERRCODE = '42501';
  END IF;
  IF v.state = 'ended' THEN RETURN 'ended'; END IF;
  IF v.state <> 'active' THEN RAISE EXCEPTION 'This video call is not in progress' USING ERRCODE = '55000'; END IF;
  UPDATE public.video_calls SET state = 'ended', ended_at = now(), updated_at = now() WHERE call_id = p_call_id;
  RETURN 'ended';
END;
$$;
REVOKE ALL ON FUNCTION public.end_video_call(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.end_video_call(uuid) TO authenticated;

-- Cron housekeeping (service role only): persist expiries and send the 15-minute reminders once.
CREATE OR REPLACE FUNCTION public.process_video_call_housekeeping()
RETURNS TABLE(expired integer, reminded integer)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public SET row_security = off AS $$
#variable_conflict use_column
DECLARE r record; v_expired integer; v_reminded integer := 0;
BEGIN
  v_expired := public.expire_video_calls(NULL);
  FOR r IN
    WITH u AS (
      UPDATE public.video_calls vc SET reminder_sent_at = now()
      WHERE vc.state = 'scheduled' AND vc.reminder_sent_at IS NULL
        AND vc.scheduled_for - interval '15 minutes' <= now() AND vc.scheduled_for + interval '30 minutes' > now()
      RETURNING vc.conversation_id)
    SELECT u.conversation_id, cc.coordinator_user_id, cc.supervisor_user_id FROM u
    JOIN public.chat_conversations cc ON cc.conversation_id = u.conversation_id
  LOOP
    PERFORM public.video_call_notify(r.coordinator_user_id, r.supervisor_user_id, 'Video call starting soon', r.conversation_id);
    PERFORM public.video_call_notify(r.supervisor_user_id, r.coordinator_user_id, 'Video call starting soon', r.conversation_id);
    v_reminded := v_reminded + 1;
  END LOOP;
  RETURN QUERY SELECT v_expired, v_reminded;
END;
$$;
REVOKE ALL ON FUNCTION public.process_video_call_housekeeping() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_video_call_housekeeping() TO service_role;

-- Realtime: signalling is a private Broadcast channel named 'video-call:<room_id>', open only to the two
-- participants of a call that is still open. Guarded so a database without Supabase Realtime still migrates.
CREATE OR REPLACE FUNCTION public.video_call_can_signal(p_topic text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER STABLE
SET search_path = public SET row_security = off AS $$
BEGIN
  IF p_topic IS NULL OR p_topic !~ '^video-call:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RETURN false; END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.video_calls vc
    JOIN public.chat_conversations cc ON cc.conversation_id = vc.conversation_id
    JOIN public.users u ON u.user_id = auth.uid() AND u.account_status = 'active'
      AND ((u.role = 'Coordinator' AND cc.coordinator_user_id = u.user_id) OR (u.role = 'Supervisor' AND cc.supervisor_user_id = u.user_id))
    WHERE vc.room_id = substr(p_topic, 12)::uuid AND vc.state IN ('ringing','scheduled','active'));
END;
$$;
REVOKE ALL ON FUNCTION public.video_call_can_signal(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.video_call_can_signal(text) TO authenticated, service_role;

DO $$ BEGIN
  IF to_regclass('realtime.messages') IS NOT NULL AND to_regprocedure('realtime.topic()') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS video_call_signal_read ON realtime.messages';
    EXECUTE 'DROP POLICY IF EXISTS video_call_signal_write ON realtime.messages';
    EXECUTE 'CREATE POLICY video_call_signal_read ON realtime.messages FOR SELECT TO authenticated USING (public.video_call_can_signal((SELECT realtime.topic())))';
    EXECUTE 'CREATE POLICY video_call_signal_write ON realtime.messages FOR INSERT TO authenticated WITH CHECK (public.video_call_can_signal((SELECT realtime.topic())))';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'video_calls') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.video_calls;
  END IF;
END $$;
