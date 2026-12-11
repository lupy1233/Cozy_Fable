/* calculate-nesting-dos (runda 2 a review-ului OR-3): peste MAX_NESTED_PIECES lista de debitare v2 se refuza
   INAINTE de nesting. Un spion pe nesting (modulul vechi, folosit si de v2) arata ca nu ruleaza deloc. */
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const nestingCalls = vi.hoisted(() => ({ n: 0 }));
vi.mock('../src/legacy/nesting', async (importOriginal) => {
  const m = await importOriginal<Record<string, unknown>>();
  const real = m.nesting as (...a: unknown[]) => unknown;
  return { ...m, nesting: (...a: unknown[]) => { nestingCalls.n++; return real(...a); } };
});

import * as tipuri from '../src/legacy/tipuri-corpuri.js';
import { MAX_NESTED_PIECES, PricingInputError, cutListV2, nestedPieceCountV2, priceOfferV2 } from '../src/index';
import { AZI, OFERTE, clona, construiesteOferta } from './harness.mjs';

const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'catalog.snapshot.json'), 'utf8'));
type Offer = { camere: unknown[]; corpuri: Record<string, unknown>[] };
const bucatarie = construiesteOferta(tipuri, OFERTE.bucatarie, catalog) as Offer;
const opts = { today: AZI };

/* oferta cu un singur corp (fara cornisa), repetat de `q` ori */
const unCorp = (i: number, q: number): Offer => ({ camere: clona(bucatarie.camere), corpuri: [{ ...clona(bucatarie.corpuri[i]), cantitate: q }] });
const piese = (o: Offer) => nestedPieceCountV2(o as never, catalog, opts);

/* doua corpuri si cantitatile lor, cu exact `tinta` piese la nesting */
function exact(tinta: number): Offer {
  const c = bucatarie.corpuri.map((_, i) => piese(unCorp(i, 1)));
  for (let a = 0; a < c.length; a++) {
    for (let b = 0; b < c.length; b++) {
      if (a === b || !(c[a] > 0) || !(c[b] > 0)) continue;
      for (let qa = 1; qa * c[a] < tinta; qa++) {
        const rest = tinta - qa * c[a];
        if (rest % c[b] === 0) {
          return { camere: clona(bucatarie.camere), corpuri: [{ ...clona(bucatarie.corpuri[a]), cantitate: qa }, { ...clona(bucatarie.corpuri[b]), id: 'K-b', cantitate: rest / c[b] }] };
        }
      }
    }
  }
  throw new Error(`nicio combinatie de doua corpuri nu da exact ${tinta} piese`);
}

describe('limita de piese la nesting (calculate-nesting-dos)', () => {
  beforeEach(() => {
    nestingCalls.n = 0;
  });

  it('numararea fara nesting = piesele pe care lista de debitare le trimite la nesting', () => {
    const cut = cutListV2(bucatarie as never, catalog, opts) as unknown as { peMaterial: Record<string, { placa: unknown; repere: { buc: number }[] }> };
    const dinLista = Object.values(cut.peMaterial).reduce((n, g) => (g.placa ? n + g.repere.reduce((t, r) => t + r.buc, 0) : n), 0);
    expect(piese(bucatarie)).toBe(dinLista);
    expect(dinLista).toBeGreaterThan(0);
    expect(MAX_NESTED_PIECES).toBe(5000);
  });

  it('peste limita: PricingInputError TOO_MANY_PIECES, fara sa ruleze nesting-ul', () => {
    const peste = exact(MAX_NESTED_PIECES);
    peste.corpuri.push({ ...clona(bucatarie.corpuri[0]), id: 'K-extra', cantitate: 1 });
    expect(piese(peste)).toBeGreaterThan(MAX_NESTED_PIECES);
    nestingCalls.n = 0;
    let err: unknown;
    try {
      cutListV2(peste as never, catalog, opts);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(PricingInputError);
    expect((err as PricingInputError).code).toBe('TOO_MANY_PIECES');
    expect(nestingCalls.n).toBe(0);
  });

  it('1.000 de corpuri × cantitatea 1.000 (corpul maxim al schemei): refuzat, fara nesting', () => {
    const urias = { camere: clona(bucatarie.camere), corpuri: Array.from({ length: 1000 }, (_, i) => ({ ...clona(bucatarie.corpuri[i % bucatarie.corpuri.length]), id: `U${i}`, cantitate: 1000 })) };
    nestingCalls.n = 0;
    expect(() => cutListV2(urias as never, catalog, opts)).toThrow(PricingInputError);
    expect(nestingCalls.n).toBe(0);
  });

  it('exact la limita: lista de debitare ruleaza nesting-ul si oferta se calculeaza', () => {
    const laLimita = exact(MAX_NESTED_PIECES);
    expect(piese(laLimita)).toBe(MAX_NESTED_PIECES);
    nestingCalls.n = 0;
    const cut = cutListV2(laLimita as never, catalog, opts) as unknown as { peMaterial: Record<string, { id: string; nesting?: { nrPlaci: number } }> };
    expect(nestingCalls.n).toBeGreaterThan(0);
    const nestedSheets: Record<string, { nrPlaci: number }> = {};
    for (const g of Object.values(cut.peMaterial)) if (g.nesting) nestedSheets[g.id] = { nrPlaci: g.nesting.nrPlaci };
    const totals = priceOfferV2(laLimita as never, catalog, { ...opts, nestedSheets } as never) as unknown as { final: number };
    expect(totals.final).toBeGreaterThan(0);
  }, 180_000);
});
