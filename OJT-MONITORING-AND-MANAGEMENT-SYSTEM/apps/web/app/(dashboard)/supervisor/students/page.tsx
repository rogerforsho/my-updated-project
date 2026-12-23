import { redirect } from 'next/navigation';
import { createClient } from '@/src/lib/supabase/server';
import { SUPERVISOR_PAGE } from '@/src/components/supervisor/pageWidth';
import { PageHeader } from '@/src/components/supervisor/PageHeader';
import { getMyCompanyIntake, listSupervisedTrainees } from '@/src/services/supervisorTrainees';
import { Badge } from '@/src/components/ui/Badge';
import { TraineeBoard } from './TraineeBoard';

export default async function SupervisorStudentsPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/auth/sign-in');

  const [trainees, intake] = await Promise.all([listSupervisedTrainees(), getMyCompanyIntake()]);
  const list = trainees.data ?? [];
  const active = list.filter((t) => t.placement.assignment_status === 'active').length;

  return (
    <div className={SUPERVISOR_PAGE}>
      <PageHeader eyebrow="Monitor" title="My Students" action={<Badge variant="outline" className="rounded-full px-3 py-1 text-sm font-medium">{active} active</Badge>}>
        Where each student works, how many hours they have, and their reports and attendance to download.
      </PageHeader>
      {trainees.error && <p role="alert" className="rounded-2xl bg-red-50 p-3 text-sm text-red-800">{trainees.error.message}</p>}
      <TraineeBoard trainees={list} intake={intake.data} />
    </div>
  );
}
