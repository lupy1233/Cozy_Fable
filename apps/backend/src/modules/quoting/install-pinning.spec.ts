import { isHoursInstall, pinForNonViewer } from './quoting-projects.service';

// D-OR-15: doar montajul pe ore e blocat pentru angajatul fara costuri
describe('isHoursInstall / pinForNonViewer (D-OR-15)', () => {
  it('orice metoda nevida in afara de procent / pe corp / pe metru conteaza drept montaj pe ore (asa o calculeaza motorul)', () => {
    for (const method of ['HOURS', 'hours', 'ORE', 1, ['PERCENT'], { m: 'PERCENT' }]) expect(isHoursInstall({ montaj: { method } })).toBe(true);
    for (const method of ['PERCENT', 'PER_CABINET', 'PER_ML', '', null, undefined, 0]) expect(isHoursInstall({ montaj: { method } })).toBe(false);
    for (const aj of [undefined, null, {}, { montaj: null }, { montaj: 'HOURS' }, { montajActiv: true, montajProcent: 10 }]) expect(isHoursInstall(aj)).toBe(false);
  });

  it('pastreaza cheile montajului stocat doar cand cel stocat sau cel trimis e pe ore', () => {
    const draft = (ajustari: Record<string, unknown>) => ({ camere: [], corpuri: [], extra: [], ajustari }) as never;
    const hours = { montaj: { method: 'HOURS', people: 2, hours: 4 }, montajActiv: false, montajProcent: 12 };
    const percent = { montaj: { method: 'PERCENT', percent: 10 } };
    const perCab = { montaj: { method: 'PER_CABINET', perCabinet: 150 } };
    const aj = (d: unknown) => (d as { ajustari: Record<string, unknown> }).ajustari;
    // procent → pe corp: trece
    expect(aj(pinForNonViewer(draft({ ...perCab, discountVal: 5 }), draft(percent)))).toEqual({ ...perCab, discountVal: 5 });
    // fara montaj, pe o ciorna fara montaj pe ore: trece (se sterge)
    expect(aj(pinForNonViewer(draft({ discountVal: 5 }), draft(percent)))).toEqual({ discountVal: 5 });
    // pe ore trimis: raman cheile stocate, restul trece
    expect(aj(pinForNonViewer(draft({ montaj: { method: 'HOURS', people: 1, hours: 1 }, montajActiv: true, discountVal: 5 }), draft(percent)))).toEqual({ ...percent, discountVal: 5 });
    // pe ore stocat: nu se schimba si nu se sterge
    for (const sent of [percent, perCab, {}, { montajActiv: true, montajProcent: 20 }]) {
      expect(aj(pinForNonViewer(draft({ ...sent, transport: 100 }), draft(hours)))).toEqual({ ...hours, transport: 100 });
    }
    // proiect nou (ciorna goala stocata) cu pe ore trimis: fara montaj
    expect(aj(pinForNonViewer(draft({ montaj: { method: 'HOURS', people: 1, hours: 1 }, montajProcent: 9 }), draft({})))).toEqual({});
  });
});
