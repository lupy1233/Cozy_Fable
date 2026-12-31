import { production } from '@marketplace/pricing';
import { BufferGeometry, Float32BufferAttribute, ShapeUtils, Vector2 } from 'three';
import type { Vec3 } from './viewer-model';

/* Productie — placa reala cu gaurile ei, fara biblioteca de operatii booleene: cele sase fete sunt poligoane cu gauri rotunde,
   iar fiecare gaura are peretele si fundul ei. Coordonatele sunt ale placii (u, v, w), in metri; locul in corp il da pose.ts.
   Suprafata e inchisa (normalele spre afara materialului), deci sectiunea arata plin doar vopsind spatele fetelor.
   Locasul excentricului si canalul boltului se intalnesc: canalul se opreste in peretele locasului, iar peretele are gura lui.
   Locasul care iese prin muchie (polita fixa) musca din conturul fetei si lasa o fereastra in muchie. */

export const M = 0.001; // mm → m

/** felul suprafetei (aInfo.x), citit de material */
export const ZONE = { FACE: 0, BAND: 1, RAW: 2, BORE: 3 } as const;

export interface OpRange { op: number; start: number; count: number }
export interface BoardGeometry {
  geometry: BufferGeometry;
  /** varfurile fiecarei prelucrari (perete + fund), la coada geometriei */
  ranges: OpRange[];
  boreStart: number;
  boreCount: number;
  triangles: number;
}
export type BoardShape = Pick<production.ProductionPart, 'length' | 'width' | 'thickness' | 'edges' | 'ops'> & { materialKind?: string };

type HoleOp = production.HoleOp;
type GrooveOp = production.GrooveOp;
type FaceId = production.FaceId;

const NORMALS: Record<FaceId, Vec3> = { A: [0, 0, 1], B: [0, 0, -1], L1: [0, -1, 0], L2: [0, 1, 0], W1: [-1, 0, 0], W2: [1, 0, 0] };
/* pe ce directii cresc p si q pe fiecare fata, in (u, v, w) */
const P_AXIS: Record<FaceId, 0 | 1 | 2> = { A: 0, B: 0, L1: 0, L2: 0, W1: 1, W2: 1 };
const Q_AXIS: Record<FaceId, 0 | 1 | 2> = { A: 1, B: 1, L1: 2, L2: 2, W1: 2, W2: 2 };
const OPPOSITE: Record<FaceId, FaceId> = { A: 'B', B: 'A', L1: 'L2', L2: 'L1', W1: 'W2', W2: 'W1' };
const EPS = 0.02;

/* numar par: varfurile canalului sunt simetrice fata de axul lui (vezi gura din peretele locasului) */
export const segmentsFor = (d: number): number => Math.max(16, Math.min(44, 2 * Math.round((Math.PI * d) / 4.4)));

class Writer {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly face: number[] = [];
  readonly info: number[] = [];
  get count(): number { return this.position.length / 3; }

  /* triunghi cu fata spre normala ceruta (ordinea varfurilor se intoarce singura) */
  triangle(pts: readonly [Vec3, Vec3, Vec3], normals: readonly [Vec3, Vec3, Vec3], face: readonly [number[], number[], number[]], info: number[]): void {
    const [a, b, c] = pts;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * nx + ny * ny + nz * nz < 1e-12) return;
    const s = [0, 1, 2].map((i) => normals[0][i] + normals[1][i] + normals[2][i]);
    const order = nx * s[0] + ny * s[1] + nz * s[2] >= 0 ? [0, 1, 2] : [0, 2, 1];
    for (const i of order) {
      this.position.push(pts[i][0] * M, pts[i][1] * M, pts[i][2] * M);
      this.normal.push(normals[i][0], normals[i][1], normals[i][2]);
      this.face.push(face[i][0], face[i][1], face[i][2], face[i][3]);
      this.info.push(info[0], info[1], info[2], info[3]);
    }
  }
  quad(p: readonly [Vec3, Vec3, Vec3, Vec3], n: readonly [Vec3, Vec3, Vec3, Vec3], f: readonly [number[], number[], number[], number[]], info: number[]): void {
    this.triangle([p[0], p[1], p[2]], [n[0], n[1], n[2]], [f[0], f[1], f[2]], info);
    this.triangle([p[0], p[2], p[3]], [n[0], n[2], n[3]], [f[0], f[2], f[3]], info);
  }
}

