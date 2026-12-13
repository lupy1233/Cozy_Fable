/* OR-3 runda 5: recipe-cap-warning-amplification-oom + company-recipe-count-unbounded-per-cabinet.
   O linie de reteta cu un rol fara articol (sau necunoscut) avertiza o data pe linie si pe eveniment, la fiecare corp;
   cu 100 de coduri × 50 de linii si 1.000 de corpuri, milioane de texte (procesul cadea). Acum: o avertizare pe
   (cod, rol, motiv) si cel mult MAX_RECIPE_WARNINGS pe corp / camera, apoi un rand „… și încă N”; fiecare lista are o
   limita dura; retetele rezolvate au cel mult MAX_RECIPE_LINES de linii. Sub limite, rezultatul e cel de dinainte
   (dovedit separat pe tot setul de aur, octet cu octet). */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as tipuri from '../src/legacy/tipuri-corpuri.js';
import { limiteazaAvertizari } from '../src/v2/engine';
import { resolveRecipes } from '../src/v2/catalog-rows';
import {
  MAX_LIST_WARNINGS, MAX_OFFER_WARNINGS, MAX_RECIPE_LINES, MAX_RECIPE_WARNINGS, PricingInputError,
  RECIPES_FURNITURE, RECIPES_V1, RECIPES_V2_ADDITIONS, cutListV2, priceCabinetV2, priceOfferV2, resolveCatalog, supplyNeedsV2,
} from '../src/index';
import { AZI, clona, corpDin } from './harness.mjs';

const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'catalog.snapshot.json'), 'utf8'));
type Line = { componentRole: string; qty: number; driver: string; missingPolicy: string };
const reteta = (code: string, lines: Line[]) => ({ code, appliesTo: 'X', recipeSet: 'v2' as const, lines });
const linie = (componentRole: string, driver = 'CABINET', missingPolicy = 'WARN_EXCLUDE'): Line => ({ componentRole, qty: 1, driver, missingPolicy });
/* PLINTH_CORNER si LED_DRIVER nu sunt folosite de retetele platformei: avertizarile si liniile lor vin doar din test */
const rezolvat = (extra: ReturnType<typeof reteta>[], roleDefaults: Record<string, string | null> = { PLINTH_CORNER: null }) => {
  const r = resolveCatalog(catalog, { recipeSet: 'v2', roleDefaults: roleDefaults as Record<string, string> });
  return { ...r, recipes: [...r.recipes, ...extra] } as never;
};
const corp = (supra: Record<string, unknown> = {}) => corpDin(tipuri, 'buc_baza', { optiuni: { soclu: 'plinta' }, ...supra }, catalog);
const oferta = (n: number) => ({
  camere: [{ id: 'K', tip: 'bucatarie', nume: 'Bucatarie', optiuni: {} }],
  corpuri: Array.from({ length: n }, (_, i) => ({ ...corp(), id: `K${i + 1}`, cameraId: 'K', nume: `Corp ${i + 1}` })),
  extra: [], ajustari: {},
}) as never;
const COADA = /^… și încă (\d+) avertiz/;
const coada = (l: string[]) => { const m = COADA.exec(l[l.length - 1] ?? ''); return m ? Number(m[1]) : 0; };
/* OR-P: retetele mobilierului (picioare, lamele / somiera, mecanism de ridicare, oglinda) intra in setul platformei */
const PLATFORMA = [...RECIPES_V1, ...RECIPES_V2_ADDITIONS, ...RECIPES_FURNITURE].reduce((s, r) => s + r.lines.length, 0);

