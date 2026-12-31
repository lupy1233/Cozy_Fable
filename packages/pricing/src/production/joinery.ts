/* Productie: imbinarile carcasei. Imbinarile NU sunt scrise pe tipuri de corp: se gasesc din geometrie (capatul unei placi
   lipit de fata alteia), deci merg la fel la corpul simplu, la zone, la colt si la birou. Numarul de conectori pe imbinare e cel
   din oferta (2, sau 3 la corpurile peste 1500 mm; 1 la capatul unei traverse). Excentricul: locasul in fata placii care se
   prinde, canalul in capatul ei, boltul in fata placii vecine; confirmatul: prin fata vecinei, in capat.
   Cand corpul e facut dupa regulile de constructie ale firmei (a.construction), locurile vin din ele, laterala poate sta pe fund, iar
   unde capul surubului s-ar vedea se da prinderea care se desface. Fara ele gaurile raman cele dinainte. */
import { depthJoints, dividerOnRail, dowelSpots, jointKind, jointPositions, railJoints, type ConstructionRules, type JointKind as AnyJoint } from '../v2/construction';
import type { EngineResult } from './engine-result';
import { axisIndex, axisSign, faceByNormal, faceNormal, opposite } from './geometry';
import { measures, ro, undermountBox } from './hardware';
import { holeAt, jointMm, Machining, move, TOUCH_MM, type PlacedHole } from './machining';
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
const CARCASS: BoardKind[] = ['BOTTOM', 'TOP', 'RAIL', 'SIDE'];
/* cu regulile de constructie: laterala sta pe fund (cu capatul pe fata lui) si, uneori, sub placa de sus */
const OWN_JOINS: typeof JOINS = { ...JOINS, SIDE: ['BOTTOM', 'TOP'] };
const OWN_ORDER: BoardKind[] = ['SIDE', ...ORDER];
/* biroul nu are carcasa: se prinde ca inainte */
const TABLE: BoardKind[] = ['TABLE_LEG', 'TABLE_RAIL'];
const RAIL_MAX_MM = 120;          // pana aici un singur conector pe capat
const TALL_MM = 1500;             // ca in motor: 3 conectori pe imbinare la corpurile inalte
const MIN_END_MM = 18;            // centrul conectorului fata de capatul imbinarii
const EYE_LEVEL_MM = 1500;        // peste ea se vede fata de jos a politei, sub ea cea de sus
const CONFIRMAT_LENGTH_MM = 50;
const CONFIRMAT_TIP_MM = 1;       // gaura din muchie trece cu atat de varful surubului
/* prinderea care se desface: carcasa pe fata dinauntru, surubul in cantul vecinei si doua semne pentru suruburile puse de mana */
const SEEN_CUP_MM = 25, SEEN_SCREW_MM = 5, MARK_MM = 5, MARK_DEPTH_MM = 1;
export const MARK_STEP_MM = 15;
/* Rafix: locasul in fata de jos a politei, boltul in laterala, cu axa la RAFIX_AXIS_MM peste fata aceea */
const RAFIX_MM = 20, RAFIX_BOLT_MM = 5, SAFE_EDGE_MM = 4;
export const RAFIX_AXIS_MM = 9.5;
const STEP_MM = 32;               // sub atat, a doua imbinare ar slabi placa
/* cutia pe glisiere ascunse: cotele programelor de referinta, de la capetele fiecarei placi */
const BOX_CAM_END_MM = 80, BOX_DOWEL_END_MM = 60, BOX_SCREW_END_MM = 80, BOX_BOLT_MM = 8, BOX_BOLT_DEPTH_MM = 12.5, BOX_EDGE_MM = 3;

type JointSystem = 'ECCENTRIC' | 'CONFIRMAT';
type JointKind = Exclude<AnyJoint, 'DOWEL'>;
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
  if (grid === 'SYMMETRIC' || grid === 'EVEN') return count === 1 ? [middle] : symmetric(frontMm);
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

/* locurile din regulile firmei. Pe adancime cotele sunt ale corpului, de la planul lui din fata: aceleasi la fund, la placa de sus, la
   despartitor si la polita retrasa. Pe traversa, de la muchiile ei. `asked` = ce cere regula, `at` = ce are loc pe placa aceasta */
