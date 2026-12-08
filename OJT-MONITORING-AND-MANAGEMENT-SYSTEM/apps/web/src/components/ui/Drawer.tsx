'use client';

import Modal from '@/src/components/ui/Modal';

/** Right-hand slide-over panel. Same focus trap, Escape and backdrop behaviour as Modal. */
export default function Drawer(props: Omit<React.ComponentProps<typeof Modal>, 'placement' | 'size'>) {
  return <Modal {...props} placement="right" />;
}
