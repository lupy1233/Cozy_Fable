/* OR-3 runda 6: resturile din review-ul rundei 5, pe motor.
   1. recipe-cap-warning-amplification-oom (rest): sink-ul retetelor camerei aduna liniile pe (fel, id, rol) si avertizeaza
      o data pe cheie, in timp ce camera se calculeaza — nu linii × evenimente.
   2. recipe-warning-dedupe-drops-quantity: textul pastrat al unei chei arata suma cantitatilor tuturor evenimentelor ei;
      coada numara doar cheile de peste primele 20.
   3. offer-warning-cap-drops-room-and-nesting-lines: fiecare sursa a listelor ofertei are limita ei; liniile camerelor si
      ale nesting-ului raman dupa blocul (limitat) al corpurilor.
   4. ignored-edge-band-default-null-warning: rolul de cant fara articol se numeste pe nume; fara cheia „null” in necesar.
   7. cant-role-override-recipe-line-billed-as-consumable: un articol care nu e activ in lista rolului lui nu ajunge la
      sink-ul altei liste (WARN_EXCLUDE → avertizare, ZERO_PRICE → linia cu pret 0). */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as tipuri from '../src/legacy/tipuri-corpuri.js';
import { colectorAvertizari, limiteazaAvertizari } from '../src/v2/engine';
import {
  MAX_OFFER_WARNINGS, MAX_RECIPE_WARNINGS, PLATFORM_ROLES, cutListV2, priceCabinetV2, priceOfferV2, priceRoomV2, resolveCatalog, supplyNeedsV2,
} from '../src/index';
import { AZI, clona, corpDin } from './harness.mjs';

const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'catalog.snapshot.json'), 'utf8'));
type Line = { componentRole: string; qty: number; driver: string; missingPolicy: string };
const reteta = (code: string, lines: Line[]) => ({ code, appliesTo: 'X', recipeSet: 'v2' as const, lines });
const linie = (componentRole: string, driver = 'CABINET', missingPolicy = 'WARN_EXCLUDE'): Line => ({ componentRole, qty: 1, driver, missingPolicy });
/* PLINTH_CORNER nu e folosit de retetele platformei: cu implicitul scos, avertizarile lui vin doar din test */
const rezolvat = (extra: ReturnType<typeof reteta>[], roleDefaults: Record<string, string | null> = { PLINTH_CORNER: null }, cat = catalog) => {
  const r = resolveCatalog(cat, { recipeSet: 'v2', roleDefaults: roleDefaults as Record<string, string> });
  return { ...r, recipes: [...r.recipes, ...extra] } as never;
};
const corp = (tip = 'buc_baza', supra: Record<string, unknown> = {}, cat = catalog) => corpDin(tipuri, tip, { optiuni: { soclu: 'plinta' }, ...supra }, cat);
const COADA = /^… și încă (\d+) avertiz/;
const coada = (l: string[]) => { const m = COADA.exec(l[l.length - 1] ?? ''); return m ? Number(m[1]) : 0; };
type Linie = { id: string; buc?: number; cant?: number; val: number; role?: string | null; pret?: number };
/* bucatile pe care le pune un rol existent (LED_DRIVER) pe acelasi driver: suma cantitatilor evenimentelor */
const numara = (c: unknown, driver: string) => {
  const r = priceCabinetV2(clona(c), catalog, { today: AZI, resolved: rezolvat([reteta('NUMARA.r', [linie('LED_DRIVER', driver)])]) });
  return (r.liniiFeronerie as Linie[]).filter(l => l.id === 'led_driver').reduce((s, l) => s + (l.buc ?? 0), 0);
};

