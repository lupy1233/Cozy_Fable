/* duplicate-room-id (runda 4 a review-ului OR-3): fiecare intrare din `camere` recalcula toate corpurile cu acel id si
   isi aduna costurile in totaluri (bani numarati de doua ori, plus de zeci de ori mai multe calcule). Motorul refuza acum
   doua camere cu acelasi id, pe fiecare drum pe oferta, inaintea primului corp. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PricingInputError, cutListV2, nestedPieceCountV2, priceOfferV2, supplyNeedsV2 } from '../src/index';
import { AZI } from './harness.mjs';

const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'catalog.snapshot.json'), 'utf8'));
const opts = { today: AZI };
const codDe = (f: () => unknown): string | null => {
  try {
    f();
    return null;
  } catch (e) {
    return e instanceof PricingInputError ? e.code : `alta eroare: ${(e as Error).message}`;
  }
};
const corp = (id: string, cameraId: string) => ({ id, tip: 'buc_baza', cameraId, latime: 600, inaltime: 720, adancime: 560, usi: 1, optiuni: {} });
const oferta = (camere: Record<string, unknown>[], corpuri: Record<string, unknown>[]) => ({ camere, corpuri, extra: [], ajustari: {} }) as never;
const drumuri = (o: never): Record<string, () => unknown> => ({
  cutListV2: () => cutListV2(o, catalog, opts),
  priceOfferV2: () => priceOfferV2(o, catalog, opts),
  nestedPieceCountV2: () => nestedPieceCountV2(o, catalog, opts),
  supplyNeedsV2: () => supplyNeedsV2(o, catalog, opts),
});

describe('duplicate-room-id: doua camere cu acelasi id', () => {
  const blat = { blat: true };
  it('se refuza pe fiecare drum pe oferta (DUPLICATE_ROOM_ID); cu id-uri unice, acelasi proiect se calculeaza', () => {
    const dublu = oferta([{ id: 'r', tip: 'bucatarie', nume: 'Bucătărie', optiuni: blat }, { id: 'r', tip: 'bucatarie', nume: 'Bucătărie 2', optiuni: blat }], [corp('K1', 'r')]);
    for (const [nume, f] of Object.entries(drumuri(dublu))) expect([nume, codDe(f)]).toEqual([nume, 'DUPLICATE_ROOM_ID']);
    const unic = oferta([{ id: 'r', tip: 'bucatarie', nume: 'Bucătărie', optiuni: blat }, { id: 'r2', tip: 'bucatarie', nume: 'Bucătărie 2', optiuni: blat }], [corp('K1', 'r')]);
    for (const [nume, f] of Object.entries(drumuri(unic))) expect([nume, codDe(f)]).toEqual([nume, null]);
  });

  it('refuzul vine inaintea primului corp: 50 de camere cu acelasi id si 1.000 de corpuri, imediat', () => {
    const camere = Array.from({ length: 50 }, () => ({ id: 'r', tip: 'bucatarie' }));
    const corpuri = Array.from({ length: 1000 }, (_, i) => corp(`K${i}`, 'r'));
    const t0 = performance.now();
    expect(codDe(() => priceOfferV2(oferta(camere, corpuri), catalog, opts))).toBe('DUPLICATE_ROOM_ID');
    expect(codDe(() => cutListV2(oferta(camere, corpuri), catalog, opts))).toBe('DUPLICATE_ROOM_ID');
    expect(performance.now() - t0).toBeLessThan(1_000);
  });

  it('camerele fara id (ciorne vechi) nu se compara intre ele', () => {
    expect(codDe(() => priceOfferV2(oferta([{ tip: 'bucatarie' }, { tip: 'dormitor' }], [corp('K1', 'x')]), catalog, opts))).toBeNull();
  });
});
