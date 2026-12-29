'use client';

import { BUDGET_SLIDER_STEP_RON, budgetSliderBounds, isBudgetBelowEstimate } from '@marketplace/shared';
import { AlertTriangle } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { formatLei } from '@/lib/money';
import { cn } from '@/lib/utils';
import { useDirectCompany } from './wizard-frame';

// Glisorul de buget (b11, PO 2026-11-13). Clientul ALEGE o suma sau "Prefer sa nu spun":
// glisorul porneste fara cursor si fara suma pusa din oficiu. Coboara pana la o treime din
// estimarea din raspunsuri (cu nota cand suma e sub estimare) si urca pana la plafonul ei;
// fara estimare (modul "Am nevoie de ajutor") are o scara fixa. Treapta se deriva din suma
// in pasul parinte (doar pentru punctaj) — pe ecran nu mai apar trepte.

// Cursorul de 28px pe un rand de 44px (regulile generale din globals.css au unul de 14px, bun la mouse).
// `!`: selectorul general `input[type='range']::…` e mai specific decat un utilitar.
const RANGE =
  'relative z-[1] !h-11 w-full [&::-webkit-slider-runnable-track]:!h-7 [&::-webkit-slider-runnable-track]:!bg-transparent [&::-moz-range-track]:!bg-transparent [&::-moz-range-progress]:!bg-transparent ' +
  '[&::-webkit-slider-thumb]:!mt-0 [&::-webkit-slider-thumb]:!h-7 [&::-webkit-slider-thumb]:!w-7 [&::-webkit-slider-thumb]:!border-4 [&::-webkit-slider-thumb]:!shadow-md ' +
  '[&::-moz-range-thumb]:!h-7 [&::-moz-range-thumb]:!w-7 [&::-moz-range-thumb]:!border-4 [&::-moz-range-thumb]:!shadow-md';

