/* Productie: imbinarile carcasei. Imbinarile NU sunt scrise pe tipuri de corp: se gasesc din geometrie (capatul unei placi
   lipit de fata alteia), deci merg la fel la corpul simplu, la zone, la colt si la birou. Numarul de conectori pe imbinare e cel
   din oferta (2, sau 3 la corpurile peste 1500 mm; 1 la capatul unei traverse). Excentricul: locasul in fata placii care se
   prinde, canalul in capatul ei, boltul in fata placii vecine; confirmatul: prin fata vecinei, in capat. */
import type { EngineResult } from './engine-result';
import { axisIndex, axisSign, faceNormal, opposite } from './geometry';
import { undermountBox } from './hardware';
import { holeAt, Machining, move, TOUCH_MM, type PlacedHole } from './machining';
import { camDepthFor, type ProductionRules } from './rules';
import type { AxisDir, BoardKind, CabinetAssembly, EdgeId, HardwareItem, IssueSeverity, PlacedBoard, ProductionIssue, Vec3 } from './types';

/* ce placa se prinde cu capatul de fata cui */
const JOINS: Partial<Record<BoardKind, BoardKind[]>> = {
  BOTTOM: ['SIDE'], TOP: ['SIDE'], RAIL: ['SIDE'],
  FIXED_SHELF: ['SIDE', 'DIVIDER'],
  DIVIDER: ['BOTTOM', 'TOP', 'RAIL', 'FIXED_SHELF'],
  TABLE_LEG: ['TABLE_TOP'], TABLE_RAIL: ['TABLE_LEG'],
};
/* carcasa intai, apoi despartitoarele: ce vine dupa se da la o parte cand locul e ocupat */
const ORDER: BoardKind[] = ['BOTTOM', 'TOP', 'RAIL', 'TABLE_LEG', 'TABLE_RAIL', 'DIVIDER', 'FIXED_SHELF'];
const CARCASS: BoardKind[] = ['BOTTOM', 'TOP', 'RAIL'];
const RAIL_MAX_MM = 120;          // pana aici un singur conector pe capat
const TALL_MM = 1500;             // ca in motor: 3 conectori pe imbinare la corpurile inalte
const MIN_END_MM = 18;            // centrul conectorului fata de capatul imbinarii
const EYE_LEVEL_MM = 1500;        // peste ea se vede fata de jos a politei, sub ea cea de sus
const CONFIRMAT_LENGTH_MM = 50;
const CONFIRMAT_TIP_MM = 1;       // gaura din muchie trece cu atat de varful surubului

type JointSystem = 'ECCENTRIC' | 'CONFIRMAT';
export interface Contact {
  p: PlacedBoard; edge: EdgeId;           // placa care se prinde si muchia ei
  q: PlacedBoard; face: 'A' | 'B';        // placa vecina si fata ei
  axis: 0 | 1 | 2;                        // axa pe care se intinde imbinarea
  from: number; to: number;               // cote de la fata (Z) / de sus (Y) / de la stanga (X) carcasei
  start: number; sign: 1 | -1;            // coordonata din corp = start + sign × cota
  plane: Vec3;                            // un punct din planul de contact, la mijlocul grosimii placii p
}

/* toate locurile in care o muchie a lui p sta lipita de o fata a lui q; `slack` = cat poate iesi muchia din conturul lui q */
export function contactsOf(m: Machining, p: PlacedBoard, edges: EdgeId[], qs: PlacedBoard[], slack = 0.6): Contact[] {
  const out: Contact[] = [];
  const a = m.box(p);
  for (const edge of edges) {
    const n = faceNormal(p.frame, edge), i = axisIndex(n), at = axisSign(n) > 0 ? a.max[i] : a.min[i];
    const along = edge === 'L1' || edge === 'L2' ? axisIndex(p.frame.u) : axisIndex(p.frame.v);
    const thick = axisIndex(p.frame.n);
    for (const q of qs) {
      if (q === p || q.approximate || axisIndex(q.frame.n) !== i) continue;
      const b = m.box(q), plane = axisSign(n) > 0 ? b.min[i] : b.max[i];
      if (Math.abs(plane - at) > TOUCH_MM) continue;
      const lo = Math.max(a.min[along], b.min[along]), hi = Math.min(a.max[along], b.max[along]);
      const cover = Math.min(a.max[thick], b.max[thick]) - Math.max(a.min[thick], b.min[thick]);
      if (hi - lo < 40 || cover < p.thickness - slack) continue;
      const sign: 1 | -1 = along === 0 ? 1 : -1, start = along === 0 ? -m.a.W / 2 : along === 1 ? m.a.plinth + m.a.H : m.a.D / 2;
      const from = sign > 0 ? lo - start : start - hi, to = sign > 0 ? hi - start : start - lo;
      const mid: Vec3 = [0, 0, 0];
      /* capatul placii care se prinde, nu fata vecinei: la o cota rotunjita raman zecimi de rost, iar excentricul se masoara de la capat */
      mid[i] = at; mid[thick] = (a.min[thick] + a.max[thick]) / 2;
      out.push({ p, edge, q, face: q.frame.n === opposite(n) ? 'A' : 'B', axis: along, from, to, start, sign, plane: mid });
    }
  }
  return out;
}
const pointAt = (c: Contact, s: number): Vec3 => { const w: Vec3 = [c.plane[0], c.plane[1], c.plane[2]]; w[c.axis] = c.start + c.sign * s; return w; };

