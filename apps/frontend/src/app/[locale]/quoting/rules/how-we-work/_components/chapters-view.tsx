'use client';

import { ArrowRight, Check, ChevronRight, Circle, HelpCircle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Meter } from '@/app/[locale]/_firm/meter';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { agreeAll, agreeChapter, askedQuestions, changedFields, FIRST_QUESTIONS, isOldValue, QUESTION_CHAPTERS, questionProgress, questionState, readWith, type Draft, type FirmRules, type Question, type QuestionChapter } from './registry';
import { useAnswerText } from './use-answer-text';
import { nextOpen, type ListFilter } from './use-place';

/** cum sta o intrebare, spus printr-un semn si un cuvant */
export type RowState = 'ANSWERED' | 'CHANGED' | 'LATER' | 'OLD' | 'BRAND' | 'CONFIRM' | 'OPEN';
export function rowState(firm: FirmRules, q: Question): RowState {
  const state = questionState(firm, q);
  if (state === 'ANSWERED') return changedFields(firm, q).length ? 'CHANGED' : 'ANSWERED';
  if (state === 'LATER') return 'LATER';
  /* „De confirmat” = gaurile propuse nu se dau inca; „De verificat” = se lucreaza deja cu propunerea */
  return q.certainty !== 'sure' ? (q.certainty === 'brand' ? 'BRAND' : 'CONFIRM') : q.paths.some((p) => isOldValue(firm, p)) ? 'OLD' : 'OPEN';
}
export function StateMark({ state }: { state: RowState }) {
  const t = useTranslations('Quoting.howWeWork.state');
  const done = state === 'ANSWERED' || state === 'CHANGED';
  return (
    <span className="flex shrink-0 items-center" title={t(state)}>
      {done ? <Check className={cn('size-4', state === 'CHANGED' ? 'text-walnut' : 'text-sage')} aria-hidden /> : state === 'LATER' ? <HelpCircle className="size-4 text-brass-ink" aria-hidden /> : <Circle className="size-4 text-muted-2" aria-hidden />}
      <span className="sr-only">{t(state)}</span>
    </span>
  );
}
const TOLD: Partial<Record<RowState, 'walnut' | 'amber' | 'muted'>> = { CHANGED: 'walnut', LATER: 'amber', BRAND: 'amber', CONFIRM: 'muted', OLD: 'muted' };

interface Props {
  firm: FirmRules;
  canEdit: boolean;
  /** capitolul de unde se intoarce: focusul ramane la el */
  from: QuestionChapter | null;
  /** ce e scris si nesalvat, pe intrebari */
  unsaved: Readonly<Record<string, Draft>>;
  openMore: ReadonlySet<QuestionChapter>;
  onOpenMore: (chapter: QuestionChapter, open: boolean) => void;
  onQuestion: (q: Question, walk: 'guided' | 'chapter') => void;
  onList: (filter?: ListFilter) => void;
  onAgreeAll: () => void;
  onAgreeChapter: (chapter: QuestionChapter) => void;
}

/** Capitolele: cat s-a raspuns, ce s-a raspuns (in cuvinte) si de unde se continua. */
export function ChaptersView(props: Props) {
  const t = useTranslations('Quoting.howWeWork');
  const { firm } = props;
  const withFirst = QUESTION_CHAPTERS.filter((c) => FIRST_QUESTIONS.some((q) => q.chapter === c)), rest = QUESTION_CHAPTERS.filter((c) => !withFirst.includes(c));
  return (
    <div className="space-y-5" data-testid="how-chapters">
      <Overview {...props} />
      <section aria-labelledby="hww-first" className="space-y-3">
        <h2 id="hww-first" className="text-base font-semibold">{t('chaptersView.groupFirst')}</h2>
        <div className="grid items-start gap-3 lg:grid-cols-2">{withFirst.map((c) => <Chapter key={c} chapter={c} {...props} firm={firm} />)}</div>
      </section>
      <section aria-labelledby="hww-rest" className="space-y-3">
        <h2 id="hww-rest" className="text-base font-semibold">{t('chaptersView.groupRest')}</h2>
        <div className="grid items-start gap-3 lg:grid-cols-2">{rest.map((c) => <Chapter key={c} chapter={c} {...props} firm={firm} />)}</div>
      </section>
    </div>
  );
}

const typedIn = (unsaved: Props['unsaved']): ReadonlySet<string> => new Set(Object.keys(unsaved));

