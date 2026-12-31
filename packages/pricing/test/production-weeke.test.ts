/* Profilul WEEKE al programelor MPR, limitele masinii si numele programelor (docs/23 §11). Textul e citit inapoi cu un cititor scris dupa
   descrierea formatului (sistemele 00…03, LS / LSL, XP / XM / YP / YM, 131 = de dedesubt), nu dupa program; gaurile citite sunt duse in corp
   si comparate cu ce cere piesa si cu patru corpuri socotite separat de cod. Forma textului e cea a unor programe adevarate de pe o masina cu
   sase fete, comparate in afara depozitului (docs/23 §11); piesele de aici sunt inventate. Niciun fisier de aici nu a rulat pe o masina. */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as tipuri from '../src/legacy/tipuri-corpuri.js';
import { CNC_FORMATS, cncFile, formatStops, machineStops, programBarcode, programFileName, programProblems, type CncOptions } from '../src/production/export/cnc';
import { partDrawingSvg } from '../src/production/export/drawing';
import { mprProgram } from '../src/production/export/mpr';
import { START_MACHINE_RULES, type MachineRules } from '../src/production/export-rules';
import { buildProduction, productionResult } from '../src/production/model';
import { faceSides, firstPlacement, programsFor, type CncProgram, type SideDrill, type TableEdge } from '../src/production/programs';
import { resolveProductionRules, SUGGESTED_PRODUCTION_RULES, type ProductionRules, type ProductionRulesInput } from '../src/production/rules';
import type { AxisDir, EdgeId, ProductionPart, ProductionResult, Vec3 } from '../src/production/types';
import { blockedParts } from '../src/production/validate';
import { constructionOfSections } from '../src/v2/construction';
import { ownCabinet } from '../src/v2/own-cabinet';
import { AZI, aplicaVarianta, clona, corpDin } from './harness.mjs';
import { ANSWERS, ONE_PASS, TURNED, chest, ownBody, zones } from './own-bodies';
import { catalog, ownProject, ownResolved } from './own-construction';
import { corp, sampleOffer } from './production-fixtures';

type AnyRec = Record<string, any>;
const META = { partName: 'Placă de probă', material: 'PAL', quantity: 1 };
const WEEKE = { mpr: { dialect: 'WEEKE', throughMm: 2 } } as const satisfies CncOptions;
const WEEKE_RULES = { machine: { dialect: 'WEEKE' } } as const;
const BRANDS = { ...clona(SUGGESTED_PRODUCTION_RULES), runners: { ball: 'MATRIX_UM_A30', diameterMm: 3, depthMm: 2 } } as AnyRec;

/* ------------------------------ cititorul ------------------------------ */
interface Bore { mouth: Vec3; dir: Vec3; d: number; depth: number; through: boolean }
interface ReadProgram { header: Record<string, string>; heads: string[]; size: Vec3; bores: Bore[]; sides: { KO: string | undefined; BM: string }[]; vertical: { id: string; BM: string | undefined }[] }
const plus = (a: Vec3, b: Vec3, k = 1): Vec3 => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]];

function readMpr(text: string): ReadProgram {
  if (!text.endsWith('\r\n!\r\n') || /[^\r]\n|\r[^\n]/.test(text) || /[^\x20-\x7e\r\n]/.test(text)) throw new Error('fisier stricat: capete de rand, sfarsit sau semne');
  /* intre operatii pot fi mai multe randuri goale; „[K” incepe lista sistemelor de coordonate, iar primul lor bloc vine fara rand gol */
  const blocks = text.slice(0, -5).replace(/\[K\r\n</g, '[K\r\n\r\n<').split(/(?:\r\n){2,}/).map((block) => {
    const [head, ...lines] = block.split('\r\n');
    return { head, keys: lines.map((line) => { const m = /^([A-Za-z_]\w*)=("?)([^"]*)\2$/.exec(line); if (!m) throw new Error(`rand necitit: ${line}`); return [m[1], m[3]] as const; }) };
  });
  /* variabilele piesei; o cota e un numar sau numele unei variabile */
  const known = new Map<string, number>();
  const value = (s: string): number => { const n = known.get(s) ?? Number(s); if (s === '' || !Number.isFinite(n)) throw new Error(`cota necitita: ${s}`); return n; };
  for (const [name, own] of blocks.find((b) => b.head === '[001')?.keys ?? []) if (name !== 'KM') known.set(name, value(own));
  const macros = blocks.filter((b) => b.head.startsWith('<')).map((b) => ({ id: b.head.slice(1, 4), v: Object.fromEntries(b.keys) as Record<string, string> }));
  const board = macros.find((m) => m.id === '100')?.v as Record<string, string>;
  const [L, B, D] = [value(board.LA), value(board.BR), value(board.DI)];
  /* sistemele fixe: unde e originea si incotro merg X si Y; Z = 0 pe masa, in sus */
  const systems: Record<string, { o: [number, number]; x: 1 | -1; y: 1 | -1 }> = { '00': { o: [0, 0], x: 1, y: 1 }, '01': { o: [L, 0], x: -1, y: 1 }, '02': { o: [L, B], x: -1, y: -1 }, '03': { o: [0, B], x: 1, y: -1 } };
  const operations = ['00', '100', '101', '102', '103', '109', '131'];
  for (const m of macros) if (!operations.includes(m.id.replace(/\D/g, ''))) throw new Error(`operatie necunoscuta: ${m.id}`);
  const bores = macros.filter((m) => m.id === '102' || m.id === '103' || m.id === '131').map(({ id, v }): Bore => {
    if (id !== '131' && v.AN !== '1') throw new Error('siruri de gauri: cititorul nu le stie');
    const s = systems[v.KO ?? '00'], x = s.o[0] + s.x * value(v.XA), y = s.o[1] + s.y * value(v.YA), d = value(v.DU), depth = value(v.TI);
    /* 131 = de dedesubt, in acelasi program */
    if (id === '131') {
      if (depth > D - 2) throw new Error(`gaura de dedesubt prea adanca: ${depth}`);
      return { mouth: [x, y, 0], dir: [0, 0, 1], d, depth, through: false };
    }
    if (id === '102') {
      const through = v.BM === 'LSL';
      if (!through && v.BM !== 'LS') throw new Error(`BM necunoscut: ${v.BM}`);
      if (through ? depth < D : depth > D - 2) throw new Error(`adancime nepotrivita cu ${v.BM}: ${depth}`);
      return { mouth: [x, y, D], dir: [0, 0, -1], d, depth: through ? D : depth, through };
    }
    const own = ({ XP: [1, 0], XM: [-1, 0], YP: [0, 1], YM: [0, -1] } as Record<string, [number, number]>)[v.BM], dir: Vec3 = [own[0] * s.x, own[1] * s.y, 0], mouth: Vec3 = [x, y, value(v.ZA)];
    /* gura e pe muchia prin care intra burghiul, iar burghiul merge spre placa */
    const from = dir[0] > 0 ? x : dir[0] < 0 ? L - x : dir[1] > 0 ? y : B - y;
    if (Math.abs(from) > 1e-6) throw new Error(`gaura din muchie nu porneste de pe muchie: ${v.BM} la ${x} × ${y}`);
    return { mouth, dir, d, depth, through: false };
  });
  return {
    header: Object.fromEntries(blocks[0].keys), heads: blocks.map((b) => b.head), size: [L, B, D], bores,
    sides: macros.filter((m) => m.id === '103').map(({ v }) => ({ KO: v.KO, BM: v.BM })), vertical: macros.filter((m) => m.id === '102' || m.id === '131').map(({ id, v }) => ({ id, BM: v.BM })),
  };
}

