'use client';

import { ArrowLeft, ArrowRight, Info, TriangleAlert } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Link } from '@/i18n/routing';
import { AnswerAsText, AnswerFields } from './answer-fields';
import { ChangePanel } from './change-panel';
import { DrawingSlot } from './drawing-slot';
import { FirmArticle, NEW_TAB } from './firm-article';
import { clipAdvice, fieldsNow, isOldValue, lostRunner, MACHINE_LIMIT_KEYS, olderRule, outgrown, outputsNow, questionOf, questionProblems, questionState, readWith, sameAnswer, shelfRowAdvice, shownValue, sideAdvice, toShown, withoutRails, type Draft, type FirmRules, type Question, type QuestionField, type RuleKey } from './registry';
import { sampleChange } from './sample-change';
import { useAnswerText } from './use-answer-text';

const SIDES: RuleKey = 'construction.drawers.sideHeightsMm', FIRST_JOINT: RuleKey = 'construction.joints.endMm', BOX: RuleKey = 'construction.drawers.box';
const PIN_ROW: RuleKey = 'shelves.frontMm', SETBACK: RuleKey = 'construction.shelves.frontMm';
/* limitele care, spuse de firma, opresc fisierul de gaurire al unei piese; pana le spune, pagina doar avertizeaza */
const STOPS_FILES = new Set<RuleKey>(MACHINE_LIMIT_KEYS.map((key) => `machine.${key}` as const));
const ADVANCED = '/quoting/rules?tab=advanced', PRODUCTION = '/quoting/rules?tab=production&group=';

/** ce e scris pe ecran si difera de raspunsul de dinainte */
export const isChanged = (firm: FirmRules, q: Question, draft: Draft): boolean =>
  fieldsNow(q, readWith(firm, draft)).some((f) => Object.prototype.hasOwnProperty.call(draft, f.path) && !sameAnswer(draft[f.path], shownValue(firm, f.path)));

/** cotele salvate, inca pe ecran, care azi nu s-ar mai putea scrie (alt raspuns le-a strans limitele). Se lucreaza cu ele, deci nu sunt
    greseli: nu opresc trecerea mai departe. Se cer corectate abia cand se salveaza alt raspuns la intrebare */
const keptOutside = (firm: FirmRules, q: Question, draft: Draft): QuestionField[] => {
  const read = readWith(firm, draft);
  return outgrown(firm, q).filter((f) => sameAnswer(read(f.path), shownValue(firm, f.path)));
};

/** ce trebuie stiut langa raspuns (ce il muta, ce il opreste) si drumul spre locul de unde se schimba */
function Note({ id, children, action, href, onClick, newTab }: { id: string; children: ReactNode; action?: string | false; href?: string; onClick?: () => void; newTab?: boolean }) {
  const link = 'font-medium text-walnut underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut';
  return (
    <p className="text-ui text-brass-ink" data-testid={`question-${id}`}>
      {children}{' '}
      {action && (href ? <Link href={href} {...(newTab ? NEW_TAB : {})} className={link}>{action}</Link> : <button type="button" onClick={onClick} className={link}>{action}</button>)}
    </p>
  );
}

interface Props {
  firm: FirmRules;
  q: Question;
  /** setarile vechi ale firmei: corpul de proba le foloseste si pe ele */
  advanced: Record<string, unknown>;
  /** null = intrebarea nu conteaza la raspunsurile de acum, deci nu are loc in rand */
  place: { index: number; total: number } | null;
  /** dupa raspuns se intoarce in lista de unde a venit */
  fromList: boolean;
  canEdit: boolean;
  draft: Draft;
  onDraft: (values: Draft) => void;
  saving: boolean;
  /** de ce nu s-a salvat raspunsul; alt obiect la fiecare incercare */
  error: { text: string } | null;
  /* raspunsul dat intre timp de un coleg, spus cat al omului sta inca nesalvat: fara sa ii ia focusul din camp */
  overtaken: string | null;
  onSave: () => void;
  onLater: () => void;
  onNext: () => void;
  onBack: () => void;
  onChapters: () => void;
  /** drumul spre alta intrebare, de care tine raspunsul de aici */
  onQuestion: (q: Question) => void;
}

