/* Productie: montajul pas cu pas al unui corp (docs/23), scos din modelul lui. Ordinea e cea de la masa de lucru: intai ce se
   insurubeaza in placi, apoi carcasa pe o laterala, a doua laterala, spatele, picioarele, interiorul, sertarele, usile si restul.
   Aici sunt doar coduri; textele le pun vizualizatorul si documentele. Ce nu se stie (sine, sabloane, imbinari negaurite) se
   spune printr-un cod, nu se inventeaza. Un cod apare doar la corpul care are lucrul acela; cotele lui merg in `params`. */
import type { ConstructionRules } from '../v2/construction';
import { frontBushings, isOvenNiche } from './drawer-runner';
import { axisVector, boxOf, holeInWorld, type Box3 } from './geometry';
import { hardwarePlaces } from './hardware-places';
import type { ProductionRules } from './rules';
import { HARDWARE_KINDS, type BoardKind, type HardwareItem, type HardwareKind, type HolePurpose, type ProductionCabinet, type ProductionModel, type ProductionPart, type Vec3 } from './types';

export const ASSEMBLY_STEP_KINDS = [
  'PREPARE',         // pe masa: bolturi, placute de balama, glisiere, suporti de polita
  'FRAME',           // prima laterala + fund + capac / traverse + despartitoare; la birou, picioarele cu traversa dintre ele
  'CLOSE',           // a doua laterala; la birou, blatul
  'BACK', 'FEET', 'INSIDE',
  'PANELS',          // panourile de capat prinse dinauntru, la corpul firmei cu sertare: dupa cutii nu se mai ajunge la laterala
  'DRAWERS',         // cutiile
  'DRAWER_FRONTS', 'DOORS', 'FINISH',
  'LOOSE',           // piesele fara imbinari in program: un singur pas, cinstit
] as const;
export type AssemblyStepKind = (typeof ASSEMBLY_STEP_KINDS)[number];

/* numele pasului tine de ce are corpul: picioare fara plinta, doar bara de haine, clapeta in loc de usi */
export const ASSEMBLY_TITLES = [
  'PREPARE', 'FRAME', 'FRAME_DESK', 'CLOSE', 'CLOSE_DESK', 'BACK', 'FEET', 'FEET_LEGS', 'FEET_PLINTH', 'INSIDE', 'INSIDE_RAIL', 'INSIDE_BOTH',
  'PANELS', 'DRAWERS', 'DRAWER_FRONTS', 'DOORS', 'DOORS_FLAP', 'FINISH', 'FINISH_HANDLES', 'LOOSE',
] as const;
export type AssemblyTitle = (typeof ASSEMBLY_TITLES)[number];

export const ASSEMBLY_NOTES = [
  'MIRRORED_SIDES', 'DIVIDER_FIRST', 'SHELF_BETWEEN_DIVIDERS', 'TOP_FACE_DOWN', 'DOWELS_DRY', 'DOWELS_GLUE', 'JOINTS_BY_HAND', 'TIGHTEN_CAMS', 'CHECK_DIAGONALS', 'HANG_ON_WALL', 'FIX_TO_WALL',
  'SHELVES_BY_HAND', 'BOX_JOINT_BY_HAND', 'BOX_SYSTEM_SHEET', 'EVEN_GAPS', 'SLIDING_TRACKS', 'CORNER_DOORS', 'HINGE_NO_PLATE', 'LIFT_TEMPLATE', 'ADJUST_HINGES', 'END_PANELS_LAST',
  'TEMPLATE', 'NO_JOINTS',
  'PLATES_FLUSH',          // placile prinse in suruburi: muchiile din fata la nivel, cleme inainte de suruburi
  'SCREWS_FLUSH',          // confirmate: turatie mica, pana la nivel
  'BACK_CORNERS_FIRST',
  'FEET_HEIGHT',           // { mm } = inaltimea picioarelor
  'PLINTH_AFTER_FEET', 'PINS_LEVEL',
  'FIX_BEFORE_DOORS',      // corp ingust cu usi, pe podea: cu usa deschisa se rastoarna
  'TOP_HINGE_FIRST',
  /* doar cu regulile de lucru de mana ale firmei */
  'BACK_SCREW_STEP',       // { mm }
  'WORKTOP_FROM_BELOW',
  'COUNTERSINK',           // { mm } = diametrul tesirii
  /* doar la corpul facut dupa regulile de constructie ale firmei */
  'SIDES_DIFFER',          // lateralele nu sunt in oglinda: alta lungime sau doar una vizibila
  'SIDES_ON_BOTTOM',       // toate lateralele stau pe fund
  'SCREWS_FROM_BELOW',     // doar unele stau pe fund
  'SEEN_FROM_INSIDE', 'RAFIX_DROP_IN',
  'EURO_FLUSH', 'EURO_COUNTERSINK',
  'PLINTH_CLIPS',          // { mm } = cat e retrasa plinta fata de fund
  'PLINTH_RETURN', 'PANELS_FROM_INSIDE',
  'PLINTH_PROFILE',        // plinta din profil la metru: { mm } = cat e retrasa, { front, arm } = cat cere corpul; la colt, cate o bucata pe brat
  'PLINTH_PROFILE_END',    // { mm } = bucata de la fiecare capat liber
  'FILLER_TRIM',           // { mm } = cu cat e mai lata umplerea de la perete
  'BOX_FROM_BELOW', 'BOX_DOWELS_DRY',
  'RUNNER_BOX_HOLES',      // glisiera ascunsa se prinde si de cutie
  'DRAWERS_TIP',           // sub inaltimea de la care firma prinde corpul de perete, dar cu sertare
  'BACK_NICHE',            // coloana cu aparat: in dreptul lui nu e spate
  'FRONT_BUSHINGS',        // frontul se prinde de cutia din placa cu bucse, de mana
  'OVEN_DRAWER_BOX',       // sertarul de sub cuptor: cutia nu are loc, deci placile ei nu sunt in lista
  'SHELVES_LOCK',          // corp suspendat, coloana sau corp fara spate: polita mobila se blocheaza
  'HEAT_DEFLECTOR',        // usa sau frontul de sertar de langa cuptor
  'BY_MEASURE',            // bara si manerele fara gauri in program: au cote, nu sablon (hardware-places.ts)
  'HANGERS_FIRST',         // corp suspendat: agatatorile inaintea spatelui, care se decupeaza in dreptul lor
  'PANELS_BEFORE_DRAWERS',
  'NICHE_AIR',             // coloana frigiderului: aer jos si sus
  'JOIN_NEIGHBOURS',       // corpurile de bucatarie se leaga intre ele
  'PIPES',                 // chiuveta si lavoarul: spatele (si fundul) se decupeaza dupa instalatie; decupajul nu e in program
  'SIPHON_DRAWER',         // sertarul din dreptul sifonului se decupeaza in U
  'PUSH_GAP',              // sertare care se deschid prin apasare: { mm } = cat ramane intre front si corp
] as const;
export type AssemblyNote = (typeof ASSEMBLY_NOTES)[number];

