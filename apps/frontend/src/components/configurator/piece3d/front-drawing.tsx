'use client';

import { buildPanels, type Piece3dKind, type PieceConfig3d, type ResolvedColumn3d } from '@marketplace/shared';
import { useMemo, useRef, type KeyboardEvent } from 'react';
import { cn } from '@/lib/utils';
import { finishSpecForConfig, HIGHLIGHT_COLOR } from './finishes';
import { sameZone, zoneKey, type ZoneRef } from './zone-ref';
import { mixHex, ZoneArt } from './zone-picture';

// Piesa vazuta din fata, mica: coloanele si compartimentele la scara, fiecare de apasat. E si calea
// fara 3D si cea de la tastatura (un singur grup radio; sagetile trec la vecini).

const FRAME = 4;
const GAP = 3;

interface Rect { left: number; top: number; width: number; height: number }
export interface DrawnZone extends Rect { ref: ZoneRef }
export interface FrontPlan { width: number; height: number; zones: DrawnZone[]; top: number }

// Latimi / inaltimi la scara, dar niciodata sub `min` px (un deget trebuie sa nimereasca un sertar
// jos); ce lipseste se ia proportional de la cele mari.
export function fitSizes(real: readonly number[], total: number, min: number): number[] {
  const n = real.length;
  if (n === 0) return [];
  if (min * n >= total) return real.map(() => total / n);
  const out = new Array<number>(n).fill(0);
  let free = real.map((_, i) => i);
  let space = total;
  for (;;) {
    const sum = free.reduce((s, i) => s + real[i], 0) || 1;
    const small = free.filter((i) => (real[i] / sum) * space < min);
    if (small.length === 0) {
      for (const i of free) out[i] = (real[i] / sum) * space;
      return out;
    }
    for (const i of small) { out[i] = min; space -= min; }
    free = free.filter((i) => !small.includes(i));
  }
}

const sum = (list: readonly number[]) => list.reduce((s, v) => s + v, 0);

// Masurile desenului, in px (functie pura, testata).
export function planFront({
  kind, config, layout, maxWidth, height, min,
}: {
  kind: Piece3dKind;
  config: Pick<PieceConfig3d, 'widthM' | 'heightM'>;
  layout: readonly ResolvedColumn3d[];
  maxWidth: number;
  height: number;
  min: number;
}): FrontPlan {
  const n = layout.length;
  const desk = kind === 'DESK';
  const scale = Math.min(height / config.heightM, maxWidth / config.widthM);
  const most = Math.max(0, ...layout.map((c) => c.zones.length));
  const inner = Math.max(config.heightM * scale - 2 * FRAME, most * min + (most - 1) * GAP);
  const H = Math.round(inner + 2 * FRAME + (desk ? 6 : 0));
  const top = desk ? 6 + GAP : FRAME;
  const zonesOf = (column: ResolvedColumn3d, col: number, left: number, width: number): DrawnZone[] => {
    const heights = fitSizes(column.zones.map((z) => z.height), H - top - FRAME - GAP * (column.zones.length - 1), min);
    return column.zones.map((_, zone) => ({
      ref: { col, zone }, left, width,
      top: top + sum(heights.slice(0, zone)) + GAP * zone,
      height: heights[zone],
    }));
  };
  if (desk) {
    // biroul: blatul pe toata latimea, casetierele lipite de capete
    const W = Math.round(Math.min(maxWidth, Math.max(config.widthM * scale, n * (min + 8) + 60)));
    const wide = Math.max(min, (layout[0]?.width ?? 0) * scale);
    const zones = layout.flatMap((c, i) => zonesOf(c, i, i === 0 ? FRAME : W - FRAME - wide, wide));
    return { width: W, height: H, zones, top };
  }
  const real = layout.map((c) => c.width);
  const W = Math.round(Math.min(maxWidth, Math.max(config.widthM * scale, n * min + (n - 1) * GAP + 2 * FRAME)));
  const widths = fitSizes(real, W - 2 * FRAME - GAP * (n - 1), min);
  const lefts = widths.map((_, i) => FRAME + sum(widths.slice(0, i)) + GAP * i);
  return {
    width: W, height: H, top,
    zones: layout.flatMap((c, i) => zonesOf(c, i, lefts[i], widths[i])),
  };
}

// vecinul in directia sagetii: sus / jos in coloana, stanga / dreapta la aceeasi inaltime
export function neighbourZone(zones: readonly DrawnZone[], from: ZoneRef, key: string): ZoneRef | null {
  const here = zones.find((z) => sameZone(z.ref, from));
  if (!here) return zones[0]?.ref ?? null;
  if (key === 'Home') return zones[0].ref;
  if (key === 'End') return zones[zones.length - 1].ref;
  if (key === 'ArrowUp' || key === 'ArrowDown') {
    const zone = from.zone + (key === 'ArrowDown' ? 1 : -1);
    return zones.find((z) => sameZone(z.ref, { col: from.col, zone }))?.ref ?? null;
  }
  const col = from.col + (key === 'ArrowRight' ? 1 : -1);
  const mid = here.top + here.height / 2;
  const side = zones.filter((z) => z.ref.col === col);
  return side.sort((a, b) => Math.abs(a.top + a.height / 2 - mid) - Math.abs(b.top + b.height / 2 - mid))[0]?.ref ?? null;
}

