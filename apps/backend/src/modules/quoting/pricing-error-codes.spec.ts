import {
  MAX_ZONE_CELLS, MAX_ZONE_COLUMNS, MAX_ZONE_DRAWERS, MAX_ZONE_RAILS, MAX_ZONE_SHELVES, MAX_ZONE_SHOE_SHELVES, MAX_ZONE_TOTAL, ZONE_FILLS, ZONE_TYPES,
  MAX_CABINET_COUNT as ENGINE_MAX_CABINET_COUNT, MAX_CABINET_FRONTS as ENGINE_MAX_CABINET_FRONTS, MAX_RECIPE_LINES, PRICING_ERROR_CODES, PricingInputError, RECIPES_V1, RECIPES_V2_ADDITIONS,
} from '@marketplace/pricing';
import {
  MAX_ZONE_CELLS as SCHEMA_MAX_ZONE_CELLS, MAX_ZONE_COLUMNS as SCHEMA_MAX_ZONE_COLUMNS, MAX_ZONE_COUNTS, MAX_ZONE_TOTAL as SCHEMA_MAX_ZONE_TOTAL, QUOTING_ZONE_FILLS, QUOTING_ZONE_TYPES,
  MAX_CABINET_COUNT as SCHEMA_MAX_CABINET_COUNT, MAX_CABINET_FRONTS as SCHEMA_MAX_CABINET_FRONTS, PRICING_INPUT_ERROR_CODES, QUOTING_RECIPES_MAX, QUOTING_RECIPE_LINES_MAX,
} from '@marketplace/shared';
import { priceDraft } from './quoting-projects.service';

// codurile din details.pricing ale unui 400 la calcul: lista din shared (contractul API) = lista motorului
describe('codurile de eroare ale motorului de pret', () => {
  it('lista din shared e aceeasi cu a motorului (inclusiv TOO_MANY_PIECES)', () => {
    expect([...PRICING_INPUT_ERROR_CODES].sort()).toEqual([...PRICING_ERROR_CODES].sort());
    expect(PRICING_INPUT_ERROR_CODES).toContain('TOO_MANY_PIECES');
  });

  it('limita pe corp (usi / sertare / polite) e aceeasi in schema ciornei si in motor (runda 3)', () => {
    expect(PRICING_INPUT_ERROR_CODES).toContain('CABINET_COUNT_TOO_LARGE');
    expect(SCHEMA_MAX_CABINET_COUNT).toBe(ENGINE_MAX_CABINET_COUNT);
    expect(ENGINE_MAX_CABINET_COUNT).toBe(50);
  });

  it('OR-Z: limitele zonelor sunt aceleasi in schema ciornei si in motor', () => {
    expect([SCHEMA_MAX_ZONE_COLUMNS, SCHEMA_MAX_ZONE_CELLS, SCHEMA_MAX_ZONE_TOTAL]).toEqual([MAX_ZONE_COLUMNS, MAX_ZONE_CELLS, MAX_ZONE_TOTAL]);
    expect(MAX_ZONE_COUNTS).toEqual({ DRAWERS: MAX_ZONE_DRAWERS, SHELVES: MAX_ZONE_SHELVES, HANGING: MAX_ZONE_RAILS, SHOE_RACK: MAX_ZONE_SHOE_SHELVES });
    expect([...QUOTING_ZONE_TYPES]).toEqual([...ZONE_TYPES]);
    expect([...QUOTING_ZONE_FILLS]).toEqual([...ZONE_FILLS]);
  });

  it('camerele cu acelasi id au codul lor in ambele liste (runda 4)', () => {
    expect(PRICING_INPUT_ERROR_CODES).toContain('DUPLICATE_ROOM_ID');
    expect(PRICING_ERROR_CODES).toContain('DUPLICATE_ROOM_ID');
    // si limita pe corp.fronts e aceeasi in schema si in motor
    expect(SCHEMA_MAX_CABINET_FRONTS).toBe(ENGINE_MAX_CABINET_FRONTS);
    expect(ENGINE_MAX_CABINET_FRONTS).toBe(200);
  });

  it('limita de linii rezolvate a motorului acopera setul platformei plus codurile permise ale firmei (runda 5)', () => {
    expect(PRICING_INPUT_ERROR_CODES).toContain('TOO_MANY_RECIPE_LINES');
    expect(PRICING_ERROR_CODES).toContain('TOO_MANY_RECIPE_LINES');
    const platforma = [...RECIPES_V1, ...RECIPES_V2_ADDITIONS].reduce((s, r) => s + r.lines.length, 0);
    // o firma la limita de coduri (pe ambele seturi) poate calcula; loc ramas pentru cateva retete ale platformei din Admin
    expect(MAX_RECIPE_LINES).toBeGreaterThanOrEqual(platforma + QUOTING_RECIPES_MAX * QUOTING_RECIPE_LINES_MAX);
    expect([platforma, QUOTING_RECIPES_MAX, QUOTING_RECIPE_LINES_MAX, MAX_RECIPE_LINES]).toEqual([65, 100, 50, 6_000]);
  });

  it('PricingInputError devine 400 VALIDATION_ERROR cu codul in details.pricing', () => {
    const eng = { catalog: {}, resolved: {} } as never;
    const draft = { camere: [], corpuri: [], extra: [], ajustari: {} } as never;
    const pricing = jest.requireActual('@marketplace/pricing') as { cutListV2: unknown };
    const spy = jest.spyOn(pricing as { cutListV2: (...a: unknown[]) => unknown }, 'cutListV2');
    spy.mockImplementation(() => {
      throw new PricingInputError('TOO_MANY_PIECES', 'prea multe piese');
    });
    try {
      let caught: unknown;
      try {
        priceDraft(draft, eng, '2026-12-10');
      } catch (e) {
        caught = e;
      }
      expect((caught as { getStatus: () => number }).getStatus()).toBe(400);
      expect((caught as { getResponse: () => unknown }).getResponse()).toMatchObject({ code: 'VALIDATION_ERROR', details: { pricing: 'TOO_MANY_PIECES' } });
    } finally {
      spy.mockRestore();
    }
  });
});
