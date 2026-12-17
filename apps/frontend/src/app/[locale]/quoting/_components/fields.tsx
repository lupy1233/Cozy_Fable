'use client';

import { useTranslations } from 'next-intl';
import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

// limitele schemei comune (packages/shared, quoting.schemas: mm = 0 … 20 000) pentru cotele unui corp
export const MM_MIN = 1;
export const MM_MAX = 20_000;

// campul dezactivat (doar citire): gri, ca in lista — si cand il dezactiveaza un <fieldset disabled> parinte
export const DISABLED_FIELD = 'disabled:cursor-not-allowed disabled:border-border disabled:bg-surface-2 disabled:text-muted-foreground disabled:opacity-60';

// panoul lateral foloseste campuri mai joase (28 px): la 1366 × 650 desenul de 110 px si toate campurile corpului de baza
// cu usi incap fara derulare. Lista si „Ajustări” raman la 32 px.
export const CompactFields = createContext(false);

// runda 3 (R3-7): un pret (sau ore) calculat pentru o ciorna mai veche decat cea afisata — asteptarea dupa un 429, calculul
// renuntat, fara retea, calculul in zbor — nu se arata ca pret curent langa valorile noi: se estompeaza. Cu o intarziere
// de 300 ms, ca pe calculul local al proprietarului (120 ms) randul sa nu clipeasca la fiecare editare; revenirea e imediata
export const STALE_VALUE = 'opacity-40 transition-opacity delay-300 duration-200';
const useFieldHeight = () => (useContext(CompactFields) ? 'h-7' : 'h-8');

