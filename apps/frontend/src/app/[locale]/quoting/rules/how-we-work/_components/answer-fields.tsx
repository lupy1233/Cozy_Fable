'use client';

import { Plus, RotateCcw, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { createContext, useContext, useEffect, useId, useRef, useState, type ComponentProps, type MouseEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { numberText, parseWithin } from '../../../_components/settings-fields';
import { choicesNow, fieldsNow, fromShown, HINGE_COUNTS, isOldValue, proposedValue, sameAnswer, shownValue, toShown, type AnswerProblem, type Draft, type FirmRules, type Question, type QuestionField, type ReadAnswer, type RuleKey } from './registry';
import { presetOf, useAnswerText } from './use-answer-text';

// Raspunsul unei intrebari, ca formular. Ce e scris gresit ramane in camp, ca text, si nu se poate salva; pe telefon
// campurile au litera de 16 px (altfel iPhone-ul mareste pagina), iar randurile de apasat au cel putin 44 px.
export interface AnswerForm {
  q: Question;
  firm: FirmRules;
  read: ReadAnswer;
  /** scrie una sau mai multe cote pe ecran */
  set: (values: Draft) => void;
  /** doar problemele de aratat acum */
  problems: Partial<Record<RuleKey, AnswerProblem>>;
  disabled: boolean;
  /** titlul intrebarii: numele raspunsului cand intrebarea are un singur camp */
  titleId: string;
  onActive: (path: RuleKey) => void;
  onLeave: (path: RuleKey) => void;
}
const Ctx = createContext<AnswerForm | null>(null);
function useForm(): AnswerForm {
  const c = useContext(Ctx);
  if (!c) throw new Error('AnswerForm missing');
  return c;
}

const FIELD = 'h-11 text-base sm:h-10 sm:text-sm';
const OWN = 'OWN';
type HingeRow = { maxHeightMm: number | string | null; hinges: number | string };

/* ------------------------------ bucatile comune ------------------------------ */
/** un numar scris cu mana: textul ramane cum a fost scris cat timp spune acelasi numar; ce nu e numar ramane text */
function NumberBox({ value, limits, onChange, invalid, whole, className, ...props }: { value: unknown; limits: readonly [number, number]; onChange: (v: number | string) => void; invalid?: boolean; whole?: boolean; className?: string } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const locale = useLocale();
  const [typed, setTyped] = useState<string | null>(null);
  const meaning = (s: string): number | string => parseWithin(s, limits) ?? s.trim();
  const text = typed !== null && meaning(typed) === value ? typed : typeof value === 'number' ? numberText(value, locale) : String(value ?? '');
  return (
    <Input
      {...props}
      type="text"
      inputMode={whole ? 'numeric' : 'decimal'}
      enterKeyHint="next"
      autoComplete="off"
      value={text}
      aria-invalid={invalid || undefined}
      onChange={(e) => {
        setTyped(e.target.value);
        onChange(meaning(e.target.value));
      }}
      className={cn(FIELD, 'text-right tabular-nums', invalid && 'border-crimson', className)}
    />
  );
}

/** variante scrise una sub alta: tot randul se apasa, sagetile muta alegerea, Enter merge mai departe */
function Choices<T extends string | boolean>({ options, value, onChange, disabled, labelledBy, label, describedBy, side = false, testId }: { options: { value: T; label: ReactNode; tag?: string }[]; value: unknown; onChange: (v: T) => void; disabled: boolean; labelledBy?: string; label?: string; describedBy?: string; side?: boolean; testId?: string }) {
  const name = useId();
  return (
    <div role="radiogroup" aria-labelledby={labelledBy} aria-label={label} aria-describedby={describedBy} className={cn('grid gap-2', side && 'max-w-sm grid-cols-2')} data-testid={testId}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <label
            key={String(o.value)}
            className={cn(
              'flex min-h-11 items-center gap-3 rounded-lg border px-3 py-2 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-walnut',
              on ? 'border-walnut bg-walnut-soft/60 font-semibold' : 'border-border-2 bg-surface font-normal',
              disabled ? 'opacity-60' : 'cursor-pointer hover:border-walnut/60',
            )}
          >
            <input type="radio" name={name} value={String(o.value)} checked={on} disabled={disabled} onChange={() => onChange(o.value)} className="size-4 shrink-0 accent-walnut focus-visible:outline-none" />
            <span className="min-w-0 flex-1">{o.label}</span>
            {o.tag && <span className="shrink-0 text-meta font-normal text-muted-foreground">{o.tag}</span>}
          </label>
        );
      })}
    </div>
  );
}

