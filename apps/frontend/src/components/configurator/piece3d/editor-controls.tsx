'use client';

import { Check, Minus, Plus } from 'lucide-react';
import { useEffect, useRef, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { Select } from '@/components/ui/select';
import { cn } from '@/lib/utils';

// Piesele mici ale editorului 3D: butoane de 44 px la deget (36 px doar cu mouse, pe ecran lat,
// ca tot editorul sa incapa pe un ecran), alegeri cu poza, plus si minus care merg tinute apasat.

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut';
const FINE = 'lg:[@media(pointer:fine)]:h-9 lg:[@media(pointer:fine)]:w-9';
export const STEP_BUTTON = cn(
  'grid h-11 w-11 shrink-0 touch-manipulation select-none place-items-center rounded-md text-walnut transition-colors hover:bg-walnut-soft disabled:text-muted-2 disabled:hover:bg-transparent focus-visible:ring-inset',
  FOCUS,
  FINE,
);
export const STEP_BOX = 'inline-flex shrink-0 items-center rounded-lg border border-field bg-surface';

// Tinut apasat, butonul repeta. `step` intoarce false cand nu mai are ce schimba (a ajuns la limita).
export function useHoldRepeat(step: () => boolean) {
  const latest = useRef(step);
  latest.current = step;
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const held = useRef(false);
  const stop = () => clearTimeout(timer.current);
  useEffect(() => () => clearTimeout(timer.current), []);
  return {
    onPointerDown: (e: PointerEvent) => {
      if (e.button !== 0) return;
      held.current = false;
      stop();
      const again = () => {
        held.current = true;
        if (latest.current()) timer.current = setTimeout(again, 90);
      };
      timer.current = setTimeout(again, 450);
    },
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    // apasarea lunga ar deschide meniul telefonului
    onContextMenu: (e: MouseEvent) => e.preventDefault(),
    // clicul de la capatul unei tineri nu mai adauga un pas; tastatura (detail 0) face mereu pasul
    onClick: (e: MouseEvent) => {
      stop();
      const repeated = held.current && e.detail !== 0;
      held.current = false;
      if (!repeated) latest.current();
    },
  };
}

export function Stepper({
  label,
  value,
  onDelta,
  canDec,
  canInc,
  decLabel,
  incLabel,
  className,
}: {
  label: string;
  value: number;
  onDelta: (delta: 1 | -1) => void;
  canDec: boolean;
  canInc: boolean;
  decLabel: string;
  incLabel: string;
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={cn('flex min-h-11 flex-wrap items-center justify-between gap-x-1.5 gap-y-1 lg:[@media(pointer:fine)]:min-h-9', className)}>
      {/* un nume lung se rupe pe doua randuri; butoanele raman langa el */}
      <span aria-hidden className="min-w-min flex-1 text-sm font-medium leading-tight">
        {label}
      </span>
      <span className={STEP_BOX}>
        <button type="button" onClick={() => onDelta(-1)} disabled={!canDec} aria-label={decLabel} className={STEP_BUTTON}>
          <Minus aria-hidden className="h-4 w-4" />
        </button>
        <span aria-live="polite" className="min-w-6 text-center text-base font-semibold tabular-nums">
          {value}
        </span>
        <button type="button" onClick={() => onDelta(1)} disabled={!canInc} aria-label={incLabel} className={STEP_BUTTON}>
          <Plus aria-hidden className="h-4 w-4" />
        </button>
      </span>
    </div>
  );
}

// Grup de alegeri: titlul lui se vede, iar cititorul de ecran il spune inaintea butoanelor.
export function ChoiceGroup({
  label,
  columns,
  children,
  note,
  className,
}: {
  label: string;
  columns: string;
  children: ReactNode;
  note?: ReactNode;
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={className}>
      <span aria-hidden className="mb-1.5 block text-sm font-medium">
        {label}
      </span>
      <div className={cn('grid gap-2', columns)}>{children}</div>
      {note}
    </div>
  );
}

// O alegere cu poza. `flat` = poza langa cuvant (alegerile cu doua variante).
export function ChoiceTile({
  picture,
  label,
  selected,
  onSelect,
  flat = false,
}: {
  picture?: ReactNode;
  label: string;
  selected: boolean;
  onSelect: () => void;
  flat?: boolean;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        'relative flex min-h-11 touch-manipulation items-center rounded-lg border text-sm leading-tight transition-colors focus-visible:ring-offset-1',
        flat ? 'gap-2 px-2 py-1.5 text-left lg:[@media(pointer:fine)]:min-h-9 lg:[@media(pointer:fine)]:py-[3px]' : 'flex-col justify-start gap-1 px-1.5 pb-1.5 pt-2 text-center',
        selected
          ? 'border-walnut bg-walnut-soft font-semibold text-walnut-deep shadow-[inset_0_0_0_1px_hsl(var(--walnut))]'
          : 'border-border-2 bg-surface text-foreground hover:border-walnut/60 hover:bg-surface-2',
        FOCUS,
      )}
    >
      {picture && (
        <span aria-hidden className={cn('block shrink-0', flat ? 'h-8 w-9 lg:[@media(pointer:fine)]:h-7 lg:[@media(pointer:fine)]:w-8' : 'h-11 w-full lg:[@media(pointer:fine)]:h-9', '[&_svg]:mx-auto [&_svg]:h-full [&_svg]:w-auto')}>
          {picture}
        </span>
      )}
      <span>{label}</span>
      {selected && <ChosenMark />}
    </button>
  );
}

// semnul alegerii: nu doar culoare
export function ChosenMark() {
  return (
    <span aria-hidden className="absolute -right-1 -top-1 grid h-5 w-5 place-items-center rounded-full bg-walnut text-on-walnut shadow-sm">
      <Check className="h-3 w-3" strokeWidth={3} />
    </span>
  );
}

export function SmallNote({ children, className, testId }: { children: ReactNode; className?: string; testId?: string }) {
  return (
    <p data-testid={testId} className={cn('text-xs leading-relaxed text-muted-foreground', className)}>
      {children}
    </p>
  );
}

// Lista de alegeri (mobilierul fara compartimente): selectul telefonului, inalt cat un deget.
export function SelectField({ label, value, options, onChange }: {
  label: string;
  value: string;
  options: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <label className="grid gap-1 text-sm font-semibold">
      {label}
      <Select className="h-12 font-normal sm:h-11" value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
    </label>
  );
}

export function ToggleField({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className={cn('flex min-h-12 cursor-pointer touch-manipulation items-center gap-3 rounded-lg border px-3 py-2 text-sm font-medium transition-colors focus-within:ring-2 focus-within:ring-walnut', checked ? 'border-walnut bg-walnut-soft text-walnut-deep' : 'border-border-2 bg-surface hover:border-walnut/60')}>
      <input type="checkbox" className="h-5 w-5 shrink-0 accent-walnut focus-visible:outline-none" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

export function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (color: string) => void }) {
  return (
    <label className="flex min-h-12 cursor-pointer items-center justify-between gap-3 text-sm font-semibold">
      {label}
      <input type="color" className="h-11 w-20 shrink-0 cursor-pointer rounded-md border border-field bg-surface p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut" value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}
