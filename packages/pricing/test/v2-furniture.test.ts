/* OR-P (D-OR-32): piesele fara corp in motor — pat, masa, banca, taburet, oglinda (din placi, cu retete si manopera A / B)
   si produsele cumparate (canapea, fotoliu, taburet tapitat, lavoar, produs din catalog), cu „preț de completat”.
   Catalogul e cel anonimizat din fixtures plus articolele de proba din furniture-items.json (preturi INVENTATE). */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as v2 from '../src/v2/engine';
import { resolveLegacyCatalog } from '../src/v2/catalog-v1';
import { layoutFromResult, toPanel3d, type EngineCabinetResult } from '../src/v2/layout';
import { newCabinetFromType } from '../src/v2/per-meter';
import { CABINET_TYPE_DEFS } from '../src/v2/cabinet-types';
import { FURNITURE_TYPE_DEFS } from '../src/v2/furniture-types';
import { CABINET_TYPES, cutListV2, supplyNeedsV2 } from '../src/index';
import { AZI, clona } from './harness.mjs';

const FIX = path.join(__dirname, 'fixtures');
const citeste = (f: string) => JSON.parse(fs.readFileSync(path.join(FIX, f), 'utf8'));
const baza = citeste('catalog.snapshot.json');
const proba = citeste('furniture-items.json');
const catalog = { ...baza, feronerie: [...baza.feronerie, ...proba.feronerie], produse: proba.produse };
const opt = { azi: AZI };
const REGULI = resolveLegacyCatalog(catalog).rules;
type AnyRec = Record<string, any>;

const piesa = (tip: string, supra: AnyRec = {}, id = 'p1', cameraId = 'cam1'): AnyRec => ({ ...newCabinetFromType(tip, id, cameraId), ...supra });
const calc = (c: unknown, cat: AnyRec = catalog, o: AnyRec = opt) => v2.calculeazaCorp(clona(c), clona(cat), o) as AnyRec;
const linie = (r: AnyRec, rol: string) => r.liniiFeronerie.find((l: AnyRec) => l.role === rol);

describe('registrul: tipurile noi', () => {
  it('cele zece tipuri sunt in registrul v2 si in CABINET_TYPES (folosit de spatiul de lucru si de documente)', () => {
    const ids = Object.keys(FURNITURE_TYPE_DEFS);
    expect(ids).toEqual(['mob_pat', 'mob_masa', 'mob_banca', 'mob_taburet', 'mob_oglinda', 'prod_canapea', 'prod_fotoliu', 'prod_taburet_tapitat', 'prod_lavoar', 'prod_catalog']);
    for (const id of ids) {
      expect(CABINET_TYPE_DEFS[id], id).toBe(FURNITURE_TYPE_DEFS[id]);
      expect((CABINET_TYPES as AnyRec)[id], id).toBe(FURNITURE_TYPE_DEFS[id]);
    }
  });
});