function useProblemText() {
  const t = useTranslations('Quoting.howWeWork');
  const locale = useLocale();
  const { read } = useForm();
  return (f: QuestionField, problem: AnswerProblem | undefined): string | null => {
    if (!problem) return null;
    const [min, max] = (f.limits ?? [0, 0]).map((n) => toShown(f, n, read));
    const range = { min: numberText(min, locale), max: f.unit ? t(`value.${f.unit}`, { value: numberText(max, locale) }) : numberText(max, locale) };
    if (problem === 'RANGE') return f.kind === 'HINGES' ? t('problems.RANGE_HINGES', { ...range, least: HINGE_COUNTS[0], most: HINGE_COUNTS[1] }) : t(f.unit ? 'problems.RANGE' : 'problems.RANGE_WHOLE', range);
    if (problem === 'TOO_MANY') return t('problems.TOO_MANY', { max: f.max ?? 0 });
    return t(problem === 'CODE' && f.kind === 'CODE' ? 'problems.CODE_BAND' : `problems.${problem}`);
  };
}
const Problem = ({ id, text }: { id: string; text: string | null }) => (text ? <p id={id} role="alert" className="text-ui text-crimson">{text}</p> : null);

export function Reset({ onClick, children, disabled }: { onClick: () => void; children: ReactNode; disabled?: boolean }) {
  /* butonul dispare dupa apasare: focusul trece pe raspunsul lui (nu intr-un camp, care ar deschide tastatura telefonului) */
  const press = (e: MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.closest<HTMLElement>('[data-field]')?.focus({ preventScroll: true });
    onClick();
  };
  return (
    <button type="button" onClick={press} disabled={disabled} className="inline-flex min-h-11 items-center gap-1 rounded-md text-meta font-medium text-walnut underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut sm:min-h-7">
      <RotateCcw className="size-3" aria-hidden />
      {children}
    </button>
  );
}

/* ce valoare avea intrebarea si intre ce limite; „Inapoi la …” doar dupa o schimbare */
function StartLine({ f, id }: { f: QuestionField; id: string }) {
  const t = useTranslations('Quoting.howWeWork');
  const locale = useLocale();
  const { q, firm, read, set, disabled } = useForm();
  const text = useAnswerText();
  const key = `fields.${f.path}.hint`, start = proposedValue(f.path, firm.construction), told = text.field(f, start, read);
  const [min, max] = (f.limits ?? [0, 0]).map((n) => toShown(f, n, read));
  const parts = [
    f.kind === 'CODES' ? null : t(q.certainty === 'sure' ? 'question.start' : 'question.suggested', { value: told }),
    f.limits && f.kind !== 'HINGES' ? t('question.range', { min: numberText(min, locale), max: text.amount(max!, f.unit) }) : null,
  ].filter(Boolean);
  return (
    <div className="space-y-0.5">
      <p id={id} className="text-meta text-muted-foreground">
        {t.has(key) && <span className="block">{t(key, { min: numberText(min!, locale) })}</span>}
        {parts.join(' · ')}
      </p>
      {!sameAnswer(read(f.path), start) && (
        <Reset disabled={disabled} onClick={() => set({ [f.path]: start })}>
          {f.kind === 'NUMBER' ? t('question.reset', { value: told }) : t('question.resetAll')}
        </Reset>
      )}
    </div>
  );
}

