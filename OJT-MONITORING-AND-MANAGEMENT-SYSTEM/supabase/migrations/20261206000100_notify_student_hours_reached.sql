-- Tell the student once, in-app, when their Credited Hours first reach the Required Hours,
-- because that is what unlocks the HTE evaluation and the Final Report.
-- Same function as 20261108000100 plus the notice; it fires only on the change to 'completed'.
CREATE OR REPLACE FUNCTION public.recompute_internship_progress()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=public SET row_security=off AS $$
DECLARE
  v_student_id uuid;
  v_total_hours numeric := 0;
  v_required_hours numeric := 0;
  v_remaining_hours numeric := 0;
  v_status text := 'not_started';
  v_previous text;
  v_user_id uuid;
BEGIN
  v_student_id := coalesce(new.student_id, old.student_id);
  SELECT coalesce(sum(greatest(0,least(12,coalesce(credited_hours,
    extract(epoch FROM (time_out-time_in))/3600.0)))),0)
    INTO v_total_hours
  FROM public.attendance
  WHERE student_id=v_student_id AND verification_status='verified'
    AND time_out IS NOT NULL AND time_out>=time_in;

  SELECT coalesce(required_hours, public.required_hours_for_course(course), 486), user_id
    INTO v_required_hours, v_user_id
  FROM public.students WHERE student_id=v_student_id;
  v_remaining_hours := greatest(0,round(v_required_hours-v_total_hours,2));
  v_total_hours := round(v_total_hours,2);

  IF v_total_hours>=v_required_hours AND v_required_hours>0 THEN
    v_status := 'completed';
  ELSIF v_total_hours>0 THEN
    v_status := 'in_progress';
  END IF;

  SELECT progress_status INTO v_previous FROM public.internship_progress WHERE student_id=v_student_id;

  INSERT INTO public.internship_progress(student_id,completed_hours,remaining_hours,progress_status,updated_at)
  VALUES(v_student_id,v_total_hours,v_remaining_hours,v_status,now())
  ON CONFLICT(student_id) DO UPDATE SET
    completed_hours=excluded.completed_hours, remaining_hours=excluded.remaining_hours,
    progress_status=excluded.progress_status, updated_at=now();

  IF v_status='completed' AND v_previous IS DISTINCT FROM 'completed' AND v_user_id IS NOT NULL THEN
    INSERT INTO public.notifications(receiver_user_id, message, status, notification_date)
    VALUES(v_user_id,
      'You have reached your required OJT hours. Your HTE evaluation and Final Report are now unlocked.',
      'unread', now());
  END IF;
  RETURN coalesce(NEW,OLD);
END;
$$;
REVOKE ALL ON FUNCTION public.recompute_internship_progress() FROM PUBLIC, anon, authenticated;