describe('2. avertizarea pastrata a unei chei arata cantitatea totala', () => {
  it('HANDLE: 2 usi + 1 sertar (doua evenimente, n = 2 si n = 1) → „3 NU”, fara coada', () => {
    const c = corp('buc_baza', { usi: 2, sertare: 1 });
    const total = numara(c, 'HANDLE');
    expect(total).toBe(3);
    const r = priceCabinetV2(clona(c), catalog, { today: AZI, resolved: rezolvat([reteta('TEST_H.r', [linie('PLINTH_CORNER', 'HANDLE')])]) });
    const t = (r.avertizari as string[]).filter(a => a.startsWith('Rolul „PLINTH_CORNER"'));
    expect(t).toEqual([`Rolul „PLINTH_CORNER" nu are articol ales — ${total} NU au fost incluse în preț.`]);
    expect(coada(r.avertizari)).toBe(0);
  });

  it('HINGE pe un corp de colt (doua evenimente pe acelasi corp) → suma lor', () => {
    const c = corp('buc_colt');
    const total = numara(c, 'HINGE');
    expect(total).toBeGreaterThan(0);
    const r = priceCabinetV2(clona(c), catalog, { today: AZI, resolved: rezolvat([reteta('TEST_B.r', [linie('PLINTH_CORNER', 'HINGE')])]) });
    expect((r.avertizari as string[]).filter(a => a.startsWith('Rolul „PLINTH_CORNER"')))
      .toEqual([`Rolul „PLINTH_CORNER" nu are articol ales — ${total} NU au fost incluse în preț.`]);
  });

  it('pozitia textului ramane a primei aparitii; o cheie cu un singur eveniment are textul de dinainte', () => {
    const c = corp('buc_baza', { usi: 2, sertare: 1 });
    const r = priceCabinetV2(clona(c), catalog, {
      today: AZI,
      resolved: rezolvat([reteta('TEST_H.r', [linie('PLINTH_CORNER', 'HANDLE')]), reteta('TEST_C.r', [linie('PLINTH_CORNER', 'CABINET')])]),
    });
    const av = r.avertizari as string[];
    const nCab = numara(c, 'CABINET');
    expect(nCab).toBeGreaterThanOrEqual(1);
    const iH = av.findIndex(a => a.startsWith('Rolul „PLINTH_CORNER"') && a.includes('— 3 NU'));
    const iC = av.findIndex(a => a === `Rolul „PLINTH_CORNER" nu are articol ales — ${nCab} NU au fost incluse în preț.`);
    expect(iH).toBeGreaterThanOrEqual(0);
    expect(iC).toBeGreaterThan(iH);   // HANDLE vine inaintea evenimentului CABINET de la sfarsitul corpului
  });

  it('coada numara doar cheile de peste primele 20 (nu repetarile)', () => {
    const c = corp('buc_baza', { usi: 2, sertare: 1 });
    /* 30 de chei distincte, fiecare cu doua evenimente HANDLE */
    const extra = Array.from({ length: 30 }, (_, i) => reteta(`TEST_${i}.r`, [linie(`ZZ_ROL_${i}`, 'HANDLE')]));
    const r = priceCabinetV2(clona(c), catalog, { today: AZI, resolved: rezolvat(extra) });
    const nedefinite = (r.avertizari as string[]).filter(a => /^Rolul „ZZ_ROL_\d+" nu e definit — 3 NU/.test(a));
    expect(nedefinite).toHaveLength(MAX_RECIPE_WARNINGS);
    expect(coada(r.avertizari)).toBe(30 - MAX_RECIPE_WARNINGS);
  });
});

describe('1. sink-ul retetelor camerei: linii si avertizari pe articol, nu pe linie × eveniment', () => {
  /* K blaturi distincte cu placa de 1 mm (fiecare corp cu blat are imbinari), o reteta de 100 de coduri × 50 de linii
     pe WORKTOP_JOINT */
  const K = 5;
  const cat = clona(catalog);
  cat.blaturi = [...cat.blaturi, ...Array.from({ length: K }, (_, i) => ({ ...catalog.blaturi[0], id: `blat_t${i}`, nume: `Blat test ${i}`, lungimePlaca: 1 }))];
  const corpuri = Array.from({ length: K }, (_, i) => ({ ...corp('buc_baza', { blatId: `blat_t${i}` }, cat), id: `B${i}`, cameraId: 'K', nume: `Corp ${i}` }));
  const retete = Array.from({ length: 100 }, (_, i) => reteta(`WJ${i}.r`, Array.from({ length: 50 }, () => linie('WORKTOP_JOINT', 'WORKTOP_JOINT'))));
  const camera = (roleOverrides?: Record<string, string>) => ({ id: 'K', tip: 'bucatarie', nume: 'Bucatarie', optiuni: {}, ...(roleOverrides ? { roleOverrides } : {}) });

  it('articol lipsa: o singura avertizare a sink-ului (nu 5.000 × K), lista sub limita', () => {
    const rc = priceRoomV2(camera({ WORKTOP_JOINT: 'zz_lipsa' }) as never, clona(corpuri), cat, { today: AZI, resolved: rezolvat(retete, { PLINTH_CORNER: null }, cat) });
    const imbinari = (rc.blat.detalii as { imbinari: number }[]).reduce((s, d) => s + d.imbinari, 0);
    expect(rc.blat.detalii.filter((d: { imbinari: number }) => d.imbinari > 0)).toHaveLength(K);
    expect(imbinari).toBeGreaterThan(K);
    const sink = (rc.avertizari as string[]).filter(a => a.startsWith('Articolul „zz_lipsa" (WORKTOP_JOINT)'));
    expect(sink).toHaveLength(1);
    /* inainte: 5.000 de linii × K evenimente, taiate abia la sfarsit la 100 + coada */
    expect(rc.avertizari.length).toBeLessThan(K + 10);
    expect(rc.linii.filter((l: Linie) => l.role === 'WORKTOP_JOINT')).toHaveLength(0);
  });

  it('articol activ cu pret: o singura linie pe (fel, id, rol), cu cantitatea totala si valoarea = suma valorilor de dinainte', () => {
    /* un pret cu patru zecimale (0,3245): suma valorilor rotunjite pe eveniment difera de round2(cantitate × pret) */
    const rc = priceRoomV2(camera({ WORKTOP_JOINT: 'surub_confirmat' }) as never, clona(corpuri), cat, { today: AZI, resolved: rezolvat(retete, { PLINTH_CORNER: null }, cat) });
    const imbinari = (rc.blat.detalii as { imbinari: number }[]).reduce((s, d) => s + d.imbinari, 0);
    const din = (rc.linii as Linie[]).filter(l => l.role === 'WORKTOP_JOINT');
    expect(din).toHaveLength(1);
    expect(din[0].cant).toBe(100 * 50 * imbinari);
    /* inainte: 5.000 de linii pe fiecare blat, fiecare cu valoarea round2(imbinari × pret) */
    const r2 = (x: number) => Math.round(x * 100) / 100;
    const inainte = (rc.blat.detalii as { imbinari: number }[]).reduce((s, d) => s + 5000 * r2(d.imbinari * din[0].pret!), 0);
    expect(din[0].pret).toBe(0.3245);
    expect(din[0].val).toBeCloseTo(inainte, 6);
    expect(Math.abs(inainte - r2(din[0].cant! * din[0].pret!))).toBeGreaterThan(1);   // cazul chiar deosebeste cele doua reguli
    expect(rc.linii.length).toBeLessThan(K + 10);
    expect(JSON.stringify(rc).length).toBeLessThan(50_000);
  });

  it('peste 20 de articole lipsa distincte: 20 de avertizari ale sink-ului si un rand de coada cu restul', () => {
    const roluri = Object.keys(PLATFORM_ROLES).filter(r => ['feronerie', 'consumabile'].includes(PLATFORM_ROLES[r].list)).slice(0, 30);
    expect(roluri).toHaveLength(30);
    const rt = roluri.map((rol, i) => reteta(`WJM${i}.r`, [linie(rol, 'WORKTOP_JOINT')]));
    const over = Object.fromEntries(roluri.map((rol, i) => [rol, `zz_lipsa_${i}`]));
    const rc = priceRoomV2(camera(over) as never, clona(corpuri), cat, { today: AZI, resolved: rezolvat(rt, { PLINTH_CORNER: null }, cat) });
    const av = rc.avertizari as string[];
    expect(av.filter(a => /^Articolul „zz_lipsa_\d+"/.test(a))).toHaveLength(MAX_RECIPE_WARNINGS);
    expect(av).toContain(`… și încă 10 articole din rețetele camerei lipsesc sau sunt inactive (peste primele ${MAX_RECIPE_WARNINGS}) — NU au fost incluse.`);
  });

  it('aceeasi camera pe tot lantul (oferta, debitare, necesar): rezultatul marginit, pretul = cant × pret', () => {
    const oferta = { camere: [camera()], corpuri: clona(corpuri), extra: [], ajustari: {} } as never;
    const opt = { today: AZI, resolved: rezolvat(retete, { PLINTH_CORNER: null }, cat) };
    const t = priceOfferV2(oferta, cat, opt);
    expect((t.camereCalc.K.linii as Linie[]).filter(l => l.role === 'WORKTOP_JOINT')).toHaveLength(1);
    expect(JSON.stringify(t).length).toBeLessThan(500_000);
    expect(cutListV2(oferta, cat, opt).avertizari.length).toBeLessThan(100);
    expect(supplyNeedsV2(oferta, cat, opt).avertizari.length).toBeLessThan(100);
  });
});

describe('3. listele ofertei: fiecare sursa cu limita ei', () => {
  const oferta = (n: number, extraCorp: Record<string, unknown>[] = [], cameraOpt: Record<string, unknown> = {}) => ({
    camere: [{ id: 'K', tip: 'bucatarie', nume: 'Bucatarie', optiuni: cameraOpt }],
    corpuri: [
      ...Array.from({ length: n }, (_, i) => ({ ...corp(), id: `K${i + 1}`, cameraId: 'K', nume: `Corp ${i + 1}` })),
      ...extraCorp,
    ],
    extra: [], ajustari: {},
  }) as never;
  /* ~22 de avertizari pe corp: 30 de corpuri depasesc 500 */
  const multe = Array.from({ length: 30 }, (_, i) => reteta(`T${i}.r`, [linie(`ZZ_${i}`)]));

  it('colectorul: sub limita lista e exact cea adunata; peste, primele N si acelasi rand de coada ca limiteazaAvertizari', () => {
    const c = colectorAvertizari(3);
    ['a', 'b'].forEach(x => c.push(x));
    expect(c.gata()).toEqual(['a', 'b']);
    const d = colectorAvertizari(100);
    const toate = Array.from({ length: 150 }, (_, i) => `w${i}`);
    toate.forEach(x => d.push(x));
    expect(d.gata()).toEqual(limiteazaAvertizari([...toate], 100));
  });

  it('necesarul: liniile camerei raman dupa blocul limitat al corpurilor', () => {
    /* cornisa bifata fara suspendate: avertizarea camerei */
    const n = supplyNeedsV2(oferta(30, [], { cornisa: true }), catalog, { today: AZI, resolved: rezolvat(multe) });
    const av = n.avertizari as string[];
    const iCoada = av.findIndex(a => COADA.test(a));
    expect(iCoada).toBe(MAX_OFFER_WARNINGS);
    expect(av.slice(iCoada + 1)).toContain('Bucatarie: Cornișa e bifată, dar camera nu are corpuri superioare (suspendate de bucătărie).');
  });

  it('debitarea: liniile „nu încap” raman dupa blocul limitat al corpurilor, in ambele liste', () => {
    const inalt = { ...corp('buc_coloana', { inaltime: 3000 }), id: 'INALT', cameraId: 'K', nume: 'Coloana inalta' };
    const d = cutListV2(oferta(30, [inalt]), catalog, { today: AZI, resolved: rezolvat(multe) });
    const av = d.avertizari as string[];
    const iCoada = av.findIndex(a => COADA.test(a));
    expect(iCoada).toBe(MAX_OFFER_WARNINGS);
    const nuIncap = av.slice(iCoada + 1).filter(a => a.includes('nu încap pe placa'));
    expect(nuIncap.length).toBeGreaterThan(0);
    expect((d.avertizariDebitare as string[]).filter(a => a.includes('nu încap pe placa'))).toEqual(nuIncap);
  });

  it('sub limita: listele sunt corpurile, apoi camerele / nesting-ul, in ordinea de dinainte', () => {
    const o = oferta(2, [], { cornisa: true });
    const n = supplyNeedsV2(o, catalog, { today: AZI, resolved: rezolvat([]) });
    const corpuri = [1, 2].flatMap(i => priceCabinetV2({ ...corp(), id: `K${i}`, cameraId: 'K', nume: `Corp ${i}` }, catalog, { today: AZI, resolved: rezolvat([]) }).avertizari.map((a: string) => `Corp ${i}: ${a}`));
    expect(n.avertizari.slice(0, corpuri.length)).toEqual(corpuri);
    expect(n.avertizari.slice(corpuri.length).every((a: string) => a.startsWith('Bucatarie: '))).toBe(true);
    expect(coada(n.avertizari)).toBe(0);
  });
});

describe('4. rolul de cant fara articol', () => {
  it('avertizarea numeste rolul; necesarul nu are cheia „null”', () => {
    const opt = { today: AZI, resolved: rezolvat([], { PLINTH_CORNER: null, EDGE_BAND_THIN: null }) };
    const r = priceCabinetV2(corp(), catalog, opt);
    const av = r.avertizari as string[];
    expect(av).toContain('Rolul „EDGE_BAND_THIN" nu are articol de cant ales — s-a calculat cu 0 lei.');
    expect(av.some(a => a.includes('„null"'))).toBe(false);
    const n = supplyNeedsV2({ camere: [], corpuri: [{ ...corp(), id: 'A', cameraId: 'K' }], extra: [], ajustari: {} } as never, catalog, opt);
    expect(Object.keys(n.cant.articole)).toEqual(['cant_2']);
    /* ambele roluri fara articol: articole goale, nu o cheie „null” */
    const fara = supplyNeedsV2({ camere: [], corpuri: [{ ...corp(), id: 'A', cameraId: 'K' }], extra: [], ajustari: {} } as never, catalog,
      { today: AZI, resolved: rezolvat([], { PLINTH_CORNER: null, EDGE_BAND_THIN: null, EDGE_BAND_THICK: null }) });
    expect(fara.cant.articole).toEqual({});
  });

  it('cu articolul ales, avertizarea si articolele sunt cele de dinainte', () => {
    const n = supplyNeedsV2({ camere: [], corpuri: [{ ...corp(), id: 'A', cameraId: 'K' }], extra: [], ajustari: {} } as never, catalog, { today: AZI, resolved: rezolvat([]) });
    expect(Object.keys(n.cant.articole)).toEqual(['cant_04', 'cant_2']);
  });
});

describe('7. rolul de cant cu suprascriere pe un consumabil activ: linia retetei nu ajunge la consumabile', () => {
  /* EDGE_BAND_THIN → un consumabil activ (surub_confirmat) pe corp; linia de reteta pe EDGE_BAND_THIN */
  const c = () => corp('buc_baza', { roleOverrides: { EDGE_BAND_THIN: 'surub_confirmat' } });
  const baza = priceCabinetV2(c(), catalog, { today: AZI, resolved: rezolvat([]) });
  const surub = (r: { liniiConsumabile: Linie[] }) => r.liniiConsumabile.filter(l => l.id === 'surub_confirmat');

  /* evenimentele CABINET ale corpului (cate bucati pune linia de reteta) */
  const nCab = numara(c(), 'CABINET');

  it('WARN_EXCLUDE: nimic in pret, avertizarea spune ca articolul nu e in lista rolului', () => {
    expect(nCab).toBeGreaterThanOrEqual(1);
    const r = priceCabinetV2(c(), catalog, { today: AZI, resolved: rezolvat([reteta('CANT_X.r', [linie('EDGE_BAND_THIN', 'CABINET', 'WARN_EXCLUDE')])]) });
    expect(surub(r)).toEqual(surub(baza));
    expect(r.costuri).toEqual(baza.costuri);
    expect(r.avertizari).toContain(`Rolul „EDGE_BAND_THIN": articolul „surub_confirmat" nu e activ în lista rolului (cant) — ${nCab} NU au fost incluse în preț.`);
  });

  it('ZERO_PRICE: linia cu pret 0, separata de consumabilul folosit normal; pretul ramane acelasi', () => {
    const r = priceCabinetV2(c(), catalog, { today: AZI, resolved: rezolvat([reteta('CANT_Z.r', [linie('EDGE_BAND_THIN', 'CABINET', 'ZERO_PRICE')])]) });
    const s = surub(r);
    expect(s.filter(l => l.val > 0)).toEqual(surub(baza));
    expect(s.filter(l => l.val === 0)).toEqual([expect.objectContaining({ id: 'surub_confirmat', buc: nCab, pret: 0, val: 0, role: 'EDGE_BAND_THIN', toVerify: true })]);
    expect(r.costuri).toEqual(baza.costuri);
  });

  it('camera: suprascrierea pe camera nu pune consumabilul in pret prin reteta', () => {
    const corpuri = [0, 1].map(i => ({ ...corp(), id: `R${i}`, cameraId: 'K', nume: `Corp ${i}` }));
    const camera = { id: 'K', tip: 'bucatarie', nume: 'Bucatarie', optiuni: {}, roleOverrides: { EDGE_BAND_THIN: 'surub_confirmat' } };
    const rc = priceRoomV2(camera as never, clona(corpuri), catalog, { today: AZI, resolved: rezolvat([reteta('CANT_R.r', [linie('EDGE_BAND_THIN', 'ADJACENT_PAIR', 'WARN_EXCLUDE')])]) });
    expect((rc.linii as Linie[]).filter(l => l.id === 'surub_confirmat')).toHaveLength(0);
    expect(rc.avertizari).toContain('Rolul „EDGE_BAND_THIN": articolul „surub_confirmat" nu e activ în lista rolului (cant) — 1 NU au fost incluse în preț.');
  });
});

/* OR-3 runda 7 (resturile din review-ul rundei 6, pe motor) */
describe('runda 7: linia cu pret 0 din alta lista si cantitatile fractionare', () => {
  it('necesarul: linia cu pret 0 (rol de cant pe un consumabil) nu ia intrarea consumabilului folosit normal', () => {
    /* corpul A (primul): fara surub de confirmat (imbinare demontabila), rolul EDGE_BAND_THIN suprascris pe surub_confirmat si
       o linie ZERO_PRICE pe el; corpul B: imbinare confirmat, surubul pus normal, cu pret */
    const A = { ...corp('buc_baza', { optiuni: { soclu: 'plinta', imbinare: 'demontabil' }, roleOverrides: { EDGE_BAND_THIN: 'surub_confirmat' } }), id: 'A', cameraId: 'K', nume: 'A' };
    const B = { ...corp('buc_baza', { optiuni: { soclu: 'plinta', imbinare: 'confirmat' } }), id: 'B', cameraId: 'K', nume: 'B' };
    const oferta = { camere: [{ id: 'K', tip: 'bucatarie', nume: 'Bucatarie', optiuni: {} }], corpuri: [A, B], extra: [], ajustari: {} } as never;
    const opts = { today: AZI, resolved: rezolvat([reteta('CANT_Z.r', [linie('EDGE_BAND_THIN', 'CABINET', 'ZERO_PRICE')])]) };
    const pretB = priceCabinetV2(clona(B), catalog, opts);
    const surubB = (pretB.liniiConsumabile as Linie[]).filter(l => l.id === 'surub_confirmat' && l.val > 0);
    expect(surubB.length).toBe(1);
    const n = supplyNeedsV2(oferta, catalog, opts);
    const toate = Object.entries(n.consumabile as Record<string, (Linie & { furnizor: string; sourceList?: string })[]>)
      .flatMap(([f, l]) => l.filter(x => x.id === 'surub_confirmat').map(x => ({ f, ...x })));
    const real = catalog.consumabile.find((x: { id: string }) => x.id === 'surub_confirmat');
    expect(toate.filter(x => !x.sourceList)).toEqual([expect.objectContaining({ f: real.furnizor || 'Fără furnizor', furnizor: real.furnizor || '', buc: surubB[0].buc, pret: surubB[0].pret })]);
    expect(toate.filter(x => x.sourceList)).toEqual([expect.objectContaining({ f: 'Fără furnizor', sourceList: 'cant', pret: 0, val: 0 })]);
  });

  it('avertizarea cu cantitate fractionara: 0,2 + 0,1 → „0.3”, fara zgomot de virgula mobila', () => {
    const c = corp('buc_baza', { usi: 2, sertare: 1 });
    const zecime = { componentRole: 'PLINTH_CORNER', qty: 0.1, driver: 'HANDLE', missingPolicy: 'WARN_EXCLUDE' };
    const r = priceCabinetV2(clona(c), catalog, { today: AZI, resolved: rezolvat([reteta('TEST_F.r', [zecime])]) });
    expect((r.avertizari as string[]).filter(a => a.startsWith('Rolul „PLINTH_CORNER"')))
      .toEqual(['Rolul „PLINTH_CORNER" nu are articol ales — 0.3 NU au fost incluse în preț.']);
  });
});
