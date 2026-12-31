'use client';

import type { ProjectCaseDto } from '@marketplace/shared';
import { ShieldCheck } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Sheet, SheetBody, SheetContent, SheetFooter, SheetHeader } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { useOpenWarrantyCase, useWarrantyWindow } from '@/hooks/use-fulfillment';
import { useFulfillmentError } from './use-fulfillment-error';
import { useLongDate } from './use-long-date';

// e2-2: dupa finalizare, "Raporteaza o problema" cat tine garantia din oferta (minimum 24 de
// luni). Raportul devine un caz WARRANTY_CLAIM la echipa Cozy Home; nu schimba comanda.
export function WarrantyReport({ requestId, projectCase }: { requestId: string; projectCase: ProjectCaseDto | null }) {
  const t = useTranslations('Fulfillment.warranty');
  const tf = useTranslations('Fulfillment');
  const errorText = useFulfillmentError();
  const fmtDate = useLongDate();
  const win = useWarrantyWindow(requestId);
  const report = useOpenWarrantyCase(requestId);
  const [expanded, setExpanded] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [note, setNote] = useState('');
  const titleId = useId();
  // campul ia locul butonului: dupa „Renunță”, focusul se intoarce pe butonul care a revenit, nu la inceputul paginii
  const openButton = useRef<HTMLButtonElement>(null);
  const wasExpanded = useRef(false);
  useEffect(() => {
    if (wasExpanded.current && !expanded) openButton.current?.focus();
    wasExpanded.current = expanded;
  }, [expanded]);

  if (win.isPending || !win.data) return null;
  const w = win.data;
  const openCase = projectCase?.status === 'OPEN' ? projectCase : null;
  const lastWarranty = projectCase?.reason === 'WARRANTY_CLAIM' ? projectCase : null;
  const canReport = w.open && !openCase;

  return (
    <Card as="section" aria-labelledby={titleId} className="sm:p-7">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between sm:gap-8">
        <div className="flex min-w-0 gap-4">
          <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-sage-soft text-sage-ink">
            <ShieldCheck className="size-5" strokeWidth={1.75} />
          </span>
          <div className="min-w-0 pt-0.5">
            <h2 id={titleId} className="heading-section">
              {t('title')}
            </h2>
            <div className="mt-1 flex max-w-prose flex-col gap-1 text-pretty text-sm text-muted-foreground">
              {openCase ? (
                // al firmei, ramas deschis de dinainte de livrare (raportul clientului are blocul lui, OrderCase)
                <p>{tf('apiErrors.PROJECT_CASE_ALREADY_OPEN')}</p>
              ) : (
                <>
                  {lastWarranty?.status === 'DISMISSED' && lastWarranty.resolvedAt && (
                    <p>{t('dismissed', { date: fmtDate(lastWarranty.resolvedAt) })}</p>
                  )}
                  <p>{t(w.open ? 'intro' : 'closed', { date: fmtDate(w.endsAt) })}</p>
                </>
              )}
            </div>
          </div>
        </div>
        {canReport && !expanded && (
          <Button ref={openButton} variant="outline" size="lg" className="w-full shrink-0 sm:w-auto" onClick={() => setExpanded(true)}>
            {t('open')}
          </Button>
        )}
      </div>
      {canReport && expanded && (
        <div className="mt-5 flex flex-col gap-3">
          <Textarea
            autoFocus
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            maxLength={1000}
            aria-label={t('placeholder')}
            placeholder={t('placeholder')}
          />
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <Button variant="walnut" size="lg" onClick={() => setConfirmOpen(true)} disabled={note.trim().length === 0}>
              {t('submit')}
            </Button>
            <Button variant="outline" size="lg" onClick={() => setExpanded(false)}>
              {t('cancel')}
            </Button>
          </div>
        </div>
      )}

      <Sheet open={confirmOpen} onOpenChange={(v) => { if (!report.isPending) setConfirmOpen(v); }}>
        <SheetContent>
          <SheetHeader title={t('confirmTitle')} description={t('confirmBody')} />
          <SheetBody>
            <p className="whitespace-pre-wrap break-words rounded-lg bg-surface-2 px-4 py-3 text-sm shadow-well">{note.trim()}</p>
            {errorText(report) && (
              <p role="alert" className="mt-3 text-sm text-crimson">
                {errorText(report)}
              </p>
            )}
          </SheetBody>
          <SheetFooter>
            <Button
              variant="walnut"
              size="xl"
              className="w-full sm:w-auto"
              onClick={() =>
                report.mutate(
                  { note: note.trim() },
                  {
                    onSuccess: () => {
                      setConfirmOpen(false);
                      setExpanded(false);
                      setNote('');
                    },
                  },
                )
              }
              disabled={report.isPending || note.trim().length === 0}
            >
              {t('submit')}
            </Button>
            <Button variant="outline" size="xl" className="w-full sm:w-auto" onClick={() => setConfirmOpen(false)} disabled={report.isPending}>
              {t('cancel')}
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </Card>
  );
}
