import 'server-only';
import { courseDepartment, lastNameOf, type HteRatings } from '@ojt/shared';
import { getServiceClient } from '@/src/lib/supabase/service';
import { buildHteEvaluationPdf, buildTraineeEvaluationPdf } from '@/src/lib/evaluationPdfs';

// Both forms are rebuilt from the saved record on every request. The caller has already proven the actor may read the
// row (Row Level Security on the user client, or the student's own id on the mobile route); the service client here only
// fills in the placement dates and credited hours the actor may not be able to read directly.

const one = <T,>(value: T | T[] | null | undefined): T | null => (Array.isArray(value) ? value[0] ?? null : value ?? null);

async function placementAndHours(studentId: string) {
  const db = getServiceClient();
  const [assignment, progress] = await Promise.all([
    db.from('student_assignments').select('start_date, end_date, companies(company_name)')
      .eq('student_id', studentId).order('start_date', { ascending: false }).limit(1).maybeSingle(),
    db.from('internship_progress').select('completed_hours').eq('student_id', studentId).maybeSingle(),
  ]);
  if (assignment.error || progress.error) throw new Error('PDF_CONTEXT_FAILED');
  const company = one(assignment.data?.companies as { company_name: string } | { company_name: string }[] | null);
  return {
    company: company?.company_name ?? '', startDate: (assignment.data?.start_date as string | undefined) ?? null,
    endDate: (assignment.data?.end_date as string | null | undefined) ?? null, totalHours: Number(progress.data?.completed_hours ?? 0),
  };
}

const fileName = (fullName: string, course: string | null, kind: 'Trainee-Evaluation' | 'HTE-Evaluation') =>
  `${lastNameOf(fullName)}_${courseDepartment(course) ?? 'ICS'}-OJT-${kind}.pdf`;

export interface TraineeEvaluationRow {
  student_id: string; rubric_scores: Record<string, number>; feedback: string; evaluation_date: string;
  division_assigned: string | null; field_of_training: string | null;
  supervisors: { users: { full_name: string } | { full_name: string }[] | null } | { users: { full_name: string } | { full_name: string }[] | null }[] | null;
  students: { course: string | null; required_hours: number | null; users: { full_name: string } | { full_name: string }[] | null }
    | { course: string | null; required_hours: number | null; users: { full_name: string } | { full_name: string }[] | null }[] | null;
}

export async function traineePdfFor(row: TraineeEvaluationRow) {
  const student = one(row.students);
  const studentName = one(student?.users)?.full_name ?? '';
  const supervisorName = one(one(row.supervisors)?.users)?.full_name ?? '';
  const context = await placementAndHours(row.student_id);
  const bytes = await buildTraineeEvaluationPdf({
    studentName, course: student?.course ?? null, requiredHours: student?.required_hours ?? null, company: context.company,
    divisionAssigned: row.division_assigned ?? '', fieldOfTraining: row.field_of_training ?? '',
    startDate: context.startDate, endDate: context.endDate, totalHours: context.totalHours,
    points: row.rubric_scores, recommendations: row.feedback, supervisorName, evaluationDate: row.evaluation_date,
  });
  return { bytes, filename: fileName(studentName, student?.course ?? null, 'Trainee-Evaluation') };
}

export interface HteEvaluationRow {
  student_id: string; department_assigned: string; field_of_training: string; ratings: HteRatings; comments: string | null;
  submitted_at: string; companies: { company_name: string } | { company_name: string }[] | null;
  students: { course: string | null; required_hours: number | null; users: { full_name: string } | { full_name: string }[] | null }
    | { course: string | null; required_hours: number | null; users: { full_name: string } | { full_name: string }[] | null }[] | null;
}

export async function htePdfFor(row: HteEvaluationRow) {
  const student = one(row.students);
  const studentName = one(student?.users)?.full_name ?? '';
  const context = await placementAndHours(row.student_id);
  const bytes = await buildHteEvaluationPdf({
    studentName, course: student?.course ?? null, requiredHours: student?.required_hours ?? null,
    company: one(row.companies)?.company_name || context.company,
    divisionAssigned: row.department_assigned, fieldOfTraining: row.field_of_training,
    startDate: context.startDate, endDate: context.endDate, totalHours: context.totalHours,
    ratings: row.ratings, comments: row.comments ?? '', submittedAt: row.submitted_at,
  });
  return { bytes, filename: fileName(studentName, student?.course ?? null, 'HTE-Evaluation') };
}

export const TRAINEE_PDF_SELECT = 'student_id, rubric_scores, feedback, evaluation_date, division_assigned, field_of_training, supervisors(users(full_name)), students(course, required_hours, users(full_name))';
export const HTE_PDF_SELECT = 'student_id, department_assigned, field_of_training, ratings, comments, submitted_at, companies(company_name), students(course, required_hours, users(full_name))';