/** notele dupa greutate: intai cele de siguranta, apoi ce nu se mai poate repara, la urma sfaturile. Cand nu au loc toate (pe hartie
    cel mult ASSEMBLY_NOTES_MAX, pe telefon mai putine), raman primele de aici */
export const ASSEMBLY_NOTE_ORDER: readonly AssemblyNote[] = [
  'FIX_BEFORE_DOORS', 'HANG_ON_WALL', 'FIX_TO_WALL', 'DRAWERS_TIP', 'HEAT_DEFLECTOR', 'SHELVES_LOCK', 'HANGERS_FIRST', 'PIPES', 'SIPHON_DRAWER', 'NICHE_AIR',
  'NO_JOINTS', 'DIVIDER_FIRST', 'SHELF_BETWEEN_DIVIDERS', 'TOP_FACE_DOWN', 'SIDES_DIFFER', 'MIRRORED_SIDES', 'HINGE_NO_PLATE', 'JOINTS_BY_HAND', 'BOX_JOINT_BY_HAND', 'BOX_SYSTEM_SHEET', 'RUNNER_BOX_HOLES', 'OVEN_DRAWER_BOX', 'FRONT_BUSHINGS', 'SLIDING_TRACKS', 'CORNER_DOORS',
  'SHELVES_BY_HAND', 'RAFIX_DROP_IN', 'SEEN_FROM_INSIDE', 'SIDES_ON_BOTTOM', 'SCREWS_FROM_BELOW', 'BOX_FROM_BELOW', 'DOWELS_DRY', 'BOX_DOWELS_DRY', 'DOWELS_GLUE', 'TIGHTEN_CAMS', 'CHECK_DIAGONALS',
  'COUNTERSINK', 'EURO_COUNTERSINK', 'SCREWS_FLUSH', 'EURO_FLUSH', 'PLATES_FLUSH', 'FEET_HEIGHT', 'PLINTH_AFTER_FEET', 'PLINTH_CLIPS', 'PLINTH_PROFILE', 'PLINTH_RETURN', 'PLINTH_PROFILE_END', 'PINS_LEVEL', 'LIFT_TEMPLATE', 'FILLER_TRIM',
  'BACK_NICHE', 'BACK_SCREW_STEP', 'BACK_CORNERS_FIRST', 'WORKTOP_FROM_BELOW', 'PUSH_GAP', 'EVEN_GAPS', 'END_PANELS_LAST', 'PANELS_FROM_INSIDE', 'PANELS_BEFORE_DRAWERS', 'JOIN_NEIGHBOURS', 'TOP_HINGE_FIRST', 'ADJUST_HINGES', 'BY_MEASURE', 'TEMPLATE',
];
export const ASSEMBLY_NOTES_MAX = 5;
export const heaviestNotes = (notes: readonly AssemblyNote[], max: number): AssemblyNote[] => {
  if (notes.length <= max) return [...notes];
  const kept = new Set([...notes].sort((a, b) => ASSEMBLY_NOTE_ORDER.indexOf(a) - ASSEMBLY_NOTE_ORDER.indexOf(b)).slice(0, max));
  return notes.filter((n) => kept.has(n));
};

