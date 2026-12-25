/* Productie: verificarea programului de gaurire al unui corp, dupa ce a fost facut. Nu se bazeaza pe regulile care au pus
   gaurile: le recalculeaza locul in corpul montat si cere ca perechile sa se intalneasca, gaurile sa nu iasa din placa si sa nu
   intre una in alta, iar numarul lor sa fie cel platit in oferta. O eroare aici opreste fisierele pentru masini ale piesei. */
import { num, type EngineResult } from './engine-result';
import { axisIndex, axisSign, boxOf, holeInWorld, opposite } from './geometry';
import { cylinderOf, wallBetween } from './machining';
import type { ProductionRules } from './rules';
import type { CabinetAssembly, HardwareItem, HoleOp, HolePurpose, IssueSeverity, PlacedBoard, ProductionIssue, ProductionModel, Vec3 } from './types';

const MEET_MM = 1.3;              // rostul admis intre doua placi lipite
const TEXTS: Record<string, { severity: IssueSeverity; text: (p: Record<string, string | number>) => string }> = {
  HOLE_OUTSIDE: { severity: 'ERROR', text: (p) => `O gaură de Ø${p.d} mm iese din placa „${p.board}” — piesa nu are program până nu se corectează.` },
  HOLE_TOO_DEEP: { severity: 'ERROR', text: (p) => `O gaură de Ø${p.d}×${p.depth} mm trece prin placa „${p.board}” — verificați adâncimile din regulile de producție.` },
  HOLES_COLLIDE: { severity: 'ERROR', text: (p) => `Două găuri se ating în placa „${p.board}” (${p.a} și ${p.b}) — piesa nu are program până nu se corectează.` },
  HOLES_CLOSE: { severity: 'WARN', text: (p) => `Între două găuri din placa „${p.board}” rămân doar ${p.wall} mm — verificați piesa.` },
  JOINT_BROKEN: { severity: 'ERROR', text: (p) => `Găurile unei îmbinări dintre „${p.a}” și „${p.b}” nu se întâlnesc — piesele nu au program până nu se corectează.` },
  HINGE_BROKEN: { severity: 'ERROR', text: (p) => `Locașul și plăcuța unei balamale nu sunt la aceeași înălțime (ușa ${p.door}) — piesele nu au program până nu se corectează.` },
  SHELF_UNSUPPORTED: { severity: 'WARN', text: () => 'O poliță nu are patru suporți la înălțimea ei — verificați-o la montaj.' },
  CONNECTORS_DIFFER: { severity: 'INFO', text: (p) => `În ofertă sunt ${p.billed} conectori, iar programul are ${p.drilled} — diferența se face pe loc.` },
  BOARDS_OVERLAP: { severity: 'WARN', text: (p) => `Plăcile „${p.a}” și „${p.b}” se suprapun în corp: verificați cotele corpului înainte de a face piesele.` },
  HINGES_DIFFER: { severity: 'WARN', text: (p) => `În ofertă sunt ${p.billed} balamale, iar programul are ${p.drilled} — verificați ușile.` },
};
const NAMES: Partial<Record<HolePurpose, string>> = {
  CAM: 'excentric', CAM_BOLT_EDGE: 'canal bolț', CAM_BOLT_FACE: 'bolț', CONFIRMAT_FACE: 'confirmat', CONFIRMAT_EDGE: 'confirmat', DOWEL_FACE: 'diblu', DOWEL_EDGE: 'diblu',
  SHELF_PIN: 'suport poliță', HINGE_CUP: 'balama', HINGE_SCREW: 'șurub balama', HINGE_PLATE: 'plăcuță balama', RUNNER: 'glisieră', HANDLE: 'mâner', RAIL: 'bară', LEG: 'picior',
};

/** piesele fara desen, fara program si fara cod de bare. Eroarea unei piese o opreste pe ea; eroarea unui corp (fara piesa) ii
 *  opreste toate piesele; eroarea fara corp opreste tot proiectul. Singurul loc unde se hotaraste asta: fise, etichete, fisiere, ecran */
export function blockedParts(model: Pick<ProductionModel, 'parts' | 'issues'>): Set<string> {
  const errors = model.issues.filter((i) => i.severity === 'ERROR'), whole = errors.some((i) => !i.partId && !i.cabinetId);
  const parts = new Set(errors.map((i) => i.partId)), cabinets = new Set(errors.filter((i) => !i.partId).map((i) => i.cabinetId));
  return new Set(model.parts.filter((p) => whole || parts.has(p.id) || cabinets.has(p.cabinetId)).map((p) => p.id));
}

