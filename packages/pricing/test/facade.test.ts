/* Fatada: aceleasi rezultate ca motorul vechi, plus reparatiile din OR-1 facute in afara copiei
   (discountul negativ, data obligatorie) si conventia peretelui fixata printr-un test. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  nest, parseSeries, priceCabinet, priceOffer, priceRoom, PricingInputError, specToOffer, type Catalog, type Offer,
} from '../src/index';
import * as motor from '../src/legacy/motor.js';
import * as specLegacy from '../src/legacy/spec.js';
import * as tipuri from '../src/legacy/tipuri-corpuri.js';
import { AZI, corpDin } from './harness.mjs';

const FIX = path.join(__dirname, 'fixtures');
const catalog: Catalog = JSON.parse(fs.readFileSync(path.join(FIX, 'catalog.snapshot.json'), 'utf8'));
const corp = (tip: string, supra: Record<string, unknown> = {}) => corpDin(tipuri, tip, supra, catalog);
const oferta = (ajustari: Record<string, unknown> = {}): Offer => ({
  camere: [{ id: 'cam', tip: 'bucatarie', nume: 'Bucatarie', optiuni: {} }],
  corpuri: [corp('buc_baza')],
  extra: [],
  ajustari,
});
const codul = (f: () => unknown) => {
  try { f(); } catch (e) { return e instanceof PricingInputError ? e.code : `alta eroare: ${String(e)}`; }
  return 'fara eroare';
};

describe('fatada', () => {
  it('da exact ce da copia veche', () => {
    expect(priceCabinet(corp('dor_dulap'), catalog, { today: AZI })).toEqual(motor.calculeazaCorp(corp('dor_dulap'), catalog, { azi: AZI }));
    const o = oferta({ discountTip: 'procent', discountVal: 10 });
    expect(priceOffer(o, catalog, { today: AZI })).toEqual(motor.totaluriOferta(o, catalog, { azi: AZI }));
    const cam = o.camere[0];
    expect(priceRoom(cam, o.corpuri, catalog, { today: AZI })).toEqual(motor.calculeazaCamera(cam, o.corpuri, catalog, { azi: AZI }));
    expect(parseSeries('600, 800 2x450')).toEqual({ latimi: [600, 800, 450, 450], erori: [] });
    const n = nest({ placa: { latime: 2800, inaltime: 2070 }, repere: [{ l: 700, w: 500, buc: 2 }] });
    expect(n.nrPlaci).toBe(1);
    expect(n.neplasate).toHaveLength(0);
  });

  it('refuza discountul negativ (copia veche il aduna la pret, desi avertiza ca „se ignora”)', () => {
    expect(codul(() => priceOffer(oferta({ discountTip: 'procent', discountVal: -20 }), catalog, { today: AZI }))).toBe('NEGATIVE_DISCOUNT');
    expect(codul(() => priceOffer(oferta({ discountTip: 'lei', discountVal: '-1' }), catalog, { today: AZI }))).toBe('NEGATIVE_DISCOUNT');
    expect(codul(() => priceOffer(oferta({ discountTip: 'lei', discountVal: 'zece' }), catalog, { today: AZI }))).toBe('INVALID_DISCOUNT');
    expect(codul(() => priceOffer(oferta({ discountTip: 'procent', discountVal: 0 }), catalog, { today: AZI }))).toBe('fara eroare');
    /* copia ramane oracolul neschimbat: acolo discountul negativ chiar mareste pretul */
    const vechi = motor.totaluriOferta(oferta({ discountTip: 'procent', discountVal: -20 }), catalog, { azi: AZI });
    expect(vechi.net).toBeGreaterThan(motor.totaluriOferta(oferta(), catalog, { azi: AZI }).net);
  });

  it('cere data de azi: motorul nu citeste ceasul', () => {
    expect(codul(() => priceCabinet(corp('buc_baza'), catalog, {} as never))).toBe('TODAY_REQUIRED');
    expect(codul(() => priceCabinet(corp('buc_baza'), catalog, { today: '22.07.2026' }))).toBe('TODAY_REQUIRED');
    expect(codul(() => priceOffer(oferta(), catalog, undefined as never))).toBe('TODAY_REQUIRED');
  });
});

describe('conventia peretelui (wall.from)', () => {
  const baza = JSON.parse(fs.readFileSync(path.join(FIX, 'furniture-spec.v1.example.json'), 'utf8'));
  const specCu = (from: number[], to: number[], offsetA: number) => {
    const s = JSON.parse(JSON.stringify(baza));
    s.rooms = [{
      id: 'R1', type: 'bucatarie', name: 'T', appliances: [], runs: [],
      walls: [{ id: 'W1', from, to, height: 2600 }],
      cabinets: [
        { id: 'A', type: 'buc_baza', dims: { w: 600, h: 742, d: 560 }, placement: { wallId: 'W1', offset: offsetA, elevation: 0 } },
        { id: 'B', type: 'buc_baza', dims: { w: 600, h: 742, d: 560 }, placement: { wallId: 'W1', offset: offsetA + 600, elevation: 0 } },
      ],
    }];
    return s;
  };
  const adiacente = (s: { rooms: { walls: unknown; cabinets: unknown }[] }) =>
    Object.fromEntries(specLegacy.deriveAdiacenta({ walls: s.rooms[0].walls, cabinets: s.rooms[0].cabinets }).adiacente);

  it('offsetul se masoara de la wall.from, iar „stanga” corpului e spre wall.from', () => {
    const a = adiacente(specCu([0, 0], [3000, 0], 0));
    expect(a.A.stanga).toEqual({ kind: 'wall', id: 'W1', gap: 0 });
    expect(a.A.dreapta).toEqual({ kind: 'cabinet', id: 'B', gap: 0 });
    expect(a.B.dreapta).toEqual({ kind: 'wall', id: 'W1', gap: 1800 });
    expect(a.B.vazutDr).toBe(true);
    expect(a.A.vazutSt).toBe(false);
  });

  it('acelasi rezultat cand peretele e desenat invers: conventia e relativa la perete, nu la axa X', () => {
    expect(adiacente(specCu([3000, 0], [0, 0], 0))).toEqual(adiacente(specCu([0, 0], [3000, 0], 0)));
  });

  it('spatiul de la wall.from devine umplere pe stanga in oferta', () => {
    const conv = specToOffer(specCu([0, 0], [3000, 0], 30), catalog);
    expect(conv.ok).toBe(true);
    const A = conv.corpuri.find((c: { id: string }) => c.id === 'A');
    expect(A.optiuni.umplereSt).toBe(30);
    expect(A.optiuni.umplereDr).toBe(0);
  });
});