/* cotele conectorilor de-a lungul imbinarii */
export function connectorPositions(c: Pick<Contact, 'axis' | 'from' | 'to'>, count: number, rules: ProductionRules, depth: number, confirmat: boolean): number[] {
  const { grid, frontMm, rearMm, confirmatEndMm } = rules.joinery;
  const length = c.to - c.from, middle = (c.from + c.to) / 2;
  const symmetric = (end: number): number[] => {
    if (count === 1 || length < 2 * MIN_END_MM + 32) return [middle];
    const e = Math.min(end, length / 2 - 16);
    return Array.from({ length: count }, (_, k) => c.from + e + (k * (length - 2 * e)) / (count - 1));
  };
  if (c.axis !== 2) return symmetric(length > 400 ? 80 : Math.max(MIN_END_MM + 14, Math.min(50, length / 4)));
  if (confirmat) return count === 1 ? [middle] : symmetric(confirmatEndMm);
  if (grid === 'SYMMETRIC') return count === 1 ? [middle] : symmetric(frontMm);
  const front = frontMm + 32 * Math.max(0, Math.ceil((c.from + MIN_END_MM - frontMm) / 32));
  const rear = frontMm + 32 * Math.floor((c.to - Math.max(MIN_END_MM, rearMm) - frontMm) / 32);
  if (rear < front) return [middle];
  if (count === 1) return [c.from + c.to <= depth ? front : rear];
  if (rear === front) return [front];
  const out = [front];
  for (let k = 1; k < count - 1; k++) out.push(front + 32 * Math.round(((rear - front) * k) / (count - 1) / 32));
  out.push(rear);
  return [...new Set(out)];
}

/* capacul se vede de sus cand nu are blat si e jos: corpurile joase (aceeasi regula ca la cantul laturii, in motor) si cele
   agatate sub ochi */
const topShows = (a: CabinetAssembly, r: Pick<EngineResult, 'optiuni'>): boolean => !r.optiuni.subBlat && (a.mountMm > 0 ? a.mountMm + a.H < EYE_LEVEL_MM : a.H <= 1200);
/* capul confirmatului ar iesi pe o fata care se vede: sus la blatul de birou si la un capac jos, dedesubt la corpul agatat */
function headShows(c: Contact, a: CabinetAssembly, r: Pick<EngineResult, 'optiuni'>): boolean {
  const out = faceNormal(c.q.frame, c.face === 'A' ? 'B' : 'A');
  return (out === '+Y' && (c.q.kind === 'TABLE_TOP' || (c.q.kind === 'TOP' && topShows(a, r)))) || (out === '-Y' && c.q.kind === 'BOTTOM' && a.suspended);
}

/* fata pe care sta locasul excentricului: cea care nu se vede cand corpul e montat */
const INSIDE_KINDS = new Set<BoardKind>(['SIDE', 'TABLE_LEG', 'TABLE_RAIL', 'DIVIDER']);
export function camFaceOf(p: PlacedBoard, a: CabinetAssembly, r: Pick<EngineResult, 'optiuni'>, rules: ProductionRules, yMid: number): 'A' | 'B' {
  if (rules.joinery.camFace === 'INSIDE' || INSIDE_KINDS.has(p.kind)) return 'A';
  if (p.kind === 'BOTTOM') return a.suspended ? 'A' : 'B';
  if (p.kind === 'RAIL') return 'B';
  if (p.kind === 'TOP') return topShows(a, r) ? 'A' : 'B';
  if (p.kind === 'FIXED_SHELF') return a.mountMm + yMid > EYE_LEVEL_MM ? 'B' : 'A';
  return 'A';
}