// textul scris → numar (virgula zecimala acceptata); null = gol sau nu e numar
export function parseNumber(text: string): number | null {
  const t = text.trim().replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/* OR-4 — campurile compacte ale spatiului de lucru. Numerele se aplica la Enter sau la iesirea din camp (nu la fiecare
   tasta: „6” → „60” → „600” ar calcula corpuri imposibile pe drum); Esc revine la valoarea de dinainte.
   - campul neatins (textul = valoarea afisata) nu scrie nimic la iesire: o cota importata 600,5 nu devine 601 doar trecand
     prin el. Comparatia e cu valoarea, nu cu textul de la intrarea in camp: un text respins ramane de verificat (runda 2);
   - o valoare in afara limitelor NU se taie in tacere: campul se marcheaza, cu mesajul limitelor, si nu se aplica; cand
     limitele se schimba (% → lei), textul se verifica din nou si, daca acum e bun si campul nu e in lucru, se aplica;
   - sagetile sus / jos: pornesc de la textul scris (cu virgula), rotunjesc in campurile intregi, nu fac nimic pe gol; pe
     un text in afara limitelor doar il marcheaza (nu il taie si nu il aplica);
   - golirea campului revine la valoare, sau (cu onClear) sterge valoarea (de ex. inaltimea usilor → toata inaltimea);
   - campul in bloc (bulk: fara valoare proprie) se goleste dupa aplicare, iar sagetile doar schimba textul (Enter aplica):
     altfel o sageata pe campul gol ar scrie 10 mm pe toate corpurile selectate (bulk-depth-*). */
export function NumField({
  value,
  onCommit,
  min = 0,
  max = 100_000,
  step = 1,
  className,
  wrapperClassName,
  ariaLabel,
  disabled,
  testId,
  placeholder,
  bulk = false,
  onClear,
}: {
  value: number | undefined;
  onCommit: (v: number) => void;
  onClear?: () => void;
  placeholder?: string;
  min?: number;
  max?: number;
  step?: number;
  className?: string;
  // OR-4 2d: clasele invelisului (de ex. ascunderea campului din randul listei pe telefon)
  wrapperClassName?: string;
  ariaLabel: string;
  disabled?: boolean;
  testId?: string;
  bulk?: boolean;
}) {
  const t = useTranslations('Quoting.fields');
  const height = useFieldHeight();
  const shown = bulk || value === undefined ? '' : String(value);
  const [text, setText] = useState(shown);
  const [invalid, setInvalid] = useState(false);
  // ultimul numar aplicat, pana il confirma valoarea noua (o a doua iesire din camp nu il mai trimite)
  const applied = useRef<string | null>(null);
  const focused = useRef(false);
  const msgId = useId();
  const integer = step >= 1;
  const normalize = (n: number) => (integer ? Math.round(n) : Math.round(n * 1000) / 1000);
  const inRange = (v: number) => v >= min && v <= max;
  const reset = () => {
    setText(shown);
    setInvalid(false);
  };
  const apply = (v: number) => {
    setInvalid(false);
    if (bulk) {
      setText('');
      onCommit(v);
      return;
    }
    setText(String(v));
    applied.current = String(v);
    if (v !== value) onCommit(v);
  };
  // textul e chiar valoarea (sau numarul tocmai aplicat): nimic de scris
  const untouched = (s: string) => !bulk && (s === shown || s === applied.current);
  // false = textul a fost refuzat (in afara limitelor): campul ramane marcat
  const commit = (): boolean => {
    if (untouched(text)) {
      if (invalid) setInvalid(false);
      return true;
    }
    const n = parseNumber(text);
    if (n === null) {
      if (onClear && !bulk && text.trim() === '' && shown !== '') {
        setInvalid(false);
        onClear();
        return true;
      }
      reset();
      return true;
    }
    const v = normalize(n);
    if (!inRange(v)) {
      setInvalid(true);
      return false;
    }
    apply(v);
    return true;
  };
  const nudge = (dir: 1 | -1) => {
    const n = parseNumber(text);
    if (n === null) return;
    // un text in afara limitelor nu se taie la limita si nu se aplica: se marcheaza (numfield-arrows-clamp-commit)
    if (!inRange(normalize(n))) {
      setInvalid(true);
      return;
    }
    const v = Math.min(max, Math.max(min, normalize(n + dir * step)));
    if (bulk) {
      setText(String(v));
      setInvalid(false);
      return;
    }
    apply(v);
  };
  // Un singur efect pentru valoare si limite (runda 3, numfield-limits-effect-applies-stale-text):
  //  - valoarea s-a schimbat (si odata cu ea limitele: montaj % 10 → pe corp 0): campul arata valoarea noua, nimic vechi
  //    nu se aplica;
  //  - doar limitele s-au schimbat (discount % → lei cu 500 respins): textul scris se verifica din nou. Bun si campul nu e
  //    in lucru → se aplica (altfel ar ramane afisat un numar care nu e valoarea); in lucru → se aplica la Enter / iesire.
  //    Campul in bloc doar se marcheaza (aplicarea ar scrie pe toate corpurile selectate)
  const limits = `${min}|${max}`;
  const lastShown = useRef(shown);
  const lastLimits = useRef(limits);
  useEffect(() => {
    const shownChanged = lastShown.current !== shown;
    const limitsChanged = lastLimits.current !== limits;
    lastShown.current = shown;
    lastLimits.current = limits;
    if (shownChanged) {
      setText(shown);
      setInvalid(false);
      applied.current = null;
      return;
    }
    if (!limitsChanged) return;
    if (untouched(text) || text.trim() === '') {
      setInvalid(false);
      return;
    }
    const n = parseNumber(text);
    if (n === null) return;
    const v = normalize(n);
    if (!inRange(v)) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    if (!bulk && !focused.current) apply(v);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- doar la schimbarea valorii sau a limitelor
  }, [shown, limits]);
  return (
    <span className={cn('relative block w-full', wrapperClassName)}>
      <input
        type="text"
        inputMode={integer ? 'numeric' : 'decimal'}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? msgId : undefined}
        data-testid={testId}
        disabled={disabled}
        placeholder={placeholder}
        value={text}
        onFocus={() => (focused.current = true)}
        onChange={(e) => {
          setText(e.target.value);
          if (invalid) setInvalid(false);
        }}
        onBlur={() => {
          focused.current = false;
          commit();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            // etapa 2a: un text refuzat opreste si Ctrl+Enter din panou (copia s-ar deschide, iar motivul ar disparea)
            if (!commit()) e.stopPropagation();
          } else if (e.key === 'Escape') {
            // etapa 2a: un Esc care anuleaza textul scris se opreste aici; urmatorul Esc (camp curat) e al spatiului de
            // lucru (iesirea din panou)
            if (text !== shown || invalid) e.preventDefault();
            reset();
          } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            nudge(e.key === 'ArrowUp' ? 1 : -1);
          }
        }}
        className={cn(
          height,
          'w-full rounded-md border border-border-2 bg-surface px-2 text-right font-mono text-ui tabular-nums',
          'focus-visible:border-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/5',
          DISABLED_FIELD,
          invalid && 'border-crimson focus-visible:border-crimson',
          className,
        )}
      />
      {invalid && (
        <span id={msgId} role="alert" className="absolute right-0 top-full z-20 mt-0.5 whitespace-nowrap rounded bg-crimson px-1.5 py-0.5 text-micro text-white shadow">
          {t('outOfRange', { min, max })}
        </span>
      )}
    </span>
  );
}

export function SelectField({
  value,
  onChange,
  children,
  ariaLabel,
  disabled,
  className,
  testId,
}: {
  value: string;
  onChange: (v: string) => void;
  children: ReactNode;
  ariaLabel: string;
  disabled?: boolean;
  className?: string;
  testId?: string;
}) {
  const height = useFieldHeight();
  return (
    <select
      aria-label={ariaLabel}
      data-testid={testId}
      disabled={disabled}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={cn(
        height,
        'w-full min-w-0 truncate rounded-md border border-border-2 bg-surface px-2 text-ui',
        'focus-visible:border-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/5',
        DISABLED_FIELD,
        className,
      )}
    >
      {children}
    </select>
  );
}

export function CheckField({ checked, onChange, label, disabled, testId }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; disabled?: boolean; testId?: string }) {
  const height = useFieldHeight();
  return (
    <label className={cn('flex items-center gap-2 text-ui', height, 'has-[:disabled]:cursor-not-allowed has-[:disabled]:text-muted-foreground has-[:disabled]:opacity-60', disabled && 'cursor-not-allowed text-muted-foreground opacity-60')}>
      <input type="checkbox" className="h-4 w-4 accent-walnut disabled:cursor-not-allowed" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} data-testid={testId} />
      <span className="truncate">{label}</span>
    </label>
  );
}

export function FieldBox({ label, children, className }: { label: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cn('flex min-w-0 flex-col gap-0.5', className)}>
      <span className="truncate text-meta text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}
