import { redirect } from 'next/navigation';
import CoordinatorChatHub from '@/src/components/chat/CoordinatorChatHub';
import { getTrustedActor } from '@/src/lib/trusted-actor';
import { departmentScope } from '@/src/lib/department-scope';
import { videoCallsEnabled } from '@/src/lib/video-calls';

export default async function CoordinatorChatPage() {
  const { supabase, user, profile } = await getTrustedActor();
  if (!user || profile?.role !== 'Coordinator') redirect('/dashboard?reason=unauthorized');
  // Group Chat needs a department grant; Supervisor Chats work without one, so a missing scope only hides that tab.
  const scope = await departmentScope(supabase, user.id, 'Coordinator');
  return <CoordinatorChatHub userId={user.id} departments={scope.error ? [] : scope.departments} videoCalls={videoCallsEnabled()} />;
}
