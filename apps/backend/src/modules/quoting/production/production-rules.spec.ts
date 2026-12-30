import {
  CONSTRUCTION_CHOICES, CONSTRUCTION_LIMITS, CONSTRUCTION_LISTS, CONSTRUCTION_SWITCHES, constructionOfSections, DERIVED_CONSTRUCTION, HINGE_ROWS, production, resolveConstruction, START_CONSTRUCTION,
  type ConstructionRules,
} from '@marketplace/pricing';
import { productionRulesSchema } from '@marketplace/shared';
import { sectionsFromRow } from '../catalog-resolver.service';
import { companyProductionRules, frozenProductionRules, snapshotProduction, versionDraft, versionProductionInput } from './production-rules';

/* docs/23 — regulile de gaurire sunt scrise in doua locuri: schema cererii (packages/shared, ce se poate salva) si motorul
   (@marketplace/pricing, ce stie sa calculeze). Fara aceasta comparatie, o limita schimbata intr-un singur loc ar fi salvata
   si apoi taiata pe tacute de motor (alte gauri decat cele cerute). */
type Rec = Record<string, unknown>;
type Groups = Record<string, Rec>;
const DEFAULTS = production.DEFAULT_PRODUCTION_RULES as unknown as Groups;
/* doua tabele: ce se poate SCRIE azi (schema, ecranele) si cu ce taie motorul orice reguli primeste, si pe cele din fotografia unei versiuni.
   Prima se poate strange; a doua nu, altfel s-ar schimba versiunile deja inghetate */
const LIMITS = production.PRODUCTION_INPUT_LIMITS;
const CUT = production.PRODUCTION_RULE_LIMITS;
// reguli fara valoare implicita (randul din spate al politelor, picioarele, lucrul de mana): lipsesc pana le scrie firma
const OPTIONAL: readonly string[] = production.OPTIONAL_PRODUCTION_RULES;
const resolve = (input: unknown) => production.resolveProductionRules(input as production.ProductionRulesInput) as unknown as Groups;
// docs/23 §11: aceleasi reguli, langa regulile de constructie ale firmei; baza sunt valorile de pornire, nu cele implicite
const START = production.START_PRODUCTION_RULES as unknown as Groups;
const resolveOwn = (input: unknown, construction = START_CONSTRUCTION) => production.resolveProductionRules(input as production.ProductionRulesInput, { construction }) as unknown as Groups;
// gaurile unei glisiere raman doar langa cutia ei de sertar, deci optiunile se probeaza pe fiecare cutie
const BOXES = CONSTRUCTION_CHOICES['drawers.box'].map((box) => ({ ...START_CONSTRUCTION, drawers: { ...START_CONSTRUCTION.drawers, box: box as ConstructionRules['drawers']['box'] } }));
const own = (o: Rec | undefined, k: string) => !!o && Object.prototype.hasOwnProperty.call(o, k);
// exista doar langa regulile de constructie: fara ele motorul nu le citeste
const OWN_ONLY: readonly string[] = Object.entries(START).flatMap(([g, fields]) => Object.keys(fields).filter((k) => !own(DEFAULTS[g], k)).map((k) => `${g}.${k}`)).filter((p) => !OPTIONAL.includes(p));
const REFUSABLE = ['hand.backScrewStepMm', 'hand.countersinkMm', 'hand.wallFixFromMm', 'hand.worktopFromBelow'];
// optiuni noi pe campuri vechi, cu cote care exista doar langa regulile de constructie
const OWN_OPTIONS: readonly string[] = ['EVEN', 'MINIFIX'];

// listele de optiuni exportate de motor, pe campul lor
const ENGINE_OPTIONS: Record<string, readonly string[]> = {
  'joinery.system': production.JOINERY_SYSTEMS,
  'joinery.grid': production.JOINT_GRIDS,
  'joinery.dowels': production.DOWEL_MODES,
  'joinery.camFace': production.CAM_FACES,
  'joinery.boxJoint': production.BOX_JOINTS,
  'joinery.seen': production.SEEN_JOINTS,
  'joinery.fixedShelf': production.FIXED_SHELF_JOINTS,
  'shelves.holes': production.SHELF_HOLE_MODES,
  'hinges.screwPattern': production.HINGE_SCREW_PATTERNS,
  'hinges.plate': production.HINGE_PLATES,
  'runners.ball': production.BALL_RUNNERS,
  'runners.box': production.BOX_RUNNERS,
  'handles.holes': production.HANDLE_MODES,
  'handles.drawer': production.DRAWER_HANDLE_POSITIONS,
  'rails.holes': production.RAIL_HOLES,
  'legs.holes': production.LEG_HOLES,
  'files.flipAxis': production.FLIP_AXES,
  'files.programSize': production.PROGRAM_SIZES,
};

/** campurile schemei: optiunile (enum), limitele (numar), intreg / poate lipsi (null), „da” sau nimic (flag), da / nu (onOff),
    modelul unui cod (pattern), lista cu cel mult `max` valori; randurile unei liste de obiecte au campurile lor */
