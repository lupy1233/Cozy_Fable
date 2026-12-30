/* Gaurile dupa regulile de constructie ale firmei (docs/23 §11), pe corpuri asezate cu mana: fiecare gaura ceruta e scrisa aici cu
   cotele ei, nu luata din program. x = de la latura stanga, y = de la fata de jos a fundului, f = de la planul din fata al carcasei;
   `fata` = spre unde se uita gura gaurii. Corpurile asezate de motor sunt in own-joints-cabinets.test.ts. */
import { describe, expect, it } from 'vitest';
import type { EngineResult } from '../src/production/engine-result';
import { cross, frameFromBox, holeInWorld, opposite, type Box3 } from '../src/production/geometry';
import { applyHardware } from '../src/production/hardware';
import { applyJoinery } from '../src/production/joinery';
import { resolveProductionRules, SUGGESTED_PRODUCTION_RULES, type ProductionRulesInput } from '../src/production/rules';
import type { AxisDir, BoardKind, BoardPosition, CabinetAssembly, DrawerSlot, HardwareItem, HingeSide, HoleOp, PlacedBoard, ProductionIssue } from '../src/production/types';
import { validateCabinet } from '../src/production/validate';
import { constructionOfSections, resolveConstruction, type ConstructionInput } from '../src/v2/construction';

type Span = [number, number];
interface Placed { kind: BoardKind; x: Span; y: Span; f: Span; position?: BoardPosition; hinge?: HingeSide; door?: number; drawer?: number }
interface Cabinet {
  W: number; H: number; D: number; plinth?: number; hung?: boolean; seen?: Partial<{ left: boolean; right: boolean; top: boolean }>;
  boards: Placed[]; drawers?: DrawerSlot[]; legs?: number; handles?: number;
  /* cate imbinari a numarat oferta */
  joints: number;
}
type Section = ProductionRulesInput & { construction?: ConstructionInput };

/* cum sta fiecare placa in lista: u = lungimea, v = latimea; fata A = u × v */
const UV: Partial<Record<BoardKind, [AxisDir, AxisDir]>> = {
  SIDE: ['-Y', '-Z'], DIVIDER: ['-Y', '-Z'], BOTTOM: ['+X', '-Z'], TOP: ['-X', '-Z'], RAIL: ['-X', '-Z'], SHELF: ['-X', '-Z'], FIXED_SHELF: ['-X', '-Z'],
  BACK_PANEL: ['+X', '+Y'], PLINTH: ['+X', '-Y'], DOOR: ['+Y', '+X'], FLAP: ['-Y', '-X'], DRAWER_FRONT: ['+Y', '+X'],
  BOX_SIDE: ['+Z', '-Y'], BOX_FRONT: ['+X', '-Y'], BOX_BACK: ['-X', '-Y'], BOX_BOTTOM: ['+X', '-Z'],
};
const RIGHT_UV: Partial<Record<BoardKind, [AxisDir, AxisDir]>> = { SIDE: ['+Y', '-Z'], DOOR: ['-Y', '-X'], BOX_SIDE: ['-Z', '-Y'] };
/* traversa in picioare: fata A spre spate */
const UPRIGHT: [AxisDir, AxisDir] = ['+X', '-Y'];

function place(c: Cabinet): PlacedBoard[] {
  return c.boards.map((b, i) => {
    const X = (x: number) => x - c.W / 2, Y = (y: number) => y + (c.plinth ?? 0), Z = (f: number) => c.D / 2 - f;
    const box: Box3 = { min: [X(b.x[0]), Y(b.y[0]), Z(b.f[1])], max: [X(b.x[1]), Y(b.y[1]), Z(b.f[0])] };
    const right = b.position === 'RIGHT' || b.hinge === 'RIGHT', upright = b.kind === 'RAIL' && b.y[1] - b.y[0] > b.f[1] - b.f[0];
    const [u, v] = upright ? UPRIGHT : (right && RIGHT_UV[b.kind]) || (UV[b.kind] as [AxisDir, AxisDir]);
    const size = (a: AxisDir) => { const k = a[1] === 'X' ? 0 : a[1] === 'Y' ? 1 : 2; return box.max[k] - box.min[k]; };
    const { x, y, f, ...rest } = b;
    void x; void y; void f;
    return {
      ...rest, key: `${i}:0`, row: i, instance: 0, name: `${b.kind} ${i}`, mat: b.kind === 'BACK_PANEL' ? 'pfl' : 'corp', materialId: null,
      length: size(u), width: size(v), thickness: size(cross(u, v)), frame: frameFromBox(box, u, v), edges: {}, ops: [],
    } as unknown as PlacedBoard;
  });
}
/* raspunsurile propuse firmei: prinderea care se desface, Rafix, Minifix, balamaua, glisiera ascunsa, picioarele */
const ANSWERED: Section = { ...SUGGESTED_PRODUCTION_RULES };

interface Drilled { a: CabinetAssembly; issues: ProductionIssue[]; hardware: HardwareItem[]; errors: string[] }
function drill(c: Cabinet, section: Section = ANSWERED): Drilled {
  const construction = constructionOfSections({ production: section });
  const rules = resolveProductionRules(section, { construction });
  const boards = place(c);
  const doors = boards.map((b, i) => ({ b, p: c.boards[i] })).filter(({ b }) => b.kind === 'DOOR' || b.kind === 'FLAP')
    .map(({ b, p }) => ({ index: b.door as number, x0: p.x[0], x1: p.x[1], y0: p.y[0], y1: p.y[1], hinge: b.hinge ?? null }));
  const a: CabinetAssembly = {
    construction, seen: { left: false, right: false, top: false, ...c.seen }, W: c.W, H: c.H, D: c.D, G: 18, plinth: c.plinth ?? 0, mountMm: c.hung ? 1400 : 0,
    shape: 'standard', suspended: !!c.hung, boards, drawers: c.drawers ?? [], doors, rails: [], niche: null, motions: [], issues: [], support: 'FULL' as CabinetAssembly['support'],
  };
  const line = (role: string, buc: number) => ({ id: role, role, buc });
  const hinges = (height: number) => (height <= 900 ? 2 : height <= 1600 ? 3 : height <= 2000 ? 4 : height <= 2400 ? 5 : 6);
  const r = {
    optiuni: { soclu: 'plinta', subBlat: c.boards.some((b) => b.kind === 'RAIL') }, imbinare: construction.joints.screw === 'CAM' ? 'demontabil' : 'confirmat', nrConectori: c.joints,
    liniiFeronerie: [line('LEG', c.legs ?? 0), line('HANDLE', c.handles ?? 0), line('HINGE', doors.reduce((s, d) => s + (d.hinge === 'TOP' ? 2 : hinges(d.y1 - d.y0)), 0))].filter((l) => l.buc),
  } as unknown as EngineResult;
  const joints = applyJoinery(a, rules, r), rest = applyHardware(a, rules, r, { hingesFor: hinges }), hardware = [...joints.hardware, ...rest.hardware];
  const issues = [...joints.issues, ...rest.issues, ...validateCabinet(a, rules, r, hardware)];
  return { a, issues, hardware, errors: issues.filter((i) => i.severity !== 'INFO').map((i) => `${i.code} ${i.message}`) };
}
const tidy = (x: number): number => Math.round(x * 100) / 100 + 0;
const THROUGH = 0;
const spot = (face: AxisDir, d: number, depth: number, x: number, y: number, f: number): string => `${face} Ø${d}${depth === THROUGH ? ' prin' : `×${depth}`} x${tidy(x)} y${tidy(y)} f${tidy(f)}`;
/* gaurile unei placi, asa cum sunt in program */
function holesOf(c: Drilled, kind: BoardKind, which: BoardPosition | number | undefined = undefined, only?: (op: HoleOp) => boolean): string[] {
  const found = c.a.boards.filter((b) => b.kind === kind && (which === undefined || (typeof which === 'number' ? b.door === which || b.key === `${which}:0` : b.position === which)));
  expect(found.length, `${kind} ${which ?? ''}`).toBe(1);
  return found[0].ops.filter((o): o is HoleOp => o.kind === 'HOLE' && (!only || only(o))).map((o) => {
    const { mouth, dir } = holeInWorld(found[0], o);
    return spot(opposite(dir), o.d, o.through ? THROUGH : o.depth, mouth[0] + c.a.W / 2, mouth[1] - c.a.plinth, c.a.D / 2 - mouth[2]);
  }).sort();
}
/* toate combinatiile de cote ale aceleiasi gauri */
const at = (face: AxisDir, d: number, depth: number, x: number | number[], y: number | number[], f: number | number[]): string[] =>
  [x].flat().flatMap((i) => [y].flat().flatMap((j) => [f].flat().map((k) => spot(face, d, depth, i, j, k))));
