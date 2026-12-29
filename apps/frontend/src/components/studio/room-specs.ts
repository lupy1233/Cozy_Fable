import { BufferGeometry, Color, Float32BufferAttribute } from 'three';
import { openingSize, type StudioOpening, type StudioRoom, type StudioWall } from '@marketplace/shared';

// Geometria camerei (pereti, plinta, pete de soare), fara React: o singura plasa pe perete, colorata pe varfuri.

export const WALL_T = 0.09;
export const FLOOR_T = 0.12;
// cat ramane din peretele taiat de sectiune: se vad conturul camerei si locul usilor
export const STUB_H = 0.07;
const SKIRTING_H = 0.075;
const SKIRTING_T = 0.014;
const SKIRTING_COLOR = '#f4efe6';
const MIN = 0.005;

// Geometria unui perete in coordonate LOCALE: peretele sta de-a lungul axei X,
// fata interioara spre +z. `sign` converteste offsetul din lume in local.
export interface WallSpec {
  wall: StudioWall;
  pos: [number, number, number];
  rotY: number;
  // lungimea randata (N/S acopera si colturile), lungimea utila si semnul
  renderLen: number;
  innerLen: number;
  sign: 1 | -1;
  nx: number;
  nz: number;
}

export function wallSpecs(room: StudioRoom): WallSpec[] {
  const { widthM: w, depthM: d } = room;
  return [
    { wall: 'N', pos: [0, 0, -d / 2 - WALL_T / 2], rotY: 0, renderLen: w + 2 * WALL_T, innerLen: w, sign: 1, nx: 0, nz: -1 },
    { wall: 'S', pos: [0, 0, d / 2 + WALL_T / 2], rotY: Math.PI, renderLen: w + 2 * WALL_T, innerLen: w, sign: -1, nx: 0, nz: 1 },
    { wall: 'E', pos: [w / 2 + WALL_T / 2, 0, 0], rotY: -Math.PI / 2, renderLen: d, innerLen: d, sign: 1, nx: 1, nz: 0 },
    { wall: 'W', pos: [-w / 2 - WALL_T / 2, 0, 0], rotY: Math.PI / 2, renderLen: d, innerLen: d, sign: -1, nx: -1, nz: 0 },
  ];
}

export interface SolidBox { x0: number; x1: number; y0: number; y1: number }

// Zidul plin din jurul golurilor (fara CSG): segmente pe toata inaltimea, buiandrugi si parapete.
export function wallSolids(spec: Pick<WallSpec, 'renderLen' | 'sign'>, height: number, openings: readonly StudioOpening[]): SolidBox[] {
  const half = spec.renderLen / 2;
  const cuts = openings
    .map((o) => ({ cx: spec.sign * o.offset, ...openingSize(o) }))
    .filter((o) => o.cutout)
    .sort((a, b) => a.cx - b.cx);
  const solids: SolidBox[] = [];
  let cursor = -half;
  for (const { cx, w, h, sill } of cuts) {
    const left = cx - w / 2, right = cx + w / 2;
    if (left - cursor > MIN) solids.push({ x0: cursor, x1: left, y0: 0, y1: height });
    if (height - sill - h > 0.02) solids.push({ x0: left, x1: right, y0: sill + h, y1: height });
    if (sill > 0.02) solids.push({ x0: left, x1: right, y0: 0, y1: Math.min(sill, height) });
    cursor = right;
  }
  if (half - cursor > MIN) solids.push({ x0: cursor, x1: half, y0: 0, y1: height });
  return solids;
}

type Vec = [number, number, number];

export class ColoredBoxes {
  private positions: number[] = [];
  private normals: number[] = [];
  private colors: number[] = [];

  private quad(a: Vec, b: Vec, c: Vec, d: Vec, n: Vec, color: Color) {
    for (const p of [a, b, c, a, c, d]) {
      this.positions.push(...p);
      this.normals.push(...n);
      this.colors.push(color.r, color.g, color.b);
    }
  }

  // `top` = culoarea fetei de sus (taietura peretelui); lipsa = culoarea cutiei
  add(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: Color, top: Color = color): this {
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], color);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], color);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], top);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], color);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], color);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], color);
    return this;
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('normal', new Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute('color', new Float32BufferAttribute(this.colors, 3));
    return geometry;
  }
}

export function wallGeometry(spec: WallSpec, height: number, openings: readonly StudioOpening[], color: string): BufferGeometry {
  const wall = new Color(color), cut = new Color(color).multiplyScalar(0.62), skirting = new Color(SKIRTING_COLOR);
  const boxes = new ColoredBoxes();
  const inner = spec.innerLen / 2, face = WALL_T / 2;
  for (const s of wallSolids(spec, height, openings)) {
    boxes.add(s.x0, s.x1, s.y0, s.y1, -face, face, wall, s.y1 >= height - 1e-6 ? cut : wall);
    // plinta merge doar unde zidul ajunge la podea, intre colturile interioare
    const x0 = Math.max(s.x0, -inner), x1 = Math.min(s.x1, inner);
    if (s.y0 === 0 && s.y1 > SKIRTING_H * 2 && x1 - x0 > 0.02) boxes.add(x0, x1, 0, SKIRTING_H, face, face + SKIRTING_T, skirting);
  }
  return boxes.build();
}

