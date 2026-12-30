'use client';

import { ChevronRight, RotateCcw } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { createContext, useContext, useEffect, useId, useState, type MouseEvent, type ReactNode } from 'react';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Link } from '@/i18n/routing';
import { cn } from '@/lib/utils';
import { isAsked, olderRule, questionById } from '../rules/how-we-work/_components/registry';
import { useAnswerText } from '../rules/how-we-work/_components/use-answer-text';
import { questionHref } from '../rules/how-we-work/_components/use-place';
import { autoValue, choicesOf, isBlankable, isChanged, isNullable, isWhole, limitsOf, readRule, type RulePath, type RuleValue, type TabRules } from './production-rules-model';
import { numberText, parseWithin, useReportInvalid } from './settings-fields';

// Productie — campurile regulilor de gaurire. Fata de campurile celorlalte file: arata valoarea de pornire si intoarcerea la
// ea, spun limitele si anunta desenul despre campul pe care se lucreaza. Eroarea ia locul randului „Pornire: …”, ca pagina sa
// nu sara la fiecare cifra scrisa.
export interface RulesContext {
  tab: TabRules;
  disabled: boolean;
  // argumentele textelor (imbinarea din oferta, cotele iesite din calcul)
  values: Record<string, string | number>;
  write: (path: RulePath, value: RuleValue) => void;
  report: (path: RulePath, bad: boolean) => void;
  setActive: (path: RulePath | null, from: 'focus' | 'hover') => void;
  /** plecarea spre o intrebare: formularul o opreste cat are schimbari nesalvate */
  onLeave?: (e: MouseEvent) => void;
}
const Ctx = createContext<RulesContext | null>(null);
export const RulesProvider = Ctx.Provider;
function useRules(): RulesContext {
  const c = useContext(Ctx);
  if (!c) throw new Error('RulesProvider missing');
  return c;
}

// campul pe care se lucreaza (sau peste care trece cursorul) se aprinde in desen
function useHighlight(path: RulePath) {
  const { setActive } = useRules();
  return {
    'data-rule': path,
    onFocus: () => setActive(path, 'focus'),
    onBlur: (e: React.FocusEvent<HTMLElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget)) setActive(null, 'focus');
    },
    onPointerEnter: (e: React.PointerEvent) => {
      if (e.pointerType === 'mouse') setActive(path, 'hover');
    },
    onPointerLeave: () => setActive(null, 'hover'),
  };
}

function ResetButton({ path, onReset, label }: { path: RulePath; onReset: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onReset}
      className="-mr-1 inline-flex items-center gap-1 rounded-md px-1 text-meta font-medium text-walnut underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut max-lg:min-h-11"
      data-testid={`rule-reset-${path}`}
    >
      <RotateCcw className="size-3" aria-hidden />
      {label}
    </button>
  );
}