const all = (...groups: string[][]): string[] => groups.flat().sort();

/* placile comune */
const side = (position: 'LEFT' | 'RIGHT', W: number, y: Span, f: Span): Placed => ({ kind: 'SIDE', position, x: position === 'LEFT' ? [0, 18] : [W - 18, W], y, f });
const flat = (kind: BoardKind, x: Span, y0: number, f: Span): Placed => ({ kind, x, y: [y0, y0 + 18], f });

/* corpul de baza 600 × 530 × 750: fundul sub laterale, doua traverse, o polita, o usa, patru picioare de 120 */
const BASE: Cabinet = {
  W: 600, H: 750, D: 530, plinth: 120, legs: 4, joints: 12,
  boards: [
    side('LEFT', 600, [18, 750], [0, 530]), side('RIGHT', 600, [18, 750], [0, 530]), flat('BOTTOM', [0, 600], 0, [0, 530]),
    { ...flat('RAIL', [18, 582], 732, [0, 80]), position: 'FRONT' }, { ...flat('RAIL', [18, 582], 732, [450, 530]), position: 'BACK' },
    flat('SHELF', [18, 582], 366, [2, 530]),
    { kind: 'DOOR', x: [1.5, 598.5], y: [1.5, 748.5], f: [-21, -3], door: 0, hinge: 'LEFT' },
    { kind: 'BACK_PANEL', x: [1.5, 598.5], y: [1.5, 748.5], f: [530, 533] }, { kind: 'PLINTH', x: [0, 600], y: [-120, -2], f: [70, 88] },
  ],
};
const PINS = [299, 331, 363, 395, 427];

describe('corpul de baza 600 × 530 × 750', () => {
  const c = drill(BASE);
  it('fara nicio problema de spus', () => { expect(c.errors).toEqual([]); expect(c.issues.map((i) => i.code)).toEqual([]); });
  it('laterala: euro de jos in canturi, traversele prin ea, cinci gauri de polita cu cea din mijloc sub polita, placutele la cota balamalei', () => {
    const joints = all(at('-Y', 4.5, 33, 9, 18, [50, 480]), at('-X', 8, THROUGH, 0, 741, [20, 60, 470, 510]), at('+X', 5, 13, 18, PINS, [50, 480]));
    expect(holesOf(c, 'SIDE', 'LEFT')).toEqual(all(joints, at('+X', 5, 13, 18, [85.5, 117.5, 632.5, 664.5], 37)));
    expect(holesOf(c, 'SIDE', 'RIGHT')).toEqual(all(at('-Y', 4.5, 33, 591, 18, [50, 480]), at('+X', 8, THROUGH, 600, 741, [20, 60, 470, 510]), at('-X', 5, 13, 582, PINS, [50, 480])));
  });
  it('fundul: Ø8 strapuns la 9 de margine si talpile picioarelor la 130, 80 si 55', () => {
    expect(holesOf(c, 'BOTTOM')).toEqual(all(at('-Y', 8, THROUGH, [9, 591], 0, [50, 480]), at('-Y', 10, 12, [36, 100, 500, 564], 0, [98, 162, 418, 482])));
  });
  it('traversele: cate doua gauri pe capat, la 20 de muchii; polita, plinta si spatele fara gauri', () => {
    expect(holesOf(c, 'RAIL', 'FRONT')).toEqual(all(at('-X', 4.5, 33, 18, 741, [20, 60]), at('+X', 4.5, 33, 582, 741, [20, 60])));
    expect(holesOf(c, 'RAIL', 'BACK')).toEqual(all(at('-X', 4.5, 33, 18, 741, [470, 510]), at('+X', 4.5, 33, 582, 741, [470, 510])));
    for (const kind of ['SHELF', 'PLINTH', 'BACK_PANEL'] as const) expect(holesOf(c, kind)).toEqual([]);
  });
  it('usa: cupa la 5,5 de muchie, la 100 de capete', () => {
    expect(holesOf(c, 'DOOR')).toEqual(all(at('-Z', 35, 13, 24.5, [101.5, 648.5], -3), at('-Z', 8, 13, 34, [79, 124, 626, 671], -3)));
  });
});

/* cotele care difera de propunerile noastre in programele de referinta: suportul de polita si talpa piciorului */
const PIN14: Section = { ...ANSWERED, shelves: { depthMm: 14 }, legs: { ...ANSWERED.legs, depthMm: 11 } };
/* prinderea care se desface: carcasa pe fata atinsa si semnele ei, la ±15 pe axa surubului */
const cups = (face: AxisDir, x: number, y: number, screwY: number, fs: number[]): string[] =>
  [...at(face, 25, 12.6, x, y, fs), ...at(face, 5, 1, x, screwY, fs.flatMap((f) => [f - 15, f + 15]))];

describe('biblioteca 600 × 376 × 2320: polita fixa si latura stanga la vedere', () => {
  const F = [50, 326], ROWS = [262, 294, 326, 358, 390];
  const c = drill({
    W: 600, H: 2320, D: 376, plinth: 80, legs: 4, joints: 12, seen: { left: true },
    boards: [
      side('LEFT', 600, [18, 2320], [0, 376]), side('RIGHT', 600, [18, 2320], [0, 376]), flat('BOTTOM', [0, 600], 0, [0, 376]), flat('TOP', [18, 582], 2302, [0, 376]),
      flat('SHELF', [18, 582], 329, [2, 376]), flat('FIXED_SHELF', [18, 582], 1973, [2, 376]), { kind: 'PLINTH', x: [0, 600], y: [-80, -2], f: [5, 23] },
    ],
  }, PIN14);
  it('fara avertizari', () => { expect(c.errors).toEqual([]); expect(c.issues.map((i) => i.code)).toEqual([]); });
  it('latura vazuta nu e strapunsa: carcase Ø25 pe dinauntru; cealalta are suruburile prin ea', () => {
    expect(holesOf(c, 'SIDE', 'LEFT')).toEqual(all(at('-Y', 4.5, 33, 9, 18, F), cups('+X', 18, 2302.5, 2311, F), at('+X', 5, 14, 18, ROWS, F), at('+X', 5, 14, 18, 1982.5, F)));
    expect(holesOf(c, 'SIDE', 'RIGHT')).toEqual(all(at('-Y', 4.5, 33, 591, 18, F), at('+X', 8, THROUGH, 600, 2311, F), at('-X', 5, 14, 582, ROWS, F), at('-X', 5, 14, 582, 1982.5, F)));
  });
  it('placa de sus: surub Ø5 × 33 spre latura vazuta, eurosurub spre cealalta', () => {
    expect(holesOf(c, 'TOP')).toEqual(all(at('-X', 5, 33, 18, 2311, F), at('+X', 4.5, 33, 582, 2311, F)));
  });
  it('polita fixa: locas Rafix pe fata de jos, deschis la capat', () => {
    expect(holesOf(c, 'FIXED_SHELF')).toEqual(all(at('-Y', 20, 15, [27.5, 572.5], 1973, F)));
    const housings = c.a.boards.find((b) => b.kind === 'FIXED_SHELF')!.ops;
    expect(housings.every((o) => o.kind === 'HOLE' && o.open === true)).toBe(true);
  });
  it('fundul: suruburile de jos in sus si picioarele la 65 de fata, in afara bucatariei', () => {
    expect(holesOf(c, 'BOTTOM')).toEqual(all(at('-Y', 8, THROUGH, [9, 591], 0, F), at('-Y', 10, 11, [36, 100, 500, 564], 0, [33, 97, 264, 328])));
  });
  it('feroneria: doua prinderi care se desfac, patru Rafix, restul eurosuruburi', () => {
    const count = (kind: string) => c.hardware.filter((h) => h.kind === kind).length;
    expect([count('SEEN_JOINT'), count('RAFIX'), count('CONFIRMAT'), count('CAM')]).toEqual([2, 4, 6, 0]);
    for (const h of c.hardware.filter((x) => x.kind === 'SEEN_JOINT')) expect([h.dir, h.size]).toEqual(['-X', 25]);
  });
});