export interface AssemblyBoard { partId: string; /** indicele din part.frames */ frame: number }
/** cati conectori se pun la pasul acesta intre doua piese: `from` = placa gaurita in fata, `into` = cea gaurita in muchie. Confirmatul
    trece prin `from` in `into`; boltul excentricului (si al prinderii Rafix) sta in `from`, excentricul in `into`; prinderea demontabila are
    carcasa in `from` si surubul in muchia lui `into` */
export interface AssemblyJoin { kind: 'CONFIRMAT' | 'CAM' | 'DOWEL' | 'SEEN_JOINT' | 'RAFIX'; from: string; into: string; count: number }
export interface AssemblyStep {
  kind: AssemblyStepKind;
  title: AssemblyTitle;
  boards: AssemblyBoard[];
  /** cate bucati din fiecare fel, in ordinea din HARDWARE_KINDS (glisierele: bucati, doua la un sertar) */
  hardware: { kind: HardwareKind; count: number }[];
  /** indicii din cabinet.hardware */
  hardwareItems: number[];
  notes: AssemblyNote[];
  /** cotele notelor care au nevoie de ele: { FEET_HEIGHT: { mm: 100 } }; lipseste cand nicio nota nu are cote */
  params?: Partial<Record<AssemblyNote, Record<string, number>>>;
  /** surub cu surub, ce placi se prind; lipseste la pasii fara imbinari */
  joins?: AssemblyJoin[];
}

interface Placed extends AssemblyBoard { key: string; part: ProductionPart; box: Box3; step: AssemblyStepKind }

/* de aici in sus corpul se prinde de perete inainte de usi: se poate rasturna (firma poate cere alta inaltime: hand.wallFixFromMm) */
export const TALL_MM = 1500;
/* frontul acopera muchia politei de langa nisa: pana la cat de marginea nisei se socoteste vecin cu aparatul */
const BESIDE_MM = 40;
/* de la inaltimea asta in sus, nisa care pleaca de pe fundul corpului e a frigiderului */
const FRIDGE_NICHE_FROM_MM = 1000;
/* corp de podea cu usi, mai ingust de atat: se poate rasturna cand se deschide usa */
const NARROW_MM = 450;
const UPRIGHT: ReadonlySet<BoardKind> = new Set(['SIDE', 'TABLE_LEG']);
const JOINED: ReadonlySet<BoardKind> = new Set(['SIDE', 'BOTTOM', 'TOP', 'RAIL', 'DIVIDER', 'FIXED_SHELF', 'TABLE_TOP', 'TABLE_LEG', 'TABLE_RAIL']);
const STEP_OF: Partial<Record<BoardKind, AssemblyStepKind>> = {
  SIDE: 'FRAME', BOTTOM: 'FRAME', TOP: 'FRAME', RAIL: 'FRAME', DIVIDER: 'FRAME', FIXED_SHELF: 'FRAME', TABLE_TOP: 'FRAME', TABLE_LEG: 'FRAME', TABLE_RAIL: 'FRAME',
  BACK_PANEL: 'BACK', BACK_BOARD: 'BACK', PLINTH: 'FEET', SHELF: 'INSIDE',
  BOX_SIDE: 'DRAWERS', BOX_FRONT: 'DRAWERS', BOX_BACK: 'DRAWERS', BOX_BOTTOM: 'DRAWERS', DRAWER_FRONT: 'DRAWER_FRONTS', PULLOUT_FRONT: 'DRAWER_FRONTS',
  DOOR: 'DOORS', SLIDING_DOOR: 'DOORS', FLAP: 'DOORS',
};
const HARDWARE_STEP: Partial<Record<HardwareKind, AssemblyStepKind>> = {
  CAM_BOLT: 'PREPARE', HINGE_PLATE: 'PREPARE', RUNNER: 'PREPARE', SHELF_PIN: 'PREPARE', LEG: 'FEET', HANGER: 'BACK', RAIL: 'INSIDE', HINGE: 'DOORS', LIFT: 'DOORS',
};
const isJoint = (k: HardwareKind): k is AssemblyJoin['kind'] => k === 'CAM' || k === 'CONFIRMAT' || k === 'DOWEL' || k === 'SEEN_JOINT' || k === 'RAFIX';
/* prinderea demontabila si Rafix: gaura lor din placa vecina si cat de departe poate fi de carcasa */
const MATE: Partial<Record<HardwareKind, HolePurpose>> = { SEEN_JOINT: 'SEEN_SCREW', RAFIX: 'RAFIX_BOLT' };
const MATE_MM = 45;
/* sub chiuveta si sub lavoar trec tevile si sifonul */
const WET_TYPES: ReadonlySet<string> = new Set(['buc_chiuveta', 'bai_masca', 'bai_masca_suspendata']);
/* sertarul care se deschide prin apasare are nevoie de loc in spatele frontului */
const PUSH_GAP_MM = 4;
/* in camera copilului firma prinde orice corp de perete. Aplicatia nu are un fel de camera pentru copii: se cunoaste dupa nume */
const CHILD_ROOM = /copi[il]|bebe|child|\bkid|nursery/i;
/** corpul de podea care se prinde de perete: de la inaltimea firmei in sus (null = nu prinde), iar dupa regulile de constructie ale
    firmei (`own`) si orice corp din camera copilului. Biroul are cadrul lui si nu se rastoarna ca un corp */