/* ------------------------------ de pe masa in corp ------------------------------ */
const AXIS: Record<AxisDir, Vec3> = { '+X': [1, 0, 0], '-X': [-1, 0, 0], '+Y': [0, 1, 0], '-Y': [0, -1, 0], '+Z': [0, 0, 1], '-Z': [0, 0, -1] };
const INWARD: Record<EdgeId, Vec3> = { W1: [1, 0, 0], W2: [-1, 0, 0], L1: [0, 1, 0], L2: [0, -1, 0] };
const turn = (axes: Vec3[], p: Vec3): Vec3 => plus(plus(plus([0, 0, 0], axes[0], p[0]), axes[1], p[1]), axes[2], p[2]);
interface Placed extends Bore { exit: Vec3; edge: boolean; board: number }
const placed = (part: ProductionPart, bores: (Bore & { edge: boolean })[]): Placed[] => part.frames.flatMap((f, board) => {
  const axes = [AXIS[f.u], AXIS[f.v], AXIS[f.n]], world = (p: Vec3) => plus(f.origin, turn(axes, p));
  return bores.map((b) => ({ ...b, board, mouth: world(b.mouth), exit: world(plus(b.mouth, b.dir, b.depth)), dir: turn(axes, b.dir) }));
});
const trimOf = (part: ProductionPart, e: EdgeId, cut: boolean): number => (cut ? part.trims?.[e] ?? (part.edges[e] === '2' ? 2 : 0) : 0);
/* masa → placa, doar din ce vede omul care o aseaza: ce fata e in sus si ce muchie e in stanga si jos */
function fromFile(part: ProductionPart, program: Pick<CncProgram, 'edges' | 'faceUp'>, file: ReadProgram, cut = false): Placed[] {
  const axes: Vec3[] = [INWARD[program.edges.LEFT], INWARD[program.edges.BOTTOM], program.faceUp === 'A' ? [0, 0, 1] : [0, 0, -1]];
  const low: Vec3 = [trimOf(part, 'W1', cut), trimOf(part, 'L1', cut), 0], high: Vec3 = [part.length - trimOf(part, 'W2', cut), part.width - trimOf(part, 'L2', cut), part.thickness];
  const corner = low.map((v, k) => (axes.some((x) => x[k] < 0) ? high[k] : v)) as Vec3;
  return placed(part, file.bores.map((b) => ({ ...b, mouth: plus(corner, turn(axes, b.mouth)), dir: turn(axes, b.dir), edge: b.dir[2] === 0 })));
}
/* ce cere piesa, dupa contractul din types.ts */
function fromPart(part: ProductionPart, cut = false): Placed[] {
  const { length: L, width: W, thickness: T } = part;
  return placed(part, part.ops.flatMap((o) => {
    if (o.kind !== 'HOLE') return [];
    const base = { d: o.d, depth: o.through ? T : o.depth, through: !!o.through, edge: false };
    if (o.face === 'A') return [{ ...base, mouth: [o.p, o.q, T] as Vec3, dir: [0, 0, -1] as Vec3 }];
    if (o.face === 'B') return [{ ...base, mouth: [o.p, o.q, 0] as Vec3, dir: [0, 0, 1] as Vec3 }];
    const dir = INWARD[o.face], band = trimOf(part, o.face, cut), mouth: Vec3 = o.face === 'L1' ? [o.p, 0, o.q] : o.face === 'L2' ? [o.p, W, o.q] : o.face === 'W1' ? [0, o.p, o.q] : [L, o.p, o.q];
    return [{ ...base, mouth: plus(mouth, dir, band), dir, depth: o.depth - band, edge: true }];
  }));
}
const r2 = (x: number): number => Math.round(x * 100) / 100 + 0;
const at = (p: Vec3): string => p.map(r2).join(',');
/* o gaura strapunsa e aceeasi din oricare parte ar fi data */
const keyOf = (b: Placed): string => `${b.board}|${b.through ? [at(b.mouth), at(b.exit)].sort().join('<>') : `${at(b.mouth)}>${at(b.exit)}`}|${b.d}`;
const keys = (list: Placed[]): string[] => list.map(keyOf).sort();
const filesOf = (part: ProductionPart, rules: ProductionRules, options: CncOptions): { program: CncProgram; file: ReadProgram; text: string }[] =>
  programsFor(part, rules.files).map((program) => { const text = cncFile('MPR', program, META, options).content; return { program, text, file: readMpr(text) }; });