describe('piesele din placi', () => {
  it('fiecare piesa are pret, piese de debitat, cant, manopera A si B', () => {
    for (const tip of ['mob_pat', 'mob_masa', 'mob_banca', 'mob_taburet', 'mob_oglinda']) {
      const r = calc(piesa(tip));
      expect(r.costuri.vanzare, tip).toBeGreaterThan(0);
      expect(r.panouri.length, tip).toBeGreaterThan(0);
      expect(r.costuri.palCorp, tip).toBeGreaterThan(0);
      expect(r.manopera.A.valoare, tip).toBeGreaterThan(0);
      expect(r.manopera.B.value, tip).toBeGreaterThan(0);
      expect(r.produs, tip).toBeNull();
      /* fara soclu, plinta, laterale de capat sau spate de carcasa */
      expect(r.panouri.some((p: AnyRec) => /soclu|plint/i.test(p.nume)), tip).toBe(false);
    }
  });

  it('patul: lamele la baza simpla, somiera ceruta, traversa si doua seturi peste 1200 mm interior', () => {
    const simplu = calc(piesa('mob_pat', { latime: 1000 }));
    expect(linie(simplu, 'BED_SLATS').buc).toBe(1);
    expect(simplu.panouri.some((p: AnyRec) => p.nume === 'Traversă centrală pat')).toBe(false);
    const dublu = calc(piesa('mob_pat', { latime: 1730, piesa: { baza: 'SOMIERA' } }));
    expect(linie(dublu, 'BED_SPRING_BASE').buc).toBe(2);
    expect(linie(dublu, 'BED_SLATS')).toBeUndefined();
    expect(dublu.panouri.some((p: AnyRec) => p.nume === 'Traversă centrală pat')).toBe(true);
  });

  it('patul dublu: picioarele traversei la pretul de baza, fara avertizarea de varianta pe inaltime (si cu sertare)', () => {
    for (const supra of [{}, { piesa: { depozitare: 'DRAWERS' } }]) {
      const r = calc(piesa('mob_pat', supra));
      expect(r.liniiFeronerie.some((l: AnyRec) => l.role === 'LEG')).toBe(true);
      expect(r.avertizari.filter((a: string) => /nu există preț pentru lungimea/.test(a))).toEqual([]);
    }
  });

  it('patul cu lada are mecanismul si fundul; cu sertare are 4 sertare pe glisiere si 4 manere', () => {
    const lada = calc(piesa('mob_pat', { piesa: { depozitare: 'LIFT_UP' } }));
    expect(linie(lada, 'BED_LIFT').buc).toBe(1);
    expect(lada.panouri.some((p: AnyRec) => p.nume === 'Fund ladă pat' && p.mat === 'pfl')).toBe(true);
    const sertare = calc(piesa('mob_pat', { piesa: { depozitare: 'DRAWERS' } }));
    expect(sertare.sertareReale).toBe(4);
    expect(sertare.panouri.filter((p: AnyRec) => p.component === 'DRAWER_FRONT').reduce((s: number, p: AnyRec) => s + p.buc, 0)).toBe(4);
    expect(sertare.costuri.vanzare).toBeGreaterThan(calc(piesa('mob_pat')).costuri.vanzare);
  });

  it('patul fara tablie: cap de pat la inaltimea cadrului; tapitat → avertizare, tapiteria nu intra in pret', () => {
    const fara = calc(piesa('mob_pat', { piesa: { tablie: false } }));
    expect(fara.panouri.some((p: AnyRec) => p.nume === 'Tăblie')).toBe(false);
    const tapitat = calc(piesa('mob_pat', { piesa: { tapitat: true } }));
    expect(tapitat.avertizari.some((a: string) => /tapițat/.test(a))).toBe(true);
    expect(tapitat.costuri.vanzare).toBe(calc(piesa('mob_pat')).costuri.vanzare);
  });

  it('masa: picioarele din catalog (numarul ales), rama optionala, avertizari la rotunda si extensibila', () => {
    const r4 = calc(piesa('mob_masa'));
    expect(linie(r4, 'FURNITURE_LEG').buc).toBe(4);
    const r6 = calc(piesa('mob_masa', { piesa: { picioare: 6, rama: false } }));
    expect(linie(r6, 'FURNITURE_LEG').buc).toBe(6);
    expect(r6.panouri.some((p: AnyRec) => /Ramă/.test(p.nume))).toBe(false);
    /* o valoare in afara limitelor cade pe implicitul tipului */
    expect(linie(calc(piesa('mob_masa', { piesa: { picioare: 99 } })), 'FURNITURE_LEG').buc).toBe(4);
    expect(calc(piesa('mob_masa', { piesa: { forma: 'ROUND' } })).avertizari.some((a: string) => /rotundă/.test(a))).toBe(true);
    expect(calc(piesa('mob_masa', { piesa: { forma: 'EXTENDABLE' } })).avertizari.some((a: string) => /extensibilă/.test(a))).toBe(true);
  });

  it('banca: cu lada are balamale si fund; cu loc de pantofi are polita', () => {
    const lada = calc(piesa('mob_banca', { piesa: { stil: 'WITH_STORAGE' } }));
    expect(linie(lada, 'HINGE')?.buc).toBe(2);
    expect(lada.panouri.some((p: AnyRec) => p.nume === 'Fund ladă bancă')).toBe(true);
    const pantofi = calc(piesa('mob_banca', { piesa: { stil: 'WITH_SHOE_SPACE' } }));
    expect(pantofi.panouri.some((p: AnyRec) => p.nume === 'Poliță pantofi')).toBe(true);
  });

  it('oglinda: sticla la m² (fara rama = toata suprafata), prinderea, rama optionala', () => {
    const fara = calc(piesa('mob_oglinda', { latime: 1000, inaltime: 2000, piesa: { rama: false } }));
    expect(linie(fara, 'MIRROR_GLASS').buc).toBe(2);
    expect(linie(fara, 'MIRROR_MOUNT').buc).toBe(1);
    const cuRama = calc(piesa('mob_oglinda', { latime: 1000, inaltime: 2000 }));
    expect(linie(cuRama, 'MIRROR_GLASS').buc).toBeCloseTo(0.92 * 1.92, 2);
    expect(cuRama.panouri.some((p: AnyRec) => /Ramă oglindă/.test(p.nume))).toBe(true);
  });

  it('fara articol in catalog (rolurile noi): linia lipseste cu avertizare, calculul nu cade', () => {
    const r = calc(piesa('mob_masa'), baza);
    expect(linie(r, 'FURNITURE_LEG')).toBeUndefined();
    expect(r.avertizari.some((a: string) => /FURNITURE_LEG|picior/i.test(a))).toBe(true);
    expect(r.costuri.vanzare).toBeGreaterThan(0);
  });

  it('materialul fronturilor (lipsa / fara pret) se raporteaza doar la piesele cu fronturi: patul cu sertare da, masa si oglinda nu', () => {
    const fata = (r: AnyRec) => r.avertizari.filter((a: string) => a.startsWith('Materialul fronturilor'));
    for (const tip of ['mob_masa', 'mob_oglinda', 'mob_banca', 'mob_taburet', 'mob_pat']) expect([tip, fata(calc(piesa(tip, { palFrontId: 'front_lipsa' })))]).toEqual([tip, []]);
    expect(fata(calc(piesa('mob_pat', { palFrontId: 'front_lipsa', piesa: { depozitare: 'DRAWERS' } })))).toHaveLength(1);
    /* corpurile obisnuite raporteaza ca inainte */
    expect(fata(calc(piesa('buc_baza', { palFrontId: 'front_lipsa' })))).toHaveLength(1);
  });

  it('un articol ales pe corp (roleOverrides) bate primul articol al rolului', () => {
    const alt = { id: 'proba_picior_2', role: 'FURNITURE_LEG', nume: 'Picior 2 (probă)', furnizor: 'Furnizor de probă', cod: 'P2', pret: 40, um: 'buc', moneda: 'RON', actualizat: '2026-12-01', activ: true };
    const cat2 = { ...catalog, feronerie: [...catalog.feronerie, alt] };
    expect(linie(calc(piesa('mob_masa'), cat2), 'FURNITURE_LEG').id).toBe('proba_picior_mobilier');
    expect(linie(calc(piesa('mob_masa', { roleOverrides: { FURNITURE_LEG: 'proba_picior_2' } }), cat2), 'FURNITURE_LEG').id).toBe('proba_picior_2');
  });
});