export function ownPositions(c: Pick<Contact, 'axis' | 'from' | 'to'> & { p: { kind: BoardKind }; q: { kind: BoardKind } }, k: ConstructionRules, depth: number): { asked: number[]; at: number[] } {
  const length = c.to - c.from, own = (list: number[]): number[] => list.map((x) => c.from + x);
  if (c.p.kind === 'RAIL') { const at = own(railJoints(k, length)); return { asked: at, at }; }
  if (c.q.kind === 'RAIL') return dividerOnRail(k, depth, c.from, c.to);
  const evenly = own(jointPositions(length, k.joints.endMm, k.joints.maxStepMm)), lo = c.from + MIN_END_MM, hi = c.to - MIN_END_MM;
  if (c.axis !== 2) return { asked: evenly, at: evenly };
  const fit = (list: number[], end: number): number[] => list.map((x) => (x < lo - 1e-6 ? c.from + end : x > hi + 1e-6 ? c.to - end : x));
  /* placa mai scurta decat corpul (in spatele usilor glisante): cota care nu mai cade pe ea se ia de la marginea ei, dupa aceeasi
     regula; cand doua ajung una langa alta, tot atatea se impart egal pe ce a ramas din placa */
  const asked = depthJoints(k, depth), end = Math.min(k.joints.endMm, length / 2), at = fit(asked, end);
  if (at.every((x, i) => i === 0 || x - at[i - 1] >= STEP_MM - 1e-6)) return { asked, at };
  const step = (length - 2 * end) / (asked.length - 1);
  return { asked, at: step >= STEP_MM ? asked.map((_, i) => c.from + end + i * step) : evenly };
}

/* capacul se vede de sus cand nu are blat si e jos: corpurile joase (aceeasi regula ca la cantul laturii, in motor) si cele
   agatate sub ochi */
const topShows = (a: CabinetAssembly, r: Pick<EngineResult, 'optiuni'>): boolean => !r.optiuni.subBlat && (a.mountMm > 0 ? a.mountMm + a.H < EYE_LEVEL_MM : a.H <= 1200);
/* capul confirmatului ar iesi pe o fata care se vede: sus la blatul de birou si la un capac jos, dedesubt la corpul agatat */
function headShows(c: Contact, a: CabinetAssembly, r: Pick<EngineResult, 'optiuni'>): boolean {
  const out = faceNormal(c.q.frame, c.face === 'A' ? 'B' : 'A');
  return (out === '+Y' && (c.q.kind === 'TABLE_TOP' || (c.q.kind === 'TOP' && topShows(a, r)))) || (out === '-Y' && c.q.kind === 'BOTTOM' && a.suspended);
}
/* cu regulile de constructie se stie ce ramane la vedere: laterala libera si placa de sus a corpului jos. Prin fund se da mereu, de jos
   in sus, si la corpul agatat */
