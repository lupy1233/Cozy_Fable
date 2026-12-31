'use client';

import { Pause, Play } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { RoomPlan } from './room-plan';

// un desen intreg dureaza ~8,5 s; restul e timp de privit, apoi o ia de la capat
const CYCLE_MS = 13_000;

/** patratelele unei foi de matematica */
const squaredPaper =
  'bg-surface [background-image:linear-gradient(hsl(var(--border)/.75)_1px,transparent_1px),linear-gradient(90deg,hsl(var(--border)/.75)_1px,transparent_1px)] [background-position:-1px_-1px]';

// Foaia mare: planul se deseneaza singur, in bucla, peste urma lui de creion. Oprit, ramane desenul intreg (nu unul
// taiat la mijloc); la prefers-reduced-motion e intreg de la inceput si butonul nu are ce opri.
export function PlanSheet({ className, children }: { className?: string; children?: ReactNode }) {
  const t = useTranslations('SketchGuidePage');
  const [playing, setPlaying] = useState(true);
  const [cycle, setCycle] = useState(0);
  useEffect(() => {
    if (!playing || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const id = window.setInterval(() => setCycle((c) => c + 1), CYCLE_MS);
    return () => window.clearInterval(id);
  }, [playing]);

  const labels = { window: t('plan.window'), door: t('plan.door'), socket: t('plan.socket'), topView: t('plan.topView') };

  return (
    <figure className={className}>
      <div className="rounded-xl bg-surface p-2 shadow-lg sm:p-2.5">
        <div role="img" aria-label={t('sheetAlt')} className={cn('rounded-lg p-1 shadow-well [background-size:18px_18px] sm:p-3 sm:[background-size:24px_24px]', squaredPaper)}>
          <div className="relative">
            {/* urma de creion a planului intreg: foaia nu e niciodata goala, iar linia are ce urmari */}
            {playing && <RoomPlan labels={labels} className="opacity-[.16]" />}
            <RoomPlan
              key={playing ? cycle : 'still'}
              animated={playing}
              labels={labels}
              className={playing ? 'absolute inset-0' : undefined}
            />
          </div>
        </div>
      </div>
      <figcaption className="mt-3">
        <div className="flex min-h-11 items-center justify-between gap-4">
          <p className="text-sm font-semibold">{t('sheetTitle')}</p>
          <button
            type="button"
            onClick={() => setPlaying((on) => !on)}
            aria-label={t(playing ? 'pause' : 'play')}
            className="grid size-11 shrink-0 place-items-center rounded-full border border-border bg-surface text-ink-2 shadow-sheet outline-none transition-colors hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-walnut focus-visible:ring-offset-2 focus-visible:ring-offset-background motion-reduce:hidden"
          >
            {playing ? <Pause aria-hidden className="size-4" /> : <Play aria-hidden className="size-4" />}
          </button>
        </div>
        {children}
      </figcaption>
    </figure>
  );
}