export function NumberRule({ path, note }: { path: RulePath; note?: ReactNode }) {
  const t = useTranslations('Quoting.rulesPage.production');
  const locale = useLocale();
  const id = useId();
  const { tab, disabled, values, write, report } = useRules();
  const value = readRule(tab.rules, path) as number | null, start = readRule(tab.start, path) as number | null;
  // `blank`: campul poate ramane gol („nu se scrie”), fara „automat”
  const blank = isBlankable(path), nullable = isNullable(path);
  const auto = nullable && value === null;
  const limits = limitsOf(path);
  const [min, max] = limits;
  const whole = isWhole(path);
  const unit = whole ? '' : ' mm';
  const shown = numberText(auto ? autoValue(tab.rules, path) : value, locale);
  const [text, setText] = useState(shown);
  const [bad, setBad] = useState(false);
  useReportInvalid(bad);
  // valoarea venita din alta parte (resetare, „automat”) inlocuieste textul; cea scrisa chiar aici nu: „2,” e deja 2, dar
  // virgula trebuie sa ramana pentru cifra urmatoare
  useEffect(() => {
    setText((old) => (!auto && parseWithin(old, [min, max]) === value ? old : shown));
    setBad(false);
  }, [shown, auto, value, min, max]);
  useEffect(() => {
    report(path, bad);
    return () => report(path, false);
  }, [report, path, bad]);

  const commit = (raw: string) => {
    setText(raw);
    if (blank && raw.trim() === '') {
      setBad(false);
      write(path, null);
      return;
    }
    const n = parseWithin(raw, limits);
    const ok = n !== null && n >= min && n <= max && (!whole || Number.isInteger(n));
    setBad(!ok);
    if (ok) write(path, Math.round(n * 100) / 100);
  };
  const reset = () => {
    setText(numberText(start ?? (nullable ? autoValue(tab.rules, path) : null), locale));
    setBad(false);
    write(path, start);
  };
  const changed = isChanged(tab, path);
  // plasa de siguranta: serverul aduce deja o cota salvata inauntrul limitelor (withinLimits). Daca totusi vine una din afara lor, se
  // arata asa cum e, cu nota ei, si se schimba doar cand scrie omul alta
  const outside = !bad && !auto && value !== null && (value < min || value > max);
  const byStart = start !== null ? numberText(start, locale) : t(nullable ? 'auto' : 'blank');
  const key = `fields.${path}`;
  const hint = note ?? (t.has(`${key}.hint`) ? t(`${key}.hint`, values) : null);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 py-2.5" {...useHighlight(path)}>
      <label htmlFor={id} className="text-ui">
        {t(`${key}.label`)}
      </label>
      <div className="flex items-center justify-end gap-2">
        {nullable && (
          <label className="flex items-center gap-1.5 text-meta font-normal text-muted-foreground max-lg:min-h-11">
            <Switch checked={auto} disabled={disabled} aria-label={t('autoFor', { field: t(`${key}.label`) })} onCheckedChange={(on) => write(path, on ? null : autoValue(tab.rules, path))} />
            {t('auto')}
          </label>
        )}
        <Input
          id={id}
          type="text"
          inputMode={whole ? 'numeric' : 'decimal'}
          autoComplete="off"
          value={text}
          disabled={disabled || auto}
          aria-invalid={bad || undefined}
          aria-describedby={hint ? `${id}-hint ${id}-state` : `${id}-state`}
          onChange={(e) => commit(e.target.value)}
          className={cn('h-8 w-20 text-right tabular-nums max-lg:h-11', bad && 'border-crimson')}
          data-testid={`rule-${path}`}
        />
        <span className="w-6 text-meta text-muted-foreground">{unit.trim()}</span>
      </div>
      <div className="col-span-2 flex flex-wrap items-center justify-between gap-x-3">
        <span id={`${id}-hint`} className="min-w-0 flex-1 basis-52 text-meta text-muted-foreground">
          {hint}
        </span>
        <span id={`${id}-state`} className="ml-auto flex items-center gap-2 text-meta text-muted-foreground">
          {bad ? (
            <span role="alert" className="font-medium text-crimson">
              {t(whole ? 'betweenWhole' : 'between', { min: numberText(min, locale), max: numberText(max, locale) })}
            </span>
          ) : outside ? (
            <span className="font-medium text-brass-ink" data-testid={`rule-outside-${path}`}>
              {t('outside', { min: numberText(min, locale), max: numberText(max, locale) })}
            </span>
          ) : (
            !changed && (start === null && blank ? byStart : t('default', { value: byStart }))
          )}
          {(changed || bad) && !disabled && <ResetButton path={path} onReset={reset} label={t('backToDefault', { value: byStart })} />}
        </span>
      </div>
    </div>
  );
}

// o regula care se scrie sau nu: oprita, cheia ei lipseste
export function SwitchRule({ path }: { path: RulePath }) {
  const t = useTranslations('Quoting.rulesPage.production');
  const id = useId();
  const { tab, disabled, values, write } = useRules();
  const label = t(`fields.${path}.label`);
  return (
    <div className="py-2.5" {...useHighlight(path)}>
      <label className="flex items-center justify-between gap-3 text-ui max-lg:min-h-11" data-testid={`rule-${path}`}>
        {label}
        <Switch checked={readRule(tab.rules, path) === true} disabled={disabled} aria-label={label} aria-describedby={`${id}-hint`} onCheckedChange={(on) => write(path, on ? true : null)} />
      </label>
      <p id={`${id}-hint`} className="mt-0.5 text-meta text-muted-foreground">
        {t(`fields.${path}.hint`, values)}
      </p>
    </div>
  );
}

