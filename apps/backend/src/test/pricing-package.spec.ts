import { CABINET_TYPES, PricingInputError, layoutCabinet, priceCabinet, priceCabinetV2, type Cabinet } from '@marketplace/pricing';

// OR-1 — motorul de pret ca pachet comun: backendul il importa (dependinta noua, nefolosita inca de cod de produs).
// Pachetul se rezolva din dist: inaintea testelor ruleaza `pnpm build:pricing` (ca in CI).
describe('@marketplace/pricing din backend', () => {
  const corp: Cabinet = { id: 'c1', tip: 'buc_baza', latime: 600, inaltime: 742, adancime: 560 };

  it('expune registrul de tipuri', () => {
    expect(CABINET_TYPES.buc_baza).toBeDefined();
  });

  it('refuza un calcul fara data de azi', () => {
    expect(() => priceCabinet(corp, { pal: [], setari: {} }, { today: '' })).toThrow(PricingInputError);
  });

  // OR-2 — motorul v2 se rezolva prin aceeasi fatada (modulele JS + TS din src/v2)
  it('expune motorul v2', () => {
    expect(typeof layoutCabinet).toBe('function');
    expect(() => priceCabinetV2(corp, { pal: [], setari: {} }, { today: '' })).toThrow(PricingInputError);
  });
});
