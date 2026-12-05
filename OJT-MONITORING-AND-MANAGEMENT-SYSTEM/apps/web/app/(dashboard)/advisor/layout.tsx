import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getAuthUser } from '@/src/services/auth';

export const metadata: Metadata = {
  title: 'Advisor Portal',
};

export default async function AdvisorLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getAuthUser();
  if (!user) redirect('/auth/sign-in');

  if (user.role !== 'Advisor' || user.account_status !== 'active') {
    redirect('/dashboard');
  }

  return <>{children}</>;
}