export function wallStubGeometry(spec: WallSpec, openings: readonly StudioOpening[], color: string): BufferGeometry {
  const wall = new Color(color), cut = new Color(color).multiplyScalar(0.62);
  const boxes = new ColoredBoxes();
  // doar usile raman goluri la nivelul podelei
  for (const s of wallSolids(spec, STUB_H, openings.filter((o) => openingSize(o).sill < STUB_H)))
    if (s.y0 === 0) boxes.add(s.x0, s.x1, 0, STUB_H, -WALL_T / 2, WALL_T / 2, wall, cut);
  return boxes.build();
}

// --- Pete de soare pe podea ----------------------------------------------------------------------

interface SunVertex { x: number; z: number; u: number; v: number }
const SUN_ELEVATION = 37;
const SUN_TWIST = (17 * Math.PI) / 180;
const OUTWARD: Record<StudioWall, [number, number]> = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] };

// Directia orizontala in care merge lumina: dinspre peretele cu cele mai multe ferestre, usor din lateral.
export function sunDirection(openings: readonly StudioOpening[]): { x: number; z: number } | null {
  let x = 0, z = 0;
  for (const o of openings) {
    if (o.kind !== 'WINDOW' && o.kind !== 'WINDOW_WIDE') continue;
    const { w, h } = openingSize(o), n = OUTWARD[o.wall];
    x -= n[0] * w * h;
    z -= n[1] * w * h;
  }
  const length = Math.hypot(x, z);
  if (length < 0.05) return null;
  const c = Math.cos(SUN_TWIST), s = Math.sin(SUN_TWIST);
  return { x: (x * c + z * s) / length, z: (z * c - x * s) / length };
}

function clip(polygon: SunVertex[], axis: 'x' | 'z', limit: number, keepBelow: boolean): SunVertex[] {
  const inside = (p: SunVertex) => (keepBelow ? p[axis] <= limit : p[axis] >= limit);
  return polygon.flatMap((p, i) => {
    const q = polygon[(i + 1) % polygon.length];
    const out = inside(p) ? [p] : [];
    if (inside(p) !== inside(q)) {
      const t = (limit - p[axis]) / (q[axis] - p[axis]);
      out.push({ x: p.x + (q.x - p.x) * t, z: p.z + (q.z - p.z) * t, u: p.u + (q.u - p.u) * t, v: p.v + (q.v - p.v) * t });
    }
    return out;
  });
}

// Lumina care intra pe ferestre, proiectata pe podea si taiata la marginea camerei. null = nicio fereastra luminata.
// `elevation` = cat de sus e soarele, in grade (dimineata e mai jos, pata ajunge mai departe).
export function sunPatchGeometry(room: StudioRoom, openings: readonly StudioOpening[], elevation = SUN_ELEVATION): BufferGeometry | null {
  const sun = sunDirection(openings);
  if (!sun) return null;
  const hw = room.widthM / 2, hd = room.depthM / 2, reach = 1 / Math.tan((elevation * Math.PI) / 180);
  const positions: number[] = [], uvs: number[] = [], panes: number[] = [];
  for (const o of openings) {
    if (o.kind !== 'WINDOW' && o.kind !== 'WINDOW_WIDE') continue;
    const n = OUTWARD[o.wall];
    if (sun.x * -n[0] + sun.z * -n[1] < 0.2) continue;
    const { w, h, sill } = openingSize(o);
    const at = (along: number, y: number, u: number, v: number): SunVertex => {
      const base = n[0] === 0 ? { x: along, z: n[1] * hd } : { x: n[0] * hw, z: along };
      return { x: base.x + sun.x * y * reach, z: base.z + sun.z * y * reach, u, v };
    };
    const a = o.offset - w / 2, b = o.offset + w / 2;
    let polygon = [at(a, sill, 0, 0), at(b, sill, 1, 0), at(b, sill + h, 1, 1), at(a, sill + h, 0, 1)];
    polygon = clip(clip(clip(clip(polygon, 'x', hw, true), 'x', -hw, false), 'z', hd, true), 'z', -hd, false);
    for (let i = 1; i + 1 < polygon.length; i++)
      for (const p of [polygon[0], polygon[i], polygon[i + 1]]) {
        positions.push(p.x, 0, p.z);
        uvs.push(p.u, p.v);
        panes.push(o.kind === 'WINDOW_WIDE' ? 2 : 1);
      }
  }
  if (!positions.length) return null;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('panes', new Float32BufferAttribute(panes, 1));
  return geometry;
}