/* ------------------------------ gaurile ------------------------------ */
interface Bore {
  op: HoleOp;
  index: number;
  r: number;
  /** unghiurile varfurilor de pe cerc; aceleasi pe fata, pe perete si pe fund */
  angles: number[];
  /** canalul boltului care intra in locasul asta (doar la excentric) */
  channel?: Bore;
  /** locasul in care se opreste canalul (doar la canalul boltului) */
  pocket?: Bore;
  /** locasul iese prin muchia asta, intre cotele a si z de-a lungul ei; `angles` are atunci doar varfurile din placa, de la o margine la alta */
  open?: { edge: production.EdgeId; a: number; z: number };
  cut: boolean;
}
const uniform = (n: number): number[] => Array.from({ length: n }, (_, i) => (i / n) * Math.PI * 2);
const TAU = Math.PI * 2;
const wrap = (a: number): number => ((a % TAU) + TAU) % TAU;

/* deplasarea laterala a canalului fata de axul locasului si partea dinspre muchie, in planul fetei A / B */
function meeting(pocket: Bore, channel: Bore): { x0: number; dist: (b: BoardShape) => number; toward: number } {
  const c = pocket.op, e = channel.op;
  switch (e.face) {
    case 'W1': return { x0: e.p - c.q, dist: () => c.p, toward: Math.PI };
    case 'W2': return { x0: e.p - c.q, dist: (b) => b.length - c.p, toward: 0 };
    case 'L1': return { x0: e.p - c.p, dist: () => c.q, toward: -Math.PI / 2 };
    default: return { x0: e.p - c.p, dist: (b) => b.width - c.q, toward: Math.PI / 2 };
  }
}
/* pozitia laterala (de-a lungul lui p al muchiei) a unui punct de pe cercul locasului */
const lateral = (face: FaceId, r: number, a: number): number => (face === 'W1' || face === 'W2' ? r * Math.sin(a) : r * Math.cos(a));

/* iese printr-o singura muchie, cu centrul in placa: se taie curat; altfel ramane pata, ca orice cerc care nu se poate decupa */
function openUp(b: BoardShape, bore: Bore): void {
  const { op, r } = bore;
  if (!op.open || op.through || (op.face !== 'A' && op.face !== 'B')) return;
  const sides: { edge: production.EdgeId; dist: number; toward: number; at: number; along: number }[] = [
    { edge: 'W1', dist: op.p, toward: Math.PI, at: op.q, along: b.width }, { edge: 'W2', dist: b.length - op.p, toward: 0, at: op.q, along: b.width },
    { edge: 'L1', dist: op.q, toward: -Math.PI / 2, at: op.p, along: b.length }, { edge: 'L2', dist: b.width - op.q, toward: Math.PI / 2, at: op.p, along: b.length },
  ];
  const crossed = sides.filter((s) => s.dist < r + EPS), s = crossed[0];
  if (crossed.length !== 1 || s.dist <= EPS || s.dist > r - EPS) return;
  const half = Math.sqrt(r * r - s.dist * s.dist), gap = Math.acos(s.dist / r);
  if (s.at - half < EPS || s.at + half > s.along - EPS) return;
  const inside = bore.angles.map((a) => wrap(a - s.toward)).filter((a) => a > gap + 0.02 && a < TAU - gap - 0.02).sort((x, y) => x - y);
  bore.angles = [gap, ...inside, TAU - gap].map((a) => a + s.toward);
  bore.open = { edge: s.edge, a: s.at - half, z: s.at + half };
}

