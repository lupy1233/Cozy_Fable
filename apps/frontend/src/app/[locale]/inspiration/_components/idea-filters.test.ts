import { describe, expect, it } from 'vitest';
import { INSPIRATION_COLORS } from '@marketplace/shared';
import { chosenCount, COLOR_FILTERS, NO_FILTERS, plain, readFilters, shortRoom, writeFilters } from './idea-filters';
import { toSpreads } from './idea-spreads';

const read = (search: string) => readFilters(new URLSearchParams(search));

describe('filtrele Caietului de idei in adresa', () => {
  it('se scriu si se citesc la loc', () => {
    const filters = read('?type=KITCHEN&colors=BLACK,WHITE&materials=MDF_VOPSIT&systems=GOLA');
    expect(filters).toEqual({ type: 'KITCHEN', colors: ['WHITE', 'BLACK'], materials: ['MDF_VOPSIT'], systems: ['GOLA'] });
    expect(writeFilters(filters)).toBe('?type=KITCHEN&colors=WHITE,BLACK&materials=MDF_VOPSIT&systems=GOLA');
    expect(chosenCount(filters)).toBe(4);
    expect(writeFilters(NO_FILTERS)).toBe('');
  });

  it('linkurile vechi cu litere mici raman bune, valorile necunoscute se ignora', () => {
    expect(read('?type=kitchen').type).toBe('KITCHEN');
    expect(read('?type=GARAGE&colors=PINK,RED&systems=x')).toEqual({ ...NO_FILTERS, colors: ['RED'] });
  });

  it('firma nu ajunge niciodata in adresa', () => {
    expect(writeFilters(read('?company=11111111-1111-4111-8111-111111111111&type=LIVING'))).toBe('?type=LIVING');
  });

  it('toate culorile din pachetul comun au loc in filtre', () => {
    expect([...COLOR_FILTERS].sort()).toEqual([...INSPIRATION_COLORS].sort());
  });

  it('cautarea nu tine cont de diacritice, iar camera are numele scurt', () => {
    expect(plain('Bucătărie ALBĂ')).toBe('bucatarie alba');
    expect(shortRoom('Hol / Intrare')).toBe('Hol');
  });
});

describe('asezarea ca o revista', () => {
  const ids = (n: number) => Array.from({ length: n }, (_, i) => i);
  const all = (n: number) => toSpreads(ids(n)).flatMap((p) => [...(p.lead === null ? [] : [p.lead]), ...p.columns.flat()]);

  it('nicio idee nu se pierde si nu se repeta, oricate ar fi', () => {
    for (const n of [0, 1, 2, 3, 4, 5, 6, 7, 11, 40]) expect(all(n).sort((a, b) => a - b)).toEqual(ids(n));
  });

  it('o pagina intreaga are o idee mare si patru mici, cu ideea mare pe rand in stanga si in dreapta', () => {
    const pages = toSpreads(ids(15));
    expect(pages.map((p) => [p.lead, p.columns.map((c) => c.length).join('+'), p.flip])).toEqual([
      [0, '2+2', false],
      [5, '2+2', true],
      [10, '2+2', false],
    ]);
  });

  it('ce e pe ecran nu se misca atunci cand vine pagina urmatoare de la server', () => {
    expect(toSpreads(ids(80)).slice(0, 8)).toEqual(toSpreads(ids(40)));
  });
});
