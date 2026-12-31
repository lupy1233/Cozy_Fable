'use client';

import { Columns2, Rows2, Trash2, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactElement } from 'react';
import { doorLeavesFor, zoneCount, zoneCountMax, zoneCountMin, ZONE_CELL_MIN_MM, ZONE_COLUMN_MIN_MM, type ResolvedZones } from '@marketplace/pricing';
import { Button } from '@/components/ui/button';
import type { QuotingCatalogItem } from '@/lib/quoting/types';
import { cn } from '@/lib/utils';
import type { CabinetPatch, DraftCabinet, OwnRules } from '@/lib/quoting/workspace-model';
import {
  MAX_ZONE_TOTAL,
  ZONE_PRESETS,
  allOthersLocked,
  zoneFrontTypes,
  zonesTotal,
  zonesWithinLimits,
  ZONE_STEP_BIG_MM,
  ZONE_STEP_MM,
  cellWords,
  clampSel,
  disableZonesPatch,
  enableZonesPatch,
  moveCellSeparator,
  moveColumnSeparator,
  removeCell,
  resolveDraftZones,
  setCellContent,
  setCellHeight,
  setColumnWidth,
  splitCell,
  splitColumn,
  zonesFromCabinet,
  zonesOf,
  type CabinetZones,
  type ZoneCell,
  type ZoneSel,
} from '@/lib/quoting/zones';
import { CheckField, FieldBox, MM_MAX, NumField, SelectField } from './fields';
import { MaterialOptions } from './material-options';

// OR-Z (D-OR-31) — editorul zonelor din panoul corpului. Desenul (ZoneCanvas) ia locul desenului frontal pe fila „Zone”:
// compartimentele se aleg cu clic sau cu sagetile, separatoarele se trag (sau sagetile pe separator: ±10 mm, Shift ±50).
// Campurile (ZoneControls) schimba compartimentul ales. Geometria vine din resolveCabinetZones (aceeasi ca in motor).

const FILLS = ['', 'SHELVES', 'HANGING', 'SHOE_RACK'] as const;

type Sep = { kind: 'col'; i: number } | { kind: 'cell'; col: number; k: number };

