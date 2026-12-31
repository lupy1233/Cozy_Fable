'use client';
import type { CSSProperties, ReactNode } from 'react';
import { cn } from '@/lib/utils';

// StepRail — drumul unui formular: o bara pe pas (salvie = facut, nuc = acum, gri = urmeaza), cuvintele in cerneala.
// Pe telefon: un rand de 44px cu barele sus si, dedesubt, „Faza 3 din 6  Detalii camere”; numele tuturor pasilor de la 640px.
// Pasii facuti devin butoane daca primeste `onSelect`. Nu e `progressbar`: e o lista cu pasul curent marcat.
export type StepState = 'done' | 'now' | 'next';
export interface RailStep {
  key: string;
  label: string;
  state: StepState;
}

const BAR: Record<StepState, string> = { done: 'bg-sage', now: 'bg-walnut', next: 'bg-border-2' };
// barele raman pe o linie si cand numele unui pas trece pe al doilea rand: cuvintele cresc in jos, nu in jurul mijlocului
const ROW = 'flex min-h-11 flex-col gap-2 pt-1.5 sm:pt-[7px]';
const WORDS: Record<StepState, string> = {
  done: 'text-ink-2',
  now: 'font-semibold text-foreground',
  next: 'text-muted-foreground',
};

export interface StepRailProps {
  /** numele listei pentru cititoarele de ecran */
  label: string;
  steps: readonly RailStep[];
  onSelect?: (index: number) => void;
  /** numele butonului unui pas facut, ex. „Înapoi la Camere” */
  selectLabel?: (label: string) => string;
  /** randul de pe telefon, inaintea numelui pasului curent, ex. „Faza 3 din 6” */
  position?: ReactNode;
  /** pe telefon fara cardul din jur (doar randul de 44px). De la 640px nu schimba nimic. */
  compact?: boolean;
  className?: string;
}

export function StepRail({ label, steps, onSelect, selectLabel, position, compact = false, className }: StepRailProps) {
  const current = steps.find((s) => s.state === 'now') ?? steps[steps.length - 1];
  return (
    <div
      className={cn(
        'rounded-xl border border-border bg-surface px-4 py-2 shadow-sm sm:px-5',
        compact && 'max-sm:rounded-none max-sm:border-0 max-sm:bg-transparent max-sm:p-0 max-sm:shadow-none',
        className,
      )}
    >
      <div className="relative">
        <ol
          aria-label={label}
          // toti pasii pe un singur rand, oricat de lat e ecranul: pe doua randuri, pasul 6 pare un drum separat
          style={{ '--steps': steps.length } as CSSProperties}
          className="grid auto-cols-fr grid-flow-col gap-1.5 sm:auto-cols-auto sm:grid-flow-row sm:grid-cols-[repeat(var(--steps),minmax(0,1fr))] sm:gap-3"
        >
          {steps.map((step, i) => {
            const content = (
              <>
                <span aria-hidden className={cn('h-1 rounded-full', BAR[step.state])} />
                <span className={cn('hidden items-baseline gap-1.5 text-ui sm:flex', WORDS[step.state])}>
                  <span className="text-xs tabular-nums">{i + 1}</span>
                  <span data-step-words="">{step.label}</span>
                </span>
                <span className="sr-only sm:hidden">{step.label}</span>
              </>
            );
            return (
              <li key={step.key} aria-current={step.state === 'now' ? 'step' : undefined} className="flex min-w-0 flex-col">
                {step.state === 'done' && onSelect ? (
                  <button
                    type="button"
                    onClick={() => onSelect(i)}
                    aria-label={selectLabel ? selectLabel(step.label) : step.label}
                    className={cn(
                      ROW,
                      'rounded-sm text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut hover:[&_[data-step-words]]:underline [&_[data-step-words]]:underline-offset-2',
                    )}
                  >
                    {content}
                  </button>
                ) : (
                  <span className={ROW}>{content}</span>
                )}
              </li>
            );
          })}
        </ol>
        {current && (
          // peste partea de jos a aceluiasi rand de 44px: atingerile trec la pasul de dedesubt
          <p className="pointer-events-none absolute inset-x-0 bottom-0.5 flex items-baseline gap-2 sm:hidden">
            {position && <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{position}</span>}
            <span className="min-w-0 truncate text-sm font-semibold">{current.label}</span>
          </p>
        )}
      </div>
    </div>
  );
}