/** O intrebare pe ecran: desenul, raspunsul completat, de ce conteaza si ce iese din el pe un corp adevarat. */
export function QuestionView({ firm, q, advanced, place, fromList, canEdit, draft, onDraft, saving, error, overtaken, onSave, onLater, onNext, onBack, onChapters, onQuestion }: Props) {
  const t = useTranslations('Quoting.howWeWork');
  const locale = useLocale();
  const text = useAnswerText();
  const form = useRef<HTMLFormElement>(null);
  const [touched, setTouched] = useState<ReadonlySet<RuleKey>>(new Set());
  const [tries, setTries] = useState(0);
  const [active, setActive] = useState<RuleKey | null>(null);

  const read = useMemo(() => readWith(firm, draft), [firm, draft]);
  const state = questionState(firm, q), fields = fieldsNow(q, read), problems = questionProblems(q, read), wrong = Object.keys(problems).length > 0;
  const changed = isChanged(firm, q, draft), answered = state === 'ANSWERED', kept = useMemo(() => keptOutside(firm, q, draft), [firm, q, draft]);
  /* greselile se spun dupa ce omul a terminat de scris in camp sau a apasat butonul, nu la prima litera; cele salvate de dinainte, de la inceput */
  const shownProblems = tries ? problems : Object.fromEntries(Object.entries(problems).filter(([path]) => (touched.has(path as RuleKey) || !changed) && !kept.some((f) => f.path === path)));
  useEffect(() => {
    if (tries) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [tries]);
  /* cat se salveaza campurile sunt oprite, deci focusul s-ar pierde: dupa o eroare ajunge pe butonul care incearca iar, iar motivul se aduce
     deasupra barei, altfel pe telefon ar ramane sub ea */
  const mainButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!error) return;
    mainButton.current?.focus({ preventScroll: true });
    form.current?.querySelector('[data-testid="question-error"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [error]);

  /* corpul de proba se calculeaza dupa ce intrebarea e deja pe ecran si nu tine in loc scrisul */
  const later = useDeferredValue<{ q: Question; draft: Draft } | null>(useMemo(() => ({ q, draft }), [q, draft]), null);
  const change = useMemo(() => {
    if (!later) return undefined;
    const saved = keptOutside(firm, later.q, later.draft), wrongNow = Object.keys(questionProblems(later.q, readWith(firm, later.draft))).some((path) => !saved.some((f) => f.path === path));
    return wrongNow ? 'waiting' : sampleChange(firm, later.q, later.draft, advanced);
  }, [firm, later, advanced]);

  const submit = () => {
    if (saving) return;
    if (!canEdit || (answered && !changed)) onNext();
    else if (wrong) setTries((n) => n + 1);
    else onSave();
  };
  const main = !canEdit || (answered && !changed) ? (fromList ? 'toList' : 'next') : changed ? (fromList ? 'saveOnly' : 'save') : q.certainty === 'brand' ? 'agreeBrand' : fromList ? 'agreeOnly' : 'agree';
  const clip = clipAdvice(firm, q, read), sides = canEdit ? sideAdvice(firm, q, read) : null, row = shelfRowAdvice(firm, q, read), otherRow = questionOf(q.paths.includes(PIN_ROW) ? SETBACK : PIN_ROW)!;
  const lost = q.paths.includes('runners.ball') ? lostRunner(firm) : null, now = canEdit ? null : text.now(firm, q), noRails = withoutRails(firm, q), grid = q.paths.includes(FIRST_JOINT) ? olderRule(firm, FIRST_JOINT) : null, mm = (n: number) => text.amount(n, 'MM');
  const path = active && q.paths.includes(active) ? active : q.paths[0]!;
  const id = `hww-${q.id.replace('.', '-')}`;
  return (
    <form
      ref={form}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      data-testid="how-question"
      data-question={q.id}
      data-state={state}
    >
      {/* bara cu butoane sta lipita jos: un camp ajuns acolo cu Tab ar ramane sub ea */}
      <section aria-labelledby={id} className="rounded-xl border border-border bg-surface px-4 pb-4 pt-2 sm:p-6 [&_:is(a,button,input,select)]:scroll-mb-24" data-testid="question-card">
        {/* pe telefon randul de sus e strans: prima varianta de raspuns ramane deasupra barei cu butoane */}
        <div className="flex flex-wrap items-center justify-between gap-x-4 text-meta text-muted-foreground sm:mb-3">
          <button type="button" onClick={onChapters} className="-ml-1 inline-flex min-h-11 items-center gap-1 rounded-md px-1 font-medium text-walnut underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut sm:min-h-7">
            {t('question.toChapters')}
          </button>
          <span data-testid="question-position">
            {t(`chapters.${q.chapter}`)}
            {place && ` · ${t('question.position', place)}`}
          </span>
        </div>
        <div className="grid gap-x-8 gap-y-5 lg:grid-cols-[minmax(0,1fr)_400px] lg:grid-rows-[auto_auto_1fr]">
          <header className="space-y-1.5">
            <h2 id={id} tabIndex={-1} data-place-title className="text-balance font-serif text-2xl leading-tight outline-none">
              {t(`q.${q.id}.ask`)}
            </h2>
            {t.has(`q.${q.id}.hint`) && <p className="max-w-prose text-ui text-muted-foreground">{t(`q.${q.id}.hint`)}</p>}
          </header>
          <DrawingSlot className="lg:sticky lg:top-4 lg:col-start-2 lg:row-span-3 lg:row-start-1 lg:self-start" firm={firm} q={q} advanced={advanced} read={read} path={path} />
          <div className="flex max-w-2xl flex-col gap-3" data-testid="question-answer">
            {/* cine nu poate raspunde afla ca raspunsul lipseste; indemnurile sunt pentru cine raspunde. Pe telefon stau sub raspuns, ca
                variantele sa se vada deasupra butonului care le accepta */}
            {!answered && !canEdit && (
              <Alert tone="info" icon={<Info />} className="py-2.5" data-testid="question-unanswered">
                {t(t.has(`q.${q.id}.brandRead`) ? `q.${q.id}.brandRead` : q.certainty === 'brand' ? 'question.brandRead' : 'question.openRead')}
              </Alert>
            )}
            {canEdit && !answered && q.certainty === 'brand' && (
              <Alert tone="amber" icon={<TriangleAlert />} className="py-2.5 max-sm:order-1" data-testid="question-brand">
                {/* unde gaurile raman, cu prinderea obisnuita, intrebarea are nota ei */}
                {t(t.has(`q.${q.id}.brand`) ? `q.${q.id}.brand` : 'question.brand')}
              </Alert>
            )}
            {canEdit && !answered && q.certainty === 'confirm' && (
              <Alert tone="info" icon={<Info />} className="py-2.5 max-sm:order-1" data-testid="question-confirm">
                {t('question.confirm')}
              </Alert>
            )}
            {canEdit && !answered && fields.some((f) => isOldValue(firm, f.path)) && (
              <Alert tone="info" icon={<Info />} className="py-2.5 max-sm:order-1" data-testid="question-old">
                {t('question.old')}
              </Alert>
            )}
            {kept.map((f) => {
              const [min, max] = f.limits!.map((n) => text.amount(toShown(f, n, read), f.unit));
              return (
                <Alert key={f.path} tone="amber" icon={<TriangleAlert />} className="py-2.5" data-testid="question-outside">
                  {f.path === SIDES
                    ? t('question.outgrownSide', { lowest: text.amount(Math.min(...(read(f.path) as number[])), f.unit), least: min! })
                    : t('question.outgrown', { label: text.label(f.path), value: text.field(f, read(f.path), read), min: min!, max: max! })}
                </Alert>
              );
            })}
            {canEdit ? (
              <AnswerFields
                q={q}
                firm={firm}
                read={read}
                set={onDraft}
                problems={shownProblems}
                disabled={saving}
                titleId={id}
                onActive={setActive}
                onLeave={(p) => setTouched((s) => (s.has(p) ? s : new Set(s).add(p)))}
              />
            ) : now?.suggested ? (
              /* gaurile legate de o marca, inca neconfirmate: intai ce se face acum, apoi propunerea */
              <div>
                <p className="font-medium">{t('list.ours', { value: now.value })}</p>
                <p className="text-ui text-muted-foreground">{t('list.suggested', { value: now.suggested })}</p>
              </div>
            ) : (
              <AnswerAsText q={q} read={read} />
            )}
            <FirmArticle q={q} read={read} text={text} canEdit={canEdit} newTab={changed} />
            {!place && !noRails && <p className="text-ui text-muted-foreground" data-testid="question-not-asked">{t('question.notAsked')}</p>}
            {!answered && q.paths.some((p) => STOPS_FILES.has(p)) && <p className="text-ui text-muted-foreground" data-testid="question-machine">{t('question.machine')}</p>}
            {lost && <Note id="lost-runner">{t('question.lostRunner', { runner: text.option('runners.ball', lost), box: firm.rules.runners.ball === 'TEMPLATE' ? 'drilled' : 'empty' })}</Note>}
            {noRails && <Note id="no-rails" href={ADVANCED} newTab={changed} action={canEdit && t('question.advancedLink')}>{t('question.noRails')}</Note>}
            {grid && <Note id="grid" href={`${PRODUCTION}joinery`} newTab={changed} action={t('question.gridLink')}>{t('question.grid', { first: mm(grid.value as number) })}</Note>}
            {q.paths.includes('joinery.confirmatFaceDiameterMm') && read('construction.joints.screw') === 'CAM' && place && <Note id="euro-box">{t('question.euroBox')}</Note>}
            {q.paths.includes(BOX) && read(BOX) !== 'HIDDEN' && <Note id="box-sizes" href={ADVANCED} newTab={changed} action={canEdit && t('question.advancedLink')}>{t('question.boxSizes')}</Note>}
            {row && <Note id="row" onClick={() => onQuestion(otherRow)} action={t('question.goTo', { question: text.short(otherRow) })}>{t('question.row', { setback: mm(row.setback), drilled: mm(row.drilled), asked: mm(row.asked), cover: mm(row.cover) })}</Note>}
            {clip && <Note id="clip" href={`${PRODUCTION}railsLegs`} newTab={changed} action={canEdit && t('question.clipLink')}>{t('question.clip', { leg: text.amount(clip.legMm, null), wanted: text.amount(clip.wantedMm, null) })}</Note>}
            {sides && <Note id="sides" onClick={() => onQuestion(questionOf(SIDES)!)} action={t('question.sidesLink')}>{t('question.sides', { lowest: mm(sides.lowest), least: mm(sides.least) })}</Note>}
            {(error || overtaken) && (
              <Alert tone="crimson" role="alert" icon={<TriangleAlert />} className="scroll-mb-24 py-2.5" data-testid="question-error">
                {t('actions.failed', { reason: error?.text ?? overtaken! })}
              </Alert>
            )}
          </div>
          <div className="max-w-2xl space-y-4">
            <p className="text-ui">
              <b className="font-semibold">{t('question.why')}</b> {t(`q.${q.id}.why`)}
            </p>
            {q.samples.length > 0 && change !== undefined && <ChangePanel change={change} />}
            <p className="text-meta text-muted-foreground">{t('question.outputs', { list: new Intl.ListFormat(locale, { type: 'conjunction' }).format(outputsNow(q, read).map((o) => t(`outputs.${o}`))) })}</p>
          </div>
        </div>
      </section>
      <div className="sticky bottom-0 z-10 flex items-center gap-2 bg-background/95 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur sm:gap-3" data-testid="question-bar">
        <Button type="button" variant="outline" className="size-11 shrink-0 p-0 sm:w-auto sm:px-4" onClick={onBack} aria-label={t('actions.back')} data-testid="question-back">
          <ArrowLeft aria-hidden />
          <span className="hidden sm:inline" aria-hidden>
            {t('actions.back')}
          </span>
        </Button>
        {canEdit && !answered && (
          <Button type="button" variant="ghost" className="h-11 shrink-0 px-2 sm:px-4" disabled={saving} onClick={onLater} data-testid="question-later">
            {t('actions.later')}
          </Button>
        )}
        <Button ref={mainButton} type="submit" variant="walnut" className="ml-auto h-11 min-w-0 flex-1 whitespace-normal px-3 leading-tight sm:flex-none sm:px-6" aria-disabled={saving || undefined} data-testid="question-main">
          {saving ? t('actions.saving') : t(`actions.${main}`)}
          <ArrowRight className="hidden sm:block" aria-hidden />
        </Button>
      </div>
    </form>
  );
}
