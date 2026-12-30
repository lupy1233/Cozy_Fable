/* Productie: feroneria asezata pe placi — balamale, suporti de polita, glisiere, manere, bara, picioare. Placa pe care se
   prinde fiecare piesa se gaseste din geometrie (ce placa verticala e in dreptul muchiei cu balamale etc.). Cotele au sursa in
   docs/23 §4; unde nu exista fisa sigura gaurile sunt oprite implicit si piesa apare doar ca loc orientativ (`drilled: false`). */
import { runnerReason, runnerWidth } from './drawer-runner';
import type { EngineResult } from './engine-result';
import { axisIndex, axisSign, faceByNormal, faceNormal, opposite } from './geometry';
import type { MachiningResult } from './joinery';
import { holeAt, Machining, move, type PlacedHole } from './machining';
import { cupDepthFor, HINGE_PATTERNS, START_PRODUCTION_RULES, type ProductionRules } from './rules';
import { matrixInner, type ConstructionRules } from '../v2/construction';
import type { AxisDir, CabinetAssembly, DoorSlot, DrawerSlot, FaceId, HoleOp, IssueSeverity, PlacedBoard, Vec3 } from './types';

export interface HardwareContext {
  /* cate balamale are o usa de inaltimea data: regula din oferta (hingesByHeight) */
  hingesFor: (height: number) => number;
}

/* cotele gaurilor de glisiera pe latura, de la muchia din fata (docs/23 §4); lungimile pe care sunt date */
const RUNNER_X: Record<string, { nl: number[]; x: number[] }[]> = {
  BALL_45: [
    { nl: [250], x: [37, 133] }, { nl: [300], x: [37, 133, 229] }, { nl: [350], x: [37, 165, 261] }, { nl: [400], x: [37, 165, 293] },
    { nl: [450], x: [37, 165, 325] }, { nl: [500], x: [37, 165, 357] }, { nl: [550], x: [37, 165, 389] },
  ],
  MATRIX_UM_A30: [
    { nl: [250, 300], x: [37, 165, 261] }, { nl: [350, 400, 450], x: [37, 69, 165, 261] }, { nl: [500], x: [37, 69, 165, 325] }, { nl: [550], x: [37, 69, 165, 261, 357] },
  ],
  TANDEM_560H: [
    { nl: [250, 270], x: [37, 69, 133] }, { nl: [300, 320, 350, 380], x: [37, 69, 261] }, { nl: [400, 420], x: [37, 69, 229] }, { nl: [450, 480, 500, 520, 550], x: [37, 69, 261] },
  ],
  MATRIX_BOX_S35: [{ nl: [270, 300], x: [37, 69, 261] }, { nl: [350, 400], x: [37, 69, 261, 325] }, { nl: [450, 500, 550], x: [37, 69, 261, 293] }],
  MATRIX_BOX_P35: [{ nl: [270], x: [37, 197] }, { nl: [300, 350, 400], x: [37, 261] }, { nl: [450, 500, 550], x: [37, 325] }],
  TANDEMBOX_30: [{ nl: [270], x: [19, 37, 133] }, { nl: [300, 350], x: [19, 37, 165] }, { nl: [400], x: [19, 37, 229] }, { nl: [450, 500, 550], x: [19, 37, 261] }],
  LEGRABOX_40: [{ nl: [270], x: [19, 37, 69, 197] }, { nl: [300, 350], x: [19, 37, 69, 261] }, { nl: [400, 450, 500], x: [19, 37, 69, 261, 293] }, { nl: [550], x: [19, 37, 69, 261, 293, 357] }],
};
/* cu regulile de constructie: gaurile insemnate pe desenul producatorului (fisa 23T10-226), si la lungimile scurte */
const OWN_RUNNER_X: typeof RUNNER_X = {
  MATRIX_UM_A30: [{ nl: [250, 270, 300, 350, 400, 450], x: [37, 69, 165, 261] }, { nl: [500], x: [37, 69, 165, 325] }, { nl: [550], x: [37, 69, 165, 261, 357] }],
};
/* carligul glisierei ascunse: gaura din cantul din spate al fundului cutiei, de la capatul lui si de la fata lui de jos */
const HOOK = { d: 5, depth: 10, endMm: 7, upMm: 11 };
/* randul de suruburi peste limita de jos a locului sertarului; la glisierele cu bile: pe axul lateralei cutiei */
const RUNNER_ROW: Record<string, number> = { MATRIX_UM_A30: 35, TANDEM_560H: 37, MATRIX_BOX_S35: 33, MATRIX_BOX_P35: 53, TANDEMBOX_30: 33, LEGRABOX_40: 33 };
const P35_PUSH_ROW = 59;                  // Matrix Box P35 cu deschidere prin apasare: randul sta cu 6 mm mai sus
/* cutia ceruta de glisierele de sub sertar: latimea ei interioara = golul corpului − inner, adancimea = lungimea glisierei − short,
   laterale de cel mult maxSide */
const UNDERMOUNT: Record<string, { inner: (side: number) => number; short: number; maxSide: number }> = {
  MATRIX_UM_A30: { inner: matrixInner, short: 0, maxSide: 19 },
  TANDEM_560H: { inner: () => 42, short: 10, maxSide: 16 },
};

const HINGE_PLATE_HALF_MM = 16;           // doua gauri la 32 mm, pe axul balamalei
const HINGE_PLATE_ROOM_MM = 30;           // placuta ocupa ±30 mm pe inaltime
/** randul din fata al suportilor sta la minim atat in spatele muchiei din fata a politei. La firma cu regulile ei 15: un suport obisnuit, pe
    Ø5, incape acolo, deci randul de la 37 ramane pe loc si la o polita retrasa cu 20 */
export const shelfFrontCover = (k?: ConstructionRules | null): number => (k ? 15 : 20);
const SHELF_REAR_COVER_MM = 25;
const SHELF_MIDDLE_MM = 10;               // randul din spate cerut de firma: macar atat in spatele mijlocului politei, altfel polita s-ar rasturna
const LEG_END_MM = 39.5;                  // AXILO 78: centrul piciorului de la capatul fundului
const LEG_PINS_MM = [20.5, 84.5];
const LEG_PLATE_MM = 79;                  // talpa suportului: mijloacele gaurilor a doua picioare stau la minim atat, pe latime sau pe adancime
const LEG_EDGE_MM = 41;                   // mijlocul gaurilor fata de muchia fundului: ±32 pana la axul gaurii, 5 raza, 4 perete
const LEG_MIDDLE_MM = 25;                 // randul cerut de firma: macar atat pana la mijlocul adancimii, altfel corpul s-ar rasturna
const PLINTH_BACK_MM = 50;
const PLINTH_REAR_MM = PLINTH_BACK_MM + 9;   // spatele plintei de 18 mm

/* o cota ceruta de firma si locul adevarat: pana la 1 mm e acelasi loc. Cand piesele unui rand stau la cote diferite se scriu toate */
const missed = (real: number, asked: number | undefined): boolean => asked !== undefined && Math.abs(real - asked) > 1;
export const measures = (list: number[]): string | number => { const own = [...new Set(list.map((x) => Math.round(x * 10) / 10))].sort((a, b) => a - b); return own.length === 1 ? own[0] : own.join(' / '); };
export const ro = (v: string | number): string => String(v).replace(/\./g, ',');