describe('dulap 1000 × 536 × 2320: traversa in picioare sub polita fixa, sase picioare', () => {
  const F = [50, 486];
  const c = drill({
    W: 1000, H: 2320, D: 536, plinth: 80, legs: 6, joints: 16,
    boards: [
      side('LEFT', 1000, [18, 2320], [0, 536]), side('RIGHT', 1000, [18, 2320], [0, 536]), flat('BOTTOM', [0, 1000], 0, [0, 536]), flat('TOP', [18, 982], 2302, [0, 536]),
      { kind: 'RAIL', x: [18, 982], y: [1777, 1857], f: [518, 536], position: 'BACK' }, flat('FIXED_SHELF', [18, 982], 1857, [2, 536]), { kind: 'PLINTH', x: [0, 1000], y: [-80, -2], f: [5, 23] },
    ],
  }, PIN14);
  it('fara avertizari', () => { expect(c.errors).toEqual([]); expect(c.issues.map((i) => i.code)).toEqual([]); });
  it('lateralele: traversa la 20 de muchiile ei, polita fixa pe bolturi', () => {
    expect(holesOf(c, 'SIDE', 'LEFT')).toEqual(all(at('-Y', 4.5, 33, 9, 18, F), at('-X', 8, THROUGH, 0, 2311, F), at('-X', 8, THROUGH, 0, [1797, 1837], 527), at('+X', 5, 14, 18, 1866.5, F)));
    expect(holesOf(c, 'RAIL')).toEqual(all(at('-X', 4.5, 33, 18, [1797, 1837], 527), at('+X', 4.5, 33, 982, [1797, 1837], 527)));
  });
  it('fundul: trei perechi de picioare, cea din mijloc pe mijlocul corpului', () => {
    expect(holesOf(c, 'BOTTOM')).toEqual(all(at('-Y', 8, THROUGH, [9, 991], 0, F), at('-Y', 10, 11, [36, 100, 468, 532, 900, 964], 0, [33, 97, 424, 488])));
  });
});

describe('corp jos 800 × 536 × 720 cu doua usi, latura dreapta la vedere', () => {
  const F = [50, 486], ROWS = [284, 316, 348, 380, 412], PLATES = [85.5, 117.5, 602.5, 634.5];
  const c = drill({
    W: 800, H: 720, D: 536, plinth: 80, legs: 4, joints: 8, seen: { right: true },
    boards: [
      side('LEFT', 800, [18, 720], [0, 536]), side('RIGHT', 800, [18, 720], [0, 536]), flat('BOTTOM', [0, 800], 0, [0, 536]), flat('TOP', [18, 782], 702, [0, 536]), flat('SHELF', [18, 782], 351, [2, 536]),
      { kind: 'DOOR', x: [1.5, 398.5], y: [1.5, 718.5], f: [-21, -3], door: 0, hinge: 'LEFT' }, { kind: 'DOOR', x: [401.5, 798.5], y: [1.5, 718.5], f: [-21, -3], door: 1, hinge: 'RIGHT' },
      { kind: 'PLINTH', x: [0, 800], y: [-80, -2], f: [5, 23] },
    ],
  }, PIN14);
  it('fara avertizari', () => { expect(c.errors).toEqual([]); expect(c.issues.map((i) => i.code)).toEqual([]); });
  it('lateralele', () => {
    expect(holesOf(c, 'SIDE', 'LEFT')).toEqual(all(at('-Y', 4.5, 33, 9, 18, F), at('-X', 8, THROUGH, 0, 711, F), at('+X', 5, 14, 18, ROWS, F), at('+X', 5, 13, 18, PLATES, 37)));
    expect(holesOf(c, 'SIDE', 'RIGHT')).toEqual(all(at('-Y', 4.5, 33, 791, 18, F), cups('-X', 782, 702.5, 711, F), at('-X', 5, 14, 782, ROWS, F), at('-X', 5, 13, 782, PLATES, 37)));
  });
  it('usile, in oglinda', () => {
    expect(holesOf(c, 'DOOR', 0)).toEqual(all(at('-Z', 35, 13, 24.5, [101.5, 618.5], -3), at('-Z', 8, 13, 34, [79, 124, 596, 641], -3)));
    expect(holesOf(c, 'DOOR', 1)).toEqual(all(at('-Z', 35, 13, 775.5, [101.5, 618.5], -3), at('-Z', 8, 13, 766, [79, 124, 596, 641], -3)));
  });
  it('fundul si placa de sus', () => {
    expect(holesOf(c, 'BOTTOM')).toEqual(all(at('-Y', 8, THROUGH, [9, 791], 0, F), at('-Y', 10, 11, [36, 100, 700, 764], 0, [33, 97, 424, 488])));
    expect(holesOf(c, 'TOP')).toEqual(all(at('-X', 4.5, 33, 18, 711, F), at('+X', 5, 33, 782, 711, F)));
  });
});

describe('dulap 800 × 536 × 1660: laterala vazuta pana jos, in fata fundului', () => {
  const F = [50, 486];
  const c = drill({
    W: 800, H: 1660, D: 536, hung: true, joints: 12, seen: { right: true },
    boards: [
      side('LEFT', 800, [18, 1660], [0, 536]), side('RIGHT', 800, [0, 1660], [0, 536]), flat('BOTTOM', [0, 782], 0, [0, 536]), flat('TOP', [18, 782], 1642, [0, 536]), flat('FIXED_SHELF', [18, 782], 657, [2, 536]),
    ],
  }, PIN14);
  it('fara avertizari', () => { expect(c.errors).toEqual([]); expect(c.issues.map((i) => i.code)).toEqual([]); });
  it('fundul se prinde de laterala vazuta cu carcasa deasupra lui, placa de sus cu carcasa dedesubt', () => {
    expect(holesOf(c, 'SIDE', 'RIGHT')).toEqual(all(cups('-X', 782, 17.5, 9, F), cups('-X', 782, 1642.5, 1651, F), at('-X', 5, 14, 782, 666.5, F)));
    expect(holesOf(c, 'SIDE', 'LEFT')).toEqual(all(at('-Y', 4.5, 33, 9, 18, F), at('-X', 8, THROUGH, 0, 1651, F), at('+X', 5, 14, 18, 666.5, F)));
    expect(holesOf(c, 'BOTTOM')).toEqual(all(at('-Y', 8, THROUGH, 9, 0, F), at('+X', 5, 33, 782, 9, F)));
    expect(holesOf(c, 'FIXED_SHELF')).toEqual(all(at('-Y', 20, 15, [27.5, 772.5], 657, F)));
  });
});

