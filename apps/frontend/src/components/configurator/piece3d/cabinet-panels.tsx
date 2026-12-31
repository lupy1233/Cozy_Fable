'use client';

import { pieceHeightMinFor, type PieceConfig3d } from '@marketplace/shared';
import { RotateCcw, Undo2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { ArButton } from '@/components/production3d/ar-button';
import { cn } from '@/lib/utils';
import type { CabinetFacts } from './cabinet-facts';
import { CatalogControls } from './catalog-controls';
import { PieceDimensionControl } from './dimension-control';
import { ChoiceGroup, ChoiceTile, SmallNote } from './editor-controls';
import { FinishPicker } from './finish-picker';
import { finishSpecForConfig } from './finishes';
import { withHingedDoors } from './front-style';
import type { SizeKey } from './size-lines';
import type { CabinetEditor } from './use-cabinet-editor';
import { StylePicture } from './zone-picture';

// "Dimensiuni" si "Aspect" ale unui corp, plus randul de jos al editorului.

export function DimensionsPanel({ editor, onSize, className }: { editor: CabinetEditor; onSize?: (key: SizeKey) => void; className?: string }) {
  const t = useTranslations('Configurator.config3d');
  const { piece, rules, config, b, apply } = editor;
  return (
    <div className={cn('grid gap-x-5 gap-y-1', className)}>
      <CatalogControls kind={piece} config={config} apply={(patch) => apply({ ...b, ...patch })} />
      <PieceDimensionControl
        label={t('width')}
        minM={rules.width.min}
        maxM={rules.width.max}
        valueM={config.widthM}
        onValueM={(v) => apply({ ...b, widthM: v })}
        onActive={() => onSize?.('width')}
      />
      <PieceDimensionControl
        label={t('height')}
        minM={pieceHeightMinFor(piece)}
        maxM={rules.height.max}
        valueM={config.heightM}
        onValueM={(v) => apply({ ...b, heightM: v })}
        onActive={() => onSize?.('height')}
      />
      <PieceDimensionControl
        label={t('depth')}
        minM={rules.depth.min}
        maxM={rules.depth.max}
        valueM={config.depthM}
        onValueM={(v) => apply({ ...b, depthM: v })}
        onActive={() => onSize?.('depth')}
      />
    </div>
  );
}

export function LookPanel({ editor, facts, className }: { editor: CabinetEditor; facts: CabinetFacts; className?: string }) {
  const t = useTranslations('Configurator.config3d');
  const { rules, config, b, apply, setOpenZones } = editor;
  const { sliding, canSlide, hasFronts, hasDoors, slidingLost, msg } = facts;
  const spec = finishSpecForConfig(config);
  return (
    <div className={cn('grid gap-x-6 gap-y-3', className)}>
      <FinishPicker
        label={t('finish')}
        finish={config.finish}
        customColor={config.customColor}
        onFinish={(finish) => apply({ ...b, finish })}
        onCustomColor={(customColor) => apply({ ...b, finish: 'CUSTOM', customColor })}
      />
      <div className="flex flex-col gap-3">
        {/* d2: deschiderea se alege doar la piesele cu fronturi; e aleasa valoarea salvata */}
        {hasFronts && (
          <ChoiceGroup label={t('frontStyleLabel')} columns="grid-cols-2">
            {(['PUSH', 'HANDLE'] as const).map((style) => (
              <ChoiceTile
                key={style}
                flat
                label={t(`frontStyles.${style}`)}
                picture={<StylePicture what={style} spec={spec} />}
                selected={config.frontStyle === style}
                onSelect={() => apply({ ...b, frontStyle: style as PieceConfig3d['frontStyle'] })}
              />
            ))}
          </ChoiceGroup>
        )}
        {rules.legsOption && (
          <ChoiceGroup label={t('baseLabel')} columns="grid-cols-2">
            {(['PLINTH', 'LEGS'] as const).map((base) => (
              <ChoiceTile
                key={base}
                flat
                label={t(base === 'LEGS' ? 'baseLegs' : 'basePlinth')}
                picture={<StylePicture what={base} spec={spec} />}
                selected={(config.legs ? 'LEGS' : 'PLINTH') === base}
                onSelect={() => apply({ ...b, legs: base === 'LEGS' ? true : undefined })}
              />
            ))}
          </ChoiceGroup>
        )}
        {rules.slidingDoors && (sliding || canSlide) && (
          <ChoiceGroup label={t('doorModeLabel')} columns="grid-cols-2">
            {(['HINGED', 'SLIDING'] as const).map((mode) => (
              <ChoiceTile
                key={mode}
                flat
                label={t(`doorModes.${mode}`)}
                picture={<StylePicture what={mode} spec={spec} />}
                // D4b: "Batante" apare ales doar cand piesa are usi; apasat fara usi, le pune
                selected={mode === 'SLIDING' ? sliding : !sliding && hasDoors}
                onSelect={() => {
                  apply(mode === 'SLIDING' ? { ...b, doorMode: 'SLIDING' } : withHingedDoors(b));
                  setOpenZones(new Set());
                }}
              />
            ))}
          </ChoiceGroup>
        )}
        {/* la 1 sau 4+ coloane optiunea de glisare nu exista: explicam de ce */}
        {rules.slidingDoors && !sliding && !canSlide && !slidingLost && <SmallNote>{msg.slidingNeeds}</SmallNote>}
      </div>
    </div>
  );
}

const QUIET =
  'inline-flex min-h-11 touch-manipulation items-center gap-1.5 rounded-md text-sm font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut';

// Randul de jos: piesa in camera ta (doar pe telefoanele care pot), de la capat, campurile clasice.
export function EditorFooter({ piece, config, onReset, onUndo, onClassic }: {
  piece: CabinetEditor['piece'];
  config: PieceConfig3d;
  onReset?: () => void;
  onUndo?: (() => void) | null;
  onClassic?: () => void;
}) {
  const t = useTranslations('Configurator.config3d');
  const tAr = useTranslations('Production3d.ar');
  return (
    <div className="mt-2 flex flex-col gap-1">
      {/* apare cu o clipa mai tarziu si doar unde merge: dupa panou, ca sa nu mute nimic de sub deget */}
      <ArButton
        what={{ piece: { kind: piece, config } }}
        render={(button, text) => (
          <button {...button} className="flex min-h-12 w-full touch-manipulation items-center justify-center gap-2.5 rounded-md border border-border-2 bg-surface px-4 py-1.5 text-sm font-medium text-walnut shadow-sm hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut">
            <ArMark />
            <span className="text-left leading-tight">
              {/* dupa apasare, cat se pregateste fisierul, cuvintele sunt ale butonului comun */}
              {button['aria-busy'] ? text.label : tAr('openPiece')}
              <span className="block text-xs font-normal text-muted-foreground">{text.hint}</span>
            </span>
          </button>
        )}
      />
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        {onReset && (onUndo
          ? <Quiet onClick={onUndo} strong><Undo2 aria-hidden className="h-4 w-4" />{t('undoReset')}</Quiet>
          : <Quiet onClick={onReset}><RotateCcw aria-hidden className="h-4 w-4" />{t('reset')}</Quiet>)}
        {onClassic && <Quiet onClick={onClassic}>{t('modeFields')}</Quiet>}
      </div>
    </div>
  );
}

function Quiet({ onClick, strong = false, children }: { onClick: () => void; strong?: boolean; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className={cn(QUIET, strong && 'text-walnut hover:text-walnut-deep')}>
      {children}
    </button>
  );
}

// telefonul care se uita la o piesa: un cub in colturile unui vizor
function ArMark() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="h-6 w-6 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 7V4.5A1.5 1.5 0 0 1 4.5 3H7M17 3h2.5A1.5 1.5 0 0 1 21 4.5V7M21 17v2.5a1.5 1.5 0 0 1-1.5 1.5H17M7 21H4.5A1.5 1.5 0 0 1 3 19.5V17" />
      <path d="M12 7l4.5 2.5v5L12 17l-4.5-2.5v-5zM7.5 9.5L12 12l4.5-2.5M12 12v5" />
    </svg>
  );
}
