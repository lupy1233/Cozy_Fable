/* Productie: geometria placilor (axe, trecerea placa ↔ corp, fetele). Doar axe drepte: nicio placa nu sta oblic. */
import type { AxisDir, EdgeId, FaceId, HoleOp, PartFrame, Vec3 } from './types';

export interface Box3 { min: Vec3; max: Vec3 }
export interface BoardGeometry { frame: PartFrame; length: number; width: number; thickness: number }

const VECTORS: Record<AxisDir, Vec3> = {
  '+X': [1, 0, 0], '-X': [-1, 0, 0], '+Y': [0, 1, 0], '-Y': [0, -1, 0], '+Z': [0, 0, 1], '-Z': [0, 0, -1],
};
export const axisVector = (a: AxisDir): Vec3 => VECTORS[a];
export const axisIndex = (a: AxisDir): 0 | 1 | 2 => (a[1] === 'X' ? 0 : a[1] === 'Y' ? 1 : 2);
export const axisSign = (a: AxisDir): 1 | -1 => (a[0] === '+' ? 1 : -1);
export const opposite = (a: AxisDir): AxisDir => ((a[0] === '+' ? '-' : '+') + a[1]) as AxisDir;

export function cross(a: AxisDir, b: AxisDir): AxisDir {
  const x = VECTORS[a], y = VECTORS[b];
  const v: Vec3 = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
  const i = v.findIndex((c) => c !== 0);
  if (i < 0) throw new Error(`cross: axe paralele (${a}, ${b})`);
  return ((v[i] > 0 ? '+' : '-') + 'XYZ'[i]) as AxisDir;
}

/* cadrul placii care umple cutia data, cu directiile u (lungime) si v (latime) */
export function frameFromBox(box: Box3, u: AxisDir, v: AxisDir): PartFrame {
  const n = cross(u, v);
  const origin: Vec3 = [0, 0, 0];
  for (const a of [u, v, n]) { const i = axisIndex(a); origin[i] = axisSign(a) > 0 ? box.min[i] : box.max[i]; }
  return { origin, u, v, n };
}

export function localToWorld(frame: PartFrame, p: Vec3): Vec3 {
  const out: Vec3 = [frame.origin[0], frame.origin[1], frame.origin[2]];
  out[axisIndex(frame.u)] += axisSign(frame.u) * p[0];
  out[axisIndex(frame.v)] += axisSign(frame.v) * p[1];
  out[axisIndex(frame.n)] += axisSign(frame.n) * p[2];
  return out;
}

export function worldToLocal(frame: PartFrame, p: Vec3): Vec3 {
  const at = (a: AxisDir) => axisSign(a) * (p[axisIndex(a)] - frame.origin[axisIndex(a)]);
  return [at(frame.u), at(frame.v), at(frame.n)];
}

export function boxOf(b: BoardGeometry): Box3 {
  const a = b.frame.origin, c = localToWorld(b.frame, [b.length, b.width, b.thickness]);
  return {
    min: [Math.min(a[0], c[0]), Math.min(a[1], c[1]), Math.min(a[2], c[2])],
    max: [Math.max(a[0], c[0]), Math.max(a[1], c[1]), Math.max(a[2], c[2])],
  };
}

/* normala fetei, spre afara placii */
export function faceNormal(frame: PartFrame, face: FaceId): AxisDir {
  switch (face) {
    case 'A': return frame.n;
    case 'B': return opposite(frame.n);
    case 'L1': return opposite(frame.v);
    case 'L2': return frame.v;
    case 'W1': return opposite(frame.u);
    default: return frame.u;
  }
}
export function faceByNormal(frame: PartFrame, dir: AxisDir): FaceId {
  for (const f of ['A', 'B', 'L1', 'L2', 'W1', 'W2'] as FaceId[]) if (faceNormal(frame, f) === dir) return f;
  throw new Error(`faceByNormal: ${dir}`);
}
export const isEdge = (f: FaceId): f is EdgeId => f !== 'A' && f !== 'B';

/* dimensiunile fetei in coordonatele (p, q) ale gaurilor si adancimea materialului in spatele ei */
export function faceSize(b: Pick<BoardGeometry, 'length' | 'width' | 'thickness'>, face: FaceId): { p: number; q: number; depth: number } {
  if (face === 'A' || face === 'B') return { p: b.length, q: b.width, depth: b.thickness };
  if (face === 'L1' || face === 'L2') return { p: b.length, q: b.thickness, depth: b.width };
  return { p: b.width, q: b.thickness, depth: b.length };
}

/* punctul (p, q) de pe fata, in coordonatele placii */
export function facePointLocal(b: Pick<BoardGeometry, 'length' | 'width' | 'thickness'>, face: FaceId, p: number, q: number): Vec3 {
  switch (face) {
    case 'A': return [p, q, b.thickness];
    case 'B': return [p, q, 0];
    case 'L1': return [p, 0, q];
    case 'L2': return [p, b.width, q];
    case 'W1': return [0, p, q];
    default: return [b.length, p, q];
  }
}
/* gaura in sistemul corpului: gura ei si directia in care intra burghiul */
export function holeInWorld(b: BoardGeometry, op: HoleOp): { mouth: Vec3; dir: AxisDir; bottom: Vec3 } {
  const mouth = localToWorld(b.frame, facePointLocal(b, op.face, op.p, op.q));
  const dir = opposite(faceNormal(b.frame, op.face));
  const bottom: Vec3 = [mouth[0], mouth[1], mouth[2]];
  bottom[axisIndex(dir)] += axisSign(dir) * op.depth;
  return { mouth, dir, bottom };
}
/* un punct din corp, in coordonatele (p, q) ale unei fete (proiectat pe ea) */
export function pointOnFace(frame: PartFrame, face: FaceId, world: Vec3): { p: number; q: number } {
  const [u, v, w] = worldToLocal(frame, world);
  if (face === 'A' || face === 'B') return { p: u, q: v };
  if (face === 'L1' || face === 'L2') return { p: u, q: w };
  return { p: v, q: w };
}

export const round1 = (x: number): number => Math.round(x * 10) / 10;
export const round2 = (x: number): number => Math.round(x * 100) / 100;
/* fara „-0” in fisiere si in semnaturi */
export const clean = (x: number, digits = 2): number => { const f = 10 ** digits; const r = Math.round(x * f) / f; return r === 0 ? 0 : r; };