/* ------------------------------ felurile de camp ------------------------------ */
function NumberField({ f }: { f: QuestionField }) {
  const t = useTranslations('Quoting.howWeWork');
  const { read, set, problems, disabled } = useForm();
  const id = useId(), wrong = useProblemText()(f, problems[f.path]), value = read(f.path), limits = f.limits ?? [0, 0];
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="min-w-0 text-ui font-medium">
          {t(`fields.${f.path}.label`)}
        </label>
        <span className="flex shrink-0 items-center gap-2">
          <NumberBox
            id={id}
            className="w-24"
            whole={!f.unit}
            value={typeof value === 'number' ? toShown(f, value, read) : value}
            limits={[toShown(f, limits[0], read), toShown(f, limits[1], read)]}
            onChange={(v) => set({ [f.path]: typeof v === 'number' ? fromShown(f, v, read) : v })}
            disabled={disabled}
            invalid={!!wrong}
            aria-describedby={wrong ? `${id}-err ${id}-start` : `${id}-start`}
            data-testid={`answer-${f.path}`}
          />
          {f.unit && (
            <span className="w-7 text-ui text-muted-foreground" aria-hidden>
              {f.unit === 'PERCENT' ? '%' : 'mm'}
            </span>
          )}
        </span>
      </div>
      <Problem id={`${id}-err`} text={wrong} />
      <StartLine f={f} id={`${id}-start`} />
    </div>
  );
}

function ChoiceField({ f, single }: { f: QuestionField; single: boolean }) {
  const t = useTranslations('Quoting.howWeWork');
  const { q, firm, read, set, disabled, titleId } = useForm();
  const text = useAnswerText();
  const id = useId(), start = proposedValue(f.path, firm.construction), tag = t(q.certainty === 'sure' ? 'question.startTag' : 'question.suggestedTag');
  const yesNo = f.kind === 'SWITCH';
  /* la gaurile unei marci propunerea sta prima, iar unde firma avea deja alta valoare, ea: ascunsa sub bara unui telefon mic, varianta
     bifata s-ar salva fara sa fie vazuta */
  const lead = q.certainty === 'brand' ? start : isOldValue(firm, f.path) ? shownValue(firm, f.path) : undefined;
  const ours = lead === undefined ? choicesNow(f, read) : [...choicesNow(f, read)].sort((a, b) => Number(b === lead) - Number(a === lead));
  const options = yesNo
    ? [true, false].map((v) => ({ value: v as string | boolean, label: text.yesNo(f.path, v), tag: v === start ? tag : undefined }))
    : ours.map((c) => ({ value: c as string | boolean, label: text.option(f.path, c), tag: c === start ? tag : undefined }));
  return (
    <div className="space-y-2">
      {!single && (
        <p id={id} className="text-ui font-medium">
          {t(`fields.${f.path}.label`)}
        </p>
      )}
      <Choices options={options} value={read(f.path)} onChange={(v) => set({ [f.path]: v })} disabled={disabled} labelledBy={single ? titleId : id} side={yesNo} testId={`answer-${f.path}`} />
    </div>
  );
}

