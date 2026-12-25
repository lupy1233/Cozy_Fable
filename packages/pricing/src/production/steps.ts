/* Productie: montajul pas cu pas al unui corp (docs/23), scos din modelul lui. Ordinea e cea de la masa de lucru: intai ce se
   insurubeaza in placi, apoi carcasa pe o laterala, a doua laterala, spatele, picioarele, interiorul, sertarele, usile si restul.
   Aici sunt doar coduri; textele le pun vizualizatorul si documentele. Ce nu se stie (sine, sabloane, imbinari negaurite) se
   spune printr-un cod, nu se inventeaza. */
import { axisVector, boxOf, type Box3 } from './geometry';
import { HARDWARE_KINDS, type BoardKind, type HardwareItem, type HardwareKind, type ProductionModel, type ProductionPart, type Vec3 } from './types';

export const ASSEMBLY_STEP_KINDS = [
  'PREPARE',         // pe masa: bolturi, placute de balama, glisiere, suporti de polita
  'FRAME',           // prima laterala + fund + capac / traverse + despartitoare; la birou, picioarele cu traversa dintre ele
  'CLOSE',           // a doua laterala; la birou, blatul
  'BACK', 'FEET', 'INSIDE',
  'DRAWERS',         // cutiile
  'DRAWER_FRONTS', 'DOORS', 'FINISH',
  'LOOSE',           // piesele fara imbinari in program: un singur pas, cinstit
] as const;
export type AssemblyStepKind = (typeof ASSEMBLY_STEP_KINDS)[number];

/* numele pasului tine de ce are corpul: picioare fara plinta, doar bara de haine, clapeta in loc de usi */
export const ASSEMBLY_TITLES = [
  'PREPARE', 'FRAME', 'FRAME_DESK', 'CLOSE', 'CLOSE_DESK', 'BACK', 'FEET', 'FEET_LEGS', 'FEET_PLINTH', 'INSIDE', 'INSIDE_RAIL', 'INSIDE_BOTH',
  'DRAWERS', 'DRAWER_FRONTS', 'DOORS', 'DOORS_FLAP', 'FINISH', 'FINISH_HANDLES', 'LOOSE',
] as const;
export type AssemblyTitle = (typeof ASSEMBLY_TITLES)[number];

export const ASSEMBLY_NOTES = [
  'MIRRORED_SIDES', 'DIVIDER_FIRST', 'SHELF_BETWEEN_DIVIDERS', 'TOP_FACE_DOWN', 'DOWELS_DRY', 'DOWELS_GLUE', 'JOINTS_BY_HAND', 'TIGHTEN_CAMS', 'CHECK_DIAGONALS', 'HANG_ON_WALL', 'FIX_TO_WALL',
  'SHELVES_BY_HAND', 'BOX_JOINT_BY_HAND', 'BOX_SYSTEM_SHEET', 'EVEN_GAPS', 'SLIDING_TRACKS', 'CORNER_DOORS', 'HINGE_NO_PLATE', 'LIFT_TEMPLATE', 'ADJUST_HINGES', 'END_PANELS_LAST',
  'TEMPLATE', 'NO_JOINTS',
] as const;
export type AssemblyNote = (typeof ASSEMBLY_NOTES)[number];

export interface AssemblyBoard { partId: string; /** indicele din part.frames */ frame: number }
export interface AssemblyStep {
  kind: AssemblyStepKind;
  title: AssemblyTitle;
  boards: AssemblyBoard[];
  /** cate bucati din fiecare fel, in ordinea din HARDWARE_KINDS (glisierele: bucati, doua la un sertar) */
  hardware: { kind: HardwareKind; count: number }[];
  /** indicii din cabinet.hardware */
  hardwareItems: number[];
  notes: AssemblyNote[];
}

interface Placed extends AssemblyBoard { key: string; part: ProductionPart; box: Box3; step: AssemblyStepKind }