describe('corp suspendat 800 × 542 × 300: laterala vazuta mai adanca decat corpul', () => {
  const F = [50, 492];
  const c = drill({
    W: 800, H: 300, D: 542, hung: true, joints: 8, seen: { right: true },
    boards: [side('LEFT', 800, [18, 300], [0, 542]), side('RIGHT', 800, [0, 300], [0, 560]), flat('BOTTOM', [0, 782], 0, [0, 542]), flat('TOP', [18, 782], 282, [0, 542])],
  });
  it('cotele sunt ale corpului, nu ale lateralei mai adanci', () => {
    expect(c.errors).toEqual([]);
    expect(holesOf(c, 'SIDE', 'RIGHT')).toEqual(all(cups('-X', 782, 17.5, 9, F), cups('-X', 782, 282.5, 291, F)));
    expect(holesOf(c, 'SIDE', 'LEFT')).toEqual(all(at('-Y', 4.5, 33, 9, 18, F), at('-X', 8, THROUGH, 0, 291, F)));
    expect(holesOf(c, 'BOTTOM')).toEqual(all(at('-Y', 8, THROUGH, 9, 0, F), at('+X', 5, 33, 782, 9, F)));
    expect(holesOf(c, 'TOP')).toEqual(all(at('-X', 4.5, 33, 18, 291, F), at('+X', 5, 33, 782, 291, F)));
  });
});

describe('corp suspendat 600 × 376 × 360 cu clapeta: placa de sus peste laterala ascunsa', () => {
  const F = [50, 326];
  const c = drill({
    W: 600, H: 360, D: 376, hung: true, joints: 8, seen: { left: true },
    boards: [
      side('LEFT', 600, [0, 360], [0, 376]), side('RIGHT', 600, [18, 342], [0, 376]), flat('BOTTOM', [18, 600], 0, [0, 376]), flat('TOP', [18, 600], 342, [0, 376]),
      { kind: 'FLAP', x: [1.5, 598.5], y: [1.5, 358.5], f: [-21, -3], door: 0, hinge: 'TOP' },
    ],
  });
  it('suruburile: prin fund de jos in sus, prin placa de sus de sus in jos', () => {
    expect(c.errors).toEqual([]);
    expect(c.issues.map((i) => i.code)).toEqual(['LIFT_TEMPLATE']);
    expect(holesOf(c, 'SIDE', 'LEFT')).toEqual(all(cups('+X', 18, 17.5, 9, F), cups('+X', 18, 342.5, 351, F)));
    expect(holesOf(c, 'SIDE', 'RIGHT')).toEqual(all(at('-Y', 4.5, 33, 591, 18, F), at('+Y', 4.5, 33, 591, 342, F)));
    expect(holesOf(c, 'BOTTOM')).toEqual(all(at('-Y', 8, THROUGH, 591, 0, F), at('-X', 5, 33, 18, 9, F)));
  });
  it('placutele balamalelor pe fata de jos a placii de sus, cupele in clapeta', () => {
    expect(holesOf(c, 'TOP')).toEqual(all(at('+Y', 8, THROUGH, 591, 360, F), at('-X', 5, 33, 18, 351, F), at('-Y', 5, 13, [85.5, 117.5, 482.5, 514.5], 342, 37)));
    expect(holesOf(c, 'FLAP')).toEqual(all(at('-Z', 35, 13, [101.5, 498.5], 335.5, -3), at('-Z', 8, 13, [79, 124, 476, 521], 326, -3)));
  });
});

describe('corp suspendat 1000 × 536 × 360 fara laturi vazute', () => {
  it('eurosuruburi peste tot: prin fund si prin laterale', () => {
    const F = [50, 486], c = drill({
      W: 1000, H: 360, D: 536, hung: true, joints: 8,
      boards: [side('LEFT', 1000, [18, 360], [0, 536]), side('RIGHT', 1000, [18, 360], [0, 536]), flat('BOTTOM', [0, 1000], 0, [0, 536]), flat('TOP', [18, 982], 342, [0, 536])],
    });
    expect(c.issues.map((i) => i.code)).toEqual([]);
    expect(holesOf(c, 'SIDE', 'LEFT')).toEqual(all(at('-Y', 4.5, 33, 9, 18, F), at('-X', 8, THROUGH, 0, 351, F)));
    expect(holesOf(c, 'BOTTOM')).toEqual(all(at('-Y', 8, THROUGH, [9, 991], 0, F)));
    expect(holesOf(c, 'TOP')).toEqual(all(at('-X', 4.5, 33, 18, 351, F), at('+X', 4.5, 33, 982, 351, F)));
  });
});

describe('corp ingust 1300 × 194 × 200, vazut din trei parti, cu despartitor si traversa de perete', () => {
  const F = [50, 144];
  const c = drill({
    W: 1300, H: 200, D: 194, hung: true, joints: 16, seen: { left: true, right: true, top: true },
    boards: [
      side('LEFT', 1300, [0, 182], [0, 194]), side('RIGHT', 1300, [0, 182], [0, 194]), flat('BOTTOM', [18, 1282], 0, [0, 194]), flat('TOP', [0, 1300], 182, [0, 194]),
      { kind: 'DIVIDER', x: [641, 659], y: [18, 182], f: [0, 176] }, { kind: 'RAIL', x: [18, 1282], y: [102, 182], f: [176, 194], position: 'BACK' },
    ],
  });
  const marks = (face: AxisDir, x: number) => at(face, 5, 1, x, [107, 137, 147, 177], 185);
  it('nimic nu iese pe fetele vazute', () => {
    expect(c.errors).toEqual([]);
    expect(c.issues.map((i) => i.code)).toEqual([]);
    const outside = c.a.boards.filter((b) => b.kind === 'SIDE' || b.kind === 'TOP').flatMap((b) => b.ops).filter((o) => o.kind === 'HOLE' && o.through);
    expect(outside).toEqual([]);
  });
  it('lateralele: fundul, traversa si placa de sus', () => {
    expect(holesOf(c, 'SIDE', 'LEFT')).toEqual(all(cups('+X', 18, 17.5, 9, F), at('+X', 25, 12.6, 18, [122, 162], 176.5), marks('+X', 18), at('+Y', 5, 33, 9, 182, F)));
    expect(holesOf(c, 'SIDE', 'RIGHT')).toEqual(all(cups('-X', 1282, 17.5, 9, F), at('-X', 25, 12.6, 1282, [122, 162], 176.5), marks('-X', 1282), at('+Y', 5, 33, 1291, 182, F)));
    expect(holesOf(c, 'RAIL')).toEqual(all(at('-X', 5, 33, 18, [122, 162], 185), at('+X', 5, 33, 1282, [122, 162], 185)));
  });
  it('placa de sus: carcasele pe fata de jos, spre mijlocul corpului; despartitorul mai scurt tine cotele corpului', () => {
    expect(holesOf(c, 'TOP')).toEqual(all(at('-Y', 25, 12.6, [17.5, 658.5, 1282.5], 182, F), at('-Y', 5, 1, [9, 650, 1291], 182, [35, 65, 129, 159])));
    expect(holesOf(c, 'DIVIDER')).toEqual(all(at('+Y', 5, 33, 650, 182, F), at('-Y', 4.5, 33, 650, 18, F)));
    expect(holesOf(c, 'BOTTOM')).toEqual(all(at('-Y', 8, THROUGH, 650, 0, F), at('-X', 5, 33, 18, 9, F), at('+X', 5, 33, 1282, 9, F)));
  });
});