function headSeen(c: Contact, a: CabinetAssembly): boolean {
  if (c.q.kind === 'TOP') return faceNormal(c.q.frame, c.face === 'A' ? 'B' : 'A') === '+Y' && !!a.seen?.top;
  return c.q.kind === 'SIDE' && !!(c.q.position === 'LEFT' ? a.seen?.left : a.seen?.right);
}
/* prinderile de incercat pe un loc, in ordine */
function kindsFor(m: Machining, c: Contact, system: JointSystem, rules: ProductionRules, r: EngineResult, own: boolean): JointKind[] {
  if (!own) return system === 'CONFIRMAT' && !headShows(c, m.a, r) ? ['CONFIRMAT', 'ECCENTRIC'] : ['ECCENTRIC'];
  /* aceeasi hotarare ca in pret (motorul numara prinderile cu ea) */
  const head = headSeen(c, m.a) ? (c.q.kind === 'SIDE' ? 'SIDE' : 'TOP') : null, shelf = c.p.kind === 'FIXED_SHELF', kind = jointKind({ seen: rules.joinery.seen ?? 'SAME', fixedShelf: rules.joinery.fixedShelf ?? 'SAME' }, system === 'CONFIRMAT', head, shelf);
  if (head && system === 'CONFIRMAT' && kind !== 'SEEN' && kind !== 'RAFIX') m.issue('SEEN_JOINT_OPEN');
  return kind === 'CONFIRMAT' ? ['CONFIRMAT', 'ECCENTRIC'] : [kind];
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
  JOINT_NO_ROOM: { severity: 'WARN', text: (p) => (p.reason === 'SEVERAL' ? `Conectori fără loc între „${p.a}” și „${p.b}”: ${p.n}. Faceți-i pe loc.` : `Un conector dintre „${p.a}” și „${p.b}” nu are loc fără să atingă altă gaură — faceți-l pe loc.`) },
  CONFIRMAT_LOOSE: { severity: 'ERROR', text: (p) => `Gaura din muchie a euroșurubului are Ø${ro(p.edge)} mm, iar cea de trecere Ø${ro(p.face)} mm: șurubul nu are în ce să se prindă, deci piesele corpului nu au program. Corectați cotele euroșurubului în regulile firmei.` },
  CONFIRMAT_BLOCKED: { severity: 'INFO', text: (p) => `${p.screw === 'EURO' ? 'Euroșurubul' : 'Confirmatul'} dintre „${p.a}” și „${p.b}” nu se poate pune (margine prea îngustă, altă placă de cealaltă parte sau capul lui s-ar vedea) — îmbinarea are excentric în program.` },
  JOINT_MOVED: { severity: 'INFO', text: (p) => `Îmbinările piesei „${p.a}” nu pot sta chiar la cotele cerute (${ro(p.asked)} mm): aici sunt la ${ro(p.at)} mm.` },
  SEEN_JOINT_OPEN: { severity: 'INFO', text: () => 'Pe laturile care rămân la vedere, capul șurubului se acoperă cu autocolant, iar placa de sus pusă peste laterale se prinde cu excentric: firma nu a ales încă prinderea cu carcasă Ø25.' },
  THIN_BOARD_JOINT: { severity: 'WARN', text: (p) => `Placa „${p.a}” are ${p.t} mm — prea subțire pentru conectori; îmbinarea rămâne de făcut pe loc.` },
  DRAWER_BOX_JOINT_SIZE: { severity: 'WARN', text: () => 'Glisiera aleasă cere altă cutie de sertar decât cea din ofertă, iar găurile de îmbinare ar fi puse pentru cea din ofertă — nu sunt în program. Faceți piesele cutiei la cotele de la „Observații” din listă și dați găurile la montaj.' },
  DRAWER_BOX_JOINT: { severity: 'INFO', text: () => 'Cutiile de sertar au doar plăcile tăiate: felul îmbinării lor se alege din regulile de producție.' },
};

export interface MachiningResult { hardware: HardwareItem[]; issues: ProductionIssue[] }

/* un conector fara loc. La corpul facut dupa regulile firmei se numara: avertizarea spune cati lipsesc intre cele doua placi */
function noRoom(m: Machining, p: PlacedBoard, b: string): void {
  const said = m.a.construction ? m.issues.find((i) => i.code === 'JOINT_NO_ROOM' && i.params?.a === p.name && i.params?.b === b) : undefined;
  if (!said) { m.issue('JOINT_NO_ROOM', { a: p.name, b }, p); return; }
  said.params = { a: p.name, b, reason: 'SEVERAL', n: Number(said.params?.n ?? 1) + 1 };
  said.message = TEXTS.JOINT_NO_ROOM.text(said.params);
}

