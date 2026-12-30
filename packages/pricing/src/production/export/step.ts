/* Productie: exportul STEP (ISO 10303-21, schema AP214 „AUTOMOTIVE_DESIGN”), ca firma sa deschida corpul in orice program CAD.
   Fiecare piesa = un PRODUCT cu un singur solid exact (placa, canale, gauri), in sistemul ei: u = X, v = Y, w = Z. Corpul =
   un ansamblu cu cate o instanta pentru fiecare cadru din part.frames, in sistemul corpului din types.ts (X dreapta, Y in
   sus, Z spre fata). Milimetri.

   Solidul se face fara operatii booleene, din patru reguli care dau mereu o suprafata inchisa:
   1. canalele sunt cutii paralele cu axele, scazute pe celule (cellsOf); fetele plane ies din celulele vecine;
   2. gaurile pe acelasi ax se unesc intr-un singur locas in trepte (zencuire + trecere, gauri de pe fete opuse);
   3. doua locasuri cu axe diferite nu se ating. Exceptia normala e canalul boltului care intra in locasul excentricului: se
      scrie intersectia exacta a cilindrilor. Cand nu se poate curat, canalul se opreste cu 0,2 mm inainte, iar abaterea se
      spune (stepNotes, antetul fisierului, descrierea piesei). Programul de gaurire pastreaza adancimea reala;
   4. locasul deschis (Rafix la polita fixa) trece de o singura latura: cercurile lui raman arcuri, iar muchia comuna a fetei si
      a laturii se rupe in dreptul deschizaturii. */
import { axisIndex, axisSign, axisVector, boxOf, clean, cross, faceNormal, facePointLocal, type Box3 } from '../geometry';
import type {
  AxisDir, BoardKind, BoardMat, FaceId, GrooveOp, HoleOp, MachiningOp, PartFrame, ProductionCabinet, ProductionModel, ProductionPart, Vec3,
} from '../types';

export interface StepOptions {
  holes?: boolean;                             // implicit true
  grooves?: boolean;                           // implicit true
  title?: string;                              // titlul din antet; la proiect si numele ansamblului
  date?: string;                               // ISO, data din antet; implicit 1970, ca fisierul sa fie mereu acelasi
  colors?: Record<string, string>;             // materialId sau 'mat:corp' | 'mat:front' | 'mat:pfl' | 'mat:sticla' → #rrggbb
  includeKinds?: BoardKind[];                  // doar aceste feluri de piese
}

/* ce nu s-a putut desena intocmai */
export type StepNoteReason = 'MEETS_HOLE' | 'MEETS_GROOVE' | 'TOUCHES_BORDER' | 'OPEN_TANGENT' | 'SLANTED_GROOVE' | 'BAD_GROOVE' | 'BAD_SIZE' | 'SOLID_CHECK';
export interface StepNote {
  partId: string;
  op: number;                                  // indicele prelucrarii in part.ops
  action: 'SHORTENED' | 'SKIPPED';
  reason: StepNoteReason;
  depth?: number;                              // adancimea desenata (la SHORTENED)
  text: string;
}

const UNCERTAINTY_MM = 0.01;
const CLEAR_MM = 0.05;        // doua suprafete mai apropiate de atat nu se scriu (de 5 ori precizia fisierului)
const STOP_MM = 0.2;          // cu cat inaintea altui locas se opreste un canal care nu se uneste curat cu el
const JOIN_MM = 0.1;          // canalul intra in locas pe toata latimea lui, cu rezerva asta
const MIN_DEPTH_MM = 1;       // o gaura scurtata sub atat nu se mai deseneaza
const COAXIAL_MM = 0.02;
const CURVE_MM = 0.002;       // abaterea curbei de intersectie fata de cei doi cilindri
const PROJECT_GAP_MM = 400;

type Axis = 0 | 1 | 2;
const AXES: Axis[] = [0, 1, 2];
/* celelalte doua axe, in ordinea in care prima × a doua = axa data */
const around = (a: Axis): [Axis, Axis] => [((a + 1) % 3) as Axis, ((a + 2) % 3) as Axis];
const dirOf = (a: Axis, sign: number): AxisDir => ((sign > 0 ? '+' : '-') + 'XYZ'[a]) as AxisDir;
const q3 = (x: number): number => clean(x, 3);
const keyOf = (p: readonly number[]): string => p.join(' ');

/* ------------------------------ placa si canalele, pe celule ------------------------------ */
interface Cells { at: number[][]; n: number[]; full: boolean[] }
const isFull = (g: Cells, c: readonly number[]): boolean =>
  AXES.every((a) => c[a] >= 0 && c[a] < g.n[a]) && g.full[(c[0] * g.n[1] + c[1]) * g.n[2] + c[2]];

function cellsOf(size: Vec3, cuts: Box3[]): Cells {
  const at = AXES.map((a) => [...new Set([0, size[a], ...cuts.flatMap((c) => [c.min[a], c.max[a]])])].sort((x, y) => x - y));
  const n = at.map((x) => x.length - 1);
  const full: boolean[] = [];
  for (let i = 0; i < n[0]; i++) for (let j = 0; j < n[1]; j++) for (let k = 0; k < n[2]; k++) {
    const c = [i, j, k];
    full.push(!cuts.some((b) => AXES.every((a) => b.min[a] <= at[a][c[a]] && b.max[a] >= at[a][c[a] + 1])));
  }
  return { at, n, full };
}

/* un canal poate taia placa in doua; un solid STEP e o singura bucata */
function inOnePiece(g: Cells): boolean {
  const all: number[][] = [];
  for (let i = 0; i < g.n[0]; i++) for (let j = 0; j < g.n[1]; j++) for (let k = 0; k < g.n[2]; k++) if (isFull(g, [i, j, k])) all.push([i, j, k]);
  if (!all.length) return false;
  const seen = new Set([keyOf(all[0])]), queue = [all[0]];
  for (let c = queue.pop(); c; c = queue.pop()) {
    for (const a of AXES) for (const s of [-1, 1]) {
      const next = [c[0], c[1], c[2]];
      next[a] += s;
      if (isFull(g, next) && !seen.has(keyOf(next))) { seen.add(keyOf(next)); queue.push(next); }
    }
  }
  return seen.size === all.length;
}

/* cutia canalului; capetele sunt drepte, la cotele u0 / u1 date. O cota la mai putin de CLEAR de alta se aseaza pe ea */
function grooveBox(o: GrooveOp, size: Vec3, planes: number[][]): Box3 | StepNoteReason {
  if (![o.u0, o.v0, o.u1, o.v1, o.width, o.depth].every(Number.isFinite) || o.width <= CLEAR_MM || o.depth <= CLEAR_MM) return 'BAD_SIZE';
  const du = Math.abs(o.u1 - o.u0), dv = Math.abs(o.v1 - o.v0);
  if (du > CLEAR_MM && dv > CLEAR_MM) return 'SLANTED_GROOVE';
  if (du <= CLEAR_MM && dv <= CLEAR_MM) return 'BAD_GROOVE';
  const h = o.width / 2, su = du > dv ? 0 : h, sv = du > dv ? h : 0;
  const min: Vec3 = [Math.min(o.u0, o.u1) - su, Math.min(o.v0, o.v1) - sv, o.face === 'A' ? size[2] - o.depth : 0];
  const max: Vec3 = [Math.max(o.u0, o.u1) + su, Math.max(o.v0, o.v1) + sv, o.face === 'A' ? size[2] : o.depth];
  for (const a of AXES) {
    const snap = (x: number) => { const y = q3(Math.min(size[a], Math.max(0, x))); return planes[a].find((p) => Math.abs(p - y) < CLEAR_MM) ?? y; };
    min[a] = snap(min[a]); max[a] = snap(max[a]);
    if (max[a] <= min[a]) return 'BAD_GROOVE';
  }
  return { min, max };
}

