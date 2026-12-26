/* Productie: verificarea independenta a trecerii piesa → masa (programs.ts). O placa oglindita se strica fara sa se vada pe
   ecran, asa ca aici nu se foloseste nicio functie din programs.ts / geometry.ts la calcul: miscarea rigida a placii se reface
   doar din ce scrie programul (fata de sus + ce muchie sta pe fiecare latura a mesei), se cere determinant +1, apoi fiecare
   gaura din program se duce inapoi pe piesa si se compara cu gaura ceruta (gura, directie, fund). */
import { describe, expect, it } from 'vitest';
import { holeInWorld, localToWorld } from '../src/production/geometry';
import { programPartEdges, programsFor, type CncProgram, type TableEdge } from '../src/production/programs';
import type { AxisDir, EdgeBand, EdgeBands, EdgeId, FaceId, GrooveOp, HoleOp, HolePurpose, MachiningOp, PartFrame, ProductionPart } from '../src/production/types';

/* ------------------------------ geometrie proprie ------------------------------ */
type V3 = [number, number, number];
type M3 = [V3, V3, V3];                                   // coloanele = axele mesei vazute din placa
const add = (a: V3, b: V3, k = 1): V3 => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]];
const neg = (a: V3): V3 => [0 - a[0], 0 - a[1], 0 - a[2]];
const crossV = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const det = (m: M3): number => dot(m[0], crossV(m[1], m[2]));
const mulM = (m: M3, p: V3): V3 => add(add([m[0][0] * p[0], m[0][1] * p[0], m[0][2] * p[0]], m[1], p[1]), m[2], p[2]);

/* directia in care se pleaca de la o muchie spre muchia opusa, in axele placii (u, v, w) */
const INWARD: Record<EdgeId, V3> = { W1: [1, 0, 0], W2: [-1, 0, 0], L1: [0, 1, 0], L2: [0, -1, 0] };
const FACING: Record<EdgeId, EdgeId> = { W1: 'W2', W2: 'W1', L1: 'L2', L2: 'L1' };

interface Raw { min: V3; max: V3 }                        // placa asezata pe masa, in cotele piesei finite
interface Rigid { r: M3; o: V3 }                          // punct pe piesa = o + r · punct pe masa

/* miscarea rigida, doar din muchiile de pe masa si fata de sus */
function rebuild(program: CncProgram, raw: Raw): Rigid {
  const e = program.edges;
  expect(e.RIGHT, 'dreapta = muchia opusa celei din stanga').toBe(FACING[e.LEFT]);
  expect(e.TOP, 'sus = muchia opusa celei de jos').toBe(FACING[e.BOTTOM]);
  const x = INWARD[e.LEFT], y = INWARD[e.BOTTOM], z: V3 = program.faceUp === 'A' ? [0, 0, 1] : [0, 0, -1];
  const r: M3 = [x, y, z];
  /* coltul mesei (0, 0, 0): pe muchiile din stanga si de jos, pe fata de dedesubt */
  const o = [0, 1, 2].map((k) => {
    const dir = x[k] + y[k] + z[k];
    return dir > 0 ? raw.min[k] : raw.max[k];
  }) as V3;
  return { r, o };
}
const toPart = (t: Rigid, p: V3): V3 => add(t.o, mulM(t.r, p));