const TEXTS: Record<string, { severity: IssueSeverity; text: (p: Record<string, string | number>) => string }> = {
  JOINT_NO_ROOM: { severity: 'WARN', text: (p) => `Un conector dintre „${p.a}” și „${p.b}” nu are loc fără să atingă altă gaură — faceți-l pe loc.` },
  CONFIRMAT_BLOCKED: { severity: 'INFO', text: (p) => `Confirmatul dintre „${p.a}” și „${p.b}” nu se poate pune (margine prea îngustă, altă placă de cealaltă parte sau capul lui s-ar vedea) — îmbinarea are excentric în program.` },
  THIN_BOARD_JOINT: { severity: 'WARN', text: (p) => `Placa „${p.a}” are ${p.t} mm — prea subțire pentru conectori; îmbinarea rămâne de făcut pe loc.` },
  DRAWER_BOX_JOINT_SIZE: { severity: 'WARN', text: () => 'Glisiera aleasă cere altă cutie de sertar decât cea din ofertă, iar găurile de îmbinare ar fi puse pentru cea din ofertă — nu sunt în program. Faceți piesele cutiei la cotele de la „Observații” din listă și dați găurile la montaj.' },
  DRAWER_BOX_JOINT: { severity: 'INFO', text: () => 'Cutiile de sertar au doar plăcile tăiate: felul îmbinării lor se alege din regulile de producție.' },
};

export interface MachiningResult { hardware: HardwareItem[]; issues: ProductionIssue[] }

export function applyJoinery(a: CabinetAssembly, rules: ProductionRules, r: EngineResult): MachiningResult {
  if (a.support === 'CUT_ONLY') return { hardware: [], issues: [] };
  const m = new Machining(a, TEXTS);
  const system: JointSystem = rules.joinery.system === 'AUTO' ? (r.imbinare === 'confirmat' ? 'CONFIRMAT' : 'ECCENTRIC') : rules.joinery.system;
  const boards = a.boards.filter((b) => !b.approximate);
  const of = (kinds: BoardKind[]) => boards.filter((b) => kinds.includes(b.kind));

  for (const kind of ORDER) {
    for (const p of of([kind])) {
      for (const c of contactsOf(m, p, ['W1', 'W2'], of(JOINS[kind] ?? []))) {
        const short = c.to - c.from <= RAIL_MAX_MM;
        const count = short ? 1 : CARCASS.includes(kind) && a.H > TALL_MM ? 3 : 2;
        const dowel = rules.joinery.dowels === 'ALL' || (rules.joinery.dowels === 'RAILS' && short && c.axis === 2);
        const spots = connectorPositions(c, count, rules, a.D, system === 'CONFIRMAT');
        let first: number | null = null;
        spots.forEach((s, i) => {
          /* grila simetrica: cand primul s-a mutat (plinta ii acopera locasul), ultimul se muta la fel, ca laterala sa ramana simetrica */
          const mirrored = rules.joinery.grid === 'SYMMETRIC' && i > 0 && i === spots.length - 1 && first !== null && first !== spots[0];
          const at = connect(m, c, mirrored ? c.from + c.to - (first as number) : s, system, rules, r, dowel);
          if (i === 0) first = at;
        });
      }
    }
  }
  joinVisibleBack(m, boards, system, rules, r);
  joinDrawerBoxes(m, of(['BOX_SIDE']), of(['BOX_FRONT', 'BOX_BACK']), rules);
  return { hardware: m.hardware, issues: m.issues };
}