const TEXTS: Record<string, { severity: IssueSeverity; text: (p: Record<string, string | number>) => string }> = {
  HINGE_NO_PANEL: { severity: 'WARN', text: (p) => `Ușa ${p.door} nu are o placă verticală în dreptul balamalelor — plăcuțele nu sunt în program; mutați balamalele pe cealaltă parte sau împărțiți corpul pe zone, cu un despărțitor în dreptul ușii.` },
  SHELF_ON_HINGE: { severity: 'WARN', text: (p) => `O poliță din spatele ușii ${p.door} ajunge pe plăcuța unei balamale, iar ușa e prea mică pentru alt loc al balamalei — la montaj mutați polița la altă gaură sau puneți mai puține polițe.` },
  HINGE_NO_ROOM: { severity: 'WARN', text: (p) => `O balama a ușii ${p.door} nu are loc (poliță fixă sau altă gaură în dreptul ei) — așezați-o pe loc.` },
  HINGE_OVERLAY: { severity: 'WARN', text: (p) => `Ușa ${p.door} acoperă ${p.overlay} mm din placa pe care stă — alegeți balamaua și plăcuța după această suprapunere.` },
  HINGE_GLASS: { severity: 'INFO', text: () => 'Ușile de sticlă nu au locașuri de balama în program — prinderea e cea a ramei sau a balamalei pentru sticlă.' },
  HINGE_THIN_DOOR: { severity: 'WARN', text: (p) => `Frontul de ${p.t} mm e prea subțire pentru locașul balamalei — verificați balamaua.` },
  SHELF_PIN_NO_ROOM: { severity: 'WARN', text: () => 'Pentru o poliță nu încap toate găurile suporților — verificați înălțimea ei.' },
  RUNNER_TEMPLATE: { severity: 'INFO', text: () => 'Glisierele se montează după șablonul producătorului: găurile lor nu sunt în program (se pot porni din regulile de producție).' },
  RUNNER_LENGTH: { severity: 'WARN', text: (p) => `Nu avem cotele glisierei pentru lungimea ${p.length} mm — găurile ei rămân după șablon.` },
  RUNNER_CODE_MISSING: { severity: 'WARN', text: (p) => (p.reason === 'HEAVY'
    ? `Glisiera de ${p.length} mm la un sertar pentru corp de ${ro(p.width)} mm: codul lipsește. De la 800 mm lățime cereți furnizorului o glisieră pentru sarcină mare și verificați dacă are aceleași găuri.`
    : p.reason === 'UNDER_OVEN'
      ? 'Sertarul de sub cuptor cere altă glisieră decât cea obișnuită: codul ei lipsește. Cereți-o furnizorului și verificați cutia și găurile după fișa ei, înainte de tăiere.'
      : `Sertarul de sub cuptor are doar ${p.room} mm loc pentru cutie, iar cutia din placă cere ${p.least} mm: plăcile ei nu sunt în lista de debitare. Cereți furnizorului glisiera pentru sub cuptor și faceți cutia după fișa ei.`) },
  RUNNER_OTHER_BOX: { severity: 'WARN', text: () => 'Cutia pe glisiere ascunse e făcută pentru Matrix UM, iar TANDEM 560H cere alta: laterale de cel mult 16 mm, cu 10 mm mai scurte decât glisiera. De aceea nici găurile ei, nici cele ale cutiei nu sunt în program: schimbați glisiera în regulile firmei sau faceți cutia după fișa ei.' },
  RUNNER_BOX_WIDTH: { severity: 'WARN', text: (p) => `Glisiera aleasă cere o cutie de sertar lată de ${ro(p.need)} mm la exterior, cu laterale de ${ro(p.t)} mm, iar cea din ofertă are ${ro(p.box)} mm — corectați cutia înainte de tăiere.` },
  RUNNER_BOX_DEPTH: { severity: 'WARN', text: (p) => `Glisiera aleasă cere o cutie de sertar adâncă de ${p.need} mm, iar cea din ofertă are ${p.box} mm cu tot cu față și spate — tăiați lateralele cutiei la ${p.side} mm.` },
  RUNNER_BOX_SIDES: { severity: 'WARN', text: (p) => `Glisiera aleasă primește laterale de sertar de cel mult ${p.max} mm grosime, iar cele din ofertă au ${p.t} mm — faceți cutia din altă placă.` },
  RUNNER_NO_ROOM: { severity: 'WARN', text: (p) => (p.at === undefined ? `Găurile glisierei sertarului ${p.drawer} nu au loc pe toate laturile — verificați înălțimea ei.`
    : `Glisiera sertarului ${p.drawer} rămâne fără gaura de la ${ro(p.at)} mm: acolo e ${p.reason === 'CAM' ? 'excentricul' : p.reason === 'JOINT' ? 'o gaură de îmbinare' : 'altă gaură'}. Prindeți-o în celelalte găuri${p.reason === 'HOLE' ? '' : ' sau mutați prima îmbinare mai în spate'}.`) },
  LIFT_TEMPLATE: { severity: 'INFO', text: () => 'Ridicătorul clapetei se montează după șablonul producătorului: găurile lui nu sunt în program.' },
  RAIL_NO_ROOM: { severity: 'WARN', text: () => 'Suporții unei bare de haine nu au loc la aceeași cotă pe ambele capete — găurile barei nu sunt în program; prindeți suporții cu holșuruburi, la aceeași înălțime și adâncime.' },
  RAIL_TEMPLATE: { severity: 'INFO', text: () => 'Suporții barei de haine se prind cu holșuruburi: găurile lor nu sunt în program.' },
  HANDLE_TEMPLATE: { severity: 'INFO', text: () => 'Mânerele nu au găuri în program: distanța dintre ele se alege din regulile de producție.' },
  HANDLE_NO_ROOM: { severity: 'WARN', text: () => 'Mânerul din reguli nu are loc pe un front — găurile lui nu sunt în program; alegeți alt mâner sau alt loc pentru el.' },
  HANDLE_BOX_FRONT: { severity: 'INFO', text: () => 'Dați găurile mânerului și prin fața cutiei sertarului, după montarea frontului: în program sunt doar cele din front.' },
  HINGE_SCREW_TEMPLATE: { severity: 'INFO', text: () => 'Balamalele au în program doar locașul: șuruburile lor se dau după șablon (sau alegeți găurile lor din regulile de producție).' },
  LEG_TEMPLATE: { severity: 'INFO', text: () => 'Picioarele se prind cu holșuruburi: găurile lor nu sunt în program.' },
  HANGER_TEMPLATE: { severity: 'INFO', text: () => 'Colțarele de suspendare se montează după șablonul producătorului: găurile lor nu sunt în program.' },
  PUSH_TEMPLATE: { severity: 'INFO', text: () => 'Deschiderea prin apăsare se montează după șablonul producătorului: găurile ei nu sunt în program.' },
  LEG_NO_ROOM: { severity: 'WARN', text: (p) => `Picioare care au loc pe fund, fără să atingă îmbinările sau alt picior: ${p.fit} din ${p.all} — puneți-le pe celelalte la montaj, unde este loc, prinse cu holșuruburi.` },
  LEG_MOVED: { severity: 'INFO', text: (p) => `Picioarele nu pot sta chiar la cotele cerute: aici sunt la ${ro(p.front)} mm de marginea din față, la ${ro(p.rear)} mm de marginea din spate și la ${ro(p.side)} mm de fața din afară a lateralelor.` },
  SHELF_FRONT_MOVED: { severity: 'INFO', text: (p) => `Rândul din față al suporților de poliță nu poate sta chiar la cota cerută: aici e la ${ro(p.front)} mm de muchia din față a lateralelor.` },
  SHELF_ROW_MOVED: { severity: 'INFO', text: (p) => `Rândul din spate al suporților de poliță nu poate sta chiar la cota cerută: aici e la ${ro(p.rear)} mm de muchia din spate a lateralelor.` },
};

export function applyHardware(a: CabinetAssembly, rules: ProductionRules, r: EngineResult, context: HardwareContext): MachiningResult {
  if (a.support === 'CUT_ONLY') return { hardware: [], issues: [] };
  const m = new Machining(a, TEXTS);
  const role = (...roles: string[]) => (r.liniiFeronerie ?? []).filter((l) => l.role && roles.includes(l.role)).reduce((s, l) => s + l.buc, 0);
  settleShelves(m, rules);
  doors(m, rules, context);
  if (rules.hinges.screwPattern === 'NONE' && m.hardware.some((h) => h.kind === 'HINGE')) m.issue('HINGE_SCREW_TEMPLATE');
  runners(m, rules, r.deschidere === 'push');
  rails(m, rules);
  shelves(m, rules);
  handles(m, rules, role('HANDLE'));
  legs(m, rules, role('LEG'), r.optiuni.soclu === 'plinta', r.constructie?.retragerePlinta);
  if (a.boards.some((b) => b.kind === 'FLAP')) m.issue('LIFT_TEMPLATE');
  if (rules.legs.holes === 'NONE' && m.hardware.some((h) => h.kind === 'LEG')) m.issue('LEG_TEMPLATE');
  if (role('WALL_HANGER')) m.issue('HANGER_TEMPLATE');
  if (a.construction && a.suspended) hangers(m);
  if (role('PUSH_OPENER')) m.issue('PUSH_TEMPLATE');
  return { hardware: m.hardware, issues: m.issues };
}

