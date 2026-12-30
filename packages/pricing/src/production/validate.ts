/* Productie: verificarea programului de gaurire al unui corp, dupa ce a fost facut. Nu se bazeaza pe regulile care au pus
   gaurile: le recalculeaza locul in corpul montat si cere ca perechile sa se intalneasca, gaurile sa nu iasa din placa si sa nu
   intre una in alta, iar numarul lor sa fie cel platit in oferta. O eroare aici opreste fisierele pentru masini ale piesei. */
import { num, type EngineResult } from './engine-result';
import { axisIndex, axisSign, boxOf, holeInWorld, isEdge, opposite } from './geometry';
import { ro } from './hardware';
import { MARK_STEP_MM, RAFIX_AXIS_MM } from './joinery';
import { machineSays, type MachineLimitKey } from './export-rules';
import { cylinderOf, jointMm, opensAtEnd, wallBetween } from './machining';
import type { ProductionRules } from './rules';
import { edgeCut } from '../v2/construction';
import type { BoardKind, CabinetAssembly, EdgeId, HardwareItem, HoleOp, HolePurpose, IssueSeverity, PlacedBoard, ProductionIssue, ProductionModel, Vec3 } from './types';

const MEET_MM = 1.3;              // rostul admis intre doua placi lipite
/* `assumed` = limita o stim din valorile de pornire, nu de la firma: fisierul se da, iar omul verifica daca masina lui ia piesa */
interface IssueText { severity: IssueSeverity; text: (p: Record<string, string | number>) => string }
const TEXTS: Record<string, IssueText & { assumed?: IssueText }> = {
  HOLE_OUTSIDE: { severity: 'ERROR', text: (p) => `O gaură de Ø${p.d} mm iese din placa „${p.board}” — piesa nu are program până nu se corectează.` },
  HOLE_TOO_DEEP: { severity: 'ERROR', text: (p) => `O gaură de Ø${p.d}×${p.depth} mm trece prin placa „${p.board}” — verificați adâncimile din regulile de producție.` },
  HOLE_DEPTH_CUT: { severity: 'INFO', text: (p) => `În placa de ${ro(p.t)} mm nu încape adâncimea cerută pentru ${p.hole}: gaura se dă de ${ro(p.made)} mm, nu de ${ro(p.asked)} mm.` },
  HOLES_COLLIDE: { severity: 'ERROR', text: (p) => `Două găuri se ating în placa „${p.board}” (${p.a} și ${p.b}) — piesa nu are program până nu se corectează.` },
  HOLES_CLOSE: { severity: 'WARN', text: (p) => `Între două găuri din placa „${p.board}” rămân doar ${p.wall} mm — verificați piesa.` },
  JOINT_BROKEN: { severity: 'ERROR', text: (p) => `Găurile unei îmbinări dintre „${p.a}” și „${p.b}” nu se întâlnesc — piesele nu au program până nu se corectează.` },
  HINGE_BROKEN: { severity: 'ERROR', text: (p) => `Locașul și plăcuța unei balamale nu sunt la aceeași înălțime (ușa ${p.door}) — piesele nu au program până nu se corectează.` },
  SHELF_UNSUPPORTED: { severity: 'WARN', text: () => 'O poliță nu are patru suporți la înălțimea ei — verificați-o la montaj.' },
  CONNECTORS_DIFFER: { severity: 'INFO', text: (p) => `În ofertă sunt ${p.billed} conectori, iar programul are ${p.drilled} — diferența se face pe loc.` },
  BOARDS_OVERLAP: { severity: 'WARN', text: (p) => `Plăcile „${p.a}” și „${p.b}” se suprapun în corp: verificați cotele corpului înainte de a face piesele.` },
  DRAWER_BLOCKED: { severity: 'ERROR', text: (p) => (p.reason === 'DEEP' ? `Cutia sertarului are ${ro(p.box)} mm lungime, iar corpul ${ro(p.body)} mm adâncime: măriți adâncimea la cel puțin ${ro(p.need)} mm sau alegeți o glisieră mai scurtă. Până atunci piesa nu are program.` : `Sertarul nu se poate deschide: când iese, „${p.a}” se lovește de „${p.b}” (se suprapun cu ${ro(p.mm)} mm în înălțime). Faceți cutia mai joasă sau schimbați fronturile; până atunci piesa nu are program.`) },
  HINGES_DIFFER: { severity: 'WARN', text: (p) => `În ofertă sunt ${p.billed} balamale, iar programul are ${p.drilled} — verificați ușile.` },
  PART_BAND_SMALL: { severity: 'WARN', text: (p) => `Piesa „${p.board}” are ${ro(p.size)} mm, iar mașina de cant ia de la ${ro(p.limit)} mm: cantuiți o bucată mai mare, apoi tăiați-o la cotă.`,
    assumed: { severity: 'WARN', text: (p) => `Piesa „${p.board}” are ${ro(p.size)} mm, iar limita pusă de noi pentru mașina de cant e ${ro(p.limit)} mm: dacă a dumneavoastră nu o ia, cantuiți o bucată mai mare, apoi tăiați-o la cotă.` } },
  PART_DRILL_SMALL: { severity: 'WARN', text: (p) => `Piesa „${p.board}” are ${ro(p.size)} mm, iar mașina de găurit ia de la ${ro(p.limit)} mm: piesa se găurește de mână.`,
    assumed: { severity: 'INFO', text: (p) => `Piesa „${p.board}” are ${ro(p.size)} mm, sub limita pusă de noi pentru mașina de găurit (${ro(p.limit)} mm): programul ei se dă; verificați dacă mașina dumneavoastră o ia.` } },
  PART_DRILL_BIG: { severity: 'WARN', text: (p) => `Piesa „${p.board}” are ${ro(p.size)} mm și nu încape în mașina de găurit (cel mult ${ro(p.limit)} mm): se găurește de mână sau împărțiți corpul.`,
    assumed: { severity: 'INFO', text: (p) => `Piesa „${p.board}” are ${ro(p.size)} mm, peste limita pusă de noi pentru mașina de găurit (${ro(p.limit)} mm): programul ei se dă; verificați dacă încape în mașina dumneavoastră.` } },
  DRILL_BIT_MISSING: { severity: 'WARN', text: (p) => `Mașina nu are burghiu de Ø${ro(p.d)} mm pentru fața piesei „${p.board}”: piesa se găurește de mână.`,
    assumed: { severity: 'INFO', text: (p) => `Fața piesei „${p.board}” cere burghiu de Ø${ro(p.d)} mm, care nu e în lista pusă de noi: programul ei se dă; verificați dacă mașina dumneavoastră îl are.` } },
  EDGE_BIT_MISSING: { severity: 'WARN', text: (p) => `Mașina nu are burghiu de Ø${ro(p.d)} mm pentru muchia piesei „${p.board}”: piesa se găurește de mână.`,
    assumed: { severity: 'INFO', text: (p) => `Muchia piesei „${p.board}” cere burghiu de Ø${ro(p.d)} mm, care nu e în lista pusă de noi: programul ei se dă; verificați dacă mașina dumneavoastră îl are.` } },
  EDGE_HOLE_DEEP: { severity: 'WARN', text: (p) => `Găurile din muchia piesei „${p.board}” au ${ro(p.depth)} mm, iar mașina ajunge la ${ro(p.limit)} mm: piesa se găurește de mână.`,
    assumed: { severity: 'INFO', text: (p) => `Găurile din muchia piesei „${p.board}” au ${ro(p.depth)} mm, peste limita pusă de noi (${ro(p.limit)} mm): programul ei se dă; verificați dacă mașina dumneavoastră ajunge până acolo.` } },
};
const NAMES: Partial<Record<HolePurpose, string>> = {
  CAM: 'excentric', CAM_BOLT_EDGE: 'canal bolț', CAM_BOLT_FACE: 'bolț', CONFIRMAT_FACE: 'confirmat', CONFIRMAT_EDGE: 'confirmat', DOWEL_FACE: 'diblu', DOWEL_EDGE: 'diblu',
  SHELF_PIN: 'suport poliță', HINGE_CUP: 'balama', HINGE_SCREW: 'șurub balama', HINGE_PLATE: 'plăcuță balama', RUNNER: 'glisieră', HANDLE: 'mâner', RAIL: 'bară', LEG: 'picior',
  SEEN_CUP: 'carcasă prindere', SEEN_SCREW: 'șurub prindere', RAFIX_HOUSING: 'locaș Rafix', RAFIX_BOLT: 'bolț Rafix', MARK: 'semn',
};
/** felul gaurii dupa numele din avertizari: pagina in engleza il spune pe limba ei */
export const holeOfName = (name: string): HolePurpose | undefined => (Object.keys(NAMES) as HolePurpose[]).find((k) => NAMES[k] === name);