export function applyJoinery(a: CabinetAssembly, rules: ProductionRules, r: EngineResult): MachiningResult {
  if (a.support === 'CUT_ONLY') return { hardware: [], issues: [] };
  const m = new Machining(a, TEXTS);
  const system: JointSystem = rules.joinery.system === 'AUTO' ? (r.imbinare === 'confirmat' ? 'CONFIRMAT' : 'ECCENTRIC') : rules.joinery.system;
  const boards = a.boards.filter((b) => !b.approximate);
  const of = (kinds: BoardKind[]) => boards.filter((b) => kinds.includes(b.kind));
  const k = a.construction;

  for (const kind of k ? OWN_ORDER : ORDER) {
    for (const p of of([kind])) {
      const own = k && !TABLE.includes(kind) ? k : null;
      for (const c of contactsOf(m, p, ['W1', 'W2'], of((own ? OWN_JOINS : JOINS)[kind] ?? []))) {
        const short = c.to - c.from <= RAIL_MAX_MM || (!!own && (kind === 'RAIL' || c.q.kind === 'RAIL'));
        const dowel = rules.joinery.dowels === 'ALL' || (rules.joinery.dowels === 'RAILS' && short && c.axis === 2);
        if (own && own.joints.layout === 'EVEN') {
          const { asked, at } = ownPositions(c, own, a.D);
          const end = kind === 'RAIL' ? Math.min(MIN_END_MM, own.joints.railEndMm) : MIN_END_MM;
          /* intai toate suruburile, abia apoi diblurile: un diblu nu ia locul imbinarii urmatoare */
          const got = at.map((s) => connect(m, c, s, system, rules, r, false, { end })).filter((x): x is number => x !== null);
          if (dowel) for (const x of dowelSpots(kindsFor(m, c, system, rules, r, true)[0], got, c.from, c.to, c.axis === 2 ? a.D / 2 : undefined)) oneDowel(m, c, x, rules);
          /* o cota mutata se spune; una pentru care nu e loc deloc are avertizarea ei */
          if (asked.length && got.some((x) => !asked.some((y) => Math.abs(x - y) <= 0.5))) m.issue('JOINT_MOVED', { a: p.name, asked: measures(asked), at: measures(got) }, p);
          continue;
        }
        const count = short ? 1 : CARCASS.includes(kind) && a.H > TALL_MM ? 3 : 2;
        const spots = connectorPositions(c, count, rules, a.D, system === 'CONFIRMAT');
        let first: number | null = null;
        spots.forEach((s, i) => {
          /* grila simetrica: cand primul s-a mutat (plinta ii acopera locasul), ultimul se muta la fel, ca laterala sa ramana simetrica */
          const mirrored = rules.joinery.grid === 'SYMMETRIC' && i > 0 && i === spots.length - 1 && first !== null && first !== spots[0];
          const at = connect(m, c, mirrored ? c.from + c.to - (first as number) : s, system, rules, r, dowel, own ? { end: MIN_END_MM } : undefined);
          if (i === 0) first = at;
        });
      }
    }
  }
  /* spatele vazut din placa: capul surubului ar ramane pe fata lui, deci la corpul firmei se da din start excentric */
  joinVisibleBack(m, boards, k ? 'ECCENTRIC' : system, rules, r);
  if (k?.drawers.box === 'HIDDEN') joinHiddenBoxes(m, of(['BOX_SIDE', 'BOX_FRONT', 'BOX_BACK', 'BOX_BOTTOM']), rules);
  else joinDrawerBoxes(m, of(['BOX_SIDE']), of(['BOX_FRONT', 'BOX_BACK']), rules);
  const { confirmatEdgeDiameterMm: edge, confirmatFaceDiameterMm: face } = rules.joinery;
  if (k && edge >= face && m.hardware.some((h) => h.kind === 'CONFIRMAT')) m.issue('CONFIRMAT_LOOSE', { edge, face });
  return { hardware: m.hardware, issues: m.issues };
}

/* un conector (cu diblu langa el, cand e cerut), mutat din 32 in 32 cand locul e ocupat. `own` = dupa regulile de constructie, cu
   distanta cea mai mica ingaduita pana la capatul imbinarii */
