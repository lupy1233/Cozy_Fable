'use client';

import type { ClarificationRequestDto } from '@marketplace/shared';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState } from 'react';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { LoadError } from '@/components/ui/query-state';
import { StatusPill } from '@/components/ui/status-pill';
import { Textarea } from '@/components/ui/textarea';
import { useAnswerClarification, useClientClarifications } from '@/hooks/use-claims-lifecycle';
import { ApiError, isUnauthorizedError } from '@/lib/api';
import { useLongDate } from './use-long-date';

// e3: serverul trimite si firma care a intrebat (camp in plus fata de ClarificationRequestDto)
type ClientClarification = ClarificationRequestDto & { companyName?: string | null };

// Intrebarile firmelor: cele la care clientul nu a raspuns inca (e randul lui) si, dedesubt, istoricul
// „Intrebare / Raspunsul tau” — dupa raspuns intrebarea nu mai dispare.
export function ClientClarifications({
  requestId,
  pendingFrom,
  only,
  failureShown = false,
}: {
  requestId: string;
  /** dupa acceptare: doar firma aceasta (claimSlotId) mai asteapta raspuns; null = niciuna, lipsa = toate */
  pendingFrom?: string | null;
  /** pagina comenzii le aseaza separat: intrebarea deschisa sus, istoricul la sfarsit; lipsa = amandoua */
  only?: 'pending' | 'answered';
  /** pagina spune deja ca datele nu s-au incarcat, iar „Reîncearcă” de acolo le cere si pe acestea */
  failureShown?: boolean;
}) {
  const t = useTranslations('Lifecycle');
  const ts = useTranslations('Requests.clientStatus');
  const titleId = useId();
  const historyId = useId();
  const clarifications = useClientClarifications(requestId);
  // Ce s-a apasat aici dispare odata cu datele noi: „Reîncearcă” ori intrebarea (id) la care tocmai s-a raspuns. Focusul merge pe
  // titlul intrebarilor ramase, altfel pe istoric (pe unele pagini e la sfarsit, deci fara derulare pana la el).
  const pressed = useRef<string | null>(null);
  const pendingTitle = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const at = pressed.current;
    if (!at || !clarifications.data || clarifications.data.some((c) => c.id === at && c.status === 'PENDING')) return;
    pressed.current = null;
    if (document.activeElement && document.activeElement !== document.body) return;
    (pendingTitle.current ?? document.querySelector<HTMLElement>('[data-answered-title]'))?.focus({ preventScroll: true });
  }, [clarifications.data]);
  // Daca esueaza iar, avertizarea revine: focusul se intoarce pe butonul ei
  const failed = clarifications.isError && !clarifications.data;
  const notice = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!failed || pressed.current !== 'retry') return;
    pressed.current = null;
    if (!document.activeElement || document.activeElement === document.body) notice.current?.querySelector('button')?.focus({ preventScroll: true });
  }, [failed]);
  // O citire esuata nu inseamna „nicio intrebare”: poate chiar una tine pe loc oferta. Istoricul singur nu cere nimic.
  if (failed && only !== 'answered' && pendingFrom !== null) {
    if (failureShown || isUnauthorizedError(clarifications.error)) return null;
    return (
      <div ref={notice}>
        <LoadError
          title={t('questionsLoadError')}
          onRetry={() => {
            pressed.current = 'retry';
            void clarifications.refetch();
          }}
        />
      </div>
    );
  }
  const all = (clarifications.data ?? []) as ClientClarification[];
  const pending = all.filter((c) => only !== 'answered' && c.status === 'PENDING' && (pendingFrom === undefined || c.claimSlotId === pendingFrom));
  // cel mai recent raspuns primul
  const answered = all
    .filter((c) => only !== 'pending' && c.status === 'ANSWERED')
    .sort((a, b) => (b.answeredAt ?? b.createdAt).localeCompare(a.answeredAt ?? a.createdAt));
  if (pending.length === 0 && answered.length === 0) return null;
  return (
    <>
      {pending.length > 0 && (
        <Card as="section" tone="raised" aria-labelledby={titleId} className="sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <h2 ref={pendingTitle} id={titleId} tabIndex={-1} className="heading-section focus-visible:outline-none">
              {t('clientClarificationsTitle')}
            </h2>
            <StatusPill tone="turn">{ts('yourTurn')}</StatusPill>
          </div>
          <div className="mt-4 divide-y divide-border">
            {pending.map((c) => (
              <ClarificationAnswer key={c.id} clarification={c} onSend={() => (pressed.current = c.id)} />
            ))}
          </div>
        </Card>
      )}
      {answered.length > 0 && (
        <section aria-labelledby={historyId}>
          <h2 id={historyId} tabIndex={-1} data-answered-title="" className="heading-card focus-visible:outline-none">
            {t('clarificationHistory.title')}
          </h2>
          <ul className="mt-3 divide-y divide-border rounded-xl border border-border bg-surface">
            {answered.map((c) => (
              <AnsweredClarification key={c.id} clarification={c} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function AskedBy({ clarification: c }: { clarification: ClientClarification }) {
  const t = useTranslations('Lifecycle');
  const longDate = useLongDate();
  const date = longDate(c.createdAt);
  return (
    <p className="text-ui text-muted-foreground">
      {c.companyName
        ? t('clarificationHistory.askedBy', { company: c.companyName, date })
        : t('clarificationHistory.askedOn', { date })}
    </p>
  );
}

function AnsweredClarification({ clarification: c }: { clarification: ClientClarification }) {
  const t = useTranslations('Lifecycle');
  const longDate = useLongDate();
  return (
    <li className="flex flex-col gap-1.5 px-5 py-4 text-sm">
      <AskedBy clarification={c} />
      <p className="whitespace-pre-wrap break-words font-medium">
        <span className="sr-only">{t('clarificationHistory.question')} </span>
        {c.questionText}
      </p>
      <p className="whitespace-pre-wrap break-words text-ink-2">
        <span className="mr-1.5 text-muted-foreground">{t('clarificationHistory.yourAnswer')}</span>
        {c.answerText}
      </p>
      {c.answeredAt && (
        <p className="text-ui text-muted-foreground">
          {t('clarificationHistory.answeredOn', { date: longDate(c.answeredAt) })}
        </p>
      )}
    </li>
  );
}

function ClarificationAnswer({ clarification: c, onSend }: { clarification: ClientClarification; onSend: () => void }) {
  const t = useTranslations('Lifecycle');
  const answer = useAnswerClarification();
  const [text, setText] = useState('');
  const questionId = useId();
  return (
    <div className="flex flex-col gap-3 py-5 first:pt-0 last:pb-0">
      <div className="flex gap-3">
        <Avatar name={c.companyName ?? ''} size={40} />
        {/* intrebarea, ca un mesaj primit de la firma */}
        <div className="min-w-0 max-w-prose rounded-xl rounded-tl-sm bg-surface-2 px-4 py-3 shadow-well">
          <AskedBy clarification={c} />
          <p id={questionId} className="mt-1 whitespace-pre-wrap break-words text-base font-medium leading-snug">
            {c.questionText}
          </p>
        </div>
      </div>
      <Textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={3}
        placeholder={t('answerPlaceholder')}
        aria-labelledby={questionId}
      />
      {answer.isError && (
        <p role="alert" className="text-sm text-crimson">
          {/* firma a plecat cat pagina era deschisa: o noua incercare nu ar ajuta */}
          {t(answer.error instanceof ApiError && answer.error.code === 'CLAIM_NOT_ALLOWED' ? 'answerCompanyLeft' : 'answerFailed')}
        </p>
      )}
      <Button
        type="button"
        variant="walnut"
        size="xl"
        onClick={() => {
          onSend();
          answer.mutate({ id: c.id, answerText: text.trim() }, { onSuccess: () => setText('') });
        }}
        disabled={text.trim().length < 1 || answer.isPending}
        className="w-full sm:w-auto sm:self-start"
      >
        {t('sendAnswer')}
      </Button>
    </div>
  );
}
