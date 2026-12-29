import { production } from '@marketplace/pricing';
import { productionRulesSchema } from '@marketplace/shared';
import { sectionsFromRow } from '../catalog-resolver.service';
import { companyProductionRules, snapshotProduction, versionDraft, versionProductionInput } from './production-rules';

/* docs/23 — regulile de gaurire sunt scrise in doua locuri: schema cererii (packages/shared, ce se poate salva) si motorul
   (@marketplace/pricing, ce stie sa calculeze). Fara aceasta comparatie, o limita schimbata intr-un singur loc ar fi salvata
   si apoi taiata pe tacute de motor (alte gauri decat cele cerute). */
type Rec = Record<string, unknown>;
type Groups = Record<string, Rec>;
const DEFAULTS = production.DEFAULT_PRODUCTION_RULES as unknown as Groups;
const LIMITS = production.PRODUCTION_RULE_LIMITS;
// reguli fara valoare implicita (randul din spate al politelor, picioarele, lucrul de mana): lipsesc pana le scrie firma
const OPTIONAL: readonly string[] = production.OPTIONAL_PRODUCTION_RULES;
const resolve = (input: unknown) => production.resolveProductionRules(input as production.ProductionRulesInput) as unknown as Groups;

// listele de optiuni exportate de motor, pe campul lor
const ENGINE_OPTIONS: Record<string, readonly string[]> = {
  'joinery.system': production.JOINERY_SYSTEMS,
  'joinery.grid': production.JOINT_GRIDS,
  'joinery.dowels': production.DOWEL_MODES,
  'joinery.camFace': production.CAM_FACES,
  'joinery.boxJoint': production.BOX_JOINTS,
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

/** campurile schemei: optiunile (enum), limitele (numar), intreg / poate lipsi (null), „da” sau nimic (flag) */
interface Field {
  options?: readonly string[];
  range?: [number | null, number | null];
  int?: boolean;
  nullable?: boolean;
  flag?: boolean;
}
interface ZodLike {
  _def: { typeName: string; value?: unknown };
  unwrap(): ZodLike;
  shape: Record<string, ZodLike>;
  options: string[];
  minValue: number | null;
  maxValue: number | null;
  isInt: boolean;
}
function schemaFields(): Record<string, Field> {
  const out: Record<string, Field> = {};
  const field = (t: ZodLike): Field => {
    if (t._def.typeName === 'ZodOptional') return field(t.unwrap());
    if (t._def.typeName === 'ZodNullable') return { ...field(t.unwrap()), nullable: true };
    if (t._def.typeName === 'ZodEnum') return { options: t.options };
    if (t._def.typeName === 'ZodNumber') return { range: [t.minValue, t.maxValue], int: t.isInt };
    if (t._def.typeName === 'ZodLiteral' && t._def.value === true) return { flag: true };
    throw new Error(`camp necunoscut in schema: ${t._def.typeName}`);
  };
  for (const [group, g] of Object.entries((productionRulesSchema as unknown as ZodLike).shape))
    for (const [key, t] of Object.entries(g.unwrap().shape)) out[`${group}.${key}`] = field(t);
  return out;
}
const FIELDS = schemaFields();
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
    expect(Object.keys(FIELDS).sort()).toEqual([...paths(DEFAULTS), ...OPTIONAL].sort());
    // fiecare camp numeric are limite in motor, fiecare camp cu optiuni are lista lui, niciunul nu e uitat
    const numeric = Object.keys(FIELDS).filter((p) => FIELDS[p].range);
    const choices = Object.keys(FIELDS).filter((p) => FIELDS[p].options);
    const flags = Object.keys(FIELDS).filter((p) => FIELDS[p].flag);
    expect(numeric.sort()).toEqual(Object.keys(LIMITS).sort());
    expect(choices.sort()).toEqual(Object.keys(ENGINE_OPTIONS).sort());
    expect(flags).toEqual(['hand.worktopFromBelow']);
    expect(numeric.length + choices.length + flags.length).toBe(Object.keys(FIELDS).length);
  });

  it('regulile optionale: lipsesc din regulile intregi pana le scrie firma, si dispar cand sunt scoase', () => {
    for (const path of OPTIONAL) {
      expect([path, at(DEFAULTS, path), at(resolve({}), path)]).toEqual([path, undefined, undefined]);
      const value = FIELDS[path].flag ? true : LIMITS[path][0];
      expect([path, accepted(path, value), at(resolve(only(path, value)), path)]).toEqual([path, true, value]);
      // „nu” se scrie scotand campul: nici null, nici false nu se salveaza
      for (const none of [null, false]) expect([path, accepted(path, none), JSON.stringify(resolve(only(path, none)))]).toEqual([path, false, JSON.stringify(DEFAULTS)]);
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
  });

  it('limitele numerice: capetele sunt acceptate si raman in motor, un pas in afara e refuzat (motorul il taie la limita)', () => {
    for (const [path, [min, max]] of Object.entries(LIMITS)) {
      expect([path, FIELDS[path].range]).toEqual([path, [min, max]]);
      const step = FIELDS[path].int ? 1 : 0.01;
      expect([path, accepted(path, min), accepted(path, max)]).toEqual([path, true, true]);
      expect([path, accepted(path, min - step), accepted(path, max + step)]).toEqual([path, false, false]);
      expect([path, at(resolve(only(path, min)), path), at(resolve(only(path, max)), path)]).toEqual([path, min, max]);
      expect([path, at(resolve(only(path, min - step)), path), at(resolve(only(path, max + step)), path)]).toEqual([path, min, max]);
    }
    // pozitiile in plus ale politelor sunt un numar intreg
    expect(accepted('shelves.extraPositions', 2.5)).toBe(false);
  });

  it('optiunile: aceeasi lista, in aceeasi ordine; fiecare ajunge neschimbata in motor, alta e refuzata', () => {
    for (const [path, options] of Object.entries(ENGINE_OPTIONS)) {
      expect([path, FIELDS[path].options]).toEqual([path, [...options]]);
      for (const o of options) expect([path, accepted(path, o), at(resolve(only(path, o)), path)]).toEqual([path, true, o]);
      expect([path, accepted(path, 'ALTCEVA'), at(resolve(only(path, 'ALTCEVA')), path)]).toEqual([path, false, at(DEFAULTS, path)]);
    }
  });

  it('null („dupa grosimea placii”) exact pe aceleasi campuri; pe celelalte e refuzat, iar motorul ramane pe implicit', () => {
    const nullable = Object.keys(FIELDS).filter((p) => FIELDS[p].nullable);
    expect(nullable.sort()).toEqual(['hinges.cupDepthMm', 'joinery.camDepthMm', 'sliding.heightDeductionMm']);
    for (const path of Object.keys(LIMITS)) {
      expect([path, accepted(path, null)]).toEqual([path, nullable.includes(path)]);
      // motorul: null ramane null doar unde are inteles; in rest valoarea implicita, nu o gaura de adancime 0
      expect([path, at(resolve(only(path, null)), path)]).toEqual([path, nullable.includes(path) ? null : at(DEFAULTS, path)]);
    }
  });

  it('un camp sau o grupa necunoscuta e refuzata de schema (nu se salveaza ceva ce motorul nu citeste)', () => {
    expect(productionRulesSchema.safeParse({ joinery: { altceva: 1 } }).success).toBe(false);
    expect(productionRulesSchema.safeParse({ altceva: {} }).success).toBe(false);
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