/* fetele plane ale placii cu canale: conturul (in sens trigonometric vazut din afara) si golurile din el */
interface PlaneFace { axis: Axis; sign: 1 | -1; at: number; squares: Set<string>; loops: Vec3[][] }
function planeFaces(g: Cells): PlaneFace[] | null {
  const found: { face: PlaneFace; paths: number[][][] }[] = [];
  const corners = new Set<string>();
  for (const a of AXES) {
    const [b, c] = around(a);
    for (const sign of [1, -1] as const) for (let k = 0; k <= g.n[a]; k++) {
      const left = new Map<string, [number, number]>();
      for (let i = 0; i < g.n[b]; i++) for (let j = 0; j < g.n[c]; j++) {
        const inside = [0, 0, 0], outside = [0, 0, 0];
        inside[b] = outside[b] = i; inside[c] = outside[c] = j;
        inside[a] = sign > 0 ? k - 1 : k; outside[a] = sign > 0 ? k : k - 1;
        if (isFull(g, inside) && !isFull(g, outside)) left.set(`${i} ${j}`, [i, j]);
      }
      while (left.size) {
        /* o fata = patratele lipite intre ele */
        const queue = [left.values().next().value as [number, number]], squares = new Set<string>(), next = new Map<string, [number, number]>();
        left.delete(keyOf(queue[0]));
        const mine: [number, number][] = [];
        for (let s = queue.pop(); s; s = queue.pop()) {
          mine.push(s); squares.add(keyOf(s));
          for (const [i, j] of [[s[0] - 1, s[1]], [s[0] + 1, s[1]], [s[0], s[1] - 1], [s[0], s[1] + 1]]) {
            if (left.delete(`${i} ${j}`)) queue.push([i, j]);
          }
        }
        for (const [i, j] of mine) {
          const sides: [number, number, number, number, number, number][] = [
            [i, j, i + 1, j, i, j - 1], [i + 1, j, i + 1, j + 1, i + 1, j], [i + 1, j + 1, i, j + 1, i, j + 1], [i, j + 1, i, j, i - 1, j],
          ];
          for (const [x0, y0, x1, y1, ni, nj] of sides) {
            if (squares.has(`${ni} ${nj}`)) continue;
            if (next.has(`${x0} ${y0}`)) return null;                     // fata se atinge pe ea insasi intr-un colt
            next.set(`${x0} ${y0}`, [x1, y1]);
          }
        }
        const paths: number[][][] = [];
        while (next.size) {
          const start = next.keys().next().value as string, path: number[][] = [];
          let area = 0, p = start.split(' ').map(Number);
          for (let q = next.get(start); q; q = next.get(keyOf(p))) {
            next.delete(keyOf(p));
            area += g.at[b][p[0]] * g.at[c][q[1]] - g.at[b][q[0]] * g.at[c][p[1]];
            const node = [0, 0, 0];
            node[a] = k; node[b] = p[0]; node[c] = p[1];
            path.push(node);
            p = q;
          }
          path.forEach((node, i) => {
            const before = path[(i + path.length - 1) % path.length], after = path[(i + 1) % path.length];
            if (AXES.some((x) => (node[x] !== before[x]) !== (after[x] !== node[x]))) corners.add(keyOf(node));
          });
          if (sign < 0) path.reverse();
          if (area > 0) paths.unshift(path); else paths.push(path);
        }
        found.push({ face: { axis: a, sign, at: g.at[a][k], squares, loops: [] }, paths });
      }
    }
  }
  /* muchiile se rup doar in varfurile adevarate, aceleasi pentru toate fetele vecine */
  return found.map(({ face, paths }) => ({
    ...face, loops: paths.map((path) => path.filter((n) => corners.has(keyOf(n))).map((n) => AXES.map((x) => g.at[x][n[x]]) as Vec3)),
  }));
}

/* ------------------------------ gaurile ------------------------------ */
interface Drill {
  op: number; label: string; axis: Axis; c: Vec3; r: number;
  lo: number; hi: number;                      // pe axa gaurii, in placa
  fromLow: boolean;                            // burghiul intra dinspre cota 0
  gone: [number, number];                      // cat e gol pe toata raza ei: lo…hi, iar la canalul unit si prin locas, pana la varf
}
/* open = latura prin care iese locasul deschis; are o singura gaura si nu se uneste cu altele */
interface Bore { axis: Axis; c: Vec3; drills: Drill[]; seams: AxisDir[]; join?: { target: Bore; radius: number; curve: Vec3[] }; open?: AxisDir }
interface Piece { lo: number; hi: number; r: number; drill: Drill }
interface Chain { pieces: Piece[]; openLo: boolean; openHi: boolean }
interface SolidPlan { size: Vec3; cells: Cells; bores: Bore[]; notes: StepNote[] }

const LOCAL: PartFrame = { origin: [0, 0, 0], u: '+X', v: '+Y', n: '+Z' };

function drillOf(o: HoleOp, op: number, size: Vec3): Drill {
  const out = faceNormal(LOCAL, o.face), axis = axisIndex(out), fromLow = axisSign(out) < 0, all = size[axis];
  const c = facePointLocal({ length: size[0], width: size[1], thickness: size[2] }, o.face, o.p, o.q).map(q3) as Vec3;
  c[axis] = 0;
  const depth = o.through || o.depth > all - CLEAR_MM ? all : q3(o.depth);
  const lo = fromLow ? 0 : q3(all - depth), hi = fromLow ? depth : all;
  return { op, label: `${o.purpose} D${clean(o.d, 3)}${o.through ? ' THRU' : `x${clean(o.depth, 3)}`}`, axis, c, r: q3(o.d / 2), lo, hi, fromLow, gone: [lo, hi] };
}
const tipOf = (d: Drill): number => (d.fromLow ? d.hi : d.lo);
const withTip = (d: Drill, tip: number): Drill => { const lo = d.fromLow ? d.lo : tip, hi = d.fromLow ? tip : d.hi; return { ...d, lo, hi, gone: [lo, hi] }; };

/* latura prin care iese locasul deschis, sau de ce nu se poate desena; nimic = gaura sta toata pe placa. De margine are voie sa treaca doar
   un locas din fata, cu fund, printr-o singura latura si cu centrul pe placa. Cel care doar o atinge (Ø20 la 10 mm de capat, un raspuns
   permis) e o gaura buna, dar cilindrul tangent la capat nu face un solid */
function openSide(d: Drill, o: MachiningOp, size: Vec3): { open?: AxisDir; refused?: StepNoteReason } {
  const past = around(d.axis).flatMap((a) => [{ side: dirOf(a, -1), left: d.c[a] }, { side: dirOf(a, 1), left: size[a] - d.c[a] }]).filter((x) => x.left - d.r < CLEAR_MM);
  if (!past.length) return {};
  const [{ side, left }] = past, allowed = o.kind === 'HOLE' && o.open && d.axis === 2 && past.length === 1 && d.hi - d.lo < size[2] && left > CLEAR_MM;
  if (!allowed) return { refused: 'TOUCHES_BORDER' };
  return d.r - left > CLEAR_MM ? { open: side } : { refused: 'OPEN_TANGENT' };
}