/* perechea de coltare a corpului suspendat, la corpul firmei: pe fata din interior a lateralelor, sus, langa spate. Doar locul lor, ca
   sa intre in feronerie si la montaj; gaurile se dau dupa sablon */
const HANGER_DOWN_MM = 45, HANGER_FROM_BACK_MM = 30;
function hangers(m: Machining): void {
  const sides = m.a.boards.filter((b) => b.kind === 'SIDE' && !b.approximate && axisIndex(b.frame.n) === 0), under = Math.min(...m.a.boards.filter((b) => b.kind === 'TOP').map((b) => m.box(b).min[1]));
  for (const b of sides) {
    const box = m.box(b), left = (box.min[0] + box.max[0]) / 2 < 0;
    m.hardware.push({ kind: 'HANGER', position: [left ? box.max[0] : box.min[0], Math.min(box.max[1], under) - HANGER_DOWN_MM, box.min[2] + HANGER_FROM_BACK_MM], dir: left ? '+X' : '-X', boardKey: b.key, drilled: false });
  }
}

const xOf = (m: Machining, x: number) => x - m.a.W / 2;
const yOf = (m: Machining, y: number) => y + m.a.plinth;
const zOf = (m: Machining, f: number) => m.a.D / 2 - f;
const spans = (lo: number, hi: number, at: number, tol = 0.6) => at >= lo - tol && at <= hi + tol;

/* placa verticala cu fata spre `dir` in planul x (de la latura stanga), care acopera cota y */
function verticalAt(m: Machining, x: number, dir: AxisDir, y: number, tol = 1.2): { board: PlacedBoard; face: FaceId } | null {
  for (const b of m.a.boards) {
    if (b.approximate || (b.kind !== 'SIDE' && b.kind !== 'DIVIDER')) continue;
    if (axisIndex(b.frame.n) !== 0) continue;
    const box = m.box(b), plane = axisSign(dir) > 0 ? box.max[0] : box.min[0];
    if (Math.abs(plane - xOf(m, x)) <= tol && spans(box.min[1], box.max[1], yOf(m, y))) return { board: b, face: faceByNormal(b.frame, dir) };
  }
  return null;
}
/* dreptunghiul din jurul unui punct de pe o fata e liber (fara placi lipite)? `shelves` = politele mobile nu conteaza. Polita taiata cu
   joc ramane tot in dreptul placii, doar ca nu o atinge */
function free(m: Machining, board: PlacedBoard, face: FaceId, centre: Vec3, half: Vec3, shelves: boolean): boolean {
  const n = faceNormal(board.frame, face), i = axisIndex(n), s = axisSign(n);
  return !m.a.boards.some((x) => {
    if (x === board || x.approximate || (shelves && x.kind === 'SHELF')) return false;
    const box = m.box(x), plane = s > 0 ? box.min[i] : box.max[i], play = x.kind === 'SHELF' ? m.a.construction?.shelves.sideMm ?? 0 : 0;
    if (Math.abs(plane - centre[i]) > 1.2 + play) return false;
    return ([0, 1, 2] as const).every((k) => k === i || (centre[k] + half[k] > box.min[k] + 0.6 && centre[k] - half[k] < box.max[k] - 0.6));
  });
}

/* ------------------------------ usi si clapete ------------------------------ */
function doors(m: Machining, rules: ProductionRules, context: HardwareContext): void {
  for (const d of m.a.doors) {
    if (d.hinge === null) continue;
    const board = m.a.boards.find((b) => (b.kind === 'DOOR' || b.kind === 'FLAP') && b.door === d.index && !b.approximate);
    if (!board) continue;
    if (board.mat === 'sticla') { m.issue('HINGE_GLASS'); continue; }
    if (board.thickness < 15) { m.issue('HINGE_THIN_DOOR', { t: board.thickness }, board); continue; }
    if (d.hinge === 'TOP') flapHinges(m, rules, d, board); else sideHinges(m, rules, context, d, board);
  }
}
/* prima si ultima balama la aceeasi distanta de capete, restul la pas egal. Pe o usa scunda se apropie de capete; la corpul facut dupa
   regulile firmei doar cand la cota ei ar ramane sub 100 intre balamale */
export function hingePositions(length: number, count: number, end: number, own = false): number[] {
  const e = own && length >= 2 * end + 100 ? end : Math.min(end, length / 4);
  if (count <= 1) return [length / 2];
  return Array.from({ length: count }, (_, i) => e + (i * (length - 2 * e)) / (count - 1));
}
const SHIFTS = [0, 32, -32, 64, -64, 96, -96, 16, -16, 48, -48];
/* intai locurile fara polita in dreptul placutei; daca nu e niciunul, polita mobila se muta ea */
const PLATE_TRIES: [shift: number, overShelf: boolean][] = [...SHIFTS.map((x): [number, boolean] => [x, false]), ...SHIFTS.map((x): [number, boolean] => [x, true])];

function cupHoles(rules: ProductionRules, board: PlacedBoard, centre: Vec3, along: AxisDir, away: AxisDir, id: string): PlacedHole[] {
  const h = rules.hinges, set = [holeAt(board, 'A', centre, h.cupDiameterMm, cupDepthFor(rules, board.thickness), 'HINGE_CUP', id)];
  if (h.screwPattern !== 'NONE') {
    const pattern = HINGE_PATTERNS[h.screwPattern];
    for (const s of [-1, 1]) set.push(holeAt(board, 'A', move(move(centre, away, pattern.offset), along, (s * pattern.spacing) / 2), h.screwDiameterMm, Math.min(h.screwDepthMm, board.thickness - 3), 'HINGE_SCREW', id));
  }
  return set;
}
/* holsuruburile balamalei fac parte din aceeasi piesa cu locasul; intre gauri diferite ramane regula peretelui */
const hingeFits = (m: Machining, set: PlacedHole[]) => m.fits(set, 3);

function sideHinges(m: Machining, rules: ProductionRules, context: HardwareContext, d: DoorSlot, board: PlacedBoard): void {
  const h = rules.hinges, left = d.hinge === 'LEFT', height = d.y1 - d.y0, G = m.a.G;
  const edge = left ? d.x0 : d.x1, inward: AxisDir = left ? '+X' : '-X';
  /* fata interioara a placii pe care sta usa: cea mai apropiata fata verticala spre golul usii */
  let carrier: { board: PlacedBoard; face: FaceId } | null = null, overlay = 0;
  const faces = m.a.boards.filter((b) => !b.approximate && (b.kind === 'SIDE' || b.kind === 'DIVIDER') && axisIndex(b.frame.n) === 0).map((b) => {
    const box = m.box(b);
    return { b, plane: (left ? box.max[0] : box.min[0]) + m.a.W / 2, other: (left ? box.min[0] : box.max[0]) + m.a.W / 2, box };
  });
  for (const f of faces) {
    const over = left ? f.plane - edge : edge - f.plane;
    if (over < 1 || over > G + 6) continue;
    if (f.box.min[1] > yOf(m, d.y0) + height / 2 || f.box.max[1] < yOf(m, d.y0) + height / 2) continue;
    if (!carrier || over < overlay) { carrier = { board: f.b, face: faceByNormal(f.b.frame, inward) }; overlay = over; }
  }
  if (!carrier) m.issue('HINGE_NO_PANEL', { door: d.index + 1 }, board);
  const variant = overlay >= 11 ? 'FULL' : 'HALF';
  /* Metalla 110: aplicata 11 + K − D, semiaplicata 2 + K − D, cu placuta D = 0 / 2 / 4 si K = 3…7 */
  const base = variant === 'FULL' ? 11 : 2;
  if (carrier && ![0, 2, 4].some((plate) => Math.abs(base + h.cupEdgeMm - plate - overlay) <= 1.5)) m.issue('HINGE_OVERLAY', { door: d.index + 1, overlay: Math.round(overlay * 10) / 10 }, board);

  const zRear = m.box(board).min[2], xCup = xOf(m, edge) + (left ? 1 : -1) * (h.cupEdgeMm + h.cupDiameterMm / 2);
  for (const y0 of hingePositions(height, context.hingesFor(height), h.endMm, !!m.a.construction)) {
    const id = m.nextJoint('H');
    let placed = false;
    for (const [shift, overShelf] of PLATE_TRIES) {
      const y = y0 + (y0 > height / 2 ? -shift : shift);
      if (y < 60 || y > height - 60) continue;
      const world = yOf(m, d.y0) + y;
      const cup: Vec3 = [xCup, world, zRear];
      const set = cupHoles(rules, board, cup, '+Y', inward, id);
      const plate: Vec3 = carrier ? [xOf(m, left ? edge + overlay : edge - overlay), world, zOf(m, h.plateSetbackMm)] : cup;
      if (carrier) {
        if (!free(m, carrier.board, carrier.face, plate, [0, HINGE_PLATE_ROOM_MM, 20], overShelf)) continue;
        if (h.plate !== 'NONE') for (const s of [-1, 1]) set.push(holeAt(carrier.board, carrier.face, move(plate, '+Y', s * HINGE_PLATE_HALF_MM), h.plateDiameterMm, Math.min(h.plateDepthMm, carrier.board.thickness - 3), 'HINGE_PLATE', id));
      }
      if (!hingeFits(m, set)) continue;
      m.add(set);
      if (overShelf) m.issue('SHELF_ON_HINGE', { door: d.index + 1 }, board);
      m.hardware.push({ kind: 'HINGE', position: cup, dir: '+Z', boardKey: board.key, jointId: id, size: h.cupDiameterMm, variant, drilled: true, door: d.index });
      if (carrier) m.hardware.push({ kind: 'HINGE_PLATE', position: plate, dir: opposite(inward), boardKey: carrier.board.key, jointId: id, variant, drilled: h.plate !== 'NONE' });
      placed = true;
      break;
    }
    if (!placed) m.issue('HINGE_NO_ROOM', { door: d.index + 1 }, board);
  }
}

