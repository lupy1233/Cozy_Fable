import { panelLook, type SceneRoom, type SceneVisuals } from '@marketplace/pricing';

/* OR-7a — cadrul 3D trimis clientului (D-OR-9): vederea axonometrica a camerei, ca SVG, transformata in PNG de acelasi
   Chrome al documentelor (fara WebGL pe server: productia nu are placa video, iar o captura urcata din browser ar incalca
   regula OR-6 „imaginile sunt generate de server”). Piesele sunt cutii paralele cu axele: se deseneaza cele trei fete
   vazute, din spate in fata (`drawOrder`), cu culorile din catalog si umbrire pe fete.
   Camera desenata de client in Studio (inchisa, cu goluri si culori): peretii vazuti din spate nu se deseneaza (ar acoperi
   camera), podeaua si peretii au culorile lui, usile si ferestrele stau la locul lor, iar cadrul cuprinde toata camera. */

type V3 = [number, number, number];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** camera venita din Studio 3D */
const isClientRoom = (room: Pick<SceneRoom, 'openings' | 'colors'>): boolean => Boolean(room.colors || room.openings?.length);

/** directia privirii: din fata, de sus, din partea fara perete lateral (peretele din dreapta → privim din stanga).
 *  In camera inchisa a clientului: din coltul din care se vad cele mai multe corpuri din fata (la egalitate, ca de obicei). */
export function viewDirection(room: Pick<SceneRoom, 'walls'> & Partial<Pick<SceneRoom, 'items' | 'openings' | 'colors'>>): V3 {
  if (isClientRoom(room) && room.items?.length) {
    const corners: V3[] = [[-0.75, -0.62, -1], [0.75, -0.62, -1], [-0.75, -0.62, 1], [0.75, -0.62, 1]];
    const facing = corners.map((v) => room.items!.filter((it) => {
      const a = (it.placement.rot * Math.PI) / 180;
      return Math.sin(a) * v[0] + Math.cos(a) * v[2] < 0;
    }).length);
    return norm(corners[facing.indexOf(Math.max(...facing))]);
  }
  const hasRight = room.walls.some((w) => w.x0 === w.x1 && w.x0 > 0);
  const hasLeft = room.walls.some((w) => w.x0 === w.x1 && w.x0 <= 0);
  const side = hasRight && !hasLeft ? 1 : -1;     // privitorul sta pe +X (side = -1) sau pe -X (side = 1)
  return norm([side * 0.75, -0.62, -1]);
}

function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(v * f))));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/* tocul, foaia si geamul golurilor (aceleasi tonuri ca in Studio) */
const OPENING_LOOK = { frame: '#f6f1e8', leaf: '#8a6544', glass: '#cfe0e6', socket: '#fbfaf7' };

type Cuboid = Pick<SceneRoom['panels'][number], 'x' | 'y' | 'z' | 'w' | 'h' | 'd'>;

/* Ordinea exacta compara fiecare pereche de cutii, iar desenul se face in bucla de evenimente a serverului: peste atatea piese
   intr-o camera (peste 100 de corpuri) ramane ordinea dupa adancime, de cateva zeci de milisecunde oricat de mare e camera */
export const MAX_EXACT_ORDER_PANELS = 1500;

/** marginile unei liste oricat de lungi (Math.min(...lista) cade la zeci de mii de numere) */
function span(values: Iterable<number>): [number, number] {
  let lo = Infinity, hi = -Infinity;
  for (const v of values) { if (v < lo) lo = v; if (v > hi) hi = v; }
  return [lo, hi];
}

/** Ordinea de desen, din spate in fata (indecsi). Doua cutii paralele cu axele au mereu un plan care le desparte: cea aflata
 *  dincolo de el (privind pe directia `v`) se deseneaza prima. Adancimea mijlocului singura greseste la corpurile late: usa
 *  unei coloane are mijlocul mai departe decat politele coloanei vecine si ajungea sub ele. */
