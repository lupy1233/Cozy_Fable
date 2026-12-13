import { panelLook, type SceneRoom, type SceneVisuals } from '@marketplace/pricing';

/* OR-7a — cadrul 3D trimis clientului (D-OR-9): vederea axonometrica a camerei, ca SVG, transformata in PNG de acelasi
   Chrome al documentelor (fara WebGL pe server: productia nu are placa video, iar o captura urcata din browser ar incalca
   regula OR-6 „imaginile sunt generate de server”). Piesele sunt cutii paralele cu axele: se deseneaza cele trei fete
   vazute, din spate in fata (ordinea cutiilor dupa adancime), cu culorile din catalog si umbrire pe fete. */

type V3 = [number, number, number];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** directia privirii: din fata, de sus, din partea fara perete lateral (peretele din dreapta → privim din stanga) */
export function viewDirection(room: Pick<SceneRoom, 'walls'>): V3 {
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

export interface AxonometricOptions { widthPx: number; byCategory?: boolean; labels?: boolean }

/** SVG-ul unei camere; intoarce si inaltimea in px (pentru PNG). */
export function axonometricSvg(room: SceneRoom, visuals: SceneVisuals, opts: AxonometricOptions): { svg: string; width: number; height: number } {
  const v = viewDirection(room);
  const up: V3 = [0, 1, 0];
  const R = norm(cross(v, up));
  const U = norm(cross(R, v));
  const proj = (p: V3): [number, number] => [dot(p, R), -dot(p, U)];
  const depth = (p: V3) => dot(p, v);

  type Poly = { pts: [number, number][]; fill: string; stroke: string; depth: number };
  const polys: Poly[] = [];
  // podeaua si peretii (in spatele mobilierului)
  const { min, max } = room.bounds;
  const pad = 300;
  const floor: V3[] = [[min[0] - pad, 0, min[2] - 0], [max[0] + pad, 0, min[2]], [max[0] + pad, 0, max[2] + pad], [min[0] - pad, 0, max[2] + pad]];
  polys.push({ pts: floor.map(proj), fill: '#efe9df', stroke: 'none', depth: Infinity });
  for (const w of room.walls) {
    const quad: V3[] = [[w.x0, 0, w.z0], [w.x1, 0, w.z1], [w.x1, w.height, w.z1], [w.x0, w.height, w.z0]];
    polys.push({ pts: quad.map(proj), fill: '#f7f4ee', stroke: '#ddd5c8', depth: Infinity });
  }
  const background = polys.length;

  // piesele: cutii, din spate in fata
  const boxes = room.panels.map((p) => {
    const look = panelLook(p, visuals, Boolean(opts.byCategory));
    return { p, look, d: depth([p.x, p.y, p.z]) };
  }).sort((a, b) => b.d - a.d);
  for (const { p, look } of boxes) {
    const hx = p.w / 2, hy = p.h / 2, hz = p.d / 2;
    const faces: { n: V3; c: V3[]; f: number }[] = [
      { n: [0, 1, 0], f: 1.0, c: [[-hx, hy, -hz], [hx, hy, -hz], [hx, hy, hz], [-hx, hy, hz]] },
      { n: [0, -1, 0], f: 0.6, c: [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, hz]] },
      { n: [0, 0, 1], f: 0.9, c: [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]] },
      { n: [0, 0, -1], f: 0.7, c: [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, hy, -hz], [-hx, hy, -hz]] },
      { n: [1, 0, 0], f: 0.78, c: [[hx, -hy, -hz], [hx, -hy, hz], [hx, hy, hz], [hx, hy, -hz]] },
      { n: [-1, 0, 0], f: 0.78, c: [[-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz]] },
    ];
    const glass = look.kind === 'GLASS';
    for (const face of faces) {
      if (dot(face.n, v) >= 0) continue;   // fata nu se vede
      const pts = face.c.map((c) => proj([p.x + c[0], p.y + c[1], p.z + c[2]]));
      polys.push({ pts, fill: shade(look.color, face.f), stroke: shade(look.color, 0.55), depth: 0, ...(glass ? { glass: true } : {}) } as Poly);
    }
  }

  // incadrarea
  const all = polys.slice(background).flatMap((q) => q.pts);
  const frame = all.length ? all : polys.flatMap((q) => q.pts);
  const xs = frame.map((q) => q[0]), ys = frame.map((q) => q[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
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
    room.items.forEach((it, idx) => {
      const ps = room.panels.filter((p) => p.item === idx);
      if (!ps.length) return;
      const cx = ps.reduce((s, p) => s + p.x, 0) / ps.length;
      const cy = Math.max(...ps.map((p) => p.y + p.h / 2)) - Math.min(400, (Math.max(...ps.map((p) => p.y + p.h / 2)) - Math.min(...ps.map((p) => p.y - p.h / 2))) / 2);
      const cz = Math.max(...ps.map((p) => p.z + p.d / 2));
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