/** piesele fara desen, fara program si fara cod de bare. Eroarea unei piese o opreste pe ea; eroarea unui corp (fara piesa) ii
 *  opreste toate piesele; eroarea fara corp opreste tot proiectul. Singurul loc unde se hotaraste asta: fise, etichete, fisiere, ecran */
export function blockedParts(model: Pick<ProductionModel, 'parts' | 'issues'>): Set<string> {
  const errors = model.issues.filter((i) => i.severity === 'ERROR'), whole = errors.some((i) => !i.partId && !i.cabinetId);
  const parts = new Set(errors.map((i) => i.partId)), cabinets = new Set(errors.filter((i) => !i.partId).map((i) => i.cabinetId));
  return new Set(model.parts.filter((p) => whole || parts.has(p.id) || cabinets.has(p.cabinetId)).map((p) => p.id));
}

/* adancimile scrise de firma. In placa mai subtire gaura se da cat se poate, iar diferenta se spune: pe piesa nu iese cota din reguli */
const ASKED_DEPTH: Partial<Record<HolePurpose, (r: ProductionRules, box: boolean) => number | null | undefined>> = {
  CAM: (r, box) => (box && r.joinery.boxJoint === 'MINIFIX' ? jointMm(r, 'boxCamDepthMm') : r.joinery.camDepthMm), CAM_BOLT_FACE: (r, box) => (box ? null : r.joinery.boltFaceDepthMm),
  DOWEL_FACE: (r) => r.joinery.dowelFaceDepthMm, SEEN_CUP: (r) => jointMm(r, 'seenDepthMm'), RAFIX_HOUSING: (r) => jointMm(r, 'rafixDepthMm'), RAFIX_BOLT: (r) => r.shelves.depthMm, SHELF_PIN: (r) => r.shelves.depthMm,
  HINGE_CUP: (r) => r.hinges.cupDepthMm, HINGE_SCREW: (r) => r.hinges.screwDepthMm, HINGE_PLATE: (r) => r.hinges.plateDepthMm, RUNNER: (r) => r.runners.depthMm, RAIL: (r) => r.rails.depthMm, LEG: (r) => r.legs.depthMm,
};

