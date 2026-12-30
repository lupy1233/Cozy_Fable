'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { QueryState } from '@/components/ui/query-state';
import { SkeletonList } from '@/components/ui/skeleton';
import { QUOTING_SETTINGS_KEYS, useQuotingRules } from '@/hooks/use-quoting-settings';
import { keepUnsaved, keptUnsaved } from '@/lib/quoting/saver-registry';
import type { QuotingRulesDto } from '@/lib/quoting/types';
import { useQuotingErrorText } from '../../../_components/error-text';
import { loadErrorFallback } from '../../../_components/notices';
import type { SettingsContext } from '../../../_components/settings-shell';
import { AgreeDialog, agreeOf, type AgreeScope } from './agree-dialog';
import { AnswersView } from './answers-view';
import { ChaptersView } from './chapters-view';
import { LeaveGuard } from './leave-guard';
import { isChanged, QuestionView } from './question-view';
import { answerBody, applyAnswers, currentValue, fieldsNow, isAsked, isGiven, laterBody, questionById, questionProgress, readWith, sameAnswer, type AnswersBody, type Draft, type FirmRules, type Question, type QuestionChapter } from './registry';
import { useAnswerText } from './use-answer-text';
import { atQuestion, placeAfter, usePlace, walkList, type Place } from './use-place';
import { isChangedMeanwhile, isTooOften, rulesOf, useRuleAnswers, worksDifferently } from './use-rule-answers';

/** „Cum lucreaza firma”: capitolele, cate o intrebare pe ecran si lista a ce e altfel. Fiecare raspuns se salveaza singur. */
export function HowWeWork({ access, canEdit }: SettingsContext) {
  const t = useTranslations('Quoting.rulesPage');
  const viewCosts = access.permissions.viewCosts;
  const rules = useQuotingRules(viewCosts);
  /* fara dreptul de a vedea costurile serverul nu da regulile: se spune de ce, nu „nu am putut incarca” */
  if (!viewCosts)
    return (
      <Alert tone="info" className="py-2" data-testid="how-no-costs">
        {t('noCosts')}
      </Alert>
    );
  return (
    <QueryState
      pending={rules.isPending}
      error={rules.data ? null : rules.error}
      onRetry={() => void rules.refetch()}
      errorFallback={loadErrorFallback(rules.error, () => void rules.refetch())}
      skeleton={<SkeletonList rows={6} />}
    >
      {rules.data && <Interview data={rules.data} canEdit={canEdit} />}
    </QueryState>
  );
}

const NOTHING: Draft = {};
/* ce s-a scris si nu s-a salvat ramane in memoria filei: „Inapoi” al browserului si schimbarea limbii nu pierd nimic; la iesirea din
   cont se goleste */
const KEPT = 'how-we-work';
/* `values` = ce e scris; `over` = raspunsul firmei peste care s-a scris: daca intre timp e altul, l-a dat un coleg */
type Drafts = Readonly<Record<string, { values: Draft; over: Draft }>>;
const answerOf = (firm: FirmRules, q: Question): Draft => Object.fromEntries(q.paths.filter((p) => isGiven(firm, p)).map((p) => [p, currentValue(firm, p)]));
const answeredSince = (q: Question, before: Draft, now: FirmRules): boolean => q.paths.some((p) => isGiven(now, p) && !(p in before && sameAnswer(before[p], currentValue(now, p))));

