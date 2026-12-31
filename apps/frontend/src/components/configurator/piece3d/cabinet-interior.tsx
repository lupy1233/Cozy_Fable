'use client';

import type { Piece3dSlideDirection } from '@marketplace/shared';
import { COLUMN_W_MIN, DRAWER_FRONT_H_MAX, ZONE_H_MIN } from '@marketplace/shared';
import { CopyCheck, DoorClosed, DoorOpen, MousePointerClick, Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { formatDimensions } from '@/lib/dimension-format';
import { cn } from '@/lib/utils';
import { cmExact, fillKey, type CabinetFacts } from './cabinet-facts';
import { LockableSize } from './dimension-control';
import { ChoiceGroup, ChoiceTile, SmallNote, Stepper } from './editor-controls';
import { finishSpecForConfig } from './finishes';
import { FrontDrawing } from './front-drawing';
import type { CabinetEditor } from './use-cabinet-editor';
import { FillPicture, StylePicture, TypePicture } from './zone-picture';
import { slideKey, zoneKey, type ZoneRef } from './zone-ref';

// "Interior": alegi un compartiment (pe model sau din desenul piesei) si ce pui in el.

const QUIET =
  'inline-flex min-h-11 touch-manipulation items-center gap-1.5 rounded-md text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut lg:[@media(pointer:fine)]:min-h-9';

// sub usile glisante se deschide foaia coloanei, altfel frontul compartimentului
const isOpen = (editor: CabinetEditor, ref: ZoneRef) =>
  editor.openZones.has(zoneKey(ref.col, ref.zone)) ||
  (editor.config.doorMode === 'SLIDING' && editor.openZones.has(slideKey(ref.col)));
const canOpen = (editor: CabinetEditor, ref: ZoneRef) =>
  editor.config.doorMode === 'SLIDING' || editor.config.columns[ref.col]?.zones[ref.zone]?.type !== 'OPEN';

// loc pentru coloane si nume, langa desen
const SIDE = 131;

// Desenul din fata, cu numarul de coloane si numele compartimentului ales langa el.
export function PartChooser({ editor, facts, width, narrow, onPick }: { editor: CabinetEditor; facts: CabinetFacts; width: number; narrow: boolean; onPick: (ref: ZoneRef) => void }) {
  const t = useTranslations('Configurator.config3d');
  const locale = useLocale();
  const { piece, rules, config, layout, activeZone } = editor;
  const desk = piece === 'DESK';
  const nameOf = (ref: ZoneRef) => `${facts.zoneName(ref)}: ${facts.zoneContent(ref)}`;
  const chosen = activeZone ? facts.zoneFacts(activeZone) : null;
  const size = chosen?.resolved && chosen.columnWidth !== null
    ? formatDimensions([chosen.columnWidth, chosen.resolved.height], { unit: 'cm', locale })
    : null;
  // telefon: desenul, numele si primul rand de poze incap deasupra barei cu butoane (393x659)
  const height = narrow ? 112 : 116, min = narrow ? 44 : 30;
  // desenul lasa loc in dreapta pentru nume cand piesa nu e lata; una lata ia tot randul
  const beside = width - SIDE;
  const fits = config.columns.length * (min + 3) + 8 <= beside && (config.widthM / config.heightM) * height <= width * 0.72;
  return (
    <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
      {layout && (
        <FrontDrawing
          kind={piece}
          config={config}
          layout={layout}
          selected={activeZone}
          onSelect={onPick}
          nameOf={nameOf}
          label={t('frontDrawing')}
          maxWidth={fits ? beside : width}
          height={height}
          min={min}
        />
      )}
      {/* langa desen: unul sub altul; sub un desen lat: alaturi, ca sa nu creasca pagina */}
      <div className={cn('flex min-w-[7.5rem] flex-1 gap-x-4 gap-y-1', fits ? 'flex-col' : 'basis-full items-start [&>*]:min-w-0 [&>*]:flex-1')}>
        {rules.maxColumns > 1 && (
          <div className="flex flex-col gap-1">
            <Stepper
              label={t(desk ? 'pedestals' : 'columns')}
              value={config.columns.length}
              onDelta={(d) => editor.setColumns(config.columns.length + d)}
              canDec={facts.canRemoveColumn}
              canInc={facts.canAddColumn}
              decLabel={t('fewer')}
              incLabel={t('more')}
            />
            {/* b7: motivul butoanelor dezactivate, sub ele */}
            {facts.columnLimitLines.map((line) => (
              <SmallNote key={line} testId="column-limit-reason">{line}</SmallNote>
            ))}
          </div>
        )}
        {config.columns.length > 0 && (
          <div className="flex flex-col">
            <p className="pt-0.5 text-sm leading-snug">
              <span className={chosen ? 'font-semibold text-walnut-deep' : 'text-muted-foreground'}>{chosen ? facts.zoneName(chosen.ref) : t('nothingChosen')}</span>
              {size && <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground"> {size}</span>}
            </p>
            {/* pe lat, deschiderea sta langa model; pe telefon, in panou, langa ce s-a ales */}
            {!narrow && <OpenFront editor={editor} />}
          </div>
        )}
      </div>
    </div>
  );
}

// Deschide usa sau sertarele compartimentului ales, ca sa se vada ce e inauntru.
function OpenFront({ editor }: { editor: CabinetEditor }) {
  const t = useTranslations('Configurator.config3d');
  const { activeZone, toggleZone } = editor;
  if (!activeZone || !canOpen(editor, activeZone)) return null;
  const open = isOpen(editor, activeZone);
  return (
    <button type="button" onClick={() => toggleZone(activeZone)} className={cn(QUIET, 'self-start text-left text-walnut hover:text-walnut-deep')}>
      {open ? <DoorClosed aria-hidden className="h-4 w-4 shrink-0" /> : <DoorOpen aria-hidden className="h-4 w-4 shrink-0" />}
      {t(open ? 'closeFront' : 'openFront')}
    </button>
  );
}

// `beside` = panoul are coloana lui, ingusta, langa celelalte parti; `split` = tableta: ce se pune
// in compartiment sta in dreapta, iar cate sunt si cat de mari, sub desenul din stanga
export function InteriorPanel({ editor, facts, narrow, beside = false, split = false }: { editor: CabinetEditor; facts: CabinetFacts; narrow: boolean; beside?: boolean; split?: boolean }) {
  const t = useTranslations('Configurator.config3d');
  const { piece, rules, config, activeZone, setActiveZone, updateZone, updateColumn, setZoneType, setZoneFill, addZone, removeZone, toggleZone } = editor;
  const chosen = activeZone ? facts.zoneFacts(activeZone) : null;
  if (!activeZone || !chosen) {
    return (
      <p className="flex items-start gap-2.5 self-start rounded-lg bg-surface-2 px-3 py-2.5 text-sm leading-snug text-ink-2 shadow-well">
        <MousePointerClick aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-walnut" />
        <span>{t(config.columns.length === 0 ? 'hintNoPedestals' : 'hint')}</span>
      </p>
    );
  }
  const { zone, resolved, columnWidth, types, fills, typeReasons, fillReasons, countMax, countMin } = chosen;
  const column = config.columns[activeZone.col];
  const spec = finishSpecForConfig(config);
  const handles = config.frontStyle !== 'PUSH';
  const count = zone.count ?? 1;
  const kindOfCount = zone.type === 'DRAWERS' ? 'DRAWERS' : zone.fill ?? 'SHELVES';
  // o schimbare in spatele unei usi inchise nu s-ar vedea: usa se deschide singura
  const showInside = () => { if (!isOpen(editor, activeZone) && canOpen(editor, activeZone)) toggleZone(activeZone); };
  const choices = (
    <div className={cn('flex min-w-0 flex-col gap-3', split && 'col-start-2 row-span-2 row-start-1')}>
      <div>
        <ChoiceGroup label={t('zoneTypeLabel')} columns="grid-cols-3">
          {types.map((type) => (
            <ChoiceTile
              key={type}
              label={t(`zoneTypes.${type}`)}
              picture={<TypePicture type={type} spec={spec} handles={handles} />}
              selected={zone.type === type}
              onSelect={() => setZoneType(activeZone, type)}
            />
          ))}
        </ChoiceGroup>
        <WhyMissing lines={typeReasons} />
      </div>
      {/* interiorul compartimentelor cu usa / deschise: gol, polite sau bara de haine */}
      {fills.length > 0 && (
        <div>
          <ChoiceGroup label={t('fillLabel')} columns="grid-cols-3">
            {fills.map((fill) => (
              <ChoiceTile
                key={fillKey(fill)}
                label={t(`fills.${fillKey(fill)}`)}
                picture={<FillPicture fill={fill} spec={spec} />}
                selected={zone.fill === fill}
                onSelect={() => { setZoneFill(activeZone, fill); showInside(); }}
              />
            ))}
          </ChoiceGroup>
          <WhyMissing lines={fillReasons} />
        </div>
      )}
      {/* unde incape doar una (o bara de haine), nu e nimic de ales */}
      {countMax !== undefined && (countMax > 1 || count > 1) && (
        <div>
          <Stepper
            label={t(`countOf.${kindOfCount}`)}
            value={count}
            onDelta={(d) => {
              updateZone(activeZone, { count: Math.max(1, Math.min(countMax, count + d)) });
              if (zone.type !== 'DRAWERS') showInside();
            }}
            canDec={count > countMin}
            canInc={count < countMax}
            decLabel={t('fewer')}
            incLabel={t('more')}
          />
          {/* revizuire m3: "−" dezactivat cand mai putine sertare ar avea fronturi peste 50 cm */}
          {countMin > 1 && count <= countMin && (
            <SmallNote testId="drawers-min-reason">{t('drawersMinForFront', { cm: facts.cmText(DRAWER_FRONT_H_MAX) })}</SmallNote>
          )}
        </div>
      )}
      {/* T1: directia usii glisante a coloanei: doar unde exista vecine pe ambele parti */}
      {facts.sliding && activeZone.col > 0 && activeZone.col < config.columns.length - 1 && (
        <SlideDirection value={column.slideTo ?? 'L'} spec={spec} onSelect={(slideTo) => updateColumn(activeZone.col, { slideTo })} />
      )}
      {narrow && <OpenFront editor={editor} />}
    </div>
  );
  const sizes = (
    <div className={cn('flex min-w-0 flex-col gap-3', split && 'col-start-1 row-start-2 pt-3')}>
      <div className="flex flex-col gap-1.5 border-t border-border pt-2.5">
        {/* compartimentele coloanei alese: + adauga jos, − scoate de jos */}
        <Stepper
          label={t('rowsInColumn')}
          value={column.zones.length}
          onDelta={(d) => {
            if (d === 1) return addZone(activeZone.col);
            const lowest = column.zones.length - 1;
            removeZone({ col: activeZone.col, zone: lowest });
            // cel ales ramane ales cat timp exista
            if (activeZone.zone < lowest) setActiveZone(activeZone);
          }}
          canDec={column.zones.length > 1}
          canInc={column.zones.length < rules.maxZonesPerColumn}
          decLabel={t('fewer')}
          incLabel={t('more')}
        />
        {/* marimile compartimentului / coloanei alese, cu pastrare (R5.3) */}
        {resolved && (
          <LockableSize
            tight={beside}
            label={t('rowHeight')}
            minCm={cmExact(ZONE_H_MIN)}
            maxCm={cmExact(facts.columnInnerH(activeZone.col))}
            valueCm={cmExact(resolved.height)}
            locked={zone.heightM !== undefined}
            onValueCm={(v) => updateZone(activeZone, { heightM: v / 100 })}
            onToggleLock={() => updateZone(activeZone, { heightM: zone.heightM === undefined ? resolved.height : undefined })}
          />
        )}
        {piece !== 'DESK' && columnWidth !== null && (
          <LockableSize
            tight={beside}
            label={t('columnWidth')}
            minCm={cmExact(COLUMN_W_MIN)}
            maxCm={cmExact(facts.columnWMax)}
            valueCm={cmExact(columnWidth)}
            locked={column.widthM !== undefined}
            onValueCm={(v) => updateColumn(activeZone.col, { widthM: v / 100 })}
            onToggleLock={() => updateColumn(activeZone.col, { widthM: column.widthM === undefined ? columnWidth : undefined })}
          />
        )}
        <SmallNote>{t('keepHelp')}</SmallNote>
      </div>
      {(config.columns.length > 1 || column.zones.length > 1) && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 border-t border-border pt-1">
          {config.columns.length > 1 && (
            <button type="button" onClick={() => editor.copyColumn(activeZone.col)} className={cn(QUIET, 'text-walnut hover:text-walnut-deep')}>
              <CopyCheck aria-hidden className="h-4 w-4" />
              {t(piece === 'DESK' ? 'samePedestals' : 'sameColumns')}
            </button>
          )}
          {column.zones.length > 1 && (
            <button type="button" onClick={() => removeZone(activeZone)} className={cn(QUIET, 'text-crimson hover:underline')}>
              <Trash2 aria-hidden className="h-4 w-4" />
              {t('removeZone')}
            </button>
          )}
        </div>
      )}
    </div>
  );
  return split ? <>{choices}{sizes}</> : <div className="flex flex-col gap-3">{choices}{sizes}</div>;
}

// de ce lipseste o poza din randul de deasupra
function WhyMissing({ lines }: { lines: readonly string[] }) {
  if (lines.length === 0) return null;
  return (
    <ul className="mt-1 flex flex-col gap-0.5 text-xs leading-snug text-muted-foreground" data-testid="zone-hidden-reasons">
      {lines.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
}

export function SlideDirection({ value, spec, onSelect }: { value: Piece3dSlideDirection; spec: ReturnType<typeof finishSpecForConfig>; onSelect: (value: Piece3dSlideDirection) => void }) {
  const t = useTranslations('Configurator.config3d');
  return (
    <ChoiceGroup label={t('slideDirection')} columns="grid-cols-2">
      {(['L', 'R'] as const).map((dir) => (
        <ChoiceTile
          key={dir}
          flat
          label={t(`slideDirections.${dir}`)}
          picture={<StylePicture what={dir === 'L' ? 'LEFT' : 'RIGHT'} spec={spec} />}
          selected={value === dir}
          onSelect={() => onSelect(dir)}
        />
      ))}
    </ChoiceGroup>
  );
}