export const fixedToWall = (c: Pick<ProductionCabinet, 'suspended' | 'H' | 'plinth' | 'roomName'>, hand?: ProductionRules['hand'], own = false): boolean =>
  !c.suspended && (c.H + c.plinth >= (hand?.wallFixFromMm === undefined ? TALL_MM : hand.wallFixFromMm ?? Infinity) || (own && CHILD_ROOM.test(c.roomName)));
/** coloana cu aparat, dupa regulile firmei: in dreptul lui nu e spate, iar marginea bucatii de spate cade pe mijlocul politei fixe */
export function backStopsAtShelf(parts: readonly Pick<ProductionPart, 'cabinetId' | 'kind' | 'frames' | 'length' | 'width' | 'thickness' | 'codeKey'>[]): boolean {
  const boxes = (kind: BoardKind) => parts.filter((p) => p.kind === kind && p.codeKey !== undefined).flatMap((p) => p.frames.map((frame) => ({ of: p.cabinetId, box: boxOf({ frame, length: p.length, width: p.width, thickness: p.thickness }) })));
  const shelves = boxes('FIXED_SHELF');
  return boxes('BACK_PANEL').some((b) => shelves.some((s) => s.of === b.of && [b.box.min[1], b.box.max[1]].some((y) => Math.abs(y - (s.box.min[1] + s.box.max[1]) / 2) <= 2)));
}
const rank = (k: AssemblyStepKind): number => ASSEMBLY_STEP_KINDS.indexOf(k);
const inside = (box: Box3, p: Vec3): boolean => [0, 1, 2].every((i) => p[i] > box.min[i] - 0.5 && p[i] < box.max[i] + 0.5);