interface Hole { board: PlacedBoard; op: HoleOp; mouth: Vec3; dir: ReturnType<typeof holeInWorld>['dir']; bottom: Vec3 }
const distance = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export function validateCabinet(a: CabinetAssembly, rules: ProductionRules, r: EngineResult, hardware: HardwareItem[]): ProductionIssue[] {
  const issues: ProductionIssue[] = [];
  const report = (code: string, params: Record<string, string | number> = {}, board?: PlacedBoard) => {
    if (issues.some((i) => i.code === code && i.boardKey === board?.key && JSON.stringify(i.params ?? {}) === JSON.stringify(params))) return;
    const said = (params.reason === 'ASSUMED' && TEXTS[code].assumed) || TEXTS[code];
    issues.push({ code, severity: said.severity, ...(board ? { boardKey: board.key } : {}), ...(Object.keys(params).length ? { params } : {}), message: said.text(params) });
  };
  machineLimits(a, rules, report);
  if (a.support === 'CUT_ONLY') return issues;
  overlaps(a, (x, y) => report('BOARDS_OVERLAP', { a: x.name, b: y.name }, x));

  const holes: Hole[] = [];
  for (const board of a.boards) {
    const own = board.ops.filter((o): o is HoleOp => o.kind === 'HOLE');
    for (const op of own) {
      const at = holeInWorld(board, op);
      holes.push({ board, op, ...at });
      checkInside(board, op, report);
      const asked = a.construction && !op.through && !isEdge(op.face) ? ASKED_DEPTH[op.purpose]?.(rules, board.drawer !== undefined) : null;
      if (asked && op.depth < asked - 0.05) report('HOLE_DEPTH_CUT', { t: board.thickness, hole: NAMES[op.purpose] ?? op.purpose, made: op.depth, asked });
    }
    for (let i = 0; i < own.length; i++) {
      for (let j = i + 1; j < own.length; j++) {
        const same = own[i].jointId !== undefined && own[i].jointId === own[j].jointId;
        if (same) continue;
        const wall = wallBetween(cylinderOf(board, own[i]), cylinderOf(board, own[j]));
        const params = { board: board.name, a: NAMES[own[i].purpose] ?? own[i].purpose, b: NAMES[own[j].purpose] ?? own[j].purpose };
        if (wall < 0.5) report('HOLES_COLLIDE', params, board);
        else if (wall < 2) report('HOLES_CLOSE', { board: board.name, wall: Math.round(wall * 10) / 10 }, board);
      }
    }
  }

  /* perechile unei imbinari se intalnesc in corpul montat */
  const joints = new Map<string, Hole[]>();
  for (const h of holes) if (h.op.jointId) joints.set(h.op.jointId, [...(joints.get(h.op.jointId) ?? []), h]);
  for (const set of joints.values()) {
    const one = (p: HolePurpose) => set.filter((h) => h.op.purpose === p);
    const broken = (x: Hole, y?: Hole) => { report('JOINT_BROKEN', { a: x.board.name, b: y?.board.name ?? '?' }, x.board); if (y) report('JOINT_BROKEN', { a: x.board.name, b: y.board.name }, y.board); };
    const cam = one('CAM')[0], channel = one('CAM_BOLT_EDGE')[0], bolt = one('CAM_BOLT_FACE')[0];
    if (cam || channel || bolt) {
      const first = cam ?? channel ?? bolt;
      if (!cam || !channel || !bolt || set.length !== 3) { broken(first); continue; }
      const axis = axisIndex(channel.dir);
      const toCam = axisSign(channel.dir) * (cam.mouth[axis] - channel.mouth[axis]);
      /* Minifixul cutiei de sertar are distanta lui */
      const wanted = rules.joinery.boxJoint === 'MINIFIX' && cam.board.drawer !== undefined ? jointMm(rules, 'boxCamDistanceMm') : rules.joinery.camDistanceMm;
      const ok = cam.board === channel.board && bolt.board !== cam.board
        && distance(bolt.mouth, channel.mouth) <= MEET_MM && bolt.dir === opposite(channel.dir)
        && Math.abs(toCam - wanted) <= 0.05 && channel.op.depth >= toCam - cam.op.d / 2 && channel.op.depth <= toCam + cam.op.d / 2
        && crossing(cam, channel);
      if (!ok) broken(cam, bolt);
      continue;
    }
    const face = one('CONFIRMAT_FACE')[0], edge = one('CONFIRMAT_EDGE')[0];
    if (face || edge) {
      if (!face || !edge) { broken(face ?? edge); continue; }
      const exit: Vec3 = [face.mouth[0], face.mouth[1], face.mouth[2]];
      exit[axisIndex(face.dir)] += axisSign(face.dir) * face.board.thickness;
      if (!(face.op.through && face.dir === edge.dir && distance(exit, edge.mouth) <= MEET_MM)) broken(face, edge);
      continue;
    }
    const seat = one('SEEN_CUP')[0], screw = one('SEEN_SCREW')[0];
    if (seat || screw) {
      if (!seat || !screw || !seenMeets(seat, screw, one('MARK'), jointMm(rules, 'seenOffsetMm')) || set.length !== 2 + one('MARK').length) broken(seat ?? screw, seat ? screw : undefined);
      continue;
    }
    const housing = one('RAFIX_HOUSING')[0], pin = one('RAFIX_BOLT')[0];
    if (housing || pin) {
      if (!housing || !pin || set.length !== 2 || !rafixMeets(housing, pin, jointMm(rules, 'rafixDistanceMm'))) broken(housing ?? pin, housing ? pin : undefined);
      continue;
    }
    const df = one('DOWEL_FACE')[0], de = one('DOWEL_EDGE')[0];
    if (df || de) {
      if (!df || !de) { broken(df ?? de); continue; }
      if (!(df.dir === opposite(de.dir) && distance(df.mouth, de.mouth) <= MEET_MM)) broken(df, de);
      continue;
    }
    const cup = one('HINGE_CUP')[0], plates = one('HINGE_PLATE');
    if (cup && plates.length) {
      /* clapeta are balamalele pe orizontala (x), usile pe verticala (y); placuta e la cota ceruta de la planul carcasei */
      const axis = cup.board.hinge === 'TOP' ? 0 : 1;
      const mid = plates.reduce((s, h) => s + h.mouth[axis], 0) / plates.length;
      const setback = a.D / 2 - plates[0].mouth[2];
      if (Math.abs(mid - cup.mouth[axis]) > 0.1 || Math.abs(setback - rules.hinges.plateSetbackMm) > 0.1 || cup.dir !== '+Z') {
        report('HINGE_BROKEN', { door: (cup.board.door ?? 0) + 1 }, cup.board);
        report('HINGE_BROKEN', { door: (cup.board.door ?? 0) + 1 }, plates[0].board);
      }
    }
  }

  /* politele mobile: cate patru suporti la inaltimea lor */
  if (rules.shelves.holes !== 'NONE') {
    const pins = holes.filter((h) => h.op.purpose === 'SHELF_PIN'), beside = MEET_MM + (a.construction?.shelves.sideMm ?? 0);
    for (const shelf of a.boards.filter((b) => b.kind === 'SHELF' && !b.approximate)) {
      const box = boxOf(shelf), y = box.min[1] - rules.shelves.supportOffsetMm;
      const near = (x: number) => pins.filter((h) => {
        const faces = h.op.through ? [boxOf(h.board).min[0], boxOf(h.board).max[0]] : [h.mouth[0]];
        return Math.abs(h.mouth[1] - y) < 0.2 && faces.some((f) => Math.abs(f - x) <= beside) && h.mouth[2] < box.max[2] - 5 && h.mouth[2] > box.min[2] + 5;
      }).length;
      if (near(box.min[0]) < 2 || near(box.max[0]) < 2) report('SHELF_UNSUPPORTED', {}, shelf);
    }
  }

  /* cutia pe glisiere ascunse sta pe glisiera ei: randul din laterale e la cota ceruta de marginea de jos a cutiei */
  if (a.construction?.drawers.box === 'HIDDEN') {
    for (const d of a.drawers) {
      const box = a.boards.find((b) => b.kind === 'BOX_SIDE' && b.drawer === d.index);
      if (!box) continue;
      const row = boxOf(box).min[1] + a.construction.drawers.belowRowMm;
      for (const h of holes) {
        if (h.op.purpose !== 'RUNNER' || h.board.drawer !== undefined || h.mouth[1] < a.plinth + d.y0 || h.mouth[1] > a.plinth + d.y1) continue;
        const faces = h.op.through ? [boxOf(h.board).min[0], boxOf(h.board).max[0]] : [h.mouth[0]];
        if (faces.some((f) => Math.abs(f + a.W / 2 - d.innerX0) <= MEET_MM || Math.abs(f + a.W / 2 - d.innerX1) <= MEET_MM) && Math.abs(h.mouth[1] - row) > 0.1) report('JOINT_BROKEN', { a: h.board.name, b: box.name }, h.board);
      }
    }
  }

  if (a.construction) blockedDrawers(a, (box, params) => report('DRAWER_BLOCKED', params, box));

  /* platit = gaurit: diferentele se spun, nu schimba pretul. O imbinare = o gaura de prindere in fata placii vecine */
  const carcass = holes.filter((h) => PAID.includes(h.op.purpose) && h.board.drawer === undefined).length;
  const billed = num(r.nrConectori, 0);
  if (carcass !== billed) report('CONNECTORS_DIFFER', { billed, drilled: carcass });
  const hinges = (r.liniiFeronerie ?? []).filter((l) => l.role === 'HINGE').reduce((s, l) => s + l.buc, 0);
  const placed = hardware.filter((h) => h.kind === 'HINGE').length;
  const glass = a.boards.some((b) => (b.kind === 'DOOR' || b.kind === 'FLAP') && b.mat === 'sticla');
  if (hinges && a.shape !== 'colt' && !glass && a.doors.some((d) => d.hinge) && hinges !== placed) report('HINGES_DIFFER', { billed: hinges, drilled: placed });
  return issues;
}

