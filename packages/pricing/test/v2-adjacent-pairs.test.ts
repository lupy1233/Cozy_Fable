/* OR-7b (docs/20 §OR-7b, regula 6): driverul ADJACENT_PAIR al camerei.
   - fara `perechiVecine` (orice ciorna de dinainte de planificator): estimarea de azi, corpurile cu carcasa − 1;
   - cu `perechiVecine` (scris de planificatorul 3D din locurile corpurilor): numarul real, limitat la estimare. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as tipuri from '../src/legacy/tipuri-corpuri.js';
import { priceRoomV2, resolveCatalog } from '../src/index';
import { AZI, clona, corpDin } from './harness.mjs';

const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'catalog.snapshot.json'), 'utf8'));
/* un articol cu pret (driverul LED) pus pe driverul ADJACENT_PAIR: bucatile lui = perechile emise */
const resolved = () => {
  const r = resolveCatalog(catalog, { recipeSet: 'v2' });
  return { ...r, recipes: [...r.recipes, { code: 'PAIR.test', appliesTo: 'X', recipeSet: 'v2' as const, lines: [{ componentRole: 'LED_DRIVER', qty: 1, driver: 'ADJACENT_PAIR', missingPolicy: 'WARN_EXCLUDE' }] }] } as never;
};
type Linie = { id: string; buc?: number; cant?: number };
const corpuri = (n: number) => Array.from({ length: n }, (_, i) => ({ ...corpDin(tipuri, 'buc_baza', { optiuni: { soclu: 'plinta' } }, catalog), id: `C${i}`, cameraId: 'K', nume: `Corp ${i}` }));
const perechi = (optiuni: Record<string, unknown>, n = 4) => {
  const camera = { id: 'K', tip: 'bucatarie', nume: 'Bucatarie', optiuni };
  const rc = priceRoomV2(camera as never, clona(corpuri(n)), catalog, { today: AZI, resolved: resolved() });
  return (rc.linii as Linie[]).filter((l) => l.id === 'led_driver').reduce((s, l) => s + (l.buc ?? l.cant ?? 0), 0);
};

describe('OR-7b: perechile de corpuri alaturate', () => {
  it('fara perechiVecine: estimarea de azi (4 corpuri → 3 perechi), neschimbata', () => {
    expect(perechi({})).toBe(3);
    expect(perechi({ perechiVecine: null })).toBe(3);
  });

  it('cu perechiVecine: numarul real scris de planificator', () => {
    expect(perechi({ perechiVecine: 1 })).toBe(1);
    expect(perechi({ perechiVecine: 2 })).toBe(2);
    expect(perechi({ perechiVecine: 0 })).toBe(0);
  });

  it('limitat la corpuri − 1; valorile stricate se ignora', () => {
    expect(perechi({ perechiVecine: 9 })).toBe(3);
    expect(perechi({ perechiVecine: 1.7 })).toBe(1);
    expect(perechi({ perechiVecine: -2 })).toBe(0);
    expect(perechi({ perechiVecine: '2' })).toBe(3);
    expect(perechi({ perechiVecine: Number.NaN })).toBe(3);
  });

  it('o mutare care desparte doi vecini schimba pretul camerei (o pereche mai putin)', () => {
    const camera = (p: number) => ({ id: 'K', tip: 'bucatarie', nume: 'Bucatarie', optiuni: { perechiVecine: p } });
    const cost = (p: number) => (priceRoomV2(camera(p) as never, clona(corpuri(4)), catalog, { today: AZI, resolved: resolved() }).cost as { total: number }).total;
    expect(cost(2)).toBeLessThan(cost(3));
  });
});
