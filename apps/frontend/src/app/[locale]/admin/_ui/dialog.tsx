'use client';

import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Btn, IconBtn } from './button';

// Dialogul consolei: antet lipit sus cu titlu si inchidere, corp cu derulare proprie. Focusul,
// Escape si blocarea paginii vin din Radix. Cat lucreaza serverul (busy) nu se inchide.
export function AdminDialog({
  open,
  onClose,
  title,
  description,
  busy = false,
  wide = false,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  busy?: boolean;
  wide?: boolean;
  children?: ReactNode;
}) {
  const t = useTranslations('Accessibility');
  // ferestrele se deschid din stare, fara Dialog.Trigger: Radix nu stie unde sa intoarca focusul
  const opener = useRef<HTMLElement | null>(null);
  return (
    <DialogPrimitive.Root open={open} onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="adm adm-backdrop" />
        <DialogPrimitive.Content
          className={cn('adm adm-dialog', wide && 'adm-wide')}
          onOpenAutoFocus={() => {
            opener.current = document.activeElement as HTMLElement | null;
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            // butonul poate sa fi disparut odata cu actiunea (rand rezolvat) sau sa fie ascuns (meniul
            // de telefon s-a inchis): atunci focusul merge pe continutul paginii
            const back = opener.current;
            if (back !== document.body) back?.focus();
            if (document.activeElement !== back || back === document.body) document.getElementById('main')?.focus();
          }}
          {...(description ? null : { 'aria-describedby': undefined })}
        >
          <div className="adm-head">
            <DialogPrimitive.Title asChild>
              <h2>{title}</h2>
            </DialogPrimitive.Title>
            <DialogPrimitive.Close asChild>
              <IconBtn label={t('close')} disabled={busy}>
                <X size={20} />
              </IconBtn>
            </DialogPrimitive.Close>
          </div>
          <div className="adm-dialogbody">
            {description && (
              <DialogPrimitive.Description asChild>
                <div className="adm-dialogtext">{typeof description === 'string' ? <p>{description}</p> : description}</div>
              </DialogPrimitive.Description>
            )}
            {children}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

// Subsolul unui dialog: renuntarea in stanga, actiunea in dreapta (ordinea din design).
export function DialogActions({ onCancel, cancelLabel, busy = false, children }: { onCancel: () => void; cancelLabel: string; busy?: boolean; children: ReactNode }) {
  return (
    <div className="adm-between">
      <Btn variant="link" onClick={onCancel} disabled={busy}>
        {cancelLabel}
      </Btn>
      {children}
    </div>
  );
}

// Confirmarea unei actiuni: spune ce se intampla, apoi cere un al doilea clic.
export function ConfirmDialog({
  open,
  onClose,
  title,
  description,
  confirmLabel,
  onConfirm,
  danger = false,
  busy = false,
  disabled = false,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  confirmLabel: ReactNode;
  onConfirm: () => void;
  danger?: boolean;
  busy?: boolean;
  disabled?: boolean;
  children?: ReactNode;
}) {
  const t = useTranslations('Admin.ui');
  return (
    <AdminDialog open={open} onClose={onClose} title={title} description={description} busy={busy}>
      {children}
      <DialogActions onCancel={onClose} cancelLabel={t('cancel')} busy={busy}>
        <Btn variant={danger ? 'danger' : 'primary'} onClick={onConfirm} disabled={busy || disabled}>
          {confirmLabel}
        </Btn>
      </DialogActions>
    </AdminDialog>
  );
}