/* placa in dreptul gaurii, pe celula k a axei ei: 1 = plina, 0 = goala (canal sau afara), -1 = amestecata */
function stateAt(g: Cells, axis: Axis, c: Vec3, r: number, k: number): 1 | 0 | -1 {
  if (k < 0 || k >= g.n[axis]) return 0;
  const [b, d] = around(axis), reach = r + CLEAR_MM;
  let full = false, empty = false;
  for (let i = 0; i < g.n[b]; i++) for (let j = 0; j < g.n[d]; j++) {
    const x = Math.max(g.at[b][i] - c[b], c[b] - g.at[b][i + 1], 0), y = Math.max(g.at[d][j] - c[d], c[d] - g.at[d][j + 1], 0);
    if (x * x + y * y >= reach * reach) continue;
    const cell = [0, 0, 0];
    cell[axis] = k; cell[b] = i; cell[d] = j;
    if (isFull(g, cell)) full = true; else empty = true;
  }
  return full && empty ? -1 : full ? 1 : 0;
}
/* locasul deschis cere placa plina de jur imprejur: gura lui rupe chiar muchia placii, nu pe cea a unui canal */
const meetsGroove = (g: Cells, d: Drill, gap: number, open = false): boolean =>
  g.at[d.axis].slice(1).some((top, k) => g.at[d.axis][k] < d.hi + gap && top > d.lo - gap && stateAt(g, d.axis, d.c, d.r, k) < (open ? 1 : 0));

/* doi cilindri mai aproape de gap (pentru axe perpendiculare: test exact pe cilindrii ingrosati cu gap) */
function tooClose(x: Drill, y: Drill, gap: number): boolean {
  if (x.axis === y.axis) {
    const [b, c] = around(x.axis);
    return x.lo < y.hi + gap && y.lo < x.hi + gap && Math.hypot(x.c[b] - y.c[b], x.c[c] - y.c[c]) < x.r + y.r + gap;
  }
  const side = (3 - x.axis - y.axis) as Axis;
  const off = (d: Drill, at: number) => Math.max(d.lo - at, at - d.hi, 0);
  const dx = off(y, x.c[y.axis]), dy = off(x, y.c[x.axis]), rx = x.r + gap, ry = y.r + gap;
  return dx < rx && dy < ry && Math.abs(x.c[side] - y.c[side]) < Math.sqrt(rx * rx - dx * dx) + Math.sqrt(ry * ry - dy * dy);
}

/* locasul in trepte: raza cea mai mare la fiecare adancime, doar unde e material */
function chainsOf(g: Cells, bore: Bore): Chain[] {
  const at = g.at[bore.axis], stops = [...new Set([...at, ...bore.drills.flatMap((d) => [d.lo, d.hi])])].sort((x, y) => x - y);
  const cellOf = (x: number) => at.findIndex((_, k) => at[k] <= x && x < at[k + 1]);
  const empty = (x: number, r: number) => stateAt(g, bore.axis, bore.c, r, x < 0 || x > at[at.length - 1] ? -1 : cellOf(x)) === 0;
  const chains: Chain[] = [];
  let open: Piece[] = [];
  const close = () => {
    if (!open.length) return;
    const first = open[0], last = open[open.length - 1];
    chains.push({ pieces: open, openLo: empty(first.lo - CLEAR_MM / 2, first.r), openHi: empty(last.hi + CLEAR_MM / 2, last.r) });
    open = [];
  };
  for (let i = 0; i + 1 < stops.length; i++) {
    const lo = stops[i], hi = stops[i + 1], mid = (lo + hi) / 2;
    const over = bore.drills.filter((d) => d.lo <= lo && d.hi >= hi).sort((x, y) => y.r - x.r)[0];
    if (!over || empty(mid, over.r)) { close(); continue; }
    const last = open[open.length - 1];
    if (last && last.r === over.r) last.hi = hi; else open.push({ lo, hi, r: over.r, drill: over });
  }
  close();
  return chains;
}

/* canalul d intra curat in locasul target? Da: prin peretele cilindric, pe toata latimea, cu varful in gol */
function joinWith(g: Cells, d: Drill, target: Bore): { target: Bore; radius: number; reach: number; over: boolean } | null {
  if (target.axis === d.axis || target.join || target.open) return null;
  const side = (3 - d.axis - target.axis) as Axis, s = d.fromLow ? 1 : -1, z = d.c[target.axis];
  const wall = chainsOf(g, target).flatMap((c) => c.pieces).find((p) => p.lo + CLEAR_MM <= z - d.r && z + d.r <= p.hi - CLEAR_MM);
  const wide = Math.abs(d.c[side] - target.c[side]) + d.r;
  if (!wall || wide > wall.r - JOIN_MM) return null;
  const half = Math.sqrt(wall.r * wall.r - wide * wide), tip = s * (tipOf(d) - target.c[d.axis]);
  if (tip < -half + CLEAR_MM) return null;
  /* cusatura locasului sta pe o directie libera; de aceea cel mult trei canale in acelasi locas */
  const toMouth = dirOf(d.axis, -s);
  if (target.seams.includes(toMouth) || target.seams.length > 2) return null;
  return { target, radius: wall.r, reach: q3(target.c[d.axis] - s * half), over: tip > half - CLEAR_MM };
}

/* directia varfurilor de pe cercuri (si a cusaturii): la gaurile din muchii spre fata A, la cele din fete ferita de canale */
const refOf = (b: Bore): AxisDir => (b.axis !== 2 ? '+Z' : (['+X', '+Y', '-X', '-Y'] as AxisDir[]).find((x) => !b.seams.includes(x)) as AxisDir);

/* intersectia canalului cu peretele locasului: spline cubica periodica prin n puncte, scrisa cu capetele prinse.
   Sensul = trigonometric in jurul axei canalului, ca la cercuri; primul punct = varful de pe directia ref */
function joinCurve(d: Drill, target: Bore, radius: number): Vec3[] | null {
  const a = d.axis, side = (3 - a - target.axis) as Axis, s = d.fromLow ? 1 : -1;
  const ex = axisVector('+Z'), ey = axisVector(cross(dirOf(a, 1), '+Z'));
  const pointAt = (t: number): Vec3 => {
    const p = AXES.map((x) => d.c[x] + d.r * (Math.cos(t) * ex[x] + Math.sin(t) * ey[x])) as Vec3;
    p[a] = target.c[a] - s * Math.sqrt(radius * radius - (p[side] - target.c[side]) ** 2);
    return p;
  };
  for (const n of [16, 32, 64]) {
    const q = Array.from({ length: n }, (_, i) => pointAt((2 * Math.PI * i) / n));
    const at = (list: Vec3[], i: number) => list[(i + n) % n];
    let c = q;
    for (let step = 0; step < 60; step++) c = c.map((_, i) => AXES.map((x) => (6 * q[i][x] - at(c, i - 1)[x] - at(c, i + 1)[x]) / 4) as Vec3);
    const off = Math.max(...c.map((_, i) => {
      const m = AXES.map((x) => (at(c, i - 1)[x] + 23 * at(c, i)[x] + 23 * at(c, i + 1)[x] + at(c, i + 2)[x]) / 48);
      const own = Math.hypot(...AXES.filter((x) => x !== a).map((x) => m[x] - d.c[x])) - d.r;
      const wall = Math.hypot(...AXES.filter((x) => x !== target.axis).map((x) => m[x] - target.c[x])) - radius;
      return Math.max(Math.abs(own), Math.abs(wall));
    }));
    if (off > CURVE_MM) continue;
    const near = (i: number) => AXES.map((x) => (2 * c[0][x] + at(c, i)[x]) / 3) as Vec3;
    return [q[0], near(1), ...c.slice(1), near(-1), q[0]].map((p) => p.map(q3) as Vec3);
  }
  return null;
}

