'use client';

import { useLocale } from 'next-intl';
import { createContext, useContext, useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { cn } from '@/lib/utils';

// OR-4 2c — campurile paginilor de setari (reguli, catalog, sabloane). Un numar se scrie ca text si se aplica doar cand e
// valid (in limite); altfel textul ramane afisat, marcat, cu motivul, si valoarea salvata nu se schimba. Virgula sau
// punctul ca separator zecimal.

// campurile invalide se raporteaza formularului: cat timp unul e invalid, salvarea e oprita (altfel s-ar salva ultima
// valoare valida, alta decat cea afisata)
const InvalidFieldsContext = createContext<((id: string, bad: boolean) => void) | null>(null);

export function useInvalidFields(): { count: number; Provider: (p: { children: ReactNode }) => ReactNode } {
  const [bad, setBad] = useState<ReadonlySet<string>>(new Set());
  const report = useMemo(
    () => (id: string, isBad: boolean) =>
      setBad((s) => {
        if (s.has(id) === isBad) return s;
        const n = new Set(s);
        if (isBad) n.add(id);
        else n.delete(id);
        return n;
      }),
    [],
  );
  const Provider = useMemo(() => {
    const P = ({ children }: { children: ReactNode }) => <InvalidFieldsContext.Provider value={report}>{children}</InvalidFieldsContext.Provider>;
    return P;
  }, [report]);
  return { count: bad.size, Provider };
}

export function useReportInvalid(bad: boolean): void {
  const report = useContext(InvalidFieldsContext);
  const id = useId();
  useEffect(() => {
    report?.(id, bad);
  }, [report, id, bad]);
  useEffect(() => () => report?.(id, false), [report, id]);
}

// numarul afisat intr-un camp: virgula zecimala in romana (parseNumberText le accepta pe amandoua)
export function numberText(v: number | null | undefined, locale: string): string {
  if (v == null || !Number.isFinite(v)) return '';
  const s = String(v);
  return locale === 'ro' ? s.replace('.', ',') : s;
}

export function parseNumberText(text: string): number | null {
  const s = text.trim().replace(/\s/g, '').replace(',', '.');
  if (!s || !/^-?\d+(?:\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

// „12,” e un numar in curs de scriere, nu o greseala
const parseTyped = (text: string) => parseNumberText(text.replace(/[.,]\s*$/, ''));
// „1.500” scris ca pe hartie: punctul e al miilor doar cand cu zecimale numarul ar fi sub limita, iar intreg e intre limite
export function parseWithin(text: string, [min, max]: readonly [number, number]): number | null {
  const n = parseTyped(text);
  const whole = /^\s*[1-9]\d{0,2}[.,]\d{3}\s*$/.test(text) ? parseTyped(text.replace(/[.,]/, '')) : null;
  return n !== null && whole !== null && n < min && whole >= min && whole <= max ? whole : n;
}

// fractiile se arata ca procente: 0,25 → 25 (rotunjit, fara 25,000000000000004)
export const fracToPercent = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 100 * 10_000) / 10_000 : null);
export const percentToFrac = (v: number): number => Math.round((v / 100) * 1_000_000) / 1_000_000;

export function FieldRow({ label, hint, htmlFor, children, className }: { label: ReactNode; hint?: ReactNode; htmlFor?: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn('grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 py-1.5', className)}>
      <label htmlFor={htmlFor} className="text-ui">
        {label}
        {hint && <span className="block text-meta text-muted-foreground">{hint}</span>}
      </label>
      <div className="flex items-center justify-end gap-2">{children}</div>
    </div>
  );
}

export function NumberSetting({
  label,
  hint,
  value,
  onChange,
  min = 0,
  max = 10_000_000,
  suffix,
  disabled,
  invalidText,
  nullable = false,
  testId,
  width = 'w-28',
}: {
  label: ReactNode;
  hint?: ReactNode;
  value: number | null | undefined;
  onChange: (v: number | null) => void;
  min?: number;
  max?: number;
  suffix?: ReactNode;
  disabled?: boolean;
  invalidText: string;
  // gol = null (de ex. valabilitatea nesetata)
  nullable?: boolean;
  testId?: string;
  width?: string;
}) {
  const id = useId();
  const locale = useLocale();
  const shown = numberText(value, locale);
  const [text, setText] = useState(shown);
  const [bad, setBad] = useState(false);
  useReportInvalid(bad);
  // valoarea venita de sus (reincarcare, resetare) inlocuieste textul doar cand nu e o greseala in curs
  useEffect(() => {
    setText(shown);
    setBad(false);
  }, [shown]);
  const commit = (raw: string) => {
    setText(raw);
    if (!raw.trim() && nullable) {
      setBad(false);
      onChange(null);
      return;
    }
    const n = parseNumberText(raw);
    const ok = n !== null && n >= min && n <= max;
    setBad(!ok);
    if (ok) onChange(n);
  };
  return (
    <FieldRow label={label} hint={hint} htmlFor={id}>
      <Input
        id={id}
        inputMode="decimal"
        value={text}
        disabled={disabled}
        aria-invalid={bad || undefined}
        aria-describedby={bad ? `${id}-err` : undefined}
        onChange={(e) => commit(e.target.value)}
        className={cn('h-8 text-right', width, bad && 'border-crimson')}
        data-testid={testId}
      />
      {suffix && <span className="w-12 text-meta text-muted-foreground">{suffix}</span>}
      {bad && (
        <span id={`${id}-err`} role="alert" className="col-span-2 text-meta text-crimson">
          {invalidText}
        </span>
      )}
    </FieldRow>
  );
}

export function SelectSetting({
  label,
  hint,
  value,
  options,
  onChange,
  disabled,
  testId,
}: {
  label: ReactNode;
  hint?: ReactNode;
  value: string;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
  disabled?: boolean;
  testId?: string;
}) {
  const id = useId();
  return (
    <FieldRow label={label} hint={hint} htmlFor={id}>
      <Select id={id} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} className="h-8 w-48 py-1 text-ui" data-testid={testId}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
    </FieldRow>
  );
}

export function CheckSetting({ label, hint, checked, onChange, disabled, testId }: { label: ReactNode; hint?: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; testId?: string }) {
  const id = useId();
  return (
    <FieldRow label={label} hint={hint} htmlFor={id}>
      <input id={id} type="checkbox" className="size-4 accent-walnut disabled:opacity-60" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} data-testid={testId} />
    </FieldRow>
  );
}

export function TextSetting({
  label,
  hint,
  value,
  onChange,
  disabled,
  maxLength,
  testId,
  width = 'w-64',
}: {
  label: ReactNode;
  hint?: ReactNode;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  maxLength: number;
  testId?: string;
  width?: string;
}) {
  const id = useId();
  return (
    <FieldRow label={label} hint={hint} htmlFor={id}>
      <Input id={id} value={value} disabled={disabled} maxLength={maxLength} onChange={(e) => onChange(e.target.value)} className={cn('h-8', width)} data-testid={testId} />
    </FieldRow>
  );
}

export function SettingsCard({ title, children, actions, testId }: { title: ReactNode; children: ReactNode; actions?: ReactNode; testId?: string }) {
  return (
    <section className="rounded-xl border border-border bg-surface p-4" data-testid={testId}>
      <div className="mb-1 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{title}</h2>
        {actions}
      </div>
      <div className="divide-y divide-border">{children}</div>
    </section>
  );
}
