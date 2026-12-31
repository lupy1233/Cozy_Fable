'use client';

import { Check, Lock, LockOpen, Minus, Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useId, type ReactNode } from 'react';
import { Input } from '@/components/ui/input';
import { formatDecimal } from '@/lib/decimal';
import { cn } from '@/lib/utils';
import { STEP_BOX, STEP_BUTTON, useHoldRepeat } from './editor-controls';
import { useDimensionField } from './use-dimension-field';

// Etapa 8 (41.4): O SINGURA componenta de dimensiune pentru piesele 3D (dulap, mobilier,
// catalog): eticheta + limitele spuse in cuvinte, numarul mare intre minus si plus (se si scrie,
// in cm, cu virgula), glisor de tinut cu degetul si mesajele de corectare din b7
// (useDimensionField). 3D-ul ramane mereu in cm (D2b).

type DimensionField = ReturnType<typeof useDimensionField>;

// Cursorul de 28 px pe un rand de 44 px, ca la buget (regulile generale din globals.css au unul de
// 14 px, bun la mouse). `!`: selectorul general `input[type='range']::…` e mai specific decat un utilitar.
const RANGE =
  '!h-11 w-full touch-pan-y [&::-webkit-slider-thumb]:!-mt-3 [&::-webkit-slider-thumb]:!h-7 [&::-webkit-slider-thumb]:!w-7 [&::-webkit-slider-thumb]:!border-4 [&::-webkit-slider-thumb]:!shadow-md ' +
  '[&::-moz-range-thumb]:!h-7 [&::-moz-range-thumb]:!w-7 [&::-moz-range-thumb]:!border-4 [&::-moz-range-thumb]:!shadow-md lg:[@media(pointer:fine)]:!h-6';

// numarul cu "cm" langa el
export function DimensionInputRow({ field, id, label }: { field: DimensionField; id?: string; label?: string }) {
  return (
    <div className="relative w-20 shrink-0 max-[359px]:w-16">
      <Input
        {...field.inputProps}
        id={id}
        // dat cand campul nu are <label> legat (numele accesibil)
        aria-label={label}
        className={cn(
          'h-11 border-0 bg-transparent px-0 pr-7 text-right text-lg font-semibold tabular-nums shadow-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-walnut lg:[@media(pointer:fine)]:h-9',
          field.error && 'text-crimson',
        )}
      />
      <span className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">cm</span>
    </div>
  );
}

// eroarea (role=alert) + nota de corectare (role=status, montata mereu, legata de camp)
export function DimensionFieldMessages({ field, className }: { field: DimensionField; className?: string }) {
  return (
    <>
      {field.error && (
        <p role="alert" className={cn('text-xs text-crimson', className)}>
          {field.error}
        </p>
      )}
      <p
        id={field.noteId}
        role="status"
        aria-live="polite"
        className={field.note ? cn('text-xs text-muted-foreground', className) : 'sr-only'}
      >
        {field.note}
      </p>
    </>
  );
}

const cmExact = (m: number) => Math.round(m * 1000) / 10;

// Un centimetru in plus sau in minus; din 45,5 trece intai la numarul intreg vecin.
export function stepCm(valueCm: number, delta: 1 | -1, minCm: number, maxCm: number): number {
  const next = delta > 0 ? Math.floor(valueCm + 1 + 1e-6) : Math.ceil(valueCm - 1 - 1e-6);
  return Math.min(maxCm, Math.max(minCm, next));
}