export function BudgetSlider({
  valueRon,
  undisclosed,
  estimate,
  onChooseRon,
  onUndisclosed,
  error,
}: {
  // suma aleasa; null = nealeasa (sau "Prefer sa nu spun")
  valueRon: number | null;
  undisclosed: boolean;
  // estimarea din raspunsuri; null = fara estimare (scara fixa)
  estimate: { minRon: number; maxRon: number } | null;
  onChooseRon: (ron: number) => void;
  onUndisclosed: (checked: boolean) => void;
  error?: string;
}) {
  const t = useTranslations('Requests');
  const tb = useTranslations('Configurator.budget');
  const td = useTranslations('Configurator.direct.texts');
  const direct = useDirectCompany();
  const locale = useLocale();
  const lei = (n: number) => formatLei(n, locale);
  const hasEstimate = !!estimate && estimate.minRon > 0;
  const { minRon, maxRon } = budgetSliderBounds(hasEstimate ? estimate : null);
  const chosen = !undisclosed && typeof valueRon === 'number';
  // pozitia de repaus a cursorului ascuns: mijlocul scarii (nu e o valoare aleasa)
  const restRon = Math.round((minRon + maxRon) / 2 / BUDGET_SLIDER_STEP_RON) * BUDGET_SLIDER_STEP_RON;
  const sliderValue = chosen ? Math.min(Math.max(valueRon, minRon), maxRon) : restRon;
  const below = chosen && hasEstimate && isBudgetBelowEstimate(valueRon, estimate.minRon);
  // reperul estimarii pe scara (procent din latime): de la minimul la maximul ei
  const pct = (ron: number) => Math.min(100, Math.max(0, ((ron - minRon) / (maxRon - minRon)) * 100));
  const estimatePct = hasEstimate ? pct(estimate.minRon) : null;

  return (
    <div className="flex flex-col gap-4">
      {/* estimarea sta singura, ca un rand dintr-un deviz: suma, apoi ce inseamna ea */}
      {hasEstimate && (
        <div className="rounded-lg bg-surface-2 p-4 shadow-well sm:p-5">
          <p className="text-ui text-ink-2">{tb('estimateTitle')}</p>
          <p className="mt-0.5 text-2xl font-semibold tracking-tight tabular-nums">
            {tb('estimateRange', { min: estimate.minRon, max: estimate.maxRon })}
          </p>
          <p className="mt-1.5 max-w-prose text-ui text-muted-foreground">{tb('estimateNote')}</p>
        </div>
      )}

      <div className={cn('flex flex-col', undisclosed && 'opacity-40')}>
        <p className="max-w-prose text-sm text-muted-foreground">{direct ? td('budgetHint', { company: direct }) : t('budgetNoEstimateHint')}</p>
        <span
          className={cn('mt-3 text-3xl font-semibold leading-9 tracking-tight tabular-nums', !chosen && 'text-muted-foreground')}
          data-testid="budget-value"
        >
          {chosen ? lei(valueRon) : t('budgetChoose')}
        </span>
        <div className="relative mt-1 flex h-11 items-center">
          {/* scara si portiunea estimarii, desenate sub cursor (marginile = jumatate de cursor) */}
          <span aria-hidden className="absolute inset-x-3.5 h-1.5 rounded-full bg-border-2">
            {estimatePct !== null && (
              <span
                className="absolute inset-y-0 rounded-full bg-brass"
                style={{ left: `${estimatePct}%`, right: `${100 - pct(estimate!.maxRon)}%` }}
              />
            )}
          </span>
          <input
            type="range"
            min={minRon}
            max={maxRon}
            step={BUDGET_SLIDER_STEP_RON}
            value={sliderValue}
            disabled={undisclosed}
            data-unset={chosen ? undefined : 'true'}
            onChange={(e) => onChooseRon(Number(e.target.value))}
            // un clic chiar pe pozitia de repaus nu schimba valoarea (fara onChange): tot alegere
            onPointerUp={(e) => {
              if (!chosen && !undisclosed) onChooseRon(Number(e.currentTarget.value));
            }}
            className={cn(
              RANGE,
              // fara alegere: fara cursor vizibil
              !chosen && '[&::-moz-range-thumb]:opacity-0 [&::-webkit-slider-thumb]:opacity-0',
            )}
            aria-label={t('field.budgetRange')}
            aria-valuetext={chosen ? lei(valueRon) : t('budgetChoose')}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'budget-error' : below ? 'budget-below-note' : undefined}
          />
        </div>
        {/* Reperul estimarii sta la ~25% din scara (plafonul = 3 x minimul), adica aproape de
            eticheta minimului. Pe telefon (rand de 246–340 px la ecrane de 320–414 px) cele doua
            se suprapuneau, asa ca sub `sm` reperul are randul lui, sub capete; de la `sm` in sus
            randul are peste 530 px si ramane pe o singura linie, ca inainte. Un singur element,
            doar asezarea difera. */}
        <div className="relative grid grid-cols-2 gap-y-1 text-xs tabular-nums text-muted-foreground sm:flex sm:justify-between">
          <span>{lei(minRon)}</span>
          {estimatePct !== null && estimatePct > 12 && estimatePct < 88 && (
            <span
              className="relative col-span-2 row-start-2 w-max -translate-x-1/2 whitespace-nowrap font-medium text-foreground sm:absolute"
              style={{ left: `${estimatePct}%` }}
            >
              {t('budgetEstimateMark', { amount: lei(estimate!.minRon) })}
            </span>
          )}
          <span className="justify-self-end">{lei(maxRon)}</span>
        </div>
      </div>

      {below && (
        <p
          id="budget-below-note"
          role="status"
          className="flex items-start gap-2.5 rounded-lg bg-amber-soft px-4 py-3 text-sm text-ink-2"
        >
          <AlertTriangle aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-brass-ink" />
          <span>{direct ? td('budgetBelow') : t('budgetBelowEstimateNote')}</span>
        </p>
      )}

      <label className="flex min-h-11 cursor-pointer items-center gap-3 self-start pr-2 text-sm font-medium">
        <input
          type="checkbox"
          className="h-5 w-5 accent-walnut"
          checked={undisclosed}
          onChange={(e) => onUndisclosed(e.target.checked)}
        />
        {t('budget.UNDISCLOSED')}
      </label>

      {error && (
        <p id="budget-error" role="alert" data-field-error="" className="text-sm font-medium text-crimson">
          {error}
        </p>
      )}
    </div>
  );
}
