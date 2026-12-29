'use client';

import { RotateCcw } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { createContext, useContext, useEffect, useId, useState, type ReactNode } from 'react';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { autoValue, CHOICES, DEFAULTS, isBlankable, isChanged, isNullable, isWhole, limitsOf, readRule, type RulePath, type Rules, type RuleValue } from './production-rules-model';
import { numberText, parseNumberText, useReportInvalid } from './settings-fields';

// Productie — campurile regulilor de gaurire. Fata de campurile celorlalte file: arata valoarea implicita si intoarcerea la
// ea, spun limitele si anunta desenul despre campul pe care se lucreaza. Eroarea ia locul randului „implicit …”, ca pagina sa
// nu sara la fiecare cifra scrisa.
export interface RulesContext {
  rules: Rules;
  disabled: boolean;
  // argumentele textelor (imbinarea din oferta, cotele iesite din calcul)
  values: Record<string, string | number>;
  write: (path: RulePath, value: RuleValue) => void;
  report: (path: RulePath, bad: boolean) => void;
  setActive: (path: RulePath | null, from: 'focus' | 'hover') => void;
}
const Ctx = createContext<RulesContext | null>(null);
export const RulesProvider = Ctx.Provider;
function useRules(): RulesContext {
  const c = useContext(Ctx);
  if (!c) throw new Error('RulesProvider missing');
  return c;
}

// „12,” e un numar in curs de scriere, nu o greseala
const parse = (text: string) => parseNumberText(text.replace(/[.,]\s*$/, ''));
// „1.500” scris ca pe hartie: punctul e al miilor doar cand cu zecimale numarul ar fi sub limita, iar intreg e intre limite
const parseWithin = (text: string, [min, max]: readonly [number, number]) => {
  const n = parse(text);
  const whole = /^\s*[1-9]\d{0,2}[.,]\d{3}\s*$/.test(text) ? parse(text.replace(/[.,]/, '')) : null;
  return n !== null && whole !== null && n < min && whole >= min && whole <= max ? whole : n;
};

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
  const { rules, disabled, values, write, report } = useRules();
  const value = readRule(rules, path) as number | null;
  // `blank`: o cota care poate lipsi (camp gol, fara „automat”), pana cand e luata din fisa sistemului
  const blank = isBlankable(path), nullable = isNullable(path) && !blank;
  const auto = nullable && value === null;
  const limits = limitsOf(path);
  const [min, max] = limits;
  const whole = isWhole(path);
  const unit = whole ? '' : ' mm';
  const shown = numberText(auto ? autoValue(rules, path) : value, locale);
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
    const back = readRule(DEFAULTS, path) as number | null;
    setText(blank ? '' : numberText(back ?? autoValue(rules, path), locale));
    setBad(false);
    write(path, back);
  };
  const changed = isChanged(rules, path);
  const byDefault = blank ? t('blank') : nullable ? t('auto') : numberText(readRule(DEFAULTS, path) as number, locale);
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
            <Switch checked={auto} disabled={disabled} aria-label={t('autoFor', { field: t(`${key}.label`) })} onCheckedChange={(on) => write(path, on ? null : autoValue(rules, path))} />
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
          ) : (
            !changed && (blank ? byDefault : t('default', { value: byDefault }))
          )}
          {(changed || bad) && !disabled && <ResetButton path={path} onReset={reset} label={t('backToDefault', { value: byDefault })} />}
        </span>
      </div>
    </div>
  );
}

// o regula care se scrie sau nu: oprita, cheia ei lipseste
export function SwitchRule({ path }: { path: RulePath }) {
  const t = useTranslations('Quoting.rulesPage.production');
  const id = useId();
  const { rules, disabled, values, write } = useRules();
  const label = t(`fields.${path}.label`);
  return (
    <div className="py-2.5" {...useHighlight(path)}>
      <label className="flex items-center justify-between gap-3 text-ui max-lg:min-h-11" data-testid={`rule-${path}`}>
        {label}
        <Switch checked={readRule(rules, path) === true} disabled={disabled} aria-label={label} aria-describedby={`${id}-hint`} onCheckedChange={(on) => write(path, on ? true : null)} />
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
  const { rules, disabled, values, write } = useRules();
  const value = readRule(rules, path);
  const key = `fields.${path}`;
  const back = readRule(DEFAULTS, path);
  return (
    <div className="py-3" {...useHighlight(path)}>
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-3">
        <span id={id} className="text-ui font-semibold">
          {t(`${key}.label`)}
        </span>
        {isChanged(rules, path) && !disabled && <ResetButton path={path} onReset={() => write(path, back)} label={t('backToDefault', { value: t(`${key}.options.${back}.label`) })} />}
      </div>
      <div role="radiogroup" aria-labelledby={id} className="divide-y divide-border overflow-hidden rounded-lg border border-border">
        {(CHOICES[path] ?? []).map((option) => {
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