function connect(m: Machining, c: Contact, s: number, system: JointSystem, rules: ProductionRules, r: EngineResult, dowel: boolean, own?: { end: number }): number | null {
  if (c.p.thickness < 15) { m.issue('THIN_BOARD_JOINT', { a: c.p.name, t: c.p.thickness }, c.p); return null; }
  const inward = inwardOf(m, c, s);
  const steps = (c.to - c.from > 200 ? [0, 32, -32, 64, -64, 96] : [0, 16, -16, 24, -24]).map((x) => x * inward);
  const end = own?.end ?? MIN_END_MM;
  const put = (kind: JointKind): number | null => {
    const id = m.nextJoint();
    for (const step of steps) {
      const at = s + step;
      if (at < c.from + end - 1e-6 || at > c.to - end + 1e-6) continue;
      for (const { set, mouth, under } of fittingsAt(kind, m, c, at, rules, r, id)) {
        const holes = set.filter((h) => h.op.purpose !== 'MARK'), open = holes[0];
        /* locasul excentricului / capul confirmatului trebuie sa ramana la vedere pana la strangere; usile glisante si politele mobile se pun dupa ea */
        if (!m.fits(holes) || m.covered(open.board, open.op.face, mouth, open.op.d / 2 + 1, m.a.construction ? (b) => b.kind === 'SLIDING_DOOR' || b.kind === 'SHELF' || !!under?.(b) : under)) continue;
        /* semnele au 1 mm: unul fara loc lipseste, imbinarea ramane intreaga */
        commit(m, c, [...holes, ...set.filter((h) => h.op.purpose === 'MARK' && m.fits([h], 1, 1))], id);
        return at;
      }
    }
    return null;
  };
  let at: number | null = null;
  const kinds = kindsFor(m, c, system, rules, r, !!own);
  for (const kind of kinds) {
    at = put(kind);
    if (at === null) continue;
    /* cu regulile de constructie excentricul de sub o placa vazuta e spus deja (SEEN_JOINT_OPEN) */
    if (kind === 'ECCENTRIC' && system === 'CONFIRMAT' && (!own || kinds[0] === 'CONFIRMAT')) m.issue('CONFIRMAT_BLOCKED', { a: c.p.name, b: c.q.name, ...(m.a.construction ? { screw: 'EURO' } : {}) }, c.p);
    break;
  }
  if (at === null) { noRoom(m, c.p, c.q.name); return null; }
  if (dowel) besideDowel(m, c, at, inward, rules);
  return at;
}
/* spre mijlocul imbinarii; un singur conector la mijloc (traversele): spre mijlocul corpului, ca fata si spatele sa iasa in oglinda */
function inwardOf(m: Machining, c: Contact, s: number): 1 | -1 {
  const middle = (c.from + c.to) / 2, centre = c.axis === 2 ? m.a.D / 2 : middle;
  return Math.abs(s - middle) < 0.01 ? (s <= centre ? 1 : -1) : s < middle ? 1 : -1;
}
/* diblul de langa un conector, unde are loc */
function besideDowel(m: Machining, c: Contact, at: number, inward: 1 | -1, rules: ProductionRules): void {
  const id = m.nextJoint();
  for (const step of [32, -32, 48, -48, 24, -24].map((x) => x * inward)) {
    const d = at + step;
    if (d < c.from + 12 || d > c.to - 12) continue;
    const set = dowelPair(c, d, rules, id);
    if (m.fits(set)) { commit(m, c, set, id); return; }
  }
}

/* cu regulile firmei locul lui e numarat si in pret: cand il ocupa alta gaura (polita de pe cealalta fata a despartitorului), se muta cat
   trebuie; daca tot nu incape, se spune */
function oneDowel(m: Machining, c: Contact, at: number, rules: ProductionRules): void {
  const id = m.nextJoint();
  for (const step of [0, 32, -32, 48, -48, 24, -24, 64, -64]) {
    if (at + step < c.from + 12 || at + step > c.to - 12) continue;
    const set = dowelPair(c, at + step, rules, id);
    if (m.fits(set)) { commit(m, c, set, id); return; }
  }
  noRoom(m, c.p, c.q.name);
}