/* ------------------------------ corpurile socotite separat ------------------------------ */
interface Golden { name: string; type: string; sizes: AnyRec; holes: Record<string, [number, number, number | null][]> }
const { cabinets } = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'own-rules-cabinets.json'), 'utf8')) as { cabinets: Golden[] };
const cabinet = (g: Golden): AnyRec => ({ ...(ownCabinet(corpDin(tipuri, g.type, { latime: g.sizes.latime }, catalog) as never, g.type, constructionOfSections({ production: {} } as never)) as AnyRec), ...g.sizes });
const wanted = (g: Golden): string[] => Object.entries(g.holes).flatMap(([name, list]) => list.map((p) => `${name.split(' ')[1]} ${p.map((n) => (n === null ? '' : r2(n))).join('/')}`)).sort();
/* gaurile citite din fisierele unui corp, in cotele setului de control: x de la stanga, y de la fata de jos a fundului, f de la fata */
function holesFromFiles(r: ProductionResult, options: CncOptions, expected: string[]): string[] {
  const c = r.model.cabinets[0], known = new Set(expected), cut = r.rules.files.programSize === 'CUT';
  return r.model.parts.flatMap((part) => filesOf(part, r.rules, options).flatMap(({ program, file }) => fromFile(part, program, file, cut).map((b) => {
    const spot = (p: Vec3) => `Ø${b.d}×${b.through ? 'T' : r2(b.depth)} ${[r2(p[0] + c.W / 2), r2(p[1] - c.plinth), part.kind === 'DOOR' ? '' : r2(c.D / 2 - p[2])].join('/')}`;
    return b.through && !known.has(spot(b.mouth)) ? spot(b.exit) : spot(b.mouth);
  }))).sort();
}