interface Hole { board: PlacedBoard; op: HoleOp; mouth: Vec3; dir: ReturnType<typeof holeInWorld>['dir']; bottom: Vec3 }
const distance = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export function validateCabinet(a: CabinetAssembly, rules: ProductionRules, r: EngineResult, hardware: HardwareItem[]): ProductionIssue[] {
  const issues: ProductionIssue[] = [];
  const report = (code: string, params: Record<string, string | number> = {}, board?: PlacedBoard) => {
    if (issues.some((i) => i.code === code && i.boardKey === board?.key && JSON.stringify(i.params ?? {}) === JSON.stringify(params))) return;
    issues.push({ code, severity: TEXTS[code].severity, ...(board ? { boardKey: board.key } : {}), ...(Object.keys(params).length ? { params } : {}), message: TEXTS[code].text(params) });
  };
  if (a.support === 'CUT_ONLY') return issues;
  overlaps(a, (x, y) => report('BOARDS_OVERLAP', { a: x.name, b: y.name }, x));

  const holes: Hole[] = [];
  for (const board of a.boards) {
    const own = board.ops.filter((o): o is HoleOp => o.kind === 'HOLE');
    for (const op of own) {
      const at = holeInWorld(board, op);
      holes.push({ board, op, ...at });
      checkInside(board, op, report);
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
      const ok = cam.board === channel.board && bolt.board !== cam.board
        && distance(bolt.mouth, channel.mouth) <= MEET_MM && bolt.dir === opposite(channel.dir)
        && Math.abs(toCam - rules.joinery.camDistanceMm) <= 0.05 && channel.op.depth >= toCam - cam.op.d / 2 && channel.op.depth <= toCam + cam.op.d / 2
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
    const pins = holes.filter((h) => h.op.purpose === 'SHELF_PIN');
    for (const shelf of a.boards.filter((b) => b.kind === 'SHELF' && !b.approximate)) {
      const box = boxOf(shelf), y = box.min[1] - rules.shelves.supportOffsetMm;
      const near = (x: number) => pins.filter((h) => {
        const faces = h.op.through ? [boxOf(h.board).min[0], boxOf(h.board).max[0]] : [h.mouth[0]];
        return Math.abs(h.mouth[1] - y) < 0.2 && faces.some((f) => Math.abs(f - x) <= MEET_MM) && h.mouth[2] < box.max[2] - 5 && h.mouth[2] > box.min[2] + 5;
      }).length;
      if (near(box.min[0]) < 2 || near(box.max[0]) < 2) report('SHELF_UNSUPPORTED', {}, shelf);
    }
  }

  /* platit = gaurit: diferentele se spun, nu schimba pretul */
  const carcass = holes.filter((h) => (h.op.purpose === 'CAM_BOLT_FACE' || h.op.purpose === 'CONFIRMAT_FACE') && h.board.drawer === undefined).length;
  const billed = num(r.nrConectori, 0);
  if (carcass !== billed) report('CONNECTORS_DIFFER', { billed, drilled: carcass });
  const hinges = (r.liniiFeronerie ?? []).filter((l) => l.role === 'HINGE').reduce((s, l) => s + l.buc, 0);
  const placed = hardware.filter((h) => h.kind === 'HINGE').length;
  const glass = a.boards.some((b) => (b.kind === 'DOOR' || b.kind === 'FLAP') && b.mat === 'sticla');
  if (hinges && a.shape !== 'colt' && !glass && a.doors.some((d) => d.hinge) && hinges !== placed) report('HINGES_DIFFER', { billed: hinges, drilled: placed });
  return issues;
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

/* axul locasului trece prin axul canalului (canalul intra in locas la mijlocul placii) */
function crossing(cam: Hole, channel: Hole): boolean {
  const c = axisIndex(channel.dir), k = axisIndex(cam.dir), other = [0, 1, 2].find((i) => i !== c && i !== k) as 0 | 1 | 2;
  if (c === k || Math.abs(cam.mouth[other] - channel.mouth[other]) > 0.05) return false;
  const depth = axisSign(cam.dir) * (channel.mouth[k] - cam.mouth[k]);
  return depth > 0 && depth < cam.op.depth;
}

function checkInside(b: PlacedBoard, op: HoleOp, report: (code: string, params: Record<string, string | number>, board: PlacedBoard) => void): void {
  const c = cylinderOf(b, op), size: Vec3 = [b.length, b.width, b.thickness];
  const out = ([0, 1, 2] as const).some((i) => i !== c.axis && (c.at[i] - c.r < 1 || c.at[i] + c.r > size[i] - 1));
  if (out) report('HOLE_OUTSIDE', { board: b.name, d: op.d }, b);
  if (!op.through && op.depth > size[c.axis] - 1.5) report('HOLE_TOO_DEEP', { board: b.name, d: op.d, depth: op.depth }, b);
}