/* clapeta: doua balamale pe muchia de sus, placutele pe fata de jos a placii de deasupra */
function flapHinges(m: Machining, rules: ProductionRules, d: DoorSlot, board: PlacedBoard): void {
  const h = rules.hinges, width = d.x1 - d.x0;
  const top = yOf(m, d.y1), x0 = xOf(m, d.x0), zRear = m.box(board).min[2];
  let carrier: PlacedBoard | null = null, under = 0;
  for (const b of m.a.boards) {
    if (b.approximate || !['TOP', 'RAIL', 'FIXED_SHELF'].includes(b.kind)) continue;
    const box = m.box(b), over = top - box.min[1];
    if (over < 1 || over > m.a.G + 6 || box.min[0] > x0 + width / 2 || box.max[0] < x0 + width / 2) continue;
    if (box.max[2] < zOf(m, h.plateSetbackMm + 15) || box.min[2] > zOf(m, h.plateSetbackMm - 15)) continue;
    if (!carrier || over < under) { carrier = b; under = over; }
  }
  if (!carrier) m.issue('HINGE_NO_PANEL', { door: d.index + 1 }, board);
  for (const at of hingePositions(width, 2, h.endMm, !!m.a.construction)) {
    const id = m.nextJoint('H');
    let placed = false;
    for (const [shift, overShelf] of PLATE_TRIES) {
      const x = at + (at > width / 2 ? -shift : shift);
      if (x < 60 || x > width - 60) continue;
      const cup: Vec3 = [x0 + x, top - h.cupEdgeMm - h.cupDiameterMm / 2, zRear];
      const set = cupHoles(rules, board, cup, '+X', '-Y', id);
      const plate: Vec3 = [x0 + x, top - under, zOf(m, h.plateSetbackMm)];
      if (carrier) {
        const face = faceByNormal(carrier.frame, '-Y');
        if (!free(m, carrier, face, plate, [HINGE_PLATE_ROOM_MM, 0, 20], overShelf)) continue;
        if (h.plate !== 'NONE') for (const s of [-1, 1]) set.push(holeAt(carrier, face, move(plate, '+X', s * HINGE_PLATE_HALF_MM), h.plateDiameterMm, Math.min(h.plateDepthMm, carrier.thickness - 3), 'HINGE_PLATE', id));
      }
      if (!hingeFits(m, set)) continue;
      m.add(set);
      m.hardware.push({ kind: 'HINGE', position: cup, dir: '+Z', boardKey: board.key, jointId: id, size: h.cupDiameterMm, variant: under >= 11 ? 'FULL' : 'HALF', drilled: true, door: d.index });
      if (carrier) m.hardware.push({ kind: 'HINGE_PLATE', position: plate, dir: '+Y', boardKey: carrier.key, jointId: id, drilled: h.plate !== 'NONE' });
      placed = true;
      break;
    }
    if (!placed) m.issue('HINGE_NO_ROOM', { door: d.index + 1 }, board);
  }
}

/* ------------------------------ polite mobile ------------------------------ */
type Carrier = { board: PlacedBoard; face: FaceId };
/* gaurile pe tot compartimentul: prima polita da pasul, celelalte se aseaza pe cel mai apropiat rand (sunt mobile). Se face inaintea
   balamalelor, ca placutele lor sa ocoleasca politele asa cum raman */