export function drawOrder(panels: readonly Cuboid[], v: V3): number[] {
  const R = norm(cross(v, [0, 1, 0])), U = norm(cross(R, v));
  const items = panels.map((p) => {
    const c: V3 = [p.x, p.y, p.z], half: V3 = [p.w / 2, p.h / 2, p.d / 2];
    const reach = (a: V3) => Math.abs(a[0]) * half[0] + Math.abs(a[1]) * half[1] + Math.abs(a[2]) * half[2];
    return { c, half, depth: dot(c, v), sx: dot(c, R), sy: dot(c, U), rx: reach(R), ry: reach(U) };
  });
  if (items.length > MAX_EXACT_ORDER_PANELS) return [...items.keys()].sort((a, b) => items[b].depth - items[a].depth);
  const after: number[][] = items.map(() => []);
  const waits = items.map(() => 0);
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    const a = items[i], b = items[j];
    // nu se acopera pe desen → ordinea lor nu conteaza
    if (Math.abs(a.sx - b.sx) >= a.rx + b.rx - 0.5 || Math.abs(a.sy - b.sy) >= a.ry + b.ry - 0.5) continue;
    let aFar = false, bFar = false, least = Infinity, tie = 0;
    for (const k of [0, 1, 2] as const) {
      const gap = Math.abs(a.c[k] - b.c[k]) - a.half[k] - b.half[k];
      const far = (a.c[k] - b.c[k]) * v[k];
      if (gap >= -0.5) { if (far > 0) aFar = true; else bFar = true; } else if (-gap < least) { least = -gap; tie = far; }
    }
    // cutii care intra una in alta (spatele in falt): dupa axa pe care intra cel mai putin
    if (!aFar && !bFar) { aFar = tie > 0; bFar = !aFar; }
    if (aFar === bFar) continue;
    const [first, last] = aFar ? [i, j] : [j, i];
    after[first].push(last);
    waits[last]++;
  }
  const out: number[] = [];
  const left = new Set(items.keys());
  while (left.size) {
    // cea mai indepartata dintre cutiile libere (un cerc de cutii, foarte rar, se rupe la fel)
    let next = -1, free = false;
    for (const i of left) {
      const ready = waits[i] === 0;
      if (next < 0 || (ready && !free) || (ready === free && items[i].depth > items[next].depth)) { next = i; free = ready; }
    }
    left.delete(next);
    out.push(next);
    for (const j of after[next]) waits[j]--;
  }
  return out;
}

export interface AxonometricOptions { widthPx: number; byCategory?: boolean; labels?: boolean }