/* programele proiectului de proba si amprenta textului lor, facute cu mpr.ts dinaintea profilului */
const STANDARD_TEXT = [104, 'dabb55a9f1240955e952d6375823f1ccdfcbf67ce292d968b04d4efc1473532c'];
describe('programul WEEKE, textul', () => {
  const r = ownProject([cabinet(cabinets[0])], { ...BRANDS, ...WEEKE_RULES }), byCode = (code: string) => r.model.parts.find((p) => p.codeKey === code) as ProductionPart;
  /* randurile care se repeta la fiecare gaura */
  const tail = (kat: string, name: string, ko: string) => ['HP="0"', 'SP="0"', 'YVE="0"', 'WW=""', 'ASG="2"', `KAT="${kat}"`, `MNM="${name}"`, 'ORI=""', 'MX="0"', 'MY="0"', 'MZ="0"', 'MXF="1"', 'MYF="1"', 'MZF="1"', 'SYA="0"', 'SYV="0"', `KO="${ko}"`];
  const side = (x: string, y: string, bm: string, ko: string) => ['<103 \\BohrHoriz\\', 'MI="0"', `XA="${x}"`, `YA="${y}"`, 'ZA="9"', 'DU="4.5"', 'TI="33"', 'ANA="20"', `BM="${bm}"`, 'AN="1"', 'AB="32"', 'BM2="STD"', 'ZT="0"', 'RM="0"', 'VW="0"', ...tail('Horizontalbohren', 'Eurosurub 7 x 50, in muchie', ko), '', ''];
  const front = (l: string, w: string) => [
    '[H', 'VERSION="4.0 Alpha"', 'WW="6.0.18"', 'HP="1"', 'IN="0"', 'GX="1"', 'BFS="1"', 'GY="0"', 'GXY="0"', 'UP="0"', 'FM="1"', 'FW="200"', 'ZS="20"', 'HS="0"', 'OP="1"', 'MAT="WEEKE"', 'DN="STANDARD"', 'INCH="0"', 'VIEW="NOMIRROR"', 'ANZ="1"', 'BES="0"', 'ENT="0"',
    `_BSX=${l}`, `_BSY=${w}`, '_BSZ=18', '_FNX=0.000000', '_FNY=0.000000', '_RNX=0.000000', '_RNY=0.000000', '_RNZ=0.000000', `_RX=${l}`, `_RY=${w}`, '',
    '[001', `l="${l}"`, 'KM="length"', `w="${w}"`, 'KM="width"', 't="18"', 'KM="thickness"', '',
    '[K', '<00 \\Koordinatensystem\\', 'NR="A4"', 'XP="0"', 'XF="1.0"', 'YP="0"', 'YF="1.0"', 'ZP="0"', 'ZF="1.0"', 'D1="0"', 'KI="90"', 'D2="0"', 'MI="0"', '',
    '<100 \\WerkStck\\', 'LA="l"', 'BR="w"', 'DI="t"', 'FNX="0"', 'FNY="0"', 'AX="0"', 'AY="0"', '', '',
  ];
  it('traversa din fata, tot fisierul: capatul din stanga in sistemul 00, cel din dreapta in 01', () => {
    const [made, ...more] = filesOf(byCode('RAIL_FRONT'), r.rules, WEEKE);
    expect(more).toEqual([]);
    expect(made.text.split('\r\n')).toEqual([...front('564', '80'), ...side('0', '20', 'XP', '00'), ...side('0', '60', 'XP', '00'), ...side('0', '20', 'XP', '01'), ...side('0', '60', 'XP', '01'), '!', '']);
  });
  it('o placa cu gauri in toate partile: ordinea operatiilor, coltul fiecarei muchii, gaurile de dedesubt la sfarsit', () => {
    const hole = (edge: SideDrill['edge'], x: number, y: number): SideDrill => ({ edge, x, y, z: 9, d: 4.5, depth: 33, purpose: 'CONFIRMAT_EDGE' });
    const p = board({
      lx: 700, ly: 400, faceUp: 'A', drills: [{ ...DRILL, x: 60, y: 30, d: 10, depth: 11, purpose: 'LEG', below: true }, { ...DRILL, x: 100.25, y: 37, purpose: 'HINGE_PLATE' }, { ...DRILL, x: 9, y: 50, d: 8, depth: 18, through: true, purpose: 'CONFIRMAT_FACE' }],
      sideDrills: [hole('TOP', 90, 400), hole('RIGHT', 700, 70), hole('BOTTOM', 110, 0), hole('LEFT', 0, 80)],
    });
    const top = (x: string, y: string, bm: string, ti: string, du: string, name: string) => ['<102 \\BohrVert\\', `XA="${x}"`, `YA="${y}"`, `BM="${bm}"`, `TI="${ti}"`, `DU="${du}"`, 'AN="1"', 'MI="0"', 'S_="2"', 'AB="32"', 'WI="0"', 'ZT="0"', 'RM="0"', 'VW="0"', ...tail('Bohren vertikal', name, '00'), '', ''];
    expect(cncFile('MPR', p, META, WEEKE).content.split('\r\n')).toEqual([
      ...front('700', '400'), ...top('100.25', '37', 'LS', '13', '5', 'Placuta balamalei'), ...top('9', '50', 'LSL', '20', '8', 'Eurosurub 7 x 50, trecere'),
      ...side('0', '80', 'XP', '00'), ...side('110', '0', 'YP', '00'), ...side('0', '70', 'XP', '01'), ...side('90', '0', 'YP', '03'),
      '<131 \\UfluBohr\\', 'XA="60"', 'YA="30"', 'DU="10"', 'WI="90"', 'TI="11"', 'AB="32"', 'F_="STANDARD"', ...tail('BohrenUnten', 'Picior', '00'), '', '', '!', '',
    ]);
  });
  it('programul vede placa dinspre interior: gaurile de pe laterala se dau de sus, cu fata corpului jos si stanga in oglinda fata de dreapta', () => {
    const [left, right] = (['SIDE_LEFT', 'SIDE_RIGHT'] as const).map((code) => filesOf(byCode(code), r.rules, WEEKE)[0]);
    expect([left, right].map(({ program }) => [program.name, program.faceUp, program.sides, program.edges.BOTTOM])).toEqual([['PL_ST0101', 'A', 1, 'L1'], ['PL_DR0102', 'A', 1, 'L1']]);
    expect(left.text.match(/BM="LSL"\r\nTI="20"\r\nDU="8"/g)).toHaveLength(4);
    expect(left.text.match(/BM="LS"\r\nTI="13"\r\nDU="5"/g)).toHaveLength(14);
    expect(left.text + right.text).not.toMatch(/<131|LSU|BM="[XY]M"/);
    /* capatul de jos al lateralei din stanga e in dreapta mesei, al celei din dreapta in stanga; placutele balamalei, la 37 de fata */
    expect([left, right].map(({ file }) => [...new Set(file.sides.map((s) => s.KO))])).toEqual([['01'], ['00']]);
    const plates = left.program.drills.filter((h) => h.purpose === 'HINGE_PLATE');
    expect(plates.length).toBeGreaterThan(0);
    expect(new Set(plates.map((h) => h.y))).toEqual(new Set([37]));
    const pins = (p: CncProgram, mirror: boolean) => p.drills.filter((h) => h.purpose === 'SHELF_PIN').map((h) => `${mirror ? p.lx - h.x : h.x}/${h.y}`).sort();
    expect(pins(left.program, true)).toEqual(pins(right.program, false));
    expect(cncFile('MPR', left.program, META, { mpr: { dialect: 'WEEKE', throughMm: 3.5 } }).content).toContain('TI="21.5"');
  });
  it('fara intoarcere doar cand masina face ambele fete; altfel fiecare fata cu gauri infundate are programul ei', () => {
    const two = ownProject([cabinet(cabinets[0])], { ...BRANDS, machine: { dialect: 'WEEKE', onePass: false } }), text = filesOf(two.model.parts[0], two.rules, WEEKE).map((f) => f.text).join('');
    expect([two.rules.files.onePass, r.rules.files.onePass]).toEqual([undefined, true]);
    expect(text).toMatch(/BM="LS"/);
    expect(text).not.toMatch(/<131/);
  });
  it('dialectul obisnuit nu se schimba: acelasi text, octet cu octet, ca inainte de profil', () => {
    const plain = productionResult(sampleOffer(), clona(catalog), { azi: AZI }), hash = createHash('sha256');
    let n = 0;
    for (const part of plain.model.parts) for (const p of programsFor(part, plain.rules.files)) {
      const text = mprProgram(p, META);
      expect(mprProgram(p, META, { dialect: 'STANDARD', throughMm: 7 })).toBe(text);
      hash.update(text); n++;
    }
    expect([n, hash.digest('hex')]).toEqual(STANDARD_TEXT);
  });
});

const VARIANTS: [string, AnyRec, CncOptions][] = [
  ['obisnuit', { machine: { dialect: 'STANDARD' } }, {}],
  ['de pornire: WEEKE, o trecere', {}, WEEKE],
  ['WEEKE, cu intoarcere', { machine: { dialect: 'WEEKE', onePass: false } }, WEEKE],
  ['WEEKE, peste latura lunga', { machine: { dialect: 'WEEKE', onePass: false }, files: { flipAxis: 'LONG' } }, WEEKE],
];
describe.each(cabinets.map((g) => [g.name, g] as const))('gaurile citite din fisiere: %s', (_name, g) => {
  it.each(VARIANTS)('%s: aceleasi cu setul de control si cu piesa', (_variant, section, options) => {
    const r = ownProject([cabinet(g)], { ...BRANDS, ...section }), want = wanted(g);
    expect(holesFromFiles(r, options, want)).toEqual(want);
    for (const part of r.model.parts) expect(keys(filesOf(part, r.rules, options).flatMap(({ program, file }) => fromFile(part, program, file))), part.id).toEqual(keys(fromPart(part)));
  });
  it('programele la cota de taiere: gaura ramane la locul ei din corp', () => {
    const r = ownProject([cabinet(g)], { ...BRANDS, ...WEEKE_RULES, files: { programSize: 'CUT' } });
    for (const part of r.model.parts) for (const { program, file } of filesOf(part, r.rules, WEEKE)) {
      expect(file.size.slice(0, 2).sort((a, b) => a - b)).toEqual([part.cutLength, part.cutWidth].sort((a, b) => a - b));
      expect(keys(fromFile(part, program, file, true)), part.id).toEqual(keys(fromPart(part, true)));
    }
  });
});

