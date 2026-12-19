'use client';

import type { ReactNode } from 'react';
import { AdminDialog, Btn, DialogActions, Notice } from '../admin/_ui';

// Confirmarea unei actiuni a firmei, in fereastra consolei: aceleasi proprietati ca
// ActionConfirmDialog (folosit si de client). Eroarea serverului apare in fereastra, iar cat
// lucreaza serverul fereastra nu se inchide.
export function FirmConfirm({
  open,
  onOpenChange,
  title,
  children,
  confirmLabel,
  cancelLabel,
  pendingLabel,
  pending,
  error,
  tone = 'default',
  confirmDisabled = false,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  children?: ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  pendingLabel: string;
  pending: boolean;
  error: string | null;
  tone?: 'danger' | 'default';
  confirmDisabled?: boolean;
  onConfirm: () => void;
}) {
  return (
    <AdminDialog open={open} onClose={() => onOpenChange(false)} title={title} busy={pending} description={<div className="adm-stack adm-tight">{children}</div>}>
      {error && (
        <Notice tone="red" role="alert">
          {error}
        </Notice>
      )}
      <DialogActions onCancel={() => onOpenChange(false)} cancelLabel={cancelLabel} busy={pending}>
        <Btn variant={tone === 'danger' ? 'danger' : 'primary'} disabled={pending || confirmDisabled} aria-busy={pending} onClick={onConfirm}>
          {pending ? pendingLabel : confirmLabel}
        </Btn>
      </DialogActions>
    </AdminDialog>
  );
}