describe('avertizarile retetelor: una pe (cod, rol, motiv), cel mult MAX_RECIPE_WARNINGS pe corp', () => {
  it('limitele sunt cele documentate', () => {
    expect([MAX_RECIPE_WARNINGS, MAX_LIST_WARNINGS, MAX_OFFER_WARNINGS, MAX_RECIPE_LINES]).toEqual([20, 100, 500, 6_000]);
  });

  /* runda 6 (recipe-warning-dedupe-drops-quantity): repetarile nu se mai ascund in coada, se aduna in textul cheii */
  it('repetarile aceleiasi linii (si ale liniilor cu acelasi rol din acelasi cod) se aduna in textul cheii; alt cod are avertizarea lui', () => {
    /* LED_DRIVER (articol existent) numara evenimentele CABINET ale corpului: cate bucati pune linia */
    const numaratoare = priceCabinetV2(corp(), catalog, { today: AZI, resolved: rezolvat([reteta('TEST_N.r', [linie('LED_DRIVER')])]) });
    const e = numaratoare.liniiFeronerie.filter((l: { id: string }) => l.id === 'led_driver').reduce((s: number, l: { buc: number }) => s + l.buc, 0);
    expect(e).toBeGreaterThanOrEqual(1);
    const r = priceCabinetV2(corp(), catalog, {
      today: AZI,
      resolved: rezolvat([reteta('TEST_A.r', [linie('PLINTH_CORNER'), linie('PLINTH_CORNER')]), reteta('TEST_B.r', [linie('PLINTH_CORNER')])]),
    });
    const rolul = r.avertizari.filter((t: string) => t.startsWith('Rolul „PLINTH_CORNER" nu are articol ales'));
    expect(rolul).toEqual([                        // una pentru TEST_A.r (2 linii × e evenimente), una pentru TEST_B.r
      `Rolul „PLINTH_CORNER" nu are articol ales — ${2 * e} NU au fost incluse în preț.`,
      `Rolul „PLINTH_CORNER" nu are articol ales — ${e} NU au fost incluse în preț.`,
    ]);
    expect(r.avertizari.filter((t: string) => COADA.test(t))).toHaveLength(0);
  });

  it('peste MAX_RECIPE_WARNINGS chei distincte: primele 20 si un singur rand de coada', () => {
    const extra = Array.from({ length: 30 }, (_, i) => reteta(`TEST_${i}.r`, [linie(`ZZ_ROL_${i}`)]));
    const r = priceCabinetV2(corp(), catalog, { today: AZI, resolved: rezolvat(extra) });
    const nedefinite = r.avertizari.filter((t: string) => /^Rolul „ZZ_ROL_\d+" nu e definit/.test(t));
    expect(nedefinite).toHaveLength(MAX_RECIPE_WARNINGS);
    expect(coada(r.avertizari)).toBe(10);           // runda 6: coada numara cheile de peste primele 20
  });

  it('scenariul review-ului (la scara mica): 100 de coduri × 50 de linii, rol necunoscut si rol fara articol → liste marginite, prețurile neschimbate', () => {
    for (const rol of ['ZZ_NOT_A_ROLE', 'PLINTH_CORNER']) {
      const extra = Array.from({ length: 100 }, (_, i) => reteta(`T${i}.r`, Array.from({ length: 50 }, () => linie(rol))));
      const opt = { today: AZI, resolved: rezolvat(extra) };
      const fara = { today: AZI, resolved: rezolvat([]) };
      const N = 30;
      const t = priceOfferV2(oferta(N), catalog, opt);
      for (const x of t.rezultate) expect(x.r.avertizari.length).toBeLessThanOrEqual(MAX_RECIPE_WARNINGS + 2);
      const deb = cutListV2(oferta(N), catalog, opt);
      expect(deb.avertizari.length).toBe(MAX_OFFER_WARNINGS + 1);
      expect(coada(deb.avertizari)).toBeGreaterThan(0);
      expect(supplyNeedsV2(oferta(N), catalog, opt).avertizari.length).toBeLessThanOrEqual(MAX_OFFER_WARNINGS + 1);
      expect(JSON.stringify(t).length).toBeLessThan(2_000_000);
      /* liniile cu rol fara articol nu intra in pret: totalul e cel fara retetele de test */
      expect(t.final).toBeCloseTo(priceOfferV2(oferta(N), catalog, fara).final, 6);
    }
  });
});

describe('limita dura pe liste', () => {
  it('sub limita lista ramane neatinsa (acelasi obiect); peste, primele N si un rand cu restul', () => {
    const scurta = ['a', 'b'];
    expect(limiteazaAvertizari(scurta, 2)).toBe(scurta);
    expect(scurta).toEqual(['a', 'b']);
    const lunga = Array.from({ length: 150 }, (_, i) => `w${i}`);
    limiteazaAvertizari(lunga, MAX_LIST_WARNINGS);
    expect(lunga).toHaveLength(MAX_LIST_WARNINGS + 1);
    expect(lunga[MAX_LIST_WARNINGS]).toBe('… și încă 50 avertizări nu sunt afișate.');
    const una = Array.from({ length: 101 }, (_, i) => `w${i}`);
    expect(limiteazaAvertizari(una, 100)[100]).toBe('… și încă 1 avertizare nu este afișată.');
  });

  /* runda 6 (rest din recipe-cap-warning-amplification-oom): sink-ul camerei avertizeaza o data pe articol, in timp ce
     camera se calculeaza (inainte: o data pe linie si pe eveniment, taiate abia la MAX_LIST_WARNINGS) */
  it('camera: liniile retetelor camerei cu articol lipsa avertizeaza o singura data pe articol, nu pe linie × eveniment', () => {
    const extra = Array.from({ length: 3 }, (_, i) => reteta(`TEST_CAM_${i}.r`, Array.from({ length: 50 }, () => linie('LED_STRIP', 'ADJACENT_PAIR'))));
    const t = priceOfferV2(oferta(3), catalog, { today: AZI, resolved: rezolvat(extra, { PLINTH_CORNER: null, LED_STRIP: 'lipsa_led' }) });
    const cam = t.camereCalc.K.avertizari as string[];
    expect(cam.filter(a => a.startsWith('Articolul „lipsa_led" (LED_STRIP)'))).toHaveLength(1);
    expect(cam.length).toBeLessThan(10);
    expect(coada(cam)).toBe(0);
  });
});

describe('limita de linii rezolvate (MAX_RECIPE_LINES)', () => {
  const cuLinii = (n: number) => {
    const extra = [];
    for (let rest = n; rest > 0; rest -= 50) extra.push(reteta(`L${extra.length}.r`, Array.from({ length: Math.min(50, rest) }, () => linie('LED_DRIVER', 'CABINET', 'SKIP'))));
    return rezolvat(extra);
  };
  const codDe = (f: () => unknown) => {
    try { f(); return null; } catch (e) { return e instanceof PricingInputError ? e.code : `alta eroare: ${(e as Error).message}`; }
  };

  it('exact la limita merge; o linie peste → TOO_MANY_RECIPE_LINES pe corp si pe oferta', () => {
    const laLimita = cuLinii(MAX_RECIPE_LINES - PLATFORMA);
    expect(codDe(() => priceCabinetV2(corp(), catalog, { today: AZI, resolved: laLimita }))).toBeNull();
    const peste = cuLinii(MAX_RECIPE_LINES - PLATFORMA + 1);
    expect(codDe(() => priceCabinetV2(corp(), catalog, { today: AZI, resolved: peste }))).toBe('TOO_MANY_RECIPE_LINES');
    expect(codDe(() => priceOfferV2(oferta(1), catalog, { today: AZI, resolved: peste }))).toBe('TOO_MANY_RECIPE_LINES');
    expect(codDe(() => cutListV2(oferta(1), catalog, { today: AZI, resolved: peste }))).toBe('TOO_MANY_RECIPE_LINES');
    expect(codDe(() => supplyNeedsV2(oferta(1), catalog, { today: AZI, resolved: peste }))).toBe('TOO_MANY_RECIPE_LINES');
  });

  it('o firma la limitele de salvare (100 de coduri, salvate in AMBELE seturi, × 50 de linii) incape: la v2 un cod se rezolva o singura data', () => {
    const randuri = ['v1', 'v2'].flatMap(set => Array.from({ length: 100 }, (_, i) => ({
      companyId: 'c1', code: `F${i}.r`, appliesTo: 'X', recipeSet: set as 'v1' | 'v2', isActive: true,
      lines: Array.from({ length: 50 }, () => linie('LED_DRIVER', 'CABINET', 'SKIP')),
    })));
    const retete = resolveRecipes(randuri as never, 'v2');
    const linii = retete.reduce((s, r) => s + r.lines.length, 0);
    expect(linii).toBe(PLATFORMA + 100 * 50);
    expect(linii).toBeLessThanOrEqual(MAX_RECIPE_LINES);
    /* randul v2 bate randul v1 cu acelasi cod */
    expect(retete.filter(r => r.code === 'F7.r').map(r => r.recipeSet)).toEqual(['v2']);
    const r0 = resolveCatalog(catalog, { recipeSet: 'v2' });
    expect(codDe(() => priceCabinetV2(corp(), catalog, { today: AZI, resolved: { ...r0, recipes: retete } as never }))).toBeNull();
    /* si o suprascriere a unui cod al platformei il inlocuieste, nu se adauga langa el */
    const peste = resolveRecipes([{ companyId: 'c1', code: RECIPES_V1[0].code, appliesTo: 'X', recipeSet: 'v2', isActive: true, lines: [linie('LED_DRIVER')] }] as never, 'v2');
    expect(peste.reduce((s, r) => s + r.lines.length, 0)).toBe(PLATFORMA - RECIPES_V1[0].lines.length + 1);
  });

  it('limita acopera setul platformei plus 100 de coduri ale firmei × 50 de linii', () => {
    expect(PLATFORMA).toBe(73);
    expect(MAX_RECIPE_LINES).toBeGreaterThanOrEqual(PLATFORMA + 100 * 50);
    /* clona: motorul nu modifica catalogul rezolvat (doua calcule la rand dau acelasi rezultat) */
    const r = cuLinii(100 * 50);
    const a = priceCabinetV2(clona(corp()), catalog, { today: AZI, resolved: r });
    const b = priceCabinetV2(clona(corp()), catalog, { today: AZI, resolved: r });
    expect(b).toEqual(a);
  });
});