interface Field {
  options?: readonly string[];
  range?: [number | null, number | null];
  int?: boolean;
  nullable?: boolean;
  flag?: boolean;
  onOff?: boolean;
  pattern?: string;
  list?: { min?: number; max?: number; item: Field | Record<string, Field> };
}
interface ZodLike {
  _def: { typeName: string; value?: unknown; minLength?: { value: number } | null; maxLength?: { value: number } | null; checks?: { kind: string; regex?: RegExp }[] };
  unwrap(): ZodLike;
  shape: Record<string, ZodLike>;
  element: ZodLike;
  options: string[];
  minValue: number | null;
  maxValue: number | null;
  isInt: boolean;
}
function schemaFields(schema: ZodLike, at = ''): Record<string, Field> {
  const field = (t: ZodLike): Field => {
    if (t._def.typeName === 'ZodNullable') return { ...field(t.unwrap()), nullable: true };
    if (t._def.typeName === 'ZodEnum') return { options: t.options };
    if (t._def.typeName === 'ZodNumber') return { range: [t.minValue, t.maxValue], int: t.isInt };
    if (t._def.typeName === 'ZodLiteral' && t._def.value === true) return { flag: true };
    if (t._def.typeName === 'ZodBoolean') return { onOff: true };
    if (t._def.typeName === 'ZodString' && t._def.checks?.length === 1 && t._def.checks[0].regex) return { pattern: String(t._def.checks[0].regex) };
    if (t._def.typeName === 'ZodArray') {
      const item = t.element._def.typeName === 'ZodObject' ? schemaFields(t.element) : field(t.element);
      return { list: { min: t._def.minLength?.value, max: t._def.maxLength?.value, item } };
    }
    throw new Error(`camp necunoscut in schema: ${t._def.typeName}`);
  };
  return Object.fromEntries(Object.entries(schema.shape).flatMap(([key, x]) => {
    const t = x._def.typeName === 'ZodOptional' ? x.unwrap() : x;
    return t._def.typeName === 'ZodObject' ? Object.entries(schemaFields(t, `${at}${key}.`)) : [[`${at}${key}`, field(t)]];
  }));
}
const ALL_FIELDS = schemaFields(productionRulesSchema as unknown as ZodLike);
/** campurile unei grupe noi, cu calea din ea */
const fieldsOf = (group: string) => Object.fromEntries(Object.entries(ALL_FIELDS).filter(([p]) => p.startsWith(`${group}.`)).map(([p, f]) => [p.slice(group.length + 1), f]));
// regulile de gaurire; constructia, lista, masina si intrebarile sarite se compara mai jos, cu tabelele lor
const FIELDS = Object.fromEntries(Object.entries(ALL_FIELDS).filter(([p]) => !/^(construction|lists|machine|later)\b/.test(p)));
const paths = (groups: Groups) => Object.entries(groups).flatMap(([g, fields]) => Object.keys(fields).map((k) => `${g}.${k}`));
const at = (groups: Groups, path: string) => {
  const [g, k] = path.split('.');
  return groups[g]?.[k];
};
const only = (path: string, value: unknown): Groups => {
  const [g, k] = path.split('.');
  return { [g]: { [k]: value } };
};
const accepted = (path: string, value: unknown) => productionRulesSchema.safeParse(only(path, value)).success;