describe('cititorul prinde greselile care strica placa', () => {
  const r = ownProject([cabinet(cabinets[0])], { ...BRANDS, ...WEEKE_RULES });
  /* laterala cu balamale: cea fara ele are gaurile la fel de departe de ambele muchii, deci oglindita ar parea buna */
  const part = r.model.parts.find((p) => p.codeKey === 'SIDE_LEFT') as ProductionPart, [{ program, text }] = filesOf(part, r.rules, WEEKE), right = keys(fromPart(part));
  it('fisierul bun trece', () => { expect(keys(fromFile(part, program, readMpr(text)))).toEqual(right); });
  it('capatul din dreapta fara KO="01": gaura ar porni din celalalt capat', () => {
    const rail = r.model.parts.find((p) => p.codeKey === 'RAIL_FRONT') as ProductionPart, [own] = filesOf(rail, r.rules, WEEKE);
    expect(keys(fromFile(rail, own.program, readMpr(own.text.replaceAll('KO="01"', 'KO="00"'))))).not.toEqual(keys(fromPart(rail)));
  });
  it('XM scris in sistemul 01 ar iesi din placa', () => {
    expect(() => readMpr(filesOf(r.model.parts.find((p) => p.codeKey === 'RAIL_FRONT') as ProductionPart, r.rules, WEEKE)[0].text.replaceAll('BM="XP"', 'BM="XM"'))).toThrow(/nu porneste de pe muchie/);
  });
  it('placa oglindita, placa cu cealalta fata in sus', () => {
    const mirror = text.replace(/YA="([\d.]+)"/g, (_m, y: string) => `YA="${530 - Number(y)}"`);
    expect(keys(fromFile(part, program, readMpr(mirror)))).not.toEqual(right);
    expect(keys(fromFile(part, { ...program, faceUp: 'B' }, readMpr(text)))).not.toEqual(right);
  });
  it('muchia de sus fara KO="03": gaura ar porni din cealalta muchie', () => {
    const rail = r.model.parts.find((p) => p.codeKey === 'RAIL_FRONT') as ProductionPart, [own] = programsFor(rail, r.rules.files);
    const turned = cncFile('MPR', { ...own, sideDrills: [{ edge: 'TOP', x: 100, y: own.ly, z: 9, d: 4.5, depth: 33, purpose: 'CONFIRMAT_EDGE' }] }, META, WEEKE).content;
    expect(readMpr(turned).bores[0]).toMatchObject({ mouth: [100, own.ly, 9], dir: [0, -1, 0] });
    expect(readMpr(turned.replace('KO="03"', 'KO="00"')).bores[0].mouth[1]).toBe(0);
  });
});

describe('toate cele 1032 de corpuri din setul de aur', () => {
  const golden = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'corpuri-extins.json'), 'utf8')) as AnyRec;
  const catalogs = Object.fromEntries(Object.entries(golden.variante).map(([k, v]) => [k, aplicaVarianta(catalog, v)])) as Record<string, AnyRec>;
  const build = (section: AnyRec, own: AnyRec, c: AnyRec): ProductionPart[] => {
    const cat = catalogs[c.varianta], offer = { camere: [{ id: 'cam', nume: 'Camera', tip: /^buc_/.test(c.tip) ? 'bucatarie' : 'dormitor' }], corpuri: [{ ...(corpDin(tipuri, c.tip, clona(c.supra), cat) as AnyRec), id: 'k1', cameraId: 'cam' }], extra: [], ajustari: {} };
    return buildProduction(offer, clona(cat), { azi: AZI, resolved: own[c.varianta] }, section as ProductionRulesInput).parts;
  };
  it('din text, aceleasi gauri in corp ca pe piesa; niciun XM sau YM; un singur program pe piesa, vazut dinspre interior (fata si spatele cutiei, din exterior)', () => {
    const section = { ...BRANDS, ...WEEKE_RULES, sliding: { heightDeductionMm: 40 } }, own = Object.fromEntries(Object.entries(catalogs).map(([k, cat]) => [k, ownResolved(section, cat)]));
    const rules = resolveProductionRules(section as ProductionRulesInput, { construction: own.baza.rules.construction }), wrong: string[] = [];
    let programs = 0, holes = 0;
    for (const c of golden.cazuri as AnyRec[]) for (const part of build(section, own, c)) {
      const made = programsFor(part, rules.files);
      if (made.length > 1) wrong.push(`${c.id} ${part.id}: ${made.length} programe`);
      for (const program of made) {
        if (program.grooves.some((x) => x.below)) continue;                 // canalul de dedesubt nu primeste fisier: e in alt test
        const text = cncFile('MPR', program, META, WEEKE).content, file = readMpr(text);
        programs++; holes += file.bores.length;
        if (file.sides.some((s) => !['00 XP', '00 YP', '01 XP', '03 YP'].includes(`${s.KO} ${s.BM}`)) || file.vertical.some((h) => !['102 LS', '102 LSL', '131 undefined'].includes(`${h.id} ${h.BM}`))) wrong.push(`${c.id} ${part.id}: sens`);
        if (program.faceUp !== (['BOX_FRONT', 'BOX_BACK'].includes(part.kind) ? 'B' : 'A')) wrong.push(`${c.id} ${part.id}: alta fata sus`);
        if (keys(fromFile(part, program, file)).join() !== keys(fromPart(part)).join()) wrong.push(`${c.id} ${part.id}: alte gauri`);
      }
    }
    expect(golden.cazuri).toHaveLength(1032);
    expect(wrong.slice(0, 10)).toEqual([]);
    expect(programs).toBeGreaterThan(5000);
    expect(holes).toBeGreaterThan(40000);
  });
});

