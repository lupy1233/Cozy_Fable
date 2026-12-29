'use client';

import {
  COLUMN_W_MIN,
  ZONE_H_MIN,
  type Piece3dSlideDirection,
  type Piece3dZoneFill,
  type Piece3dZoneType,
} from '@marketplace/shared';
import { Minus, Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId } from 'react';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { useDecimalField } from '../use-decimal-field';
import { cmExact, fillKey, type CabinetFacts } from './cabinet-facts';
import { DimensionsPanel, LookPanel } from './cabinet-panels';
import { LockableSize } from './dimension-control';
import { SmallNote, Stepper } from './editor-controls';
import { ReasonList } from './editor-stage';
import { FrontDrawing } from './front-drawing';
import type { CabinetEditor } from './use-cabinet-editor';
import type { ZoneRef } from './zone-ref';

// "Campuri clasice": aceleasi date, editate prin campuri. Pentru cine le prefera si pentru
// dispozitivele fara 3D; desenul din fata arata piesa si duce la campurile compartimentului apasat.

// Numarul de sertare / polite: acelasi tipar draft, limitele se aplica DOAR la commit (blur / Enter).
function ZoneCountInput({ min = 1, max, value, onValue, label }: {
  // etapa 9 (revizuire m3): minimul de sertare cand frontul ar trece de 50 cm
  min?: number;
  max: number;
  value: number;
  onValue: (v: number) => void;
  label: string;
}) {
  // b1: numar intreg intre 1 si max; altfel ramane valoarea veche, cu mesaj
  // (nu se mai taie pe tacute la max)
  const t = useTranslations('Configurator');
  const field = useDecimalField({
    value,
    commitOn: 'blur',
    maxFractionDigits: 0,
    validate: (v) =>
      !Number.isInteger(v)
        ? t('validation.wholeNumber')
        : v < min || v > max
          ? t('validation.outOfRangeKept', { range: `${min}–${max}` })
          : null,
    onValue: (v) => {
      if (v !== undefined) onValue(v);
    },
  });
  return (
    <span className="flex flex-col">
      <Input
        {...field.inputProps}
        inputMode="numeric"
        title={label}
        aria-label={label}
        className={cn('h-12 text-right sm:h-11', field.error && 'border-crimson')}
      />
      {field.error && (
        <span role="alert" className="mt-1 text-xs text-crimson">
          {field.error}
        </span>
      )}
    </span>
  );
}