export function ZoneCanvas({
  cabinet,
  thicknessMm,
  sel,
  onSelect,
  onZones,
  readOnly,
  carcassColor,
  frontColor,
  className,
  own,
}: {
  cabinet: DraftCabinet;
  thicknessMm: number | null;
  sel: ZoneSel;
  onSelect: (s: ZoneSel) => void;
  onZones: (z: CabinetZones) => void;
  readOnly: boolean;
  carcassColor?: string | null;
  frontColor?: string | null;
  className?: string;
  own?: OwnRules;
}) {
  const t = useTranslations('Quoting.cabinetZones');
  const svgRef = useRef<SVGSVGElement>(null);
  // tragerea unui separator: zonele de lucru locale; se scriu in ciorna o singura data, la ridicarea mouse-ului
  const [drag, setDrag] = useState<{ sep: Sep; startMm: number; base: CabinetZones; baseRes: ResolvedZones; preview: CabinetZones } | null>(null);
  const saved = zonesOf(cabinet);
  const zones = drag?.preview ?? saved;
  const resolved = zones ? resolveDraftZones({ ...cabinet, zones }, thicknessMm) : null;
  if (!zones || !resolved) return null;

  // selectia ramasa valida si dupa o schimbare din afara editorului (sablon, editare in bloc)
  const cur = clampSel(zones, sel);
  const W = cabinet.latime;
  const H = cabinet.inaltime;
  const G = thicknessMm && thicknessMm > 0 ? thicknessMm : 18;
  const pad = Math.max(W, H) * 0.04;
  const font = Math.max(W, H) * 0.045;
  const stroke = Math.max(W, H) / 300;
  const ok = resolved.ok;

  const toMm = (e: { clientX: number; clientY: number }) => {
    const svg = svgRef.current;
    const m = svg?.getScreenCTM();
    if (!svg || !m) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return { x: p.x, y: -p.y };
  };

  const moveSep = (z: CabinetZones, r: ResolvedZones, sep: Sep, delta: number) =>
    sep.kind === 'col' ? moveColumnSeparator(z, r, sep.i, delta) : moveCellSeparator(z, r, sep.col, sep.k, delta);

  const onSepDown = (sep: Sep) => (e: ReactPointerEvent<SVGRectElement>) => {
    if (readOnly || !ok || !saved) return;
    const p = toMm(e);
    if (!p) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setDrag({ sep, startMm: sep.kind === 'col' ? p.x : p.y, base: saved, baseRes: resolved, preview: saved });
  };
  const onSepMove = (e: ReactPointerEvent<SVGRectElement>) => {
    if (!drag) return;
    const p = toMm(e);
    if (!p) return;
    // in sus = compartimentul de deasupra se micsoreaza (y creste in sus, compartimentele merg de sus in jos)
    const raw = drag.sep.kind === 'col' ? p.x - drag.startMm : drag.startMm - p.y;
    const delta = Math.round(raw / ZONE_STEP_MM) * ZONE_STEP_MM;
    setDrag({ ...drag, preview: moveSep(drag.base, drag.baseRes, drag.sep, delta) });
  };
  const onSepUp = () => {
    if (!drag) return;
    const changed = JSON.stringify(drag.preview) !== JSON.stringify(drag.base);
    setDrag(null);
    if (changed) onZones(drag.preview);
  };
  const onSepKey = (sep: Sep) => (e: KeyboardEvent<SVGRectElement>) => {
    // Escape in timpul tragerii: renunta (latimea ramane cea dinainte)
    if (e.key === 'Escape' && drag) {
      e.preventDefault();
      setDrag(null);
      return;
    }
    if (readOnly || !ok) return;
    const step = e.shiftKey ? ZONE_STEP_BIG_MM : ZONE_STEP_MM;
    const plus = sep.kind === 'col' ? 'ArrowRight' : 'ArrowDown';
    const minus = sep.kind === 'col' ? 'ArrowLeft' : 'ArrowUp';
    if (e.key !== plus && e.key !== minus) return;
    e.preventDefault();
    onZones(moveSep(zones, resolved, sep, e.key === plus ? step : -step));
  };

  // sagetile pe compartiment: stanga / dreapta = coloana vecina (compartimentul de la aceeasi inaltime), sus / jos
  const onCellKey = (col: number, cell: number) => (e: KeyboardEvent<SVGGElement>) => {
    const cols = resolved.columns;
    let next: ZoneSel | null = null;
    if (e.key === 'ArrowUp') next = { col, cell: cell - 1 };
    else if (e.key === 'ArrowDown') next = { col, cell: cell + 1 };
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const nc = col + (e.key === 'ArrowLeft' ? -1 : 1);
      const target = cols[nc];
      if (target) {
        const cur = cols[col].cells[cell];
        const mid = (cur.y0 + cur.y1) / 2;
        const k = target.cells.findIndex((c) => mid >= c.y0 && mid <= c.y1);
        next = { col: nc, cell: k >= 0 ? k : 0 };
      }
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelect({ col, cell });
      return;
    }
    if (!next) return;
    e.preventDefault();
    const s = clampSel(zones, next);
    onSelect(s);
    requestAnimationFrame(() => svgRef.current?.querySelector<SVGGElement>(`[data-zone="${s.col}-${s.cell}"]`)?.focus());
  };

  const front = frontColor || 'hsl(var(--surface-2))';
  const corp = carcassColor || 'hsl(var(--surface-3))';
  const line = 'hsl(var(--foreground) / 0.45)';

  return (
    <div className={className} data-testid="zone-canvas">
      <svg
        ref={svgRef}
        viewBox={`${-pad} ${-H - pad} ${W + pad * 2} ${H + pad * 2}`}
        className={cn('h-full w-full touch-none select-none', drag && (drag.sep.kind === 'col' ? 'cursor-col-resize' : 'cursor-row-resize'))}
        role="group"
        aria-label={t('canvasLabel', { w: Math.round(W), h: Math.round(H) })}
      >
        {/* carcasa */}
        <rect x={0} y={-H} width={W} height={H} fill={corp} stroke={line} strokeWidth={stroke} />
        {!ok && (
          <text x={W / 2} y={-H / 2} textAnchor="middle" fontSize={font} fill="hsl(var(--amber))" data-testid="zone-canvas-invalid">
            {t('doesNotFit')}
          </text>
        )}
        {ok &&
          resolved.columns.map((col, ci) =>
            col.cells.map((rc, k) => {
              const cell = zones.columns[ci].cells[k];
              const x = col.x0;
              const y = -rc.y1;
              const w = col.width;
              const h = rc.height;
              const selected = cur.col === ci && cur.cell === k;
              const words = cellWords(cell, (key, v) => t(key, v));
              return (
                <g
                  key={`${ci}-${k}`}
                  data-zone={`${ci}-${k}`}
                  data-testid={`zone-cell-${ci}-${k}`}
                  role="button"
                  tabIndex={selected ? 0 : -1}
                  aria-pressed={selected}
                  aria-label={t('cellLabel', { col: ci + 1, cell: k + 1, what: words, w: Math.round(w), h: Math.round(h) })}
                  className="cursor-pointer outline-none [&:focus-visible>rect.zone-hit]:stroke-[hsl(var(--brass))]"
                  onClick={() => onSelect({ col: ci, cell: k })}
                  onKeyDown={onCellKey(ci, k)}
                >
                  <CellContent cell={cell} x={x} y={y} w={w} h={h} G={G} stroke={stroke} front={front} line={line} own={own} />
                  <rect
                    className="zone-hit"
                    x={x}
                    y={y}
                    width={w}
                    height={h}
                    fill={selected ? 'hsl(var(--brass) / 0.16)' : 'transparent'}
                    stroke={selected ? 'hsl(var(--brass))' : 'transparent'}
                    strokeWidth={stroke * 3}
                  />
                  <text x={x + w / 2} y={y + h / 2} textAnchor="middle" dominantBaseline="middle" fontSize={Math.min(font, w / 6, h / 2.5)} fill="hsl(var(--foreground) / 0.8)" pointerEvents="none">
                    {words}
                  </text>
                </g>
              );
            }),
          )}
        {/* separatoarele: intai cele orizontale (in coloana), apoi cele verticale (intre coloane) */}
        {ok &&
          resolved.columns.map((col, ci) =>
            col.cells.slice(0, -1).map((rc, k) => {
              const sep: Sep = { kind: 'cell', col: ci, k };
              return (
                <rect
                  key={`h-${ci}-${k}`}
                  x={col.x0}
                  y={-rc.y0 - G * 1.5}
                  width={col.width}
                  height={G * 2}
                  fill="hsl(var(--foreground) / 0.06)"
                  className={cn('outline-none focus-visible:fill-[hsl(var(--brass)/0.6)]', !readOnly && 'cursor-row-resize hover:fill-[hsl(var(--brass)/0.4)]')}
                  role="separator"
                  aria-orientation="horizontal"
                  aria-label={t('rowSeparator', { col: ci + 1, n: k + 1 })}
                  aria-valuenow={Math.round(rc.height)}
                  aria-valuemin={ZONE_CELL_MIN_MM}
                  aria-valuemax={Math.round(rc.height + col.cells[k + 1].height - ZONE_CELL_MIN_MM)}
                  tabIndex={readOnly ? -1 : 0}
                  data-testid={`zone-sep-cell-${ci}-${k}`}
                  onPointerDown={onSepDown(sep)}
                  onPointerMove={onSepMove}
                  onPointerUp={onSepUp}
                  onPointerCancel={() => setDrag(null)}
                onLostPointerCapture={() => setDrag(null)}
                  onKeyDown={onSepKey(sep)}
                />
              );
            }),
          )}
        {ok &&
          resolved.columns.slice(0, -1).map((col, i) => {
            const sep: Sep = { kind: 'col', i };
            return (
              <rect
                key={`v-${i}`}
                x={col.x1 - G * 0.5}
                y={-H + G}
                width={G * 2}
                height={H - 2 * G}
                fill="hsl(var(--foreground) / 0.18)"
                className={cn('outline-none focus-visible:fill-[hsl(var(--brass)/0.6)]', !readOnly && 'cursor-col-resize hover:fill-[hsl(var(--brass)/0.4)]')}
                role="separator"
                aria-orientation="vertical"
                aria-label={t('colSeparator', { n: i + 1 })}
                aria-valuenow={Math.round(col.width)}
                aria-valuemin={ZONE_COLUMN_MIN_MM}
                aria-valuemax={Math.round(col.width + resolved.columns[i + 1].width - ZONE_COLUMN_MIN_MM)}
                tabIndex={readOnly ? -1 : 0}
                data-testid={`zone-sep-col-${i}`}
                onPointerDown={onSepDown(sep)}
                onPointerMove={onSepMove}
                onPointerUp={onSepUp}
                onPointerCancel={() => setDrag(null)}
                onLostPointerCapture={() => setDrag(null)}
                onKeyDown={onSepKey(sep)}
              />
            );
          })}
      </svg>
    </div>
  );
}