/* de aici in sus corpul se prinde de perete inainte de usi: se poate rasturna */
const TALL_MM = 1500;
const UPRIGHT: ReadonlySet<BoardKind> = new Set(['SIDE', 'TABLE_LEG']);
const JOINED: ReadonlySet<BoardKind> = new Set(['SIDE', 'BOTTOM', 'TOP', 'RAIL', 'DIVIDER', 'FIXED_SHELF', 'TABLE_TOP', 'TABLE_LEG', 'TABLE_RAIL']);
const STEP_OF: Partial<Record<BoardKind, AssemblyStepKind>> = {
  SIDE: 'FRAME', BOTTOM: 'FRAME', TOP: 'FRAME', RAIL: 'FRAME', DIVIDER: 'FRAME', FIXED_SHELF: 'FRAME', TABLE_TOP: 'FRAME', TABLE_LEG: 'FRAME', TABLE_RAIL: 'FRAME',
  BACK_PANEL: 'BACK', BACK_BOARD: 'BACK', PLINTH: 'FEET', SHELF: 'INSIDE',
  BOX_SIDE: 'DRAWERS', BOX_FRONT: 'DRAWERS', BOX_BACK: 'DRAWERS', BOX_BOTTOM: 'DRAWERS', DRAWER_FRONT: 'DRAWER_FRONTS', PULLOUT_FRONT: 'DRAWER_FRONTS',
  DOOR: 'DOORS', SLIDING_DOOR: 'DOORS', FLAP: 'DOORS',
};
const HARDWARE_STEP: Partial<Record<HardwareKind, AssemblyStepKind>> = {
  CAM_BOLT: 'PREPARE', HINGE_PLATE: 'PREPARE', RUNNER: 'PREPARE', SHELF_PIN: 'PREPARE', LEG: 'FEET', HANGER: 'FEET', RAIL: 'INSIDE', HINGE: 'DOORS', LIFT: 'DOORS',
};
const rank = (k: AssemblyStepKind): number => ASSEMBLY_STEP_KINDS.indexOf(k);
const inside = (box: Box3, p: Vec3): boolean => [0, 1, 2].every((i) => p[i] > box.min[i] - 0.5 && p[i] < box.max[i] + 0.5);

