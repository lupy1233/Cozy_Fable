'use client';

import { useQueryClient } from '@tanstack/react-query';
import { Eye } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { ApiError } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { useRevealClientData } from '@/hooks/use-claims-lifecycle';
import { ActionConfirmDialog } from '../../../_components/action-confirm-dialog';

// PL-2 (D-OR-34): "Vezi datele acum". Firma vede imediat datele clientului si pierde retragerea
// gratuita — mereu prin dialog cu bifa obligatorie (actiune ireversibila, E-company-6).
// La finalul gratiei fisa se reincarca singura (datele apar fara actiune).
export function ClientDataRevealButton({
  claimSlotId,
  visibleFrom,
  canRevealNow,
}: {
  claimSlotId: string;
  visibleFrom: string | null;
  canRevealNow: boolean;
}) {
  const t = useTranslations('Quotes.workspace.revealNow');
  const te = useTranslations('Lifecycle');
  const qc = useQueryClient();
  const reveal = useRevealClientData(claimSlotId);
  const [open, setOpen] = useState(false);

  // reincarcarea fisei in clipa in care se termina gratia (serverul decide la fiecare citire)
  useEffect(() => {
    if (!visibleFrom) return;
    const ms = Date.parse(visibleFrom) - Date.now();
    if (Number.isNaN(ms)) return;
    // revizia PL-2: momentul deja trecut dupa ceasul browserului (raspuns intarziat, ceas inainte)
    // → o reverificare scurta; setTimeout are plafon de ~24,8 zile; gratia are 30 de minute
    const delay = ms > 0 ? Math.min(ms + 1_000, 2_000_000_000) : 2_000;
    const id = window.setTimeout(() => {
      void qc.invalidateQueries({ queryKey: ['quotes'] });
      void qc.invalidateQueries({ queryKey: ['lifecycle'] });
      void qc.invalidateQueries({ queryKey: ['chat'] });
    }, delay);
    return () => window.clearTimeout(id);
  }, [visibleFrom, qc]);

  if (!canRevealNow) return <p className="text-xs text-muted-foreground">{t('managedOnly')}</p>;

  const code = reveal.error instanceof ApiError ? reveal.error.code : reveal.error ? 'INTERNAL_ERROR' : null;
  const error = code ? (te.has(`apiErrors.${code}`) ? te(`apiErrors.${code}`) : te('apiErrors.INTERNAL_ERROR')) : null;

  return (
    <>
      <div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            reveal.reset();
            setOpen(true);
          }}
        >
          <Eye className="h-4 w-4" />
          {t('cta')}
        </Button>
      </div>
      <ActionConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={t('title')}
        confirmLabel={t('confirm')}
        cancelLabel={t('cancel')}
        pendingLabel={t('pending')}
        pending={reveal.isPending}
        error={error}
        tone="danger"
        ackLabel={t('ack')}
        onConfirm={() => reveal.mutate(undefined, { onSuccess: () => setOpen(false) })}
      >
        <p>{t('body')}</p>
        <p className="font-medium">{t('loss')}</p>
        <p className="text-muted-foreground">{t('clientToo')}</p>
      </ActionConfirmDialog>
    </>
  );
}