const FACE_TEXT: Record<FaceId, string> = { A: 'fața A', B: 'fața B', L1: 'muchia L1', L2: 'muchia L2', W1: 'muchia W1', W2: 'muchia W2' };
const REASON_TEXT: Record<StepNoteReason, string> = {
  MEETS_HOLE: 'întâlnește altă gaură', MEETS_GROOVE: 'întâlnește un canal', TOUCHES_BORDER: 'atinge marginea plăcii',
  OPEN_TANGENT: 'locașul abia atinge capătul plăcii, iar un solid nu poate arăta asta; gaura este în programul de găurire și în fișa piesei', SLANTED_GROOVE: 'canalul e oblic',
  BAD_GROOVE: 'canalul nu taie placa sau o împarte în două', BAD_SIZE: 'cote greșite', SOLID_CHECK: 'solidul nu s-ar închide',
};

/* ce intra in solid: intai canalele, apoi gaurile din fete (de la cea mai mare), apoi cele din muchii, care se potrivesc dupa ele */
function planSolid(part: ProductionPart, options: StepOptions): SolidPlan {
  const size: Vec3 = [q3(part.length), q3(part.width), q3(part.thickness)];
  if (!size.every((x) => Number.isFinite(x) && x > 2 * CLEAR_MM)) throw new Error(`STEP: dimensiuni gresite la piesa ${part.id}`);
  const notes: StepNote[] = [], bores: Bore[] = [];
  const note = (op: number, action: StepNote['action'], reason: StepNoteReason, depth?: number): void => {
    const o = part.ops[op];
    const what = o.kind === 'HOLE' ? `gaura D${clean(o.d)} de pe ${FACE_TEXT[o.face]} (${clean(o.p)}, ${clean(o.q)})` : `canalul de pe ${FACE_TEXT[o.face]}`;
    const how = action === 'SKIPPED' ? 'nu e desenat' + (o.kind === 'HOLE' ? 'ă' : '')
      : `e desenată pe ${depth} mm, ${o.kind === 'HOLE' && o.through ? 'nu prin toată placa' : `nu pe ${clean(o.depth)} mm`}`;
    notes.push({ partId: part.id, op, action, reason, ...(depth === undefined ? {} : { depth }), text: `${part.id}: ${what} ${how} (${REASON_TEXT[reason]})` });
  };

  const cuts: Box3[] = [];
  let cells = cellsOf(size, cuts);
  part.ops.forEach((o, op) => {
    if (o.kind !== 'GROOVE' || options.grooves === false) return;
    const box = grooveBox(o, size, cells.at);
    if (typeof box === 'string') { note(op, 'SKIPPED', box); return; }
    const next = cellsOf(size, [...cuts, box]), solid = inOnePiece(next) && buildSolid(size, next, []);
    if (!solid || !isClosed(solid)) { note(op, 'SKIPPED', 'BAD_GROOVE'); return; }
    cuts.push(box); cells = next;
  });

  const drills: Drill[] = [];
  part.ops.forEach((o, op) => {
    if (o.kind !== 'HOLE' || options.holes === false) return;
    if (![o.p, o.q, o.d, o.depth].every(Number.isFinite) || o.d / 2 <= CLEAR_MM || (!o.through && o.depth <= CLEAR_MM)) note(op, 'SKIPPED', 'BAD_SIZE');
    else drills.push(drillOf(o, op, size));
  });
  drills.sort((x, y) => Number(x.axis !== 2) - Number(y.axis !== 2) || y.r - x.r || y.hi - y.lo - (x.hi - x.lo) || x.op - y.op);

  for (const drill of drills) {
    let d = drill;
    const { open, refused } = openSide(d, part.ops[d.op], size);
    if (refused) { note(d.op, 'SKIPPED', refused); continue; }
    const coaxial = bores.filter((b) => b.axis === d.axis && around(d.axis).every((a) => Math.abs(b.c[a] - d.c[a]) <= COAXIAL_MM));
    /* aceeasi gaura data de doua ori sau cuprinsa in alta de pe acelasi ax: locul ei e deja gol */
    if (coaxial.some((b) => b.drills.some((x) => x.r + CLEAR_MM > d.r && x.gone[0] < d.lo + CLEAR_MM && x.gone[1] > d.hi - CLEAR_MM))) continue;
    /* locasurile de pe acelasi ax cu care se atinge devin unul singur (cel mult unul poate avea deja canale unite cu el) */
    const same = coaxial.filter((b) => !open && !b.open && !b.join && b.drills.some((x) => x.lo < d.hi + CLEAR_MM && d.lo < x.hi + CLEAR_MM))
      .sort((x, y) => y.seams.length - x.seams.length).filter((b, i) => i === 0 || !b.seams.length);
    const others = bores.filter((b) => !same.includes(b)), mine = same.flatMap((b) => b.drills);
    const tip = tipOf(d), { r } = d;
    d = withTip(d, [...cells.at[d.axis], ...mine.flatMap((x) => [x.lo, x.hi])].find((x) => Math.abs(x - tip) < CLEAR_MM) ?? tip);
    d.r = mine.find((x) => Math.abs(x.r - r) < CLEAR_MM)?.r ?? r;
    d.c = same[0]?.c ?? d.c;
    const keep = (x: Drill): void => {
      const [first, ...rest] = same;
      if (!first) { bores.push({ axis: d.axis, c: d.c, drills: [x], seams: [], ...(open ? { open } : {}) }); return; }
      first.drills.push(x, ...rest.flatMap((b) => b.drills));
      for (const b of rest) bores.splice(bores.indexOf(b), 1);
    };

    const free = (x: Drill, gap: number, except?: Bore) =>
      !meetsGroove(cells, x, gap, !!open) && others.every((b) => b === except || b.drills.every((y) => !tooClose(x, y, gap)));
    if (free(d, CLEAR_MM)) { keep(d); continue; }
    const joined = !same.length && others.some((b) => {
      const j = joinWith(cells, d, b), short = j && withTip(d, j.reach);
      const curve = j && short && free(short, CLEAR_MM, b) && joinCurve(d, b, j.radius);
      if (!curve) return false;
      /* continuarea canalului dincolo de locas nu se deseneaza */
      const middle = b.c[d.axis];
      if (j.over) note(d.op, 'SHORTENED', 'MEETS_HOLE', q3(d.fromLow ? middle : size[d.axis] - middle));
      short.gone = (j.over ? withTip(d, middle) : d).gone;
      b.seams.push(dirOf(d.axis, d.fromLow ? -1 : 1));
      bores.push({ axis: d.axis, c: d.c, drills: [short], seams: [], join: { target: b, radius: j.radius, curve } });
      return true;
    });
    if (joined) continue;

    /* cat de adanc poate merge, cu STOP pana la primul obstacol */
    const toDepth = (x: number): Drill => withTip(d, d.fromLow ? x : q3(size[d.axis] - x));
    let good = 0, bad = d.hi - d.lo;
    for (let i = 0; i < 40; i++) {
      const m = (good + bad) / 2;
      if (free(toDepth(m), CLEAR_MM) && free(toDepth(m + STOP_MM), 0)) good = m; else bad = m;
    }
    const depth = Math.floor(good * 100 + 1e-6) / 100, reason = meetsGroove(cells, d, CLEAR_MM, !!open) ? 'MEETS_GROOVE' : 'MEETS_HOLE';
    if (depth < MIN_DEPTH_MM) { note(d.op, 'SKIPPED', reason); continue; }
    note(d.op, 'SHORTENED', reason, depth);
    keep(toDepth(depth));
  }
  return { size, cells, bores, notes: notes.sort((x, y) => x.op - y.op) };
}