/** SVG-ul unei camere; intoarce si inaltimea in px (pentru PNG). */
export function axonometricSvg(room: SceneRoom, visuals: SceneVisuals, opts: AxonometricOptions): { svg: string; width: number; height: number } {
  const v = viewDirection(room);
  const up: V3 = [0, 1, 0];
  const R = norm(cross(v, up));
  const U = norm(cross(R, v));
  const proj = (p: V3): [number, number] => [dot(p, R), -dot(p, U)];

  type Poly = { pts: [number, number][]; fill: string; stroke: string; depth: number };
  const polys: Poly[] = [];
  // podeaua si peretii (in spatele mobilierului)
  const { min, max } = room.bounds;
  const pad = 300;
  if (isClientRoom(room)) {
    const xs = room.walls.flatMap((w) => [w.x0, w.x1]), zs = room.walls.flatMap((w) => [w.z0, w.z1]);
    const [x0, x1, z0, z1] = xs.length ? [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)] : [min[0], max[0], min[2], max[2]];
    const floorColor = room.colors?.floor ?? '#efe9df', wallColor = room.colors?.wall ?? '#f7f4ee';
    polys.push({ pts: ([[x0, 0, z0], [x1, 0, z0], [x1, 0, z1], [x0, 0, z1]] as V3[]).map(proj), fill: floorColor, stroke: shade(floorColor, 0.85), depth: Infinity });
    for (const w of room.walls) {
      const len = Math.hypot(w.x1 - w.x0, w.z1 - w.z0) || 1;
      const ux = (w.x1 - w.x0) / len, uz = (w.z1 - w.z0) / len;
      // normala spre mijlocul camerei; peretele vazut din spate nu se deseneaza
      const side = -uz * ((x0 + x1) / 2 - w.x0) + ux * ((z0 + z1) / 2 - w.z0) >= 0 ? 1 : -1;
      const n: V3 = [-uz * side, 0, ux * side];
      if (dot(n, v) >= 0) continue;
      const on = (u: number, y: number): V3 => [w.x0 + ux * u, y, w.z0 + uz * u];
      const rect = (u0: number, u1: number, y0: number, y1: number, fill: string, stroke = shade(fill, 0.8)) =>
        polys.push({ pts: [on(u0, y0), on(u1, y0), on(u1, y1), on(u0, y1)].map(proj), fill, stroke, depth: Infinity });
      const tone = Math.abs(n[2]) > 0.5 ? 1 : 0.94;
      rect(0, len, 0, w.height, shade(wallColor, tone), shade(wallColor, 0.82));
      for (const o of room.openings ?? []) {
        if (o.wall !== w.id) continue;
        const u0 = o.offset, u1 = o.offset + o.width, y0 = o.sill, y1 = o.sill + o.height;
        if (o.kind === 'OUTLET') { rect(u0, u1, y0, y1, OPENING_LOOK.socket); continue; }
        const door = o.kind === 'DOOR' || o.kind === 'DOOR_DOUBLE';
        const bar = Math.min(60, o.width / 6, o.height / 6);
        rect(u0, u1, y0, y1, OPENING_LOOK.frame);
        // ca in Studio: usa si fereastra au o foaie, usa dubla si fereastra lata au doua
        const leaves = o.kind === 'DOOR' || o.kind === 'WINDOW' ? 1 : 2;
        const lw = (o.width - bar * (leaves + 1)) / leaves;
        for (let i = 0; i < leaves; i++) rect(u0 + bar + i * (lw + bar), u0 + bar + i * (lw + bar) + lw, door ? 0 : y0 + bar, y1 - bar, door ? OPENING_LOOK.leaf : OPENING_LOOK.glass);
      }
    }
  } else {
    const floor: V3[] = [[min[0] - pad, 0, min[2] - 0], [max[0] + pad, 0, min[2]], [max[0] + pad, 0, max[2] + pad], [min[0] - pad, 0, max[2] + pad]];
    polys.push({ pts: floor.map(proj), fill: '#efe9df', stroke: 'none', depth: Infinity });
    for (const w of room.walls) {
      const quad: V3[] = [[w.x0, 0, w.z0], [w.x1, 0, w.z1], [w.x1, w.height, w.z1], [w.x0, w.height, w.z0]];
      polys.push({ pts: quad.map(proj), fill: '#f7f4ee', stroke: '#ddd5c8', depth: Infinity });
    }
  }
  const background = polys.length;

  // piesele: cutii, din spate in fata
  for (const i of drawOrder(room.panels, v)) {
    const p = room.panels[i];
    const look = panelLook(p, visuals, Boolean(opts.byCategory));
    const hx = p.w / 2, hy = p.h / 2, hz = p.d / 2;
    const faces: { n: V3; c: V3[]; f: number }[] = [
      { n: [0, 1, 0], f: 1.0, c: [[-hx, hy, -hz], [hx, hy, -hz], [hx, hy, hz], [-hx, hy, hz]] },
      { n: [0, -1, 0], f: 0.6, c: [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, hz]] },
      { n: [0, 0, 1], f: 0.9, c: [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]] },
      { n: [0, 0, -1], f: 0.7, c: [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, hy, -hz], [-hx, hy, -hz]] },
      { n: [1, 0, 0], f: 0.78, c: [[hx, -hy, -hz], [hx, -hy, hz], [hx, hy, hz], [hx, hy, -hz]] },
      { n: [-1, 0, 0], f: 0.78, c: [[-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz]] },
    ];
    const glass = look.kind === 'GLASS' && !look.mirrorGlass;
    for (const face of faces) {
      if (dot(face.n, v) >= 0) continue;   // fata nu se vede
      const pts = face.c.map((c) => proj([p.x + c[0], p.y + c[1], p.z + c[2]]));
      polys.push({ pts, fill: shade(look.color, face.f), stroke: shade(look.color, 0.55), depth: 0, ...(glass ? { glass: true } : {}) } as Poly);
    }
  }

  // incadrarea
  const all = polys.slice(isClientRoom(room) ? 0 : background).flatMap((q) => q.pts);
  const frame = all.length ? all : polys.flatMap((q) => q.pts);
  const [x0, x1] = span(frame.map((q) => q[0])), [y0, y1] = span(frame.map((q) => q[1]));
  const spanX = Math.max(1, x1 - x0), spanY = Math.max(1, y1 - y0);
  const margin = 0.06 * Math.max(spanX, spanY);
  const vbX = x0 - margin, vbY = y0 - margin, vbW = spanX + 2 * margin, vbH = spanY + 2 * margin;
  const height = Math.max(200, Math.round((opts.widthPx * vbH) / vbW));
  const stroke = Math.max(vbW, vbH) / 1400;
  const n = (a: number) => (Math.round(a * 10) / 10).toString();
  const path = (q: Poly) => `M${q.pts.map((pt) => `${n(pt[0])} ${n(pt[1])}`).join('L')}Z`;
  const body = polys.map((q) => `<path d="${path(q)}" fill="${q.fill}"${(q as Poly & { glass?: boolean }).glass ? ' fill-opacity="0.45"' : ''} stroke="${q.stroke}" stroke-width="${n(stroke)}" stroke-linejoin="round"/>`).join('');

  // numerele corpurilor (ca in legenda), pe fata fiecarei bucati
  let labels = '';
  if (opts.labels !== false) {
    const font = Math.max(vbW, vbH) * 0.018;
    const seen = new Set<string>();
    const byItem = new Map<number, SceneRoom['panels']>();
    for (const p of room.panels) { const own = byItem.get(p.item); if (own) own.push(p); else byItem.set(p.item, [p]); }
    room.items.forEach((it, idx) => {
      const ps = byItem.get(idx) ?? [];
      if (!ps.length) return;
      const cx = ps.reduce((s, p) => s + p.x, 0) / ps.length;
      const top = span(ps.map((p) => p.y + p.h / 2))[1], low = span(ps.map((p) => p.y - p.h / 2))[0];
      const cy = top - Math.min(400, (top - low) / 2);
      const cz = span(ps.map((p) => p.z + p.d / 2))[1];
      const key = `${it.nr}:${it.copy}`;
      if (seen.has(key)) return;
      seen.add(key);
      const [sx, sy] = proj([cx, cy, cz]);
      labels += `<circle cx="${n(sx)}" cy="${n(sy)}" r="${n(font * 0.85)}" fill="#ffffff" fill-opacity="0.9" stroke="#6d451f" stroke-width="${n(stroke * 1.5)}"/><text x="${n(sx)}" y="${n(sy + font * 0.35)}" font-size="${n(font)}" text-anchor="middle" fill="#6d451f">${it.nr}</text>`;
    });
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${opts.widthPx}" height="${height}" viewBox="${n(vbX)} ${n(vbY)} ${n(vbW)} ${n(vbH)}" font-family="Arial, sans-serif">${body}${labels}</svg>`;
  return { svg, width: opts.widthPx, height };
}