// continutul unui compartiment, schematic: politele / bara / sertarele / usa / clapeta
function CellContent({ cell, x, y, w, h, G, stroke, front, line, own }: { cell: ZoneCell; x: number; y: number; w: number; h: number; G: number; stroke: number; front: string; line: string; own?: OwnRules }) {
  const n = zoneCount(cell);
  const parts: ReactElement[] = [];
  if (cell.type === 'DRAWERS') {
    const slot = h / n;
    for (let i = 0; i < n; i++) {
      parts.push(<rect key={`d${i}`} x={x + 2} y={y + i * slot + 2} width={w - 4} height={slot - 4} fill={front} stroke={line} strokeWidth={stroke} />);
      parts.push(<line key={`dh${i}`} x1={x + w / 2 - w * 0.12} x2={x + w / 2 + w * 0.12} y1={y + i * slot + slot * 0.22} y2={y + i * slot + slot * 0.22} stroke={line} strokeWidth={stroke * 2} />);
    }
    return <>{parts}</>;
  }
  if (cell.fill === 'SHELVES' || cell.fill === 'SHOE_RACK') {
    for (let i = 1; i <= n; i++) {
      const yy = y + (h * i) / (n + 1);
      parts.push(<line key={`s${i}`} x1={x} x2={x + w} y1={yy} y2={yy} stroke={line} strokeWidth={cell.fill === 'SHOE_RACK' ? stroke : G * 0.6} strokeDasharray={cell.fill === 'SHOE_RACK' ? `${G} ${G / 2}` : undefined} />);
    }
  }
  if (cell.fill === 'HANGING') {
    const yy = y + Math.min(h * 0.12, 80);
    parts.push(<line key="bar" x1={x + 6} x2={x + w - 6} y1={yy} y2={yy} stroke={line} strokeWidth={stroke * 3} />);
  }
  if (cell.type === 'DOOR' || cell.type === 'FLAP') {
    // o foaie sau doua: pragul din regulile firmei, ca in calcul
    const leaves = cell.type === 'DOOR' ? (own ? doorLeavesFor(cell, w, own.fronts.oneDoorUpToMm - own.fronts.gapMm, own.fronts.gapMm) : doorLeavesFor(cell, w)) : 1;
    // fata transparenta: interiorul ramane la vedere sub usa
    parts.push(<rect key="f" x={x + 2} y={y + 2} width={w - 4} height={h - 4} fill={front} fillOpacity={0.45} stroke={line} strokeWidth={stroke} />);
    if (leaves === 2) parts.push(<line key="l2" x1={x + w / 2} x2={x + w / 2} y1={y + 2} y2={y + h - 2} stroke={line} strokeWidth={stroke} />);
  }
  return <>{parts}</>;
}