export function ClassicFields({ editor, facts, width }: { editor: CabinetEditor; facts: CabinetFacts; width: number }) {
  const t = useTranslations('Configurator');
  const { piece, rules, config, layout, updateZone, updateColumn, setZoneType, setZoneFill, addZone, removeZone } = editor;
  const id = useId();
  const zoneId = (ref: ZoneRef) => `${id}-${ref.col}-${ref.zone}`;
  return (
    <div className="flex flex-col gap-5">
      <DimensionsPanel editor={editor} className="sm:grid-cols-3" />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-6">
        {layout && config.columns.length > 0 && (
          <FrontDrawing
            className="mx-auto shrink-0 sm:mx-0"
            kind={piece}
            config={config}
            layout={layout}
            selected={editor.activeZone}
            onSelect={(ref) => {
              editor.setActiveZone(ref);
              document.getElementById(zoneId(ref))?.scrollIntoView?.({ block: 'center' });
            }}
            nameOf={(ref) => `${facts.zoneName(ref)}: ${facts.zoneContent(ref)}`}
            label={t('config3d.frontDrawing')}
            // de la tableta in sus, numarul de coloane sta langa desen
            maxWidth={width >= 560 ? width - 264 : Math.min(width || 320, 560)}
            height={168}
          />
        )}
        {/* piesele cu o singura coloana posibila (noptiera) nu afiseaza deloc controlul */}
        {rules.maxColumns > 1 && (
          <div className="sm:w-60">
            <Stepper
              label={t(piece === 'DESK' ? 'config3d.pedestals' : 'config3d.columns')}
              value={config.columns.length}
              onDelta={(d) => editor.setColumns(config.columns.length + d)}
              canDec={facts.canRemoveColumn}
              canInc={facts.canAddColumn}
              decLabel={t('config3d.fewer')}
              incLabel={t('config3d.more')}
            />
            {facts.columnLimitLines.map((line) => (
              <SmallNote key={line} testId="column-limit-reason">{line}</SmallNote>
            ))}
          </div>
        )}
      </div>
      <LookPanel editor={editor} facts={facts} className="sm:grid-cols-2" />
      <ReasonList lines={facts.cleanupLines} className={facts.cleanupLines.length > 0 ? 'text-foreground' : 'sr-only'} />
      <div className="grid gap-3 md:grid-cols-2">
        {config.columns.map((column, ci) => (
          <div key={ci} className="flex min-w-0 flex-col gap-3 rounded-lg bg-surface-2 p-3 shadow-well">
            <h3 className="heading-card">{facts.columnName(ci)}</h3>
            {piece !== 'DESK' && layout?.[ci] && (
              <LockableSize
                label={t('config3d.columnWidth')}
                minCm={cmExact(COLUMN_W_MIN)}
                maxCm={cmExact(facts.columnWMax)}
                valueCm={cmExact(layout[ci].width)}
                locked={column.widthM !== undefined}
                onValueCm={(v) => updateColumn(ci, { widthM: v / 100 })}
                onToggleLock={() => updateColumn(ci, { widthM: column.widthM === undefined ? layout[ci].width : undefined })}
              />
            )}
            {/* T1: directia usii glisante: doar coloanele cu vecine pe ambele parti */}
            {facts.sliding && ci > 0 && ci < config.columns.length - 1 && (
              <label className="grid gap-1 text-sm font-medium">
                {t('config3d.slideDirection')}
                <Select className="h-12 sm:h-11" value={column.slideTo ?? 'L'} onChange={(e) => updateColumn(ci, { slideTo: e.target.value as Piece3dSlideDirection })}>
                  {(['L', 'R'] as const).map((dir) => (
                    <option key={dir} value={dir}>{t(`config3d.slideDirections.${dir}`)}</option>
                  ))}
                </Select>
              </label>
            )}
            {column.zones.map((zone, zi) => {
              const ref = { col: ci, zone: zi };
              const own = facts.zoneFacts(ref);
              if (!own) return null;
              const { resolved, types, fills, countMax, countMin } = own;
              return (
                <div key={zi} id={zoneId(ref)} className="flex scroll-mt-24 flex-col gap-2 border-t border-border pt-3">
                  <div className="flex min-h-11 items-center justify-between gap-2">
                    <span className="text-sm font-semibold">{t('config3d.zoneOf', { n: zi + 1, total: column.zones.length })}</span>
                    <button
                      type="button"
                      onClick={() => removeZone(ref)}
                      disabled={column.zones.length <= 1}
                      aria-label={t('config3d.removeZone')}
                      title={t('config3d.removeZone')}
                      className="grid h-11 w-11 shrink-0 touch-manipulation place-items-center rounded-md text-crimson hover:bg-crimson/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut disabled:opacity-30"
                    >
                      <Minus aria-hidden className="h-4 w-4" />
                    </button>
                  </div>
                  <div className={cn('grid gap-2', countMax === undefined ? 'grid-cols-2' : zone.type === 'DRAWERS' ? 'grid-cols-[minmax(0,1fr)_4rem]' : 'grid-cols-[minmax(0,1fr)_minmax(0,1fr)_4rem]')}>
                    <Select
                      className="h-12 sm:h-11"
                      value={zone.type}
                      aria-label={t('config3d.zoneTypeLabel')}
                      onChange={(e) => setZoneType(ref, e.target.value as Piece3dZoneType)}
                    >
                      {/* optiunile indisponibile geometric se ascund (PO 2026-07-13) */}
                      {types.map((type) => (
                        <option key={type} value={type}>
                          {t(`config3d.zoneTypes.${type}`)}
                        </option>
                      ))}
                    </Select>
                    {zone.type !== 'DRAWERS' && (
                      <Select
                        className="h-12 sm:h-11"
                        value={fillKey(zone.fill)}
                        aria-label={t('config3d.fillLabel')}
                        onChange={(e) => setZoneFill(ref, e.target.value === 'NONE' ? undefined : (e.target.value as Piece3dZoneFill))}
                      >
                        {fills.map((fill) => (
                          <option key={fillKey(fill)} value={fillKey(fill)}>
                            {t(`config3d.fills.${fillKey(fill)}`)}
                          </option>
                        ))}
                      </Select>
                    )}
                    {countMax !== undefined && (
                      <ZoneCountInput
                        min={zone.type === 'DRAWERS' ? Math.min(countMax, countMin) : 1}
                        max={countMax}
                        value={zone.count ?? 1}
                        label={t('config3d.countLabel')}
                        onValue={(v) => updateZone(ref, { count: v })}
                      />
                    )}
                  </div>
                  {resolved && (
                    <LockableSize
                      label={t('config3d.rowHeight')}
                      minCm={cmExact(ZONE_H_MIN)}
                      maxCm={cmExact(facts.columnInnerH(ci))}
                      valueCm={cmExact(resolved.height)}
                      locked={zone.heightM !== undefined}
                      onValueCm={(v) => updateZone(ref, { heightM: v / 100 })}
                      onToggleLock={() => updateZone(ref, { heightM: zone.heightM === undefined ? resolved.height : undefined })}
                    />
                  )}
                </div>
              );
            })}
            <button
              type="button"
              onClick={() => addZone(ci)}
              disabled={column.zones.length >= rules.maxZonesPerColumn}
              className="inline-flex min-h-11 touch-manipulation items-center gap-1.5 self-start rounded-md text-sm font-medium text-walnut underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut disabled:opacity-40"
            >
              <Plus aria-hidden className="h-4 w-4" />
              {t('config3d.addZone')}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