/* limitele masinilor firmei (docs/23 §11): piesa se face, dar nu pe masina aceea, deci se avertizeaza. Aceleasi cote ii opresc si
   fisierul (machineStops din export/cnc.ts), dar numai cand le-a spus firma: o limita pusa de noi da doar de stire (`reason` ASSUMED).
   O versiune inghetata inaintea lor nu are `rules.machine` si ramane cum era */
const LIMIT_EPS_MM = 0.05;
function machineLimits(a: CabinetAssembly, rules: ProductionRules, tell: (code: string, params: Record<string, string | number>, board: PlacedBoard) => void): void {
  const m = rules.machine;
  if (!m) return;
  const report = (code: string, params: Record<string, string | number>, board: PlacedBoard, ...over: (MachineLimitKey | false)[]) => {
    if (over.some(Boolean)) tell(code, machineSays(m, ...over) ? params : { ...params, reason: 'ASSUMED' }, board);
  };
  /* gaurirea inainte de cant se face pe placa taiata */
  const trim = (b: PlacedBoard, k: EdgeId): number => (rules.files.programSize === 'CUT' ? edgeCut(b.edges[k], a.construction) : 0);
  const size = (...list: number[]): string => list.map((x) => String(Math.round(x * 10) / 10)).join(' × ');
  const under = (x: number, key: 'bandLengthMm' | 'bandWidthMm' | 'minLengthMm' | 'minWidthMm') => x < m[key] - LIMIT_EPS_MM && key, above = (x: number, key: 'maxLengthMm' | 'maxWidthMm' | 'maxThicknessMm') => x > m[key] + LIMIT_EPS_MM && key;
  const missing = (list: HoleOp[], bits: number[]): string => [...new Set(list.map((o) => o.d))].filter((d) => !bits.some((x) => Math.abs(x - d) < 0.01)).sort((x, y) => x - y).join(' / ');
  for (const b of a.boards) {
    const board = b.name;
    if (Object.values(b.edges).some(Boolean)) report('PART_BAND_SMALL', { board, size: size(b.length, b.width), limit: size(m.bandLengthMm, m.bandWidthMm) }, b, under(Math.max(b.length, b.width), 'bandLengthMm'), under(Math.min(b.length, b.width), 'bandWidthMm'));
    if (!b.ops.length) continue;
    const l = b.length - Math.round(trim(b, 'W1') + trim(b, 'W2')), w = b.width - Math.round(trim(b, 'L1') + trim(b, 'L2'));
    const [long, wide] = [Math.max(l, w), Math.min(l, w)];
    report('PART_DRILL_SMALL', { board, size: size(l, w), limit: size(m.minLengthMm, m.minWidthMm) }, b, under(long, 'minLengthMm'), under(wide, 'minWidthMm'));
    report('PART_DRILL_BIG', { board, size: size(l, w, b.thickness), limit: size(m.maxLengthMm, m.maxWidthMm, m.maxThicknessMm) }, b, above(long, 'maxLengthMm'), above(wide, 'maxWidthMm'), above(b.thickness, 'maxThicknessMm'));
    const holes = b.ops.filter((o): o is HoleOp => o.kind === 'HOLE'), inEdge = holes.filter((o) => isEdge(o.face));
    const face = missing(holes.filter((o) => !isEdge(o.face)), m.drills), edge = missing(inEdge, m.edgeDrills);
    report('DRILL_BIT_MISSING', { board, d: face }, b, !!face && 'drills');
    report('EDGE_BIT_MISSING', { board, d: edge }, b, !!edge && 'edgeDrills');
    const deepest = Math.max(0, ...inEdge.map((o) => o.depth - trim(b, o.face as EdgeId)));
    report('EDGE_HOLE_DEEP', { board, depth: Math.round(deepest * 10) / 10, limit: m.edgeDepthMm }, b, deepest > m.edgeDepthMm + LIMIT_EPS_MM && 'edgeDepthMm');
  }
}