describe('regulile de gaurire: schema cererii = motorul (docs/23)', () => {
  it('aceleasi grupe si aceleasi campuri in ambele locuri', () => {
    expect(Object.keys(FIELDS).sort()).toEqual([...paths(DEFAULTS), ...OPTIONAL, ...OWN_ONLY].sort());
    expect(OWN_ONLY).toEqual(expect.arrayContaining(['joinery.seen', 'joinery.boxCamDepthMm', 'handles.tallCentreMm', 'legs.frontOtherMm', 'legs.depthMm']));
    // fiecare camp numeric are limite in motor, fiecare camp cu optiuni are lista lui, niciunul nu e uitat
    const numeric = Object.keys(FIELDS).filter((p) => FIELDS[p].range);
    const choices = Object.keys(FIELDS).filter((p) => FIELDS[p].options);
    const flags = Object.keys(FIELDS).filter((p) => FIELDS[p].flag);
    expect([Object.keys(LIMITS).sort(), Object.keys(CUT).sort()]).toEqual([numeric.sort(), numeric]);
    expect(choices.sort()).toEqual(Object.keys(ENGINE_OPTIONS).sort());
    expect(flags).toEqual(['hand.worktopFromBelow']);
    expect(numeric.length + choices.length + flags.length).toBe(Object.keys(FIELDS).length);
  });

  it('regulile optionale: lipsesc din regulile intregi pana le scrie firma, si dispar cand sunt scoase', () => {
    for (const path of OPTIONAL) {
      expect([path, at(DEFAULTS, path), at(resolve({}), path)]).toEqual([path, undefined, undefined]);
      const value = FIELDS[path].flag ? true : LIMITS[path][0];
      expect([path, accepted(path, value), at(resolve(only(path, value)), path)]).toEqual([path, true, value]);
      // „nu facem” (null) se poate scrie doar la lucrul de mana si inseamna ceva doar langa regulile de constructie, unde exista o valoare
      // de pornire; in rest „nu” se scrie scotand campul. false nu se salveaza niciodata
      const refused = REFUSABLE.includes(path);
      expect([path, accepted(path, null), JSON.stringify(resolve(only(path, null)))]).toEqual([path, refused, JSON.stringify(DEFAULTS)]);
      expect([path, at(resolveOwn(only(path, null)), path)]).toEqual([path, refused ? null : at(START, path)]);
      expect([path, accepted(path, false), JSON.stringify(resolve(only(path, false)))]).toEqual([path, false, JSON.stringify(DEFAULTS)]);
    }
    // o versiune inghetata cu ele le pastreaza: regulile intregi, date inca o data motorului, raman aceleasi
    const own = resolve({ shelves: { rearMm: 60 }, legs: { frontMm: 90, rearMm: 80, sideMm: 70 }, hand: { countersinkMm: 11, backScrewStepMm: 120, wallFixFromMm: 1800, worktopFromBelow: true } });
    expect([productionRulesSchema.parse(own), resolve(own)]).toEqual([own, own]);
  });

  it('valorile implicite trec de schema neschimbate, iar {} inseamna exact valorile implicite', () => {
    expect(productionRulesSchema.parse(DEFAULTS)).toEqual(DEFAULTS);
    expect(productionRulesSchema.parse({})).toEqual({});
    expect(resolve({})).toEqual(DEFAULTS);
    expect(resolve(DEFAULTS)).toEqual(DEFAULTS);
    // la fel valorile de pornire si cele propuse de intrebari: raspunsul „asa facem” le scrie intocmai
    expect(productionRulesSchema.parse(START)).toEqual(START);
    expect(productionRulesSchema.parse(production.SUGGESTED_PRODUCTION_RULES)).toEqual(production.SUGGESTED_PRODUCTION_RULES);
  });

  it('limitele numerice: capetele sunt acceptate si raman in motor, un pas in afara e refuzat; motorul taie doar la limita lui', () => {
    for (const [path, [min, max]] of Object.entries(LIMITS)) {
      expect([path, FIELDS[path].range]).toEqual([path, [min, max]]);
      const step = FIELDS[path].int ? 1 : 0.01, [low, high] = CUT[path];
      expect([path, low <= min, max <= high]).toEqual([path, true, true]);
      expect([path, accepted(path, min), accepted(path, max)]).toEqual([path, true, true]);
      expect([path, accepted(path, min - step), accepted(path, max + step)]).toEqual([path, false, false]);
      for (const engine of OWN_ONLY.includes(path) ? [resolveOwn] : [resolve, resolveOwn]) {
        for (const n of [min, max, low, high]) expect([path, n, at(engine(only(path, n)), path)]).toEqual([path, n, n]);
        expect([path, at(engine(only(path, low - step)), path), at(engine(only(path, high + step)), path)]).toEqual([path, low, high]);
      }
      if (OWN_ONLY.includes(path)) expect([path, JSON.stringify(resolve(only(path, min)))]).toEqual([path, JSON.stringify(DEFAULTS)]);
    }
    // pozitiile in plus ale politelor sunt un numar intreg
    expect(accepted('shelves.extraPositions', 2.5)).toBe(false);
  });

  it('optiunile: aceeasi lista, in aceeasi ordine; fiecare ajunge neschimbata in motor, alta e refuzata', () => {
    for (const [path, options] of Object.entries(ENGINE_OPTIONS)) {
      expect([path, FIELDS[path].options]).toEqual([path, [...options]]);
      for (const o of options) {
        const reached = BOXES.map((k) => at(resolveOwn(only(path, o), k), path));
        expect([path, o, accepted(path, o), path === 'runners.ball' ? reached.includes(o) : reached.every((x) => x === o)]).toEqual([path, o, true, true]);
      }
      expect([path, accepted(path, 'ALTCEVA'), at(resolveOwn(only(path, 'ALTCEVA')), path)]).toEqual([path, false, at(START, path)]);
      // fara regulile de constructie: optiunile de dinainte ajung neschimbate, cele noi raman pe implicit
      for (const o of options) expect([path, o, at(resolve(only(path, o)), path)]).toEqual([path, o, OWN_OPTIONS.includes(o) || OWN_ONLY.includes(path) ? at(DEFAULTS, path) : o]);
    }
  });

  it('null („dupa grosimea placii”) exact pe aceleasi campuri; pe celelalte e refuzat, iar motorul ramane pe implicit', () => {
    const nullable = Object.keys(FIELDS).filter((p) => FIELDS[p].nullable);
    const byThickness = ['hinges.cupDepthMm', 'joinery.camDepthMm', 'sliding.heightDeductionMm'];
    expect(nullable.sort()).toEqual([...byThickness, ...REFUSABLE].sort());
    for (const path of Object.keys(LIMITS)) {
      expect([path, accepted(path, null)]).toEqual([path, nullable.includes(path)]);
      // motorul: null ramane null doar unde are inteles; in rest valoarea implicita, nu o gaura de adancime 0
      expect([path, at(resolve(only(path, null)), path)]).toEqual([path, byThickness.includes(path) ? null : at(DEFAULTS, path)]);
      expect([path, at(resolveOwn(only(path, null)), path)]).toEqual([path, nullable.includes(path) ? null : at(START, path)]);
    }
  });

  it('un camp sau o grupa necunoscuta e refuzata de schema (nu se salveaza ceva ce motorul nu citeste)', () => {
    expect(productionRulesSchema.safeParse({ joinery: { altceva: 1 } }).success).toBe(false);
    expect(productionRulesSchema.safeParse({ altceva: {} }).success).toBe(false);
  });
});