/* ------------------------------ ce cere piesa (din contractul types.ts) ------------------------------ */
const OUTWARD: Record<FaceId, V3> = { A: [0, 0, 1], B: [0, 0, -1], L1: [0, -1, 0], L2: [0, 1, 0], W1: [-1, 0, 0], W2: [1, 0, 0] };
interface Bore { mouth: V3; dir: V3; bottom: V3 }
function wanted(part: Pick<ProductionPart, 'length' | 'width' | 'thickness'>, o: HoleOp, bandAtMouth: number): Bore {
  const mouth: V3 = o.face === 'A' ? [o.p, o.q, part.thickness] : o.face === 'B' ? [o.p, o.q, 0]
    : o.face === 'L1' ? [o.p, 0, o.q] : o.face === 'L2' ? [o.p, part.width, o.q]
      : o.face === 'W1' ? [0, o.p, o.q] : [part.length, o.p, o.q];
  const dir = neg(OUTWARD[o.face]);
  const depth = o.through ? part.thickness : o.depth;
  return { mouth: add(mouth, dir, bandAtMouth), dir, bottom: add(mouth, dir, depth) };
}
/* ce face programul, dus inapoi pe piesa */
const TABLE_INTO: Record<TableEdge, V3> = { LEFT: [1, 0, 0], RIGHT: [-1, 0, 0], BOTTOM: [0, 1, 0], TOP: [0, -1, 0] };
function made(program: CncProgram, t: Rigid): { bores: { bore: Bore; d: number; through: boolean; purpose: string; jointId?: string }[]; grooves: { a: V3; b: V3; width: number; depth: number; purpose: string }[] } {
  const bore = (mouth: V3, dir: V3, depth: number): Bore => ({ mouth: toPart(t, mouth), dir: mulM(t.r, dir), bottom: toPart(t, add(mouth, dir, depth)) });
  const bores = program.drills.map((h) => ({ bore: bore([h.x, h.y, program.lz], [0, 0, -1], h.depth), d: h.d, through: h.through, purpose: h.purpose, ...(h.jointId ? { jointId: h.jointId } : {}) }));
  const sides = program.sideDrills.map((h) => ({ bore: bore([h.x, h.y, h.z], TABLE_INTO[h.edge], h.depth), d: h.d, through: false, purpose: h.purpose, ...(h.jointId ? { jointId: h.jointId } : {}) }));
  const grooves = program.grooves.map((g) => ({ a: toPart(t, [g.x0, g.y0, program.lz]), b: toPart(t, [g.x1, g.y1, program.lz]), width: g.width, depth: g.depth, purpose: g.purpose }));
  return { bores: [...bores, ...sides], grooves };
}
const r3 = (x: number): number => { const v = Math.round(x * 1000) / 1000; return v === 0 ? 0 : v; };
const key3 = (p: V3): string => p.map(r3).join(',');
/* gaura de trecere e aceeasi din ambele parti: capetele fara ordine */
function boreKey(b: Bore, d: number, through: boolean, purpose: string, jointId?: string): string {
  const ends = [key3(b.mouth), key3(b.bottom)];
  if (through) ends.sort();
  return `${through ? 'T' : `H${key3(b.dir)}`}|${ends.join('>')}|${d}|${purpose}|${jointId ?? ''}`;
}

/* ------------------------------ piese generate ------------------------------ */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const EDGE_IDS: EdgeId[] = ['L1', 'L2', 'W1', 'W2'];
const DIRS: AxisDir[] = ['+X', '-X', '+Y', '-Y', '+Z', '-Z'];
const vec = (a: AxisDir): V3 => ['X', 'Y', 'Z'].map((c) => (a[1] === c ? (a[0] === '+' ? 1 : -1) : 0)) as V3;
const dirOf = (v: V3): AxisDir => DIRS.find((d) => key3(vec(d)) === key3(v)) as AxisDir;
/* toate cele 24 de asezari drepte ale unui cadru de mana dreapta */
const FRAMES: { u: AxisDir; v: AxisDir; n: AxisDir }[] = DIRS.flatMap((u) => DIRS.filter((v) => v[1] !== u[1]).map((v) => ({ u, v, n: dirOf(crossV(vec(u), vec(v))) })));