/* doua placi nu pot sta in acelasi loc. Usile glisante, politele prea dese si cutia de sertar prea inalta au avertizarea lor,
   cu cota de schimbat (assembly.ts, arrangement.ts), deci perechile lor nu se mai spun o data */
const OVERLAP_MM = 0.6;
function overlaps(a: CabinetAssembly, report: (x: PlacedBoard, y: PlacedBoard) => void): void {
  const told = (code: string) => a.issues.some((i) => i.code === code), shelves = told('SHELVES_NO_ROOM'), boxes = told('DRAWER_BOX_TIGHT'), niche = told('NICHE_AT_TOP') || told('NICHE_AT_BOTTOM');
  const skip = (b: PlacedBoard) => b.approximate || b.kind === 'SLIDING_DOOR' || b.kind === 'BACK_PANEL' || b.kind === 'BACK_BOARD'
    || (shelves && b.kind === 'SHELF') || (boxes && b.kind.startsWith('BOX_')) || (niche && b.kind === 'FIXED_SHELF');
  const list = a.boards.filter((b) => !skip(b)).map((b) => ({ b, box: boxOf(b) }));
  list.forEach((x, i) => {
    for (const y of list.slice(i + 1)) {
      if (([0, 1, 2] as const).every((k) => Math.min(x.box.max[k], y.box.max[k]) - Math.max(x.box.min[k], y.box.min[k]) > OVERLAP_MM)) report(x.b, y.b);
    }
  });
}

