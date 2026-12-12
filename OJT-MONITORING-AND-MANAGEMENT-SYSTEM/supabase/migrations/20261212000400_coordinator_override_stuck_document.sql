BEGIN;
SET LOCAL lock_timeout = '5s';

DO $$ BEGIN
  IF to_regprocedure('public.ojt_security_revision()') IS NULL
     OR public.ojt_security_revision() < 42
     OR to_regprocedure('private.staff_has_student(uuid)') IS NULL
     OR to_regclass('public.reports') IS NULL
     OR to_regclass('public.audit_logs') IS NULL THEN
    RAISE EXCEPTION 'Apply and verify authorization and migrations through revision 42 first';
  END IF;
END $$;

-- A Coordinator may decide a review that has been stuck for 7 days: a Weekly Journal still
-- waiting on its Supervisor, or a gateway requirement left in 'reviewed'. The decision and the
-- audit row commit together; the audit details keep the reviewer who was bypassed.
CREATE OR REPLACE FUNCTION public.coordinator_override_stuck_document(
  p_report_id uuid,
  p_decision text,
  p_reason text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
SET row_security = off
AS $$
DECLARE
  v_role text;
  v_status text;
  v_report public.reports%ROWTYPE;
  v_is_journal boolean;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_now timestamptz := clock_timestamp();
  v_stuck_after interval := interval '7 days';
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'An authenticated OJT Coordinator is required' USING ERRCODE = '42501';
  END IF;
  SELECT u.role, u.account_status INTO v_role, v_status FROM public.users u WHERE u.user_id = auth.uid();
  IF v_role IS DISTINCT FROM 'Coordinator' OR v_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'An active OJT Coordinator is required' USING ERRCODE = '42501';
  END IF;
  IF p_decision IS NULL OR p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Invalid override decision' USING ERRCODE = '22023';
  END IF;
  IF length(v_reason) NOT BETWEEN 10 AND 1000 THEN
    RAISE EXCEPTION 'Override reason must contain 10 to 1000 characters' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_report FROM public.reports r WHERE r.report_id = p_report_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Document not found' USING ERRCODE = 'P0002';
  END IF;
  IF NOT private.staff_has_student(v_report.student_id) THEN
    RAISE EXCEPTION 'Document is outside the Coordinator department grants' USING ERRCODE = '42501';
  END IF;

  v_is_journal := lower(btrim(coalesce(v_report.report_type, ''))) IN ('daily journal', 'accomplishment report', 'weekly journal');

  IF v_is_journal THEN
    IF v_report.supervisor_decision IS NOT NULL THEN
      RAISE EXCEPTION 'Journal was already decided' USING ERRCODE = '23505';
    END IF;
    IF v_report.submission_date > v_now - v_stuck_after THEN
      RAISE EXCEPTION 'Journal is not stuck yet' USING ERRCODE = '55000';
    END IF;
    UPDATE public.reports
       SET supervisor_decision = CASE p_decision WHEN 'approved' THEN 'approved' ELSE 'returned' END,
           supervisor_decided_by = auth.uid(),
           supervisor_decided_at = v_now,
           supervisor_feedback = 'Decided by the OJT Coordinator: ' || v_reason,
           supervisor_endorsed_at = v_now,
           updated_at = v_now
     WHERE report_id = p_report_id;
  ELSE
    IF v_report.status <> 'reviewed' THEN
      RAISE EXCEPTION 'Requirement is not stuck' USING ERRCODE = '23505';
    END IF;
    IF v_report.updated_at > v_now - v_stuck_after THEN
      RAISE EXCEPTION 'Requirement is not stuck yet' USING ERRCODE = '55000';
    END IF;
    UPDATE public.reports
       SET status = p_decision, remarks = v_reason, updated_at = v_now
     WHERE report_id = p_report_id;
  END IF;

  INSERT INTO public.audit_logs(actor_user_id, action, entity_type, entity_id, details)
  VALUES (
    auth.uid(),
    'DOCUMENT_COORDINATOR_OVERRIDE',
    'report',
    p_report_id,
    jsonb_build_object(
      'student_id', v_report.student_id,
      'report_type', v_report.report_type,
      'decision', p_decision,
      'override_reason', v_reason,
      'previous_status', v_report.status,
      'bypassed_supervisor_decision', v_report.supervisor_decision
    )
  );

  RETURN p_report_id;
END;
$$;

REVOKE ALL ON FUNCTION public.coordinator_override_stuck_document(uuid, text, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.coordinator_override_stuck_document(uuid, text, text) TO authenticated;

COMMIT;
