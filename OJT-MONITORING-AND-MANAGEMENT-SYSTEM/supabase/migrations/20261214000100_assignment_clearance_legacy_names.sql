-- The placement trigger (20261212000500) only matched the canonical report_type names, while the web gateway
-- (shared/gateway.ts matchesDoc -> normalizeDocType) also accepts older free-text names such as "Resume" or "Placement Letter".
-- A Coordinator could pass the web check and then be rejected by the database. This maps names the same way.
-- Keep gateway_doc_key in step with normalizeDocType: same substring rules, same order, first match wins.
-- scripts/check-assignment-clearance.cjs feeds both sides the same names and fails if they drift.
CREATE OR REPLACE FUNCTION public.gateway_doc_key(p_type text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN t LIKE '%moa%' THEN t
    WHEN t LIKE '%resume%' OR t LIKE '%curriculum vitae%' THEN 'ojt resume'
    WHEN t LIKE '%placement form%' THEN 'ojt placement form'
    WHEN t LIKE '%orientation%' AND (t LIKE '%cert%' OR t LIKE '%pre-ojt%' OR t LIKE '%completion%' OR t LIKE '%pre ojt%') THEN 'pre-ojt orientation certificate'
    WHEN t LIKE '%endorsement%' OR t LIKE '%acceptance%' OR t LIKE '%placement letter%' THEN 'endorsement letter'
    WHEN t LIKE '%student id%' OR t LIKE '%validated id%' OR t LIKE '%student identity%' OR t LIKE '%id card%' THEN 'validated student id'
    WHEN t LIKE '%waiver%' OR t LIKE '%consent%' OR t LIKE '%parental%' THEN 'parent/guardian consent waiver'
    WHEN t LIKE '%medical%' OR t LIKE '%health clearance%' OR t LIKE '%physical exam%' THEN 'medical certificate'
    ELSE t
  END
  FROM (SELECT lower(btrim(coalesce(p_type, ''))) AS t) s
$$;

REVOKE ALL ON FUNCTION public.gateway_doc_key(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.guard_assignment_requires_clearance()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
SET row_security = off
AS $$
DECLARE
  v_types text[];
BEGIN
  -- Only signed-in users are checked. The service role and migrations have no auth.uid(); the web app writes as the user.
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT coalesce(array_agg(DISTINCT public.gateway_doc_key(r.report_type)), ARRAY[]::text[]) INTO v_types
  FROM public.reports r
  WHERE r.student_id = NEW.student_id AND r.status = 'approved';

  IF 'pre-deployment requirements' = ANY (v_types)
     OR v_types @> ARRAY['ojt resume', 'ojt placement form', 'endorsement letter', 'parent/guardian consent waiver']
     OR v_types @> ARRAY['parent/guardian consent waiver', 'medical certificate', 'pre-ojt orientation certificate', 'endorsement letter'] THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Cannot assign trainee: the student has not cleared the pre-deployment requirements (4/4 approved).'
    USING ERRCODE = '22023';
END $$;

REVOKE ALL ON FUNCTION public.guard_assignment_requires_clearance() FROM PUBLIC, anon, authenticated;