function Overview({ firm, canEdit, from, unsaved, onQuestion, onList, onAgreeAll }: Props) {
  const t = useTranslations('Quoting.howWeWork');
  const text = useAnswerText();
  const first = questionProgress(firm, FIRST_QUESTIONS), all = questionProgress(firm), next = nextOpen(firm), agree = agreeAll(firm, typedIn(unsaved)).agreed.length;
  const firstDone = first.open === 0, onFirst = !firstDone && !!next;
  const progress = t('chaptersView.first', { done: first.answered, total: first.total });
  return (
    <section aria-labelledby="hww-progress" className="space-y-4 rounded-xl border border-border bg-surface p-4 sm:p-6" data-testid="how-overview">
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <div className="min-w-0 space-y-2">
          <h2 id="hww-progress" tabIndex={-1} data-place-title={from ? undefined : true} className="text-base font-semibold outline-none">
            {progress}
          </h2>
          <Meter value={first.answered} max={first.total} label={progress} role="progressbar" tone={firstDone ? 'green' : 'action'} />
          <p className="flex flex-wrap gap-x-3 text-ui text-muted-foreground">
            <span>{t('chaptersView.all', { done: all.answered, total: all.total })}</span>
            {all.changed > 0 && <span>{t('chaptersView.changed', { count: all.changed })}</span>}
            {all.later > 0 && (
              <button type="button" onClick={() => onList('LATER')} className="-my-2.5 inline-flex min-h-11 items-center rounded-md font-medium text-walnut underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut sm:-my-1 sm:min-h-7" data-testid="how-later">
                {t('chaptersView.later', { count: all.later })}
              </button>
            )}
          </p>
          {/* „Urmeaza” e pentru cine poate raspunde; ceilalti vad doar cat s-a raspuns */}
          {(canEdit || all.open === 0) && (
            <p className="text-ui" data-testid="how-next">
              {onFirst
                ? t('chaptersView.next', { question: text.ask(next) })
                : all.open > 0
                  ? `${first.later ? '' : `${t('chaptersView.firstDone')} `}${t('chaptersView.restLead', { count: all.open })}`
                  : all.later > 0
                    ? t('chaptersView.doneLater', { count: all.later })
                    : t('chaptersView.done')}
            </p>
          )}
        </div>
        <div className="flex flex-col gap-2 sm:items-end">
          {canEdit && next && (
            <Button type="button" variant="walnut" className="h-11 px-6" onClick={() => onQuestion(next, 'guided')} data-testid="how-begin">
              {t(onFirst ? (first.answered || first.later ? 'chaptersView.resume' : 'chaptersView.begin') : 'chaptersView.restButton')} <ArrowRight aria-hidden />
            </Button>
          )}
          <Button type="button" variant="outline" className="h-11 sm:h-9" onClick={() => onList()} data-testid="how-list">
            {all.changed ? t('list.withCount', { label: t('chaptersView.changedLink'), count: all.changed }) : t('chaptersView.changedLink')}
          </Button>
        </div>
      </div>
      {canEdit && agree > 0 && (
        <div className="grid gap-3 border-t border-border pt-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center" data-testid="how-agree">
          <p className="text-ui">
            <b className="font-semibold">{t('agreeAll.lead')}</b> {t('agreeAll.text')}
          </p>
          <Button type="button" variant="outline" className="h-auto min-h-11 whitespace-normal border-walnut/50 leading-tight text-walnut" onClick={onAgreeAll} data-testid="how-agree-all">
            <Check aria-hidden /> {t('agreeAll.button')}
          </Button>
        </div>
      )}
    </section>
  );
}