/* docs/23 §11 — la fel felul in care firma isi face corpurile, lista ei de debitare si masina. Ce primeste schema ajunge in motor
   neschimbat; ce deduce motorul singur (DERIVED_CONSTRUCTION) nu e un raspuns si nu se poate salva. */
describe('constructia, lista si masina firmei: schema cererii = motorul (docs/23 §11)', () => {
  const accepts = (section: unknown) => productionRulesSchema.safeParse(section).success;
  const nested = (path: string, value: unknown) => path.split('.').reduceRight<unknown>((v, k) => ({ [k]: v }), value) as Rec;
  const read = (o: unknown, path: string) => path.split('.').reduce<unknown>((x, k) => (x as Rec | undefined)?.[k], o);
  const range = ([min, max]: [number, number], more: Partial<Field> = {}): Field => ({ range: [min, max], int: false, ...more });

  // cate polite fixe: se numara, deci doar intregi
  const COUNTS = ['shelves.fixedColumn', 'shelves.fixedTall'];

  it('constructia: aceleasi campuri, limite, optiuni, comutatoare si liste ca in construction.ts', () => {
    expect(fieldsOf('construction')).toEqual({
      ...Object.fromEntries(Object.entries(CONSTRUCTION_LIMITS).map(([p, limits]) => [p, range(limits, { int: COUNTS.includes(p) })])),
      ...Object.fromEntries(Object.entries(CONSTRUCTION_CHOICES).map(([p, options]) => [p, { options: [...options] }])),
      ...Object.fromEntries(CONSTRUCTION_SWITCHES.map((p) => [p, { onOff: true }])),
      ...Object.fromEntries(Object.entries(CONSTRUCTION_LISTS).map(([p, { max, limits }]) => [p, { list: { min: 1, max, item: range(limits) } }])),
      'hinges.byHeight': { list: { min: 1, max: HINGE_ROWS.max, item: { maxHeightMm: range(HINGE_ROWS.heightMm, { nullable: true }), hinges: range(HINGE_ROWS.hinges, { int: true }) } } },
    });
    // tabelele motorului acopera fiecare regula de constructie: raspuns sau dedusa, niciuna uitata
    expect([...Object.keys(fieldsOf('construction')), ...DERIVED_CONSTRUCTION].sort()).toEqual(paths(START_CONSTRUCTION as unknown as Groups).sort());
  });

  it('constructia: valorile de pornire sunt un raspuns bun; ce se deduce din gaurire se refuza', () => {
    const drop = (k: Groups) => Object.fromEntries(Object.entries(k).map(([g, fields]) => [g, Object.fromEntries(Object.entries(fields).filter(([f]) => !(DERIVED_CONSTRUCTION as readonly string[]).includes(`${g}.${f}`)))]));
    const answers = drop(START_CONSTRUCTION as unknown as Groups);
    expect(productionRulesSchema.parse({ construction: answers })).toEqual({ construction: answers });
    expect(resolveConstruction(answers)).toEqual(START_CONSTRUCTION);
    for (const path of DERIVED_CONSTRUCTION) expect([path, accepts({ construction: nested(path, read(START_CONSTRUCTION, path)) })]).toEqual([path, false]);
  });

  it('constructia: ce primeste schema ajunge neschimbat in motor, la ambele capete', () => {
    const through = (path: string, value: unknown) => [path, accepts({ construction: nested(path, value) }), read(resolveConstruction(nested(path, value)), path)];
    for (const [path, [min, max]] of Object.entries(CONSTRUCTION_LIMITS)) {
      // cantul gros nu poate fi mai subtire decat cel subtire: capatul de jos se probeaza langa el
      const beside = path === 'bands.thickMm' ? { bands: { thinMm: 0.3, thickMm: min } } : nested(path, min);
      expect([path, accepts({ construction: beside }), read(resolveConstruction(beside), path)]).toEqual([path, true, min]);
      expect(through(path, max)).toEqual([path, true, max]);
      for (const out of [min - 0.01, max + 0.01, null, String(min)]) expect([path, out, accepts({ construction: nested(path, out) })]).toEqual([path, out, false]);
    }
    for (const [path, options] of Object.entries(CONSTRUCTION_CHOICES)) for (const o of options) expect(through(path, o)).toEqual([path, true, o]);
    for (const path of CONSTRUCTION_SWITCHES) for (const on of [true, false]) expect(through(path, on)).toEqual([path, true, on]);
    expect(through('drawers.sideHeightsMm', [40, 500])).toEqual(['drawers.sideHeightsMm', true, [40, 500]]);
    expect(through('drawers.lengthsMm', [800, 200])).toEqual(['drawers.lengthsMm', true, [800, 200]]);
    const rows = [{ maxHeightMm: 200, hinges: 1 }, { maxHeightMm: 3000, hinges: 10 }, { maxHeightMm: null, hinges: 10 }];
    expect(through('hinges.byHeight', rows)).toEqual(['hinges.byHeight', true, rows]);
  });

  it('lista si masina: aceleasi campuri, limite, optiuni si modele de coduri ca in export-rules.ts', () => {
    const { BAND_CODE_PATTERN, DRILL_LIST, LIST_FORMATS, LIST_LIMITS, MACHINE_DIALECTS, MACHINE_LIMITS, PART_CODE_KEYS, PART_CODE_PATTERN, PROGRAM_NAMES, START_LIST_RULES, START_MACHINE_RULES } = production;
    const [part, band] = [PART_CODE_PATTERN, BAND_CODE_PATTERN].map((p): Field => ({ pattern: String(p) }));
    expect(fieldsOf('lists')).toEqual({
      format: { options: [...LIST_FORMATS] },
      programName: { options: [...PROGRAM_NAMES] },
      ...Object.fromEntries(PART_CODE_KEYS.map((k) => [`codes.${k}`, part])),
      ...Object.fromEntries(['bandThin', 'bandThick', 'bandDouble', 'backTexture'].map((k) => [k, band])),
      ...Object.fromEntries(Object.entries(LIST_LIMITS).map(([k, limits]) => [k, range(limits)])),
    });
    const drills: Field = { list: { min: 1, max: DRILL_LIST.max, item: range(DRILL_LIST.limits) } };
    expect(fieldsOf('machine')).toEqual({
      dialect: { options: [...MACHINE_DIALECTS] },
      onePass: { onOff: true },
      insideDown: { onOff: true },
      drills,
      edgeDrills: drills,
      ...Object.fromEntries(Object.entries(MACHINE_LIMITS).map(([k, limits]) => [k, range(limits)])),
    });
    // nicio regula din motor uitata, iar valorile de pornire sunt un raspuns bun si raman aceleasi
    expect(Object.keys(fieldsOf('lists')).map((p) => p.split('.')[0]).filter((k, i, all) => all.indexOf(k) === i).sort()).toEqual(Object.keys(START_LIST_RULES).sort());
    expect(Object.keys(fieldsOf('machine')).sort()).toEqual(Object.keys(START_MACHINE_RULES).sort());
    const start = { lists: START_LIST_RULES, machine: START_MACHINE_RULES };
    expect(productionRulesSchema.parse(start)).toEqual(start);
    expect([resolveOwn(start).lists, resolveOwn(start).machine]).toEqual([START_LIST_RULES, START_MACHINE_RULES]);
    for (const [k, [min, max]] of Object.entries(MACHINE_LIMITS)) for (const n of [min, max]) expect([k, accepts({ machine: { [k]: n } }), resolveOwn({ machine: { [k]: n } }).machine[k]]).toEqual([k, true, n]);
  });

  it('intrebarile sarite sunt doar id-uri: motorul nu le citeste', () => {
    expect(Object.keys(ALL_FIELDS).filter((p) => p.startsWith('later'))).toEqual(['later']);
    expect(resolveOwn({ later: ['band-thin'] })).toEqual(resolveOwn({}));
  });
});

