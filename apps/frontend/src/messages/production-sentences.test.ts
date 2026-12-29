import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import en from './en.json';
import ro from './ro.json';

// docs/23: propozitiile cu numere din Productie, citite intregi. Omul cumpara si taie dupa ele: „nenumărate” in loc de
// „nu sunt numărate” sau „1 din o placă” spun altceva decat trebuie.
const say = (locale: 'ro' | 'en') => createTranslator({ locale, messages: locale === 'ro' ? ro : en, namespace: 'Quoting.production' });
const t = say('ro');
const e = say('en');

describe('propozitiile din Productie', () => {
  it('ce tine pe loc o hotarare, si la un proiect cu o singura placa', () => {
    expect(t('flow.holds', { d: 1, b: 1, t: 1 })).toBe('O hotărâre ține pe loc singura placă');
    expect(t('flow.holds', { d: 1, b: 1, t: 4 })).toBe('O hotărâre ține pe loc 1 din 4 plăci');
    expect(t('flow.holds', { d: 3, b: 12, t: 25 })).toBe('3 hotărâri țin pe loc 12 din 25 de plăci');
    expect(e('flow.holds', { d: 1, b: 1, t: 1 })).toBe('One decision holds the only board');
    expect(e('flow.holds', { d: 2, b: 1, t: 4 })).toBe('2 decisions hold 1 of 4 boards');
  });

  it('ce asteapta hotararea: sub titlul „Sertarele (C16)” nu se citeste ca o lipsa de material', () => {
    expect(t('checks.waits', { b: 0, p: 1 })).toBe('În așteptare: o piesă');
    expect(t('checks.waits', { b: 1, p: 2 })).toBe('În așteptare: o placă și 2 piese');
    expect(t('checks.waits', { b: 3, p: 5 })).toBe('În așteptare: 3 plăci și 5 piese');
    expect(t('checks.waits', { b: 21, p: 20 })).toBe('În așteptare: 21 de plăci și 20 de piese');
  });

  it('placile de cumparat: rezerva si piesele care nu incap', () => {
    expect(t('order.with', { plan: 10, n: 2 })).toBe('10 din plan, 2 de rezervă');
    expect(t('order.unplaced', { list: 'C3-01' })).toBe('Nu încap pe placă, deci nu sunt numărate aici: C3-01');
    expect(e('order.unplaced', { list: 'C3-01' })).toBe('They do not fit on the board, so they are not counted: C3-01');
    // lipseste piesa, nu cota ei
    expect(t('pageIssues.PART_TOO_BIG')).toMatch(/^Piesa nu încape pe placa materialului ei, deci lipsește din plan\./);
    expect(e('pageIssues.PART_TOO_BIG')).toMatch(/^The part does not fit on the board of its material, so it is missing from the plan\./);
  });

  it('piesele cumparate gata facute: acelasi nume in rezumat si in lista', () => {
    expect([1, 2, 20].map((n) => t('flow.readyMade', { n }))).toEqual(['o piesă se cere gata făcută', '2 piese se cer gata făcute', '20 de piese se cer gata făcute']);
    expect([1, 2].map((n) => e('flow.readyMade', { n }))).toEqual(['one part is bought ready made', '2 parts are bought ready made']);
    expect([t('order.ready'), t('order.readyNone')].join()).toMatch(/gata făcute.*gata făcută/);
    expect([e('order.ready'), e('order.readyNone')].join()).toMatch(/ready-made.*ready made/i);
  });

  it('corpurile la fel si cota de taiere, in engleza', () => {
    expect([1, 3].map((n) => e('collect.times', { n }))).toEqual(['One cabinet is made.', '3 identical cabinets are made: collect the parts 3 times.']);
    expect(e('deliver.times', { n: 3 })).toBe('3 identical');
    expect(e('part.cut')).toBe('Cut to');
  });
});
