'use client';

import { buildPanels, type Piece3dKind, type PieceConfig3d } from '@marketplace/shared';
import type { RefObject } from 'react';
import type { Camera } from 'three';
import { cn } from '@/lib/utils';

// Marimile scrise pe model: trei linii subtiri langa muchiile piesei, cu numarul pe ele. Sunt in
// pagina, peste canvas, nu in scena: nu intra in imaginea PNG a piesei si nu costa desene in plus.
// SizeProjector (size-projector.tsx, in Canvas) doar le muta odata cu camera.

export type SizeKey = 'width' | 'height' | 'depth';
export const SIZE_KEYS: readonly SizeKey[] = ['width', 'height', 'depth'];

export interface SizeBox { min: readonly [number, number, number]; max: readonly [number, number, number] }

export function pieceSizeBox(config: PieceConfig3d, kind: Piece3dKind): SizeBox {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const p of buildPanels(config, kind)) {
    // asternutul de pe pat nu tine de masura lui
    if (p.surface === 'BEDDING') continue;
    const at = [p.x, p.y, p.z], half = [p.w / 2, p.h / 2, p.d / 2];
    for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], at[i] - half[i]); max[i] = Math.max(max[i], at[i] + half[i]); }
  }
  if (!Number.isFinite(min[0])) return { min: [-config.widthM / 2, 0, -config.depthM / 2], max: [config.widthM / 2, config.heightM, config.depthM / 2] };
  return { min, max };
}

export interface SizeLine { x1: number; y1: number; x2: number; y2: number; nx: number; ny: number; length: number }
const LINE_OFF = 9;
const LABEL_OFF = 21;
// o muchie vazuta aproape din capat nu mai are loc pentru numar
const SHORTEST = 18;

// punct din scena → px in canvas (matricele camerei sunt pe coloane, ca in three)
function project(camera: Camera, size: { width: number; height: number }, [x, y, z]: readonly [number, number, number]) {
  const v = camera.matrixWorldInverse.elements, p = camera.projectionMatrix.elements;
  const e = [0, 1, 2, 3].map((r) => v[r] * x + v[4 + r] * y + v[8 + r] * z + v[12 + r]);
  const [cx, cy, , cw] = [0, 1, 2, 3].map((r) => p[r] * e[0] + p[4 + r] * e[1] + p[8 + r] * e[2] + p[12 + r] * e[3]);
  return { x: ((cx / cw + 1) / 2) * size.width, y: ((1 - cy / cw) / 2) * size.height };
}

// Cele trei muchii de pe conturul piesei, in px, cu directia "in afara" a fiecareia.
export function sizeLines(camera: Camera, size: { width: number; height: number }, { min, max }: SizeBox): Record<SizeKey, SizeLine> {
  const mid = [0, 1, 2].map((i) => (min[i] + max[i]) / 2);
  const right = camera.position.x >= mid[0], front = camera.position.z >= mid[2];
  const near = front ? max[2] : min[2], far = front ? min[2] : max[2];
  const side = right ? max[0] : min[0], other = right ? min[0] : max[0];
  const centre = project(camera, size, [mid[0], mid[1], mid[2]]);
  const line = (from: readonly [number, number, number], to: readonly [number, number, number]): SizeLine => {
    const p = project(camera, size, from), q = project(camera, size, to);
    const length = Math.hypot(q.x - p.x, q.y - p.y);
    let nx = length ? -(q.y - p.y) / length : 0, ny = length ? (q.x - p.x) / length : 0;
    if (((p.x + q.x) / 2 - centre.x) * nx + ((p.y + q.y) / 2 - centre.y) * ny < 0) { nx = -nx; ny = -ny; }
    return { x1: p.x, y1: p.y, x2: q.x, y2: q.y, nx, ny, length };
  };
  return {
    width: line([min[0], min[1], near], [max[0], min[1], near]),
    depth: line([side, min[1], near], [side, min[1], far]),
    height: line([other, min[1], near], [other, max[1], near]),
  };
}

