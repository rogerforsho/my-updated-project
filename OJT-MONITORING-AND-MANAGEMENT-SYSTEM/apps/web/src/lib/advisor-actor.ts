// Advisor-to-student ownership (ADR 0013). No server-only/alias imports so node --test can load it.
type Db = { from: (t: string) => any };

/** True only while the link is active; an ended link gives the former advisor no access. */
export async function advisorOwnsStudent(db: Db, advisorUserId: string, studentId: string) {
  const { data } = await db.from('advisor_students').select('assignment_id')
    .eq('student_id', studentId).eq('advisor_user_id', advisorUserId).is('ended_at', null).limit(1).maybeSingle();
  return !!data;
}
