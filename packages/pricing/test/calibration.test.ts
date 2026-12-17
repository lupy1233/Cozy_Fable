/* Calibrarile pastrate din aplicatia veche (docs/19 §10.3), pe fotografia de catalog anonimizata.
   Ajutoarele vechi (catAtelier, cat4) aveau tarife si adaosuri scrise in test: nu le portam,
   calibrarile de mai jos nu depind de bani. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CABINET_TYPES, estimatePerMeter, priceCabinet, type Catalog } from '../src/index';
import * as rapid from '../src/legacy/rapid.js';
import * as tipuri from '../src/legacy/tipuri-corpuri.js';
import { AZI, clona, corpDin } from './harness.mjs';

const BAZA: Catalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'catalog.snapshot.json'), 'utf8'));
const corp = (tip: string, supra: Record<string, unknown> = {}, cat: Catalog = BAZA) => corpDin(tipuri, tip, supra, cat);
const calc = (c: unknown, cat: Catalog = BAZA) => priceCabinet(c as never, cat, { today: AZI });

describe('calibrari', () => {
  it('manopera pe operatii: mediana ≈ orele pe corp, niciun tip sub 0,55 sau peste 1,55 (faza4b:88)', () => {
    const cat = clona(BAZA);
    cat.setari.manoperaMod = 'operatii';
    /* implicitele motorului, nu valorile din catalog */
    for (const k of ['opDebitareMin', 'opCant04MinMl', 'opCant2MinMl', 'opGaurireMin', 'opAsamblareMin', 'opPanouMin', 'opPolitaMin', 'opUsaMin', 'opSertarBileMin', 'opSertarTandemboxMin', 'opMedianMin', 'opBlatMinMl', 'opCapatMin', 'opBaraMin', 'opAgatatorMin']) delete cat.setari[k];
    const rap: { tip: string; k: number }[] = [];
    for (const [tip, def] of Object.entries(CABINET_TYPES)) {
      if ((def as { ascuns?: boolean }).ascuns) continue;
      const r = calc(corp(tip, {}, cat), cat);
      expect(r.ore).toBe(r.oreOperatii);
      rap.push({ tip, k: r.oreOperatii / r.oreCorp });
    }
    rap.sort((a, b) => a.k - b.k);
    const mediana = rap[Math.floor(rap.length / 2)].k;
    expect(mediana).toBeGreaterThan(0.85);
    expect(mediana).toBeLessThan(1.2);
    expect(rap.filter(x => x.k < 0.55 || x.k > 1.55).map(x => `${x.tip} ${x.k.toFixed(2)}`)).toEqual([]);
    expect(calc(corp('buc_colt'), cat).usiReale).toBe(2);
    expect(calc(corp('buc_suspendat_clapeta'), cat).usiReale).toBe(1);
  });

  it('o bucatarie obisnuita de 3,6–4,2 m cu suspendate iese in jur de 30 de ore (faza8:161)', () => {
    const cat = clona(BAZA);
    const mat = rapid.materialeImplicite(cat, {});
    const fabrica = (tip: string) => ({ ...corp(tip, {}, cat), palId: mat.palId, palFrontId: mat.palFrontId, blatId: mat.blatId });
    const [o36, o42] = [3.6, 4.2].map(ml => estimatePerMeter('bucatarie', ml, cat, fabrica, { today: AZI }).ore);
    expect(o36).toBeGreaterThanOrEqual(24);
    expect(o36).toBeLessThanOrEqual(32);
    expect(o42).toBeGreaterThanOrEqual(28);
    expect(o42).toBeLessThanOrEqual(36);
  });

  it('optiunile pe care un tip nu le are nu schimba pretul, oricare ar fi calea (faza7c:163)', () => {
    const curat = calc(corp('buc_suspendat'));
    const murdar = corp('buc_suspendat', { optiuni: { subBlat: true, contrablat: true, decupaje: 2, soclu: 'plinta' } });
    const r = calc(murdar);
    expect(Math.abs(r.costuri.total - curat.costuri.total)).toBeLessThan(0.01);
    expect(r.avertizari.some((a: string) => /nu se aplică tipului/.test(a))).toBe(true);
    const sablon = rapid.sablonDinCamera({ id: 'R1', tip: 'bucatarie', nume: 'B', optiuni: {} }, [murdar], 'Test');
    const dinSablon = rapid.corpuriDinSablon(sablon, 'R1', (tip: string) => corp(tip));
    expect(dinSablon[0].optiuni.subBlat).toBe(false);
    expect(Math.abs(calc(dinSablon[0]).costuri.total - curat.costuri.total)).toBeLessThan(0.01);
    const c = tipuri.curataOptiuni('buc_suspendat', { subBlat: true, led: true, deschidere: 'inventat' });
    expect(c.subBlat).toBe(false);
    expect(c.led).toBe(true);
    expect(c.deschidere).toBe(tipuri.TIPURI_CORPURI.buc_suspendat.implicite.deschidere || 'balamale');
    expect(tipuri.optiuniPermise('liv_comoda_tv')).toContain('spateVazut');
    expect(calc(corp('liv_comoda_tv', { optiuni: { spateVazut: true } })).costuri.total).toBeGreaterThan(calc(corp('liv_comoda_tv')).costuri.total);
  });

  it('placuta de montaj: una pe fiecare balama, doar cand articolul e in catalog (faza8:170)', () => {
    const fara = clona(BAZA);
    fara.feronerie = fara.feronerie.filter((f: { id: string }) => f.id !== 'placuta_balama');
    const r0 = calc(corp('buc_baza', {}, fara), fara);
    expect(r0.liniiFeronerie.filter((l: { id: string }) => l.id === 'placuta_balama')).toHaveLength(0);
    expect(r0.avertizari.some((a: string) => /placuta_balama/.test(a))).toBe(false);
    expect(BAZA.feronerie?.some(f => f.id === 'placuta_balama')).toBe(true);
    type Linie = { id: string; buc: number };
    const nrBalamale = (r: { liniiFeronerie: Linie[] }) => r.liniiFeronerie.filter(l => /^balama_/.test(l.id)).reduce((t, l) => t + l.buc, 0);
    const nrPlacute = (r: { liniiFeronerie: Linie[] }) => r.liniiFeronerie.filter(l => l.id === 'placuta_balama').reduce((t, l) => t + l.buc, 0);
    for (const [tip, sup] of [['buc_baza', {}], ['dor_dulap', { latime: 1800, usi: 4 }], ['buc_colt', {}], ['buc_suspendat_clapeta', {}], ['buc_coloana_sertar', {}]] as const) {
      const r = calc(corp(tip, sup));
      expect(nrBalamale(r), tip).toBeGreaterThan(0);
      expect(nrPlacute(r), tip).toBe(nrBalamale(r));
    }
    const push = calc(corp('buc_baza', { optiuni: { deschidere: 'push' } }));
    expect(nrPlacute(push)).toBe(nrBalamale(push));
    expect(nrPlacute(calc(corp('buc_sertare')))).toBe(0);
  });
});