/* ------------------------------ solidul ------------------------------ */
type Curve =
  | { kind: 'LINE'; axis: Axis }
  | { kind: 'CIRCLE'; c: Vec3; axis: Axis; r: number; ref: AxisDir }
  | { kind: 'SPLINE'; points: Vec3[] };
interface Edge { from: Vec3; to: Vec3; curve: Curve }
interface Use { edge: number; forward: boolean }
type Surface =
  | { kind: 'PLANE'; at: Vec3; normal: AxisDir; ref: AxisDir }
  | { kind: 'CYLINDER'; at: Vec3; axis: Axis; r: number; ref: AxisDir };          // gaura: fata priveste spre ax
interface Face { name: string; surface: Surface; loops: Use[][] }                  // prima bucla = conturul
interface Solid { edges: Edge[]; faces: Face[] }

/* locasul deschis, taiat de planul laturii: din cercurile lui raman arcurile dinspre placa. ends(z) = capetele arcului de la cota z,
   in sensul in care il parcurge cercul (trigonometric in jurul +Z) */
interface Pocket { bore: Bore; drill: Drill; side: Axis; plane: number; along: Axis; mouth: number; floor: number; ends: (z: number) => [Vec3, Vec3] }
function pocketOf(bore: Bore, size: Vec3): Pocket {
  const open = bore.open as AxisDir, [drill] = bore.drills, side = axisIndex(open), turn = cross('+Z', open), along = axisIndex(turn);
  const plane = axisSign(open) > 0 ? size[side] : 0, half = axisSign(turn) * Math.sqrt(drill.r ** 2 - (plane - bore.c[side]) ** 2);
  const at = (z: number, by: number): Vec3 => { const p: Vec3 = [0, 0, z]; p[side] = plane; p[along] = q3(bore.c[along] + by); return p; };
  const [mouth, floor] = drill.fromLow ? [drill.lo, drill.hi] : [drill.hi, drill.lo];
  return { bore, drill, side, plane, along, mouth, floor, ends: (z) => [at(z, half), at(z, -half)] };
}

/* Cercurile merg trigonometric in jurul axei gaurii (+), cu varful pe directia ref. Fata cilindrica le foloseste asa: cercul
   de sus (cota mare) inainte, cel de jos invers; fetele plane vecine, pe dos. Conturul lasa mereu fata in stanga, vazut
   dinspre normala ei. */