/* prinderea incercata intr-un loc: gaurile ei, gura celei care ramane la vedere pana la strangere si placile care au voie s-o acopere */
interface Fitting { set: PlacedHole[]; mouth: Vec3; under?: (b: PlacedBoard) => boolean }
function fittingsAt(kind: JointKind, m: Machining, c: Contact, at: number, rules: ProductionRules, r: EngineResult, id: string): Fitting[] {
  const w = pointAt(c, at), into = opposite(faceNormal(c.p.frame, c.edge));
  if (kind === 'ECCENTRIC') {
    const camFace = camFaceOf(c.p, m.a, r, rules, w[1]);
    return [{ set: eccentric(c, at, rules, camFace, id), mouth: move(move(w, into, rules.joinery.camDistanceMm), faceNormal(c.p.frame, camFace), c.p.thickness / 2) }];
  }
  if (kind === 'CONFIRMAT') {
    const set = confirmat(c, at, rules, id);
    /* capul confirmatului de sub un panou de capat (sau de sub plinta) e bun: panoul se pune la urma, tocmai ca sa-l ascunda */
    return [{ set, mouth: move(w, faceNormal(c.q.frame, set[0].op.face), c.q.thickness), under: (b) => b.kind === 'END_PANEL' || (!!m.a.construction && b.kind === 'PLINTH') }];
  }
  if (kind === 'RAFIX') {
    const set = rafix(c, at, rules, id);
    return [{ set, mouth: move(move(w, into, jointMm(rules, 'rafixDistanceMm')), '-Y', c.p.thickness / 2) }];
  }
  return cupSides(m.a, c, r, rules).map((side) => ({ set: seenJoint(c, at, rules, side, id), mouth: move(w, side, jointMm(rules, 'seenOffsetMm')), under: (b) => b === c.p }));
}
/* de ce parte a placii prinse sta carcasa Ø25: spre interiorul corpului; la despartitor si la polita fixa se poate si dincolo */
function cupSides(a: CabinetAssembly, c: Contact, r: EngineResult, rules: ProductionRules): AxisDir[] {
  const p = c.p, i = axisIndex(p.frame.n);
  if (p.kind === 'FIXED_SHELF') { const n = camFaceOf(p, a, r, rules, c.plane[1]) === 'A' ? p.frame.n : opposite(p.frame.n); return [n, opposite(n)]; }
  const centre = i === 1 ? a.plinth + a.H / 2 : 0, side = ((c.plane[i] <= centre + 0.01 ? '+' : '-') + 'XYZ'[i]) as AxisDir;
  return p.kind === 'DIVIDER' ? [side, opposite(side)] : [side];
}
function seenJoint(c: Contact, s: number, rules: ProductionRules, side: AxisDir, id: string): PlacedHole[] {
  const at = pointAt(c, s), along = ('+' + 'XYZ'[c.axis]) as AxisDir;
  return [
    holeAt(c.q, c.face, move(at, side, jointMm(rules, 'seenOffsetMm')), SEEN_CUP_MM, Math.min(jointMm(rules, 'seenDepthMm'), c.q.thickness - 2), 'SEEN_CUP', id),
    holeAt(c.p, c.edge, at, SEEN_SCREW_MM, jointMm(rules, 'seenScrewDepthMm'), 'SEEN_SCREW', id),
    ...[-MARK_STEP_MM, MARK_STEP_MM].map((by) => holeAt(c.q, c.face, move(at, along, by), MARK_MM, MARK_DEPTH_MM, 'MARK', id)),
  ];
}
function rafix(c: Contact, s: number, rules: ProductionRules, id: string): PlacedHole[] {
  const at = move(pointAt(c, s), '-Y', c.p.thickness / 2), distance = jointMm(rules, 'rafixDistanceMm');
  const housing = holeAt(c.p, faceByNormal(c.p.frame, '-Y'), move(at, opposite(faceNormal(c.p.frame, c.edge)), distance), RAFIX_MM, Math.min(jointMm(rules, 'rafixDepthMm'), c.p.thickness - 3), 'RAFIX_HOUSING', id);
  if (distance < RAFIX_MM / 2 + SAFE_EDGE_MM) housing.op.open = true;
  return [housing, holeAt(c.q, c.face, move(at, '+Y', RAFIX_AXIS_MM), RAFIX_BOLT_MM, Math.min(rules.shelves.depthMm, c.q.thickness - 3), 'RAFIX_BOLT', id)];
}
/* canalul boltului: nu mai adanc decat poate masina firmei in cant, cat timp ajunge in locas */
function channelDepth(rules: ProductionRules, distance: number): number {
  const most = rules.machine?.edgeDepthMm ?? distance;
  return Math.min(distance, Math.max(most, distance - rules.joinery.camDiameterMm / 2 + 2));
}