/* sertarul pe glisiera ascunsa de 350: laterale 350 × 111, fundul intre ele, fata interioara si spatele pe fund */
const drawerBox = (drawer: number, x0: number, x1: number, y: number, h: number, L: number): Placed[] => [
  { kind: 'BOX_SIDE', position: 'LEFT', x: [x0, x0 + 18], y: [y, y + h], f: [0, L], drawer }, { kind: 'BOX_SIDE', position: 'RIGHT', x: [x1 - 18, x1], y: [y, y + h], f: [0, L], drawer },
  { kind: 'BOX_FRONT', position: 'FRONT', x: [x0 + 18, x1 - 18], y: [y + 29, y + h - 1], f: [0, 18], drawer }, { kind: 'BOX_BACK', position: 'BACK', x: [x0 + 18, x1 - 18], y: [y + 29, y + h - 1], f: [L - 18, L], drawer },
  { kind: 'BOX_BOTTOM', x: [x0 + 18, x1 - 18], y: [y + 11, y + 29], f: [1, L], drawer },
];
describe('corp jos 700 × 375 × 200 cu un sertar pe glisiera ascunsa, laterala din dreapta pana la podea', () => {
  const F = [50, 325];
  const c = drill({
    W: 700, H: 200, D: 375, hung: true, joints: 8, seen: { right: true, top: true },
    drawers: [{ index: 0, column: 0, y0: 0, y1: 200, innerX0: 18, innerX1: 682, system: 'BALL_SLIDE' }],
    boards: [
      side('RIGHT', 700, [-250, 182], [0, 375]), side('LEFT', 700, [18, 182], [0, 375]), flat('BOTTOM', [0, 682], 0, [0, 375]), flat('TOP', [0, 700], 182, [0, 375]),
      { kind: 'DRAWER_FRONT', x: [1.5, 698.5], y: [1.5, 198.5], f: [-22, -4], drawer: 0 }, ...drawerBox(0, 24.5, 675.5, 44, 111, 350),
    ],
  }, { ...ANSWERED, joinery: { ...ANSWERED.joinery, dowelFaceDepthMm: 14, dowelEdgeDepthMm: 17 } });
  it('fara avertizari', () => { expect(c.errors).toEqual([]); expect(c.issues.map((i) => i.code)).toEqual([]); });
  it('laterale: glisiera la 46 peste fund; fundul prins in carcasa, placa de sus cu suruburi din laterale', () => {
    expect(holesOf(c, 'SIDE', 'LEFT')).toEqual(all(at('-Y', 4.5, 33, 9, 18, F), at('+Y', 5, 33, 9, 182, F), at('+X', 5, 13, 18, 64, [37, 69, 165, 261])));
    expect(holesOf(c, 'SIDE', 'RIGHT')).toEqual(all(cups('-X', 682, 17.5, 9, F), at('+Y', 5, 33, 691, 182, F), at('-X', 5, 13, 682, 64, [37, 69, 165, 261])));
    expect(holesOf(c, 'TOP')).toEqual(all(at('-Y', 25, 12.6, [17.5, 682.5], 182, F), at('-Y', 5, 1, [9, 691], 182, [35, 65, 310, 340])));
  });
  it('lateralele cutiei, in oglinda: diblurile la 60, Minifixul la 80 de capetele fundului; fata si spatele la mijlocul lor', () => {
    const inner = (face: AxisDir, x: number) => all(at(face, 8, 14, x, 64, [61, 290]), at(face, 8, 12.5, x, 64, [81, 270]), at(face, 8, 12.5, x, 114, [9, 341]));
    expect(holesOf(c, 'BOX_SIDE', 'LEFT')).toEqual(inner('+X', 42.5));
    expect(holesOf(c, 'BOX_SIDE', 'RIGHT')).toEqual(inner('-X', 657.5));
  });
  it('fundul cutiei: canale si dibluri in capete, locasurile pe fata de jos, suruburile spre fata si spate, carligul in cantul din spate', () => {
    expect(holesOf(c, 'BOX_BOTTOM')).toEqual(all(
      at('-X', 8, 17, 42.5, 64, [61, 290]), at('+X', 8, 17, 657.5, 64, [61, 290]), at('-X', 8, 33, 42.5, 64, [81, 270]), at('+X', 8, 33, 657.5, 64, [81, 270]),
      at('-Y', 15, 13, [76.5, 623.5], 55, [81, 270]), at('-Y', 8, THROUGH, [122.5, 577.5], 55, [9, 341]), at('-Z', 5, 10, [49.5, 650.5], 66, 350),
    ));
  });
  it('fata interioara si spatele: locasurile pe dinafara cutiei', () => {
    const end = (face: AxisDir, f: number, middle: number) => all(at('-X', 8, 33, 42.5, 114, middle), at('+X', 8, 33, 657.5, 114, middle), at(face, 15, 13, [76.5, 623.5], 114, f), at('-Y', 4.5, 33, [122.5, 577.5], 73, middle));
    expect(holesOf(c, 'BOX_FRONT')).toEqual(end('+Z', 0, 9));
    expect(holesOf(c, 'BOX_BACK')).toEqual(end('-Z', 350, 341));
  });
  it('feronerie: imbinarile cutiei se misca odata cu sertarul si nu se numara la cele platite', () => {
    const box = c.hardware.filter((h) => h.drawer === 0 && h.kind !== 'RUNNER');
    const count = (kind: string) => box.filter((h) => h.kind === kind).length;
    expect([count('CAM'), count('CAM_BOLT'), count('DOWEL'), count('CONFIRMAT')]).toEqual([8, 8, 4, 4]);
    expect(c.hardware.filter((h) => h.kind === 'RUNNER').map((h) => [h.drilled, h.size])).toEqual([[true, 350], [true, 350]]);
  });
});

/* o cutie simpla: fundul sub laterale, placa de sus intre ele */
const box = (W: number, H: number, D: number, more: Placed[] = [], rest: Partial<Cabinet> = {}): Cabinet => ({
  W, H, D, hung: true, joints: 8, ...rest,
  boards: [side('LEFT', W, [18, H], [0, D]), side('RIGHT', W, [18, H], [0, D]), flat('BOTTOM', [0, W], 0, [0, D]), flat('TOP', [18, W - 18], H - 18, [0, D]), ...more],
});
const codes = (c: Drilled): string[] => c.issues.map((i) => i.code);
const joint = (op: HoleOp): boolean => ['CONFIRMAT_FACE', 'CONFIRMAT_EDGE', 'CAM_BOLT_FACE', 'SEEN_CUP', 'SEEN_SCREW', 'RAFIX_BOLT', 'RAFIX_HOUSING'].includes(op.purpose);