/** `construction` = regulile de constructie ale firmei (ProductionResult.construction); fara ele lipsesc doar cotele luate din ele */
export function assemblySteps(model: ProductionModel, cabinetId: string, rules?: Pick<ProductionRules, 'hand'>, construction?: ConstructionRules | null): AssemblyStep[] {
  const cabinet = model.cabinets.find((c) => c.id === cabinetId);
  if (!cabinet) return [];
  const own = new Set(cabinet.partIds), cutOnly = cabinet.support === 'CUT_ONLY', parts = model.parts.filter((p) => p.cabinetId === cabinet.id && own.has(p.id));
  const boards = parts.flatMap((part) => part.frames.map((f, frame): Placed => ({
    partId: part.id, frame, part, key: part.boardKeys[frame] ?? '', box: boxOf({ frame: f, length: part.length, width: part.width, thickness: part.thickness }),
    step: cutOnly ? 'LOOSE' : STEP_OF[part.kind] ?? 'FINISH',
  })));
  if (!boards.length) return [];
  /* corpul facut dupa regulile de constructie ale firmei: placile lui isi stiu felul din lista firmei */
  const ours = boards.some((b) => b.part.codeKey !== undefined);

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

  /* panoul de capat al firmei se insurubeaza dinauntru: la corpul cu sertare, inaintea cutiilor */
  if (ours && boards.some((b) => b.step === 'DRAWERS')) for (const b of boards) if (b.part.kind === 'END_PANEL') b.step = 'PANELS';

  /* unde se inchide o imbinare: la a doua dintre placile ei */
  const byKey = new Map(boards.map((b) => [b.key, b])), items = cabinet.hardware, joined = new Set<Placed>();
  /* polita fixa prinsa cu Rafix se lasa de sus pe bolturi, cand placile de langa ea stau deja: vine odata cu a doua laterala. Raman la
     carcasa cele pe care sta sau de care atarna un despartitor */
  if (ours) for (const b of boards) {
    const held = b.part.kind === 'FIXED_SHELF' && items.some((h) => h.kind === 'RAFIX' && h.boardKey === b.key);
    const carries = boards.some((d) => d.part.kind === 'DIVIDER' && d.box.max[0] > b.box.min[0] && d.box.min[0] < b.box.max[0] && (Math.abs(d.box.min[1] - b.box.max[1]) <= 1 || Math.abs(d.box.max[1] - b.box.min[1]) <= 1));
    if (held && !carries && b.step === 'FRAME') b.step = 'CLOSE';
  }
  const bolts = new Map(items.filter((h) => h.kind === 'CAM_BOLT').map((h) => [h.jointId, h]));
  /* placa vecina = cea cu gaura pereche cea mai apropiata */
  const nearest = (at: Vec3, first: Placed, purpose: HolePurpose): Placed | undefined => {
    let found: Placed | undefined, near = MATE_MM;
    for (const b of boards) if (b !== first) for (const op of b.part.ops) if (op.kind === 'HOLE' && op.purpose === purpose) {
      const { mouth } = holeInWorld({ frame: b.part.frames[b.frame], length: b.part.length, width: b.part.width, thickness: b.part.thickness }, op), away = Math.hypot(...mouth.map((x, i) => x - at[i]));
      if (away < near) { near = away; found = b; }
    }
    return found;
  };
  const partner = (h: HardwareItem, first: Placed): Placed | undefined => {
    if (h.kind === 'CAM') { const bolt = bolts.get(h.jointId); return bolt?.boardKey === undefined ? undefined : byKey.get(bolt.boardKey); }
    const purpose = MATE[h.kind];
    if (purpose) return nearest(h.position, first, purpose);
    const d = axisVector(h.dir), by = (h.kind === 'CONFIRMAT' ? first.part.thickness : 0) + 6, at: Vec3 = [h.position[0] + d[0] * by, h.position[1] + d[1] * by, h.position[2] + d[2] * by];
    /* cutia sertarului se prinde doar in placile ei: un sertar care nu are loc intra peste polita fixa de langa el */
    const box = (b: Placed) => b.part.kind.startsWith('BOX_');
    return boards.find((b) => b !== first && box(b) === box(first) && inside(b.box, at));
  };
  const pairs = new Map<AssemblyStepKind, Map<string, AssemblyJoin>>();
  const stepOf = (h: HardwareItem): AssemblyStepKind => {
    if (cutOnly) return 'LOOSE';
    if (!isJoint(h.kind)) return ours && h.kind === 'CAM_BOLT' && h.drawer !== undefined ? 'DRAWERS' : HARDWARE_STEP[h.kind] ?? 'FINISH';   // bolturile cutiei, odata cu ea
    const first = h.boardKey === undefined ? undefined : byKey.get(h.boardKey), second = first && partner(h, first);
    for (const b of [first, second]) if (b) joined.add(b);
    const kind = h.drawer !== undefined ? 'DRAWERS' : first && second && rank(second.step) > rank(first.step) ? second.step : first?.step ?? 'FRAME';
    if (first && second) {
      /* excentricul sta in placa prinsa cu capatul, celelalte pleaca din placa gaurita in fata */
      const [from, into] = h.kind === 'CAM' || h.kind === 'RAFIX' ? [second.partId, first.partId] : [first.partId, second.partId], key = [h.kind, from, into].join('|');
      const own = pairs.get(kind) ?? new Map<string, AssemblyJoin>(), join = own.get(key);
      if (join) join.count += 1; else own.set(key, { kind: h.kind, from, into, count: 1 });
      pairs.set(kind, own);
    }
    return kind;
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
  /* nota cu o cota: fara cota nu apare */
  const noteMm = (kind: AssemblyStepKind | undefined, code: AssemblyNote, mm: number | null | undefined) => {
    const s = kind && steps.get(kind);
    if (!s || typeof mm !== 'number' || !(mm > 0)) return;
    note(kind, code);
    s.params = { ...s.params, [code]: { mm } };
  };
  const last = (...kinds: AssemblyStepKind[]) => kinds.find((k) => steps.has(k));
  const has = (kind: AssemblyStepKind, ...hardware: HardwareKind[]) => !!steps.get(kind)?.hardwareItems.some((i) => hardware.includes(items[i].kind));
  const count = (...kinds: BoardKind[]) => boards.filter((b) => kinds.includes(b.part.kind)).length;
  const profile = ours && cabinet.plinthProfile?.pieces.length ? cabinet.plinthProfile : undefined;
  const hand = rules?.hand, screwed = (['FRAME', 'CLOSE', 'BACK', 'DRAWERS'] as const).find((k) => has(k, 'CONFIRMAT'));
  if (cutOnly) note('LOOSE', 'NO_JOINTS');
  else {
    const sides = boards.filter((b) => b.part.kind === 'SIDE'), cups = (b: Placed): boolean => b.part.ops.some((o) => o.kind === 'HOLE' && o.purpose === 'SEEN_CUP');
    const differ = ours && sides.some((b) => Math.abs(b.part.length - sides[0].part.length) > 1 || Math.abs(b.part.width - sides[0].part.width) > 1 || cups(b) !== cups(sides[0]));
    if (sides.length > 1) note(last('PREPARE', 'FRAME'), differ ? 'SIDES_DIFFER' : 'MIRRORED_SIDES');
    if (screwed) noteMm(last('PREPARE', screwed), ours ? 'EURO_COUNTERSINK' : 'COUNTERSINK', hand?.countersinkMm);
    /* prin fund se insurubeaza de jos in sus */
    const kindOf = (i: number): BoardKind | undefined => (items[i].boardKey === undefined ? undefined : byKey.get(items[i].boardKey as string)?.part.kind);
    const upward = ours ? (['FRAME', 'CLOSE'] as const).find((k) => steps.get(k)?.hardwareItems.some((i) => items[i].kind === 'CONFIRMAT' && kindOf(i) === 'BOTTOM')) : undefined;
    const bottoms = boards.filter((b) => b.part.kind === 'BOTTOM'), standing = sides.length > 0 && sides.every((s) => bottoms.some((b) => Math.abs(s.box.min[1] - b.box.max[1]) <= 1));
    note(upward, standing ? 'SIDES_ON_BOTTOM' : 'SCREWS_FROM_BELOW');
    /* despartitorul intra pe bolturile fundului si ale capacului; dupa ce acestea stau pe laterala, nu mai are cum. Polita fixa dintre
       doi despartitori intra pe bolturile amandurora, deci inaintea lor */
    const dividers = boards.filter((b) => b.part.kind === 'DIVIDER');
    const beside = (shelf: Placed, side: 'min' | 'max') => dividers.some((d) => Math.abs((side === 'min' ? d.box.max[0] : d.box.min[0]) - shelf.box[side][0]) <= 1
      && d.box.min[1] < shelf.box.max[1] && d.box.max[1] > shelf.box.min[1]);
    if (dividers.length) note('FRAME', boards.some((b) => b.part.kind === 'FIXED_SHELF' && b.step === 'FRAME' && beside(b, 'min') && beside(b, 'max')) ? 'SHELF_BETWEEN_DIVIDERS' : 'DIVIDER_FIRST');
    if (count('TABLE_TOP')) note(desk ? 'CLOSE' : 'FRAME', 'TOP_FACE_DOWN');
    if (has('FRAME', 'DOWEL') || has('CLOSE', 'DOWEL')) note(has('FRAME', 'DOWEL') ? 'FRAME' : 'CLOSE', has('FRAME', 'CAM') || has('CLOSE', 'CAM') ? 'DOWELS_DRY' : 'DOWELS_GLUE');
    /* placa din carcasa fara niciun conector, sau un conector care nu a avut loc */
    const missing = new Set(model.issues.filter((i) => i.cabinetId === cabinet.id && (i.code === 'JOINT_NO_ROOM' || i.code === 'THIN_BOARD_JOINT')).map((i) => i.partId));
    /* la coltul in L fundul si capacul sunt din cate doua bucati, iar imbinarea dintre ele nu e in program */
    const halves = (b: Placed) => cabinet.shape === 'colt' && (b.part.kind === 'BOTTOM' || b.part.kind === 'TOP') && count(b.part.kind) > 1;
    const loose = boards.filter((b) => JOINED.has(b.part.kind) && (!joined.has(b) || missing.has(b.partId) || halves(b)));
    note(loose.some((b) => b.step === 'FRAME') ? 'FRAME' : loose.length ? 'CLOSE' : undefined, 'JOINTS_BY_HAND');
    /* boltul tine placa la locul ei; surubul o prinde unde sta, deci intai la nivel si in cleme */
    if (has('FRAME', 'CONFIRMAT')) note('FRAME', 'PLATES_FLUSH');
    note(screwed, ours ? 'EURO_FLUSH' : 'SCREWS_FLUSH');
    if (has('FRAME', 'CAM') || has('CLOSE', 'CAM')) note(last('CLOSE', 'FRAME'), 'TIGHTEN_CAMS');
    note((['CLOSE', 'FRAME'] as const).find((k) => has(k, 'RAFIX')), 'RAFIX_DROP_IN');
    if (has('FRAME', 'SEEN_JOINT') || has('CLOSE', 'SEEN_JOINT')) note(last('CLOSE', 'FRAME'), 'SEEN_FROM_INSIDE');
    if (has('BACK', 'HANGER') && count('BACK_PANEL', 'BACK_BOARD')) note('BACK', 'HANGERS_FIRST');
    /* fara spate, la chiuveta nu e nimic de decupat; masca de lavoar are si sifonul prin fund */
    const wet = ours && WET_TYPES.has(cabinet.type);
    if (wet && (count('BACK_PANEL', 'BACK_BOARD') || cabinet.type !== 'buc_chiuveta')) note(last('BACK', 'CLOSE', 'FRAME'), 'PIPES');
    if (wet && cabinet.drawers.length) note(last('DRAWERS', 'DRAWER_FRONTS'), 'SIPHON_DRAWER');
    note('BACK', 'CHECK_DIAGONALS');
    if (count('BACK_PANEL')) { note('BACK', 'BACK_CORNERS_FIRST'); noteMm('BACK', 'BACK_SCREW_STEP', hand?.backScrewStepMm); }
    if (backStopsAtShelf(parts)) note('BACK', 'BACK_NICHE');
    if (has('FEET', 'LEG')) {
      noteMm('FEET', 'FEET_HEIGHT', cabinet.plinth);
      const plinths = boards.filter((b) => b.part.kind === 'PLINTH'), returns = plinths.some((b) => b.part.position === 'LEFT' || b.part.position === 'RIGHT');
      /* cat e retrasa plinta din fata, masurat pe placi; la colt pe primul brat, al doilea merge de-a lungul adancimii */
      const front = (list: Placed[], ...at: (string | undefined)[]) => Math.max(...list.filter((b) => at.includes(b.part.position)).map((b) => b.box.max[2]));
      const setback = Math.round((front(bottoms, undefined, 'ARM_1') - front(plinths, 'FRONT', 'ARM_1')) * 10) / 10;
      if (ours && setback > 0 && Number.isFinite(setback)) noteMm('FEET', 'PLINTH_CLIPS', setback); else if (plinths.length) note('FEET', 'PLINTH_AFTER_FEET');
      if (ours && returns) note('FEET', 'PLINTH_RETURN');
      /* profilul la metru nu e o placa si nu are piesa: lungimile lui se spun aici */
      if (profile) {
        const long = (...at: string[]): number[] => profile.pieces.flatMap((p) => (at.includes(p.position) ? [p.mm] : [])), [front, arm] = long('FRONT', 'ARM_1', 'ARM_2');
        note('FEET', 'PLINTH_PROFILE');
        const s = steps.get('FEET')!;
        s.params = { ...s.params, PLINTH_PROFILE: { mm: profile.setbackMm, front, ...(arm === undefined ? {} : { arm }) } };
        noteMm('FEET', 'PLINTH_PROFILE_END', long('LEFT', 'RIGHT')[0]);
      }
    }
    /* biroul are cadrul lui si nu se rastoarna ca un corp: nu se prinde de perete, oricat de jos incepe regula firmei */
    const { niche } = cabinet, carcass = last('FEET', 'BACK', 'CLOSE', 'FRAME'), toWall = !desk && fixedToWall(cabinet, hand, ours);
    if (cabinet.suspended) note(carcass, 'HANG_ON_WALL');
    else if (toWall) note(carcass, 'FIX_TO_WALL');
    /* sub inaltimea firmei ramane un sfat: sertarele trase in afara apleaca toata comoda in fata */
    else if (ours && !desk && count('TOP') && cabinet.drawers.length > 1) note(carcass, 'DRAWERS_TIP');
    /* blatul: doar corpul de podea fara capac, cu traverse sus */
    if (hand?.worktopFromBelow && !cabinet.suspended && count('RAIL') && !count('TOP', 'TABLE_TOP')) note(carcass, 'WORKTOP_FROM_BELOW');
    /* nisa inalta de la podeaua corpului in sus e a frigiderului */
    if (ours && niche && !isOvenNiche(cabinet) && niche.y1 - niche.y0 >= FRIDGE_NICHE_FROM_MM) note(carcass, 'NICHE_AIR');
    if (count('SHELF')) note('INSIDE', items.some((h) => h.kind === 'SHELF_PIN' && h.drilled !== false) ? 'PINS_LEVEL' : 'SHELVES_BY_HAND');
    /* nisa aparatului face din corpul inalt o coloana, oricum s-ar numi tipul lui */
    const column = /coloana/.test(cabinet.type) || (!!niche && cabinet.H > TALL_MM);
    if (ours && count('SHELF') && (cabinet.suspended || column || !count('BACK_PANEL', 'BACK_BOARD'))) note('INSIDE', 'SHELVES_LOCK');
    if (cabinet.drawers.some((d) => d.system === 'BOX_SYSTEM')) note('DRAWERS', 'BOX_SYSTEM_SHEET');
    /* cutiile din placi se gauresc una cate una (glisiera poate cere alta cutie decat cea din oferta): niciuna, sau doar o parte */
    const boxed = new Set(items.filter((h) => h.kind === 'CONFIRMAT' || h.kind === 'DOWEL' || (ours && h.kind === 'CAM')).map((h) => h.drawer));
    const bare = cabinet.drawers.some((d) => d.system !== 'BOX_SYSTEM' && !boxed.has(d.index)) || boards.some((b) => b.step === 'DRAWERS' && missing.has(b.partId));
    if (count('BOX_SIDE') && bare) note('DRAWERS', has('DRAWERS', 'CONFIRMAT', 'DOWEL') ? 'JOINTS_BY_HAND' : 'BOX_JOINT_BY_HAND');
    /* cutia tinuta doar de dibluri: fara adeziv s-ar desface */
    if (has('DRAWERS', 'DOWEL')) note('DRAWERS', ours && has('DRAWERS', 'CAM') ? 'BOX_DOWELS_DRY' : 'DOWELS_GLUE');
    if (has('DRAWERS', 'CAM') && has('DRAWERS', 'CONFIRMAT')) note('DRAWERS', 'BOX_FROM_BELOW');
    if (cabinet.boxKind === 'HIDDEN') note('DRAWERS', 'RUNNER_BOX_HOLES');
    if (cabinet.drawers.some((d) => d.noBox)) note('DRAWER_FRONTS', 'OVEN_DRAWER_BOX');
    if (cabinet.push && cabinet.drawers.length) noteMm('DRAWER_FRONTS', 'PUSH_GAP', PUSH_GAP_MM);
    note('DRAWER_FRONTS', 'EVEN_GAPS');
    if (frontBushings(parts, cabinet)) note('DRAWER_FRONTS', 'FRONT_BUSHINGS');
    /* frontul vecin cu cuptorul: cel care se termina la nisa lui sau incepe de la ea; la coloana cu sertar jos si usa sus sunt doua, la doi pasi */
    if (niche && isOvenNiche(cabinet)) {
      const beside = (...kinds: BoardKind[]) => boards.some((b) => kinds.includes(b.part.kind) && (Math.abs(b.box.max[1] - cabinet.plinth - niche.y0) <= BESIDE_MM || Math.abs(b.box.min[1] - cabinet.plinth - niche.y1) <= BESIDE_MM));
      if (beside('DRAWER_FRONT', 'PULLOUT_FRONT')) note('DRAWER_FRONTS', 'HEAT_DEFLECTOR');
      if (beside('DOOR', 'FLAP')) note('DOORS', 'HEAT_DEFLECTOR');
    }
    /* corpul prins deja de perete nu mai aude si „sau de corpul vecin”, care e mai slab */
    if (count('DOOR') && !cabinet.suspended && !toWall && cabinet.W <= NARROW_MM) note('DOORS', 'FIX_BEFORE_DOORS');
    if (count('SLIDING_DOOR')) note('DOORS', 'SLIDING_TRACKS');
    if (cabinet.shape === 'colt') note('DOORS', 'CORNER_DOORS');
    const pieces = (kind: HardwareKind) => items.filter((h) => h.kind === kind).length;
    if (pieces('HINGE') > pieces('HINGE_PLATE')) note('DOORS', 'HINGE_NO_PLATE');
    if (count('FLAP') && !has('DOORS', 'LIFT')) note('DOORS', 'LIFT_TEMPLATE');
    if (has('DOORS', 'HINGE')) { if (count('DOOR')) note('DOORS', 'TOP_HINGE_FIRST'); note('DOORS', 'ADJUST_HINGES'); }
    if (ours && count('FILLER')) noteMm('FINISH', 'FILLER_TRIM', construction?.panels.fillerExtraMm);
    if (ours && count('END_PANEL')) { note('PANELS', 'PANELS_BEFORE_DRAWERS'); note('FINISH', ...(boards.some((b) => b.part.kind === 'END_PANEL' && b.step === 'FINISH') ? ['PANELS_FROM_INSIDE' as const] : [])); }
    else if (count('END_PANEL') && items.some((h) => h.kind === 'CONFIRMAT' && h.drawer === undefined)) note('FINISH', 'END_PANELS_LAST');
    /* corpul care se vede din ambele parti nu are vecin de care sa fie legat; nici partea inchisa spre perete cu o umplere. La corpul de
       colt, capatul celui de-al doilea brat tine loc de dreapta */
    const closed = (b: (typeof boards)[number], at: 'LEFT' | 'RIGHT') => (b.part.kind === 'END_PANEL' || b.part.kind === 'FILLER') && (b.part.position === at || (at === 'RIGHT' && b.part.position === 'ARM_2'));
    const alone = (['LEFT', 'RIGHT'] as const).every((at) => cabinet.seenSides?.includes(at) || boards.some((b) => closed(b, at)));
    if (ours && sides.length > 1 && !alone && cabinet.type.startsWith('buc_')) note(ASSEMBLY_STEP_KINDS.filter((k) => steps.has(k)).pop(), 'JOIN_NEIGHBOURS');
    const measured = new Set(hardwarePlaces(cabinet, parts).flatMap((x) => x.items));
    for (const s of steps.values()) for (const i of s.hardwareItems) if (items[i].drilled === false && !(items[i].kind === 'HANGER' && s.notes.includes('HANGERS_FIRST'))) note(s.kind, measured.has(i) ? 'BY_MEASURE' : 'TEMPLATE');
  }

  for (const s of steps.values()) {
    const joins = pairs.get(s.kind);
    if (joins) s.joins = [...joins.values()].sort((a, b) => HARDWARE_KINDS.indexOf(a.kind) - HARDWARE_KINDS.indexOf(b.kind) || (a.from < b.from ? -1 : a.from > b.from ? 1 : 0) || (a.into < b.into ? -1 : a.into > b.into ? 1 : 0));
    s.notes = heaviestNotes(s.notes, ASSEMBLY_NOTES_MAX);
    if (s.params) { const kept = Object.entries(s.params).filter(([code]) => s.notes.includes(code as AssemblyNote)); if (kept.length) s.params = Object.fromEntries(kept); else delete s.params; }
    s.hardware = HARDWARE_KINDS.map((kind) => ({ kind, count: s.hardwareItems.filter((i) => items[i].kind === kind).length })).filter((x) => x.count > 0);
    const own = new Set(boards.filter((b) => b.step === s.kind).map((b) => b.part.kind));
    if (s.kind === 'FRAME' && desk) s.title = 'FRAME_DESK';
    else if (s.kind === 'CLOSE' && desk) s.title = 'CLOSE_DESK';
    else if (s.kind === 'FEET' && !((own.size || profile) && s.hardware.length)) s.title = own.size ? 'FEET_PLINTH' : 'FEET_LEGS';
    else if (s.kind === 'INSIDE' && s.hardware.length) s.title = own.size ? 'INSIDE_BOTH' : 'INSIDE_RAIL';
    else if (s.kind === 'DOORS' && own.size === 1 && own.has('FLAP')) s.title = 'DOORS_FLAP';
    else if (s.kind === 'FINISH' && !own.size) s.title = 'FINISH_HANDLES';
  }
  return ASSEMBLY_STEP_KINDS.flatMap((kind) => { const s = steps.get(kind); return s ? [s] : []; });
}