export function assemblySteps(model: ProductionModel, cabinetId: string): AssemblyStep[] {
  const cabinet = model.cabinets.find((c) => c.id === cabinetId);
  if (!cabinet) return [];
  const own = new Set(cabinet.partIds), cutOnly = cabinet.support === 'CUT_ONLY';
  const boards = model.parts.filter((p) => p.cabinetId === cabinet.id && own.has(p.id)).flatMap((part) => part.frames.map((f, frame): Placed => ({
    partId: part.id, frame, part, key: part.boardKeys[frame] ?? '', box: boxOf({ frame: f, length: part.length, width: part.width, thickness: part.thickness }),
    step: cutOnly ? 'LOOSE' : STEP_OF[part.kind] ?? 'FINISH',
  })));
  if (!boards.length) return [];

  /* biroul: bolturile traversei ies din picioare, ale blatului in jos. Un picior nu poate intra deodata pe amandoua, deci intai
     cadrul (picioarele si traversa), apoi blatul */
  const desk = boards.some((b) => b.part.kind === 'TABLE_TOP') && boards.some((b) => b.part.kind === 'TABLE_RAIL');
  if (desk) { for (const b of boards) if (b.part.kind === 'TABLE_TOP' && b.step === 'FRAME') b.step = 'CLOSE'; }
  else {
    /* laterala din stanga sta pe masa si primeste restul; celelalte inchid corpul */
    const uprights = boards.filter((b) => b.step === 'FRAME' && UPRIGHT.has(b.part.kind)), middle = (b: Placed) => (b.box.min[0] + b.box.max[0]) / 2;
    const left = Math.min(...uprights.map(middle));
    for (const b of uprights) if (middle(b) > left + 1) b.step = 'CLOSE';
  }

  /* unde se inchide o imbinare: la a doua dintre placile ei */
  const byKey = new Map(boards.map((b) => [b.key, b])), items = cabinet.hardware, joined = new Set<Placed>();
  const bolts = new Map(items.filter((h) => h.kind === 'CAM_BOLT').map((h) => [h.jointId, h]));
  const partner = (h: HardwareItem, first: Placed): Placed | undefined => {
    if (h.kind === 'CAM') { const bolt = bolts.get(h.jointId); return bolt?.boardKey === undefined ? undefined : byKey.get(bolt.boardKey); }
    const d = axisVector(h.dir), by = (h.kind === 'CONFIRMAT' ? first.part.thickness : 0) + 6, at: Vec3 = [h.position[0] + d[0] * by, h.position[1] + d[1] * by, h.position[2] + d[2] * by];
    return boards.find((b) => b !== first && inside(b.box, at));
  };
  const stepOf = (h: HardwareItem): AssemblyStepKind => {
    if (cutOnly) return 'LOOSE';
    if (h.kind !== 'CAM' && h.kind !== 'CONFIRMAT' && h.kind !== 'DOWEL') return HARDWARE_STEP[h.kind] ?? 'FINISH';
    const first = h.boardKey === undefined ? undefined : byKey.get(h.boardKey), second = first && partner(h, first);
    for (const b of [first, second]) if (b) joined.add(b);
    if (h.drawer !== undefined) return 'DRAWERS';
    return first && second && rank(second.step) > rank(first.step) ? second.step : first?.step ?? 'FRAME';
  };
  const steps = new Map<AssemblyStepKind, AssemblyStep>();
  const step = (kind: AssemblyStepKind): AssemblyStep => {
    let s = steps.get(kind);
    if (!s) { s = { kind, title: kind, boards: [], hardware: [], hardwareItems: [], notes: [] }; steps.set(kind, s); }
    return s;
  };
  for (const b of boards) step(b.step).boards.push({ partId: b.partId, frame: b.frame });
  items.forEach((h, i) => step(stepOf(h)).hardwareItems.push(i));

  /* ------------------------------ ce trebuie stiut la fiecare pas ------------------------------ */
  const note = (kind: AssemblyStepKind | undefined, ...codes: AssemblyNote[]) => {
    const s = kind && steps.get(kind);
    if (s) for (const c of codes) if (!s.notes.includes(c)) s.notes.push(c);
  };
  const last = (...kinds: AssemblyStepKind[]) => kinds.find((k) => steps.has(k));
  const has = (kind: AssemblyStepKind, ...hardware: HardwareKind[]) => !!steps.get(kind)?.hardwareItems.some((i) => hardware.includes(items[i].kind));
  const count = (...kinds: BoardKind[]) => boards.filter((b) => kinds.includes(b.part.kind)).length;
  if (cutOnly) note('LOOSE', 'NO_JOINTS');
  else {
    if (count('SIDE') > 1) note(last('PREPARE', 'FRAME'), 'MIRRORED_SIDES');
    /* despartitorul intra pe bolturile fundului si ale capacului; dupa ce acestea stau pe laterala, nu mai are cum. Polita fixa dintre
       doi despartitori intra pe bolturile amandurora, deci inaintea lor */
    const dividers = boards.filter((b) => b.part.kind === 'DIVIDER');
    const beside = (shelf: Placed, side: 'min' | 'max') => dividers.some((d) => Math.abs((side === 'min' ? d.box.max[0] : d.box.min[0]) - shelf.box[side][0]) <= 1
      && d.box.min[1] < shelf.box.max[1] && d.box.max[1] > shelf.box.min[1]);
    if (dividers.length) note('FRAME', boards.some((b) => b.part.kind === 'FIXED_SHELF' && beside(b, 'min') && beside(b, 'max')) ? 'SHELF_BETWEEN_DIVIDERS' : 'DIVIDER_FIRST');
    if (count('TABLE_TOP')) note(desk ? 'CLOSE' : 'FRAME', 'TOP_FACE_DOWN');
    if (has('FRAME', 'DOWEL') || has('CLOSE', 'DOWEL')) note(has('FRAME', 'DOWEL') ? 'FRAME' : 'CLOSE', has('FRAME', 'CAM') || has('CLOSE', 'CAM') ? 'DOWELS_DRY' : 'DOWELS_GLUE');
    /* placa din carcasa fara niciun conector, sau un conector care nu a avut loc */
    const missing = new Set(model.issues.filter((i) => i.cabinetId === cabinet.id && (i.code === 'JOINT_NO_ROOM' || i.code === 'THIN_BOARD_JOINT')).map((i) => i.partId));
    /* la coltul in L fundul si capacul sunt din cate doua bucati, iar imbinarea dintre ele nu e in program */
    const halves = (b: Placed) => cabinet.shape === 'colt' && (b.part.kind === 'BOTTOM' || b.part.kind === 'TOP') && count(b.part.kind) > 1;
    const loose = boards.filter((b) => JOINED.has(b.part.kind) && (!joined.has(b) || missing.has(b.partId) || halves(b)));
    note(loose.some((b) => b.step === 'FRAME') ? 'FRAME' : loose.length ? 'CLOSE' : undefined, 'JOINTS_BY_HAND');
    if (has('FRAME', 'CAM') || has('CLOSE', 'CAM')) note(last('CLOSE', 'FRAME'), 'TIGHTEN_CAMS');
    note('BACK', 'CHECK_DIAGONALS');
    const carcass = last('FEET', 'BACK', 'CLOSE', 'FRAME');
    if (cabinet.suspended) note(carcass, 'HANG_ON_WALL');
    else if (cabinet.H + cabinet.plinth >= TALL_MM) note(carcass, 'FIX_TO_WALL');
    if (count('SHELF') && !items.some((h) => h.kind === 'SHELF_PIN')) note('INSIDE', 'SHELVES_BY_HAND');
    if (cabinet.drawers.some((d) => d.system === 'BOX_SYSTEM')) note('DRAWERS', 'BOX_SYSTEM_SHEET');
    /* cutiile din placi se gauresc una cate una (glisiera poate cere alta cutie decat cea din oferta): niciuna, sau doar o parte */
    const boxed = new Set(items.filter((h) => h.kind === 'CONFIRMAT' || h.kind === 'DOWEL').map((h) => h.drawer));
    const bare = cabinet.drawers.some((d) => d.system !== 'BOX_SYSTEM' && !boxed.has(d.index)) || boards.some((b) => b.step === 'DRAWERS' && missing.has(b.partId));
    if (count('BOX_SIDE') && bare) note('DRAWERS', has('DRAWERS', 'CONFIRMAT', 'DOWEL') ? 'JOINTS_BY_HAND' : 'BOX_JOINT_BY_HAND');
    /* cutia tinuta doar de dibluri: fara adeziv s-ar desface */
    if (has('DRAWERS', 'DOWEL')) note('DRAWERS', 'DOWELS_GLUE');
    note('DRAWER_FRONTS', 'EVEN_GAPS');
    if (count('SLIDING_DOOR')) note('DOORS', 'SLIDING_TRACKS');
    if (cabinet.shape === 'colt') note('DOORS', 'CORNER_DOORS');
    const pieces = (kind: HardwareKind) => items.filter((h) => h.kind === kind).length;
    if (pieces('HINGE') > pieces('HINGE_PLATE')) note('DOORS', 'HINGE_NO_PLATE');
    if (count('FLAP') && !has('DOORS', 'LIFT')) note('DOORS', 'LIFT_TEMPLATE');
    if (has('DOORS', 'HINGE')) note('DOORS', 'ADJUST_HINGES');
    if (count('END_PANEL') && items.some((h) => h.kind === 'CONFIRMAT' && h.drawer === undefined)) note('FINISH', 'END_PANELS_LAST');
    for (const s of steps.values()) if (s.hardwareItems.some((i) => items[i].drilled === false)) note(s.kind, 'TEMPLATE');
  }

  for (const s of steps.values()) {
    s.hardware = HARDWARE_KINDS.map((kind) => ({ kind, count: s.hardwareItems.filter((i) => items[i].kind === kind).length })).filter((x) => x.count > 0);
    const own = new Set(boards.filter((b) => b.step === s.kind).map((b) => b.part.kind));
    if (s.kind === 'FRAME' && desk) s.title = 'FRAME_DESK';
    else if (s.kind === 'CLOSE' && desk) s.title = 'CLOSE_DESK';
    else if (s.kind === 'FEET' && !(own.size && s.hardware.length)) s.title = own.size ? 'FEET_PLINTH' : 'FEET_LEGS';
    else if (s.kind === 'INSIDE' && s.hardware.length) s.title = own.size ? 'INSIDE_BOTH' : 'INSIDE_RAIL';
    else if (s.kind === 'DOORS' && own.size === 1 && own.has('FLAP')) s.title = 'DOORS_FLAP';
    else if (s.kind === 'FINISH' && !own.size) s.title = 'FINISH_HANDLES';
  }
  return ASSEMBLY_STEP_KINDS.flatMap((kind) => { const s = steps.get(kind); return s ? [s] : []; });
}