function boresOf(b: BoardShape): Bore[] {
  const bores: Bore[] = [];
  b.ops.forEach((op, index) => { if (op.kind === 'HOLE' && op.d > 0) bores.push({ op, index, r: op.d / 2, angles: uniform(segmentsFor(op.d)), cut: true }); });
  for (const bore of bores) openUp(b, bore);
  for (const pocket of bores) {
    if (pocket.op.purpose !== 'CAM' || (pocket.op.face !== 'A' && pocket.op.face !== 'B')) continue;
    const channel = bores.find((x) => x.op.purpose === 'CAM_BOLT_EDGE' && x.op.jointId !== undefined && x.op.jointId === pocket.op.jointId && production.isEdge(x.op.face));
    if (!channel) continue;
    const { x0, dist, toward } = meeting(pocket, channel);
    const lo = (x0 - channel.r) / pocket.r, hi = (x0 + channel.r) / pocket.r;
    /* se taie exact doar cand canalul intra intreg in locas si ajunge la el */
    if (lo <= -0.98 || hi >= 0.98 || channel.op.depth < dist(b) - pocket.r) continue;
    const w0 = pocket.op.face === 'A' ? b.thickness - pocket.op.depth : 0, w1 = pocket.op.face === 'A' ? b.thickness : pocket.op.depth;
    if (channel.op.q - channel.r < w0 - 0.01 || channel.op.q + channel.r > w1 + 0.01) continue;
    pocket.channel = channel;
    channel.pocket = pocket;
    /* pe cercul locasului, in dreptul gurii: exact varfurile cercului canalului, ca suprafata sa se inchida fara crapaturi */
    const base = toward === 0 || Math.abs(toward) === Math.PI ? 'sin' : 'cos', n = channel.angles.length;
    const extra: number[] = [];
    for (let k = 0; k <= n / 2; k++) {
      const x = (x0 + channel.r * Math.cos((k / n) * TAU)) / pocket.r;
      const a = base === 'sin' ? (toward === 0 ? Math.asin(x) : Math.PI - Math.asin(x)) : (toward > 0 ? Math.acos(x) : -Math.acos(x));
      extra.push(wrap(a));
    }
    pocket.angles = [...pocket.angles.filter((a) => !insideMouth(pocket, channel, a, x0, toward)), ...extra].sort((p, q) => p - q);
  }
  return bores;
}
function insideMouth(pocket: Bore, channel: Bore, a: number, x0: number, toward: number): boolean {
  return Math.cos(a - toward) > 0 && Math.abs(lateral(channel.op.face, pocket.r, a) - x0) <= channel.r;
}

/* ------------------------------ canalele (frezari) ------------------------------ */
interface Recess { op: GrooveOp; index: number; u0: number; u1: number; v0: number; v1: number; openU0: boolean; openU1: boolean; openV0: boolean; openV1: boolean }
function recessesOf(b: BoardShape): Recess[] {
  const out: Recess[] = [];
  b.ops.forEach((op, index) => {
    if (op.kind !== 'GROOVE' || op.width <= 0 || op.depth <= 0) return;
    const alongU = Math.abs(op.v1 - op.v0) < 0.01, alongV = Math.abs(op.u1 - op.u0) < 0.01;
    if (alongU === alongV) return; // doar canale paralele cu o muchie
    const h = op.width / 2;
    const u = alongU ? [Math.min(op.u0, op.u1), Math.max(op.u0, op.u1)] : [op.u0 - h, op.u0 + h];
    const v = alongU ? [op.v0 - h, op.v0 + h] : [Math.min(op.v0, op.v1), Math.max(op.v0, op.v1)];
    const r: Recess = { op, index, openU0: u[0] <= EPS, openU1: u[1] >= b.length - EPS, openV0: v[0] <= EPS, openV1: v[1] >= b.width - EPS,
      u0: Math.max(EPS, u[0]), u1: Math.min(b.length - EPS, u[1]), v0: Math.max(EPS, v[0]), v1: Math.min(b.width - EPS, v[1]) };
    if (r.u1 - r.u0 > 0.5 && r.v1 - r.v0 > 0.5 && op.depth < b.thickness - 0.1) out.push(r);
  });
  return out;
}