/* sertarul iese drept in fata, cu frontul si cutia lui: nicio alta placa nu poate sta in drumul lor. Usile se deschid intai */
const OPENED: ReadonlySet<BoardKind> = new Set(['DOOR', 'FLAP', 'SLIDING_DOOR']);
function blockedDrawers(a: CabinetAssembly, report: (box: PlacedBoard, params: Record<string, string | number>) => void): void {
  /* polita mobila fara loc are avertizarea ei: nu opreste sertarul, care iese bine fara ea */
  const homeless = a.issues.some((i) => i.code === 'SHELVES_NO_ROOM');
  const list = a.boards.filter((b) => !b.approximate && !OPENED.has(b.kind) && !(homeless && b.kind === 'SHELF')).map((b) => ({ b, box: boxOf(b) }));
  for (const { b, box } of list) {
    if (b.drawer === undefined) continue;
    /* cutia mai lunga decat corpul iese prin spate: de schimbat e adancimea, nu inaltimea ei. Aceeasi lungime, a cutiei intregi, pe toate
       placile pe care le schimba (fata ei ramane buna) */
    const whole = list.filter((x) => x.b.drawer === b.drawer && x.b.kind.startsWith('BOX_')).map((x) => x.box), back = Math.min(...whole.map((x) => x.min[2]));
    if (back < -a.D / 2 - OVERLAP_MM && b.kind !== 'BOX_FRONT' && b.kind !== 'DRAWER_FRONT') {
      const deep = Math.round(Math.max(...whole.map((x) => x.max[2])) - back);
      report(b, { reason: 'DEEP', box: deep, body: a.D, need: deep + (a.construction?.drawers.box === 'HIDDEN' ? a.construction.drawers.clearanceMm : 0) });
      continue;
    }
    let worst: { b: PlacedBoard; mm: number } | null = null;
    for (const x of list) {
      if (x.b.drawer === b.drawer || x.box.max[2] <= box.min[2] + OVERLAP_MM) continue;
      const over = ([0, 1] as const).map((k) => Math.min(box.max[k], x.box.max[k]) - Math.max(box.min[k], x.box.min[k]));
      if (over.every((mm) => mm > OVERLAP_MM) && over[1] > (worst?.mm ?? 0)) worst = { b: x.b, mm: over[1] };
    }
    if (worst) report(b, { a: b.name, b: worst.b.name, mm: Math.round(worst.mm * 10) / 10 });
  }
}