function settleShelves(m: Machining, rules: ProductionRules): void {
  if (rules.shelves.holes !== 'ROWS') return;
  const grid = new Map<string, number>();
  for (const shelf of m.a.boards) {
    if (shelf.kind !== 'SHELF' || shelf.approximate) continue;
    const box = m.box(shelf), key = `${Math.round(box.min[0])}:${Math.round(box.max[0])}`, base = grid.get(key);
    if (base === undefined) grid.set(key, box.min[1]);
    else m.moveUp(shelf, base + 32 * Math.round((box.min[1] - base) / 32) - box.min[1]);
  }
}
function shelves(m: Machining, rules: ProductionRules): void {
  const s = rules.shelves;
  /* fara gauri in program, dupa regulile firmei suportii raman pe lista: se pun cu sablonul ei, la inaltimea politei. Cotele sirurilor nu
     se mai intreaba atunci, deci in 3D stau la locul obisnuit, orice ar fi ramas scris */
  const byHand = s.holes === 'NONE', rowMm = byHand ? START_PRODUCTION_RULES.shelves.frontMm : s.frontMm;
  if (byHand && !m.a.construction) return;
  const extras: (() => void)[] = [];
  /* polita taiata mai ingusta decat golul (regula firmei) nu atinge lateralele */
  const beside = 1.2 + (m.a.construction?.shelves.sideMm ?? 0);
  /* randul din spate cerut de firma, masurat de la muchia din spate a lateralelor (si pe despartitoare, ca polita sa stea drept) */
  const sides = m.a.boards.filter((b) => b.kind === 'SIDE' && !b.approximate).map((b) => zOf(m, m.box(b).min[2]));
  const edge = Math.max(...sides), own = s.rearMm !== undefined && sides.length ? edge - s.rearMm : null, rears: number[] = [], fronts: number[] = [];
  for (const shelf of m.a.boards) {
    if (shelf.kind !== 'SHELF' || shelf.approximate) continue;
    const box = m.box(shelf);
    const x0 = box.min[0] + m.a.W / 2, x1 = box.max[0] + m.a.W / 2;
    const y = box.min[1] - m.a.plinth - s.supportOffsetMm;
    /* in spatele usilor glisante polita se scurteaza pana dupa sine (avertizare in assembly.ts): suportii stau sub ce ramane din ea */
    const tracks = m.a.tracks?.openings.some((o) => x1 > o.x0 + 1 && x0 < o.x1 - 1 && y > o.y0 && y < o.y1) ? m.a.tracks.depth : 0;
    const front = Math.max(tracks, m.a.D / 2 - box.max[2]), rear = m.a.D / 2 - box.min[2];
    const left = verticalAt(m, x0, '+X', y, beside), right = verticalAt(m, x1, '-X', y, beside);
    if (!left || !right) { if (!byHand) m.issue('SHELF_PIN_NO_ROOM', {}, shelf); continue; }
    const carriers: Carrier[] = [left, right];
    const pins = (at: number, drilled: boolean): void => {
      for (const c of carriers) m.hardware.push({ kind: 'SHELF_PIN', position: [planeX(m, c.board, c.face), yOf(m, y), zOf(m, at)], dir: opposite(faceNormal(c.board.frame, c.face)), boardKey: c.board.key, size: s.diameterMm, drilled });
    };
    /* randul din fata sub polita (politele sunt retrase), cel din spate la minim 25 mm de muchia ei din spate */
    const f0 = rowMm + 32 * Math.max(0, Math.ceil((front + shelfFrontCover(m.a.construction) - rowMm) / 32));
    const f1 = rowMm + 32 * Math.floor((rear - SHELF_REAR_COVER_MM - rowMm) / 32);
    if (byHand) { pins(f0, false); pins(f1, false); continue; }
    let ok = true, first = f0;
    for (const [f, inward] of [[f0, 1], [f1, -1]] as const) {
      /* randul nominal trebuie sa existe; la nevoie coloana se muta 32 mm spre mijloc */
      const usual = [0, 32, 64].map((step) => f + inward * step);
      /* cota firmei se incearca prima, la fel mutata; fara loc in spatele randului din fata si al mijlocului politei raman locurile obisnuite */
      const wished = inward < 0 && own !== null ? [own, own - 32, own - 64].filter((x) => x >= first + 32 && x >= (front + rear) / 2 + SHELF_MIDDLE_MM) : [];
      const at = [...wished, ...usual].find((x) => x > front + 10 && x < rear - 10 && drillPins(m, rules, carriers, x, y));
      if (at === undefined) { ok = false; continue; }
      if (inward < 0) { if (own !== null) rears.push(edge - at); } else {
        first = at;
        /* cu regulile de constructie si randul din fata e al firmei; polita scurtata pentru sine are avertizarea ei */
        if (m.a.construction && !tracks) fronts.push(at);
      }
      extras.push(() => { for (const dy of shelfRows(m, rules, y, x0, x1)) drillPins(m, rules, carriers, at, y + dy); });
      pins(at, true);
    }
    if (!ok) m.issue('SHELF_PIN_NO_ROOM', {}, shelf);
  }
  if (rears.some((x) => missed(x, s.rearMm))) m.issue('SHELF_ROW_MOVED', { rear: measures(rears) });
  if (fronts.some((x) => missed(x, s.frontMm))) m.issue('SHELF_FRONT_MOVED', { front: measures(fronts) });
  /* pozitiile in plus vin dupa ce toate politele au suportii lor */
  for (const add of extras) add();
}
/* perechea de gauri (stanga si dreapta) la aceeasi inaltime; amandoua sau niciuna */
function drillPins(m: Machining, rules: ProductionRules, carriers: Carrier[], f: number, y: number): boolean {
  const s = rules.shelves, set: PlacedHole[] = [], twins: { hole: HoleOp; board: PlacedBoard }[] = [];
  for (const c of carriers) {
    const at: Vec3 = [planeX(m, c.board, c.face), yOf(m, y), zOf(m, f)];
    const h = holeAt(c.board, c.face, at, s.diameterMm, Math.min(s.depthMm, c.board.thickness - 3), 'SHELF_PIN');
    const twin = twinOf(c.board, h.op);
    if (twin) { twins.push({ hole: twin, board: c.board }); continue; }
    if (m.covered(c.board, c.face, at, s.diameterMm / 2, (b) => b.kind === 'SHELF') || !m.fits([h], 6, 3)) return false;
    set.push(h);
  }
  m.add(set);
  for (const t of twins) if (t.hole.face !== carriers.find((c) => c.board === t.board)?.face) passThrough(t.board, t.hole);
  return true;
}
/* aceeasi gaura, pusa deja pe placa (pe oricare fata): pe fata opusa devine gaura de trecere */
const twinOf = (board: PlacedBoard, op: HoleOp): HoleOp | undefined => board.ops.find((o): o is HoleOp => o.kind === 'HOLE' && o.purpose === op.purpose && o.d === op.d && Math.abs(o.p - op.p) < 0.5 && Math.abs(o.q - op.q) < 0.5);
const passThrough = (board: PlacedBoard, op: HoleOp): void => { op.through = true; op.depth = board.thickness; };
const planeX = (m: Machining, b: PlacedBoard, face: FaceId): number => (axisSign(faceNormal(b.frame, face)) > 0 ? m.box(b).max[0] : m.box(b).min[0]);

/* pozitiile in plus fata de cea nominala: in jurul ei sau pe tot compartimentul */
function shelfRows(m: Machining, rules: ProductionRules, y: number, x0: number, x1: number): number[] {
  const s = rules.shelves;
  if (s.holes === 'EXACT') return [];
  /* golul in care se poate muta polita: intre placile orizontale fixe de dedesubt si de deasupra */
  const mid = xOf(m, (x0 + x1) / 2);
  let lo = 0, hi = m.a.H;
  for (const b of m.a.boards) {
    if (b.approximate || !['BOTTOM', 'TOP', 'RAIL', 'FIXED_SHELF'].includes(b.kind)) continue;
    const box = m.box(b);
    if (box.min[0] > mid || box.max[0] < mid) continue;
    if (box.max[1] - m.a.plinth <= y + 5) lo = Math.max(lo, box.max[1] - m.a.plinth);
    else if (box.min[1] - m.a.plinth >= y) hi = Math.min(hi, box.min[1] - m.a.plinth);
  }
  for (const d of m.a.drawers) {
    if (xOf(m, d.innerX1) < mid || xOf(m, d.innerX0) > mid) continue;
    if (d.y1 <= y + 5) lo = Math.max(lo, d.y1); else if (d.y0 >= y) hi = Math.min(hi, d.y0);
  }
  const below = Math.floor((y - lo - 60) / 32), above = Math.floor((hi - y - 80) / 32);
  const down = s.holes === 'ROWS' ? below : Math.min(s.extraPositions, below), up = s.holes === 'ROWS' ? above : Math.min(s.extraPositions, above);
  const out: number[] = [];
  for (let k = 1; k <= Math.max(0, down); k++) out.push(-32 * k);
  for (let k = 1; k <= Math.max(0, up); k++) out.push(32 * k);
  return out;
}

/* ------------------------------ glisiere ------------------------------ */
export interface UndermountBox { need: number; box: number; t: number; needDeep: number; deep: number; side: number; maxSide: number; sideMm: number; fits: boolean }
/* cutia pe care o cere glisiera de sub sertar, langa cea din oferta; null = glisiera nu cere nimic de la cutie. `fits` = cutia din
   lista e chiar cea ceruta, deci imbinarile ei se pot gauri. `whole` = cutia firmei pentru glisiere ascunse: laterale pe toata
   lungimea, cu fata si spatele intre ele, in milimetrii intregi ai golului; conteaza interiorul ei, fiindca lateralele prea groase se
   fac oricum din alta placa */