describe('feroneria aleasa de firma: Ø25, Rafix, Minifix la cutie, Axilo', () => {
  it('fiecare gaura din regulile ei e in fisier, la locul ei in corp, cu fiecare dialect; polita fixa nu ramane fara fisier', () => {
    const seen = new Set<string>();
    for (const [name, options] of [['all', WEEKE], ['zones', undefined], ['seen', undefined], ['chest', undefined]] as const) {
      const r = ownBody(name), blocked = blockedParts(r.model);
      expect([...blocked], name).toEqual([]);
      for (const part of r.model.parts) {
        const made = programsFor(part, r.rules.files).filter((p) => !machineStops(p, r.rules.machine).length);
        for (const program of made) expect([part.id, programProblems(program)], name).toEqual([part.id, []]);
        if (!options || !made.length) continue;
        const text = cncFile('MPR', made[0], META, options).content, file = readMpr(text);
        expect(text, part.id).not.toContain('BM="XM"');
        expect(keys(fromFile(part, made[0], file)), `${name} ${part.id}`).toEqual(keys(fromPart(part)));
        for (const o of part.ops) if (o.kind === 'HOLE') seen.add(o.purpose);
      }
      const shelves = r.model.parts.filter((p) => p.kind === 'FIXED_SHELF' && p.ops.some((o) => o.kind === 'HOLE' && o.open));
      for (const p of shelves) expect([p.id, programBarcode(p, r.rules, blocked)], name).toEqual([p.id, p.program]);
      if (name === 'all' || name === 'zones') expect(shelves.length, name).toBeGreaterThan(0);
    }
    for (const purpose of ['SEEN_CUP', 'SEEN_SCREW', 'RAFIX_HOUSING', 'RAFIX_BOLT', 'CONFIRMAT_FACE', 'CONFIRMAT_EDGE', 'CAM', 'LEG', 'HINGE_CUP', 'MARK']) expect([...seen], purpose).toContain(purpose);
  });
});