describe('locul imbinarilor', () => {
  it('prima la 50 de fata, ultima la 50 de spate, cel mult 450 intre ele', () => {
    for (const [D, F] of [[320, [50, 270]], [530, [50, 480]], [550, [50, 500]], [560, [50, 280, 510]], [600, [50, 300, 550]]] as [number, number[]][]) {
      const c = drill(box(600, 720, D, [], { joints: 4 * F.length }));
      expect(c.issues, `D ${D}`).toEqual([]);
      expect(holesOf(c, 'SIDE', 'LEFT'), `D ${D}`).toEqual(all(at('-Y', 4.5, 33, 9, 18, F), at('-X', 8, THROUGH, 0, 711, F)));
    }
  });
  it('cotele firmei: alta distanta de margini si alt pas, pana la limita lor', () => {
    const c = drill(box(600, 720, 600, [], { joints: 20 }), { ...ANSWERED, construction: { joints: { endMm: 30, maxStepMm: 150 } } });
    expect(c.issues).toEqual([]);
    expect(holesOf(c, 'BOTTOM')).toEqual(all(at('-Y', 8, THROUGH, [9, 591], 0, [30, 165, 300, 435, 570])));
  });
  it('polita fixa retrasa si despartitorul tin cotele corpului, nu pe ale lor', () => {
    const c = drill(box(1000, 1200, 530, [{ kind: 'DIVIDER', x: [491, 509], y: [18, 1182], f: [0, 530] }, flat('FIXED_SHELF', [18, 491], 600, [30, 530])], { joints: 16 }));
    expect(c.issues).toEqual([]);
    expect(holesOf(c, 'FIXED_SHELF')).toEqual(all(at('-Y', 20, 15, [27.5, 481.5], 600, [50, 480])));
    expect(holesOf(c, 'DIVIDER', undefined, joint)).toEqual(all(at('-Y', 4.5, 33, 500, 18, [50, 480]), at('+Y', 4.5, 33, 500, 1182, [50, 480]), at('-X', 5, 13, 491, 609.5, [50, 480])));
  });
  it('despartitorul de sub traverse: pe fiecare traversa cota care cade pe ea', () => {
    const c = drill({
      W: 1100, H: 750, D: 530, joints: 16, hung: true,
      boards: [
        side('LEFT', 1100, [18, 750], [0, 530]), side('RIGHT', 1100, [18, 750], [0, 530]), flat('BOTTOM', [0, 1100], 0, [0, 530]),
        { ...flat('RAIL', [18, 1082], 732, [0, 80]), position: 'FRONT' }, { ...flat('RAIL', [18, 1082], 732, [450, 530]), position: 'BACK' }, { kind: 'DIVIDER', x: [541, 559], y: [18, 732], f: [0, 530] },
      ],
    });
    expect(c.issues).toEqual([]);
    expect(holesOf(c, 'DIVIDER')).toEqual(all(at('-Y', 4.5, 33, 550, 18, [50, 480]), at('+Y', 4.5, 33, 550, 732, [50, 480])));
    expect(holesOf(c, 'RAIL', 'FRONT', (o) => o.purpose === 'CONFIRMAT_FACE')).toEqual(at('+Y', 8, THROUGH, 550, 750, 50));
  });
  it('placa mai scurta decat corpul: cota care nu cade pe ea se ia de la marginea ei si se spune', () => {
    const c = drill(box(1000, 2200, 560, [{ kind: 'DIVIDER', x: [491, 509], y: [18, 2182], f: [50, 560] }], { joints: 18 }));
    expect(c.errors).toEqual([]);
    expect(c.issues.map((i) => i.message)).toEqual(['Îmbinările piesei „DIVIDER 4” nu pot sta chiar la cotele cerute (50 / 280 / 510 mm): aici sunt la 100 / 280 / 510 mm.']);
    expect(holesOf(c, 'DIVIDER')).toEqual(all(at('-Y', 4.5, 33, 500, 18, [100, 280, 510]), at('+Y', 4.5, 33, 500, 2182, [100, 280, 510])));
  });
  it('doua polite fixe la aceeasi inaltime, de o parte si de alta a despartitorului: a doua se muta si se spune', () => {
    const c = drill(box(1000, 1200, 530, [{ kind: 'DIVIDER', x: [491, 509], y: [18, 1182], f: [0, 530] }, flat('FIXED_SHELF', [18, 491], 600, [2, 530]), flat('FIXED_SHELF', [509, 982], 600, [2, 530])], { joints: 20 }));
    expect(c.errors).toEqual([]);
    expect(codes(c)).toEqual(['JOINT_MOVED']);
    expect(holesOf(c, 'DIVIDER', undefined, (o) => o.purpose === 'RAFIX_BOLT')).toEqual(all(at('-X', 5, 13, 491, 609.5, [50, 480]), at('+X', 5, 13, 509, 609.5, [82, 448])));
  });
  it('asezarea pe grila de 32 aleasa de firma ramane cea dinainte, cu surubul de jos in sus', () => {
    const c = drill(box(600, 720, 560), { ...ANSWERED, joinery: { ...ANSWERED.joinery, grid: 'SNAP32', system: 'ECCENTRIC' } });
    expect(c.errors).toEqual([]);
    expect(holesOf(c, 'SIDE', 'LEFT', (o) => o.purpose === 'CAM_BOLT_FACE')).toEqual(all(at('+X', 5, 13, 18, 711, [50, 498])));
    const euro = drill(box(600, 720, 560), { ...ANSWERED, joinery: { ...ANSWERED.joinery, grid: 'SYMMETRIC' } });
    expect(euro.issues).toEqual([]);
    expect(holesOf(euro, 'BOTTOM')).toEqual(all(at('-Y', 8, THROUGH, [9, 591], 0, [50, 510])));
  });
  it('excentricul ales de firma: tot la cotele firmei, fara nimic strapuns', () => {
    const c = drill(box(600, 720, 530), { ...ANSWERED, construction: { joints: { screw: 'CAM' } } });
    expect(c.issues).toEqual([]);
    expect(holesOf(c, 'SIDE', 'LEFT', (o) => o.purpose === 'CAM_BOLT_FACE')).toEqual(all(at('+X', 5, 13, 18, 711, [50, 480])));
    expect(holesOf(c, 'BOTTOM')).toEqual(all(at('+Y', 5, 13, [9, 591], 18, [50, 480])));
    expect(c.a.boards.flatMap((b) => b.ops).filter((o) => o.kind === 'HOLE' && o.through)).toEqual([]);
  });
  it('cu dibluri langa fiecare imbinare suruburile raman la locul lor', () => {
    const c = drill(BASE, { ...ANSWERED, joinery: { ...ANSWERED.joinery, dowels: 'ALL' } });
    expect(c.errors).toEqual([]);
    expect(holesOf(c, 'SIDE', 'LEFT', joint)).toEqual(all(at('-Y', 4.5, 33, 9, 18, [50, 480]), at('-X', 8, THROUGH, 0, 741, [20, 60, 470, 510])));
    expect(holesOf(c, 'SIDE', 'LEFT', (o) => o.purpose === 'DOWEL_EDGE')).toEqual(all(at('-Y', 8, 20, 9, 18, [82, 448])));
  });
});

describe('cat timp firma nu a ales prinderea de pe laturile vazute', () => {
  const c = drill(box(800, 720, 530, [], { seen: { left: true, right: true } }), {});
  it('surubul ramane, cu capul acoperit, si se spune o singura data', () => {
    expect(c.errors).toEqual([]);
    expect(codes(c)).toEqual(['SEEN_JOINT_OPEN']);
    expect(holesOf(c, 'SIDE', 'LEFT')).toEqual(all(at('-Y', 4.5, 33, 9, 18, [50, 480]), at('-X', 8, THROUGH, 0, 711, [50, 480])));
  });
  it('placa de sus vazuta nu e strapunsa: excentric pe dedesubt', () => {
    const top = drill({
      W: 800, H: 820, D: 450, hung: true, joints: 8, seen: { top: true },
      boards: [side('LEFT', 800, [18, 802], [0, 450]), side('RIGHT', 800, [18, 802], [0, 450]), flat('BOTTOM', [0, 800], 0, [0, 450]), flat('TOP', [0, 800], 802, [0, 450])],
    }, {});
    expect(top.errors).toEqual([]);
    expect(codes(top)).toEqual(['SEEN_JOINT_OPEN']);
    expect(holesOf(top, 'TOP')).toEqual(all(at('-Y', 5, 13, [9, 791], 802, [50, 400])));
  });
});