type TestPart = Pick<ProductionPart, 'id' | 'length' | 'width' | 'cutLength' | 'cutWidth' | 'thickness' | 'edges' | 'ops'>;
const PURPOSES: HolePurpose[] = ['CAM', 'CAM_BOLT_EDGE', 'DOWEL_FACE', 'SHELF_PIN', 'OTHER'];
function makePart(rand: () => number, size: [number, number, number], edges: EdgeBands, faces: 'BOTH' | 'A' | 'B' | 'SIDES'): TestPart {
  const [length, width, thickness] = size;
  const between = (a: number, b: number) => Math.round((a + rand() * (b - a)) * 10) / 10;
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)];
  const band = (e: EdgeId) => (edges[e] === '2' ? 2 : 0);
  const ops: MachiningOp[] = [];
  const hole = (face: FaceId, p: number, q: number, depth: number, through = false): void => {
    ops.push({ kind: 'HOLE', face, p, q, d: pick([5, 8, 15, 35]), depth, ...(through ? { through } : {}), purpose: pick(PURPOSES), ...(rand() < 0.5 ? { jointId: `j${ops.length}` } : {}) });
  };
  const count = (n: number) => 1 + Math.floor(rand() * n);
  for (const face of ['A', 'B'] as const) {
    if (faces !== 'BOTH' && faces !== face) continue;
    for (let i = count(5); i > 0; i -= 1) hole(face, between(20, length - 20), between(20, width - 20), between(2, thickness - 1));
    if (rand() < 0.4) {
      const alongU = rand() < 0.5, c = alongU ? between(20, width - 20) : between(20, length - 20);
      const [a, b] = rand() < 0.5 ? [0, alongU ? length : width] : [30, (alongU ? length : width) - 30];
      const g: GrooveOp = { kind: 'GROOVE', face, u0: alongU ? a : c, v0: alongU ? c : a, u1: alongU ? b : c, v1: alongU ? c : b, width: 4, depth: between(1, thickness - 1), purpose: 'BACK' };
      ops.push(g);
    }
  }
  for (let i = Math.floor(rand() * 3); i > 0; i -= 1) hole(pick(['A', 'B'] as const), between(20, length - 20), between(20, width - 20), thickness, true);
  for (const face of EDGE_IDS) for (let i = Math.floor(rand() * 3); i > 0; i -= 1) hole(face, between(10, (face[0] === 'L' ? length : width) - 10), between(1, thickness - 1), between(10, 38));
  return {
    id: 'C1-05', length, width, thickness, edges, ops,
    cutLength: length - band('W1') - band('W2'), cutWidth: width - band('L1') - band('L2'),
  };
}

/* ------------------------------ verificarea unei piese ------------------------------ */
function verify(part: TestPart, flipAxis: 'SHORT' | 'LONG', programSize: 'FINISHED' | 'CUT'): CncProgram[] {
  const programs = programsFor(part, { flipAxis, programSize });
  const cut = programSize === 'CUT';
  const band = (e: EdgeId) => (cut && part.edges[e] === '2' ? 2 : 0);
  const raw: Raw = { min: [band('W1'), band('L1'), 0], max: [part.length - band('W2'), part.width - band('L2'), part.thickness] };
  const size: V3 = [0, 1, 2].map((k) => raw.max[k] - raw.min[k]) as V3;
  const label = `${part.length}x${part.width}x${part.thickness} ${JSON.stringify(part.edges)} ${flipAxis} ${programSize}`;

  const done: string[] = [], doneGrooves: string[] = [];
  const placed = programs.map((program, i) => {
    /* antetul programului */
    expect([program.partId, program.side, program.sides, program.name], label).toEqual([part.id, i + 1, programs.length, i === 0 ? part.id : `${part.id}_2`]);
    expect(program.flip, label).toBe(programs.length > 1 ? flipAxis : null);
    expect(program.lx, label).toBeGreaterThanOrEqual(program.ly);
    /* rotatie adevarata: axele placii pe masa sunt un reper de mana dreapta */
    const t = rebuild(program, raw);
    expect(det(t.r), `${label} det`).toBe(1);
    expect([program.lx, program.ly, program.lz], label).toEqual(t.r.map((c) => r3(Math.abs(dot(c, size)))));
    expect(program.rotated, label).toBe(program.edges.LEFT[0] === 'L');
    /* tot ce scrie programul e pe placa */
    for (const h of program.drills) expect(h.x >= 0 && h.x <= program.lx && h.y >= 0 && h.y <= program.ly && h.depth > 0 && h.depth <= program.lz, label).toBe(true);
    for (const h of program.sideDrills) {
      const on = { LEFT: h.x === 0, RIGHT: h.x === program.lx, BOTTOM: h.y === 0, TOP: h.y === program.ly }[h.edge];
      expect(on && h.z > 0 && h.z < program.lz, `${label} ${h.edge}`).toBe(true);
    }
    /* gaurile laterale si cele de trecere se fac o singura data, in primul program */
    if (i > 0) expect([program.sideDrills.length, program.drills.filter((h) => h.through).length], label).toEqual([0, 0]);
    const out = made(program, t);
    done.push(...out.bores.map((b) => boreKey(b.bore, b.d, b.through, b.purpose, b.jointId)));
    doneGrooves.push(...out.grooves.map((g) => `${key3(g.a)}>${key3(g.b)}|${g.width}|${g.depth}|${g.purpose}`));
    return t;
  });

  /* fiecare prelucrare a piesei apare exact o data, in acelasi loc din material */
  const holes = part.ops.filter((o): o is HoleOp => o.kind === 'HOLE'), grooves = part.ops.filter((o): o is GrooveOp => o.kind === 'GROOVE');
  const want = holes.map((o) => boreKey(wanted(part, o, o.face === 'A' || o.face === 'B' ? 0 : band(o.face)), o.d, !!o.through, o.purpose, o.jointId));
  expect(done.sort(), label).toEqual(want.sort());
  const z = (f: 'A' | 'B') => (f === 'A' ? part.thickness : 0);
  const wantGrooves = grooves.map((o) => `${key3([o.u0, o.v0, z(o.face)])}>${key3([o.u1, o.v1, z(o.face)])}|${o.width}|${o.depth}|${o.purpose}`);
  expect(doneGrooves.sort(), label).toEqual(wantGrooves.sort());

  /* intoarcerea de la fata 1 la fata 2 = jumatate de tura peste latura spusa in program: x' = lx − x sau y' = ly − y */
  if (placed.length === 2) {
    const [a, b] = programs, probe: V3 = [31, 17, 5];
    const onPart = toPart(placed[1], probe);
    const inFirst: V3 = flipAxis === 'SHORT' ? [a.lx - probe[0], probe[1], a.lz - probe[2]] : [probe[0], a.ly - probe[1], a.lz - probe[2]];
    expect(key3(toPart(placed[0], inFirst)), label).toBe(key3(onPart));
    expect(b.faceUp, label).not.toBe(a.faceUp);
    /* la SHORT aceeasi muchie ramane la opritorul de jos, la LONG aceeasi latura ramane in stanga */
    expect(flipAxis === 'SHORT' ? b.edges.BOTTOM : b.edges.LEFT, label).toBe(flipAxis === 'SHORT' ? a.edges.BOTTOM : a.edges.LEFT);
  }
  return programs;
}