describe('produsele cumparate', () => {
  const aM = REGULI.markup.materials, aL = REGULI.markup.labour;

  it('canapeaua: primul produs activ al rolului, pretul cu adaosul pe materiale; fara piese de debitat', () => {
    const r = calc(piesa('prod_canapea'));
    expect(r.forma).toBe('produs');
    expect(r.panouri).toEqual([]);
    expect(r.liniiProduse).toHaveLength(1);
    expect(r.liniiProduse[0]).toMatchObject({ id: 'proba_canapea', buc: 1, pret: 2000, val: 2000 });
    expect(r.costuri.produse).toBe(2000);
    expect(r.costuri.manopera).toBe(0);
    expect(r.costuri.vanzare).toBe(v2.rotunjeste(2000 * (1 + aM), REGULI));
    expect(r.produs).toEqual({ id: 'proba_canapea', deCompletat: false, montaj: false });
  });

  it('montajul optional: ore × tariful de manopera, cu adaosul pe manopera; acelasi sub A si sub B', () => {
    const r = calc(piesa('prod_canapea', { montaj: true, oreMontaj: 2 }));
    const tarif = r.tarifOra;
    expect(tarif).toBeGreaterThan(0);
    expect(r.costuri.manopera).toBeCloseTo(2 * tarif, 9);
    expect(r.manopera.A.valoare).toBeCloseTo(r.manopera.B.value, 9);
    expect(r.costuri.vanzare).toBe(v2.rotunjeste(2000 * (1 + aM) + 2 * tarif * (1 + aL), REGULI));
    /* orele implicite ale tipului cand nu sunt date; plafonul de 24 h */
    expect(calc(piesa('prod_lavoar', { produsId: 'proba_fotoliu', montaj: true })).ore).toBe(1);
    expect(calc(piesa('prod_canapea', { montaj: true, oreMontaj: 500 })).ore).toBe(24);
    expect(calc(piesa('prod_canapea', { montaj: false, oreMontaj: 5 })).ore).toBe(0);
  });

  it('produsul ales pe corp (produsId) bate rolul; produsul din catalog are nevoie de produsId', () => {
    expect(calc(piesa('prod_canapea', { produsId: 'proba_fotoliu' })).liniiProduse[0].id).toBe('proba_fotoliu');
    const fara = calc(piesa('prod_catalog'));
    expect(fara.produs.deCompletat).toBe(true);
    expect(fara.avertizari.some((a: string) => /nu e ales niciun produs/.test(a))).toBe(true);
  });

  it('pret lipsa, 0, inactiv sau fara curs EUR → „preț de completat” la 0 lei, cu avertizare', () => {
    const cazuri: [AnyRec, RegExp][] = [
      [piesa('prod_lavoar'), /nu are preț/],
      [piesa('prod_canapea', { produsId: 'proba_produs_inactiv' }), /inactiv/],
      [piesa('prod_catalog', { produsId: 'nu_exista' }), /lipsește din catalog/],
    ];
    for (const [c, re] of cazuri) {
      const r = calc(c);
      expect(r.produs.deCompletat, String(re)).toBe(true);
      expect(r.liniiProduse[0].pretDeCompletat, String(re)).toBe(true);
      expect(r.costuri.vanzare, String(re)).toBe(0);
      expect(r.avertizari.some((a: string) => re.test(a) && /preț de completat/.test(a)), String(re)).toBe(true);
    }
    /* EUR cu curs valid: convertit; fara curs: de completat */
    const eur = calc(piesa('prod_catalog', { produsId: 'proba_produs_eur' }));
    expect(eur.produs.deCompletat).toBe(false);
    expect(eur.costuri.produse).toBeCloseTo(50 * REGULI.eurRate, 6);
    const faraCurs = { ...catalog, setari: { ...catalog.setari, cursEur: 0 } };
    expect(calc(piesa('prod_catalog', { produsId: 'proba_produs_eur' }), faraCurs).produs.deCompletat).toBe(true);
  });
});

