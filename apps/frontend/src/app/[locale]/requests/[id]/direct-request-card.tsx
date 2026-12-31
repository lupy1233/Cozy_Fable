'use client';

import type { DirectRequestTargetDto, RequestStatus } from '@marketplace/shared';
import { Building2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ActionConfirmDialog } from '../../_components/action-confirm-dialog';
import { useSendToMarketplace } from '@/hooks/use-branded-form';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';

// PL-3 (D-OR-36): cererea trimisa prin formularul cu brandul unei firme. Cat timp firma nu a preluat-o (sau
// dupa ce a renuntat / cererea a expirat), clientul o poate trimite in marketplace — devine o cerere obisnuita.
// Punctul 10: optiunea e „de confirmat de PO”.
export const DIRECT_RELEASABLE: readonly RequestStatus[] = ['IN_MARKETPLACE', 'EXPIRED'];

export interface DirectRequestCardProps {
  id: string;
  status: RequestStatus;
  target: DirectRequestTargetDto;
  /** fereastra de confirmare: o deschide si butonul de sus al paginii */
  confirm: boolean;
  onConfirm: (open: boolean) => void;
  /** butonul e deja sus, sub propozitia despre cerere (request-situation.ts) */
  actionAbove?: boolean;
  onSent?: () => void;
}

export function DirectRequestCard({ id, status, target, confirm, onConfirm, actionAbove = false, onSent }: DirectRequestCardProps) {
  const t = useTranslations('Requests.direct');
  const send = useSendToMarketplace(id);
  const releasable = DIRECT_RELEASABLE.includes(status) && !actionAbove;
  const code = send.error instanceof ApiError ? send.error.code : send.error ? 'GENERIC' : null;
  return (
    <Card
      as="section"
      padding="none"
      aria-labelledby="direct-request-title"
      // cu buton, cardul sta pe toata latimea paginii: textul la stanga, butonul la dreapta
      className={cn('flex flex-col gap-4 px-5 py-5 sm:px-6', releasable && 'sm:flex-row sm:items-center sm:justify-between sm:gap-8')}
    >
      <div className="flex min-w-0 flex-col gap-1.5">
        <h2 id="direct-request-title" className="heading-section flex items-baseline gap-2">
          <Building2 aria-hidden className="size-4 shrink-0 self-center text-walnut" />
          <span className="min-w-0 break-words">{t('title', { company: target.companyName })}</span>
        </h2>
        <p className="text-sm text-muted-foreground">{t(status === 'EXPIRED' ? 'bodyExpired' : 'body', { company: target.companyName })}</p>
        {releasable && <p className="text-sm">{t('releaseHint')}</p>}
      </div>
      {releasable && (
        <Button type="button" variant="outline" size="lg" className="w-full shrink-0 sm:w-auto" onClick={() => onConfirm(true)}>
          {t('release')}
        </Button>
      )}
      <ActionConfirmDialog
        tone="primary"
        open={confirm}
        onOpenChange={(open) => {
          if (!open) send.reset();
          onConfirm(open);
        }}
        title={t('confirmTitle')}
        confirmLabel={t('release')}
        cancelLabel={t('cancel')}
        pendingLabel={t('releasing')}
        pending={send.isPending}
        error={code ? (t.has(`apiErrors.${code}`) ? t(`apiErrors.${code}`) : t('apiErrors.GENERIC')) : null}
        onConfirm={() =>
          send.mutate(undefined, {
            onSuccess: () => {
              onConfirm(false);
              onSent?.();
            },
          })
        }
      >
        <p>{t('confirmBody', { company: target.companyName })}</p>
      </ActionConfirmDialog>
    </Card>
  );
}