/* un conector (cu diblu langa el, cand e cerut), mutat din 32 in 32 cand locul e ocupat */
function connect(m: Machining, c: Contact, s: number, system: JointSystem, rules: ProductionRules, r: EngineResult, dowel: boolean): number | null {
  if (c.p.thickness < 15) { m.issue('THIN_BOARD_JOINT', { a: c.p.name, t: c.p.thickness }, c.p); return null; }
  /* spre mijlocul imbinarii; un singur conector la mijloc (traversele): spre mijlocul corpului, ca fata si spatele sa iasa in oglinda */
  const middle = (c.from + c.to) / 2, centre = c.axis === 2 ? m.a.D / 2 : middle;
  const inward = Math.abs(s - middle) < 0.01 ? (s <= centre ? 1 : -1) : s < middle ? 1 : -1;
  const steps = (c.to - c.from > 200 ? [0, 32, -32, 64, -64, 96] : [0, 16, -16, 24, -24]).map((x) => x * inward);
  const into = opposite(faceNormal(c.p.frame, c.edge));
  const put = (kind: JointSystem): number | null => {
    const id = m.nextJoint();
    for (const step of steps) {
      const at = s + step, w = pointAt(c, at);
      if (at < c.from + MIN_END_MM - 1e-6 || at > c.to - MIN_END_MM + 1e-6) continue;
      const camFace = camFaceOf(c.p, m.a, r, rules, w[1]);
      const set = kind === 'ECCENTRIC' ? eccentric(c, at, rules, camFace, id) : confirmat(c, at, rules, id);
      if (!m.fits(set)) continue;
      /* locasul excentricului / capul confirmatului trebuie sa ramana la vedere pana la strangere */
      const open = set[0];
      const mouth = kind === 'ECCENTRIC'
        ? move(move(w, into, rules.joinery.camDistanceMm), faceNormal(c.p.frame, camFace), c.p.thickness / 2)
        : move(w, faceNormal(c.q.frame, open.op.face), c.q.thickness);
      /* capul confirmatului de sub un panou de capat e bun: panoul se pune la urma, tocmai ca sa-l ascunda */
      if (m.covered(open.board, open.op.face, mouth, open.op.d / 2 + 1, kind === 'CONFIRMAT' ? (b) => b.kind === 'END_PANEL' : undefined)) continue;
      commit(m, c, set, id);
      return at;
    }
    return null;
  };
  let at = system === 'CONFIRMAT' && headShows(c, m.a, r) ? null : put(system);
  if (at === null && system === 'CONFIRMAT') {
    at = put('ECCENTRIC');
    if (at !== null) m.issue('CONFIRMAT_BLOCKED', { a: c.p.name, b: c.q.name }, c.p);
  }
  if (at === null) { m.issue('JOINT_NO_ROOM', { a: c.p.name, b: c.q.name }, c.p); return null; }
  if (!dowel) return at;
  const id = m.nextJoint();
  for (const step of [32, -32, 48, -48, 24, -24].map((x) => x * inward)) {
    const d = at + step;
    if (d < c.from + 12 || d > c.to - 12) continue;
    const set = dowelPair(c, d, rules, id);
    if (m.fits(set)) { commit(m, c, set, id); return at; }
  }
  return at;
}

/* prima gaura din set e cea care trebuie sa ramana la vedere */
function eccentric(c: Contact, s: number, rules: ProductionRules, camFace: 'A' | 'B', id: string): PlacedHole[] {
  const j = rules.joinery, at = pointAt(c, s), into = opposite(faceNormal(c.p.frame, c.edge));
  return [
    holeAt(c.p, camFace, move(at, into, j.camDistanceMm), j.camDiameterMm, Math.min(camDepthFor(rules, c.p.thickness), c.p.thickness - 2), 'CAM', id),
    holeAt(c.p, c.edge, at, j.boltEdgeDiameterMm, j.camDistanceMm, 'CAM_BOLT_EDGE', id),
    holeAt(c.q, c.face, at, j.boltFaceDiameterMm, Math.min(j.boltFaceDepthMm, c.q.thickness - 3), 'CAM_BOLT_FACE', id),
  ];
}
function confirmat(c: Contact, s: number, rules: ProductionRules, id: string): PlacedHole[] {
  const j = rules.joinery, at = pointAt(c, s), outer = c.face === 'A' ? 'B' : 'A';
  return [
    holeAt(c.q, outer, at, j.confirmatFaceDiameterMm, c.q.thickness, 'CONFIRMAT_FACE', id, true),
    holeAt(c.p, c.edge, at, j.confirmatEdgeDiameterMm, Math.max(j.confirmatEdgeDepthMm, CONFIRMAT_LENGTH_MM - c.q.thickness + CONFIRMAT_TIP_MM), 'CONFIRMAT_EDGE', id),
  ];
}
function dowelPair(c: Contact, s: number, rules: ProductionRules, id: string): PlacedHole[] {
  const j = rules.joinery, at = pointAt(c, s);
  return [
    holeAt(c.q, c.face, at, j.dowelDiameterMm, Math.min(j.dowelFaceDepthMm, c.q.thickness - 3), 'DOWEL_FACE', id),
    holeAt(c.p, c.edge, at, j.dowelDiameterMm, j.dowelEdgeDepthMm, 'DOWEL_EDGE', id),
  ];
}