const SIZES: [number, number, number][] = [
  [720, 560, 18], [560, 720, 18], [600, 600, 18], [2070, 100, 18], [100, 2070, 16], [564, 560, 18], [560, 564, 18], [396.5, 397, 19], [300, 180, 3], [64, 61, 36],
];
const subsets = (seed: number): EdgeBands[] => {
  const rand = rng(seed);
  return Array.from({ length: 16 }, (_, m) => Object.fromEntries(EDGE_IDS.map((e, k) => [e, m & (1 << k) ? '2' : rand() < 0.5 ? '' : '0.4'])) as Record<EdgeId, EdgeBand>);
};

describe('productie — programul de masina (piesa → masa)', () => {
  it('24 de cadre drepte de mana dreapta', () => {
    expect(FRAMES.length).toBe(24);
    expect(new Set(FRAMES.map((f) => `${f.u}${f.v}${f.n}`)).size).toBe(24);
    for (const f of FRAMES) expect(det([vec(f.u), vec(f.v), vec(f.n)])).toBe(1);
  });

  it('nicio piesa oglindita: orice proportii, orice cant, ambele intoarceri, ambele cote de program', () => {
    const rand = rng(20261225);
    let programs = 0, two = 0, holes = 0;
    for (const size of SIZES) for (const edges of subsets(size[0] * 7 + size[1])) for (const faces of ['BOTH', 'A', 'B', 'SIDES'] as const) {
      const part = makePart(rand, size, edges, faces);
      for (const flip of ['SHORT', 'LONG'] as const) for (const cote of ['FINISHED', 'CUT'] as const) {
        const out = verify(part, flip, cote);
        if (part.ops.length === 0) { expect(out).toEqual([]); continue; }
        expect(out.length).toBe(faces === 'BOTH' ? 2 : 1);
        programs += out.length; two += out.length === 2 ? 1 : 0;
        holes += out.reduce((s, p) => s + p.drills.length + p.sideDrills.length, 0);
      }
    }
    expect(programs).toBeGreaterThan(3000);
    expect(two).toBeGreaterThan(600);
    expect(holes).toBeGreaterThan(20000);
  });

  it('in corp: toate cele 24 de asezari, gaura din program = gaura din modelul 3D (gura, directie, fund)', () => {
    const rand = rng(7);
    const edges: EdgeBands = { L1: '2', L2: '0.4', W1: '2', W2: '' };
    for (const f of FRAMES) for (const size of [[720, 560, 18], [396, 597, 18]] as [number, number, number][]) for (const flipAxis of ['SHORT', 'LONG'] as const) {
      const part = makePart(rand, size, edges, 'BOTH');
      const frame: PartFrame = { origin: [between(rand, -400, 400), between(rand, 0, 900), between(rand, -300, 300)], ...f };
      const [U, V, N] = [vec(f.u), vec(f.v), vec(f.n)];
      const world = (p: V3): V3 => add(add(add(frame.origin as V3, U, p[0]), V, p[1]), N, p[2]);
      const turn = (d: V3): V3 => add(add([U[0] * d[0], U[1] * d[0], U[2] * d[0]], V, d[1]), N, d[2]);
      expect(key3(localToWorld(frame, [12, 34, 5]))).toBe(key3(world([12, 34, 5])));
      const programs = programsFor(part, { flipAxis });
      const raw: Raw = { min: [0, 0, 0], max: [part.length, part.width, part.thickness] };
      const inWorld = programs.flatMap((p) => {
        const t = rebuild(p, raw);
        /* masa → corp: tot rotatie adevarata */
        expect(det(t.r.map(turn) as M3)).toBe(1);
        return made(p, t).bores.map((b) => boreKey({ mouth: world(b.bore.mouth), dir: turn(b.bore.dir), bottom: world(b.bore.bottom) }, b.d, b.through, b.purpose, b.jointId));
      });
      const want = part.ops.filter((o): o is HoleOp => o.kind === 'HOLE').map((o) => {
        const h = holeInWorld({ frame, length: part.length, width: part.width, thickness: part.thickness }, o);
        return boreKey({ mouth: h.mouth, dir: vec(h.dir), bottom: h.bottom }, o.d, !!o.through, o.purpose, o.jointId);
      });
      expect(inWorld.sort()).toEqual(want.sort());
    }
  });

  it('sensul de rotatie al gaurilor se pastreaza cand fata prelucrata e vazuta de sus', () => {
    /* trei gauri in sens trigonometric vazute dinspre fata lor raman in sens trigonometric pe masa */
    const turnOf = (p: { x: number; y: number }[]) => Math.sign((p[1].x - p[0].x) * (p[2].y - p[0].y) - (p[1].y - p[0].y) * (p[2].x - p[0].x));
    const ccw: [number, number][] = [[50, 40], [500, 60], [120, 300]];
    for (const [length, width] of [[720, 560], [560, 720]]) for (const flipAxis of ['SHORT', 'LONG'] as const) for (const face of ['A', 'B'] as const) {
      const ops: MachiningOp[] = ccw.map(([p, q], i) => ({ kind: 'HOLE', face, p, q, d: 5, depth: 12, purpose: 'OTHER', jointId: `t${i}` }));
      const [program] = programsFor({ id: 'P', length, width, cutLength: length, cutWidth: width, thickness: 18, edges: { L1: '', L2: '', W1: '', W2: '' }, ops }, { flipAxis });
      const seen = ['t0', 't1', 't2'].map((id) => program.drills.find((h) => h.jointId === id) as { x: number; y: number });
      /* dinspre fata A, (u, v) e de mana dreapta; dinspre fata B se vede in oglinda */
      expect(turnOf(seen), `${length}x${width} ${face} ${flipAxis}`).toBe(face === 'A' ? 1 : -1);
    }
  });
});
const between = (rand: () => number, a: number, b: number): number => Math.round((a + rand() * (b - a)) * 10) / 10;

