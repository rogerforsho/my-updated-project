import { redirect } from 'next/navigation';

/** Notifications now live in the bell at the top right; old links land on the dashboard. */
export default function NotificationsMovedPage() {
  redirect('/dashboard');
}
