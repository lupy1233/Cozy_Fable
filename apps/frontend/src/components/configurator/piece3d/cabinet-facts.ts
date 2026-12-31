'use client';

import {
  canAddColumn,
  canRemoveColumn,
  columnStepperLimits,
  columnWidthMaxFor,
  COLUMN_W_MIN,
  configHasFronts,
  DESK_TWO_PEDESTALS_FROM_W,
  DRAWER_FRONT_H_MAX,
  DRAWER_H_MIN,
  drawerCountMinFor,
  drawersCountFor,
  DRAWERS_MAX_TOP,
  GEOM_EPS,
  HANGING_MIN_DEPTH,
  HANGING_MIN_ZONE_H,
  hangingCountFor,
  SHELF_GAP_MIN,
  shelvesCountFor,
  SLIDING_COLUMNS_MAX,
  SLIDING_COLUMNS_MIN,
  TV_UNIT_HEIGHT_MIN,
  zoneCountMax,
  zoneTypesInDisplayOrder,
  type Piece3dCleanupNote,
  type Piece3dColumnLimit,
  type Piece3dZoneFill,
} from '@marketplace/shared';
import { useLocale, useTranslations } from 'next-intl';
import { formatDecimal } from '@/lib/decimal';
import { configHasDoors } from './front-style';
import type { CabinetEditor } from './use-cabinet-editor';
import type { ZoneRef } from './zone-ref';

// Ce se poate alege acum la un corp si de ce nu se poate restul. Pragurile textelor vin din
// ACELEASI constante ca regulile din shared; nimic de aici nu schimba configuratia.

const cm = (v: number) => Math.round(v * 100);
// cm cu o zecimala (precizie mm) pentru campurile editabile: 40,5 ramane 40,5 (b1)
export const cmExact = (v: number) => Math.round(v * 1000) / 10;

// optiunile de interior pentru compartimentele cu usa / deschise (undefined = gol)
export const FILL_OPTIONS: (Piece3dZoneFill | undefined)[] = [undefined, 'SHELVES', 'HANGING'];
export const fillKey = (fill: Piece3dZoneFill | undefined) => fill ?? 'NONE';

export type CabinetFacts = ReturnType<typeof useCabinetFacts>;