export function undermountBox(boards: readonly PlacedBoard[], d: DrawerSlot, rules: Pick<ProductionRules, 'runners'>, whole = false): UndermountBox | null {
  const wanted = d.system === 'BOX_SYSTEM' ? undefined : UNDERMOUNT[rules.runners.ball], of = (kind: PlacedBoard['kind']) => boards.find((b) => b.kind === kind && b.drawer === d.index);
  const side = of('BOX_SIDE'), front = of('BOX_FRONT');
  if (!wanted || !side || !front) return null;
  const t = Math.min(side.thickness, wanted.maxSide), opening = d.innerX1 - d.innerX0, tenth = (x: number) => Math.round(x * 10) / 10;
  const need = whole ? tenth(Math.floor(opening + 1e-6) - wanted.inner(t) + 2 * t) : Math.round(opening - wanted.inner(t) + 2 * t), box = whole ? tenth(front.length + 2 * t) : front.length;
  const ends = whole ? 0 : 2 * front.thickness, deep = side.length + ends, needDeep = side.length - wanted.short;
  return {
    need, box, t, needDeep, deep, side: needDeep - ends, maxSide: wanted.maxSide, sideMm: side.thickness,
    fits: Math.abs(box - need) <= 1 && Math.abs(deep - needDeep) <= 1 && side.thickness <= wanted.maxSide,
  };
}
const hiddenBox = (m: Machining, d: DrawerSlot): ConstructionRules | null => (m.a.construction?.drawers.box === 'HIDDEN' && d.system !== 'BOX_SYSTEM' ? m.a.construction : null);
/* cutia care nu are loc: glisiera ei apare doar ca loc orientativ, pe randul obisnuit, ca sa fie numarata la comanda */
function unknownRunner(m: Machining, d: DrawerSlot, size: number): void {
  const y = d.y0 + m.a.G + (m.a.construction?.drawers.rowMm ?? 0);
  for (const [x, dir] of [[d.innerX0, '-X'], [d.innerX1, '+X']] as const) {
    const on = verticalAt(m, x, opposite(dir), y);
    m.hardware.push({ kind: 'RUNNER', position: [xOf(m, x), yOf(m, y), zOf(m, 2 + size / 2)], dir, size, drilled: false, drawer: d.index, ...(on ? { boardKey: on.board.key } : {}) });
  }
}
/* glisiera obisnuita nu e buna peste tot, iar codul celeilalte nu se stie: o data pe corp si motiv */
function runnerCodes(m: Machining): void {
  const told = new Set<string>();
  for (const d of m.a.drawers) {
    const side = m.a.boards.find((b) => b.kind === 'BOX_SIDE' && b.drawer === d.index), reason = d.noBox ? 'UNDER_OVEN_NO_BOX' : side && hiddenBox(m, d) ? runnerReason(m.a, d.index) : null;
    if (!reason || told.has(reason)) continue;
    told.add(reason);
    m.issue('RUNNER_CODE_MISSING', { reason, length: Math.round(side?.length ?? d.noBox?.runner ?? 0), width: runnerWidth(m.a, d), ...(d.noBox ? { room: d.noBox.room, least: d.noBox.least } : {}) });
  }
}
function runners(m: Machining, rules: ProductionRules, push: boolean): void {
  if (!m.a.drawers.length) return;
  runnerCodes(m);
  for (const d of m.a.drawers) {
    const side = m.a.boards.find((b) => b.kind === 'BOX_SIDE' && b.drawer === d.index);
    const bottom = m.a.boards.find((b) => b.kind === 'BOX_BOTTOM' && b.drawer === d.index);
    const length = side?.length ?? bottom?.width ?? 0;
    if (!length) { if (d.noBox) unknownRunner(m, d, d.noBox.runner); continue; }
    /* cutia pe glisiere ascunse a firmei isi are locul ei; cotele ei sunt ale glisierei Matrix, deci alta glisiera ramane dupa sablon */
    const own = side ? hiddenBox(m, d) : null;
    const kind = d.system === 'BOX_SYSTEM' ? rules.runners.box : own && rules.runners.ball !== 'MATRIX_UM_A30' ? 'TEMPLATE' : rules.runners.ball;
    /* limita de jos a locului sertarului: placa orizontala de sub el sau marginea frontului */
    let floor = d.y0;
    const mid = xOf(m, (d.innerX0 + d.innerX1) / 2);
    for (const b of m.a.boards) {
      if (b.approximate || !['BOTTOM', 'FIXED_SHELF'].includes(b.kind)) continue;
      const box = m.box(b), y1 = box.max[1] - m.a.plinth;
      if (box.min[0] <= mid && box.max[0] >= mid && y1 <= (d.y0 + d.y1) / 2) floor = Math.max(floor, y1);
    }
    /* cutia firmei: randul e la cota lui peste marginea de jos a lateralei */
    const y = own && side ? m.box(side).min[1] - m.a.plinth + own.drawers.belowRowMm
      : side && (kind === 'TEMPLATE' || kind === 'BALL_45') ? (m.box(side).min[1] + m.box(side).max[1]) / 2 - m.a.plinth : floor + (kind === 'MATRIX_BOX_P35' && push ? P35_PUSH_ROW : RUNNER_ROW[kind] ?? 33);
    const xs = kind === 'TEMPLATE' ? null : ((own && OWN_RUNNER_X[kind]) || RUNNER_X[kind]).find((e) => e.nl.includes(Math.round(length)))?.x ?? null;
    /* glisiera cu fisa ei, dar care nu intra pe cutia firmei: o singura avertizare, cu motivul */
    const otherBox = !!own && kind === 'TEMPLATE' && rules.runners.ball !== 'TEMPLATE';
    if (otherBox) m.issue('RUNNER_OTHER_BOX');
    else if (kind === 'TEMPLATE') m.issue('RUNNER_TEMPLATE');
    else if (!xs) m.issue('RUNNER_LENGTH', { length: Math.round(length) });
    const w = undermountBox(m.a.boards, d, rules, !!own);
    if (own && kind === 'MATRIX_UM_A30' && bottom && !(w && w.sideMm > w.maxSide)) {
      const box = m.box(bottom), face = faceByNormal(bottom.frame, '-Z');
      const hooks = [box.min[0] + HOOK.endMm, box.max[0] - HOOK.endMm].map((x) => holeAt(bottom, face, [x, box.min[1] + HOOK.upMm, box.min[2]], HOOK.d, HOOK.depth, 'RUNNER'));
      if (m.fits(hooks)) m.add(hooks); else m.issue('RUNNER_NO_ROOM', { drawer: d.index + 1 });
    }
    if (w && !otherBox) {
      /* si latimea scrisa de firma se judeca dupa fisa: un numar bun la placa de 16 nu e bun la cea de 18. Adancimea cutiei ei e chiar
         lungimea glisierei */
      if (Math.abs(w.box - w.need) > 1) m.issue('RUNNER_BOX_WIDTH', { need: w.need, box: w.box, t: w.t });
      if (!own && Math.abs(w.deep - w.needDeep) > 1) m.issue('RUNNER_BOX_DEPTH', { need: w.needDeep, box: w.deep, side: w.side });
      if (w.sideMm > w.maxSide) m.issue('RUNNER_BOX_SIDES', { max: w.maxSide, t: w.sideMm });
    }
    let drilled = !!xs;
    const lost: { at: number; by: HoleOp | undefined }[] = [];
    for (const [x, dir] of [[d.innerX0, '+X'], [d.innerX1, '-X']] as const) {
      const c = verticalAt(m, x, dir, y);
      if (c && xs) {
        const set = xs.map((f) => holeAt(c.board, c.face, [planeX(m, c.board, c.face), yOf(m, y), zOf(m, f)], rules.runners.diameterMm, Math.min(rules.runners.depthMm, c.board.thickness - 3), 'RUNNER'));
        const good = set.filter((h, i) => {
          /* aceeasi glisiera pe cealalta fata a despartitorului: gaura de trecere */
          const twin = twinOf(c.board, h.op);
          if (twin) { if (twin.face !== h.op.face) passThrough(c.board, twin); return true; }
          if (!m.fits([h], 6, 3)) { lost.push({ at: xs[i], by: m.inTheWay(h, 3) }); return false; }
          m.add([h]);
          return true;
        });
        if (good.length < set.length) { if (!m.a.construction) m.issue('RUNNER_NO_ROOM', { drawer: d.index + 1 }); drilled = false; }
      }
      m.hardware.push({ kind: 'RUNNER', position: [xOf(m, x), yOf(m, y), zOf(m, 2 + length / 2)], dir: opposite(dir), size: length, drilled: drilled && !!c, drawer: d.index, ...(c ? { boardKey: c.board.key } : {}) });
    }
    if (lost.length && m.a.construction) m.issue('RUNNER_NO_ROOM', { drawer: d.index + 1, ...whatStands(lost) });
  }
}
/* gaurile de glisiera care lipsesc si ce e in locul lor; fara nimic in loc (gaura iese din placa) ramane fraza despre inaltime */
function whatStands(lost: { at: number; by: HoleOp | undefined }[]): Record<string, string | number> {
  if (lost.some((x) => !x.by)) return {};
  const all = lost.map((x) => (x.by?.purpose === 'CAM' ? 'CAM' : x.by?.jointId ? 'JOINT' : 'HOLE')), reason = all.every((x) => x === all[0]) ? all[0] : 'HOLE';
  return { reason, at: measures(lost.map((x) => x.at)) };
}