function Chapter({ chapter, firm, canEdit, from, unsaved, openMore, onOpenMore, onQuestion, onAgreeChapter }: Props & { chapter: QuestionChapter }) {
  const t = useTranslations('Quoting.howWeWork');
  const list = askedQuestions(firm).filter((q) => q.chapter === chapter), first = list.filter((q) => q.first);
  /* capitolele fara intrebari pentru primul corp isi arata direct intrebarile */
  const main = first.length ? first : list, more = first.length ? list.filter((q) => !q.first) : [];
  const p = questionProgress(firm, main), next = main.find((q) => questionState(firm, q) === 'OPEN') ?? main.find((q) => questionState(firm, q) === 'LATER'), agree = agreeChapter(firm, chapter, typedIn(unsaved)).agreed.length;
  const name = t(`chapters.${chapter}`), done = p.answered === p.total, action = t(!canEdit || !next ? 'chaptersView.see' : p.answered ? 'chaptersView.resume' : 'chaptersView.answer');
  return (
    <section aria-labelledby={`hww-ch-${chapter}`} className="overflow-hidden rounded-xl border border-border bg-surface" data-testid={`how-chapter-${chapter}`}>
      <header className="flex items-center gap-3 px-4 pb-2 pt-3">
        <h3 id={`hww-ch-${chapter}`} tabIndex={-1} data-place-title={from === chapter || undefined} className="min-w-0 flex-1 text-sm font-semibold outline-none">
          {name}
        </h3>
        <span className={cn('shrink-0 text-meta', done ? 'text-sage-ink' : 'text-muted-foreground')}>
          {t('chaptersView.chapterCount', { done: p.answered, total: p.total })}
        </span>
        {main[0] && (
          <Button type="button" variant="outline" size="sm" className="h-11 shrink-0 sm:h-8" aria-label={t('chaptersView.openChapter', { action, chapter: name })} onClick={() => onQuestion(next ?? main[0]!, 'chapter')} data-testid={`how-open-${chapter}`}>
            {action}
          </Button>
        )}
      </header>
      <Rows firm={firm} list={main} unsaved={unsaved} onQuestion={onQuestion} />
      {more.length > 0 && (
        <details className="group border-t border-border" open={openMore.has(chapter)} onToggle={(e) => onOpenMore(chapter, e.currentTarget.open)} data-testid={`how-more-${chapter}`}>
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-4 text-ui font-medium text-walnut focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-walnut [&::-webkit-details-marker]:hidden">
            <ChevronRight className="size-4 transition-transform group-open:rotate-90" aria-hidden />
            {t('chaptersView.more', { count: more.length })}
          </summary>
          <Rows firm={firm} list={more} unsaved={unsaved} onQuestion={onQuestion} />
        </details>
      )}
      {canEdit && agree > 0 && (
        <footer className="border-t border-border px-4 py-2">
          <button type="button" onClick={() => onAgreeChapter(chapter)} aria-label={t('agreeChapter.buttonFor', { chapter: name })} className="inline-flex min-h-11 items-center gap-1.5 rounded-md text-ui font-medium text-walnut underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut sm:min-h-8" data-testid={`how-agree-${chapter}`}>
            <Check className="size-4" aria-hidden /> {t('agreeChapter.button')}
          </button>
        </footer>
      )}
    </section>
  );
}

/* raspunsurile capitolului, in cuvinte: se citesc fara sa deschizi intrebarile */
function Rows({ firm, list, unsaved, onQuestion }: { firm: FirmRules; list: readonly Question[] } & Pick<Props, 'unsaved' | 'onQuestion'>) {
  const t = useTranslations('Quoting.howWeWork');
  const text = useAnswerText();
  return (
    <ul className="divide-y divide-border border-t border-border">
      {list.map((q) => {
        const state = rowState(firm, q), now = text.now(firm, q), draft = unsaved[q.id];
        return (
          <li key={q.id}>
            <button type="button" onClick={() => onQuestion(q, 'chapter')} className="flex min-h-11 w-full items-center gap-3 px-4 py-2 text-left text-ui transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-walnut" data-testid={`how-row-${q.id}`} data-state={state}>
              <StateMark state={state} />
              <span className="min-w-0 flex-1 sm:grid sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:gap-3">
                <span className="block text-muted-foreground">{text.short(q)}</span>
                <span className="block min-w-0">
                  <span className="line-clamp-2 font-medium">{now.value}</span>
                  {now.suggested && <span className="line-clamp-2 text-meta text-muted-foreground">{t('list.suggested', { value: now.suggested })}</span>}
                  {draft && <span className="line-clamp-2 text-brass-ink" data-testid={`how-unsaved-${q.id}`}>{t('chaptersView.unsaved', { value: text.answer(q, readWith(firm, draft)) })}</span>}
                </span>
              </span>
              {TOLD[state] && (
                <Badge tone={TOLD[state]} aria-hidden className="shrink-0">
                  {t(`state.${state}`)}
                </Badge>
              )}
              <ChevronRight className="size-4 shrink-0 text-muted-2" aria-hidden />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