export function useCabinetFacts(editor: CabinetEditor) {
  const t = useTranslations('Configurator');
  const locale = useLocale();
  const { piece, rules, config, layout, cleanupNotes } = editor;

  // b7: textele de motiv primesc pragurile din ACELEASI constante ca regula
  const cmText = (m: number) => formatDecimal(cmExact(m), locale, 1);
  // etapa 9 (l1-2): latimea maxima a coloanei la editare (biblioteca 80 cm) si ordinea fixa
  // de afisare a tipurilor (Deschis · Sertare · Usa)
  const columnWMax = columnWidthMaxFor(piece);
  const zoneTypesShown = zoneTypesInDisplayOrder(piece);
  const msg = {
    drawersTooHigh: t('config3d.drawersTooHigh', { cm: cmText(DRAWERS_MAX_TOP) }),
    drawersTooShort: t('config3d.drawersTooShort', { cm: cmText(DRAWER_H_MIN) }),
    hangingNeeds: t('config3d.hangingNeeds', {
      depth: cmText(HANGING_MIN_DEPTH),
      height: cmText(HANGING_MIN_ZONE_H),
    }),
    shelvesNeedSpace: t('config3d.shelvesNeedSpace', { cm: cmText(SHELF_GAP_MIN) }),
    slidingNeeds: t('config3d.slidingNeeds', { min: SLIDING_COLUMNS_MIN, max: SLIDING_COLUMNS_MAX }),
    slidingLost: t('config3d.slidingLost', { min: SLIDING_COLUMNS_MIN, max: SLIDING_COLUMNS_MAX }),
    pedestalsNeedWidth: t('config3d.pedestalsNeedWidth', { width: cmText(DESK_TWO_PEDESTALS_FROM_W) }),
  };

  // usile glisante (T1): activ doar pe dulap, la 2-3 coloane
  const sliding = config.doorMode === 'SLIDING';
  const canSlide =
    config.columns.length >= SLIDING_COLUMNS_MIN && config.columns.length <= SLIDING_COLUMNS_MAX;
  // bara de haine se explica doar la piesele care o pot avea vreodata
  const hangingPossible =
    rules.depth.max >= HANGING_MIN_DEPTH - GEOM_EPS &&
    rules.height.max >= HANGING_MIN_ZONE_H + 0.1;

  // b7: inaltimea interioara a unei coloane = maximul unui compartiment ("8,5" la
  // inaltime nu se mai citeste ca 850 cm, ci ca 8,5 cm → corectat la minim)
  const columnInnerH = (ci: number) =>
    (layout?.[ci]?.zones ?? []).reduce((sum, z) => sum + z.height, 0);

  // Un compartiment: ce contine, cat e de mare, ce alt continut incape si cate bucati.
  const zoneFacts = (ref: ZoneRef) => {
    const zone = config.columns[ref.col]?.zones[ref.zone];
    if (!zone) return null;
    const resolved = layout?.[ref.col]?.zones[ref.zone] ?? null;
    const columnWidth = layout?.[ref.col]?.width ?? null;
    // regulile geometrice (R5.3 + T1): sertare doar sub 160cm SI cu minim
    // 15cm/front; bara cere 55cm adancime si un loc de 80cm inaltime; politele
    // cer minim 10cm de spatiu intre ele
    const drawersOk = resolved
      ? resolved.top <= DRAWERS_MAX_TOP + GEOM_EPS && drawersCountFor(resolved.height) >= 1
      : true;
    const hangingOk = resolved
      ? config.depthM >= HANGING_MIN_DEPTH - GEOM_EPS &&
        resolved.height >= HANGING_MIN_ZONE_H - GEOM_EPS
      : false;
    const shelvesOk = resolved ? shelvesCountFor(resolved.height) >= 1 : false;
    // plafoanele de numar urmeaza geometria rezolvata: bare (80cm/bara),
    // sertare (15cm/front), polite (pas de 10cm)
    const rawMax = zoneCountMax(zone);
    const countMax =
      rawMax !== undefined && resolved
        ? zone.fill === 'HANGING'
          ? Math.max(1, Math.min(rawMax, hangingCountFor(resolved.height)))
          : zone.type === 'DRAWERS'
            ? Math.max(1, Math.min(rawMax, drawersCountFor(resolved.height)))
            : zone.fill === 'SHELVES'
              ? Math.max(1, Math.min(rawMax, shelvesCountFor(resolved.height)))
              : rawMax
        : rawMax;
    // etapa 9 (revizuire m3): minimul de sertare cand nu e vecin liber (front <= 50 cm)
    const countMin =
      zone.type === 'DRAWERS' ? drawerCountMinFor(piece, config, ref.col, ref.zone) : 1;
    // optiunile indisponibile geometric se ASCUND, nu se dezactiveaza (feedback PO 2026-07-13);
    // cea selectata ramane mereu vizibila; T1: usa nu exista in spatele usilor glisante
    const types = zoneTypesShown
      .filter((type) => !(type === 'DRAWERS' && !drawersOk && zone.type !== type))
      .filter((type) => !(type === 'DOOR' && sliding));
    const fills =
      zone.type === 'DRAWERS'
        ? []
        : FILL_OPTIONS.filter((fill) => !(fill === 'HANGING' && !hangingOk && zone.fill !== 'HANGING')).filter(
            (fill) => !(fill === 'SHELVES' && !shelvesOk && zone.fill !== 'SHELVES'),
          );
    // b7: optiunile ascunse au motivul langa ele (o linie scurta), fiecare la randul din care lipsesc
    const typeReasons: string[] = [
      ...(resolved && !drawersOk && zone.type !== 'DRAWERS' && rules.zoneTypes.includes('DRAWERS')
        ? [resolved.top > DRAWERS_MAX_TOP + GEOM_EPS ? msg.drawersTooHigh : msg.drawersTooShort]
        : []),
      ...(sliding ? [t('config3d.slidingCovers')] : []),
    ];
    const fillReasons: string[] = resolved && zone.type !== 'DRAWERS'
      ? [
          ...(hangingPossible && !hangingOk && zone.fill !== 'HANGING' ? [msg.hangingNeeds] : []),
          ...(!shelvesOk && zone.fill !== 'SHELVES' ? [msg.shelvesNeedSpace] : []),
        ]
      : [];
    return { ref, zone, resolved, columnWidth, types, fills, typeReasons, fillReasons, countMax, countMin };
  };

  // b7: ce a scos curatarea din intentia clientului (mesaje unice)
  const cleanupMessage = ({ reason, kept = 1 }: Piece3dCleanupNote): string => {
    switch (reason) {
      case 'HANGING_COUNT':
        return t('config3d.hangingReduced', { n: kept, cm: cmText(HANGING_MIN_ZONE_H) });
      case 'SHELVES_COUNT':
        return t('config3d.shelvesReduced', { n: kept, cm: cmText(SHELF_GAP_MIN) });
      case 'DRAWERS_COUNT':
        return t('config3d.drawersReduced', { n: kept, cm: cmText(DRAWER_H_MIN) });
      case 'HANGING_DEPTH':
      case 'HANGING_HEIGHT':
        return msg.hangingNeeds;
      case 'DRAWERS_TOO_HIGH':
        return msg.drawersTooHigh;
      case 'DRAWERS_TOO_SHORT':
        return msg.drawersTooShort;
      case 'SHELVES_SPACE':
        return msg.shelvesNeedSpace;
      case 'PEDESTALS_WIDTH':
        return msg.pedestalsNeedWidth;
      case 'COLUMNS_WIDTH':
        return t('config3d.columnsFitWidth', { min: cm(COLUMN_W_MIN), max: cm(columnWMax) });
      case 'SLIDING_COLUMNS':
        return msg.slidingLost;
      // etapa 9 (l1): regulile noi de editare
      case 'DRAWER_FRONT_MAX':
        return t('config3d.drawerFrontMax', { cm: cmText(DRAWER_FRONT_H_MAX) });
      case 'BOOKCASE_COLUMN_WIDTH':
        // revizuire m7: spune ce s-a schimbat, nu doar regula
        return t('config3d.bookcaseColumnLowered', { max: cm(columnWMax) });
      case 'TV_UNIT_HEIGHT':
        return t('config3d.tvUnitMinHeight', { cm: cmText(TV_UNIT_HEIGHT_MIN) });
    }
  };

  // b7: de ce Coloane "−" / "+" sunt dezactivate
  const columnLimits = columnStepperLimits(piece, config);
  const columnLimitMessage = (limit: Piece3dColumnLimit): string => {
    switch (limit) {
      case 'MAX_COLUMNS':
        return piece === 'DESK'
          ? t('config3d.pedestalsMaxReached', { n: rules.maxColumns })
          : t('config3d.columnsMaxReached', { n: rules.maxColumns });
      case 'SLIDING_COLUMNS':
        return msg.slidingNeeds;
      case 'PEDESTALS_WIDTH':
        return msg.pedestalsNeedWidth;
      case 'COLUMN_WIDTH':
        return t('config3d.columnWidthRange', { min: cm(COLUMN_W_MIN), max: cm(columnWMax) });
    }
  };
  const columnLimitLines = Array.from(
    new Set(
      [columnLimits.remove, columnLimits.add]
        .filter((l): l is Piece3dColumnLimit => l !== null)
        .map(columnLimitMessage),
    ),
  );

  // "Dulapul are o singura coloana": numele partii, pentru titlu, desen si cititorul de ecran
  const isDesk = piece === 'DESK';
  const columnName = (col: number) => t(isDesk ? 'config3d.pedestalLabel' : 'config3d.columnLabel', { n: col + 1 });
  const zoneName = (ref: ZoneRef) => {
    const total = config.columns[ref.col]?.zones.length ?? 1;
    const one = t('config3d.zoneOf', { n: ref.zone + 1, total });
    if (rules.maxColumns <= 1) return total > 1 ? one : t('config3d.zoneSingle');
    return total > 1 ? `${columnName(ref.col)}, ${lowerFirst(one)}` : columnName(ref.col);
  };
  const zoneContent = (ref: ZoneRef) => {
    const zone = config.columns[ref.col]?.zones[ref.zone];
    if (!zone) return '';
    const what = t(`config3d.zoneTypes.${zone.type}`);
    return zone.fill ? `${what}, ${lowerFirst(t(`config3d.fills.${zone.fill}`))}` : what;
  };

  return {
    msg,
    cmText,
    columnWMax,
    columnInnerH,
    sliding,
    canSlide,
    slidingLost: cleanupNotes.some((n) => n.reason === 'SLIDING_COLUMNS'),
    // d2: deschiderea se alege doar la piesele cu fronturi; valoarea aratata e cea salvata
    hasFronts: configHasFronts(piece, config),
    hasDoors: configHasDoors(config),
    canAddColumn: canAddColumn(piece, config),
    canRemoveColumn: canRemoveColumn(piece, config),
    columnLimitLines,
    cleanupLines: Array.from(new Set(cleanupNotes.map(cleanupMessage))),
    zoneFacts,
    columnName,
    zoneName,
    zoneContent,
  };
}

export type ZoneFacts = NonNullable<ReturnType<CabinetFacts['zoneFacts']>>;

const lowerFirst = (s: string) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);
