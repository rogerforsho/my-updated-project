'use client';

import Drawer from '@/src/components/ui/Drawer';
import { ThreadComposer, ThreadMessages, useAdvisorThread } from '@/src/components/advisor/AdvisorThread';

/** 1-on-1 slide-over chat with one advisee. The student reads and replies in the mobile app. */
export default function AdvisorChatDrawer({ studentId, studentName, onClose, onRead }: {
  studentId: string | null; studentName: string; onClose: () => void; onRead?: () => void;
}) {
  const thread = useAdvisorThread(studentId, onRead);
  return (
    <Drawer title={`Message ${studentName}`} open={!!studentId} onClose={onClose} footer={<ThreadComposer thread={thread} />}>
      <ThreadMessages thread={thread} />
    </Drawer>
  );
}