/* limitele de scris se pot strange dupa ce o firma a raspuns: numarul ei se citeste la limita de azi, ca sa nu se loveasca nicio salvare de
   el. Versiunile ei nu trec pe aici: raman cu numarul inghetat */
describe('un numar salvat inainte ca limita lui sa se stranga (docs/23 §11)', () => {
  const { DRILL_LIST, LIST_LIMITS, MACHINE_LIMITS } = production;
  const row = (section: unknown) => ({ production: section, advanced: {} }) as never;
  const readBack = (section: unknown) => sectionsFromRow(row(section)).production as Rec;
  /** o sectiune cu FIECARE numar din tabelele motorului iesit din limita lui: sub ea (0) sau peste ea (1) */
  const beyond = (end: 0 | 1): Rec => {
    const out = ([lo, hi]: [number, number]) => (end ? hi + 1 : lo - 1);
    const values: [string, unknown][] = [
      ...Object.entries(LIMITS).map(([p, l]): [string, unknown] => [p, out(l)]),
      ...Object.entries(CONSTRUCTION_LIMITS).map(([p, l]): [string, unknown] => [`construction.${p}`, out(l)]),
      ...Object.entries(CONSTRUCTION_LISTS).map(([p, { limits }]): [string, unknown] => [`construction.${p}`, [out(limits), limits[0] + 10]]),
      ['construction.hinges.byHeight', [{ maxHeightMm: out(HINGE_ROWS.heightMm), hinges: out(HINGE_ROWS.hinges) }, { maxHeightMm: null, hinges: 5 }]],
      ...Object.entries(LIST_LIMITS).map(([k, l]): [string, unknown] => [`lists.${k}`, out(l)]),
      ...Object.entries(MACHINE_LIMITS).map(([k, l]): [string, unknown] => [`machine.${k}`, out(l)]),
      ['machine.drills', [out(DRILL_LIST.limits), 8]],
      ['machine.edgeDrills', [out(DRILL_LIST.limits)]],
    ];
    const section = {} as Rec;
    for (const [path, value] of values) {
      const keys = path.split('.');
      const group = keys.slice(0, -1).reduce<Rec>((o, k) => (o[k] ??= {}) as Rec, section);
      group[keys[keys.length - 1]] = value;
    }
    return section;
  };

  it.each([['sub limita', 0], ['peste limita', 1]] as const)('fiecare numar %s se citeste chiar la limita: trece de schema si ajunge asa in motor si in versiunea noua', (_name, end) => {
    const raw = beyond(end);
    const now = readBack(raw);
    const issues = productionRulesSchema.safeParse(raw).error?.issues ?? [];
    // toate numerele, nu doar cateva: cele cu limita, cate unul din fiecare lista, doua din randul balamalelor
    expect(new Set(issues.map((i) => i.path.join('.'))).size).toBe([LIMITS, CONSTRUCTION_LIMITS, LIST_LIMITS, MACHINE_LIMITS, CONSTRUCTION_LISTS].reduce((n, t) => n + Object.keys(t).length, 0) + 4);
    expect(productionRulesSchema.safeParse(now)).toEqual({ success: true, data: now });
    // constructia, lista si masina: exact ce ia motorul si din numarul salvat, deci pretul nu se schimba prin citire.
    // Burghiele de cant ies toate din limite: raman cele de pornire, trecute la ce nu a spus firma
    const [k, kNow] = [raw, now].map((production) => constructionOfSections({ production, advanced: {} }));
    const [fromRaw, fromNow] = [resolveOwn(raw, k), resolveOwn(now, kNow)];
    expect([kNow, fromNow.lists, fromNow.machine]).toEqual([k, fromRaw.lists, { ...fromRaw.machine, assumed: ['edgeDrills'] }]);
    for (const [path, limits] of Object.entries(LIMITS)) expect([path, at(now as Groups, path), at(fromNow, path)]).toEqual([path, limits[end], limits[end]]);
    expect(frozenProductionRules(row(raw), k)).toEqual({ ...fromNow, frozen: true });
  });

  it('burghiele: un diametru iesit din limite nu devine altul, ci lipseste; lista ramasa goala dispare', () => {
    for (const end of [0, 1] as const) expect(readBack({ machine: { drills: (beyond(end).machine as Rec).drills, edgeDrills: (beyond(end).machine as Rec).edgeDrills } })).toEqual({ machine: { drills: [8] } });
  });

  it('ce incape in limite iese neatins, chiar acelasi obiect; ce nu e numar nu se atinge', () => {
    const { rules, construction } = { rules: START, construction: START_CONSTRUCTION };
    for (const section of [{}, { ...rules, construction }, { hand: { countersinkMm: null }, joinery: { camDepthMm: null }, later: ['band-thin'] }, { joinery: 'x', shelves: [1], altceva: { n: 9_999 } }]) expect(readBack(section)).toBe(section);
  });
});