function buildSolid(size: Vec3, cells: Cells, bores: Bore[]): Solid | null {
  const planes = planeFaces(cells);
  if (!planes) return null;
  const edges: Edge[] = [], index = new Map<string, number>();
  const edge = (id: string, make: () => Edge): number => {
    let i = index.get(id);
    if (i === undefined) { i = edges.push(make()) - 1; index.set(id, i); }
    return i;
  };
  const line = (p: Vec3, q: Vec3): Use => {
    const axis = AXES.find((x) => p[x] !== q[x]) as Axis, forward = q[axis] > p[axis], [from, to] = forward ? [p, q] : [q, p];
    return { edge: edge(`L ${keyOf(from)} ${keyOf(to)}`, () => ({ from, to, curve: { kind: 'LINE', axis } })), forward };
  };
  const pockets = bores.filter((b) => b.open).map((b) => pocketOf(b, size));
  /* ref spre afara: arcul nu trece peste cusatura cercului */
  const arc = ({ bore, drill, ends }: Pocket, z: number): number => {
    const [from, to] = ends(z);
    return edge(`A ${keyOf(from)} ${keyOf(to)} ${drill.r}`, () => ({ from, to, curve: { kind: 'CIRCLE', c: [bore.c[0], bore.c[1], z], axis: 2, r: drill.r, ref: bore.open as AxisDir } }));
  };
  /* o muchie a placii; unde iese un locas deschis, fata pe care e gura ia arcul lui, iar latura conturul deschizaturii */
  const border = (f: PlaneFace, p: Vec3, q: Vec3): Use[] => {
    const axis = AXES.find((x) => p[x] !== q[x]) as Axis, up = q[axis] > p[axis];
    const here = pockets.filter((k) => k.along === axis && p[2] === k.mouth && p[k.side] === k.plane && (k.bore.c[axis] > p[axis]) === up && (k.bore.c[axis] < q[axis]) === up)
      .sort((x, y) => (x.bore.c[axis] - y.bore.c[axis]) * (up ? 1 : -1));
    let at = p;
    const out = here.flatMap((k): Use[] => {
      const [a, b] = k.ends(k.mouth), forward = b[axis] > a[axis] === up, [near, far] = forward ? [a, b] : [b, a], before = line(at, near);
      at = far;
      if (f.axis === 2) return [before, { edge: arc(k, k.mouth), forward }];
      const deep = (v: Vec3): Vec3 => [v[0], v[1], k.floor];
      return [before, line(near, deep(near)), line(deep(near), deep(far)), line(deep(far), far)];
    });
    return [...out, line(at, q)];
  };
  const boardFace = (f: PlaneFace): string => (f.at === (f.sign > 0 ? size[f.axis] : 0) ? [['W1', 'W2'], ['L1', 'L2'], ['B', 'A']][f.axis][f.sign > 0 ? 1 : 0] : 'GROOVE');
  const faces: Face[] = planes.map((f) => ({
    name: boardFace(f),
    surface: { kind: 'PLANE', at: f.loops[0][0], normal: dirOf(f.axis, f.sign), ref: dirOf(around(f.axis)[0], 1) },
    loops: f.loops.map((loop) => loop.flatMap((p, i) => border(f, p, loop[(i + 1) % loop.length]))),
  }));

  for (const k of pockets) {
    const { bore, drill: d } = k, ref = bore.open as AxisDir, high = arc(k, d.hi), low = arc(k, d.lo), [a1, b1] = k.ends(d.hi), [a0, b0] = k.ends(d.lo);
    const at = (z: number): Vec3 => [bore.c[0], bore.c[1], z];
    faces.push({ name: d.label, surface: { kind: 'CYLINDER', at: at(d.lo), axis: 2, r: d.r, ref }, loops: [[{ edge: high, forward: true }, line(b1, b0), { edge: low, forward: false }, line(a0, a1)]] });
    faces.push({
      name: '', surface: { kind: 'PLANE', at: at(k.floor), normal: dirOf(2, d.fromLow ? -1 : 1), ref },
      loops: [d.fromLow ? [{ edge: high, forward: false }, line(a1, b1)] : [{ edge: low, forward: true }, line(b0, a0)]],
    });
  }

  const walls: { bore: Bore; piece: Piece; face: Face }[] = [];
  for (const bore of bores) {
    if (bore.open) continue;
    const { axis } = bore, ref = refOf(bore), up = axisVector(ref);
    const at = (s: number): Vec3 => { const p: Vec3 = [bore.c[0], bore.c[1], bore.c[2]]; p[axis] = s; return p; };
    const circle = (s: number, r: number): number => edge(`C ${axis} ${keyOf(at(s))} ${r}`, () => {
      const v = at(s).map((x, i) => q3(x + r * up[i])) as Vec3;
      return { from: v, to: v, curve: { kind: 'CIRCLE', c: at(s), axis, r, ref } };
    });
    const plane = (s: number, sign: number, loops: Use[][]): void => {
      faces.push({ name: '', surface: { kind: 'PLANE', at: at(s), normal: dirOf(axis, sign), ref }, loops });
    };
    /* gura gaurii: gol in fata plana pe care iese (fata placii, fundul sau peretele unui canal) */
    const mouth = (s: number, sign: 1 | -1, use: Use): boolean => {
      const [b, c] = around(axis), cell = (a: Axis) => cells.at[a].findIndex((x, i) => x <= bore.c[a] && bore.c[a] < cells.at[a][i + 1]);
      const i = planes.findIndex((f) => f.axis === axis && f.sign === sign && f.at === s && f.squares.has(`${cell(b)} ${cell(c)}`));
      if (i >= 0) faces[i].loops.push([use]);
      return i >= 0;
    };
    const { join } = bore, end = tipOf(bore.drills[0]);
    for (const { pieces, openLo, openHi } of chainsOf(cells, bore)) {
      /* canalul unit: capatul din varf e curba de intersectie (un canal de spate il poate taia inainte in doua) */
      const tipHigh = !!join && pieces[pieces.length - 1].hi === end, tipLow = !!join && pieces[0].lo === end;
      const joint = (): number => edge(`J ${axis} ${keyOf(bore.c)} ${tipHigh}`, () => {
        const points = (join as NonNullable<Bore['join']>).curve;
        return { from: points[0], to: points[0], curve: { kind: 'SPLINE', points } };
      });
      for (const [i, p] of pieces.entries()) {
        const first = i === 0, last = i === pieces.length - 1;
        const low = first && tipLow ? joint() : circle(p.lo, p.r), high = last && tipHigh ? joint() : circle(p.hi, p.r);
        const seam = line(edges[low].from, edges[high].from);
        const wall: Face = {
          name: p.drill.label, surface: { kind: 'CYLINDER', at: at(p.lo), axis, r: p.r, ref },
          loops: [[{ edge: high, forward: true }, { ...seam, forward: false }, { edge: low, forward: false }, seam]],
        };
        faces.push(wall); walls.push({ bore, piece: p, face: wall });
        const onTarget = (use: Use): boolean => {
          const t = walls.find((w) => w.bore === join?.target && w.piece.lo < bore.c[w.bore.axis] && bore.c[w.bore.axis] < w.piece.hi);
          t?.face.loops.push([use]);
          return !!t;
        };
        if (first) {
          const use = { edge: low, forward: true };
          if (tipLow) { if (!onTarget(use)) return null; } else if (openLo) { if (!mouth(p.lo, -1, use)) return null; } else plane(p.lo, 1, [[use]]);
        } else {
          /* treapta dintre doua raze */
          const q = pieces[i - 1], before = { edge: circle(p.lo, q.r), forward: false }, here = { edge: low, forward: true };
          if (q.r > p.r) plane(p.lo, -1, [[before], [here]]); else plane(p.lo, 1, [[here], [before]]);
        }
        if (last) {
          const use = { edge: high, forward: false };
          if (tipHigh) { if (!onTarget(use)) return null; } else if (openHi) { if (!mouth(p.hi, 1, use)) return null; } else plane(p.hi, -1, [[use]]);
        }
      }
    }
  }
  return { edges, faces };
}

/* suprafata inchisa: fiecare muchie de doua ori, in sensuri opuse, buclele inchise, iar in jurul fiecarui varf un singur evantai */
function isClosed(b: Solid): boolean {
  const uses = b.edges.map(() => [0, 0]), fans = new Map<string, Map<string, string>>();
  const id = (u: Use) => `${u.edge}${u.forward ? '+' : '-'}`, twin = (s: string) => s.slice(0, -1) + (s.endsWith('+') ? '-' : '+');
  for (const f of b.faces) for (const loop of f.loops) for (const [i, u] of loop.entries()) {
    const w = loop[(i + 1) % loop.length], end = keyOf(u.forward ? b.edges[u.edge].to : b.edges[u.edge].from);
    if (end !== keyOf(w.forward ? b.edges[w.edge].from : b.edges[w.edge].to)) return false;
    uses[u.edge][u.forward ? 0 : 1] += 1;
    let fan = fans.get(end);
    if (!fan) { fan = new Map(); fans.set(end, fan); }
    fan.set(id(u), id(w));
  }
  if (!uses.every(([x, y]) => x === 1 && y === 1)) return false;
  for (const fan of fans.values()) {
    const start = fan.keys().next().value as string;
    let n = 0, at: string | undefined = start;
    do { const out: string | undefined = fan.get(at as string); if (out === undefined) return false; at = twin(out); n += 1; } while (at !== start && n <= fan.size);
    if (n !== fan.size) return false;
  }
  return true;
}

/* solidul piesei; daca verificarea ar cadea, mai bine placa fara canale sau fara gauri decat un solid stricat */
function solidOf(part: ProductionPart, options: StepOptions): { solid: Solid; notes: StepNote[] } {
  const tries: StepOptions[] = [options, { ...options, grooves: false }, { ...options, grooves: false, holes: false }];
  for (const o of tries) {
    const plan = planSolid(part, o), solid = buildSolid(plan.size, plan.cells, plan.bores);
    if (!solid || !isClosed(solid)) continue;
    const lost = part.ops.flatMap((op, i): StepNote[] => {
      const off = op.kind === 'HOLE' ? o.holes === false && options.holes !== false : o.grooves === false && options.grooves !== false;
      return off ? [{ partId: part.id, op: i, action: 'SKIPPED', reason: 'SOLID_CHECK', text: `${part.id}: prelucrarea ${i + 1} nu e desenată (${REASON_TEXT.SOLID_CHECK})` }] : [];
    });
    return { solid, notes: [...plan.notes, ...lost] };
  }
  throw new Error(`STEP: placa ${part.id} nu se inchide`);
}