/* ------------------------------ exemple socotite de mana ------------------------------ */
const NO_BANDS: EdgeBands = { L1: '', L2: '', W1: '', W2: '' };
const hole = (face: FaceId, p: number, q: number, d: number, depth: number, purpose: HolePurpose, through = false): HoleOp => ({ kind: 'HOLE', face, p, q, d, depth, purpose, ...(through ? { through } : {}) });
const partOf = (length: number, width: number, edges: EdgeBands, ops: MachiningOp[]): TestPart => ({
  id: 'C1-05', length, width, thickness: 18, edges, ops,
  cutLength: length - (edges.W1 === '2' ? 2 : 0) - (edges.W2 === '2' ? 2 : 0), cutWidth: width - (edges.L1 === '2' ? 2 : 0) - (edges.L2 === '2' ? 2 : 0),
});
const xy = (p: CncProgram) => p.drills.map((h) => [h.x, h.y, h.d, h.depth, h.through]);
const side = (p: CncProgram) => p.sideDrills.map((h) => [h.edge, h.x, h.y, h.z, h.d, h.depth]);

describe('productie — programe socotite de mana (corp de baza 600 × 742 × 560)', () => {
  it('fundul 564 × 560: excentricele pe fata de jos (B), canalele boltului in capete', () => {
    const [p, second] = programsFor(partOf(564, 560, NO_BANDS, [
      hole('B', 34, 37, 15, 13.5, 'CAM'), hole('B', 34, 517, 15, 13.5, 'CAM'), hole('B', 530, 37, 15, 13.5, 'CAM'), hole('B', 530, 517, 15, 13.5, 'CAM'),
      hole('W1', 37, 9, 8, 34, 'CAM_BOLT_EDGE'), hole('W2', 37, 9, 8, 34, 'CAM_BOLT_EDGE'),
      hole('W1', 69, 8, 8, 25, 'DOWEL_EDGE'),
    ]));
    expect(second).toBeUndefined();
    /* fata B sus, intoarsa peste latura scurta: capatul u = 0 (W1) ajunge in dreapta, fata corpului (L1) ramane jos */
    expect(p).toMatchObject({ faceUp: 'B', side: 1, sides: 1, flip: null, rotated: false, lx: 564, ly: 560, lz: 18, edges: { LEFT: 'W2', RIGHT: 'W1', BOTTOM: 'L1', TOP: 'L2' } });
    expect(xy(p)).toEqual([[34, 37, 15, 13.5, false], [34, 517, 15, 13.5, false], [530, 37, 15, 13.5, false], [530, 517, 15, 13.5, false]]);
    /* inaltimea se masoara de la fata de jos a mesei, adica de la fata A: 18 − 9 = 9, 18 − 8 = 10 */
    expect(side(p)).toEqual([['LEFT', 0, 37, 9, 8, 34], ['RIGHT', 564, 37, 9, 8, 34], ['RIGHT', 564, 69, 10, 8, 25]]);
  });

  it('latura 742 × 560 cu ambele fete: a doua asezare are x intors, y la fel', () => {
    const ops = [
      hole('A', 9, 37, 5, 13, 'CAM_BOLT_FACE'), hole('A', 297, 37, 5, 12, 'SHELF_PIN'), hole('A', 733, 517, 5, 13, 'CAM_BOLT_FACE'),
      hole('B', 100, 50, 10, 12, 'OTHER'), hole('B', 400, 60, 7, 18, 'CONFIRMAT_FACE', true), hole('L1', 200, 7, 5, 20, 'OTHER'),
    ];
    const [a, b] = programsFor(partOf(742, 560, NO_BANDS, ops));
    expect(a).toMatchObject({ name: 'C1-05', faceUp: 'A', side: 1, sides: 2, flip: 'SHORT', edges: { LEFT: 'W1', RIGHT: 'W2', BOTTOM: 'L1', TOP: 'L2' } });
    expect(xy(a)).toEqual([[9, 37, 5, 13, false], [297, 37, 5, 12, false], [733, 517, 5, 13, false], [400, 60, 7, 18, true]]);
    expect(side(a)).toEqual([['BOTTOM', 200, 0, 7, 5, 20]]);
    expect(b).toMatchObject({ name: 'C1-05_2', faceUp: 'B', side: 2, sides: 2, flip: 'SHORT', edges: { LEFT: 'W2', RIGHT: 'W1', BOTTOM: 'L1', TOP: 'L2' } });
    expect(xy(b)).toEqual([[642, 50, 10, 12, false]]);
    expect(side(b)).toEqual([]);
    const [, long] = programsFor(partOf(742, 560, NO_BANDS, ops), { flipAxis: 'LONG' });
    expect(long).toMatchObject({ flip: 'LONG', edges: { LEFT: 'W1', RIGHT: 'W2', BOTTOM: 'L2', TOP: 'L1' } });
    expect(xy(long)).toEqual([[100, 510, 10, 12, false]]);
  });

  it('piesa mai scurta decat lata sta cu latimea pe X', () => {
    /* polita 300 (fibra) × 560: x = v, y = 300 − u */
    const [p] = programsFor(partOf(300, 560, NO_BANDS, [hole('A', 40, 100, 5, 12, 'OTHER'), hole('W1', 100, 9, 8, 25, 'DOWEL_EDGE'), hole('L2', 40, 9, 8, 25, 'DOWEL_EDGE')]));
    expect(p).toMatchObject({ rotated: true, lx: 560, ly: 300, edges: { LEFT: 'L1', RIGHT: 'L2', BOTTOM: 'W2', TOP: 'W1' } });
    expect(xy(p)).toEqual([[100, 260, 5, 12, false]]);
    expect(side(p)).toEqual([['RIGHT', 560, 260, 9, 8, 25], ['TOP', 100, 300, 9, 8, 25]]);
  });

  it('gaurire inainte de cant: originea se muta cu cantul de 2 mm, gaura din muchie scade cu cat adauga cantul', () => {
    const edges: EdgeBands = { L1: '2', L2: '0.4', W1: '2', W2: '' };
    const ops = [hole('A', 40, 37, 15, 13.5, 'CAM'), hole('L1', 40, 9, 8, 34, 'CAM_BOLT_EDGE'), hole('L2', 40, 9, 8, 34, 'CAM_BOLT_EDGE'), hole('W2', 37, 9, 8, 25, 'DOWEL_EDGE')];
    const [finished] = programsFor(partOf(600, 400, edges, ops)), [cut] = programsFor(partOf(600, 400, edges, ops), { programSize: 'CUT' });
    expect([finished.lx, finished.ly, xy(finished)[0], side(finished)]).toEqual([600, 400, [40, 37, 15, 13.5, false], [['BOTTOM', 40, 0, 9, 8, 34], ['RIGHT', 600, 37, 9, 8, 25], ['TOP', 40, 400, 9, 8, 34]]]);
    expect([cut.lx, cut.ly, xy(cut)[0], side(cut)]).toEqual([598, 398, [38, 35, 15, 13.5, false], [['BOTTOM', 38, 0, 9, 8, 32], ['RIGHT', 598, 35, 9, 8, 25], ['TOP', 38, 398, 9, 8, 34]]]);
    expect(programPartEdges(cut, edges)).toEqual({ LEFT: '2', RIGHT: '', BOTTOM: '2', TOP: '0.4' });
  });

  it('fara prelucrari nu se face program; doar gauri de trecere sau in muchii = un singur program cu fata A sus', () => {
    expect(programsFor(partOf(600, 400, NO_BANDS, []))).toEqual([]);
    const only = programsFor(partOf(600, 400, NO_BANDS, [hole('B', 50, 60, 5, 18, 'HANDLE', true), hole('W1', 60, 9, 5, 38, 'CONFIRMAT_EDGE')]));
    expect(only.length).toBe(1);
    expect(only[0]).toMatchObject({ faceUp: 'A', sides: 1, flip: null });
    expect(xy(only[0])).toEqual([[50, 60, 5, 18, true]]);
  });

  it('fata cu mai multe prelucrari se face prima; canalul se numara la fata lui', () => {
    const groove: GrooveOp = { kind: 'GROOVE', face: 'B', u0: 0, v0: 380, u1: 600, v1: 380, width: 4, depth: 8, purpose: 'BACK' };
    const [a, b] = programsFor(partOf(600, 400, NO_BANDS, [hole('A', 50, 60, 5, 12, 'SHELF_PIN'), hole('B', 70, 80, 5, 12, 'OTHER'), groove]));
    expect([a.faceUp, a.grooves.length, b.faceUp, b.grooves.length]).toEqual(['B', 1, 'A', 0]);
    expect(a.grooves[0]).toEqual({ x0: 600, y0: 380, x1: 0, y1: 380, width: 4, depth: 8, purpose: 'BACK' });
  });
});