function SizeRow({
  label,
  id,
  valueCm,
  minCm,
  maxCm,
  onValueCm,
  onActive,
  slider,
  after,
  tight = false,
}: {
  label: string;
  id?: string;
  valueCm: number;
  minCm: number;
  maxCm: number;
  onValueCm: (valueCm: number) => void;
  // omul lucreaza acum la dimensiunea asta (linia ei iese in fata pe model)
  onActive?: () => void;
  slider?: { min: number; max: number; value: number };
  after?: ReactNode;
  // coloana ingusta: numele pe randul lui, apoi numarul cu bifa langa el
  tight?: boolean;
}) {
  const t = useTranslations('Configurator.config3d');
  const locale = useLocale();
  const autoId = useId();
  const inputId = id ?? autoId;
  const field = useDimensionField({ valueCm, minCm, maxCm, onValueCm });
  const step = (delta: 1 | -1) => () => {
    const next = stepCm(valueCm, delta, minCm, maxCm);
    if (next === valueCm) return false;
    field.reset();
    onValueCm(next);
    return true;
  };
  const less = useHoldRepeat(step(-1));
  const more = useHoldRepeat(step(1));
  const num = (v: number) => formatDecimal(v, locale, 1);
  return (
    <div className="flex flex-wrap items-center gap-x-2" onFocusCapture={onActive} onPointerDownCapture={onActive}>
      <div className={cn('py-0.5', tight ? 'flex basis-full flex-wrap items-baseline justify-between gap-x-2' : 'min-w-[6.25rem] flex-1')}>
        <label htmlFor={inputId} className="block text-sm font-semibold leading-tight">
          {label}
        </label>
        <span className="text-xs text-muted-foreground">{t('dimRange', { min: num(minCm), max: num(maxCm) })}</span>
      </div>
      <div className={cn(STEP_BOX, field.error && 'border-crimson')}>
        <button type="button" {...less} disabled={valueCm <= minCm} aria-label={t('dimLess', { name: label })} className={STEP_BUTTON}>
          <Minus aria-hidden className="h-4 w-4" />
        </button>
        <DimensionInputRow field={field} id={inputId} />
        <button type="button" {...more} disabled={valueCm >= maxCm} aria-label={t('dimMore', { name: label })} className={STEP_BUTTON}>
          <Plus aria-hidden className="h-4 w-4" />
        </button>
      </div>
      {slider && (
        <input
          type="range"
          min={slider.min}
          max={slider.max}
          step={1}
          value={slider.value}
          onChange={(e) => {
            field.reset();
            onValueCm(Number(e.target.value));
          }}
          className={RANGE}
          aria-label={label}
        />
      )}
      {tight && after}
      <DimensionFieldMessages field={field} className="basis-full pb-1" />
      {!tight && after}
    </div>
  );
}

export function PieceDimensionControl({
  label,
  minM,
  maxM,
  valueM,
  onValueM,
  id,
  onActive,
}: {
  label: string;
  minM: number;
  maxM: number;
  valueM: number;
  onValueM: (valueM: number) => void;
  id?: string;
  onActive?: () => void;
}) {
  return (
    <SizeRow
      label={label}
      id={id}
      valueCm={cmExact(valueM)}
      minCm={cmExact(minM)}
      maxCm={cmExact(maxM)}
      onValueCm={(v) => onValueM(v / 100)}
      onActive={onActive}
      slider={{ min: Math.round(minM * 100), max: Math.round(maxM * 100), value: Math.round(valueM * 100) }}
    />
  );
}

// Dimensiune cu lacat (R5.3): valoarea afisata e cea REZOLVATA (dupa clamp); cine o scrie o si
// pastreaza, iar bifa o elibereaza (spatiul se imparte egal intre cele fara lacat).
export function LockableSize({
  label,
  valueCm,
  locked,
  onValueCm,
  onToggleLock,
  minCm,
  maxCm,
  tight = false,
}: {
  label: string;
  valueCm: number;
  locked: boolean;
  onValueCm: (v: number) => void;
  onToggleLock: () => void;
  minCm: number;
  maxCm: number;
  tight?: boolean;
}) {
  const t = useTranslations('Configurator.config3d');
  return (
    <SizeRow
      tight={tight}
      label={label}
      valueCm={valueCm}
      minCm={minCm}
      maxCm={maxCm}
      onValueCm={onValueCm}
      after={
        <button
          type="button"
          aria-pressed={locked}
          aria-label={`${t('keepSize')}: ${label}`}
          onClick={onToggleLock}
          className={cn(
            'flex min-h-11 touch-manipulation items-center gap-2 rounded-md text-left text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut lg:[@media(pointer:fine)]:min-h-8',
            tight ? 'min-w-0 flex-1 text-xs leading-tight' : 'basis-full text-sm',
          )}
        >
          <span
            aria-hidden
            className={cn(
              'grid h-5 w-5 shrink-0 place-items-center rounded border',
              locked ? 'border-walnut bg-walnut text-on-walnut' : 'border-field bg-surface',
            )}
          >
            {locked && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
          </span>
          {t('keepSize')}
          {!tight && (locked ? <Lock aria-hidden className="h-3.5 w-3.5 text-walnut" /> : <LockOpen aria-hidden className="h-3.5 w-3.5 text-muted-foreground" />)}
        </button>
      }
    />
  );
}