/* prima gaura din set e cea care trebuie sa ramana la vedere */
function eccentric(c: Contact, s: number, rules: ProductionRules, camFace: 'A' | 'B', id: string): PlacedHole[] {
  const j = rules.joinery, at = pointAt(c, s), into = opposite(faceNormal(c.p.frame, c.edge));
  return [
    holeAt(c.p, camFace, move(at, into, j.camDistanceMm), j.camDiameterMm, Math.min(camDepthFor(rules, c.p.thickness), c.p.thickness - 2), 'CAM', id),
    holeAt(c.p, c.edge, at, j.boltEdgeDiameterMm, channelDepth(rules, j.camDistanceMm), 'CAM_BOLT_EDGE', id),
    holeAt(c.q, c.face, at, j.boltFaceDiameterMm, Math.min(j.boltFaceDepthMm, c.q.thickness - 3), 'CAM_BOLT_FACE', id),
  ];
}
/* Minifixul cutiei de sertar: alt bolt si alta adancime decat la corp, cu locasul pe fata din afara a cutiei */
function boxCam(c: Contact, s: number, rules: ProductionRules, id: string): PlacedHole[] {
  const j = rules.joinery, at = pointAt(c, s), distance = jointMm(rules, 'boxCamDistanceMm');
  return [
    holeAt(c.p, 'B', move(at, opposite(faceNormal(c.p.frame, c.edge)), distance), j.camDiameterMm, Math.min(jointMm(rules, 'boxCamDepthMm'), c.p.thickness - 2), 'CAM', id),
    holeAt(c.p, c.edge, at, j.boltEdgeDiameterMm, channelDepth(rules, distance), 'CAM_BOLT_EDGE', id),
    holeAt(c.q, c.face, at, BOX_BOLT_MM, Math.min(BOX_BOLT_DEPTH_MM, c.q.thickness - 3), 'CAM_BOLT_FACE', id),
  ];
}
function confirmat(c: Contact, s: number, rules: ProductionRules, id: string): PlacedHole[] {
  const j = rules.joinery, at = pointAt(c, s), outer = c.face === 'A' ? 'B' : 'A';
  /* prin placa subtire surubul intra mai adanc; peste cota firmei se merge doar cat poate masina ei, altfel piesa ramane fara fisier */
  const tip = Math.max(j.confirmatEdgeDepthMm, CONFIRMAT_LENGTH_MM - c.q.thickness + CONFIRMAT_TIP_MM), depth = Math.min(tip, Math.max(j.confirmatEdgeDepthMm, rules.machine?.edgeDepthMm ?? tip));
  return [
    holeAt(c.q, outer, at, j.confirmatFaceDiameterMm, c.q.thickness, 'CONFIRMAT_FACE', id, true),
    holeAt(c.p, c.edge, at, j.confirmatEdgeDiameterMm, depth, 'CONFIRMAT_EDGE', id),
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
  /* boltul e lung cat e de la placa pana la excentric; in desenele de pana acum, mereu 34 */
  const cam = m.a.construction ? set.find((h) => h.op.purpose === 'CAM') : undefined, i = axisIndex(into);
  const boltMm = (from: Vec3): number => (cam ? Math.round(10 * Math.abs(faceHoleWorld(cam)[i] - from[i])) / 10 : 34);
  for (const h of set) {
    if (h.op.face !== 'A' && h.op.face !== 'B') continue;
    const base = { position: faceHoleWorld(h), boardKey: h.board.key, jointId, drilled: true, ...drawer };
    const dir = opposite(faceNormal(h.board.frame, h.op.face));
    if (h.op.purpose === 'CAM') m.hardware.push({ kind: 'CAM', dir, size: h.op.d, ...base });
    else if (h.op.purpose === 'CAM_BOLT_FACE') m.hardware.push({ kind: 'CAM_BOLT', dir: into, size: boltMm(base.position), ...base });
    else if (h.op.purpose === 'CONFIRMAT_FACE') m.hardware.push({ kind: 'CONFIRMAT', dir, size: CONFIRMAT_LENGTH_MM, ...base });
    else if (h.op.purpose === 'DOWEL_FACE') m.hardware.push({ kind: 'DOWEL', dir: into, size: 30, ...base });
    else if (h.op.purpose === 'SEEN_CUP') m.hardware.push({ kind: 'SEEN_JOINT', dir, size: h.op.d, ...base });
    else if (h.op.purpose === 'RAFIX_HOUSING') m.hardware.push({ kind: 'RAFIX', dir, size: h.op.d, ...base });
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
        const set = boxPair(c, s, rules, id);
        if (m.fits(set)) commit(m, c, set, id); else noRoom(m, c.p, c.q.name);
      }
    }
  }
}
const boxPair = (c: Contact, s: number, rules: ProductionRules, id: string): PlacedHole[] =>
  (rules.joinery.boxJoint === 'CONFIRMAT' ? confirmat : rules.joinery.boxJoint === 'MINIFIX' ? boxCam : dowelPair)(c, s, rules, id);