export function FrontDrawing({
  kind, config, layout, selected, onSelect, nameOf, label, maxWidth, height, min = 44, className,
}: {
  kind: Piece3dKind;
  config: PieceConfig3d;
  layout: readonly ResolvedColumn3d[];
  selected: ZoneRef | null;
  onSelect: (ref: ZoneRef) => void;
  nameOf: (ref: ZoneRef) => string;
  label: string;
  maxWidth: number;
  height: number;
  min?: number;
  className?: string;
}) {
  const plan = useMemo(() => planFront({ kind, config, layout, maxWidth, height, min }), [kind, config, layout, maxWidth, height, min]);
  const spec = useMemo(() => finishSpecForConfig(config), [config]);
  // cate foi are usa unui compartiment si pe ce parte sta balamaua: din acelasi model ca scena 3D
  const hinges = useMemo(() => {
    const map = new Map<string, ('L' | 'R')[]>();
    for (const p of buildPanels(config, kind)) {
      if (p.role !== 'DOOR_FRONT' || p.col === undefined || p.zone === undefined) continue;
      map.set(zoneKey(p.col, p.zone), [...(map.get(zoneKey(p.col, p.zone)) ?? []), p.hinge ?? 'L']);
    }
    return map;
  }, [config, kind]);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const handles = config.frontStyle === 'HANDLE';
  const sliding = config.doorMode === 'SLIDING';
  const line = mixHex(spec.body, '#2a1d13', 0.5);
  const first = plan.zones[0]?.ref ?? null;
  const onKey = (e: KeyboardEvent, ref: ZoneRef) => {
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const next = neighbourZone(plan.zones, ref, e.key);
    if (!next) return;
    onSelect(next);
    buttons.current.get(zoneKey(next.col, next.zone))?.focus();
  };
  const desk = kind === 'DESK';
  return (
    <div role="radiogroup" aria-label={label} data-testid="front-drawing" className={cn('relative shrink-0', className)} style={{ width: plan.width, height: plan.height }}>
      <svg aria-hidden width={plan.width} height={plan.height} viewBox={`0 0 ${plan.width} ${plan.height}`} className="absolute inset-0">
        {desk ? (
          <>
            <rect x={0} y={0} width={plan.width} height={6} rx={1.5} fill={spec.body} stroke={line} strokeWidth={0.75} />
            <rect x={1} y={6} width={3.5} height={plan.height - 6} fill={spec.body} stroke={line} strokeWidth={0.75} />
            <rect x={plan.width - 4.5} y={6} width={3.5} height={plan.height - 6} fill={spec.body} stroke={line} strokeWidth={0.75} />
          </>
        ) : (
          <rect x={0.5} y={0.5} width={plan.width - 1} height={plan.height - 1} rx={2} fill={spec.body} stroke={line} strokeWidth={0.75} />
        )}
        {plan.zones.map(({ ref, left, top, width, height: h }) => {
          const zone = config.columns[ref.col]?.zones[ref.zone];
          if (!zone) return null;
          return (
            <ZoneArt
              key={zoneKey(ref.col, ref.zone)} x={left} y={top} w={width} h={h}
              type={zone.type} fill={zone.fill} count={zone.count} spec={spec} handles={handles}
              hinges={hinges.get(zoneKey(ref.col, ref.zone))}
            />
          );
        })}
        {/* usile glisante acopera coloanele: o foaie subtire peste continut */}
        {sliding && layout.map((_, col) => {
          const own = plan.zones.filter((z) => z.ref.col === col);
          if (!own.length) return null;
          const { left, width } = own[0];
          return <rect key={col} x={left - 1} y={plan.top - 1} width={width + 2} height={plan.height - plan.top - FRAME + 2} fill={spec.front} fillOpacity={0.3} stroke={line} strokeWidth={1} />;
        })}
      </svg>
      {plan.zones.map(({ ref, ...box }) => {
        const key = zoneKey(ref.col, ref.zone);
        const chosen = sameZone(ref, selected);
        return (
          <button
            key={key}
            ref={(el) => { if (el) buttons.current.set(key, el); else buttons.current.delete(key); }}
            type="button"
            role="radio"
            aria-checked={chosen}
            aria-label={nameOf(ref)}
            tabIndex={chosen || (!selected && sameZone(ref, first)) ? 0 : -1}
            onClick={() => onSelect(ref)}
            onKeyDown={(e) => onKey(e, ref)}
            className="absolute touch-manipulation rounded-sm transition-shadow hover:shadow-[inset_0_0_0_2px_rgba(255,255,255,0.65)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2"
            style={{ ...box, ...(chosen ? { boxShadow: `inset 0 0 0 3px ${HIGHLIGHT_COLOR}`, backgroundColor: `${HIGHLIGHT_COLOR}2e` } : {}) }}
          />
        );
      })}
    </div>
  );
}