/* ------------------------------ manere ------------------------------ */
function handles(m: Machining, rules: ProductionRules, billed: number): void {
  if (!billed) return;
  const h = rules.handles, drill = h.holes !== 'NONE';
  if (!drill) m.issue('HANDLE_TEMPLATE');
  const bar = h.holes === 'KNOB' ? 0 : h.spacingMm;
  const put = (board: PlacedBoard, centre: Vec3, along: AxisDir, who: { door?: number; drawer?: number }) => {
    const id = m.nextJoint('M');
    const points = bar ? [move(centre, along, -bar / 2), move(centre, along, bar / 2)] : [centre];
    const set = points.map((p) => holeAt(board, 'A', p, h.diameterMm, board.thickness, 'HANDLE', id, true));
    const ok = drill && m.fits(set, 8);
    if (ok) m.add(set); else if (drill) m.issue('HANDLE_NO_ROOM', {}, board);
    if (ok && board.kind === 'DRAWER_FRONT' && m.a.boards.some((b) => b.kind === 'BOX_FRONT' && b.drawer === board.drawer)) m.issue('HANDLE_BOX_FRONT');
    const outside: Vec3 = [centre[0], centre[1], m.box(board).max[2]];
    m.hardware.push({ kind: 'HANDLE', position: outside, dir: along, boardKey: board.key, jointId: id, size: bar || 30, variant: bar ? 'BAR' : 'KNOB', drilled: ok, ...who });
  };
  for (const b of m.a.boards) {
    if (b.approximate || b.mat === 'sticla') continue;
    const box = m.box(b), w = box.max[0] - box.min[0], height = box.max[1] - box.min[1];
    if (b.kind === 'DOOR') {
      const x = b.hinge === 'RIGHT' ? box.min[0] + h.doorEdgeMm : box.max[0] - h.doorEdgeMm;
      /* de la podea: usile de sus au manerul jos, cele joase sus, cele inalte la inaltimea mainii, dar cu toate gaurile pe usa */
      const floor = m.a.mountMm, reach = (h.tallCentreMm ?? 1050) - floor;
      const low = box.min[1] + h.doorEndMm + bar / 2, high = box.max[1] - h.doorEndMm - bar / 2;
      const wanted = height > 1200 && box.min[1] < reach && box.max[1] > reach ? reach : floor + box.min[1] > 900 ? low : high;
      const y = low <= high ? Math.min(high, Math.max(low, wanted)) : wanted;
      put(b, [x, y, box.min[2]], '+Y', { door: b.door });
    } else if (b.kind === 'DRAWER_FRONT' || b.kind === 'PULLOUT_FRONT' || b.kind === 'FLAP') {
      const y = b.kind === 'FLAP' ? box.min[1] + h.doorEndMm : h.drawer === 'TOP' || b.kind === 'PULLOUT_FRONT' ? box.max[1] - Math.min(h.drawerTopMm, height / 2) : (box.min[1] + box.max[1]) / 2;
      if (w < bar + 40 && bar) { if (drill) m.issue('HANDLE_NO_ROOM', {}, b); continue; }
      put(b, [(box.min[0] + box.max[0]) / 2, y, box.min[2]], '+X', b.kind === 'FLAP' ? { door: b.door } : { drawer: b.drawer });
    }
  }
}

/* ------------------------------ bara de haine ------------------------------ */
const RAIL_SHIFTS = [0, 32, -32, 64, -64];
function rails(m: Machining, rules: ProductionRules): void {
  if (!m.a.rails.length) return;
  const drill = rules.rails.holes === 'PINS32';
  if (!drill) m.issue('RAIL_TEMPLATE');
  for (const r of m.a.rails) {
    const ends = ([[r.x0, '+X'], [r.x1, '-X']] as const).map(([x, dir]) => ({ on: verticalAt(m, x, dir, r.y), id: drill ? m.nextJoint('B') : '' }));
    /* capetele unei bare stau mereu la aceeasi inaltime si adancime. Pe un despartitor cu bara de ambele parti gaurile s-ar atinge:
       bara a doua se muta cu totul (32 mm in spate, apoi in fata), nu doar capatul ei de pe despartitor */
    const at = (shift: number): PlacedHole[] | null => {
      const set = ends.flatMap(({ on, id }) => (on ? [-16, 16].map((dy) => holeAt(on.board, on.face, [planeX(m, on.board, on.face), yOf(m, r.y + dy), zOf(m, m.a.D / 2 + shift)], rules.rails.diameterMm, Math.min(rules.rails.depthMm, on.board.thickness - 3), 'RAIL', id)) : []));
      return set.length === 4 && m.fits(set, 6, 3) ? set : null;
    };
    const shift = drill ? RAIL_SHIFTS.find((s) => at(s) !== null) : undefined;
    if (shift !== undefined) m.add(at(shift) as PlacedHole[]); else if (drill) m.issue('RAIL_NO_ROOM');
    m.hardware.push({ kind: 'RAIL', position: [xOf(m, (r.x0 + r.x1) / 2), yOf(m, r.y), zOf(m, m.a.D / 2 + (shift ?? 0))], dir: '+X', size: r.x1 - r.x0, drilled: shift !== undefined });
  }
}

/* ------------------------------ picioare reglabile ------------------------------
   Cate sunt in oferta (4, sau 6 la corpurile late), pe colturi si la mijloc. Doua talpi nu stau una peste alta: in corpurile inguste
   sau putin adanci picioarele se decaleaza (pe adancime sau pe latime); ce nu mai are loc se spune. Cotele cerute de firma
   (legs.frontMm, rearMm, sideMm) inlocuiesc locurile obisnuite de plecare; cautarea si avertizarea raman aceleasi, iar cand
   piciorul ajunge in alt loc decat cel cerut se spune unde sta (LEG_MOVED, o data pe corp). */
interface LegPlace { x: number; middle: number; f: number; pins: number[] }
/* cat se poate muta un picior spre interior: intai doar pe adancime, cu pana la 24 mm, apoi de la cea mai mica mutare la cea mai mare */
const LEG_STEPS = Array.from({ length: 41 }, (_, i) => 8 * i);
const moveCost = (x: { across: number; deep: number }): number => (x.across === 0 && Math.abs(x.deep) <= 24 ? 0 : 1000) + x.across + Math.abs(x.deep);
const LEG_MOVES = LEG_STEPS.flatMap((across) => LEG_STEPS.flatMap((deep) => [{ across, deep }, ...(deep > 0 && deep <= 24 ? [{ across, deep: -deep }] : [])]))
  .sort((a, b) => moveCost(a) - moveCost(b) || a.across - b.across || b.deep - a.deep);