/* ------------------------------ fisierul ------------------------------ */
/* sir ISO 10303-21: doar ASCII; literele cu diacritice se scriu \X2\....\X0\ */
export function stepString(s: string): string {
  let out = '', wide = '';
  const flush = () => { if (wide) out += `\\X2\\${wide}\\X0\\`; wide = ''; };
  const hex = (n: number, len: number) => n.toString(16).toUpperCase().padStart(len, '0');
  for (const ch of s) {
    const code = ch.codePointAt(0) as number;
    if (code > 0x7e && code <= 0xffff && (code < 0x7f || code > 0x9f)) { wide += hex(code, 4); continue; }
    flush();
    if (code > 0xffff) out += `\\X4\\${hex(code, 8)}\\X0\\`;
    else out += code < 0x20 || code > 0x7e ? ' ' : ch === "'" ? "''" : ch === '\\' ? '\\\\' : ch;
  }
  flush();
  return out;
}
/* numele din arborele CAD: fara diacritice (unele programe arata codul in locul literei) si fara semne oprite in nume de fisiere */
export const stepName = (s: string): string => stepString(
  s.normalize('NFD').replace(/[\u0300-\u036f\u201c-\u201f"]/g, '').replace(/[\u2010-\u2015\\/:*?<>|]/g, '-').replace(/[\u2018\u2019]/g, "'")
    .replace(/\u00d7/g, 'x').replace(/[^\x20-\x7e]/g, '_').replace(/\s+/g, ' ').trim(),
);
/* antetul are siruri de cel mult 256 de caractere */
const headerString = (s: string): string => { let t = [...s]; while (stepString(t.join('')).length > 256) t = t.slice(0, -1); return stepString(t.join('')); };
const real = (x: number): string => { const s = String(q3(x)); return s.includes('.') ? s : `${s}.`; };
const reals = (p: readonly number[]): string => `(${p.map(real).join(',')})`;
const bool = (b: boolean): string => (b ? '.T.' : '.F.');

const DEFAULT_COLORS: Record<BoardMat, string> = { corp: '#e6dfd0', front: '#b9875a', pfl: '#97a3ab', sticla: '#a8d4e2' };
const colorOf = (part: ProductionPart, colors: StepOptions['colors'] = {}): string => {
  const given = [part.materialId ? colors[part.materialId] : undefined, colors[`mat:${part.mat}`]].find((c) => c !== undefined && /^#[0-9a-f]{6}$/i.test(c));
  return (given ?? DEFAULT_COLORS[part.mat] ?? DEFAULT_COLORS.corp).toLowerCase();
};

function stepFile(options: StepOptions) {
  const lines: string[] = [];
  const add = (body: string): string => `#${lines.push(body)}`;
  const app = add("APPLICATION_CONTEXT('core data for automotive mechanical design processes')");
  add(`APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,${app})`);
  const productContext = add(`PRODUCT_CONTEXT('',${app},'mechanical')`), definitionContext = add(`PRODUCT_DEFINITION_CONTEXT('part definition',${app},'design')`);
  const mm = add('(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.MILLI.,.METRE.))'), rad = add('(NAMED_UNIT(*)PLANE_ANGLE_UNIT()SI_UNIT($,.RADIAN.))');
  const sr = add('(NAMED_UNIT(*)SI_UNIT($,.STERADIAN.)SOLID_ANGLE_UNIT())');
  const precision = add(`UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(${real(UNCERTAINTY_MM)}),${mm},'distance_accuracy_value','')`);
  const dirs = Object.fromEntries(AXES.flatMap((a) => [1, -1].map((s) => [dirOf(a, s), add(`DIRECTION('',${reals(axisVector(dirOf(a, s)))})`)]))) as Record<AxisDir, string>;
  const vectors = AXES.map((a) => add(`VECTOR('',${dirs[dirOf(a, 1)]},1.)`));
  const products: string[] = [], notes: StepNote[] = [], styles = new Map<string, string>();

  const placement = (put: (body: string) => string, at: Vec3, axis: AxisDir, ref: AxisDir): string =>
    put(`AXIS2_PLACEMENT_3D('',${put(`CARTESIAN_POINT('',${reals(at)})`)},${dirs[axis]},${dirs[ref]})`);
  /* un produs are sistemul lui de coordonate: contextul si originea nu se impart intre piese */
  const product = (id: string, name: string, description: string) => {
    const p = add(`PRODUCT('${stepString(id)}','${stepName(name)}','${stepString(description)}',(${productContext}))`);
    products.push(p);
    const definition = add(`PRODUCT_DEFINITION('design','',${add(`PRODUCT_DEFINITION_FORMATION('','',${p})`)},${definitionContext})`);
    const context = add(`(GEOMETRIC_REPRESENTATION_CONTEXT(3)GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((${precision}))GLOBAL_UNIT_ASSIGNED_CONTEXT((${mm},${rad},${sr}))REPRESENTATION_CONTEXT('${stepString(id)}','3D'))`);
    return { id, name, definition, context, shape: add(`PRODUCT_DEFINITION_SHAPE('','',${definition})`), origin: placement(add, [0, 0, 0], '+Z', '+X') };
  };
  type Product = ReturnType<typeof product> & { representation: string };

  const styleOf = (hex: string): string => {
    let s = styles.get(hex);
    if (!s) {
      const rgb = [1, 3, 5].map((i) => real(parseInt(hex.slice(i, i + 2), 16) / 255)).join(',');
      const area = add(`FILL_AREA_STYLE('',(${add(`FILL_AREA_STYLE_COLOUR('',${add(`COLOUR_RGB('',${rgb})`)})`)}))`);
      const side = add(`SURFACE_SIDE_STYLE('',(${add(`SURFACE_STYLE_FILL_AREA(${area})`)}))`);
      s = add(`PRESENTATION_STYLE_ASSIGNMENT((${add(`SURFACE_STYLE_USAGE(.BOTH.,${side})`)}))`);
      styles.set(hex, s);
    }
    return s;
  };

  function writeSolid(b: Solid, name: string): string {
    const known = new Map<string, string>();
    const once = (body: string): string => { let r = known.get(body); if (!r) { r = add(body); known.set(body, r); } return r; };
    const point = (p: Vec3) => once(`CARTESIAN_POINT('',${reals(p)})`), vertex = (p: Vec3) => once(`VERTEX_POINT('',${point(p)})`);
    const edges = b.edges.map(({ from, to, curve: c }) => {
      const a = vertex(from), z = vertex(to);
      const n = c.kind === 'SPLINE' ? c.points.length - 3 : 0;
      const curve = c.kind === 'LINE' ? once(`LINE('',${point(from)},${vectors[c.axis]})`)
        : c.kind === 'CIRCLE' ? once(`CIRCLE('',${placement(once, c.c, dirOf(c.axis, 1), c.ref)},${real(c.r)})`)
          : once(`B_SPLINE_CURVE_WITH_KNOTS('',3,(${c.points.map(point).join(',')}),.UNSPECIFIED.,.T.,.F.,(4,${'1,'.repeat(n - 1)}4),${reals(Array.from({ length: n + 1 }, (_, i) => i))},.UNSPECIFIED.)`);
      return once(`EDGE_CURVE('',${a},${z},${curve},.T.)`);
    });
    const faces = b.faces.map((f) => {
      const s = f.surface;
      const surface = s.kind === 'PLANE' ? once(`PLANE('',${placement(once, s.at, s.normal, s.ref)})`)
        : once(`CYLINDRICAL_SURFACE('',${placement(once, s.at, dirOf(s.axis, 1), s.ref)},${real(s.r)})`);
      const bounds = f.loops.map((loop, i) => {
        const uses = loop.map((u) => add(`ORIENTED_EDGE('',*,*,${edges[u.edge]},${bool(u.forward)})`));
        return add(`${i === 0 ? 'FACE_OUTER_BOUND' : 'FACE_BOUND'}('',${add(`EDGE_LOOP('',(${uses.join(',')}))`)},.T.)`);
      });
      return add(`ADVANCED_FACE('${stepString(f.name)}',(${bounds.join(',')}),${surface},${bool(s.kind === 'PLANE')})`);
    });
    return add(`MANIFOLD_SOLID_BREP('${stepString(name)}',${add(`CLOSED_SHELL('',(${faces.join(',')}))`)})`);
  }

  function part(p: ProductionPart): Product {
    const { solid, notes: own } = solidOf(p, options);
    notes.push(...own);
    const size = `${clean(p.length)} x ${clean(p.width)} x ${clean(p.thickness)} mm`;
    const about = [p.name, size, p.materialName, own.length ? `prelucrări desenate simplificat: ${own.length} (vezi antetul fișierului)` : ''].filter(Boolean).join(', ');
    const base = product(p.id, `${p.id} ${p.name}`, about);
    const brep = writeSolid(solid, p.id);
    const representation = add(`ADVANCED_BREP_SHAPE_REPRESENTATION('${stepString(p.id)}',(${base.origin},${brep}),${base.context})`);
    add(`SHAPE_DEFINITION_REPRESENTATION(${base.shape},${representation})`);
    add(`MECHANICAL_DESIGN_GEOMETRIC_PRESENTATION_REPRESENTATION('',(${add(`STYLED_ITEM('',(${styleOf(colorOf(p, options.colors))}),${brep})`)}),${base.context})`);
    return { ...base, representation };
  }

  /* instanta: originea componentei ajunge pe locul ei din ansamblu */
  function assembly(id: string, name: string, description: string, items: { of: Product; frames: PartFrame[] }[]): Product {
    const base = product(id, name, description);
    const placed = items.flatMap(({ of, frames }) => frames.map((f, i) => ({ of, i, at: placement(add, f.origin, f.n, f.u) })));
    const representation = add(`SHAPE_REPRESENTATION('${stepString(id)}',(${[base.origin, ...placed.map((x) => x.at)].join(',')}),${base.context})`);
    add(`SHAPE_DEFINITION_REPRESENTATION(${base.shape},${representation})`);
    for (const { of, i, at } of placed) {
      const usage = add(`NEXT_ASSEMBLY_USAGE_OCCURRENCE('${stepString(of.id)}.${i + 1}','${stepName(of.name)}','',${base.definition},${of.definition},$)`);
      const move = add(`ITEM_DEFINED_TRANSFORMATION('','',${of.origin},${at})`);
      const relation = add(`(REPRESENTATION_RELATIONSHIP('','',${of.representation},${representation})REPRESENTATION_RELATIONSHIP_WITH_TRANSFORMATION(${move})SHAPE_REPRESENTATION_RELATIONSHIP())`);
      add(`CONTEXT_DEPENDENT_SHAPE_REPRESENTATION(${relation},${add(`PRODUCT_DEFINITION_SHAPE('','',${usage})`)})`);
    }
    return { ...base, representation };
  }

  function finish(title: string): string {
    add(`PRODUCT_RELATED_PRODUCT_CATEGORY('part',$,(${products.join(',')}))`);
    const shown = notes.slice(0, 100).map((n) => n.text);
    if (notes.length > shown.length) shown.push(`și încă ${notes.length - shown.length}`);
    const about = [title, ...(shown.length ? ['Desen 3D simplificat aici; adâncimile de lucru sunt în programele de găurire:', ...shown] : [])];
    return [
      'ISO-10303-21;', 'HEADER;', `FILE_DESCRIPTION((${about.map((s) => `'${headerString(s)}'`).join(',')}),'2;1');`,
      `FILE_NAME('${headerString(title)}','${headerString(options.date ?? '1970-01-01T00:00:00')}',(''),(''),'production STEP export','','');`,
      "FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));", 'ENDSEC;', 'DATA;',
      ...lines.map((body, i) => `#${i + 1}=${body};`), 'ENDSEC;', 'END-ISO-10303-21;', '',
    ].join('\n');
  }
  return { part, assembly, finish };
}

/* ------------------------------ ce se exporta ------------------------------ */
const checkFrame = (part: ProductionPart, f: PartFrame): PartFrame => {
  if (cross(f.u, f.v) !== f.n) throw new Error(`STEP: cadru oglindit la piesa ${part.id}`);
  return f;
};
const partsOf = (model: ProductionModel, cabinet: ProductionCabinet, options: StepOptions): ProductionPart[] => {
  const byId = new Map(model.parts.map((p) => [p.id, p]));
  return cabinet.partIds.map((id) => byId.get(id)).filter((p): p is ProductionPart => !!p && p.frames.length > 0 && (!options.includeKinds || options.includeKinds.includes(p.kind)));
};
type StepFile = ReturnType<typeof stepFile>;
const addCabinet = (file: StepFile, c: ProductionCabinet, parts: ProductionPart[]) => file.assembly(
  c.no, `${c.no} ${c.name}`.trim(), [c.name, `${clean(c.W)} x ${clean(c.H)} x ${clean(c.D)} mm`].filter(Boolean).join(', '),
  parts.map((p) => ({ of: file.part(p), frames: p.frames.map((f) => checkFrame(p, f)) })),
);

/* un corp: ansamblul lui, cu toate placile la locul lor */
export function stepForCabinet(model: ProductionModel, cabinetId: string, options: StepOptions = {}): string {
  const cabinet = model.cabinets.find((c) => c.id === cabinetId);
  if (!cabinet) throw new Error(`STEP: corp necunoscut (${cabinetId})`);
  const file = stepFile(options);
  addCabinet(file, cabinet, partsOf(model, cabinet, options));
  return file.finish(options.title ?? `${cabinet.no} ${cabinet.name}`.trim());
}

/* o singura placa, in sistemul ei: u = X, v = Y, w = Z */
export function stepForPart(part: ProductionPart, options: StepOptions = {}): string {
  const file = stepFile(options);
  file.part(part);
  return file.finish(options.title ?? `${part.id} ${part.name}`.trim());
}

/* tot proiectul: corpurile unul langa altul, la 400 mm, fiecare in atatea exemplare cate se produc */
export function stepForProject(model: ProductionModel, options: StepOptions = {}): string {
  const file = stepFile(options), title = options.title ?? 'Proiect';
  let x = 0;
  const items = model.cabinets.flatMap((c) => {
    const parts = partsOf(model, c, options);
    if (!parts.length) return [];
    const boxes = parts.flatMap((p) => p.frames.map((frame) => boxOf({ frame, length: p.length, width: p.width, thickness: p.thickness })));
    const left = Math.min(...boxes.map((b) => b.min[0])), right = Math.max(...boxes.map((b) => b.max[0]));
    const frames = Array.from({ length: Math.max(1, Math.round(c.quantity) || 1) }, (): PartFrame => {
      const frame: PartFrame = { origin: [q3(x - left), 0, 0], u: '+X', v: '+Y', n: '+Z' };
      x += right - left + PROJECT_GAP_MM;
      return frame;
    });
    return [{ of: addCabinet(file, c, parts), frames }];
  });
  file.assembly('PROIECT', title, title, items);
  return file.finish(title);
}

/* ce e desenat simplificat, pentru avertizarile din pagina */
export const stepNotes = (part: ProductionPart, options: StepOptions = {}): StepNote[] => solidOf(part, options).notes;
