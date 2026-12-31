'use client';

import { PIECE3D_FINISHES, type Piece3dFinish } from '@marketplace/shared';
import { Pipette } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import { ChosenMark, SmallNote } from './editor-controls';
import { FINISH_SPECS } from './finishes';
import { useWoodSample } from './wood-sample';

// Finisajele ca mostre adevarate, cu numele mereu la vedere: lemnul are fibra de pe piesa, restul
// culoarea plina. Ultima mostra deschide orice culoare (selectorul telefonului / al browserului).

const TILE =
  'relative flex min-h-11 touch-manipulation flex-col gap-1 rounded-lg p-1 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut';
const chosenTile = 'bg-walnut-soft font-semibold text-walnut-deep shadow-[inset_0_0_0_1.5px_hsl(var(--walnut))]';
const freeTile = 'text-foreground hover:bg-surface-2';
const SWATCH = 'block h-9 w-full rounded-md lg:[@media(pointer:fine)]:h-7 shadow-[inset_0_0_0_1px_rgba(46,33,20,0.18),inset_0_10px_14px_-10px_rgba(255,255,255,0.55)]';

function Sample({ finish }: { finish: Exclude<Piece3dFinish, 'CUSTOM'> }) {
  const spec = FINISH_SPECS[finish];
  const wood = useWoodSample(spec.grain ? spec.front : null);
  return (
    <span
      aria-hidden
      className={SWATCH}
      style={{ backgroundColor: spec.front, ...(wood ? { backgroundImage: `url(${wood})`, backgroundSize: 'cover' } : {}) }}
    />
  );
}

export function FinishPicker({
  label,
  finish,
  customColor,
  onFinish,
  onCustomColor,
  defaultColor = '#b08d57',
}: {
  label: string;
  finish: Piece3dFinish;
  customColor?: string;
  onFinish: (finish: Exclude<Piece3dFinish, 'CUSTOM'>) => void;
  onCustomColor: (color: string) => void;
  // culoarea de la care porneste selectorul cand nu e aleasa inca una
  defaultColor?: string;
}) {
  const t = useTranslations('Configurator.config3d');
  const custom = finish === 'CUSTOM';
  return (
    <div role="group" aria-label={label}>
      <div className="mb-1 flex flex-wrap items-baseline gap-x-2">
        <span aria-hidden className="text-sm font-medium">{label}</span>
        <SmallNote>{t('finishNote')}</SmallNote>
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(3.6rem,1fr))] gap-1">
        {PIECE3D_FINISHES.filter((f): f is Exclude<Piece3dFinish, 'CUSTOM'> => f !== 'CUSTOM').map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={finish === f}
            title={t(`finishes.${f}`)}
            onClick={() => onFinish(f)}
            className={cn(TILE, finish === f ? chosenTile : freeTile)}
          >
            <Sample finish={f} />
            <span className="text-xs leading-tight">{t(`finishes.${f}`)}</span>
            {finish === f && <ChosenMark />}
          </button>
        ))}
        {/* T1: orice culoare; alegerea seteaza finisajul CUSTOM si pastreaza culoarea in config */}
        <label title={t('finishes.CUSTOM')} className={cn(TILE, 'cursor-pointer focus-within:ring-2 focus-within:ring-walnut', custom ? chosenTile : freeTile)}>
          <span
            aria-hidden
            className={cn(SWATCH, 'grid place-items-center')}
            style={{ background: custom && customColor ? customColor : 'conic-gradient(from 200deg, #e2662e, #d9b23c, #8a9c88, #42586c, #a26bb0, #e2662e)' }}
          >
            <span className="grid h-6 w-6 place-items-center rounded-full bg-surface/90 text-foreground">
              <Pipette className="h-3.5 w-3.5" />
            </span>
          </span>
          <span aria-hidden className="text-xs leading-tight">{t('anyColour')}</span>
          <input
            type="color"
            value={customColor ?? defaultColor}
            onChange={(e) => onCustomColor(e.target.value)}
            aria-label={t('finishes.CUSTOM')}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          />
          {custom && <ChosenMark />}
        </label>
      </div>
    </div>
  );
}