interface Placed { x: number; y: number; w: number }

export function placeSizes(layer: HTMLElement, lines: Record<SizeKey, SizeLine>, size: { width: number; height: number }) {
  const active = layer.dataset.active as SizeKey | undefined;
  const taken: Placed[] = [];
  const order = [...SIZE_KEYS].sort((p, q) => Number(q === active) - Number(p === active));
  for (const key of order) {
    const l = lines[key];
    const group = layer.querySelector<SVGGElement>(`[data-size-line="${key}"]`);
    const label = layer.querySelector<HTMLElement>(`[data-size-label="${key}"]`);
    if (!group || !label) continue;
    const seen = Number.isFinite(l.length) && l.length >= SHORTEST;
    group.style.visibility = seen ? '' : 'hidden';
    const ox = l.nx * LINE_OFF, oy = l.ny * LINE_OFF;
    const ends = [[l.x1 + ox, l.y1 + oy], [l.x2 + ox, l.y2 + oy]];
    const marks = group.querySelectorAll('line');
    const set = (el: SVGLineElement | undefined, x1: number, y1: number, x2: number, y2: number) => {
      if (!el) return;
      el.setAttribute('x1', x1.toFixed(1)); el.setAttribute('y1', y1.toFixed(1)); el.setAttribute('x2', x2.toFixed(1)); el.setAttribute('y2', y2.toFixed(1));
    };
    set(marks[0], ends[0][0], ends[0][1], ends[1][0], ends[1][1]);
    ends.forEach(([x, y], i) => set(marks[i + 1], x - l.nx * 4, y - l.ny * 4, x + l.nx * 4, y + l.ny * 4));
    const w = (label.textContent ?? '').length * 6.8 + 14;
    // liniile aproape verticale isi pun numarul in lateral, cu jumatate din latimea lui mai departe
    const off = LABEL_OFF + Math.abs(l.nx) * Math.max(0, w / 2 - 14);
    const x = Math.min(size.width - w / 2 - 4, Math.max(w / 2 + 4, (l.x1 + l.x2) / 2 + l.nx * off));
    const y = Math.min(size.height - 14, Math.max(14, (l.y1 + l.y2) / 2 + l.ny * off));
    const free = taken.every((o) => Math.abs(o.x - x) > (o.w + w) / 2 || Math.abs(o.y - y) > 24);
    label.style.visibility = seen && free ? 'visible' : 'hidden';
    label.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
    if (seen && free) taken.push({ x, y, w });
  }
}

export function SizeLayer({ layer, sizes, active, shown }: {
  layer: RefObject<HTMLDivElement | null>;
  sizes: { key: SizeKey; name: string; value: string }[];
  // dimensiunea la care se lucreaza: linie groasa, cu numele ei
  active: SizeKey | null;
  shown: boolean;
}) {
  return (
    <div ref={layer} aria-hidden data-testid="size-lines" data-active={active ?? undefined}
      className={cn('pointer-events-none absolute inset-0 overflow-hidden', !shown && 'hidden')}>
      <svg className="absolute inset-0 h-full w-full">
        {sizes.map(({ key }) => (
          <g key={key} data-size-line={key} style={{ visibility: 'hidden' }} className={active === key ? 'text-walnut' : 'text-ink-2'} stroke="currentColor" strokeWidth={active === key ? 2.5 : 1} strokeOpacity={active === key ? 1 : 0.6} strokeLinecap="round">
            <line /><line /><line />
          </g>
        ))}
      </svg>
      {sizes.map(({ key, name, value }) => (
        <span key={key} data-size-label={key} style={{ visibility: 'hidden' }}
          className={cn('absolute left-0 top-0 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums shadow-sm', active === key ? 'z-[1] bg-walnut text-on-walnut' : 'bg-surface/95 text-foreground')}>
          {active === key ? `${name} ${value}` : value}
        </span>
      ))}
    </div>
  );
}