/* ------------------------------ fetele ------------------------------ */
interface Circle { bore: Bore; p: number; q: number }
function circlesOn(face: FaceId, bores: Bore[]): Circle[] {
  return bores.filter((b) => b.op.face === face || (b.op.through && OPPOSITE[b.op.face] === face)).map((bore) => ({ bore, p: bore.op.p, q: bore.op.q }));
}
/* cercurile care nu se pot taia curat (ies din fata, se ating intre ele sau de un canal) raman pete inchise la culoare */
function markCuts(b: BoardShape, bores: Bore[], recesses: Recess[]): void {
  for (const face of production.FACE_IDS) {
    const size = production.faceSize(b, face), circles = circlesOn(face, bores);
    circles.forEach((c, i) => {
      const r = c.bore.r;
      if (!c.bore.open && (c.p - r < EPS || c.q - r < EPS || c.p + r > size.p - EPS || c.q + r > size.q - EPS)) c.bore.cut = false;
      for (let j = 0; j < i; j++) if (circles[j].bore.cut && Math.hypot(circles[j].p - c.p, circles[j].q - c.q) < circles[j].bore.r + r + EPS) c.bore.cut = false;
      if (face === 'A' || face === 'B') for (const g of recesses) if (g.op.face === face && c.p + r > g.u0 && c.p - r < g.u1 && c.q + r > g.v0 && c.q - r < g.v1) c.bore.cut = false;
      /* gaura din muchie care da in fereastra unui locas deschis */
      for (const { open, op } of bores) if (open?.edge === face && c.p + r > open.a - EPS && c.p - r < open.z + EPS && (op.face === 'A' ? c.q + r > b.thickness - op.depth - EPS : c.q - r < op.depth + EPS)) c.bore.cut = false;
    });
  }
}

const rim = (bore: Bore): Vector2[] => bore.angles.map((a) => new Vector2(bore.op.p + bore.r * Math.cos(a), bore.op.q + bore.r * Math.sin(a)));
/* conturul unei fete, muscat unde un locas iese prin muchie; se parcurge in sens trigonometric, deci arcul musca in sens invers */
function faceOutline(face: FaceId, P: number, Q: number, bores: Bore[]): Vector2[] {
  const bites = (edge: production.EdgeId, dir: 1 | -1) => bores.filter((x) => x.cut && x.op.face === face && x.open?.edge === edge).sort((x, y) => dir * (x.open!.a - y.open!.a)).flatMap((x) => rim(x).reverse());
  return [new Vector2(0, 0), ...bites('L1', 1), new Vector2(P, 0), ...bites('W2', 1), new Vector2(P, Q), ...bites('L2', -1), new Vector2(0, Q), ...bites('W1', -1)];
}

/* conturul unei muchii, cu crestaturile canalelor si ferestrele locasurilor care ies in ea */
function edgeOutline(b: BoardShape, face: FaceId, recesses: Recess[], bores: Bore[]): Vector2[] {
  const { p: P, q: Q } = production.faceSize(b, face);
  const notch = (side: 'A' | 'B') => recesses.filter((r) => r.op.face === side && (face === 'W1' ? r.openU0 : face === 'W2' ? r.openU1 : face === 'L1' ? r.openV0 : r.openV1))
    .map((r) => ({ a: face === 'W1' || face === 'W2' ? r.v0 : r.u0, z: face === 'W1' || face === 'W2' ? r.v1 : r.u1, depth: r.op.depth }))
    .concat(bores.flatMap((x) => (x.cut && x.op.face === side && x.open?.edge === face ? [{ a: x.open.a, z: x.open.z, depth: x.op.depth }] : []))).sort((x, y) => x.a - y.a);
  const out = [new Vector2(0, 0)];
  for (const n of notch('B')) out.push(new Vector2(n.a, 0), new Vector2(n.a, n.depth), new Vector2(n.z, n.depth), new Vector2(n.z, 0));
  out.push(new Vector2(P, 0), new Vector2(P, Q));
  for (const n of notch('A').reverse()) out.push(new Vector2(n.z, Q), new Vector2(n.z, Q - n.depth), new Vector2(n.a, Q - n.depth), new Vector2(n.a, Q));
  out.push(new Vector2(0, Q));
  return out;
}

