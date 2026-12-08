import { redirect } from 'next/navigation';

/** Old Messages URL (also used by notification links): now part of Chat. Keeps ?conversation=. */
export default async function CoordinatorMessagesPage({ searchParams }: { searchParams: Promise<{ conversation?: string }> }) {
  const { conversation } = await searchParams;
  redirect(conversation ? `/coordinator/chat?conversation=${encodeURIComponent(conversation)}` : '/coordinator/chat');
}
