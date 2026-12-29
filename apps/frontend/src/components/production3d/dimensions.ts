import { M } from './board-geometry';
import type { Vec3, ViewerModel } from './viewer-model';

/* Productie — cotele aratate in 3D: gabaritul (latime, inaltime de la podea, adancimea carcasei) si golurile utile dintre
   placi. Cotele sunt cele reale, in mm; liniile sunt in metri, pentru scena. */

export interface Dimension { kind: 'OUTER' | 'INNER'; value: number; from: Vec3; to: Vec3; /** pe ce directie stau capetele liniei */ tick: Vec3 }

const VERTICAL = new Set(['SIDE', 'DIVIDER', 'TABLE_LEG']);
const LEVEL = new Set(['BOTTOM', 'TOP', 'RAIL', 'SHELF', 'FIXED_SHELF', 'TABLE_TOP']);
const MIN_GAP = 30;

export function dimensionsOf(model: ViewerModel): Dimension[] {
  const { cabinet, boards, bounds } = model, { W, H, D, plinth } = cabinet;
  if (!boards.length) return [];
  const out: Dimension[] = [];
  const carcass = boards.filter((b) => VERTICAL.has(b.part.kind) || LEVEL.has(b.part.kind));
  const loose = !carcass.length;
  const x0 = loose ? bounds.min[0] : -W / 2, x1 = loose ? bounds.max[0] : W / 2, y1 = loose ? bounds.max[1] : plinth + H, y0 = loose ? bounds.min[1] : 0;
  const z0 = loose ? bounds.min[2] : -D / 2, z1 = loose ? bounds.max[2] : D / 2, front = bounds.max[2] + 70, side = bounds.max[0] + 70;
  /* coltul: cate o latime pe fiecare brat, pe muchia lui din spate, deasupra; adancimea la capatul primului brat. Puse in
     jurul corpului intreg, liniile ar trece prin placi de care nu tin, iar bratul al doilea ar ramane fara cota. Inaltimea sta la capatul
     bratului al doilea: in stanga ar trece peste usa cand corpul e privit din fata */
  if (cabinet.shape === 'colt' && !loose) {
    const top = bounds.max[1] + 40, left = bounds.min[0] - 70, end = Math.max(...carcass.map((b) => b.box.max[2]));
    out.push({ kind: 'OUTER', value: x1 - x0, from: [x0, top, z0], to: [x1, top, z0], tick: [0, 1, 0] });
    out.push({ kind: 'OUTER', value: end - z0, from: [bounds.max[0], top, z0], to: [bounds.max[0], top, end], tick: [0, 1, 0] });
    out.push({ kind: 'OUTER', value: y1, from: [bounds.max[0] + 40, 0, end], to: [bounds.max[0] + 40, y1, end], tick: [1, 0, 0] });
    out.push({ kind: 'OUTER', value: z1 - z0, from: [left, 0, z0], to: [left, 0, z1], tick: [1, 0, 0] });
    return out.map(metres);
  }
  out.push({ kind: 'OUTER', value: x1 - x0, from: [x0, y0, front], to: [x1, y0, front], tick: [0, 0, 1] });
  out.push({ kind: 'OUTER', value: y1 - y0, from: [side, y0, z1], to: [side, y1, z1], tick: [1, 0, 0] });
  if (!loose) out.push({ kind: 'OUTER', value: z1 - z0, from: [side, y0, z0], to: [side, y0, z1], tick: [1, 0, 0] });
  if (loose) return out.map(metres);

  /* golurile: intre placile verticale vecine, iar pe fiecare coloana intre placile orizontale vecine; in planul din fata al politelor */
  const walls = carcass.filter((b) => VERTICAL.has(b.part.kind)).sort((a, b) => a.box.min[0] - b.box.min[0]);
  const z = D / 2 - 45;
  const columns = new Map<string, { x0: number; x1: number; y0: number; y1: number }>();
  walls.forEach((a, i) => {
    const next = walls.slice(i + 1).find((b) => b.box.min[0] >= a.box.max[0] - 1 && Math.min(a.box.max[1], b.box.max[1]) - Math.max(a.box.min[1], b.box.min[1]) > 60);
    if (!next || next.box.min[0] - a.box.max[0] < MIN_GAP) return;
    columns.set(`${Math.round(a.box.max[0])}:${Math.round(next.box.min[0])}`, { x0: a.box.max[0], x1: next.box.min[0], y0: Math.max(a.box.min[1], next.box.min[1]), y1: Math.min(a.box.max[1], next.box.max[1]) });
  });
  for (const c of columns.values()) {
    const mid = (c.x0 + c.x1) / 2, levels = carcass.filter((b) => LEVEL.has(b.part.kind) && b.box.min[0] < mid && b.box.max[0] > mid && b.box.max[1] > c.y0 - 40 && b.box.min[1] < c.y1 + 40).sort((a, b) => a.box.min[1] - b.box.min[1]);
    const gaps: [number, number][] = [];
    levels.forEach((a, i) => { const b = levels[i + 1]; if (b && b.box.min[1] - a.box.max[1] >= MIN_GAP) gaps.push([a.box.max[1], b.box.min[1]]); });
    const at = c.x0 + Math.min(70, (c.x1 - c.x0) * 0.2);
    for (const [a, b] of gaps) out.push({ kind: 'INNER', value: b - a, from: [at, a, z], to: [at, b, z], tick: [1, 0, 0] });
    const tall = [...gaps].sort((a, b) => b[1] - b[0] - (a[1] - a[0]))[0] ?? [c.y0, c.y1];
    out.push({ kind: 'INNER', value: c.x1 - c.x0, from: [c.x0, tall[0] + (tall[1] - tall[0]) * 0.42, z], to: [c.x1, tall[0] + (tall[1] - tall[0]) * 0.42, z], tick: [0, 1, 0] });
  }
  return out.map(metres);
}
const metres = (d: Dimension): Dimension => ({ ...d, from: d.from.map((x) => x * M) as Vec3, to: d.to.map((x) => x * M) as Vec3 });

/** segmentele de desenat: linia si capetele ei */
export function dimensionSegments(d: Dimension, tick = 0.012): number[] {
  const t = d.tick.map((x) => x * tick), end = (p: Vec3) => [p[0] - t[0], p[1] - t[1], p[2] - t[2], p[0] + t[0], p[1] + t[1], p[2] + t[2]];
  return [...d.from, ...d.to, ...end(d.from), ...end(d.to)];
}
