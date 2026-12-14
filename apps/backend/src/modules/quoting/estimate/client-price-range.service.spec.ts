import { buildEngineCatalog } from '@marketplace/pricing';
import { CLIENT_RANGE_EXTRA_WIDEN, QUOTING_ONBOARDING_PROPOSED } from '@marketplace/shared';
import { ClientPriceRangeService, clientRange, hasRequiredPrices, platformRangeSections } from './client-price-range.service';
import { referenceEngine } from './reference-catalog';

/* OR-8b (D-OR-21): intervalul orientativ pentru client — regulile platformei, rotunjirea, „nimic” fara preturi. */
describe('intervalul clientului — partile pure', () => {
  it('regulile: manopera B (procentele platformei), adaosul si TVA-ul propuse de asistent', () => {
    const s = platformRangeSections();
    expect(s.labour.labourPricedBy).toBe('B');
    expect(s.simple.vatRate).toBe(QUOTING_ONBOARDING_PROPOSED.vatRate);
    expect(s.simple.markup).toEqual({ base: 0.3, materials: 0.3, hardware: 0.3, labour: 0.3 });
  });

  it('largit (increderea + latimea platformei) si rotunjit la 1.000 lei, in afara', () => {
    expect(clientRange(20_000, 30_000, 0)).toEqual({ low: Math.floor((20_000 * (1 - CLIENT_RANGE_EXTRA_WIDEN)) / 1000) * 1000, high: Math.ceil((30_000 * (1 + CLIENT_RANGE_EXTRA_WIDEN)) / 1000) * 1000 });
    const r = clientRange(12_345, 12_345, 0.25);
    expect(r.low % 1000).toBe(0);
    expect(r.high % 1000).toBe(0);
    expect(r.low).toBeLessThan(12_345 * 0.65);
    expect(r.high).toBeGreaterThan(12_345 * 1.35);
    expect(clientRange(100, 200, 0.9).low).toBe(0);
  });

  it('catalogul de referinta (doar o placa) nu are preturile necesare → nimic', () => {
    expect(hasRequiredPrices(referenceEngine())).toBe(false);
    const empty = buildEngineCatalog({ supplierItems: [], selections: [], companyItems: [], roleDefaults: [], sections: platformRangeSections(), rates: { eurRate: 5, eurRateUpdatedAt: null }, recipeSet: 'v2' } as never);
    expect(hasRequiredPrices(empty)).toBe(false);
  });
});

describe('ClientPriceRangeService.forRequest', () => {
  const rooms = [{ id: 'r1', roomType: 'KITCHEN', flowVersion: 5, needsDesignHelp: false, answers: { layout: 'STRAIGHT', dimensions: { runA: 3, ceilingHeight: 2.6 } } }];
  const make = (enabled: string | null, items: unknown[] = []) => {
    const prisma = {
      systemSetting: { findUnique: jest.fn().mockResolvedValue(enabled === null ? null : { value: enabled }) },
      supplierCatalogItem: { findMany: jest.fn().mockResolvedValue(items) },
      quantityRecipe: { findMany: jest.fn().mockResolvedValue([]) },
      catalogRole: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const engine = { price: jest.fn() };
    const resolver = { platformRates: jest.fn().mockResolvedValue({ eurRate: 5, eurRateUpdatedAt: null }) };
    return { svc: new ClientPriceRangeService(prisma as never, resolver as never, engine as never), engine, prisma };
  };

  it.each([[null], ['false'], ['']])('comutatorul %j → nimic, fara calcul si fara catalog', async (v) => {
    const { svc, engine, prisma } = make(v);
    await expect(svc.forRequest('req', 1, rooms)).resolves.toEqual({ range: null, partial: false });
    expect(engine.price).not.toHaveBeenCalled();
    expect(prisma.supplierCatalogItem.findMany).not.toHaveBeenCalled();
  });

  it('pornit, catalogul comun gol (depozitul nu are preturi reale) → nimic', async () => {
    const { svc, engine } = make('true');
    await expect(svc.forRequest('req', 1, rooms)).resolves.toEqual({ range: null, partial: false });
    expect(engine.price).not.toHaveBeenCalled();
  });
});