function writeFace(w: Writer, b: BoardShape, face: FaceId, bores: Bore[], recesses: Recess[]): void {
  const size = production.faceSize(b, face), edge = production.isEdge(face), n = NORMALS[face];
  const outline = edge ? edgeOutline(b, face, recesses, bores) : faceOutline(face, size.p, size.q, bores);
  const holes = circlesOn(face, bores).filter((c) => c.bore.cut && !c.bore.open).map((c) => rim(c.bore));
  if (!edge) for (const r of recesses) if (r.op.face === face) holes.push([new Vector2(r.u0, r.v0), new Vector2(r.u1, r.v0), new Vector2(r.u1, r.v1), new Vector2(r.u0, r.v1)]);
  /* cantul gros (2 mm) se vede ca o dunga pe fata: un bit pe fiecare latura (W1, W2, L1, L2) */
  const thick = (e: production.EdgeId) => (b.edges[e] === '2' ? 1 : 0);
  const mask = edge ? 0 : thick('W1') + 2 * thick('W2') + 4 * thick('L1') + 8 * thick('L2');
  /* MDF-ul vopsit nu are cant: muchiile lui sunt vopsite ca fata; sticla si PFL-ul raman cu muchia lor */
  const banded = edge && (b.edges[face as production.EdgeId] !== '' || b.materialKind === 'mdf');
  const info = [edge ? (banded ? ZONE.BAND : ZONE.RAW) : ZONE.FACE, mask, -1, -1];
  const all = [...outline, ...holes.flat()];
  for (const [i, j, k] of ShapeUtils.triangulateShape(outline, holes)) {
    const pts = [all[i], all[j], all[k]];
    const at = pts.map((v) => production.facePointLocal(b, face, v.x, v.y)) as [Vec3, Vec3, Vec3];
    const f = pts.map((v) => [v.x, v.y, size.p, size.q]) as [number[], number[], number[]];
    w.triangle(at, [n, n, n], f, info);
  }
}

/* punctul de pe peretele gaurii, la unghiul a si adancimea s */
function wallPoint(b: BoardShape, op: HoleOp, r: number, a: number, s: number): Vec3 {
  const p = production.facePointLocal(b, op.face, op.p + r * Math.cos(a), op.q + r * Math.sin(a)), n = NORMALS[op.face];
  return [p[0] - n[0] * s, p[1] - n[1] * s, p[2] - n[2] * s];
}
function wallNormal(face: FaceId, a: number): Vec3 {
  const n: Vec3 = [0, 0, 0];
  n[P_AXIS[face]] = -Math.cos(a);
  n[Q_AXIS[face]] = -Math.sin(a);
  return n;
}

function writeBore(w: Writer, b: BoardShape, bore: Bore): void {
  const { op, r, angles } = bore, depth = op.through ? production.faceSize(b, op.face).depth : op.depth;
  const info = [ZONE.BORE, 0, production.HOLE_PURPOSES.indexOf(op.purpose), bore.index];
  const f = (s: number) => [s, depth, op.d, 0];
  const n = NORMALS[op.face];
  if (!bore.cut) {
    /* gura nu s-a putut decupa: o pata rotunda, putin deasupra fetei */
    const c = production.facePointLocal(b, op.face, op.p, op.q).map((x, i) => x + n[i] * 0.05) as Vec3;
    angles.forEach((a, i) => w.triangle([c, wallPoint(b, op, r, a, -0.05), wallPoint(b, op, r, angles[(i + 1) % angles.length], -0.05)], [n, n, n], [f(depth), f(depth), f(depth)], info));
    return;
  }
  const meet = bore.channel ? meeting(bore, bore.channel) : null;
  const stop = bore.pocket ? meeting(bore.pocket, bore) : null;
  /* cat de adanc merge peretele la unghiul a: canalul boltului se opreste in peretele locasului */
  const end = (a: number): number => {
    if (!stop || !bore.pocket) return depth;
    const x = op.p + r * Math.cos(a) - (op.p - stop.x0);
    const R = bore.pocket.r;
    return Math.abs(x) >= R ? depth : Math.min(depth, stop.dist(b) - Math.sqrt(R * R - x * x));
  };
  /* gura canalului in peretele locasului: intre adancimile lo si hi (masurate de la gura locasului) */
  const mouth = (a: number): [number, number] | null => {
    if (!meet || !bore.channel) return null;
    const c = bore.channel, x = lateral(c.op.face, r, a) - meet.x0;
    if (Math.cos(a - meet.toward) <= 0 || Math.abs(x) > c.r + 1e-6) return null;
    const h = Math.sqrt(Math.max(0, c.r * c.r - x * x)), s = op.face === 'A' ? b.thickness - c.op.q : c.op.q;
    return [s - h, s + h];
  };
  const strip = (a0: number, a1: number, s0: [number, number], s1: [number, number]) => {
    const n0 = wallNormal(op.face, a0), n1 = wallNormal(op.face, a1);
    w.quad([wallPoint(b, op, r, a0, s0[0]), wallPoint(b, op, r, a1, s1[0]), wallPoint(b, op, r, a1, s1[1]), wallPoint(b, op, r, a0, s0[1])],
      [n0, n1, n1, n0], [f(s0[0]), f(s1[0]), f(s1[1]), f(s0[1])], info);
  };
  angles.forEach((a0, i) => {
    if (bore.open && i + 1 === angles.length) return; // fereastra din muchie
    const a1 = i + 1 < angles.length ? angles[i + 1] : angles[0] + TAU;
    const m0 = mouth(a0), m1 = mouth(a1), mid = mouth((a0 + a1) / 2);
    if (m0 && m1 && mid) { strip(a0, a1, [0, m0[0]], [0, m1[0]]); strip(a0, a1, [m0[1], depth], [m1[1], depth]); } else strip(a0, a1, [0, end(a0)], [0, end(a1)]);
  });
  if (op.through || bore.pocket) return;
  const c = production.facePointLocal(b, op.face, op.p, op.q), bottom: Vec3 = [c[0] - n[0] * depth, c[1] - n[1] * depth, c[2] - n[2] * depth];
  angles.forEach((a, i) => w.triangle([bottom, wallPoint(b, op, r, a, depth), wallPoint(b, op, r, angles[(i + 1) % angles.length], depth)], [n, n, n], [f(depth), f(depth), f(depth)], info));
}