describe('oferta: totaluri, debitare, necesar, desen', () => {
  const corpBucatarie = (id: string, latime: number) => ({ ...newCabinetFromType('buc_baza', id, 'K'), latime });
  const ofertaCu = (corpuri: AnyRec[]) => ({
    camere: [{ id: 'K', tip: 'bucatarie', nume: 'Bucătărie', optiuni: {} }],
    corpuri, extra: [], ajustari: {},
  });
  const bucatarie = [corpBucatarie('c1', 600), corpBucatarie('c2', 800), { ...newCabinetFromType('buc_sertare', 'c3', 'K') }];
  const mobilier = [piesa('mob_pat', {}, 'm1', 'K'), piesa('prod_canapea', { montaj: true }, 'm2', 'K'), piesa('mob_masa', {}, 'm3', 'K'), piesa('prod_lavoar', {}, 'm4', 'K')];

  it('corpurile si camera au exact aceleasi linii si preturi cu sau fara mobilier in camera', () => {
    const fara = v2.totaluriOferta(clona(ofertaCu(bucatarie)) as never, clona(catalog), opt) as AnyRec;
    const cu = v2.totaluriOferta(clona(ofertaCu([...bucatarie, ...mobilier])) as never, clona(catalog), opt) as AnyRec;
    for (let i = 0; i < bucatarie.length; i++) expect(cu.rezultate[i].r).toEqual(fara.rezultate[i].r);
    expect(cu.camereCalc.K).toEqual(fara.camereCalc.K);
    const deMobilier = cu.rezultate.slice(bucatarie.length).reduce((s: number, x: AnyRec) => s + x.r.costuri.vanzare * x.q, 0);
    expect(cu.produse).toBeCloseTo(fara.produse + deMobilier, 6);
  });

  it('costul produselor intra in cost; produsele fara pret sunt listate ca „de completat”', () => {
    const t = v2.totaluriOferta(clona(ofertaCu([...bucatarie, ...mobilier])) as never, clona(catalog), opt) as AnyRec;
    expect(t.produseCumparate).toBe(2000);
    expect(t.cost).toBeCloseTo(t.mat + t.fer + t.man + t.extra + 2000, 6);
    expect(t.deCompletat).toEqual([{ corpId: 'm4', nume: FURNITURE_TYPE_DEFS.prod_lavoar.nume }]);
    const fara = v2.totaluriOferta(clona(ofertaCu(bucatarie)) as never, clona(catalog), opt) as AnyRec;
    expect(fara.deCompletat).toEqual([]);
    expect(fara.produseCumparate).toBe(0);
  });

  it('montajul pe corp nu numara produsele cumparate (au montajul lor)', () => {
    const aj = { montaj: { method: 'PER_CABINET', perCabinet: 100 } };
    const t = v2.totaluriOferta(clona({ ...ofertaCu([...bucatarie, ...mobilier]), ajustari: aj }) as never, clona(catalog), opt) as AnyRec;
    expect(t.montaj).toBe(v2.rotunjeste((bucatarie.length + 2) * 100, REGULI));
  });

  // o reducere fixa in lei se imparte proportional si pe produs, deci acolo montajul corpurilor creste putin (docs/20 OR-P)
  it('montajul procentual (si cel vechi, montajActiv) nu se ia din produsele cumparate: fara reducere sau cu reducere procentuala, aceeasi suma cu sau fara canapea', () => {
    const canapea = [piesa('prod_canapea', { montaj: true }, 'm2', 'K')];
    for (const aj of [{ montaj: { method: 'PERCENT', percent: 10 } }, { montajActiv: true, montajProcent: 10 }, { montaj: { method: 'PERCENT', percent: 10 }, discountTip: 'procent', discountVal: 5 }]) {
      const tot = (c: AnyRec[]) => v2.totaluriOferta(clona({ ...ofertaCu(c), ajustari: aj }) as never, clona(catalog), opt) as AnyRec;
      const fara = tot(bucatarie), cu = tot([...bucatarie, ...canapea]);
      expect(fara.montaj).toBeGreaterThan(0);
      expect([JSON.stringify(aj), cu.montaj]).toEqual([JSON.stringify(aj), fara.montaj]);
    }
  });

  it('lista de debitare are piesele patului si ale mesei; produsele nu au piese', () => {
    const lista = cutListV2(clona(ofertaCu(mobilier)) as never, clona(catalog), { today: AZI }) as AnyRec;
    const text = JSON.stringify(lista);
    expect(text).toContain('Laterală pat');
    expect(text).toContain('Blat masă');
    expect(text).not.toContain('Canapea');
  });

  it('necesarul: produsele cumparate la elementele suplimentare, pe furnizor; picioarele si lamelele la feronerie', () => {
    const n = supplyNeedsV2(clona(ofertaCu(mobilier)) as never, clona(catalog), { today: AZI }) as AnyRec;
    const extra = Object.values(n.extra).flat() as AnyRec[];
    expect(extra.find(l => l.id === 'proba_canapea')).toMatchObject({ buc: 1, pret: 2000 });
    expect(extra.find(l => l.id === 'proba_lavoar')).toMatchObject({ buc: 1, pret: 0 });
    const fer = Object.values(n.feronerie).flat() as AnyRec[];
    expect(fer.find(l => l.id === 'proba_picior_mobilier')?.buc).toBe(4);
    expect(fer.find(l => l.id === 'proba_lamele_pat')?.buc).toBe(2);
  });

  it('desenul: fiecare piesa platita e desenata, picioarele si sticla din desen; produsul e un contur aproximativ', () => {
    for (const tip of ['mob_pat', 'mob_masa', 'mob_banca', 'mob_taburet', 'mob_oglinda']) {
      const r = calc(piesa(tip, tip === 'mob_pat' ? { piesa: { depozitare: 'DRAWERS' } } : {}));
      const lay = layoutFromResult(r as EngineCabinetResult);
      const platite = r.panouri.reduce((s: number, p: AnyRec) => s + p.buc, 0);
      const desen = (r.desen || []).length;
      expect(lay.panels.length, tip).toBe(platite + desen);
      for (const p of lay.panels) expect(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z), `${tip} ${p.name}`).toBe(true);
      expect(lay.approximate, tip).toBe(tip === 'mob_pat');
      expect(toPanel3d(lay).length, tip).toBeGreaterThan(0);
    }
    const masa = layoutFromResult(calc(piesa('mob_masa')) as EngineCabinetResult);
    expect(masa.panels.filter(p => p.role === 'LEG')).toHaveLength(4);
    const oglinda = toPanel3d(layoutFromResult(calc(piesa('mob_oglinda')) as EngineCabinetResult));
    expect(oglinda.some(p => p.surface === 'MIRROR')).toBe(true);
    const produs = layoutFromResult(calc(piesa('prod_canapea')) as EngineCabinetResult);
    expect(produs.approximate).toBe(true);
    expect(produs.panels).toHaveLength(1);
    expect(produs.panels[0].role).toBe('PRODUCT');
  });
});
