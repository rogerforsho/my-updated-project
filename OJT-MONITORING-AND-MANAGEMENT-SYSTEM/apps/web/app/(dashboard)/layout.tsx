import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getAuthUser } from '@/src/services/auth';
import { createClient } from '@/src/lib/supabase/server';
import DashboardShell from '@/src/components/layout/DashboardShell';
import { videoCallsEnabled } from '@/src/lib/video-calls';
import { getSupervisorPending } from '@/src/services/supervisorPending';

export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
    nocache: true,
  },
};

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await getAuthUser();

  if (!user) redirect('/auth/sign-in');
  if (user.account_status === 'pending') redirect('/auth/pending');
  if (user.account_status !== 'active') redirect('/auth/sign-in');
  if (user.role === 'Student') redirect('/auth/sign-in?reason=mobile_only');
  // Backstop for any web-role account issued with a known password: no portal access until it is changed.
  if (user.must_change_password) redirect('/auth/set-password');

  // A coordinator's granted departments pick the theme (ICS orange, IBE blue); other roles stay neutral.
  let departments: ('ICS' | 'IBE')[] = [];
  let navBadges: Record<string, number> | undefined;
  if (user.role === 'Coordinator') {
    const supabase = await createClient();
    // RLS already limits both counts to the coordinator's departments; a failed count just shows no badge.
    const [pending, submitted] = await Promise.all([
      supabase.from('users').select('*', { count: 'exact', head: true }).eq('role', 'Student').eq('account_status', 'pending'),
      supabase.from('reports').select('*', { count: 'exact', head: true }).eq('status', 'submitted'),
    ]);
    navBadges = {
      '/coordinator/approvals': pending.count ?? 0,
      '/coordinator/submissions': submitted.count ?? 0,
    };
    const { data: grants } = await supabase.from('staff_capability_grants').select('department_scope')
      .eq('user_id', user.user_id).eq('capability', 'academic_workflows').is('revoked_at', null);
    departments = [...new Set((grants ?? []).map((g) => g.department_scope as string))]
      .filter((d): d is 'ICS' | 'IBE' => d === 'ICS' || d === 'IBE').sort();
  } else if (user.role === 'Supervisor') {
    const p = await getSupervisorPending();
    navBadges = { '/supervisor/attendance': p.attendance, '/supervisor/reports': p.journals, '/supervisor/messages': p.messages };
  } else if (user.role === 'Advisor') {
    // An advisor belongs to exactly one department, so the theme is fixed (no switcher).
    const supabase = await createClient();
    const { data: adv } = await supabase.from('advisors').select('department').eq('user_id', user.user_id).maybeSingle();
    if (adv?.department === 'ICS' || adv?.department === 'IBE') departments = [adv.department];
  }

  return (
    <DashboardShell user={user} departments={departments} videoCalls={videoCallsEnabled()} navBadges={navBadges}>
      {children}
    </DashboardShell>
  );
}