// o alegere: toate variantele la vedere, fiecare cu urmarea ei (un select ar ascunde ce se intampla la celelalte)
export function ChoiceRule({ path, note }: { path: RulePath; note?: ReactNode }) {
  const t = useTranslations('Quoting.rulesPage.production');
  const id = useId();
  const { tab, disabled, values, write } = useRules();
  const value = readRule(tab.rules, path);
  const key = `fields.${path}`;
  const back = readRule(tab.start, path);
  return (
    <div className="py-3" {...useHighlight(path)}>
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-3">
        <span id={id} className="text-ui font-semibold">
          {t(`${key}.label`)}
        </span>
        {isChanged(tab, path) && !disabled && <ResetButton path={path} onReset={() => write(path, back)} label={t('backToChoice', { value: t(`${key}.options.${back}.label`) })} />}
      </div>
      <div role="radiogroup" aria-labelledby={id} className="divide-y divide-border overflow-hidden rounded-lg border border-border">
        {choicesOf(tab, path).map((option) => {
          const on = value === option;
          return (
            <label
              key={option}
              className={cn(
                'flex min-h-11 items-start gap-3 px-3 py-2.5 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-inset has-[:focus-visible]:ring-walnut lg:min-h-0',
                on ? 'bg-walnut-soft/60' : 'bg-surface',
                disabled ? 'cursor-default' : !on && 'cursor-pointer hover:bg-surface-2',
              )}
            >
              <input
                type="radio"
                name={id}
                value={option}
                checked={on}
                disabled={disabled}
                onChange={() => write(path, option)}
                className="mt-px size-4 shrink-0 accent-walnut focus-visible:outline-none"
                data-testid={`rule-${path}-${option}`}
              />
              <span className="min-w-0 sm:grid sm:flex-1 sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)] sm:gap-x-4">
                <span className={cn('block text-ui', on ? 'font-medium' : 'font-normal', disabled && !on && 'text-muted-foreground')}>{t(`${key}.options.${option}.label`)}</span>
                <span className="block text-meta font-normal text-muted-foreground sm:leading-[18px]">{t(`${key}.options.${option}.text`, values)}</span>
              </span>
            </label>
          );
        })}
      </div>
      {note && <div className="mt-1.5 text-meta text-muted-foreground">{note}</div>}
    </div>
  );
}

/** Un rand doar de citit: valoarea se schimba la „Cum lucreaza firma”, la intrebarea ei */
export function AskedRow({ label, value, note, question, disabled, onLeave, testId }: { label: string; value: string; note?: ReactNode; question: string; disabled: boolean; onLeave?: (e: MouseEvent) => void; testId?: string }) {
  const t = useTranslations('Quoting.howWeWork.moved');
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 py-2" data-testid={testId}>
      <div className="min-w-0 text-ui">
        {label}: <b className="font-medium">{value}</b>
        {note && <span className="block text-meta font-normal text-muted-foreground">{note}</span>}
      </div>
      <Link
        href={questionHref(question)}
        onClick={onLeave}
        aria-label={t(disabled ? 'seeThe' : 'openThe', { label })}
        className="inline-flex min-h-11 items-center gap-0.5 rounded-md px-1 text-ui font-medium text-walnut underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut lg:min-h-8"
      >
        {t(disabled ? 'see' : 'open')} <ChevronRight className="size-4" aria-hidden />
      </Link>
    </div>
  );
}
/** raspunsul la o intrebare din grupa, langa cotele ei; o intrebare fara rost la alegerile de acum nu se arata. Nici locul primei prinderi,
    cat timp il hotaraste grila de alaturi: cota ei e deja in grupa */
export function AskedRule({ id }: { id: string }) {
  const { tab, disabled, onLeave } = useRules();
  const t = useTranslations('Quoting.howWeWork.list');
  const text = useAnswerText();
  const q = questionById(id);
  if (!q || !isAsked(tab, q) || q.fields.some((f) => olderRule(tab, f.path)?.path === 'joinery.grid')) return null;
  const { value, suggested } = text.now(tab, q);
  return <AskedRow label={text.short(q)} value={value} note={suggested && t('suggested', { value: suggested })} question={id} disabled={disabled} onLeave={onLeave} testId={`asked-${id}`} />;
}
