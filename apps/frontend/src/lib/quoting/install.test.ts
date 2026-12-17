import { describe, expect, it } from 'vitest';
import { installOf, withInstall } from './install';

// OR-4 — montajul din ajustari (D-OR-15): citirea configuratiei si scrierea metodei alese
describe('montajul din ajustari (OR-4, D-OR-15)', () => {
  it('citeste montajul vechi, procentual (montajActiv + montajProcent), ca PERCENT', () => {
    expect(installOf({ montajActiv: true, montajProcent: 8 })).toEqual({ method: 'PERCENT', percent: 8 });
    expect(installOf({ montajActiv: false, montajProcent: 8 })).toEqual({ method: 'NONE' });
    expect(installOf(undefined)).toEqual({ method: 'NONE' });
  });

  it('citeste configuratia noua; o metoda necunoscuta se trateaza ca pe ore (blocata pentru angajat)', () => {
    expect(installOf({ montaj: { method: 'PER_ML', perMl: 120 } })).toMatchObject({ method: 'PER_ML', perMl: 120 });
    expect(installOf({ montaj: { method: 'HOURS', people: 2, hours: 6 } })).toMatchObject({ method: 'HOURS', people: 2, hours: 6 });
    expect(installOf({ montaj: { method: 'ALTCEVA' } }).method).toBe('HOURS');
  });

  it('scrie metoda aleasa, stinge montajul vechi (fara INSTALL_METHOD_CONFLICT) si pastreaza restul ajustarilor', () => {
    const legacy = { montajActiv: true, montajProcent: 10, transport: 300, discountVal: 5, discountTip: 'procent' };
    for (const [next, montaj] of [
      [{ method: 'PERCENT', value: 12 }, { method: 'PERCENT', percent: 12 }],
      [{ method: 'PER_CABINET', value: 150 }, { method: 'PER_CABINET', perCabinet: 150 }],
      [{ method: 'PER_ML', value: 90 }, { method: 'PER_ML', perMl: 90 }],
      [{ method: 'HOURS', people: 2, hours: 5 }, { method: 'HOURS', people: 2, hours: 5 }],
    ] as const) {
      const aj = withInstall(legacy, next);
      expect(aj.montaj).toEqual(montaj);
      expect(aj.montajActiv).toBe(false);
      expect(aj).toMatchObject({ transport: 300, discountVal: 5, discountTip: 'procent' });
    }
    const none = withInstall({ ...legacy, montaj: { method: 'PER_ML', perMl: 1 } }, { method: 'NONE' });
    expect(none.montaj).toBeUndefined();
    expect(none.montajActiv).toBe(false);
    expect(legacy.montajActiv).toBe(true); // intrarea nu se modifica
  });
});
