'use client';

import {
  BED_MATTRESS_SIZES, BED_STORAGES, BENCH_STYLES, TABLE_TYPES, TABLE_SEATS,
  TABLE_LENGTH_LIMITS, TABLE_ROUND_DIAMETER, PIECE3D_FINISHES, applyPieceEditRules, editPieceConfig, initialPieceConfig,
  pieceConfig3dSchema, tableDepthAfterRound, tableSeatsShortfall, type Piece3dFeature, type Piece3dKind, type PieceConfig3d,
  BED_CUSTOM_SIZE_LIMITS, BENCH_CUSTOM_HEIGHT, TABLE_CUSTOM_HEIGHT, TABLE_HEIGHT, tableOpenLengthRange,
} from '@marketplace/shared';
import { formatDecimal } from '@/lib/decimal';
import { formatDimension } from '@/lib/dimension-format';
import { isInEditSession } from '@/stores/configurator-store';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { config3dChipItems } from './config-chips';
import { EditorFooter } from './cabinet-panels';
import { CatalogControls } from './catalog-controls';
import { BackTo3d } from './back-to-3d';
import { PieceDimensionControl } from './dimension-control';
import { ColorField, SelectField, SmallNote, ToggleField } from './editor-controls';
import { isNarrow, useEditorLayout, useSteady, useStickyTop } from './editor-layout';
import { EditorPlaceholder } from './editor-placeholder';
import { EditorShell } from './editor-shell';
import { EditorStage, hasWebGl } from './editor-stage';
import { FinishPicker } from './finish-picker';
import type { SizeKey } from './size-lines';
import type { SnapshotFn } from './zone-ref';

// etapa 9 (l1-3): formele afisate (EXTENDABLE ramane valoare salvata, aratata ca dreptunghi + bifa)
const TABLE_FORMS = ['RECTANGULAR', 'ROUND'] as const;
// etapa 10: valoarea din lista de saltele pentru "Altă mărime" (nu se salveaza: se salveaza bed.customSize)
const BED_CUSTOM = 'CUSTOM';
// "Altă mărime" porneste de la 120 × 200 (DESIGN §6)
const BED_CUSTOM_START = { widthM: 1.2, lengthM: 2 } as const;
// culoarea de la care porneste "Alta culoare" la mobilier
const CUSTOM_START = '#c9aa80';

interface Props {
  piece: Piece3dKind;
  value: unknown;
  onChange: (value: PieceConfig3d) => void;
  onSnapshot?: (value: string | null) => void;
  // etapa 10: campurile noi declarate de pas; fara ele comenzile noi nu apar
  features?: readonly Piece3dFeature[];
}

const round3 = (v: number) => Math.round(v * 1000) / 1000;
const clampM = (v: number, r: { min: number; max: number }) => round3(Math.max(r.min, Math.min(r.max, v)));

// fara cheia (lipsa = comportamentul de azi), nu cu `undefined` in obiect
function without<T extends object, K extends keyof T>(obj: T, key: K): Omit<T, K> {
  const next = { ...obj };
  delete next[key];
  return next;
}