describe('de unde vin regulile unui calcul (docs/23)', () => {
  const row = (section: unknown) => ({ production: section }) as never;

  it('snapshotProduction: sectiunea inghetata; lipsa sau stricata = null; {} = inghetata cu toate implicite', () => {
    for (const old of [undefined, null, 'text', 3, [], {}, { production: null }, { production: undefined }, { production: [] }, { production: 'x' }]) {
      expect([old, snapshotProduction(old)]).toEqual([old, null]);
    }
    expect(snapshotProduction({ catalog: {}, production: {} })).toEqual({});
    expect(snapshotProduction({ production: { hinges: { cupEdgeMm: 6 } } })).toEqual({ hinges: { cupEdgeMm: 6 } });
  });

  it('companyProductionRules: fara nicio regula schimbata = DEFAULT, altfel COMPANY', () => {
    for (const none of [null, row({}), row(null), row({ joinery: {} }), row({ joinery: {}, hinges: {} })]) expect(companyProductionRules(none).source).toBe('DEFAULT');
    expect(companyProductionRules(row({ joinery: {}, hinges: { endMm: 110 } }))).toEqual({ rules: { joinery: {}, hinges: { endMm: 110 } }, source: 'COMPANY' });
    // acelasi cititor ca restul regulilor: sectiunea lipsa a unui rand vechi e {}
    expect(sectionsFromRow(null).production).toEqual({});
  });

  // docs/23 §11: ce a raspuns firma in ecranul intrebarilor
  const ANSWERS = { joinery: { grid: 'EVEN' }, hand: { countersinkMm: null }, construction: { fronts: { gapMm: 4 } }, lists: { codes: { SIDE_LEFT: 'LAT' } }, machine: { drills: [5, 8] }, later: ['band-thin'] };

  it('companyProductionRules: grupele de constructie intra doar in calculul facut cu ele; intrebarile sarite, niciodata', () => {
    const { later: _later, ...withoutLater } = ANSWERS;
    expect(companyProductionRules(row(ANSWERS), START_CONSTRUCTION)).toEqual({ rules: withoutLater, source: 'COMPANY' });
    // fara constructie (proiect 'v1', versiune veche): exact ce ar fi primit motorul inainte de ele
    expect(companyProductionRules(row(ANSWERS))).toEqual({ rules: { joinery: { grid: 'EVEN' }, hand: { countersinkMm: null } }, source: 'COMPANY' });
    const only = { construction: ANSWERS.construction, lists: ANSWERS.lists, later: ANSWERS.later };
    expect([companyProductionRules(row(only), START_CONSTRUCTION).source, companyProductionRules(row(only))]).toEqual(['COMPANY', { rules: {}, source: 'DEFAULT' }]);
    // o intrebare sarita sau o grupa goala nu e un raspuns; „nu facem” (null) e
    for (const none of [{ later: ['band-thin'] }, { construction: {} }, { construction: { fronts: {} }, lists: { codes: {} } }]) expect(companyProductionRules(row(none), START_CONSTRUCTION).source).toBe('DEFAULT');
    expect(companyProductionRules(row({ hand: { countersinkMm: null } }), START_CONSTRUCTION).source).toBe('COMPANY');
  });

  it('frozenProductionRules: cu constructia, toate regulile (si lista, masina, null-urile) si semnul; raman aceleasi la citire', () => {
    const frozen = JSON.parse(JSON.stringify(frozenProductionRules(row(ANSWERS), START_CONSTRUCTION))) as Rec;
    const { frozen: sign, ...rules } = frozen;
    expect([sign, rules]).toEqual([true, resolveOwn(ANSWERS)]);
    expect(rules).toMatchObject({ joinery: { grid: 'EVEN', seen: 'SAME' }, hand: { countersinkMm: null, backScrewStepMm: 100 }, lists: { format: 'SHEET14', codes: { SIDE_LEFT: 'LAT', OTHER: 'PIESA' } }, machine: { drills: [5, 8], dialect: 'STANDARD' } });
    // constructia sta in fotografia de pret, intrebarile sarite nicaieri
    expect(Object.keys(frozen).filter((k) => k === 'construction' || k === 'later')).toEqual([]);
    const again = production.resolveProductionRules(rules as production.ProductionRulesInput, { construction: START_CONSTRUCTION, frozen: true });
    expect(again).toEqual(rules);
    // „fata dinauntru in jos” nu se salveaza: motorul o deduce din masina firmei. In fotografie apare, iar citirea o regaseste la fel
    const weeke = JSON.parse(JSON.stringify(frozenProductionRules(row({ machine: { dialect: 'WEEKE', onePass: true, insideDown: true } }), START_CONSTRUCTION))) as Rec;
    expect(weeke.files).toMatchObject({ insideDown: true });
    const { frozen: _sign, ...read } = weeke;
    expect(production.resolveProductionRules(weeke as production.ProductionRulesInput, { construction: START_CONSTRUCTION, frozen: true })).toEqual(read);
    // o regula aparuta dupa inghetare nu intra intr-o versiune care nu o avea
    const older = { ...rules, joinery: Object.fromEntries(Object.entries(rules.joinery as Rec).filter(([k]) => k !== 'seen')) };
    expect(production.resolveProductionRules(older as production.ProductionRulesInput, { construction: START_CONSTRUCTION, frozen: true }).joinery).not.toHaveProperty('seen');
  });

  it('frozenProductionRules: fara constructie, fotografia ramane cea dinainte, fara semn si fara grupele noi', () => {
    for (const section of [{}, { joinery: { frontMm: 45 }, hinges: { cupDepthMm: null } }, ANSWERS]) {
      const frozen = frozenProductionRules(row(section), undefined);
      expect(frozen).toEqual(resolve(section));
      expect(Object.keys(frozen).filter((k) => ['frozen', 'construction', 'lists', 'machine', 'later'].includes(k))).toEqual([]);
    }
    expect(frozenProductionRules(null, undefined)).toEqual(DEFAULTS);
  });

  describe('versiunea inghetata', () => {
    const version = (priceSnapshot: unknown, createdAt = '2026-07-22T10:00:00.000Z') =>
      ({ data: { camere: [], corpuri: [], extra: [], ajustari: {} }, priceSnapshot, createdAt: new Date(createdAt) }) as never;
    const snap = (extra: Rec = {}) => ({ catalog: { pal: [] }, resolved: { rules: {} }, warnings: [], ...extra });

    it('regulile din fotografia ei; regulile de acum ale firmei nici nu se citesc', async () => {
      const read = jest.fn(async () => row({ joinery: { frontMm: 50 } }));
      const out = await versionProductionInput(version(snap({ production: { joinery: { frontMm: 40 } } })), read);
      expect([out.source, out.rules]).toEqual(['VERSION', { joinery: { frontMm: 40 } }]);
      // {} inghetat = toate implicite la inghetare, chiar daca firma le-a schimbat intre timp
      const frozenDefaults = await versionProductionInput(version(snap({ production: {} })), read);
      expect([frozenDefaults.source, frozenDefaults.rules]).toEqual(['VERSION', {}]);
      expect(read).not.toHaveBeenCalled();
    });

    it('versiune de dinainte de docs/23: regulile de acum ale firmei, altfel cele implicite', async () => {
      const own = await versionProductionInput(version(snap()), async () => row({ joinery: { frontMm: 50 } }));
      expect([own.source, own.rules]).toEqual(['COMPANY', { joinery: { frontMm: 50 } }]);
      const none = await versionProductionInput(version(snap()), async () => null);
      expect([none.source, none.rules]).toEqual(['DEFAULT', {}]);
    });

    it('docs/23 §11: constructia versiunii vine din fotografia ei; regulile de acum ale firmei nici nu se citesc', async () => {
      const read = jest.fn(async () => row(ANSWERS));
      const mine = { ...START_CONSTRUCTION, fronts: { ...START_CONSTRUCTION.fronts, gapMm: 5 } };
      const section = JSON.parse(JSON.stringify(frozenProductionRules(row({ joinery: { frontMm: 45 } }), mine))) as Rec;
      const out = await versionProductionInput(version(snap({ rules: { construction: mine }, production: section })), read);
      expect([out.source, out.rules, out.eng.resolved.rules.construction]).toEqual(['VERSION', section, mine]);
      expect([(out.rules as Rec).frozen, read.mock.calls.length]).toEqual([true, 0]);
    });

    it('docs/23 §11: o versiune fara constructie intra in motor exact ca inainte, orice a raspuns firma intre timp', async () => {
      const section = { joinery: { frontMm: 40 } };
      const own = await versionProductionInput(version(snap({ rules: {}, production: section })), async () => row(ANSWERS));
      expect([own.source, own.rules, own.eng.resolved.rules.construction]).toEqual(['VERSION', section, undefined]);
      // fara sectiunea ei ia regulile de acum ale firmei, dar numai pe cele care existau pentru ea
      const none = await versionProductionInput(version(snap({ rules: {} })), async () => row({ ...ANSWERS, joinery: { frontMm: 50 } }));
      expect([none.source, none.rules]).toEqual(['COMPANY', { joinery: { frontMm: 50 }, hand: { countersinkMm: null } }]);
      const skipped = await versionProductionInput(version(snap({ rules: {} })), async () => row({ construction: ANSWERS.construction, later: ANSWERS.later }));
      expect([skipped.source, skipped.rules]).toEqual(['DEFAULT', {}]);
    });

    it('versiunea inghetata inainte de regulile de asezare de acum primeste semnul asezarii vechi, doar la citire', async () => {
      const corpuri = [{ id: 'a', tip: 'buc_baza' }, { id: 'b', tip: 'dor_dulap' }];
      const stored = (priceSnapshot: unknown) => ({ ...(version(priceSnapshot) as object), data: { camere: [], corpuri, extra: [], ajustari: {} } }) as never;
      const marks = async (priceSnapshot: unknown) => (await versionProductionInput(stored(priceSnapshot), async () => null)).draft.corpuri.map((c) => (c as Rec).asezareVeche);
      for (const old of [snap(), snap({ production: {} }), snap({ arrangement: 1 }), snap({ arrangement: 'x' }), null]) {
        expect([old, versionDraft(stored(old)).corpuri.map((c) => (c as Rec).asezareVeche)]).toEqual([old, [true, true]]);
      }
      expect(await marks(snap())).toEqual([true, true]);
      expect(await marks(snap({ arrangement: production.ARRANGEMENT_VERSION }))).toEqual([undefined, undefined]);
      // datele din baza nu se ating
      expect(corpuri).toEqual([{ id: 'a', tip: 'buc_baza' }, { id: 'b', tip: 'dor_dulap' }]);
    });

    it('ziua versiunii e cea de la Bucuresti; datele motorului vin din fotografie', async () => {
      const out = await versionProductionInput(version(snap(), '2026-12-24T22:30:00.000Z'), async () => null);
      expect(out.day).toBe('2026-12-25');
      expect(out.eng.catalog).toEqual({ pal: [] });
      expect(out.draft).toEqual({ camere: [], corpuri: [], extra: [], ajustari: {} });
    });
  });
});
