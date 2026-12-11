import { MAX_CABINET_COUNT as ENGINE_MAX_CABINET_COUNT, MAX_CABINET_FRONTS as ENGINE_MAX_CABINET_FRONTS, PRICING_ERROR_CODES, PricingInputError } from '@marketplace/pricing';
import { MAX_CABINET_COUNT as SCHEMA_MAX_CABINET_COUNT, MAX_CABINET_FRONTS as SCHEMA_MAX_CABINET_FRONTS, PRICING_INPUT_ERROR_CODES } from '@marketplace/shared';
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

  it('camerele cu acelasi id au codul lor in ambele liste (runda 4)', () => {
    expect(PRICING_INPUT_ERROR_CODES).toContain('DUPLICATE_ROOM_ID');
    expect(PRICING_ERROR_CODES).toContain('DUPLICATE_ROOM_ID');
    // si limita pe corp.fronts e aceeasi in schema si in motor
    expect(SCHEMA_MAX_CABINET_FRONTS).toBe(ENGINE_MAX_CABINET_FRONTS);
    expect(ENGINE_MAX_CABINET_FRONTS).toBe(200);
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