/* ------------------------------ cum sta placa pe masa ------------------------------ */
describe('ambele fete dintr-o trecere: placa sta ca in programele adevarate, ca omul sa o puna la fel', () => {
  /* incotro priveste, in corp, muchia de pe fiecare latura a mesei: intai cea dinspre operator (y = 0), apoi cea din stanga (x = 0) */
  const lies = (part: ProductionPart, files: ProductionRules['files']): string[] => {
    const [p] = programsFor(part, files), world = faceSides(part.frames[0]);
    return (['BOTTOM', 'LEFT'] as TableEdge[]).map((e) => world[p.edges[e]]);
  };
  const low = (over: AnyRec = {}): AnyRec => corp('buc_suspendat', { latime: 600, inaltime: 360, adancime: 560, usi: 1, polite: 0, ...over });
  /* doua coloane joase: montantul dintre ele e mai lat decat inalt */
  const lowZones = (): AnyRec => ({ ...zones(), inaltime: 400, adancime: 560, zones: { columns: [
    { width: null, cells: [{ type: 'DOOR', fill: 'SHELVES', count: 0 }] }, { width: null, cells: [{ type: 'DOOR', fill: 'SHELVES', count: 0 }] },
  ] } });
  const made = (section: AnyRec) => {
    const r = ownProject([low(), corp('buc_suspendat', { latime: 600, inaltime: 720, adancime: 320, usi: 1, polite: 1 }), chest(), lowZones()], section);
    const of = (cabinet: number, kind: string, position?: string) => r.model.parts.find((p) => p.cabinetNo === `C${cabinet}` && p.kind === kind && (!position || p.position === position) && p.ops.length > 0) as ProductionPart;
    return { r, of, lie: (cabinet: number, kind: string, position?: string) => lies(of(cabinet, kind, position), r.rules.files) };
  };

  it('laterala inalta, laterala joasa, montantul jos, peretii cutiei de sertar si frontul ei', () => {
    const { r, of, lie } = made(ONE_PASS);
    /* mai inalta decat adanca: muchia din fata spre operator; capatul de sus in stanga la cea din stanga, cel de jos la cea din dreapta */
    expect([lie(2, 'SIDE', 'LEFT'), lie(2, 'SIDE', 'RIGHT')]).toEqual([['FRONT', 'TOP'], ['FRONT', 'BOTTOM']]);
    /* mai joasa decat adanca: spatele in stanga, deci muchia din fata in dreapta */
    expect(of(1, 'SIDE').width).toBeGreaterThan(of(1, 'SIDE').length);
    expect([lie(1, 'SIDE', 'LEFT'), lie(1, 'SIDE', 'RIGHT')]).toEqual([['TOP', 'BACK'], ['BOTTOM', 'BACK']]);
    /* montantul mai lat decat inalt nu se roteste: latura scurta pe X */
    const divider = of(4, 'DIVIDER'), [upright] = programsFor(divider, r.rules.files);
    expect(divider.width).toBeGreaterThan(divider.length);
    expect([upright.lx, upright.ly, lie(4, 'DIVIDER')]).toEqual([divider.length, divider.width, ['FRONT', 'TOP']]);
    /* cutia: muchia de jos spre operator, nu cea de sus, cu cant; fata si spatele ei, vazute din exterior, cu locasurile excentricelor in sus */
    for (const [kind, up] of [['BOX_SIDE', 'A'], ['BOX_FRONT', 'B'], ['BOX_BACK', 'B']]) {
      const [p] = programsFor(of(3, kind), r.rules.files);
      expect([kind, lie(3, kind)[0], of(3, kind).edges.L1 !== '', p.edges.TOP, p.faceUp, p.drills.filter((h) => h.purpose === 'CAM' && h.below)]).toEqual([kind, 'BOTTOM', true, 'L1', up, []]);
    }
    expect([lie(3, 'BOX_SIDE', 'LEFT'), lie(3, 'BOX_SIDE', 'RIGHT')]).toEqual([['BOTTOM', 'FRONT'], ['BOTTOM', 'BACK']]);
    /* placa intoarsa cu jumatate de tura ramane aceeasi placa: gaurile citite din fisier sunt la locul lor in corp */
    for (const part of r.model.parts) for (const { program, file } of filesOf(part, r.rules, WEEKE)) expect(keys(fromFile(part, program, file)), part.id).toEqual(keys(fromPart(part)));
  });
  it('eticheta si lista de cantuit descriu aceeasi asezare ca programul; o piesa fara gauri sta ca surorile ei', () => {
    const { r, of } = made(ONE_PASS);
    for (const part of [of(1, 'SIDE'), of(4, 'DIVIDER'), of(3, 'BOX_SIDE'), of(3, 'BOX_FRONT'), of(3, 'BOX_BACK')]) {
      const { faceUp, edges } = programsFor(part, r.rules.files)[0];
      expect(firstPlacement(part, r.rules.files), part.id).toMatchObject({ faceUp, edges });
      expect(firstPlacement({ ...part, ops: [] }, r.rules.files), part.id).toEqual({ faceUp, edges });
    }
  });
  it('desenul unei piese fara gauri sta la fel ca al surorii ei gaurite', () => {
    const { r, of } = made(ONE_PASS);
    for (const part of [of(1, 'SIDE'), of(4, 'DIVIDER'), of(3, 'BOX_SIDE'), of(3, 'BOX_FRONT')]) {
      const blank = { ...part, ops: [] }, [program] = programsFor(part, r.rules.files);
      expect(partDrawingSvg(blank, null, { files: r.rules.files }), part.id).toBe(partDrawingSvg(blank, { ...program, drills: [], sideDrills: [], grooves: [] }));
    }
  });
  it('frontul de sertar: muchia de jos spre operator, nu cea de sus', () => {
    const { of, lie } = made({ ...ONE_PASS, handles: { holes: 'BAR', spacingMm: 160 } }), front = of(3, 'DRAWER_FRONT');
    expect(front.width).toBeGreaterThan(front.length);
    expect(lie(3, 'DRAWER_FRONT')).toEqual(['BOTTOM', 'RIGHT']);
  });
  it('masina la care placa se intoarce: asezarea de pana acum, cu cantul cutiei spre operator', () => {
    const { r, of, lie } = made(TURNED);
    expect([lie(1, 'SIDE', 'LEFT'), lie(1, 'SIDE', 'RIGHT')].map(([, left]) => left)).toEqual(['FRONT', 'FRONT']);
    expect(programsFor(of(3, 'BOX_SIDE'), r.rules.files).every((p) => [p.edges.BOTTOM, p.edges.TOP].includes('L1'))).toBe(true);
    const [upright] = programsFor(of(4, 'DIVIDER'), r.rules.files);
    expect(upright.lx).toBeGreaterThan(upright.ly);
  });
  it('montantul mai scurt decat ia masina pe X se roteste, ca sa nu ramana fara fisier', () => {
    const { r, of } = made({ ...ANSWERS, machine: { ...START_MACHINE_RULES, minLengthMm: 400 } }), divider = of(4, 'DIVIDER'), [upright] = programsFor(divider, r.rules.files);
    expect(divider.length).toBeLessThan(400);
    expect([upright.lx, upright.ly, firstPlacement(divider, r.rules.files).edges]).toEqual([divider.width, divider.length, upright.edges]);
    expect(machineStops(upright, r.rules.machine)).toEqual([]);
  });
});