describe('polite, manere, picioare', () => {
  it('polita taiata mai ingusta decat golul are tot patru suporti', () => {
    const c = drill(box(600, 720, 530, [flat('SHELF', [21, 579], 366, [2, 530])]), { ...ANSWERED, construction: { shelves: { sideMm: 3 } } });
    expect(c.issues).toEqual([]);
    expect(holesOf(c, 'SIDE', 'RIGHT', (o) => o.purpose === 'SHELF_PIN')).toEqual(all(at('-X', 5, 13, 582, PINS, [50, 480])));
  });
  it('polita retrasa mult: randul din fata intra sub ea si se spune', () => {
    const c = drill(box(600, 720, 530, [flat('SHELF', [18, 582], 366, [40, 530])]), { ...ANSWERED, construction: { shelves: { frontMm: 40 } } });
    expect(c.issues.map((i) => i.message)).toEqual(['Rândul din față al suporților de poliță nu poate sta chiar la cota cerută: aici e la 82 mm de muchia din față a lateralelor.']);
    expect(holesOf(c, 'SIDE', 'LEFT', (o) => o.purpose === 'SHELF_PIN')).toEqual(all(at('+X', 5, 13, 18, PINS, [82, 480])));
  });
  it('manerul usii inalte: mijlocul la 1000 de podea; al usii joase, la capatul ei', () => {
    const bar: Section = { ...ANSWERED, handles: { holes: 'BAR', spacingMm: 160 } };
    const door = (H: number, plinth: number): Cabinet => ({ ...box(600, H, 560, [{ kind: 'DOOR', x: [1.5, 598.5], y: [1.5, H - 1.5], f: [-21, -3], door: 0, hinge: 'LEFT' }], { joints: 12 }), hung: false, plinth, handles: 1 });
    expect(holesOf(drill(door(2200, 80), bar), 'DOOR', undefined, (o) => o.purpose === 'HANDLE')).toEqual(all(at('-Z', 5, THROUGH, 558.5, [840, 1000], -3)));
    expect(holesOf(drill(door(720, 120), bar), 'DOOR', undefined, (o) => o.purpose === 'HANDLE')).toEqual(all(at('-Z', 5, THROUGH, 558.5, [518.5, 678.5], -3)));
  });
  it('opt picioare la doua despartitoare: cate doua sub fiecare', () => {
    const wall = (x: number): Placed => ({ kind: 'DIVIDER', x: [x - 9, x + 9], y: [18, 732], f: [0, 530] });
    const c = drill({ ...box(1500, 750, 530, [wall(400), wall(900), { kind: 'PLINTH', x: [0, 1500], y: [-120, -2], f: [70, 88] }], { joints: 16 }), hung: false, plinth: 120, legs: 8 });
    expect(c.issues).toEqual([]);
    expect(holesOf(c, 'BOTTOM', undefined, (o) => o.purpose === 'LEG')).toEqual(all(at('-Y', 10, 12, [36, 100, 368, 432, 868, 932, 1400, 1464], 0, [98, 162, 418, 482])));
  });
  it('plinta retrasa altfel: picioarele o urmeaza', () => {
    const c = drill({ ...BASE, boards: BASE.boards.map((b) => (b.kind === 'PLINTH' ? { ...b, f: [40, 58] as Span } : b)) }, { ...ANSWERED, construction: { plinth: { setbackKitchenMm: 40 } } });
    expect(c.issues).toEqual([]);
    expect(holesOf(c, 'BOTTOM', undefined, (o) => o.purpose === 'LEG')).toEqual(all(at('-Y', 10, 12, [36, 100, 500, 564], 0, [68, 132, 418, 482])));
  });
});

describe('usa inalta si polita fixa', () => {
  it('balamaua din dreptul politei fixe se muta, cu cupa si placuta impreuna; polita ramane', () => {
    const door: Placed = { kind: 'DOOR', x: [1.5, 598.5], y: [1.5, 2198.5], f: [-21, -3], door: 0, hinge: 'LEFT' };
    const with_ = (shelf: Placed[]) => drill(box(600, 2200, 560, [door, ...shelf], { joints: shelf.length ? 18 : 12 }));
    const cups = (c: Drilled) => c.hardware.filter((h) => h.kind === 'HINGE').map((h) => h.position[1]), plates = (c: Drilled) => c.hardware.filter((h) => h.kind === 'HINGE_PLATE').map((h) => h.position[1]);
    const free = with_([]), crossed = with_([flat('FIXED_SHELF', [18, 582], 1090, [2, 560])]);
    expect([free.issues, crossed.issues]).toEqual([[], []]);
    /* la distante egale; cea din mijloc sare peste polita de la 1090..1108 */
    expect(cups(free)).toEqual([101.5, 600.75, 1100, 1599.25, 2098.5]);
    expect(cups(crossed)).toEqual([101.5, 600.75, 1164, 1599.25, 2098.5]);
    expect(plates(crossed)).toEqual(cups(crossed));
    expect(holesOf(crossed, 'FIXED_SHELF')).toEqual(all(at('-Y', 20, 15, [27.5, 572.5], 1090, [50, 280, 510])));
    expect(holesOf(crossed, 'SIDE', 'LEFT', (o) => o.purpose === 'RAFIX_BOLT')).toEqual(all(at('+X', 5, 13, 18, 1099.5, [50, 280, 510])));
  });
});

describe('placi de 16', () => {
  it('prinderile urmeaza grosimea, iar gaura din cant ramane cat poate masina firmei', () => {
    const c = drill({
      W: 600, H: 900, D: 530, hung: true, joints: 12, seen: { left: true },
      boards: [
        { kind: 'SIDE', position: 'LEFT', x: [0, 16], y: [16, 900], f: [0, 530] }, { kind: 'SIDE', position: 'RIGHT', x: [584, 600], y: [16, 900], f: [0, 530] },
        { kind: 'BOTTOM', x: [0, 600], y: [0, 16], f: [0, 530] }, { kind: 'TOP', x: [16, 584], y: [884, 900], f: [0, 530] }, { kind: 'FIXED_SHELF', x: [16, 584], y: [400, 416], f: [2, 530] },
      ],
    });
    /* singurul lucru care nu mai iese ca in raspunsuri */
    expect(c.issues.map((i) => [i.code, i.params])).toEqual([['HOLE_DEPTH_CUT', { t: 16, hole: 'locaș Rafix', made: 13, asked: 15 }]]);
    expect(holesOf(c, 'SIDE', 'LEFT')).toEqual(all(at('-Y', 4.5, 33, 8, 16, [50, 480]), at('+X', 25, 12.6, 16, 883.5, [50, 480]), at('+X', 5, 1, 16, 892, [35, 65, 465, 495]), at('+X', 5, 13, 16, 409.5, [50, 480])));
    expect(holesOf(c, 'BOTTOM')).toEqual(all(at('-Y', 8, THROUGH, [8, 592], 0, [50, 480])));
    expect(holesOf(c, 'FIXED_SHELF')).toEqual(all(at('-Y', 20, 13, [25.5, 574.5], 400, [50, 480])));
  });
});