function writeRecess(w: Writer, b: BoardShape, r: Recess): void {
  const { op, u0, u1, v0, v1 } = r, face = op.face, n = NORMALS[face];
  const info = [ZONE.BORE, 0, production.HOLE_PURPOSES.length, r.index];
  const at = (u: number, v: number, s: number): Vec3 => { const p = production.facePointLocal(b, face, u, v); return [p[0] - n[0] * s, p[1] - n[1] * s, p[2] - n[2] * s]; };
  const f = (s: number) => [s, op.depth, op.width, 0], D = op.depth;
  w.quad([at(u0, v0, D), at(u1, v0, D), at(u1, v1, D), at(u0, v1, D)], [n, n, n, n], [f(D), f(D), f(D), f(D)], info);
  const side = (a: [number, number], c: [number, number], normal: Vec3) => w.quad([at(a[0], a[1], 0), at(c[0], c[1], 0), at(c[0], c[1], D), at(a[0], a[1], D)], [normal, normal, normal, normal], [f(0), f(0), f(D), f(D)], info);
  if (!r.openV0) side([u0, v0], [u1, v0], [0, 1, 0]);
  if (!r.openV1) side([u0, v1], [u1, v1], [0, -1, 0]);
  if (!r.openU0) side([u0, v0], [u0, v1], [1, 0, 0]);
  if (!r.openU1) side([u1, v0], [u1, v1], [-1, 0, 0]);
}

export function createBoardGeometry(b: BoardShape): BoardGeometry {
  const w = new Writer(), bores = boresOf(b), recesses = recessesOf(b);
  markCuts(b, bores, recesses);
  for (const face of production.FACE_IDS) writeFace(w, b, face, bores, recesses);
  const boreStart = w.count, ranges: OpRange[] = [];
  for (const bore of bores) { const start = w.count; writeBore(w, b, bore); ranges.push({ op: bore.index, start, count: w.count - start }); }
  for (const r of recesses) { const start = w.count; writeRecess(w, b, r); ranges.push({ op: r.index, start, count: w.count - start }); }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(w.position, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(w.normal, 3));
  geometry.setAttribute('aFace', new Float32BufferAttribute(w.face, 4));
  geometry.setAttribute('aInfo', new Float32BufferAttribute(w.info, 4));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return { geometry, ranges, boreStart, boreCount: w.count - boreStart, triangles: w.count / 3 };
}
