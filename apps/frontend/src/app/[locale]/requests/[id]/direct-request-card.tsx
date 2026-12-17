'use client';

import type { DirectRequestTargetDto, RequestStatus } from '@marketplace/shared';
import { Building2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ActionConfirmDialog } from '../../_components/action-confirm-dialog';
import { useSendToMarketplace } from '@/hooks/use-branded-form';
import { ApiError } from '@/lib/api';

// PL-3 (D-OR-36): cererea trimisa prin formularul cu brandul unei firme. Cat timp firma nu a preluat-o (sau
// dupa ce a renuntat / cererea a expirat), clientul o poate trimite in marketplace — devine o cerere obisnuita.
// Punctul 10: optiunea e „de confirmat de PO”.
export const DIRECT_RELEASABLE: readonly RequestStatus[] = ['IN_MARKETPLACE', 'EXPIRED'];

export function DirectRequestCard({ id, status, target }: { id: string; status: RequestStatus; target: DirectRequestTargetDto }) {
  const t = useTranslations('Requests.direct');
  const send = useSendToMarketplace(id);
  const [confirm, setConfirm] = useState(false);
  const releasable = DIRECT_RELEASABLE.includes(status);
  const code = send.error instanceof ApiError ? send.error.code : send.error ? 'GENERIC' : null;
  return (
    <Card as="section" padding="none" aria-labelledby="direct-request-title" className="flex flex-col gap-3 px-5 py-5 sm:px-6">
      <h2 id="direct-request-title" className="heading-section flex items-center gap-2">
        <Building2 aria-hidden className="h-4 w-4 text-walnut" />
        {t('title', { company: target.companyName })}
      </h2>
      <p className="text-ui text-muted-foreground">{t('body', { company: target.companyName })}</p>
      {releasable && (
        <>
          <p className="text-ui">{t('releaseHint')}</p>
          <Button type="button" variant="outline" className="min-h-11 self-start" onClick={() => { send.reset(); setConfirm(true); }}>
            {t('release')}
          </Button>
        </>
      )}
      <ActionConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={t('confirmTitle')}
        confirmLabel={t('release')}
        cancelLabel={t('cancel')}
        pendingLabel={t('releasing')}
        pending={send.isPending}
        error={code ? (t.has(`apiErrors.${code}`) ? t(`apiErrors.${code}`) : t('apiErrors.GENERIC')) : null}
        onConfirm={() => send.mutate(undefined, { onSuccess: () => setConfirm(false) })}
      >
        <p>{t('confirmBody', { company: target.companyName })}</p>
      </ActionConfirmDialog>
    </Card>
  );
}
