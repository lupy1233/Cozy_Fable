'use client';

import type { ProjectCaseDto } from '@marketplace/shared';
import { Check, ShieldCheck } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Sheet, SheetBody, SheetContent, SheetFooter, SheetHeader } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { useConfirmDelivery, useOpenProjectCase } from '@/hooks/use-fulfillment';
import { cn } from '@/lib/utils';
import { useFulfillmentError } from './use-fulfillment-error';

// Livrarea marcata de firma: clientul confirma sau spune ca are o problema (e2 pasii 2-3). Confirmarea cere o fereastra;
// raportul (motiv OTHER + nota) opreste finalizarea automata pana il inchide echipa Cozy Home (e2-1).

// dupa confirmare, cat asteptam ca pagina sa treaca pe „Finalizată” cu fereastra pe loc
const SWITCH_LIMIT_MS = 4_000;

export function DeliveryActions({
  requestId,
  openCase,
  canReport,
  talk,
  onConfirmed,
}: {
  requestId: string;
  /** raportul clientului, inca deschis: atunci intai vorbeste cu firma, confirmarea ramane a doua */
  openCase: ProjectCaseDto | null;
  /** false = e deja un raport deschis, al oricui: serverul primeste unul singur pe comanda; null = nu s-a putut citi */
  canReport: boolean | null;
  talk?: ReactNode;
  onConfirmed?: () => void;
}) {
  const t = useTranslations('Fulfillment');
  const errorText = useFulfillmentError();
  const confirm = useConfirmDelivery();
  const report = useOpenProjectCase(requestId, 'client');
  const [step, setStep] = useState<'closed' | 'confirm' | 'problem'>('closed');
  const [note, setNote] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const busy = confirm.isPending || report.isPending || confirmed;
  // nestiut: „Am o problemă” ramane langa confirmare (serverul spune daca exista deja unul), dar nu promitem un raport mai tarziu
  const offersReport = canReport !== false;

  // confirmata: butoanele dispar cu tot cu fereastra cand cererea devine finalizata
  useEffect(() => {
    if (!confirmed) return;
    const timer = setTimeout(() => {
      setConfirmed(false);
      setStep('closed');
    }, SWITCH_LIMIT_MS);
    return () => clearTimeout(timer);
  }, [confirmed]);

  const open = (next: 'confirm' | 'problem') => {
    confirm.reset();
    report.reset();
    setStep(next);
  };

  return (
    <>
      {openCase && talk}
      <Button type="button" variant={openCase ? 'outline' : 'walnut'} size="xl" className="w-full sm:w-auto" onClick={() => open('confirm')} disabled={busy}>
        {t('confirmDelivery')}
      </Button>
      {offersReport && (
        <Button type="button" variant="outline" size="xl" className="w-full sm:w-auto" onClick={() => open('problem')} disabled={busy}>
          {t('deliveredProblem')}
        </Button>
      )}

      <Sheet open={step !== 'closed'} onOpenChange={(v) => { if (!busy && !v) setStep('closed'); }}>
        <SheetContent>
          {step === 'problem' ? (
            <>
              <SheetHeader title={t('deliveredProblemTitle')} description={t('deliveredProblemIntro')} />
              <SheetBody>
                <Textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  rows={4}
                  maxLength={1000}
                  aria-label={t('deliveredProblemPlaceholder')}
                  placeholder={t('deliveredProblemPlaceholder')}
                />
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
                      { reason: 'OTHER', note: note.trim() },
                      {
                        onSuccess: () => {
                          setStep('closed');
                          setNote('');
                        },
                      },
                    )
                  }
                  disabled={busy || note.trim().length === 0}
                >
                  {t('deliveredProblemSubmit')}
                </Button>
                <Button variant="outline" size="xl" className="w-full sm:w-auto" onClick={() => setStep('closed')} disabled={busy}>
                  {t('deliveredBack')}
                </Button>
              </SheetFooter>
            </>
          ) : (
            <>
              <SheetHeader title={t('deliveredConfirmTitle')} description={t('deliveredConfirmBody')} />
              {(canReport || errorText(confirm)) && (
                <SheetBody>
                  {/* cu un raport inca deschis, nici dupa confirmare nu se poate trimite altul: nu promitem asta */}
                  {canReport && (
                    <p className="flex items-start gap-3 rounded-lg bg-surface-2 px-4 py-3.5 text-sm shadow-well">
                      <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-sage" />
                      {t('order.confirmLater')}
                    </p>
                  )}
                  {errorText(confirm) && (
                    <p role="alert" className={cn('text-sm text-crimson', canReport && 'mt-3')}>
                      {errorText(confirm)}
                    </p>
                  )}
                </SheetBody>
              )}
              <SheetFooter>
                <Button
                  variant="walnut"
                  size="xl"
                  className="w-full sm:w-auto"
                  onClick={() =>
                    confirm.mutate(requestId, {
                      onSuccess: () => {
                        setConfirmed(true);
                        onConfirmed?.();
                      },
                    })
                  }
                  disabled={busy}
                >
                  {t('deliveredConfirmCta')}
                </Button>
                <Button
                  variant="outline"
                  size="xl"
                  className="w-full sm:w-auto"
                  onClick={() => setStep(offersReport ? 'problem' : 'closed')}
                  disabled={busy}
                >
                  {t(offersReport ? 'deliveredProblem' : 'deliveredBack')}
                </Button>
              </SheetFooter>
            </>
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}

/** Ce se verifica inainte de confirmare. Fara montaj in oferta, usile si sertarele nu se pot incerca inca. */
export function DeliveryChecks({ assembled }: { assembled: boolean }) {
  const t = useTranslations('Fulfillment.order');
  const titleId = useId();
  const checks = ['complete', 'match', 'surface', ...(assembled ? ['doors' as const] : [])] as const;
  return (
    <Card as="section" aria-labelledby={titleId} className="sm:p-7">
      <h2 id={titleId} className="heading-section">
        {t('checksTitle')}
      </h2>
      <ul className="mt-4 grid gap-x-10 gap-y-3.5 sm:grid-cols-2">
        {checks.map((c) => (
          <li key={c} className="flex gap-3 text-base leading-snug">
            <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full bg-walnut-soft text-walnut-deep">
              <Check className="size-3.5" strokeWidth={2.5} />
            </span>
            {t(`checks.${c}`)}
          </li>
        ))}
      </ul>
    </Card>
  );
}