/* multe piese cu aceleasi variante: un rand pe piesa */
function ChoiceTable({ fields }: { fields: readonly QuestionField[] }) {
  const t = useTranslations('Quoting.howWeWork');
  const { firm, read, set, disabled, titleId, onActive } = useForm();
  const text = useAnswerText();
  const id = useId(), start = Object.fromEntries(fields.map((f) => [f.path, proposedValue(f.path, firm.construction)])), changed = fields.some((f) => !sameAnswer(read(f.path), start[f.path]));
  return (
    <div className="space-y-2 outline-none" tabIndex={-1} data-field>
      <table className="w-full text-ui" aria-labelledby={titleId}>
        <thead>
          <tr className="border-b border-border text-left text-meta text-muted-foreground">
            <th scope="col" className="py-1.5 font-medium">{t('table.part')}</th>
            <th scope="col" className="py-1.5 font-medium">{t('table.edges')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {fields.map((f) => (
            /* desenul arata piesa de pe randul la care se lucreaza */
            <tr key={f.path} onFocus={() => onActive(f.path)}>
              <th scope="row" className="py-1.5 pr-3 text-left font-medium">
                <label htmlFor={`${id}-${f.path}`}>{t(`fields.${f.path}.label`)}</label>
              </th>
              <td className="w-[65%] py-1.5 sm:w-1/2">
                <Select id={`${id}-${f.path}`} value={String(read(f.path))} disabled={disabled} onChange={(e) => set({ [f.path]: e.target.value })} className={cn(FIELD, !sameAnswer(read(f.path), start[f.path]) && 'border-walnut')} data-testid={`answer-${f.path}`}>
                  {(f.choices ?? []).map((c) => (
                    <option key={c} value={c}>
                      {text.option(f.path, c)}
                    </option>
                  ))}
                </Select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {changed && <Reset disabled={disabled} onClick={() => set(start)}>{t('question.resetAll')}</Reset>}
    </div>
  );
}

function NumbersField({ f, single }: { f: QuestionField; single: boolean }) {
  const t = useTranslations('Quoting.howWeWork');
  const locale = useLocale();
  const { read, set, problems, disabled, titleId } = useForm();
  const id = useId(), box = useRef<HTMLDivElement>(null), focusOn = useRef<'last' | 'add' | null>(null);
  const label = t(`fields.${f.path}.label`), wrong = useProblemText()(f, problems[f.path]), limits = f.limits ?? [0, 0];
  const value = read(f.path), list = Array.isArray(value) ? (value as (number | string)[]) : [];
  const put = (next: (number | string)[]) => set({ [f.path]: next });
  /* dupa adaugare focusul merge in campul nou; dupa stergere ramane pe „Adauga”, nu se pierde */
  useEffect(() => {
    const inputs = box.current?.querySelectorAll('input');
    if (focusOn.current === 'last') inputs?.[inputs.length - 1]?.focus();
    if (focusOn.current === 'add') box.current?.querySelector<HTMLElement>('[data-add]')?.focus();
    focusOn.current = null;
  }, [list.length]);
  return (
    <div ref={box} role="group" aria-labelledby={single ? titleId : `${id}-label`} className="space-y-2" data-testid={`answer-${f.path}`}>
      {!single && <p id={`${id}-label`} className="text-ui font-medium">{label}</p>}
      <div className="flex flex-wrap gap-2">
        {list.map((n, i) => {
          const bad = !!wrong && !(typeof n === 'number' && n >= limits[0] && n <= limits[1]);
          return (
            <span key={i} className="inline-flex items-center rounded-md border border-border-2 bg-surface">
              <NumberBox value={n} limits={limits} onChange={(v) => put(list.map((x, k) => (k === i ? v : x)))} disabled={disabled} invalid={bad} aria-label={t('table.valueOf', { label, index: i + 1 })} aria-describedby={wrong ? `${id}-err` : undefined} className="w-[4.5rem] border-0 bg-transparent pr-1" />
              <button
                type="button"
                disabled={disabled || list.length === 1}
                onClick={() => {
                  focusOn.current = 'add';
                  put(list.filter((_, k) => k !== i));
                }}
                aria-label={t('table.remove', { value: typeof n === 'number' ? numberText(n, locale) : n || String(i + 1) })}
                className="grid size-11 place-items-center rounded-md text-muted-foreground hover:text-crimson focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut disabled:opacity-40 sm:size-9"
              >
                <X className="size-4" aria-hidden />
              </button>
            </span>
          );
        })}
        {list.length < (f.max ?? 24) && (
          <Button
            type="button"
            variant="outline"
            className="h-11 sm:h-10"
            data-add
            disabled={disabled}
            aria-label={t('table.addTo', { label })}
            onClick={() => {
              focusOn.current = 'last';
              put([...list, '']);
            }}
          >
            <Plus aria-hidden /> {t('table.add')}
          </Button>
        )}
      </div>
      <Problem id={`${id}-err`} text={wrong} />
      <StartLine f={f} id={`${id}-start`} />
    </div>
  );
}

function HingesField({ f }: { f: QuestionField }) {
  const t = useTranslations('Quoting.howWeWork');
  const { read, set, problems, disabled, titleId } = useForm();
  const id = useId(), box = useRef<HTMLDivElement>(null), focusOn = useRef<'new' | 'add' | null>(null), wrong = useProblemText()(f, problems[f.path]), limits = f.limits ?? [0, 0];
  const value = read(f.path), rows = Array.isArray(value) ? (value as HingeRow[]) : [];
  const put = (next: HingeRow[]) => set({ [f.path]: next }), change = (i: number, patch: Partial<HingeRow>) => put(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const heightWrong = (r: HingeRow, i: number) => !!wrong && r.maxHeightMm !== null && !(typeof r.maxHeightMm === 'number' && r.maxHeightMm >= limits[0] && r.maxHeightMm <= limits[1] && (i === 0 || r.maxHeightMm > Number(rows[i - 1]!.maxHeightMm)));
  const countWrong = (r: HingeRow) => !!wrong && !(Number.isInteger(r.hinges) && Number(r.hinges) >= HINGE_COUNTS[0] && Number(r.hinges) <= HINGE_COUNTS[1]);
  /* ca la lista de numere: randul nou primeste focusul, iar dupa scoaterea unuia ramane pe „Adauga” (butonul apasat a disparut) */
  useEffect(() => {
    if (focusOn.current === 'new') box.current?.querySelector<HTMLElement>('tbody tr:nth-last-child(2) input')?.focus();
    if (focusOn.current === 'add') box.current?.querySelector<HTMLElement>('[data-add]')?.focus();
    focusOn.current = null;
  }, [rows.length]);
  return (
    <div ref={box} className="space-y-2" data-testid={`answer-${f.path}`}>
      <table className="w-full max-w-md text-ui" aria-labelledby={titleId} aria-describedby={wrong ? `${id}-err` : undefined}>
        <thead>
          <tr className="border-b border-border text-left text-meta text-muted-foreground">
            <th scope="col" className="py-1.5 font-medium">{t('table.hingeHeight')}</th>
            <th scope="col" className="py-1.5 font-medium">{t('table.hingeCount')}</th>
            <td />
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((r, i) => (
            <tr key={i}>
              <td className="py-1.5 pr-2">
                {r.maxHeightMm === null ? (
                  <span className="font-medium">{t('table.hingeAbove')}</span>
                ) : (
                  <span className="flex items-center gap-2">
                    <NumberBox value={r.maxHeightMm} limits={limits} onChange={(v) => change(i, { maxHeightMm: v })} disabled={disabled} invalid={heightWrong(r, i)} aria-label={t('table.hingeRow', { index: i + 1 })} className="w-20" />
                    <span className="text-muted-foreground" aria-hidden>mm</span>
                  </span>
                )}
              </td>
              <td className="py-1.5">
                <NumberBox value={r.hinges} limits={HINGE_COUNTS} onChange={(v) => change(i, { hinges: v })} disabled={disabled} invalid={countWrong(r)} whole aria-label={r.maxHeightMm === null ? t('table.hingeAboveCount') : t('table.hingeRowCount', { index: i + 1 })} className="w-16" />
              </td>
              <td className="py-1.5 text-right">
                {r.maxHeightMm !== null && rows.length > 2 && (
                  <button type="button" disabled={disabled} onClick={() => { focusOn.current = 'add'; put(rows.filter((_, k) => k !== i)); }} aria-label={t('table.removeRow', { index: i + 1 })} className="inline-grid size-11 place-items-center rounded-md text-muted-foreground hover:text-crimson focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut sm:size-9">
                    <X className="size-4" aria-hidden />
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length < (f.max ?? 8) && (
        /* randul nou intra inaintea lui „mai inalta”, cu cate balamale are randul dinainte */
        <Button type="button" variant="outline" className="h-11 sm:h-9" data-add disabled={disabled} onClick={() => { focusOn.current = 'new'; put([...rows.slice(0, -1), { maxHeightMm: '', hinges: rows.at(-2)?.hinges ?? 2 }, ...rows.slice(-1)]); }}>
          <Plus aria-hidden /> {t('table.addRow')}
        </Button>
      )}
      <Problem id={`${id}-err`} text={wrong} />
      <StartLine f={f} id={`${id}-start`} />
    </div>
  );
}

/* un cod se scrie cu litere mari; literele se schimba chiar in camp, altfel la fiecare tasta cursorul ar sari la capat */
function CodeBox({ onCode, className, ...props }: { onCode: (code: string) => void } & Omit<ComponentProps<typeof Input>, 'onChange'>) {
  return (
    <Input
      {...props}
      maxLength={24}
      autoCapitalize="characters"
      autoComplete="off"
      spellCheck={false}
      onChange={(e) => {
        const box = e.currentTarget, at = box.selectionStart, code = box.value.toUpperCase();
        if (code !== box.value) {
          box.value = code;
          box.setSelectionRange(at, at);
        }
        onCode(code);
      }}
      className={cn(FIELD, 'w-full font-mono uppercase', className)}
    />
  );
}
function CodeField({ f }: { f: QuestionField }) {
  const t = useTranslations('Quoting.howWeWork');
  const { read, set, problems, disabled } = useForm();
  const id = useId(), wrong = useProblemText()(f, problems[f.path]);
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="min-w-0 text-ui font-medium">
          {t(`fields.${f.path}.label`)}
        </label>
        <CodeBox id={id} value={String(read(f.path) ?? '')} disabled={disabled} aria-invalid={!!wrong || undefined} aria-describedby={wrong ? `${id}-err ${id}-start` : `${id}-start`} onCode={(code) => set({ [f.path]: code })} className={cn('w-36 shrink-0', wrong && 'border-crimson')} data-testid={`answer-${f.path}`} />
      </div>
      <Problem id={`${id}-err`} text={wrong} />
      <StartLine f={f} id={`${id}-start`} />
    </div>
  );
}

/* codul fiecarei piese, intr-un tabel simplu */
function CodesField({ f }: { f: QuestionField }) {
  const t = useTranslations('Quoting.howWeWork');
  const { read, set, problems, disabled, titleId } = useForm();
  const id = useId(), wrong = useProblemText()(f, problems[f.path]), codes = (read(f.path) ?? {}) as Record<string, string>;
  return (
    <div className="space-y-2" data-testid={`answer-${f.path}`}>
      <Problem id={`${id}-err`} text={wrong} />
      <StartLine f={f} id={`${id}-start`} />
      <table className="w-full text-ui" aria-labelledby={titleId} aria-describedby={wrong ? `${id}-err` : undefined}>
        <thead>
          <tr className="border-b border-border text-left text-meta text-muted-foreground">
            <th scope="col" className="py-1.5 font-medium">{t('table.part')}</th>
            <th scope="col" className="py-1.5 font-medium">{t('table.code')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {Object.keys(codes).map((key) => {
            const bad = !!wrong && !f.pattern?.test(codes[key] ?? '');
            return (
              <tr key={key}>
                <th scope="row" className="py-1 pr-3 text-left font-normal">
                  <label htmlFor={`${id}-${key}`}>{t(`partCodes.${key}`)}</label>
                </th>
                <td className="w-40 py-1">
                  <CodeBox id={`${id}-${key}`} value={codes[key] ?? ''} disabled={disabled} aria-invalid={bad || undefined} onCode={(code) => set({ [f.path]: { ...codes, [key]: code } })} className={cn(bad && 'border-crimson')} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/* ------------------------------ raspunsul intreg ------------------------------ */
/* cotele de langa raspuns se leaga de el printr-un fir; una singura nu are nevoie de el */
function Fields({ fields, single }: { fields: readonly QuestionField[]; single: boolean }) {
  const { onActive, onLeave } = useForm();
  if (fields.filter((f) => f.kind === 'CHOICE').length > 2) return <ChoiceTable fields={fields} />;
  return (
    <div className="divide-y divide-border">
      {fields.map((f) => (
        <div key={f.path} tabIndex={-1} data-field className="py-3 outline-none first:pt-0 last:pb-0" onFocus={() => onActive(f.path)} onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && onLeave(f.path)}>
          {f.kind === 'NUMBER' && <NumberField f={f} />}
          {(f.kind === 'CHOICE' || f.kind === 'SWITCH') && <ChoiceField f={f} single={single} />}
          {f.kind === 'NUMBERS' && <NumbersField f={f} single={single} />}
          {f.kind === 'HINGES' && <HingesField f={f} />}
          {f.kind === 'CODE' && <CodeField f={f} />}
          {f.kind === 'CODES' && <CodesField f={f} />}
        </div>
      ))}
    </div>
  );
}

/** variantele gata facute (o apasare = toate cotele lor) si, la urma, cotele scrise cu mana */
function PresetFields() {
  const t = useTranslations('Quoting.howWeWork');
  const { q, firm, read, set, disabled, titleId } = useForm();
  const text = useAnswerText();
  const [own, setOwn] = useState(false);
  const start: Draft = Object.fromEntries(q.paths.map((p) => [p, proposedValue(p, firm.construction)]));
  const ready = own ? undefined : presetOf(q, read), first = presetOf(q, (p) => start[p]), tag = t(q.certainty === 'sure' ? 'question.startTag' : 'question.suggestedTag');
  const presets = q.presets.map((p) => ({ value: p.id, label: text.preset(q, p.id), tag: p.id === first?.id ? tag : undefined })), mine = { value: OWN, label: text.preset(q, OWN), tag: first ? undefined : tag };
  const pick = (id: string) => {
    const preset = q.presets.find((p) => p.id === id);
    setOwn(!preset);
    if (preset) set(preset.values as Draft);
    /* pornirea nu e o varianta gata facuta: la „alta cota” se intoarce valoarea ei, nu cea a variantei */
    else if (!first) set(start);
  };
  return (
    <div className="space-y-4">
      <Choices options={first ? [...presets, mine] : [mine, ...presets]} value={ready?.id ?? OWN} onChange={pick} disabled={disabled} labelledBy={titleId} testId="answer-presets" />
      {!ready && (
        <div className="rounded-lg border border-border bg-surface-2/50 p-3 sm:p-4">
          <Fields fields={fieldsNow(q, read)} single={false} />
        </div>
      )}
    </div>
  );
}

export function AnswerFields(form: AnswerForm) {
  const fields = fieldsNow(form.q, form.read);
  return <Ctx.Provider value={form}>{form.q.presets.length ? <PresetFields key={form.q.id} /> : <Fields fields={fields} single={fields.length === 1 && form.q.fields.length === 1} />}</Ctx.Provider>;
}

/** raspunsul pentru cine nu il poate schimba: text, nu campuri oprite */
export function AnswerAsText({ q, read }: Pick<AnswerForm, 'q' | 'read'>) {
  const t = useTranslations('Quoting.howWeWork');
  const text = useAnswerText();
  const ready = presetOf(q, read), fields = fieldsNow(q, read);
  if (ready) return <p className="font-medium">{text.preset(q, ready.id)}</p>;
  const rows: [string, string][] = fields.flatMap((f) =>
    f.kind === 'CODES' ? Object.entries((read(f.path) ?? {}) as Record<string, string>).map(([k, code]) => [t(`partCodes.${k}`), code] as [string, string]) : [[text.label(f.path), f.kind === 'CHOICE' ? text.option(f.path, String(read(f.path))) : f.kind === 'SWITCH' ? text.yesNo(f.path, !!read(f.path)) : text.field(f, read(f.path), read)] as [string, string]],
  );
  if (rows.length === 1) return <p className="font-medium">{rows[0]![1]}</p>;
  return (
    <dl className="divide-y divide-border">
      {rows.map(([label, value]) => (
        <div key={label} className="flex flex-wrap items-baseline justify-between gap-x-4 py-1.5 text-ui">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="font-medium">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