function legs(m: Machining, rules: ProductionRules, sold: number, plinth: boolean, setback?: number): void {
  if (!sold || m.a.suspended || m.a.plinth < 20) return;
  const k = m.a.construction;
  /* in bucatarie plinta e retrasa, deci si picioarele din fata; in celelalte camere au cota lor. Camera se cunoaste dupa retragerea
     plintei, iar cand cele doua sunt egale, dupa inaltimea piciorului */
  const elsewhere = !!k && (setback !== undefined && k.plinth.setbackKitchenMm !== k.plinth.setbackOtherMm ? setback === k.plinth.setbackOtherMm : k.legs.kitchenMm !== k.legs.otherMm && m.a.plinth === k.legs.otherMm);
  const press = rules.legs.holes === 'AXILO_PRESS', { rearMm, sideMm } = rules.legs, frontMm = (elsewhere ? rules.legs.frontOtherMm : undefined) ?? rules.legs.frontMm;
  /* unde stau picioarele, masurate ca in reguli: de marginea din fata, de cea din spate, de fata din afara a lateralei */
  const real = { front: [] as number[], rear: [] as number[], side: [] as number[] };
  let under: PlacedBoard | undefined;
  for (const bottom of m.a.boards.filter((b) => b.kind === 'BOTTOM' && !b.approximate)) {
    const box = m.box(bottom);
    if (bottom.position && axisIndex(bottom.frame.u) !== 0) continue;
    const left = box.min[0], right = box.max[0], face = faceByNormal(bottom.frame, '-Y');
    /* randul din fata in spatele plintei, cel din spate la 60 mm de spate; la corpurile putin adanci se departeaza cat le lasa fundul */
    /* talpa piciorului incepe dupa plinta, oricat de groasa e */
    const fronts = m.a.boards.filter((b) => b.kind === 'PLINTH');
    const plinthRear = k ? Math.max(...[...fronts.filter((b) => axisIndex(b.frame.n) === 2).map((b) => m.a.D / 2 - m.box(b).min[2]), ...(fronts.length ? [] : [(setback ?? k.plinth.setbackOtherMm) + 18])])
      : PLINTH_BACK_MM + Math.max(18, ...fronts.map((b) => b.thickness)) / 2;
    const min = plinth ? Math.ceil(plinthRear + LEG_PLATE_MM / 2) : LEG_EDGE_MM, max = m.a.D - LEG_EDGE_MM;
    let front = PLINTH_REAR_MM + 48, rear = m.a.D - 60;
    /* cotele firmei, aduse intre plinta si mijlocul adancimii */
    if (k) { const most = m.a.D / 2 - LEG_MIDDLE_MM; front = Math.max(min, Math.min(most, frontMm ?? front)); rear = Math.min(max, m.a.D - Math.min(most, rearMm ?? 60)); }
    if (rear - front < LEG_PLATE_MM) rear = Math.min(max, front + LEG_PLATE_MM);
    if (rear - front < LEG_PLATE_MM) front = Math.max(min, rear - LEG_PLATE_MM);
    /* stifturile nu sunt pe mijlocul talpii: 20,5 si 84,5 mm de la capat; piciorul din mijloc e asezat ca cel din stanga */
    const place = (end: -1 | 0 | 1, x: number, f: number): LegPlace => {
      const pins = LEG_PINS_MM.map((p) => x + (end > 0 ? LEG_END_MM - p : p - LEG_END_MM));
      return { x, f, pins, middle: (pins[0] + pins[1]) / 2 };
    };
    const inside = (p: LegPlace) => p.f >= min - 1e-6 && p.f <= max + 1e-6 && Math.min(...p.pins) >= left + 9 && Math.max(...p.pins) <= right - 9;
    const apart = (a: LegPlace, b: LegPlace) => Math.abs(a.middle - b.middle) >= LEG_PLATE_MM - 1e-6 || Math.abs(a.f - b.f) >= LEG_PLATE_MM - 1e-6;
    const drill = (p: LegPlace, id: string): PlacedHole[] => p.pins.flatMap((x) => [-32, 32].map((dz) => holeAt(bottom, face, [x, box.min[1], zOf(m, p.f) + dz], 10, Math.min(rules.legs.depthMm ?? 12, bottom.thickness - 5), 'LEG', id)));

    /* locurile dorite, pe rand, si cat de aproape de ele incap picioarele */
    type Wish = { end: -1 | 0 | 1; x: number; f: number; back: boolean };
    type Leg = Pick<Wish, 'end' | 'back'> & { p: LegPlace; drilled: boolean };
    const settle = (wishes: Wish[]): Leg[] => {
      const out: Leg[] = [];
      for (const w of wishes) {
        const free = (holes: boolean): LegPlace | null => {
          for (const { across, deep } of LEG_MOVES) for (const way of w.end === 0 && across ? [1, -1] : [w.end > 0 ? -1 : 1]) {
            const p = place(w.end, w.x + way * across, w.f + (w.back ? -deep : deep));
            if (inside(p) && out.every((o) => apart(o.p, p)) && (!holes || m.fits(drill(p, 'P?'), 4, 3))) return p;
          }
          return null;
        };
        const p = free(press) ?? (press ? free(false) : null);
        if (p) out.push({ p, drilled: press && m.fits(drill(p, 'P?'), 4, 3), end: w.end, back: w.back });
      }
      return out;
    };
    interface Rows { front: number; rear: number; left: number; right: number }
    const all = k && !bottom.position ? Math.max(4, 2 * Math.floor(sold / 2)) : sold >= 6 ? 6 : 4;
    /* piciorul de la mijloc cu gaurile de o parte si de alta a locului lui */
    const centred = (x: number): number => x - (LEG_PINS_MM[0] + LEG_PINS_MM[1]) / 2 + LEG_END_MM;
    /* cu regulile firmei, cate doua sub fiecare despartitor care sta pe fund; fara ei, impartite egal */
    const walls = m.a.boards.filter((b) => b.kind === 'DIVIDER' && !b.approximate && Math.abs(m.box(b).min[1] - box.max[1]) <= 1.2).map((b) => (m.box(b).min[0] + m.box(b).max[0]) / 2);
    const inner = all / 2 - 2, middles = !k || bottom.position ? (all === 6 ? [(left + right) / 2] : []) : walls.length === inner ? walls.map(centred) : Array.from({ length: inner }, (_, i) => centred(left + ((right - left) * (i + 1)) / (inner + 1)));
    const both = (at: Rows, end: -1 | 0 | 1, x: number): Wish[] => [{ end, x, f: at.front, back: false }, { end, x, f: at.rear, back: true }];
    const row = (at: Rows) => settle([...both(at, -1, at.left), ...middles.flatMap((x) => both(at, 0, x)), ...both(at, 1, at.right)]);
    const placed = (list: { drilled: boolean }[]) => list.filter((x) => x.drilled || !press).length;
    const usual: Rows = { front, rear, left: left + LEG_END_MM, right: right - LEG_END_MM };
    /* de la cota firmei se pleaca doar daca locul ei exista pe fundul acesta: in spatele plintei, la 41 mm de muchii, de partea ei fata
       de mijloc, cu o talpa intre randuri si intre capete; altfel se pleaca de la locul obisnuit. Unde sunt gaurile imbinarilor piciorul
       se muta in cel mai apropiat loc liber (LEG_MOVES). La corpul de colt fundul nu are doua capete ale corpului: locurile obisnuite
       (cu regulile de constructie, doar la capatul dinspre colt) */
    const own = ((): Rows | null => {
      if ((bottom.position && !k) || (frontMm === undefined && rearMm === undefined && sideMm === undefined)) return null;
      const at = { ...usual }, deep = (f: number) => f >= min - 1e-6 && f <= max + 1e-6, most = m.a.D / 2 - LEG_MIDDLE_MM;
      if (frontMm !== undefined && frontMm <= most && deep(frontMm)) at.front = frontMm;
      if (rearMm !== undefined && rearMm <= most && deep(m.a.D - rearMm)) at.rear = m.a.D - rearMm;
      if (at.rear - at.front < LEG_PLATE_MM) { at.front = front; at.rear = rear; }
      if (sideMm !== undefined) {
        const [a, b] = [place(-1, xOf(m, sideMm), at.front), place(1, bottom.position ? usual.right : xOf(m, m.a.W - sideMm), at.front)];
        if (inside(a) && inside(b) && (b.middle - a.middle >= LEG_PLATE_MM || a.x <= usual.left)) { at.left = a.x; at.right = b.x; }
      }
      return at;
    })();
    let found = own ? row(own) : row(usual);
    if (own && placed(found) < all) { const again = row(usual); if (placed(again) >= placed(found)) found = again; }
    /* nu incap toate: decat doua pe aceeasi latura, mai bine pe mijlocul latimii */
    if (found.length < all) {
      const between = settle(both(usual, 0, centred((left + right) / 2)));
      if (between.length >= found.length) found = between;
    }
    for (const { p, drilled } of found) {
      const id = m.nextJoint('P');
      if (drilled) m.add(drill(p, id));
      m.hardware.push({ kind: 'LEG', position: [p.x, box.min[1], zOf(m, p.f)], dir: '+Y', boardKey: bottom.key, size: m.a.plinth, drilled });
    }
    const fit = placed(found);
    if (fit < all) m.issue('LEG_NO_ROOM', { fit, all }, bottom);
    /* „de la laterala” se masoara la picioarele de la capete, doar la capatul care are laterala: bratul coltului are una singura. Lateralele
       stau langa fund sau, dupa regulile firmei, pe el */
    const stands = (way: -1 | 1): boolean => m.a.boards.some((b) => b.kind === 'SIDE' && Math.abs(m.box(b).min[1] - box.max[1]) <= 1.2 && Math.abs((way < 0 ? m.box(b).min[0] : m.box(b).max[0]) - (way * m.a.W) / 2) <= 1);
    const outer = { [-1]: left > -m.a.W / 2 + 1 || stands(-1), 1: right < m.a.W / 2 - 1 || stands(1) }, ends = found.filter((x) => x.end !== 0);
    for (const { p, back } of found) (back ? real.rear : real.front).push(back ? m.a.D - p.f : p.f);
    for (const { p, end } of ends.length ? ends : found) for (const way of [-1, 1] as const) if (outer[way] && end !== -way) real.side.push(m.a.W / 2 - way * p.x);
    if (found.length) under ??= bottom;
  }
  const { front, rear, side } = real, moved = front.some((x) => missed(x, frontMm)) || rear.some((x) => missed(x, rearMm)) || side.some((x) => missed(x, sideMm));
  if (moved && front.length && rear.length && side.length) m.issue('LEG_MOVED', { front: measures(front), rear: measures(rear), side: measures(side) }, under);
}