const PAID: HolePurpose[] = ['CAM_BOLT_FACE', 'CONFIRMAT_FACE', 'SEEN_CUP', 'RAFIX_BOLT'];

/* prinderea care se desface: surubul intra in capatul placii, carcasa sta pe fata atinsa, alaturi de el, iar semnele pe axa lui */
function seenMeets(cup: Hole, screw: Hole, marks: Hole[], offset: number): boolean {
  const c = axisIndex(screw.dir), n = axisIndex(screw.board.frame.n), along = 3 - c - n;
  const near = (x: number, y: number) => Math.abs(x - y) <= 0.05;
  return cup.board !== screw.board && cup.dir === opposite(screw.dir) && Math.abs(cup.mouth[c] - screw.mouth[c]) <= MEET_MM
    && near(Math.abs(cup.mouth[n] - screw.mouth[n]), offset) && near(cup.mouth[along], screw.mouth[along])
    && marks.every((h) => h.board === cup.board && h.dir === cup.dir && near(h.mouth[n], screw.mouth[n]) && near(Math.abs(h.mouth[along] - screw.mouth[along]), MARK_STEP_MM));
}
/* Rafix: boltul din laterala intra in locas, pe la capatul politei, la cota axului fata de fata ei de jos */
function rafixMeets(housing: Hole, bolt: Hole, wanted: number): boolean {
  const c = axisIndex(bolt.dir), along = 3 - c - axisIndex(housing.dir), shelf = boxOf(housing.board);
  if (housing.board === bolt.board || housing.dir !== '+Y' || c === 1) return false;
  const end = axisSign(bolt.dir) > 0 ? shelf.max[c] : shelf.min[c], up = bolt.mouth[1] - housing.mouth[1];
  return Math.abs(end - bolt.mouth[c]) <= MEET_MM && Math.abs(axisSign(bolt.dir) * (end - housing.mouth[c]) - wanted) <= 0.05
    && Math.abs(housing.mouth[along] - bolt.mouth[along]) <= 0.05 && Math.abs(up - RAFIX_AXIS_MM) <= 0.05 && housing.op.depth > up;
}