export function ZoneControls({
  cabinet,
  thicknessMm,
  sel,
  onSelect,
  onZones,
  onPatch,
  readOnly,
  catalog,
  catalogItems,
  own,
}: {
  own?: OwnRules;
  cabinet: DraftCabinet;
  thicknessMm: number | null;
  sel: ZoneSel;
  onSelect: (s: ZoneSel) => void;
  onZones: (z: CabinetZones) => void;
  onPatch: (p: CabinetPatch) => void;
  readOnly: boolean;
  catalog: Map<string, QuotingCatalogItem>;
  catalogItems: QuotingCatalogItem[];
}) {
  const t = useTranslations('Quoting.cabinetZones');
  const tq = useTranslations('Quoting');
  const zones = zonesOf(cabinet);
  const mm = (label: string) => tq('units.withMm', { label });

  const presetSelect = (
    <SelectField
      ariaLabel={t('preset')}
      value=""
      onChange={(v) => {
        const p = ZONE_PRESETS.find((x) => x.key === v);
        if (!p) return;
        onSelect({ col: 0, cell: 0 });
        onPatch(enableZonesPatch(cabinet, JSON.parse(JSON.stringify(p.zones)) as CabinetZones));
      }}
      disabled={readOnly}
      testId="zones-preset"
    >
      <option value="">{t('presetPick')}</option>
      {ZONE_PRESETS.map((p) => (
        <option key={p.key} value={p.key}>
          {t(`presets.${p.key}`)}
        </option>
      ))}
    </SelectField>
  );

  if (!zones) {
    return (
      <div className="grid grid-cols-6 gap-x-2 gap-y-1" data-testid="panel-zones">
        <p className="col-span-6 text-meta text-muted-foreground">{t('intro')}</p>
        <div className="col-span-3 flex items-end">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="w-full"
            disabled={readOnly}
            onClick={() => {
              onSelect({ col: 0, cell: 0 });
              onPatch(enableZonesPatch(cabinet, zonesFromCabinet(cabinet, thicknessMm, own)));
            }}
            data-testid="zones-enable"
          >
            {t('enable')}
          </Button>
        </div>
        <FieldBox label={t('preset')} className="col-span-3">
          {presetSelect}
        </FieldBox>
      </div>
    );
  }

  const s = clampSel(zones, sel);
  const col = zones.columns[s.col];
  const cell = col.cells[s.cell];
  const resolved = resolveDraftZones(cabinet, thicknessMm);
  const rc = resolved?.ok ? resolved.columns[s.col] : null;
  // o cota se poate bloca daca nu sunt deja blocate toate celelalte (altfel rezolvarea ar ignora-o)
  const heightFixed = col.cells.length === 1 || (cell.heightMm === undefined && allOthersLocked(col.cells, s.cell, 'heightMm'));
  const widthFixed = zones.columns.length === 1 || (col.widthMm === undefined && allOthersLocked(zones.columns, s.col, 'widthMm'));
  const ownMax = zoneCountMax(cell);
  // limita de 50 pe corp: cat mai incape in acest compartiment
  const countMax = ownMax === undefined ? undefined : Math.max(zoneCount(cell), Math.min(ownMax, zoneCount(cell) + MAX_ZONE_TOTAL - zonesTotal(zones)));
  const types = zoneFrontTypes(cabinet);
  const typeList = types.includes(cell.type) ? types : [...types, cell.type];
  const canSplitCol = zonesWithinLimits(splitColumn(zones, s.col)) && zones.columns.length < 10;
  const canSplitCell = zonesWithinLimits(splitCell(zones, s.col, s.cell)) && col.cells.length < 10;
  const set = (patch: Partial<ZoneCell>) => onZones(setCellContent(zones, s.col, s.cell, patch));
  const where = t('selected', { col: s.col + 1, cell: s.cell + 1 });

  return (
    <div className="grid grid-cols-6 gap-x-2 gap-y-1" data-testid="panel-zones">
      {/* un singur rand: presetarea, compartimentul ales, actiunile (la 1366 × 650 desenul pastreaza inaltimea) */}
      <div className="col-span-6 flex min-w-0 items-center gap-1">
        <div className="w-32 shrink-0">{presetSelect}</div>
        <span className="min-w-0 flex-1 truncate px-1 text-meta font-medium" title={where} data-testid="zones-selected">
          {t('selectedShort', { col: s.col + 1, cell: s.cell + 1 })}
        </span>
        <Button type="button" size="icon-sm" variant="ghost" disabled={readOnly || !canSplitCol} onClick={() => { onZones(splitColumn(zones, s.col)); onSelect({ col: s.col + 1, cell: Math.min(s.cell, col.cells.length - 1) }); }} aria-label={t('splitColumn')} title={t('splitColumn')} data-testid="zones-split-column">
          <Columns2 className="h-4 w-4" />
        </Button>
        <Button type="button" size="icon-sm" variant="ghost" disabled={readOnly || !canSplitCell} onClick={() => { onZones(splitCell(zones, s.col, s.cell)); onSelect({ col: s.col, cell: s.cell + 1 }); }} aria-label={t('splitCell')} title={t('splitCell')} data-testid="zones-split-cell">
          <Rows2 className="h-4 w-4" />
        </Button>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          disabled={readOnly || (zones.columns.length === 1 && col.cells.length === 1)}
          onClick={() => {
            const next = removeCell(zones, s.col, s.cell);
            if (next) {
              onZones(next);
              onSelect(clampSel(next, { col: s.col, cell: Math.max(0, s.cell - 1) }));
            }
          }}
          aria-label={t('removeCell')}
          title={t('removeCell')}
          data-testid="zones-remove-cell"
        >
          <Trash2 className="h-4 w-4" />
        </Button>
        <Button type="button" size="icon-sm" variant="ghost" disabled={readOnly} onClick={() => onPatch(disableZonesPatch(cabinet, own))} aria-label={t('disable')} title={`${t('disable')}: ${t('disableHint')}`} data-testid="zones-disable">
          <X className="h-4 w-4" />
        </Button>
      </div>

      <FieldBox label={t('front')} className="col-span-2">
        <SelectField ariaLabel={`${t('front')}, ${where}`} value={cell.type} onChange={(v) => set({ type: v as ZoneCell['type'] })} disabled={readOnly} testId="zone-type">
          {typeList.map((k) => (
            <option key={k} value={k}>
              {t(`types.${k}`)}
            </option>
          ))}
        </SelectField>
      </FieldBox>
      <FieldBox label={t('inside')} className="col-span-2">
        <SelectField ariaLabel={`${t('inside')}, ${where}`} value={cell.type === 'DRAWERS' ? '' : (cell.fill ?? '')} onChange={(v) => set({ fill: (v || undefined) as ZoneCell['fill'], count: undefined })} disabled={readOnly || cell.type === 'DRAWERS'} testId="zone-fill">
          {FILLS.map((k) => (
            <option key={k || 'none'} value={k}>
              {t(`fills.${k || 'none'}`)}
            </option>
          ))}
        </SelectField>
      </FieldBox>
      <FieldBox label={cell.type === 'DRAWERS' ? t('countDrawers') : cell.fill === 'HANGING' ? t('countRails') : t('countShelves')} className="col-span-2">
        <NumField
          ariaLabel={`${t('count')}, ${where}`}
          value={countMax === undefined ? undefined : zoneCount(cell)}
          min={zoneCountMin(cell)}
          max={countMax ?? 0}
          onCommit={(v) => set({ count: v })}
          disabled={readOnly || countMax === undefined}
          placeholder="—"
          testId="zone-count"
        />
      </FieldBox>

      <FieldBox label={mm(t('height'))} className="col-span-2">
        <NumField
          ariaLabel={`${t('height')}, ${where}`}
          value={cell.heightMm}
          placeholder={rc ? String(Math.round(rc.cells[s.cell].height)) : t('auto')}
          min={ZONE_CELL_MIN_MM}
          max={MM_MAX}
          onCommit={(v) => onZones(setCellHeight(zones, s.col, s.cell, v))}
          onClear={() => onZones(setCellHeight(zones, s.col, s.cell, null))}
          disabled={readOnly || heightFixed}
          testId="zone-height"
        />
      </FieldBox>
      <FieldBox label={mm(t('width'))} className="col-span-2">
        <NumField
          ariaLabel={`${t('width')}, ${t('column', { n: s.col + 1 })}`}
          value={col.widthMm}
          placeholder={rc ? String(Math.round(rc.width)) : t('auto')}
          min={ZONE_COLUMN_MIN_MM}
          max={MM_MAX}
          onCommit={(v) => onZones(setColumnWidth(zones, s.col, v))}
          onClear={() => onZones(setColumnWidth(zones, s.col, null))}
          disabled={readOnly || widthFixed}
          testId="zone-width"
        />
      </FieldBox>
      {cell.type === 'DOOR' ? (
        <FieldBox label={t('leaves')} className="col-span-2">
          <SelectField ariaLabel={`${t('leaves')}, ${where}`} value={String(cell.doorLeaves ?? '')} onChange={(v) => set({ doorLeaves: v ? (Number(v) as 1 | 2) : undefined })} disabled={readOnly} testId="zone-leaves">
            <option value="">{t('auto')}</option>
            <option value="1">1</option>
            <option value="2">2</option>
          </SelectField>
        </FieldBox>
      ) : (
        <div className="col-span-2" />
      )}

      {cell.type !== 'OPEN' && (
        <FieldBox label={t('frontMaterial')} className="col-span-4">
          <SelectField ariaLabel={`${t('frontMaterial')}, ${where}`} value={cell.frontMaterialId ?? ''} onChange={(v) => set({ frontMaterialId: v || undefined })} disabled={readOnly} testId="zone-material">
            <option value="">{t('materialDefault')}</option>
            <MaterialOptions items={catalogItems} current={cell.frontMaterialId} catalog={catalog} groups={['SHEET', 'MDF_FINISHED']} />
          </SelectField>
        </FieldBox>
      )}
      {cell.type === 'DOOR' && s.cell > 0 && (
        <div className="col-span-2 flex items-end pb-1">
          <CheckField label={t('joinAbove')} checked={Boolean(cell.joinAbove)} onChange={(v) => set({ joinAbove: v || undefined })} disabled={readOnly} testId="zone-join" />
        </div>
      )}
    </div>
  );
}
