'use client';

import { CLIENT_CASE_REASONS, type ProjectCaseDto } from '@marketplace/shared';
import { ChevronDown } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Sheet, SheetBody, SheetContent, SheetFooter, SheetHeader } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { useOpenProjectCase, useRespondProjectCase } from '@/hooks/use-fulfillment';
import { cn } from '@/lib/utils';
import { RadioOptions } from './radio-options';
import { useFulfillmentError } from './use-fulfillment-error';
import { useLongDate } from './use-long-date';

// E-admin-platform-3, partea clientului: comanda s-a blocat. Aceleasi apeluri ca panoul firmei (project-case-panel.tsx),
// spuse la persoana a doua. Oricare parte raporteaza, cealalta raspunde, iar echipa Cozy Home decide: nimic de aici nu
// inchide comanda. Acordul cu anularea cere inca o confirmare.

const NOTE_MAX = 1000;
type Reason = (typeof CLIENT_CASE_REASONS)[number];

/** raportul inca deschis, ca un schimb de mesaje; daca e al firmei si asteapta raspuns, si raspunsul */
export function OrderCase({
  requestId,
  projectCase: c,
  company,
  inWork,
}: {
  requestId: string;
  projectCase: ProjectCaseDto;
  company: string | null;
  /** dupa livrare nu mai e nimic de continuat sau de anulat: raportul ramas de la firma doar se citeste */
  inWork: boolean;
}) {
  const t = useTranslations('Fulfillment.order.case');
  const tp = useTranslations('Fulfillment.projectCase');
  const longDate = useLongDate();
  const titleId = useId();
  const mine = c.openedBy === 'CLIENT';
  const asksMe = inWork && !mine && !c.response;
  // „Alt motiv” langa o explicatie nu spune nimic
  const reason = c.reason === 'OTHER' || c.reason === 'WARRANTY_CLAIM' ? null : mine ? tp(`reason.${c.reason}`) : t(`theirs.${c.reason}`);
  // raspunsul lui are exact cuvintele butonului pe care l-a apasat
  const answer = c.response && t(mine ? `firm.${c.response}` : c.response === 'CONTESTED' ? 'keep' : 'agree');
  return (
    <Card as="section" tone="raised" aria-labelledby={titleId} className="sm:p-7">
      <h2 id={titleId} className="heading-section">
        {t(mine ? 'mineTitle' : asksMe ? 'question' : 'theirTitle')}
      </h2>
      <div className="mt-4 flex max-w-2xl flex-col gap-4">
        <Said mine={mine} right={mine && !!answer} company={company} when={longDate(c.createdAt)} lines={[reason, c.note]} />
        {answer && <Said mine={!mine} right={!mine} company={company} when={c.respondedAt && longDate(c.respondedAt)} lines={[answer, c.responseNote]} />}
      </div>
      {asksMe && <AnswerForm requestId={requestId} />}
    </Card>
  );
}

// `right` = mesajul meu, in dreapta ca in conversatie; singur pe rand ramane in stanga
function Said({ mine, right, company, when, lines }: { mine: boolean; right: boolean; company: string | null; when: string | null; lines: (string | null)[] }) {
  const t = useTranslations('Fulfillment.order.case');
  const [first, ...rest] = lines.filter((l): l is string => !!l);
  return (
    <div className={cn('flex max-w-prose gap-3', right && 'self-end')}>
      {!mine && <Avatar name={company ?? ''} size={40} />}
      <div className={cn('min-w-0 rounded-xl px-4 py-3 text-sm', mine ? 'bg-walnut-soft' : 'rounded-tl-sm bg-surface-2 shadow-well', right && 'rounded-tr-sm')}>
        <p className="text-ui text-ink-2">{[mine ? t('you') : (company ?? t('firm.name')), when].filter(Boolean).join(', ')}</p>
        <p className="mt-1 whitespace-pre-wrap break-words font-medium">{first ?? t('noNote')}</p>
        {rest.map((l) => (
          <p key={l} className="mt-1 whitespace-pre-wrap break-words">
            {l}
          </p>
        ))}
      </div>
    </div>
  );
}