/* axul locasului trece prin axul canalului (canalul intra in locas la mijlocul placii) */
function crossing(cam: Hole, channel: Hole): boolean {
  const c = axisIndex(channel.dir), k = axisIndex(cam.dir), other = [0, 1, 2].find((i) => i !== c && i !== k) as 0 | 1 | 2;
  if (c === k || Math.abs(cam.mouth[other] - channel.mouth[other]) > 0.05) return false;
  const depth = axisSign(cam.dir) * (channel.mouth[k] - cam.mouth[k]);
  return depth > 0 && depth < cam.op.depth;
}

function checkInside(b: PlacedBoard, op: HoleOp, report: (code: string, params: Record<string, string | number>, board: PlacedBoard) => void): void {
  const c = cylinderOf(b, op), size: Vec3 = [b.length, b.width, b.thickness], open = opensAtEnd(b, op);
  const out = ([0, 1, 2] as const).some((i) => i !== c.axis && !(open && i === 0) && (c.at[i] - c.r < 1 || c.at[i] + c.r > size[i] - 1));
  if (out) report('HOLE_OUTSIDE', { board: b.name, d: op.d }, b);
  if (!op.through && op.depth > size[c.axis] - 1.5) report('HOLE_TOO_DEEP', { board: b.name, d: op.d, depth: op.depth }, b);
}
