'use client';

import { ArrowLeft, Copy } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { rowState, StateMark, type RowState } from './chapters-view';
import { askedQuestions, proposedValue, QUESTION_CHAPTERS, type FirmRules, type Question } from './registry';
import { useAnswerText } from './use-answer-text';
import { LIST_FILTERS, type ListFilter } from './use-place';

const SHOWS: Record<ListFilter, (s: RowState) => boolean> = { CHANGED: (s) => s === 'CHANGED' || s === 'OLD', LATER: (s) => s === 'LATER', BRAND: (s) => s === 'BRAND' || s === 'CONFIRM', ALL: () => true };

/** Raspunsurile care difera de pornire si cele ramase deschise, de citit pe rand sau de trimis unui coleg. */
export function AnswersView({ firm, filter, onFilter, onQuestion, onBack }: { firm: FirmRules; filter: ListFilter; onFilter: (f: ListFilter) => void; onQuestion: (q: Question) => void; onBack: () => void }) {
  const t = useTranslations('Quoting.howWeWork');
  const text = useAnswerText();
  const [copied, setCopied] = useState<'copied' | 'copyFailed' | null>(null);
  const asked = askedQuestions(firm).map((q) => ({ q, state: rowState(firm, q) })), shown = asked.filter((x) => SHOWS[filter](x.state));
  const start = (q: Question) => text.answer(q, (p) => proposedValue(p, firm.construction));
  const lines = ({ q, state }: (typeof asked)[number]) => {
    const { value, suggested } = text.now(firm, q);
    return {
      ours: t('list.ours', { value }),
      /* doar unde difera: fata de pornire sau, la gaurile care nu se dau inca, fata de propunere */
      start: state === 'CHANGED' || state === 'OLD' ? t(q.certainty === 'sure' ? 'list.start' : 'list.suggested', { value: start(q) }) : suggested && t('list.suggested', { value: suggested }),
    };
  };
  const copy = async () => {
    const out = QUESTION_CHAPTERS.flatMap((c) => {
      const own = shown.filter((x) => x.q.chapter === c);
      return own.length ? [t(`chapters.${c}`), ...own.map((x) => { const l = lines(x); return `- ${text.short(x.q)}; ${[l.ours, l.start, t(`state.${x.state}`)].filter(Boolean).join('; ')}`; }), ''] : [];
    });
    try {
      await navigator.clipboard.writeText([t('list.title'), '', ...out].join('\n').trim());
      setCopied('copied');
    } catch {
      setCopied('copyFailed');
    }
  };
  return (
    <section aria-labelledby="hww-list" className="rounded-xl border border-border bg-surface" data-testid="how-answers">
      <div className="space-y-3 p-4 sm:p-6">
        <button type="button" onClick={onBack} className="-ml-1 inline-flex min-h-11 items-center gap-1 rounded-md px-1 text-meta font-medium text-walnut underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut sm:min-h-7">
          <ArrowLeft className="size-3.5" aria-hidden /> {t('question.toChapters')}
        </button>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="hww-list" tabIndex={-1} data-place-title className="font-serif text-2xl leading-tight outline-none">
              {t('list.title')}
            </h2>
            <p className="text-ui text-muted-foreground">{t('list.note')}</p>
          </div>
          <Button type="button" variant="outline" className="h-11 sm:h-9" disabled={!shown.length} onClick={() => void copy()} data-testid="how-copy">
            <Copy aria-hidden /> {t('list.copy')}
          </Button>
        </div>
        <p role="status" className="text-ui text-sage-ink empty:hidden">{copied && t(`list.${copied}`)}</p>
        <div role="group" aria-label={t('list.filter')} className="flex flex-wrap gap-2">
          {LIST_FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={f === filter}
              onClick={() => {
                setCopied(null);
                onFilter(f);
              }}
              className={cn('min-h-11 rounded-full border px-4 text-ui font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut sm:min-h-9', f === filter ? 'border-walnut bg-walnut text-primary-foreground' : 'border-border-2 bg-surface hover:border-walnut/60')}
              data-testid={`how-filter-${f}`}
            >
              {t('list.withCount', { label: t(`list.${f}`), count: asked.filter((x) => SHOWS[f](x.state)).length })}
            </button>
          ))}
        </div>
      </div>
      {shown.length === 0 ? (
        <p className="border-t border-border p-4 text-ui text-muted-foreground sm:px-6" data-testid="how-empty">
          {t(`list.empty${filter}`)}
        </p>
      ) : (
        QUESTION_CHAPTERS.filter((c) => shown.some((x) => x.q.chapter === c)).map((c) => (
          <section key={c} aria-labelledby={`hww-l-${c}`} className="border-t border-border">
            <h3 id={`hww-l-${c}`} className="px-4 pb-1 pt-4 text-ui font-semibold text-muted-foreground sm:px-6">
              {t(`chapters.${c}`)}
            </h3>
            <ul className="divide-y divide-border">
              {shown
                .filter((x) => x.q.chapter === c)
                .map((x) => {
                  const l = lines(x);
                  return (
                    <li key={x.q.id} className="flex items-center gap-3 px-4 py-2 sm:px-6">
                      <StateMark state={x.state} />
                      <div className="min-w-0 flex-1 text-ui">
                        <p className="font-medium">{text.short(x.q)}</p>
                        <p className="[overflow-wrap:anywhere]">{l.ours}</p>
                        {l.start && <p className="text-muted-foreground [overflow-wrap:anywhere]">{l.start}</p>}
                      </div>
                      <Button type="button" variant="outline" size="sm" className="h-11 shrink-0 sm:h-8" aria-label={t('list.openThe', { question: text.short(x.q) })} onClick={() => onQuestion(x.q)} data-testid={`how-list-${x.q.id}`}>
                        {t('list.open')}
                      </Button>
                    </li>
                  );
                })}
            </ul>
          </section>
        ))
      )}
    </section>
  );
}
