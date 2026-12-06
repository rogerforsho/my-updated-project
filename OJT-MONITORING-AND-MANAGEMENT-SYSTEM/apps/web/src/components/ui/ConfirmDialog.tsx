'use client';

import { useCallback, useRef, useState } from 'react';
import Modal from './Modal';
import Button from './Button';

export interface ConfirmOptions {
  title: string;
  message: React.ReactNode;
  confirmLabel?: string;
  /** Red confirm button for actions that are hard to undo. */
  destructive?: boolean;
}

/** Replaces window.confirm: `if (!await confirm({...})) return;` then render `dialog` once in the page. */
export function useConfirm() {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);

  const confirm = useCallback((next: ConfirmOptions) => new Promise<boolean>((resolve) => {
    resolver.current?.(false);
    resolver.current = resolve;
    setOptions(next);
  }), []);

  const settle = (ok: boolean) => {
    resolver.current?.(ok);
    resolver.current = null;
    setOptions(null);
  };

  const dialog = (
    <Modal
      title={options?.title ?? ''}
      open={options !== null}
      onClose={() => settle(false)}
      footer={
        <div className="flex justify-end gap-3">
          <Button variant="ghost" type="button" onClick={() => settle(false)}>Cancel</Button>
          <Button variant={options?.destructive ? 'destructive' : 'primary'} type="button" onClick={() => settle(true)}>
            {options?.confirmLabel ?? 'Confirm'}
          </Button>
        </div>
      }
    >
      <div className="text-sm text-slate-600 dark:text-slate-300">{options?.message}</div>
    </Modal>
  );

  return { confirm, dialog };
}