/* cutia pe glisiere ascunse: lateralele intregi, fundul intre ele, fata interioara si spatele asezate pe fund. Fundul se prinde de
   fiecare laterala in doua locuri (la Minifix si cu cate un diblu langa), fata si spatele la mijlocul inaltimii si, de dedesubt, prin fund */
function joinHiddenBoxes(m: Machining, boards: PlacedBoard[], rules: ProductionRules): void {
  /* sertarele metalice nu au laterale din placa: nimic de imbinat */
  const drawers = new Set(boards.filter((b) => b.kind === 'BOX_SIDE').map((b) => b.drawer));
  if (!drawers.size) return;
  if (rules.joinery.boxJoint === 'NONE') { m.issue('DRAWER_BOX_JOINT'); return; }
  const minifix = rules.joinery.boxJoint === 'MINIFIX', dowels = rules.joinery.boxJoint === 'DOWEL';
  for (const drawer of drawers) {
    /* glisiera aleasa cere alta cutie: gaurile pentru cea din oferta ar cadea alaturi. La Matrix cotele le-a raspuns firma, ramane doar
       grosimea lateralelor; cealalta glisiera spune singura ca lipsesc si gaurile cutiei (RUNNER_OTHER_BOX) */
    const slot = m.a.drawers.find((d) => d.index === drawer), box = slot ? undermountBox(m.a.boards, slot, rules, true) : null;
    if (box && rules.runners.ball !== 'MATRIX_UM_A30') continue;
    if (box && box.sideMm > box.maxSide) { m.issue('DRAWER_BOX_JOINT_SIZE'); continue; }
    const of = (...kinds: BoardKind[]) => boards.filter((b) => b.drawer === drawer && kinds.includes(b.kind)), sides = of('BOX_SIDE'), bottoms = of('BOX_BOTTOM'), ends = of('BOX_FRONT', 'BOX_BACK');
    const add = (c: Contact, s: number, pair: typeof boxPair) => {
      const id = m.nextJoint(), set = pair(c, s, rules, id);
      if (m.fits(set, BOX_EDGE_MM)) commit(m, c, set, id); else noRoom(m, c.p, c.q.name);
    };
    const both = (c: Contact, end: number): number[] => { const e = Math.min(end, (c.to - c.from) / 3); return [c.from + e, c.to - e]; };
    /* toate capetele se ating: o piesa care nu mai sta langa pereche nu ramane fara gauri pe tacute */
    const touching = (p: PlacedBoard, edges: EdgeId[], qs: PlacedBoard[], want: number): Contact[] => {
      const found = contactsOf(m, p, edges, qs, 3);
      if (found.length < want) noRoom(m, p, qs[0]?.name ?? '?');
      return found;
    };
    for (const p of bottoms) for (const c of touching(p, ['W1', 'W2'], sides, 2)) {
      for (const s of both(c, BOX_CAM_END_MM)) add(c, s, boxPair);
      if (minifix) for (const s of both(c, BOX_DOWEL_END_MM)) add(c, s, dowelPair);
    }
    for (const p of ends) {
      for (const c of touching(p, ['W1', 'W2'], sides, 2)) {
        /* la mijlocul inaltimii, in milimetri intregi de la muchia de jos; suruburile si diblurile, cate doua */
        const e = Math.min(35, (c.to - c.from) / 4);
        for (const s of minifix ? [c.to - Math.round((c.to - c.from) / 2)] : [c.from + e, c.to - e]) add(c, s, boxPair);
      }
      for (const c of touching(p, ['L2'], bottoms, 1)) for (const s of both(c, BOX_SCREW_END_MM)) add(c, s, dowels ? dowelPair : confirmat);
    }
  }
}
