/* usi-loop-before-piece-cap (runda 3 a review-ului OR-3): usile, sertarele si politele unui corp pornesc bucle si alocari
   pe bucata in motor (panouriFront, sertarele pe randuri), inaintea limitei de piese din lista de debitare. Peste
   MAX_CABINET_COUNT motorul refuza corpul cu CABINET_COUNT_TOO_LARGE, pe fiecare drum care calculeaza un corp. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MAX_CABINET_COUNT, MAX_CABINET_FRONTS, PricingInputError, cutListV2, layoutCabinet, nestedPieceCountV2, priceCabinetV2, priceOfferV2 } from '../src/index';
import { AZI } from './harness.mjs';

const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'catalog.snapshot.json'), 'utf8'));
const opts = { today: AZI };
type Corp = Record<string, unknown>;
/* dimensiunile lipsa cad pe cele implicite ale tipului (motorul doar avertizeaza) */
const CAZURI: { camp: 'usi' | 'sertare' | 'polite'; tip: string }[] = [
  { camp: 'usi', tip: 'buc_front_frigider' }, // forma „front”: un panou pe fiecare usa suprapusa
  { camp: 'usi', tip: 'dor_dulap_glisant' }, // usi glisante
  { camp: 'usi', tip: 'dor_dulap' }, // usi batante
  { camp: 'sertare', tip: 'dor_comoda' },
  { camp: 'polite', tip: 'dre_modul_polite' },
];
const oferta = (corp: Corp) => ({ camere: [], corpuri: [corp], extra: [], ajustari: {} }) as never;
const codDe = (f: () => unknown): string | null => {
  try {
    f();
    return null;
  } catch (e) {
    return e instanceof PricingInputError ? e.code : `alta eroare: ${(e as Error).message}`;
  }
};
const drumuri = (corp: Corp): Record<string, () => unknown> => ({
  cutListV2: () => cutListV2(oferta(corp), catalog, opts),
  priceOfferV2: () => priceOfferV2(oferta(corp), catalog, opts),
  nestedPieceCountV2: () => nestedPieceCountV2(oferta(corp), catalog, opts),
  priceCabinetV2: () => priceCabinetV2(corp as never, catalog, opts),
  layoutCabinet: () => layoutCabinet(corp as never, catalog, opts),
});

describe('usi-loop-before-piece-cap: limita pe corp pentru usi / sertare / polite', () => {
  it('limita e 50 (aceeasi ca in @marketplace/shared cabinetSchema)', () => {
    expect(MAX_CABINET_COUNT).toBe(50);
  });

  for (const c of CAZURI) {
    it(`limita + 1: ${c.camp} pe ${c.tip} → CABINET_COUNT_TOO_LARGE pe fiecare drum al motorului`, () => {
      const corp = { id: 'K1', tip: c.tip, [c.camp]: MAX_CABINET_COUNT + 1 };
      for (const [nume, f] of Object.entries(drumuri(corp))) expect([nume, codDe(f)]).toEqual([nume, 'CABINET_COUNT_TOO_LARGE']);
    });
    it(`exact la limita: ${c.camp} pe ${c.tip} se calculeaza`, () => {
      const corp = { id: 'K1', tip: c.tip, [c.camp]: MAX_CABINET_COUNT };
      for (const [nume, f] of Object.entries(drumuri(corp))) expect([nume, codDe(f)]).toEqual([nume, null]);
    });
  }

  it('valoare uriasa (1e9, si ca text): refuz imediat, fara bucla pe bucata', () => {
    for (const c of CAZURI) {
      for (const v of [1e9, '1000000000']) {
        const corp = { id: 'K1', tip: c.tip, [c.camp]: v };
        const t0 = Date.now();
        expect(codDe(() => cutListV2(oferta(corp), catalog, opts))).toBe('CABINET_COUNT_TOO_LARGE');
        expect(codDe(() => priceOfferV2(oferta(corp), catalog, opts))).toBe('CABINET_COUNT_TOO_LARGE');
        expect(Date.now() - t0).toBeLessThan(2000);
      }
    }
  });
});

/* fronts-array-scan-per-front-unit (runda 4): corp.fronts se parcurge pe fiecare front; ~1 MB de intrari costa ~0,9 s pe
   calcul (masurat) → cel mult MAX_CABINET_FRONTS intrari pe corp, acelasi cod CABINET_COUNT_TOO_LARGE */
describe('fronts-array-scan-per-front-unit: limita pe corp pentru corp.fronts', () => {
  it('limita e 200 (4 × 50); 200 se calculeaza, 201 se refuza pe fiecare drum', () => {
    expect(MAX_CABINET_FRONTS).toBe(200);
    const ok = { id: 'K1', tip: 'dor_dulap', usi: 50, fronts: Array.from({ length: 200 }, () => ({ kind: 'DOOR' })) };
    for (const [nume, f] of Object.entries(drumuri(ok))) expect([nume, codDe(f)]).toEqual([nume, null]);
    const rau = { id: 'K1', tip: 'dor_dulap', usi: 2, fronts: Array.from({ length: 201 }, () => ({})) };
    for (const [nume, f] of Object.entries(drumuri(rau))) expect([nume, codDe(f)]).toEqual([nume, 'CABINET_COUNT_TOO_LARGE']);
  });

  it('un tablou de ~1 MB se refuza imediat, nu dupa ~1 s de parcurgere', () => {
    const mare = { id: 'K1', tip: 'buc_front_frigider', usi: 50, fronts: Array.from({ length: 330_000 }, () => ({})) };
    const t0 = performance.now();
    expect(codDe(() => priceOfferV2(oferta(mare), catalog, opts))).toBe('CABINET_COUNT_TOO_LARGE');
    expect(performance.now() - t0).toBeLessThan(1_000);
  });
});