function Interview({ data, canEdit }: { data: QuotingRulesDto; canEdit: boolean }) {
  const t = useTranslations('Quoting.howWeWork');
  const text = useAnswerText();
  const failure = useQuotingErrorText(), errorText = (e: unknown) => (isTooOften(e) ? t('actions.tooMany') : failure(e));
  const { place, go, swap, back } = usePlace();
  const save = useRuleAnswers();
  const qc = useQueryClient();
  const firm = useMemo(() => rulesOf(data), [data]);
  /* ce e scris si nesalvat, pe intrebari: nu se pierde cand omul merge in alta parte a paginii sau cand nu e retea */
  const [drafts, setDrafts] = useState<Drafts>(() => keptUnsaved<Drafts>(KEPT) ?? {});
  useEffect(() => keepUnsaved(KEPT, drafts), [drafts]);
  const [failed, setFailed] = useState<{ id: string; text: string } | null>(null);
  const [agreeing, setAgreeing] = useState<AgreeScope | null>(null);
  const [agreeError, setAgreeError] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [openMore, setOpenMore] = useState<ReadonlySet<QuestionChapter>>(new Set());
  const [from, setFrom] = useState<QuestionChapter | null>(null);

  const q = place.view === 'question' ? questionById(place.id) : undefined;
  const unsaved = Object.entries(drafts).flatMap(([id, { values }]) => { const x = questionById(id); return x && canEdit && isChanged(firm, x, values) ? [x] : []; });
  const leftBehind = unsaved.find((x) => x.id !== q?.id), typed = new Set(unsaved.map((x) => x.id));

  const warn = unsaved.length > 0, dropDrafts = useCallback(() => setDrafts({}), []);

  /* la fiecare trecere focusul merge pe titlul noului ecran, iar ecranul incepe de sus; deschisa de la o adresa, intrebarea sta sus la fel */
  const at = place.view === 'question' ? `q:${place.id}` : place.view, root = useRef<HTMLDivElement>(null), shown = useRef(at);
  useEffect(() => {
    if (shown.current === at) {
      if (at.startsWith('q:')) root.current?.scrollIntoView?.({ block: 'start' });
      return;
    }
    shown.current = at;
    const title = root.current?.querySelector<HTMLElement>('[data-place-title]'), chapter = title?.tagName === 'H3';
    /* inapoi la capitol, dar cu un raspuns nesalvat in urma: intai se vede anuntul lui, care e deasupra tuturor capitolelor */
    const warning = chapter ? root.current?.querySelector<HTMLElement>('[data-testid="how-unsaved"]') : null;
    (warning ?? title)?.focus({ preventScroll: true });
    (chapter && !warning ? title : root.current)?.scrollIntoView?.({ block: 'start' });
  }, [at]);

  /* `from` = capitolul la care se intoarce focusul; fara el, capitolele incep de sus */
  const move = (to: Place, said = '', chapter: QuestionChapter | null = q?.chapter ?? null) => {
    setFrom(chapter);
    setNote(said);
    setFailed(null);
    go(to);
  };
  const forget = (id: string) => setDrafts((d) => { const { [id]: _, ...rest } = d; return rest; });
  const write = (question: Question, values: Draft) => setDrafts((d) => { const own = d[question.id]; return { ...d, [question.id]: { values: { ...own?.values, ...values }, over: own?.over ?? answerOf(firm, question) } }; });

  /* un coleg a salvat ceva intre timp: regulile de acum, deja citite din nou; null = alta eroare */
  const readAgain = (e: unknown): FirmRules | null => {
    const now = isChangedMeanwhile(e) ? qc.getQueryData<QuotingRulesDto>(QUOTING_SETTINGS_KEYS.rules) : undefined;
    return now ? rulesOf(now) : null;
  };
  const colleagueSaid = (question: Question, now: FirmRules) => t('actions.meanwhileHere', { value: text.answer(question, readWith(now)) });
  /* `make` = raspunsul, pus peste regulile primite; `said` = ce spune pagina dupa salvare */
  const send = async (question: Question, make: (now: FirmRules) => AnswersBody, said: (now: FirmRules) => string) => {
    if (place.view !== 'question' || save.isPending) return;
    const here = window.location.href;
    const saved = (now: FirmRules) => {
      forget(question.id);
      /* intre timp omul a trecut la alta intrebare sau pe alta pagina: raspunsul e salvat, iar el ramane unde a ajuns */
      if (window.location.href !== here) return setNote(said(now));
      move(placeAfter(now, question, place.walk, place.filter), said(now), place.walk === 'guided' ? null : question.chapter);
    };
    setFailed(null);
    setNote('');
    try {
      saved(rulesOf(await save.mutateAsync({ body: make(firm), seen: data })));
    } catch (e) {
      const now = readAgain(e);
      /* e deja acolo: un coleg a raspuns la fel, ori s-a salvat la apasarea dinainte si doar confirmarea s-a pierdut pe drum */
      if (now && sameAnswer(applyAnswers(now.stored, make(now)), now.stored)) return saved(now);
      setFailed({ id: question.id, text: !now ? errorText(e) : answeredSince(question, answerOf(firm, question), now) ? colleagueSaid(question, now) : t('actions.meanwhile') });
    }
  };
  const answer = (question: Question, values: Draft) => {
    /* ce se vede acum pe ecran ramane pe ecran si daca salvarea nu reuseste, orice ar fi raspuns altcineva intre timp */
    const read = readWith(firm, values), given: Draft = { ...values, ...Object.fromEntries(fieldsNow(question, read).map((f) => [f.path, read(f.path)])) };
    write(question, given);
    void send(question, (now) => answerBody(now, question, readWith(now, given)), (now) => t(worksDifferently(firm, now) ? 'actions.savedChanged' : 'actions.saved'));
  };
  const agree = async () => {
    if (!agreeing || save.isPending) return;
    const { body, agreed } = agreeOf(firm, agreeing, typed);
    setAgreeError(null);
    try {
      await save.mutateAsync({ body, seen: data });
      /* ce s-a confirmat nu mai are ciorna: un raspuns scris si pus la loc ar parea, mai tarziu, schimbat de altcineva */
      agreed.forEach((x) => forget(x.id));
      setAgreeing(null);
      setNote(agreeing === 'ALL' ? t('agreeAll.done', { count: agreed.length }) : t('agreeChapter.done', { count: agreed.length, chapter: t(`chapters.${agreeing}`) }));
    } catch (e) {
      const now = readAgain(e);
      if (now && !agreeOf(now, agreeing, typed).agreed.length) {
        setAgreeing(null);
        setNote(t('agreeAll.already'));
      } else setAgreeError(now ? t('agreeAll.meanwhile') : errorText(e));
    }
  };

  const chapters = () => move({ view: 'chapters' });
  /* din fereastra de confirmare: se inchide fara sa salveze nimic */
  const leave = (to: Place, chapter: QuestionChapter | null = null) => { setAgreeing(null); move(to, '', chapter); };
  const own = q && drafts[q.id], draft = own?.values ?? NOTHING;
  /* regulile s-au citit din nou cat raspunsul statea nesalvat: ce a spus colegul se vede inainte de salvare, nu se sterge pe tacute */
  const overtaken = q && own && canEdit && isChanged(firm, q, draft) && answeredSince(q, own.over, firm) ? colleagueSaid(q, firm) : null;
  const walk = q && place.view === 'question' ? walkList(firm, q, place.walk) : [];
  return (
    <div ref={root} className="relative scroll-mt-2 space-y-3" data-testid="how-we-work">
      <p role="status" className="text-ui font-medium text-sage-ink empty:hidden" data-testid="how-note">
        {note}
      </p>
      {leftBehind && (
        <Alert
          tone="amber"
          tabIndex={-1}
          className="items-center py-2 outline-none"
          action={
            <button type="button" className="min-h-11 shrink-0 rounded-md px-2 text-ui font-medium underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut sm:min-h-8" onClick={() => move(atQuestion(leftBehind, 'chapter'))}>
              {t('actions.leaveOpen')}
            </button>
          }
          data-testid="how-unsaved"
        >
          {t('actions.leave', { question: text.short(leftBehind) })}
        </Alert>
      )}
      {place.view === 'question' && !q && (
        <Alert tone="amber" className="py-2" data-testid="how-unknown">
          {t('question.unknown')}
        </Alert>
      )}
      {place.view === 'question' && q ? (
        <QuestionView
          key={q.id}
          firm={firm}
          q={q}
          advanced={data.sections.advanced}
          place={isAsked(firm, q) ? { index: walk.findIndex((x) => x.id === q.id) + 1, total: walk.length } : null}
          fromList={place.walk === 'list'}
          canEdit={canEdit}
          draft={draft}
          onDraft={(values) => {
            setFailed(null);
            write(q, values);
          }}
          saving={save.isPending}
          error={failed?.id === q.id ? failed : null}
          overtaken={overtaken}
          onSave={() => answer(q, draft)}
          onLater={() => void send(q, (now) => laterBody(now, q), () => t('actions.postponed'))}
          onNext={() => move(placeAfter(firm, q, canEdit ? place.walk : place.walk === 'guided' ? 'chapter' : place.walk, place.filter))}
          onBack={() => {
            setFrom(q.chapter);
            setNote('');
            back();
          }}
          onChapters={chapters}
          onQuestion={(x) => move(atQuestion(x, 'chapter'))}
        />
      ) : place.view === 'list' ? (
        <AnswersView
          firm={firm}
          filter={place.filter}
          onFilter={(filter) => swap({ view: 'list', filter })}
          onQuestion={(x) => move(atQuestion(x, 'list', place.filter))}
          onBack={chapters}
        />
      ) : (
        <ChaptersView
          firm={firm}
          canEdit={canEdit}
          from={from}
          unsaved={Object.fromEntries(unsaved.map((x) => [x.id, drafts[x.id]!.values]))}
          openMore={openMore}
          onOpenMore={(chapter, open) => setOpenMore((s) => { if (s.has(chapter) === open) return s; const next = new Set(s); if (open) next.add(chapter); else next.delete(chapter); return next; })}
          onQuestion={(x, by) => move(atQuestion(x, by))}
          onList={(filter) => {
            const { changed, later } = questionProgress(firm);
            /* nimic schimbat, dar ceva lasat pe mai tarziu: lista se deschide acolo */
            move({ view: 'list', filter: filter ?? (!changed && later ? 'LATER' : 'CHANGED') });
          }}
          onAgreeAll={() => { setAgreeError(null); setAgreeing('ALL'); }}
          onAgreeChapter={(c) => { setAgreeError(null); setAgreeing(c); }}
        />
      )}
      <LeaveGuard names={unsaved.map(text.short)} onLeave={dropDrafts} />
      <AgreeDialog firm={firm} scope={agreeing} typed={typed} newTab={warn} pending={save.isPending} error={agreeError} onConfirm={() => void agree()} onClose={() => setAgreeing(null)} onQuestion={(x) => leave(atQuestion(x, 'chapter'), x.chapter)} onList={() => leave({ view: 'list', filter: 'ALL' })} />
    </div>
  );
}
