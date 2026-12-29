'use client';

import { cn } from '@/lib/utils';
import type { WorkspaceCabinetView, WorkspacePanel } from '@/lib/quoting/types';

// OR-4 — desenul frontului unui corp, din aceleasi cifre ca pretul (layoutFromResult pe rezultatul calculului =
// layoutCabinet). Cutiile (centru x/y/z, dimensiuni w/h/d, mm) se proiecteaza pe planul frontal; se picteaza din spate
// in fata, deci fronturile acopera carcasa. Fiecare piesa ia culoarea materialului EI (materialId → colorHex din catalog;
// un front cu material propriu se vede altfel), apoi culoarea corpului. Cota verticala = inaltimea carcasei (ca in
// campul „Inaltime”), cu soclul / picioarele separat (drawing-height-label-includes-plinth).
const FALLBACK = {
  corp: 'hsl(var(--surface-3))',
  front: 'hsl(var(--surface-2))',
  sticla: 'hsl(var(--info) / 0.18)',
  // opac: la corpul de colt cele doua placi ale blatului se suprapun in desen, iar o culoare transparenta ar arata doua materiale
  blat: 'hsl(38 47% 70%)',
  pfl: 'hsl(var(--muted-2) / 0.35)',
};

const FRONT_ROLES = new Set(['DOOR', 'DRAWER_FRONT', 'FLAP', 'FRONT', 'PANEL', 'FILLER']);

export function FrontDrawing({
  view,
  carcassColor,
  frontColor,
  colorOf,
  className,
  labels,
}: {
  view: WorkspaceCabinetView | undefined;
  carcassColor?: string | null;
  frontColor?: string | null;
  colorOf?: (materialId: string) => string | null;
  className?: string;
  labels: { width: string; height: string; none: string; approximate: string; base: (mm: number) => string };
}) {
  const layout = view?.layout;
  if (!layout || !layout.panels.length) {
    return (
      <div className={className} data-testid="front-drawing-empty">
        <div className="flex h-full items-center justify-center rounded-md border border-dashed border-border-2 text-meta text-muted-foreground">{labels.none}</div>
      </div>
    );
  }
  const ps = layout.panels;
  const minX = Math.min(...ps.map((p) => p.x - p.w / 2));
  const maxX = Math.max(...ps.map((p) => p.x + p.w / 2));
  const maxY = Math.max(...ps.map((p) => p.y + p.h / 2));
  const minY = Math.min(0, ...ps.map((p) => p.y - p.h / 2));
  const W = maxX - minX;
  const H = maxY - minY;
  const pad = Math.max(W, H) * 0.08;
  const label = Math.max(W, H) * 0.055;
  const vb = `${minX - pad} ${-maxY - pad} ${W + pad * 2 + label * 1.6} ${H + pad * 2 + label * 1.6}`;
  const order = [...ps].filter((p) => p.kind !== 'pfl' || p.role === 'BACK').sort((a, b) => a.z + a.d / 2 - (b.z + b.d / 2));
  const own = (p: WorkspacePanel) => (p.materialId && colorOf ? colorOf(p.materialId) : null);
  const fill = (p: WorkspacePanel) => {
    if (p.kind === 'front') return own(p) || frontColor || FALLBACK.front;
    if (p.kind === 'corp') return own(p) || carcassColor || FALLBACK.corp;
    return FALLBACK[p.kind as keyof typeof FALLBACK] ?? FALLBACK.corp;
  };
  const base = Math.max(0, Math.round(layout.base ?? 0));
  const carcassH = Math.round(layout.height);
  const stroke = Math.max(W, H) / 260;
  return (
    <div className={cn('flex flex-col', className)}>
      {/* nota de sub desen isi ia randul din inaltimea desenului: pusa peste ea, cadea pe filele de dedesubt */}
      <svg viewBox={vb} className="min-h-0 w-full flex-1" role="img" aria-label={`${labels.width} ${Math.round(layout.width)} × ${labels.height} ${carcassH}${base ? `, ${labels.base(base)}` : ''}`} data-testid="front-drawing">
        {/* podeaua */}
        <line x1={minX - pad / 2} x2={maxX + pad / 2} y1={0} y2={0} stroke="hsl(var(--border))" strokeWidth={stroke} />
        {order.map((p, i) => {
          const x = p.x - p.w / 2;
          const y = -(p.y + p.h / 2);
          const isFront = FRONT_ROLES.has(p.role) || p.kind === 'front' || p.kind === 'sticla';
          return (
            <g key={`${p.role}-${i}`} data-role={p.role} data-kind={p.kind}>
              <rect
                x={x}
                y={y}
                width={p.w}
                height={p.h}
                fill={fill(p)}
                stroke={isFront ? 'hsl(var(--foreground) / 0.55)' : 'hsl(var(--foreground) / 0.25)'}
                strokeWidth={stroke}
                rx={isFront ? stroke * 2 : 0}
              />
              {/* balamaua: linii punctate catre partea balamalei (conventia de desen tehnic) */}
              {p.role === 'DOOR' && p.hinge && (
                <polyline
                  points={
                    p.hinge === 'LEFT'
                      ? `${x + p.w},${y} ${x},${y + p.h / 2} ${x + p.w},${y + p.h}`
                      : p.hinge === 'RIGHT'
                        ? `${x},${y} ${x + p.w},${y + p.h / 2} ${x},${y + p.h}`
                        : `${x},${y + p.h} ${x + p.w / 2},${y} ${x + p.w},${y + p.h}`
                  }
                  fill="none"
                  stroke="hsl(var(--foreground) / 0.35)"
                  strokeWidth={stroke * 0.8}
                  strokeDasharray={`${stroke * 6} ${stroke * 4}`}
                />
              )}
              {p.role === 'DRAWER_FRONT' && (
                <line x1={x + p.w * 0.35} x2={x + p.w * 0.65} y1={y + p.h * 0.2} y2={y + p.h * 0.2} stroke="hsl(var(--foreground) / 0.55)" strokeWidth={stroke * 2} strokeLinecap="round" />
              )}
            </g>
          );
        })}
        {/* cotele: latimea jos, inaltimea in dreapta */}
        <g fill="hsl(var(--muted-foreground))" fontSize={label} fontFamily="var(--font-mono)">
          <text x={(minX + maxX) / 2} y={pad * 0.4 + label} textAnchor="middle">
            {Math.round(layout.width)}
          </text>
          <text x={maxX + pad * 0.5} y={-(base + carcassH / 2)} textAnchor="start" dominantBaseline="middle" data-testid="drawing-height">
            {carcassH}
          </text>
          {base > 0 && (
            <text x={maxX + pad * 0.5} y={-base / 2} textAnchor="start" dominantBaseline="middle" fontSize={label * 0.75} data-testid="drawing-base">
              +{base}
            </text>
          )}
        </g>
      </svg>
      {layout.approximate && <div className="mt-0.5 shrink-0 text-micro text-muted-foreground">{labels.approximate}</div>}
    </div>
  );
}