// 41.4: dimensiunile mesei / bancutei folosesc componenta unica PieceDimensionControl
// (aceeasi eticheta, acelasi "cm", aceleasi mesaje de corectare ca dulapul)
export function FurnitureControls({ piece, value, onChange, onSnapshot, features }: Props) {
  const has = (f: Piece3dFeature) => features?.includes(f) === true;
  const t = useTranslations('Configurator');
  const locale = useLocale();
  const parsed = useMemo(() => pieceConfig3dSchema(piece).safeParse(value), [piece, value]);
  const config = parsed.success ? parsed.data : null;
  const snapshot = useRef<SnapshotFn | null>(null);
  const onSnapshotReady = useSteady((fn: SnapshotFn) => { snapshot.current = fn; });
  const [webgl] = useState(() => hasWebGl());
  const [mode, setMode] = useState<'3d' | 'fields'>(webgl ? '3d' : 'fields');
  useEffect(() => { if (value == null) onChange(initialPieceConfig(piece)); }, [piece, value, onChange]);
  const rectDepth = useRef<number | undefined>(undefined);
  const wantExtendable = useRef(false);
  const wantOpenLength = useRef<number | undefined>(undefined);
  const openLengthCleared = useRef(false);
  // dimensiunea la care se lucreaza: linia ei iese in fata pe model
  const [activeSize, setActiveSize] = useState<SizeKey | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const sticky = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const { layout } = useEditorLayout(root);
  const top = useStickyTop(root);
  const [diameterNote, setDiameterNote] = useState<{ type: keyof typeof TABLE_ROUND_DIAMETER; value: number } | null>(null);
  useEffect(() => {
    if (!onSnapshot || !config || mode !== '3d') return;
    const timer = setTimeout(() => onSnapshot(snapshot.current?.() ?? null), 800);
    return () => clearTimeout(timer);
  }, [config, mode, onSnapshot]);
  // revizuire m5: ca la biblioteca si comoda TV, o ciorna cu masa in afara intervalului nou de
  // diametru se ajusteaza O DATA la redeschidere, cu motiv; la editarea unei cereri publicate
  // configuratia ramane cum a fost publicata pana cand omul schimba ceva.
  const [fixSavedConfig] = useState(() => !isInEditSession());
  const editRulesChecked = useRef(false);
  useEffect(() => {
    if (!config || editRulesChecked.current) return;
    editRulesChecked.current = true;
    if (!fixSavedConfig || piece !== 'TABLE') return;
    const ruled = applyPieceEditRules(piece, config);
    if (ruled === config) return;
    if (ruled.table?.shape === 'ROUND') setDiameterNote({ type: ruled.table.type, value: ruled.widthM });
    onChange(ruled);
  }, [config, fixSavedConfig, onChange, piece]);
  // etapa 9 (l1-3): adancimea dreptunghiulara de dinainte de trecerea la rotund
  if (config?.table && config.table.shape !== 'ROUND') rectDepth.current = config.depthM;
  // revizuire m6: bifa "Extensibilă" se tine minte la ocolul prin alt tip / rotund
  if (config?.table?.shape === 'EXTENDABLE') wantExtendable.current = true;
  // etapa 10 (revizuire m2): lungimea deschisa aleasa de om se tine minte la ocolul prin alt tip /
  // rotund / o masa mai scurta (ca bifa "Extensibilă"); se SALVEAZA doar cand masa e extensibila.
  // Dupa ce omul o scoate (debifeaza), nu mai revine.
  if (wantOpenLength.current === undefined && !openLengthCleared.current && config?.table?.openLengthM !== undefined) {
    wantOpenLength.current = config.table.openLengthM;
  }
  if (!config) return value == null ? <EditorPlaceholder /> : <p role="alert">{t('config3d.furniture.invalidSavedConfig')}</p>;
  // etapa 9 (l1): curatarea + regulile noi de editare (diametrul mesei rotunde pe tip); trecerea
  // de la rotund la dreptunghi nu mai pune tacit adancimea pe maxim; diametrul corectat are motiv
  const apply = (patch: Partial<PieceConfig3d>, opts?: { extendable?: boolean; openLength?: number | null }) => {
    if (opts?.extendable !== undefined) wantExtendable.current = opts.extendable;
    if (opts?.openLength !== undefined) {
      wantOpenLength.current = opts.openLength ?? undefined;
      openLengthCleared.current = opts.openLength === null;
    }
    let merged: PieceConfig3d = { ...config, ...patch };
    if (merged.table && config.table?.shape === 'ROUND' && merged.table.shape !== 'ROUND') {
      merged = { ...merged, depthM: tableDepthAfterRound(merged.table.type, rectDepth.current) };
    }
    let next = editPieceConfig(piece, merged);
    if (
      opts?.extendable === undefined &&
      wantExtendable.current &&
      next.table?.type === 'DINING' &&
      next.table.shape === 'RECTANGULAR'
    ) {
      next = editPieceConfig(piece, { ...next, table: { ...next.table, shape: 'EXTENDABLE' } });
    }
    // revizuire m2: lungimea deschisa tinuta minte revine (adusa in intervalul lungimii de acum)
    const rememberedOpen = wantOpenLength.current;
    if (has('TABLE_OPEN_LENGTH') && rememberedOpen !== undefined && next.table?.shape === 'EXTENDABLE') {
      next = editPieceConfig(piece, { ...next, table: { ...next.table, openLengthM: rememberedOpen } });
    }
    const clamped = next.table?.shape === 'ROUND' && Math.abs(next.widthM - merged.widthM) > 1e-6;
    setDiameterNote(clamped && next.table ? { type: next.table.type, value: next.widthM } : null);
    onChange(next);
  };
  const seatsShort = tableSeatsShortfall(config);
  const choice = (label: string, current: string, options: readonly string[], labelFor: (v: string) => string, set: (v: string) => void) =>
    <SelectField label={label} value={current} onChange={set} options={options.map((v) => ({ value: v, label: labelFor(v) }))} />;
  const toggle = (label: string, checked: boolean, set: (v: boolean) => void) => <ToggleField label={label} checked={checked} onChange={set} />;
  const bed = config.bed;
  const table = config.table;
  const bench = config.bench;
  const narrow = isNarrow(layout);
  // doua coloane de comenzi unde e loc (tableta, rama lata); notele stau pe tot randul
  const span = mode === '3d' && (layout === 'tablet' || layout === 'large') ? 'col-span-2' : undefined;
  // ce s-a ales, pe scurt: sub model cand e loc langa el, altfel dupa comenzi
  const chips = (
    <ul className={cn('flex flex-wrap gap-1.5', span)}>{config3dChipItems(t, config, piece, locale).map((chip, i) => <li key={i} className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-2.5 py-1 text-xs text-ink-2">
      {chip.swatch && <span aria-hidden className="h-3 w-3 shrink-0 rounded-full border border-border-2" style={{ backgroundColor: chip.swatch }} />}{chip.text}</li>)}</ul>
  );
  const controls = (
    <div className={cn(span ? 'grid grid-cols-2 items-start gap-x-6' : 'flex flex-col', narrow || mode === 'fields' ? 'gap-y-4' : 'gap-y-3', mode === 'fields' && 'max-w-xl')}>
        <CatalogControls kind={piece} config={config} apply={apply} features={features} onSize={setActiveSize} />
        {bed && <>
          {/* etapa 10 (BED_CUSTOM_SIZE): "Altă mărime" ca a cincea alegere, doar pe pasii care o declara;
              o marime standard sterge customSize */}
          {choice(t('flows.PIECE_BED.bedSize.title'), bed.customSize ? BED_CUSTOM : bed.mattressSize,
            has('BED_CUSTOM_SIZE') ? [...BED_MATTRESS_SIZES, BED_CUSTOM] : BED_MATTRESS_SIZES,
            (v) => (v === BED_CUSTOM ? t('config3d.furniture.customSize') : t(`flows.PIECE_BED.bedSize.options.${v}.label`)),
            (v) => apply({ bed: v === BED_CUSTOM
              ? { ...bed, customSize: bed.customSize ?? { ...BED_CUSTOM_START } }
              : { ...without(bed, 'customSize'), mattressSize: v as typeof bed.mattressSize } }))}
          {has('BED_CUSTOM_SIZE') && bed.customSize && <>
            <PieceDimensionControl label={t('config3d.furniture.mattressWidth')} valueM={bed.customSize.widthM}
              minM={BED_CUSTOM_SIZE_LIMITS.widthM.min} maxM={BED_CUSTOM_SIZE_LIMITS.widthM.max}
              onValueM={(widthM) => apply({ bed: { ...bed, customSize: { ...bed.customSize!, widthM: clampM(widthM, BED_CUSTOM_SIZE_LIMITS.widthM) } } })} />
            <PieceDimensionControl label={t('config3d.furniture.mattressLength')} valueM={bed.customSize.lengthM}
              minM={BED_CUSTOM_SIZE_LIMITS.lengthM.min} maxM={BED_CUSTOM_SIZE_LIMITS.lengthM.max}
              onValueM={(lengthM) => apply({ bed: { ...bed, customSize: { ...bed.customSize!, lengthM: clampM(lengthM, BED_CUSTOM_SIZE_LIMITS.lengthM) } } })} />
          </>}
          {choice(t('flows.PIECE_BED.storage.title'), bed.storage, BED_STORAGES, (v) => t(`flows.PIECE_BED.storage.options.${v}.label`), (v) => apply({ bed: { ...bed, storage: v as typeof bed.storage } }))}
          {toggle(t('flows.PIECE_BED.upholstered.title'), bed.upholstered, (v) => apply({ bed: { ...bed, upholstered: v } }))}
          <SmallNote className={span}>{t('config3d.furniture.beddingContext')}</SmallNote>
        </>}
        {table && <>
          {choice(t('flows.PIECE_TABLE.tableType.title'), table.type, TABLE_TYPES, (v) => t(`flows.PIECE_TABLE.tableType.options.${v}.label`), (v) => {
            // etapa 10 (revizuire m1): la schimbarea tipului, inaltimea aleasa se sterge MEREU — revine
            // cea obisnuita a tipului nou, iar bifa "Vreau altă înălțime" se debifeaza
            if (v !== table.type) apply({ table: { ...without(table, 'customHeightM'), type: v as typeof table.type } });
          })}
          {/* etapa 9 (l1-3): doua forme + "Extensibilă" da/nu doar la masa dreptunghiulara de dining.
              Se SALVEAZA tot ca shape 'EXTENDABLE' (fluxurile inghetate puncteaza si descriu dupa el) */}
          {choice(t('flows.PIECE_TABLE.shape.title'), table.shape === 'ROUND' ? 'ROUND' : 'RECTANGULAR', TABLE_FORMS, (v) => t(`flows.PIECE_TABLE.shape.options.${v}.label`), (v) => {
            if ((v === 'ROUND') !== (table.shape === 'ROUND')) apply({ table: { ...table, shape: v as typeof table.shape } });
          })}
          {table.type === 'DINING' && table.shape !== 'ROUND' && toggle(t('flows.PIECE_TABLE.shape.options.EXTENDABLE.label'), table.shape === 'EXTENDABLE',
            (v) => apply({ table: { ...table, shape: v ? 'EXTENDABLE' : 'RECTANGULAR' } }, { extendable: v }))}
          {table.type === 'DINING' && choice(t('flows.PIECE_TABLE.seats.title'), table.seats ?? 'SIX', TABLE_SEATS, (v) => t(`flows.PIECE_TABLE.seats.options.${v}.label`), (v) => apply({ table: { ...table, seats: v as NonNullable<typeof table.seats> } }))}
          <PieceDimensionControl label={table.shape === 'ROUND' ? t('flows.PIECE_TABLE.dimensions.slots.diameter') : t('config3d.width')} valueM={config.widthM}
            minM={table.shape === 'ROUND' ? TABLE_ROUND_DIAMETER[table.type].min : TABLE_LENGTH_LIMITS[table.type].min} maxM={table.shape === 'ROUND' ? TABLE_ROUND_DIAMETER[table.type].max : TABLE_LENGTH_LIMITS[table.type].max} onValueM={(widthM) => apply({ widthM })} onActive={() => setActiveSize('width')} />
          {/* motivul corectarii diametrului (b7) si avertismentul de persoane */}
          <div role="status" aria-live="polite" data-testid="table-reasons" className={cn('flex flex-col gap-1 text-xs leading-relaxed text-foreground', !diameterNote && !seatsShort && 'sr-only', span)}>
            {diameterNote && <p>{t('config3d.furniture.diameterClamped', {
              min: formatDecimal(TABLE_ROUND_DIAMETER[diameterNote.type].min * 100, locale, 0),
              max: formatDecimal(TABLE_ROUND_DIAMETER[diameterNote.type].max * 100, locale, 0),
              value: formatDecimal(Math.round(diameterNote.value * 1000) / 10, locale, 1),
            })}</p>}
            {seatsShort && <p className="rounded-lg bg-amber-soft px-3 py-2 text-ink-2" data-testid="table-seats-warning">{t('config3d.furniture.seatsTooSmall', {
              seats: t(`flows.PIECE_TABLE.seats.options.${seatsShort.seats}.label`),
              cm: formatDecimal(seatsShort.minM * 100, locale, 0),
            })}</p>}
          </div>
          {table.shape !== 'ROUND' && <PieceDimensionControl label={t('config3d.depth')} valueM={config.depthM} minM={0.4} maxM={1.2} onValueM={(depthM) => apply({ depthM })} onActive={() => setActiveSize('depth')} />}
          {/* etapa 10 (TABLE_OPEN_LENGTH): doar la masa extensibila; intervalul urmeaza lungimea inchisa */}
          {has('TABLE_OPEN_LENGTH') && table.shape === 'EXTENDABLE' && (() => {
            const range = tableOpenLengthRange(config.widthM);
            return <>
              {toggle(t('config3d.furniture.openLengthToggle'), table.openLengthM !== undefined, (v) => {
                const start = clampM(config.widthM + 0.6, range);
                apply({ table: v ? { ...table, openLengthM: start } : without(table, 'openLengthM') }, { openLength: v ? start : null });
              })}
              {table.openLengthM !== undefined && <PieceDimensionControl label={t('config3d.furniture.openLength')} valueM={table.openLengthM}
                minM={range.min} maxM={range.max} onValueM={(openLengthM) => {
                  const v = clampM(openLengthM, range);
                  apply({ table: { ...table, openLengthM: v } }, { openLength: v });
                }} />}
            </>;
          })()}
          {/* etapa 10 (TABLE_CUSTOM_HEIGHT): inaltimea pe tipul mesei; lipsa = inaltimea obisnuita */}
          {has('TABLE_CUSTOM_HEIGHT') && <>
            {toggle(t('config3d.furniture.customHeightToggle', { value: formatDimension(TABLE_HEIGHT[table.type], { unit: 'cm', locale }) }),
              table.customHeightM !== undefined,
              (v) => apply({ table: v ? { ...table, customHeightM: TABLE_HEIGHT[table.type] } : without(table, 'customHeightM') }))}
            {table.customHeightM !== undefined && <PieceDimensionControl label={t('config3d.height')} valueM={table.customHeightM}
              minM={TABLE_CUSTOM_HEIGHT[table.type].min} maxM={TABLE_CUSTOM_HEIGHT[table.type].max} onActive={() => setActiveSize('height')}
              onValueM={(customHeightM) => apply({ table: { ...table, customHeightM: clampM(customHeightM, TABLE_CUSTOM_HEIGHT[table.type]) } })} />}
          </>}
        </>}
        {bench && <>
          {choice(t('flows.PIECE_BENCH.style.title'), bench.style, BENCH_STYLES, (v) => t(`flows.PIECE_BENCH.style.options.${v}.label`), (v) => apply({ bench: { ...bench, style: v as typeof bench.style } }))}
          {toggle(t('flows.PIECE_BENCH.upholsteredSeat.title'), bench.upholsteredSeat, (v) => apply({ bench: { ...bench, upholsteredSeat: v } }))}
          <PieceDimensionControl label={t('config3d.width')} valueM={config.widthM} minM={0.6} maxM={2} onValueM={(widthM) => apply({ widthM })} onActive={() => setActiveSize('width')} />
          {/* etapa 10 (BENCH_CUSTOM_HEIGHT): lipsa = 45 cm */}
          {has('BENCH_CUSTOM_HEIGHT') && <>
            {toggle(t('config3d.furniture.customHeightToggle', { value: formatDimension(0.45, { unit: 'cm', locale }) }),
              bench.customHeightM !== undefined,
              (v) => apply({ bench: v ? { ...bench, customHeightM: 0.45 } : without(bench, 'customHeightM') }))}
            {bench.customHeightM !== undefined && <PieceDimensionControl label={t('config3d.height')} valueM={bench.customHeightM}
              minM={BENCH_CUSTOM_HEIGHT.min} maxM={BENCH_CUSTOM_HEIGHT.max} onActive={() => setActiveSize('height')}
              onValueM={(customHeightM) => apply({ bench: { ...bench, customHeightM: clampM(customHeightM, BENCH_CUSTOM_HEIGHT) } })} />}
          </>}
        </>}
        {/* 3D: finisajul ca mostre; campurile clasice: lista + culoarea libera */}
        {!config.upholstery && (mode === '3d'
          ? <div className={span}><FinishPicker label={t('config3d.furniture.visualFinish')} finish={config.finish} customColor={config.customColor} defaultColor={CUSTOM_START}
              onFinish={(finish) => apply({ finish })} onCustomColor={(customColor) => apply({ finish: 'CUSTOM', customColor })} /></div>
          : <>
            {choice(t('config3d.furniture.visualFinish'), config.finish, PIECE3D_FINISHES, (v) => t(`config3d.finishes.${v}`), (v) => apply({ finish: v as PieceConfig3d['finish'], ...(v === 'CUSTOM' && !config.customColor ? { customColor: CUSTOM_START } : {}) }))}
            {config.finish === 'CUSTOM' && <ColorField label={t('config3d.finishes.CUSTOM')} value={config.customColor ?? CUSTOM_START} onChange={(customColor) => apply({ customColor })} />}
          </>)}
        {(narrow || mode === 'fields') && chips}
    </div>
  );
  const footer = <EditorFooter piece={piece} config={config} onClassic={mode === '3d' ? () => setMode('fields') : undefined} />;
  if (mode === 'fields') {
    return (
      <div className="flex flex-col gap-4">
        {webgl ? <BackTo3d onClick={() => setMode('3d')} /> : <p className="text-sm text-muted-foreground">{t('config3d.webglMissing')}</p>}
        {controls}
        {footer}
      </div>
    );
  }
  return (
    <EditorShell
      layout={layout} root={root} sticky={sticky} panel={panel} top={top}
      stage={<EditorStage kind={piece} config={config} layout={layout} tall={isNarrow(layout)} showSizes activeSize={activeSize}
        onSnapshotReady={onSnapshotReady} />}
      beside={chips}
      parts={[{ id: 'all', label: '', content: controls }]}
      footer={footer}
    />
  );
}
