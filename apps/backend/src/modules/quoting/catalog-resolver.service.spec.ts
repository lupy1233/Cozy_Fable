import { catalogRowsFromLegacy, priceSnapshot, ratesFromLegacySettings, resolveConstruction, START_CONSTRUCTION, type EngineCatalog } from '@marketplace/pricing';
import { costKeys } from '../../test/cost-sweep';
import { goldenCatalog } from '../../test/quoting-fixtures';
import { CatalogResolverService } from './catalog-resolver.service';
import { ClientPriceRangeService } from './estimate/client-price-range.service';
import { referenceEngine } from './estimate/reference-catalog';

/* docs/23 §11 — poarta regulilor de constructie, fara baza de date (tabelele sunt in memorie): proiectele 'v2' ale firmei le primesc, din
   aceeasi citire cu regulile de gaurire; proiectele 'v1', catalogul de referinta si intervalul clientului raman la geometria dinainte. */
type Rec = Record<string, unknown>;
const COMPANY = 'firma-1';
const golden = goldenCatalog();
const legacy = catalogRowsFromLegacy(golden as never, { newId: (id) => `rand-${id}` });
const rowOf = (production: unknown, advanced: Rec = {}) => ({ companyId: COMPANY, ...legacy.sections, advanced: { ...legacy.sections.advanced, ...advanced }, production, updatedAt: new Date('2026-12-30T08:00:00Z') });

function setup(row: Rec | null) {
  const tables = () => ({
    companyCatalogSelection: { findMany: jest.fn(async () => []) },
    companyCatalogItem: { findMany: jest.fn(async () => legacy.companyItems) },
    companyRoleDefault: { findMany: jest.fn(async () => legacy.roleDefaults) },
    quantityRecipe: { findMany: jest.fn(async () => []) },
    catalogRole: { findMany: jest.fn(async () => legacy.companyItems.map((c) => ({ code: c.roleCode, group: c.group }))) },
    systemSetting: { findUnique: jest.fn(async () => null) },
    companyPricingRules: { findUnique: jest.fn(async () => row) },
  });
  const [prisma, tx] = [tables(), tables()];
  return { resolver: new CatalogResolverService(prisma as never), prisma, tx };
}
const rates = ratesFromLegacySettings(golden.setari);
const construction = (eng: EngineCatalog) => eng.resolved.rules.construction;
const ANSWERS = { joinery: { grid: 'SNAP32' }, runners: { ball: 'BALL_45' }, construction: { fronts: { gapMm: 5 }, legs: { kitchenMm: 110 } }, lists: { codes: { SIDE_LEFT: 'LAT' } }, later: ['band-thin'] };

describe('regulile de constructie in calculul viu (docs/23 §11)', () => {
  it("un proiect 'v2' le primeste, cu ce se deduce din gaurire, iar regulile vechi cu acelasi inteles le urmeaza", async () => {
    const { rules } = (await setup(rowOf(ANSWERS)).resolver.resolve(COMPANY, 'v2')).resolved;
    expect(rules.construction).toEqual(resolveConstruction(ANSWERS.construction, legacy.sections.advanced, { grid: 'SNAP32', runner: 'BALL_45' }));
    expect(rules.construction).toMatchObject({ fronts: { gapMm: 5 }, legs: { kitchenMm: 110 }, joints: { layout: 'GRID' }, drawers: { box: 'BALL' } });
    expect([rules.frontGapMm, rules.plinthHeightKitchenMm]).toEqual([5, 110]);
  });

  it('firma fara reguli salvate lucreaza cu valorile de pornire; ce schimbase la „Avansat” ramane raspunsul ei pana raspunde altfel', async () => {
    expect(construction(await setup(null).resolver.resolve(COMPANY, 'v2'))).toEqual(START_CONSTRUCTION);
    const gap = async (production: unknown) => construction(await setup(rowOf(production, { frontGapMm: 2 })).resolver.resolve(COMPANY, 'v2'))?.fronts.gapMm;
    expect([await gap({}), await gap({ construction: { fronts: { gapMm: 3 } } })]).toEqual([2, 3]);
  });

  it("un proiect 'v1' (aplicatia veche) nu le primeste: acelasi catalog, orice a raspuns firma", async () => {
    const read = async (production: unknown) => setup(rowOf(production)).resolver.resolve(COMPANY, 'v1', undefined, rates);
    const [plain, answered] = [await read({}), await read(ANSWERS)];
    expect(construction(answered)).toBeUndefined();
    expect(JSON.stringify(priceSnapshot(answered))).toBe(JSON.stringify(priceSnapshot(plain)));
  });

  it('corpul nou al firmei (raspunsul proiectului): exact constructia cu care se calculeaza ciorna, fara sa se citeasca vreun articol sau pret; null la „v1”', async () => {
    const rows = [null, rowOf({}), rowOf(ANSWERS), rowOf({ runners: { ball: 'BALL_45' } }), rowOf({ construction: { drawers: { box: 'METAL' } } }, { frontGapMm: 2, joinery: 'demontabil' })];
    for (const row of rows) {
      const { resolver, prisma } = setup(row);
      const own = await resolver.construction(COMPANY, 'v2');
      expect(prisma.companyCatalogItem.findMany).not.toHaveBeenCalled();
      expect(own).toEqual(construction(await resolver.resolve(COMPANY, 'v2')));
      expect([own?.sizes.baseH, costKeys(own)]).toEqual([750, []]);
      expect(await resolver.construction(COMPANY, 'v1')).toBeNull();
    }
  });

  it('resolveWithRules: randul de reguli e chiar cel din care s-a facut catalogul — o singura citire, prin conexiunea primita', async () => {
    const row = rowOf(ANSWERS);
    const { resolver, prisma, tx } = setup(row);
    const out = await resolver.resolveWithRules(COMPANY, 'v2', tx as never);
    expect(out.rules).toBe(row);
    expect(tx.companyPricingRules.findUnique).toHaveBeenCalledTimes(1);
    for (const table of Object.values(prisma)) for (const read of Object.values(table)) expect(read).not.toHaveBeenCalled();
    expect(JSON.stringify(out.eng)).toBe(JSON.stringify(await resolver.resolve(COMPANY, 'v2', tx as never)));
  });
});

describe('ce ramane la geometria dinainte (docs/23 §11)', () => {
  it('catalogul de referinta al platformei: orele unei cereri', () => {
    expect(construction(referenceEngine())).toBeUndefined();
  });

  it('intervalul de pret al clientului: preturile catalogului comun, regulile platformei', async () => {
    const items = legacy.companyItems.map((c) => ({ ...c, isActive: true, updatedAt: new Date('2026-12-01T00:00:00Z') }));
    const prisma = { ...setup(null).prisma, supplierCatalogItem: { findMany: async () => items } };
    const resolver = { platformRates: async () => rates };
    const { eng } = await new ClientPriceRangeService(prisma as never, resolver as never, {} as never).platformCatalog();
    expect(eng?.items.length).toBeGreaterThan(5);
    expect(construction(eng!)).toBeUndefined();
  });
});