/* gura unei gauri de pe fata A / B, in sistemul corpului */
export function faceHoleWorld(h: PlacedHole): Vec3 {
  const { frame, thickness } = h.board, o = frame.origin;
  let p: Vec3 = [o[0], o[1], o[2]];
  p = move(move(p, frame.u, h.op.p), frame.v, h.op.q);
  return h.op.face === 'A' ? move(p, frame.n, thickness) : p;
}
/* gaurile in placi si feroneria la locul ei (pentru vizualizator si lista) */
function commit(m: Machining, c: Contact, set: PlacedHole[], jointId: string): void {
  m.add(set);
  const into: AxisDir = opposite(faceNormal(c.p.frame, c.edge)), drawer = c.p.drawer !== undefined ? { drawer: c.p.drawer } : {};
  for (const h of set) {
    if (h.op.face !== 'A' && h.op.face !== 'B') continue;
    const base = { position: faceHoleWorld(h), boardKey: h.board.key, jointId, drilled: true, ...drawer };
    const dir = opposite(faceNormal(h.board.frame, h.op.face));
    if (h.op.purpose === 'CAM') m.hardware.push({ kind: 'CAM', dir, size: h.op.d, ...base });
    else if (h.op.purpose === 'CAM_BOLT_FACE') m.hardware.push({ kind: 'CAM_BOLT', dir: into, size: 34, ...base });
    else if (h.op.purpose === 'CONFIRMAT_FACE') m.hardware.push({ kind: 'CONFIRMAT', dir, size: CONFIRMAT_LENGTH_MM, ...base });
    else if (h.op.purpose === 'DOWEL_FACE') m.hardware.push({ kind: 'DOWEL', dir: into, size: 30, ...base });
  }
}

/* spatele vazut din PAL (mai mic cu 2 mm pe fiecare parte decat carcasa): prins pe conturul carcasei, cu numarul de conectori din oferta: max(4, ⌈2(W + H) / 500⌉) */
function joinVisibleBack(m: Machining, boards: PlacedBoard[], system: JointSystem, rules: ProductionRules, r: EngineResult): void {
  const back = boards.filter((b) => b.kind === 'BACK_BOARD');
  if (!back.length) return;
  const contacts = boards.filter((b) => ['SIDE', 'BOTTOM', 'TOP', 'RAIL'].includes(b.kind)).flatMap((p) => contactsOf(m, p, ['L2'], back, 3));
  if (!contacts.length) return;
  const lengths = contacts.map((c) => c.to - c.from), sum = lengths.reduce((s, x) => s + x, 0);
  /* cel putin unul pe fiecare latura, restul dupa lungime (cel mai mare rest) */
  const extra = Math.max(0, Math.max(4, Math.ceil((2 * (m.a.W + m.a.H)) / 500)) - contacts.length);
  const share = lengths.map((l) => (extra * l) / sum), counts = share.map((x) => 1 + Math.floor(x));
  let left = contacts.length + extra - counts.reduce((s, x) => s + x, 0);
  for (const x of share.map((v, i) => ({ i, v: v - Math.floor(v) })).sort((x, y) => y.v - x.v || x.i - y.i)) if (left-- > 0) counts[x.i] += 1;
  contacts.forEach((c, i) => {
    const n = counts[i], end = Math.min(100, lengths[i] / 4);
    const at = n === 1 ? [(c.from + c.to) / 2] : Array.from({ length: n }, (_, k) => c.from + end + (k * (lengths[i] - 2 * end)) / (n - 1));
    for (const s of at) connect(m, c, s, system, rules, r, false);
  });
}

/* cutia sertarului: laturile intre fata si spate, doua prinderi pe capat */
function joinDrawerBoxes(m: Machining, sides: PlacedBoard[], ends: PlacedBoard[], rules: ProductionRules): void {
  if (!sides.length) return;
  if (rules.joinery.boxJoint === 'NONE') { m.issue('DRAWER_BOX_JOINT'); return; }
  for (const p of sides) {
    /* cutia se taie la cota ceruta de glisiera, nu la cea din oferta: gaurile pentru cea din oferta ar cadea alaturi */
    const slot = m.a.drawers.find((d) => d.index === p.drawer), box = slot ? undermountBox(m.a.boards, slot, rules) : null;
    if (box && !box.fits) { m.issue('DRAWER_BOX_JOINT_SIZE'); continue; }
    for (const c of contactsOf(m, p, ['W1', 'W2'], ends.filter((q) => q.drawer === p.drawer))) {
      const e = Math.min(35, (c.to - c.from) / 4);
      for (const s of [c.from + e, c.to - e]) {
        const id = m.nextJoint();
        const set = rules.joinery.boxJoint === 'CONFIRMAT' ? confirmat(c, s, rules, id) : dowelPair(c, s, rules, id);
        if (m.fits(set)) commit(m, c, set, id); else m.issue('JOINT_NO_ROOM', { a: c.p.name, b: c.q.name }, c.p);
      }
    }
  }
}
