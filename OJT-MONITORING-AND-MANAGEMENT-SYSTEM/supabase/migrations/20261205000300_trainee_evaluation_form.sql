-- Evaluation Form for Practicum Trainees: Part I asks the Supervisor for the division assigned and the
-- field of training given. Both are nullable so evaluations saved with the older five-dimension rubric
-- stay valid; the per-criterion points of the new form live in the existing rubric_scores column, and
-- performance_score, its guards, RLS and the clearance rule are unchanged.
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.evaluations
  ADD COLUMN IF NOT EXISTS division_assigned text,
  ADD COLUMN IF NOT EXISTS field_of_training text;

ALTER TABLE public.evaluations DROP CONSTRAINT IF EXISTS evaluations_division_assigned_len;
ALTER TABLE public.evaluations ADD CONSTRAINT evaluations_division_assigned_len
  CHECK (division_assigned IS NULL OR length(trim(division_assigned)) BETWEEN 1 AND 120);
ALTER TABLE public.evaluations DROP CONSTRAINT IF EXISTS evaluations_field_of_training_len;
ALTER TABLE public.evaluations ADD CONSTRAINT evaluations_field_of_training_len
  CHECK (field_of_training IS NULL OR length(trim(field_of_training)) BETWEEN 1 AND 120);

COMMIT;