/* ------------------------------ limitele masinii ------------------------------ */
const DRILL = { x: 100, y: 50, d: 5, depth: 13, through: false, purpose: 'SHELF_PIN' as const };
const SIDE = { edge: 'LEFT' as const, x: 0, y: 50, z: 9, d: 4.5, depth: 33, purpose: 'CONFIRMAT_EDGE' as const };
const board = (over: Partial<CncProgram> = {}): CncProgram => ({
  partId: 'C1-01', name: 'PL_ST0101', side: 1, sides: 1, faceUp: 'B', lx: 732, ly: 530, lz: 18, rotated: false, flip: null, edges: { LEFT: 'W1', RIGHT: 'W2', BOTTOM: 'L1', TOP: 'L2' },
  drills: [DRILL], sideDrills: [SIDE], grooves: [], ...over,
});
describe('ce nu primeste program, dupa masina firmei', () => {
  const codes = (over: Partial<CncProgram>, machine: Partial<MachineRules> = {}) => machineStops(board(over), { ...START_MACHINE_RULES, ...machine }).map((s) => s.code);
  it('fara regulile masinii nu se opreste nimic; placa obisnuita trece', () => {
    expect(machineStops(board({ lx: 90, ly: 20, drills: [{ ...DRILL, d: 7 }] }), undefined)).toEqual([]);
    expect(codes({})).toEqual([]);
  });
  it('marimea: chiar la limita trece, peste ea se gaureste de mana', () => {
    expect([codes({ lx: 150, ly: 60 }), codes({ lx: 149, ly: 60 }), codes({ lx: 150, ly: 59 })]).toEqual([[], ['PART_SMALL'], ['PART_SMALL']]);
    expect([codes({ lx: 2800, ly: 1200, lz: 40 }), codes({ lx: 2801 }), codes({ lx: 2000, ly: 1201 }), codes({ lz: 41 })]).toEqual([[], ['PART_BIG'], ['PART_BIG'], ['PART_THICK']]);
    expect(machineStops(board({ lx: 144, ly: 80 }), START_MACHINE_RULES)[0]).toEqual({ code: 'PART_SMALL', params: { size: '144 × 80', limit: '150 × 60' }, message: 'Piesa de 144 × 80 mm e mai mică decât primește mașina de găurit (150 × 60 mm): se găurește de mână.' });
  });
  it('burghiul care lipseste, cu diametrul scris; gaura din cant prea adanca', () => {
    const [face, edge, deep] = machineStops(board({ drills: [DRILL, { ...DRILL, d: 7 }, { ...DRILL, d: 2.5 }], sideDrills: [SIDE, { ...SIDE, d: 6, depth: 38 }] }), START_MACHINE_RULES);
    expect([face.code, face.params, edge.code, edge.params, deep.code, deep.params]).toEqual(['DRILL_MISSING', { d: '2.5, Ø7' }, 'EDGE_DRILL_MISSING', { d: '6' }, 'EDGE_TOO_DEEP', { depth: '38', limit: '33' }]);
    expect(face.message).toContain('Ø2.5, Ø7 mm');
    expect(codes({ sideDrills: [{ ...SIDE, depth: 38 }] }, { edgeDepthMm: 38 })).toEqual([]);
  });
  it('gaura de dedesubt: doar MPR cu dialectul WEEKE o scrie, celelalte formate refuza si spun ce raspuns o rezolva', () => {
    const p = board({ drills: [DRILL, { ...DRILL, y: 200, below: true }] });
    expect(readMpr(cncFile('MPR', p, META, WEEKE).content).vertical.map((h) => h.id)).toEqual(['102', '131']);
    for (const f of CNC_FORMATS) {
      expect(() => cncFile(f.id, p, META, f.id === 'MPR' ? { mpr: { dialect: 'STANDARD' } } : { ...WEEKE, xxl: { origin: 'FRONT', zSign: 1 } }), f.id).toThrow(/^Piesa are găuri pe fața de jos, iar formatul acesta nu le poate scrie: alegeți MPR sau, în regulile firmei, răspundeți „Nu” la „Ambele fețe dintr-o trecere”/);
      expect(formatStops(p, f.id).map((s) => s.code), f.id).toEqual(['BELOW_FORMAT']);
      expect(formatStops(board(), f.id), f.id).toEqual([]);
    }
    expect(formatStops(p, 'MPR', WEEKE)).toEqual([]);
  });
  it('canalul de pe fata de jos nu are program sigur in niciun format', () => {
    const p = board({ grooves: [{ x0: 0, y0: 500, x1: 732, y1: 500, width: 4, depth: 8, purpose: 'BACK', below: true } as CncProgram['grooves'][number]] });
    expect(machineStops(p, null).map((s) => s.code)).toEqual(['GROOVE_BELOW']);
    expect(() => cncFile('MPR', p, META, WEEKE)).toThrow(/Canalul vine pe fața de jos/);
  });
  it('masina de pornire gaureste tot ce au cele patru corpuri, cu fiecare dialect', () => {
    for (const g of cabinets) for (const [, section] of VARIANTS) {
      const r = ownProject([cabinet(g)], { ...BRANDS, ...section, machine: { ...START_MACHINE_RULES, ...(section as { machine?: object }).machine } });
      expect(r.rules.machine!.assumed).toBeUndefined();
      for (const part of r.model.parts) for (const p of programsFor(part, r.rules.files)) expect([part.id, programProblems(p), machineStops(p, r.rules.machine)]).toEqual([part.id, [], []]);
    }
  });
});

describe('codul de bare din lista = numele fisierului', () => {
  const NONE: ReadonlySet<string> = new Set();
  it('PL_ST0101; gol la piesele fara gauri si la cele oprite; codul piesei cand numele nu incape in 9 semne', () => {
    const r = ownProject([cabinet(cabinets[0])], BRANDS), of = (code: string) => r.model.parts.find((p) => p.codeKey === code) as ProductionPart;
    expect(['SIDE_LEFT', 'BOTTOM', 'SHELF_LOOSE', 'BACK_THIN'].map((c) => programBarcode(of(c), r.rules, NONE))).toEqual(['PL_ST0101', 'FNA__0103', '', '']);
    expect(programBarcode(of('SIDE_LEFT'), r.rules, new Set([of('SIDE_LEFT').id]))).toBe('');
    expect(programBarcode({ ...of('SIDE_LEFT'), program: undefined }, r.rules, NONE)).toBe('C1-01');
    expect(programFileName({ name: 'Ș 1/2' })).toBe('_1_2');
  });
  it('fiecare fisier are codul lui, pe un proiect cu mai multe corpuri', () => {
    const r = ownProject([...cabinets.map(cabinet), corp('buc_baza', { latime: 180, inaltime: 750, adancime: 530, usi: 1, polite: 1 })], { ...BRANDS, machine: { minLengthMm: 150, minWidthMm: 60 } }), blocked = blockedParts(r.model);
    const made = r.model.parts.flatMap((part) => { const c = programBarcode(part, r.rules, blocked); return c ? [[c, `${c}.mpr`, cncFile('MPR', programsFor(part, r.rules.files)[0], META, WEEKE).name]] : []; });
    expect(made.map(([, want]) => want)).toEqual(made.map(([, , name]) => name));
    expect(new Set(made.map(([c]) => c)).size).toBe(made.length);
    /* corpul de 180: traversele au 144, sub cat prinde masina */
    const rails = r.model.parts.filter((p) => p.cabinetNo === 'C5' && /^RAIL/.test(p.codeKey ?? ''));
    expect(rails.map((p) => [p.length, programBarcode(p, r.rules, blocked), machineStops(programsFor(p, r.rules.files)[0], r.rules.machine).map((s) => s.code)])).toEqual([[144, '', ['PART_SMALL']], [144, '', ['PART_SMALL']]]);
  });
});