describe('cutia pe glisiere ascunse, cu alte raspunsuri', () => {
  const cabinet: Cabinet = {
    ...box(700, 250, 375, [{ kind: 'DRAWER_FRONT', x: [1.5, 698.5], y: [1.5, 248.5], f: [-21, -3], drawer: 0 }, ...drawerBox(0, 24.5, 675.5, 44, 111, 350)]),
    drawers: [{ index: 0, column: 0, y0: 0, y1: 250, innerX0: 18, innerX1: 682, system: 'BALL_SLIDE' }],
  };
  const holes = (c: Drilled, purpose: HoleOp['purpose']): number => c.a.boards.flatMap((b) => b.ops).filter((o) => o.kind === 'HOLE' && o.purpose === purpose).length;
  it('glisiera nealeasa: cutia se prinde, glisiera ramane dupa sablon', () => {
    const c = drill(cabinet, { joinery: { boxJoint: 'MINIFIX' } });
    expect(c.errors).toEqual([]);
    expect(codes(c)).toEqual(['RUNNER_TEMPLATE']);
    expect([holes(c, 'RUNNER'), holes(c, 'CAM'), holes(c, 'CONFIRMAT_EDGE') - 8]).toEqual([0, 8, 4]);
  });
  it('fara raspuns la prinderea cutiei: placi negaurite, cu o nota', () => {
    const c = drill(cabinet, { runners: { ball: 'MATRIX_UM_A30' } });
    expect(c.errors).toEqual([]);
    expect(codes(c)).toEqual(['DRAWER_BOX_JOINT']);
    expect([holes(c, 'RUNNER'), holes(c, 'CAM')]).toEqual([10, 0]);
  });
  it('cutia prinsa doar cu eurosuruburi sau doar cu dibluri', () => {
    const euro = drill(cabinet, { joinery: { boxJoint: 'CONFIRMAT' } }), dowels = drill(cabinet, { joinery: { boxJoint: 'DOWEL' } });
    expect([euro.errors, dowels.errors]).toEqual([[], []]);
    expect([holes(euro, 'CAM'), holes(euro, 'DOWEL_FACE'), holes(euro, 'CONFIRMAT_FACE') - 8]).toEqual([0, 0, 16]);
    expect([holes(dowels, 'CAM'), holes(dowels, 'DOWEL_FACE'), holes(dowels, 'CONFIRMAT_FACE') - 8]).toEqual([0, 16, 0]);
  });
  it('alta glisiera decat cea pentru care e facuta cutia: fara gauri, cu o singura avertizare', () => {
    const c = drill(cabinet, { ...ANSWERED, runners: { ball: 'TANDEM_560H' } });
    expect(holes(c, 'RUNNER')).toBe(0);
    expect(codes(c).filter((x) => /^RUNNER/.test(x))).toEqual(['RUNNER_OTHER_BOX']);
  });
  it('lungimile glisierei: gaurile din fisa producatorului', () => {
    for (const [L, F] of [[300, [37, 69, 165, 261]], [450, [37, 69, 165, 261]], [500, [37, 69, 165, 325]], [550, [37, 69, 165, 261, 357]]] as [number, number[]][]) {
      const c = drill({ ...cabinet, D: 600, joints: 12, boards: [...box(700, 250, 600).boards, ...drawerBox(0, 24.5, 675.5, 44, 111, L)] });
      expect(c.issues, `L ${L}`).toEqual([]);
      expect(holesOf(c, 'SIDE', 'LEFT', (o) => o.purpose === 'RUNNER'), `L ${L}`).toEqual(all(at('+X', 5, 13, 18, 64, F)));
    }
  });
});

describe('verificarea programului', () => {
  const rules = (section: Section) => resolveProductionRules(section, { construction: resolveConstruction(section.construction) });
  /* acelasi corp, cu o gaura stricata dupa ce a fost pusa */
  const broken = (c: Cabinet, purpose: HoleOp['purpose'], spoil: (op: HoleOp) => void): string[] => {
    const d = drill(c), op = d.a.boards.flatMap((b) => b.ops).find((o): o is HoleOp => o.kind === 'HOLE' && o.purpose === purpose);
    expect(op, purpose).toBeDefined();
    expect(d.errors).toEqual([]);
    spoil(op!);
    return [...new Set(validateCabinet(d.a, rules(ANSWERED), { nrConectori: c.joints } as unknown as EngineResult, d.hardware).map((i) => `${i.severity} ${i.code}`))];
  };
  const seen = box(600, 900, 530, [flat('FIXED_SHELF', [18, 582], 400, [2, 530])], { seen: { left: true }, joints: 12 });
  it('carcasa, surubul, semnul, locasul si boltul mutate cu 1 mm opresc piesele', () => {
    for (const purpose of ['SEEN_CUP', 'SEEN_SCREW', 'MARK', 'RAFIX_HOUSING', 'RAFIX_BOLT', 'CONFIRMAT_FACE', 'CONFIRMAT_EDGE'] as const) expect(broken(seen, purpose, (o) => { o.p += 1.5; }), purpose).toContain('ERROR JOINT_BROKEN');
  });
  it('locasul are voie peste capatul politei doar cand e deschis, si doar acolo', () => {
    expect(broken(seen, 'RAFIX_HOUSING', (o) => { delete o.open; })).toEqual(['ERROR HOLE_OUTSIDE']);
    expect(broken(seen, 'RAFIX_HOUSING', (o) => { o.q = 5; })).toContain('ERROR HOLE_OUTSIDE');
    expect(broken(seen, 'SEEN_CUP', (o) => { o.open = true; o.p = 5; })).toContain('ERROR HOLE_OUTSIDE');
  });
  it('randul glisierei care nu mai e in dreptul cutiei', () => {
    const c: Cabinet = {
      ...box(700, 250, 375, drawerBox(0, 24.5, 675.5, 44, 111, 350)), drawers: [{ index: 0, column: 0, y0: 0, y1: 250, innerX0: 18, innerX1: 682, system: 'BALL_SLIDE' }],
    };
    expect(broken(c, 'RUNNER', (o) => { o.p += 32; })).toEqual(['ERROR JOINT_BROKEN']);
  });
  it('numarul din oferta: prinderile noi se numara, cate una de fiecare', () => {
    const d = drill({ ...seen, joints: 11 });
    expect(d.issues.filter((i) => i.code === 'CONNECTORS_DIFFER').map((i) => i.params)).toEqual([{ billed: 11, drilled: 12 }]);
  });
  it('o versiune inghetata fara campurile noi ia valorile de pornire', () => {
    const c = resolveConstruction(), old = resolveProductionRules({ joinery: { seen: 'CUP25', fixedShelf: 'RAFIX20' } }, { construction: c, frozen: true });
    expect(old.joinery.seenDepthMm).toBeUndefined();
    const boards = place(seen), a = { construction: c, seen: { left: true, right: false, top: false }, W: 600, H: 900, D: 530, G: 18, plinth: 0, mountMm: 1400, shape: 'standard', suspended: true, boards, drawers: [], doors: [], rails: [], niche: null, motions: [], issues: [], support: 'FULL' } as unknown as CabinetAssembly;
    const r = { optiuni: {}, imbinare: 'confirmat', nrConectori: 12 } as unknown as EngineResult, made = applyJoinery(a, old, r);
    expect([...made.issues, ...validateCabinet(a, old, r, made.hardware)]).toEqual([]);
    const sizes = (purpose: string) => [...new Set(boards.flatMap((b) => b.ops).filter((o): o is HoleOp => o.kind === 'HOLE' && o.purpose === purpose).map((o) => `${o.d}x${o.depth}`))];
    expect([sizes('SEEN_CUP'), sizes('SEEN_SCREW'), sizes('RAFIX_HOUSING')]).toEqual([['25x12.6'], ['5x33'], ['20x15']]);
  });
});