function AnswerForm({ requestId }: { requestId: string }) {
  const t = useTranslations('Fulfillment.order.case');
  const tf = useTranslations('Fulfillment');
  const errorText = useFulfillmentError();
  const respond = useRespondProjectCase(requestId, 'client');
  const [note, setNote] = useState('');
  const [agreeOpen, setAgreeOpen] = useState(false);
  const send = (confirmCancel: boolean) =>
    respond.mutate({ confirmCancel, note: note.trim() || undefined }, { onSuccess: () => setAgreeOpen(false) });
  const error = errorText(respond) && (
    <p role="alert" className="mt-3 text-sm text-crimson">
      {errorText(respond)}
    </p>
  );
  return (
    <div className="mt-5 border-t border-border pt-5">
      <Textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={2}
        maxLength={NOTE_MAX}
        aria-label={tf('projectCase.responseNotePlaceholder')}
        placeholder={tf('projectCase.responseNotePlaceholder')}
      />
      <p className="mt-2 text-pretty text-ui text-muted-foreground">{t('answerGoes')}</p>
      {!agreeOpen && error}
      <div className="mt-4 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap">
        <Button type="button" variant="walnut" size="xl" className="w-full sm:w-auto" onClick={() => send(false)} disabled={respond.isPending}>
          {t('keep')}
        </Button>
        <Button type="button" variant="outline" size="xl" className="w-full sm:w-auto" onClick={() => setAgreeOpen(true)} disabled={respond.isPending}>
          {t('agree')}
        </Button>
      </div>
      <Sheet open={agreeOpen} onOpenChange={(v) => { if (!respond.isPending) setAgreeOpen(v); }}>
        <SheetContent>
          <SheetHeader title={t('agreeTitle')} description={t('agreeBody')} />
          {error && <SheetBody>{error}</SheetBody>}
          <SheetFooter>
            <Button variant="destructive" size="xl" className="w-full sm:w-auto" onClick={() => send(true)} disabled={respond.isPending}>
              {t('agreeCta')}
            </Button>
            <Button variant="outline" size="xl" className="w-full sm:w-auto" onClick={() => setAgreeOpen(false)} disabled={respond.isPending}>
              {tf('deliveredBack')}
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </div>
  );
}

/** „Comanda s-a blocat?”: inchisa la inceput; motiv, explicatie, apoi inca o confirmare */
export function ReportBlocked({ requestId, lastCase }: { requestId: string; lastCase: ProjectCaseDto | null }) {
  const t = useTranslations('Fulfillment.order.case');
  const tp = useTranslations('Fulfillment.projectCase');
  const errorText = useFulfillmentError();
  const longDate = useLongDate();
  const report = useOpenProjectCase(requestId, 'client');
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<Reason | null>(null);
  const [note, setNote] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const formId = useId();
  const closed = lastCase?.status === 'DISMISSED' && lastCase.resolvedAt ? t('dismissed', { date: longDate(lastCase.resolvedAt) }) : null;
  return (
    <Card as="section" padding="none">
      <h2 className="heading-card">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls={formId}
          className="flex min-h-16 w-full items-center justify-between gap-3 rounded-xl px-5 text-left hover:text-walnut focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut sm:px-7"
        >
          {tp('reportTitle')}
          <ChevronDown aria-hidden className={cn('size-5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
        </button>
      </h2>
      {closed && <p className="-mt-2 px-5 pb-5 text-sm text-muted-foreground sm:px-7">{closed}</p>}
      <div id={formId} hidden={!open} className="px-5 pb-6 sm:px-7 sm:pb-7">
        <p className="text-pretty text-sm text-muted-foreground">{t('intro')}</p>
        <div className="mt-4">
          <RadioOptions
            legend={t('reasonLabel')}
            options={CLIENT_CASE_REASONS.map((r) => ({ value: r, label: tp(`reason.${r}`) }))}
            value={reason}
            onChange={setReason}
          />
        </div>
        <Textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={2}
          maxLength={NOTE_MAX}
          aria-label={tp('notePlaceholder')}
          placeholder={tp('notePlaceholder')}
          className="mt-3"
        />
        <Button type="button" variant="walnut" size="xl" className="mt-3 w-full sm:w-auto" onClick={() => setConfirmOpen(true)} disabled={!reason}>
          {tp('submit')}
        </Button>
      </div>

      <Sheet open={confirmOpen} onOpenChange={(v) => { if (!report.isPending) setConfirmOpen(v); }}>
        <SheetContent>
          <SheetHeader title={tp('confirmTitle')} description={t('confirmBody')} />
          <SheetBody>
            <div className="rounded-lg bg-surface-2 px-4 py-3 text-sm shadow-well">
              {reason && <p className="font-medium">{tp(`reason.${reason}`)}</p>}
              {note.trim() && <p className="mt-1 whitespace-pre-wrap break-words">{note.trim()}</p>}
            </div>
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
              onClick={() => reason && report.mutate({ reason, note: note.trim() || undefined }, { onSuccess: () => setConfirmOpen(false) })}
              disabled={!reason || report.isPending}
            >
              {tp('submit')}
            </Button>
            <Button variant="outline" size="xl" className="w-full sm:w-auto" onClick={() => setConfirmOpen(false)} disabled={report.isPending}>
              {tp('cancel')}
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </Card>
  );
}
