import { redirect } from 'next/navigation';

/** Old Group Chat URL: now a section of Chat. */
export default function CoordinatorGroupChatPage() {
  redirect('/coordinator/chat?view=group');
}
