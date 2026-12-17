/* Ce aduce motorul v2 peste paritate (OR-2, docs/20 punctele 2–9): fronturi pe zone si componente, rezolvarea pe rol,
   manopera A + B, echipa, montaj si transport, setul de retete v2, layoutCabinet. Catalogul e cel anonimizat din
   fixtures; articolele noi ale setului v2 primesc aici preturi INVENTATE (1 leu), marcate ESTIMATED. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as tipuri from '../src/legacy/tipuri-corpuri.js';
import * as v2 from '../src/v2/engine';
import * as v2deb from '../src/v2/cut-list';
import { PLATFORM_ROLES, resolveLegacyCatalog } from '../src/v2/catalog-v1';
import { faceArea, layoutFromResult, toPanel3d, type EngineCabinetResult } from '../src/v2/layout';
import {
  PricingInputError, layoutCabinet, priceCabinet, priceCabinetV2, priceOffer, priceOfferV2, resolveCatalog,
  type Cabinet, type Catalog, type Offer
} from '../src/index';
import { AZI, OFERTE, aplicaVarianta, clona, construiesteOferta, corpDin, placiNestingDin } from './harness.mjs';

const FIX = path.join(__dirname, 'fixtures');
const citeste = (f: string) => JSON.parse(fs.readFileSync(path.join(FIX, f), 'utf8'));
const catalog = citeste('catalog.snapshot.json');
const opt = { azi: AZI };
const OPT = { today: AZI };
const close = (a: number, b: number, tol = 1e-9) => expect(Math.abs(a - b)).toBeLessThanOrEqual(tol * Math.max(1, Math.abs(b)));

const corp = (tip: string, supra: Record<string, unknown> = {}, cat = catalog) => corpDin(tipuri, tip, clona(supra), cat) as Cabinet & Record<string, any>;
const calc = (c: unknown, cat = catalog, o: Record<string, unknown> = opt) => v2.calculeazaCorp(clona(c), clona(cat), o) as any;
const mdf = catalog.mdf.find((m: any) => m.activ !== false).id as string;
const pal2 = catalog.pal[1].id as string;
const REGULI = resolveLegacyCatalog(catalog).rules;   // tariful in lei (manopera e in EUR in fotografie), pierderile ca fractie

describe('baza manoperei B = costurile motorului, fara adaos (toate cele 1032 de cazuri)', () => {
  it('suma pe categorii = costurile pe material, feronerie si consumabile', () => {
    const f = citeste('corpuri-extins.json');
    const cataloage = Object.fromEntries(Object.entries(f.variante).map(([k, v]) => [k, aplicaVarianta(catalog, v)]));
    let n = 0;
    for (const c of f.cazuri) {
      const r = calc(corp(c.tip, c.supra, cataloage[c.varianta]), cataloage[c.varianta]);
      const b = (k: string) => r.manopera.B.byCategory[k].base;
      const k = r.costuri;
      close(b('CARCASS_PAL'), k.palCorp + k.pfl, 1e-9);
      close(b('FRONT_PAL') + b('FRONT_MDF'), k.palFront, 1e-9);
      close(b('GLASS'), k.sticla, 1e-9);
      close(b('WORKTOP'), k.blat + k.contrablat, 1e-9);
      close(b('EDGE_BAND'), k.cant, 1e-9);
      close(b('HARDWARE'), k.feronerie + k.consumabile, 1e-9);
      expect(r.manopera.A.valoare).toBeGreaterThanOrEqual(0);
      n++;
    }
    expect(n).toBeGreaterThanOrEqual(1000);
  });
});

describe('layoutCabinet: suprafata desenata = suprafata platita (toate cele 1032 de cazuri)', () => {
  it('fronturi pe material, sticla, numarul de piese', () => {
    const f = citeste('corpuri-extins.json');
    const cataloage = Object.fromEntries(Object.entries(f.variante).map(([k, v]) => [k, aplicaVarianta(catalog, v)]));
    for (const c of f.cazuri) {
      const r = calc(corp(c.tip, c.supra, cataloage[c.varianta]), cataloage[c.varianta]);
      const lay = layoutFromResult(r as EngineCabinetResult);
      const fronturi = lay.panels.filter(p => p.mat === 'front');
      const pieseFront = r.panouri.filter((p: any) => p.mat === 'front' && p.l1 > 0 && p.l2 > 0).reduce((s: number, p: any) => s + p.buc, 0);
      expect(fronturi.length, c.id).toBe(pieseFront);
      close(fronturi.reduce((s, p) => s + faceArea(p), 0), r.arii.front * 1e6, 1e-9);
      for (const [id, fm] of Object.entries(r.frontPeMaterial) as [string, any][]) {
        close(fronturi.filter(p => p.materialId === id).reduce((s, p) => s + faceArea(p), 0), fm.arie * 1e6, 1e-9);
      }
      close(lay.panels.filter(p => p.mat === 'sticla').reduce((s, p) => s + faceArea(p), 0), r.arii.sticla * 1e6, 1e-9);
      for (const p of lay.panels) for (const v of [p.x, p.y, p.z, p.w, p.h, p.d]) expect(Number.isFinite(v), c.id).toBe(true);
    }
  });

  it('fronturile (usi, sertare, fronturi de electrocasnic) stau in fata corpului, fara corpul de colt', () => {
    const f = citeste('corpuri-extins.json');
    let verificate = 0;
    for (const c of f.cazuri) {
      const cat = aplicaVarianta(catalog, f.variante[c.varianta]);
      const r = calc(corp(c.tip, c.supra, cat), cat);
      const lay = layoutFromResult(r as EngineCabinetResult);
      if (lay.approximate) continue;
      for (const p of lay.panels.filter(x => ['DOOR', 'DRAWER_FRONT', 'APPLIANCE_FRONT'].includes(x.role))) {
        expect(Math.abs(p.x) + p.w / 2, `${c.id} ${p.name}`).toBeLessThanOrEqual(lay.width / 2 + 1);
        expect(p.y - p.h / 2, `${c.id} ${p.name}`).toBeGreaterThanOrEqual(-1);
        expect(p.y + p.h / 2, `${c.id} ${p.name}`).toBeLessThanOrEqual(lay.height + 1);
        verificate++;
      }
      /* sertarele nu se suprapun pe aceeasi coloana */
      const sertare = lay.panels.filter(x => x.role === 'DRAWER_FRONT').sort((a, b) => a.x - b.x || a.y - b.y);
      for (let i = 1; i < sertare.length; i++) {
        if (Math.abs(sertare[i].x - sertare[i - 1].x) > 1) continue;
        expect(sertare[i].y - sertare[i].h / 2, c.id).toBeGreaterThanOrEqual(sertare[i - 1].y + sertare[i - 1].h / 2 - 1e-6);
      }
    }
    expect(verificate).toBeGreaterThan(1000);
  });

  it('se converteste in Panel3d (metri), cu miscarea usilor si sertarelor', () => {
    const lay = layoutCabinet(corp('buc_baza'), catalog, OPT);
    const p3 = toPanel3d(lay);
    const usi = p3.filter(p => p.role === 'DOOR_FRONT');
    expect(usi).toHaveLength(2);
    expect(usi[0].motion?.type).toBe('ROTATE_Y');
    expect(Math.max(...p3.map(p => p.w))).toBeLessThan(1);   // metri, nu mm
    const sertare = toPanel3d(layoutCabinet(corp('dor_comoda'), catalog, OPT)).filter(p => p.role === 'DRAWER_FRONT');
    expect(sertare).toHaveLength(4);
    expect(new Set(sertare.map(p => p.y.toFixed(4))).size).toBe(4);   // stivuite, nu suprapuse
  });
});

describe('fronturile pe zone si componente (§9.6)', () => {
  it('un corp vechi (doar palFrontId) da acelasi pret ca motorul vechi', () => {
    for (const tip of ['buc_baza', 'buc_sertare', 'dor_dulap', 'buc_coloana', 'buc_colt']) {
      const c = corp(tip);
      expect(priceCabinetV2(c, catalog, OPT).costuri).toEqual(priceCabinet(c, catalog, OPT).costuri);
    }
  });

  it('frontMaterials.DOOR schimba doar usile: cost, debitare si plan de taiere', () => {
    const baza = calc(corp('buc_baza'));
    const c = corp('buc_baza', { frontMaterials: { DOOR: mdf } });
    const r = calc(c);
    expect(r.costuri.palCorp).toBe(baza.costuri.palCorp);
    expect(r.costuri.palFront).not.toBe(baza.costuri.palFront);
    const usi = r.panouri.filter((p: any) => p.component === 'DOOR');
    expect(usi.every((p: any) => p.materialId === mdf)).toBe(true);
    expect(Object.keys(r.frontPeMaterial)).toEqual([mdf]);
    /* MDF-ul nu primeste cant ABS */
    expect(usi.every((p: any) => !p.muchii || Object.values(p.muchii).every(v => !v))).toBe(true);
    const oferta = { camere: [{ id: 'cam', tip: 'bucatarie' }], corpuri: [c], extra: [], ajustari: {} };
    const deb = v2deb.listaDebitare(clona(oferta), clona(catalog), opt) as any;
    expect(deb.peMaterial[mdf].repere.every((x: any) => x.reper.startsWith('Ușă'))).toBe(true);
    expect(deb.peMaterial[catalog.pal[0].id].repere.some((x: any) => x.reper.startsWith('Ușă'))).toBe(false);
    expect(deb.peMaterial[mdf].nesting).toBeNull();   // MDF-ul se cumpara la m², fara plan de taiere
  });

  it('fronts[i].materialId schimba o singura usa; PAL pe PAL ramane in planul de taiere al materialului lui', () => {
    const c = corp('buc_baza', { fronts: [{ kind: 'DOOR', materialId: pal2 }, { kind: 'DOOR' }] });
    const r = calc(c);
    const usi = r.panouri.filter((p: any) => p.component === 'DOOR');
    expect(usi.map((p: any) => [p.materialId, p.buc])).toEqual([[pal2, 1], [catalog.pal[0].id, 1]]);
    const deb = v2deb.listaDebitare(clona({ camere: [{ id: 'cam', tip: 'bucatarie' }], corpuri: [c], extra: [], ajustari: {} }), clona(catalog), opt) as any;
    expect(deb.peMaterial[pal2].repere.map((x: any) => x.reper)).toEqual(['Ușă']);
    expect(deb.peMaterial[pal2].nesting).not.toBeNull();
  });

  it('zonele camerei: sus pe MDF, jos pe PAL; palFrontId castiga peste zona', () => {
    const fara = (tip: string) => { const c = corp(tip); delete c.palFrontId; return c; };
    const zone = { roomMaterials: { frontUpper: mdf } };
    expect(Object.keys(calc(fara('buc_suspendat'), catalog, { ...opt, ...zone }).frontPeMaterial)).toEqual([mdf]);
    expect(Object.keys(calc(fara('buc_baza'), catalog, { ...opt, ...zone }).frontPeMaterial)).toEqual([catalog.pal[0].id]);
    expect(Object.keys(calc(corp('buc_suspendat'), catalog, { ...opt, ...zone }).frontPeMaterial)).toEqual([catalog.pal[0].id]);
    /* in oferta, zonele vin din camera */
    const oferta = { camere: [{ id: 'cam', tip: 'bucatarie', zoneMaterials: { frontUpper: mdf } }], corpuri: [fara('buc_suspendat'), fara('buc_baza')], extra: [], ajustari: {} };
    const t = v2.totaluriOferta(clona(oferta), clona(catalog), opt) as any;
    expect(Object.keys(t.rezultate[0].r.frontPeMaterial)).toEqual([mdf]);
    expect(Object.keys(t.rezultate[1].r.frontPeMaterial)).toEqual([catalog.pal[0].id]);
    expect(t.parteMdf).toBeGreaterThan(0);
  });

  it('oferta cu fronturi pe al doilea PAL si pe MDF: placi intregi, necesar si raportul MDF pe material', () => {
    const cat = aplicaVarianta(catalog, { setari: { taxarePlaci: 'placiIntregi' } });
    const pal0 = catalog.pal[0].id;
    const oferta = {
      camere: [{ id: 'cam', tip: 'bucatarie', optiuni: {} }],
      corpuri: [
        corp('buc_baza', { id: 'A', frontMaterials: { DOOR: pal2 } }, cat),
        corp('buc_sertare', { id: 'B', frontMaterials: { DRAWER_FRONT: mdf } }, cat),
        corp('buc_suspendat', { id: 'C' }, cat)
      ],
      extra: [], ajustari: {}
    };
    const deb = v2deb.listaDebitare(clona(oferta), clona(cat), opt) as any;
    expect(deb.peMaterial[pal2].nesting).not.toBeNull();
    expect(deb.peMaterial[mdf].nesting).toBeNull();
    const placiNesting = placiNestingDin(deb);
    const o2 = { ...opt, placiNesting };
    const t = v2.totaluriOferta(clona(oferta), clona(cat), o2) as any;
    /* placile intregi: PAL-ul al doilea e taxat pe placile lui din nesting; MDF-ul nu (se cumpara la m²) */
    const d2 = t.detaliiPlaci.find((d: any) => d.id === pal2);
    expect(d2.nrPlaci).toBe(placiNesting[pal2].nrPlaci);
    const rA = t.rezultate[0].r, rB = t.rezultate[1].r;
    close(d2.costProcent, rA.frontPeMaterial[pal2].cost, 1e-2);
    expect(t.detaliiPlaci.some((d: any) => d.id === mdf)).toBe(false);
    /* necesarul: usile pe PAL-ul al doilea, fronturile de sertar la m² de MDF */
    const nec = v2.necesarAprovizionare(clona(oferta), clona(cat), o2) as any;
    close(nec.placi.find((p: any) => p.id === pal2).arie, rA.frontPeMaterial[pal2].arie, 1e-9);
    close(nec.mdf.find((m: any) => m.id === mdf).arie, rB.frontPeMaterial[mdf].arie, 1e-9);
    /* raportul PAL / MDF: doar corpul cu fronturi MDF conteaza, cu toata valoarea lui (toate fronturile lui sunt MDF) */
    const vanzare = t.rezultate.reduce((s: number, x: any) => s + x.r.costuri.vanzare * x.q, 0);
    close(t.parteMdf, Math.round(rB.costuri.vanzare / vanzare * 100) / 100, 1e-9);
    expect(Object.keys(rA.frontPeMaterial)).toEqual([pal2]);
    expect(pal0).not.toBe(pal2);
  });

  it('coloana: usa de sus (DOOR_UPPER) pe alt material decat cea de jos', () => {
    const r = calc(corp('buc_coloana', { frontMaterials: { DOOR_UPPER: mdf } }));
    const usi = r.panouri.filter((p: any) => p.component === 'DOOR_UPPER' || p.component === 'DOOR_LOWER');
    expect(usi.map((p: any) => [p.component, p.materialId])).toEqual([['DOOR_UPPER', mdf], ['DOOR_LOWER', catalog.pal[0].id]]);
    /* fara suprascriere ramane un singur rand, ca azi */
    expect(calc(corp('buc_coloana')).panouri.filter((p: any) => String(p.nume).startsWith('Ușă'))).toHaveLength(1);
  });

  it('inaltimi pe fronturile de sertar (o coloana): fronturile si cutiile urmeaza inaltimile', () => {
    const inaltimi = [180, 180, 220, 220];
    const r = calc(corp('dor_comoda', { fronts: inaltimi.map(h => ({ kind: 'DRAWER_FRONT', heightMm: h })) }));
    const fs2 = r.panouri.filter((p: any) => p.component === 'DRAWER_FRONT');
    expect(fs2.map((p: any) => [p.l1, p.buc])).toEqual([[180, 2], [220, 2]]);
    expect(r.avertizari.some((a: string) => a.includes('Înălțimile cerute'))).toBe(false);
    /* prea mari: impartire egala, cu avertizare */
    const prea = calc(corp('dor_comoda', { fronts: [400, 400, 400, 400].map(h => ({ kind: 'DRAWER_FRONT', heightMm: h })) }));
    expect(prea.avertizari.some((a: string) => a.includes('Înălțimile cerute'))).toBe(true);
    expect(prea.panouri.filter((p: any) => p.component === 'DRAWER_FRONT')).toHaveLength(1);
  });

  it('cornisa ia materialul componentei CORNICE si latimea din regula', () => {
    const cam = { id: 'cam', tip: 'bucatarie', optiuni: { cornisa: true }, frontMaterials: { CORNICE: mdf } };
    const corpuri = [{ ...corp('buc_suspendat'), cameraId: 'cam' }];
    const rc = v2.calculeazaCamera(clona(cam), clona(corpuri), clona(catalog), opt) as any;
    const linie = rc.linii.find((l: any) => l.id === 'cornisa');
    expect(linie.matId).toBe(mdf);
    const R = resolveCatalog(catalog, { rules: { corniceBandMm: 150 } });
    const rc150 = v2.calculeazaCamera(clona(cam), clona(corpuri), clona(catalog), { ...opt, resolved: R }) as any;
    close(rc150.linii.find((l: any) => l.id === 'cornisa').cant / linie.cant, 1.5, 1e-2);
  });
});

describe('rezolvarea pe rol (§9.3) si politicile de lipsa', () => {
  const altArticol = catalog.feronerie.find((f: any) => f.activ !== false && !['maner', 'balama_amortizare', 'picior_reglabil'].includes(f.id)).id;

  it('handleItemId, hingeItemId si legItemId inlocuiesc articolul rolului', () => {
    const ids = (r: any) => r.liniiFeronerie.map((l: any) => l.id);
    expect(ids(calc(corp('buc_baza')))).toContain('maner');
    const r = calc(corp('buc_baza', { handleItemId: altArticol }));
    expect(ids(r)).not.toContain('maner');
    expect(r.liniiFeronerie.find((l: any) => l.id === altArticol && l.role === 'HANDLE')).toBeTruthy();
    expect(ids(calc(corp('buc_baza', { hingeItemId: altArticol })))).not.toContain('balama_amortizare');
    expect(ids(calc(corp('dor_dulap', { legItemId: altArticol })))).not.toContain('picior_reglabil');
  });

  it('drawerSystem: BALL_SLIDE trece corpul pe glisiere cu bile', () => {
    const ids = (r: any) => r.liniiFeronerie.map((l: any) => l.id);
    expect(ids(calc(corp('buc_sertare')))).toContain('tandembox');
    const r = calc(corp('buc_sertare', { drawerSystem: 'BALL_SLIDE' }));
    expect(ids(r)).toContain('glisiera_bile');
    expect(ids(r)).not.toContain('tandembox');
  });

  it('suprascrierea pe camera si pe proiect, corpul castiga', () => {
    const ids = (o: Record<string, unknown>, c = corp('buc_baza')) => calc(c, catalog, { ...opt, ...o }).liniiFeronerie.map((l: any) => l.id);
    expect(ids({ projectRoleOverrides: { HANDLE: altArticol } })).not.toContain('maner');
    expect(ids({ roomRoleOverrides: { HANDLE: altArticol } })).not.toContain('maner');
    expect(ids({ roomRoleOverrides: { HANDLE: altArticol } }, corp('buc_baza', { handleItemId: 'maner' }))).toContain('maner');
  });

  const cuPolitica = (policy: string) => {
    const R = resolveLegacyCatalog(catalog);
    return { ...R, recipes: R.recipes.map(r => ({ ...r, lines: r.lines.map(l => (l.componentRole === 'HANDLE' ? { ...l, missingPolicy: policy as any } : l)) })) };
  };

  it('ZERO_PRICE: manerul lipsa intra cu pret 0, de verificat', () => {
    const cat = clona(catalog); cat.feronerie = cat.feronerie.filter((f: any) => f.id !== 'maner');
    const r = calc(corp('buc_baza', {}, cat), cat, { ...opt, resolved: { ...cuPolitica('ZERO_PRICE'), catalog: cat } });
    const l = r.liniiFeronerie.find((x: any) => x.id === 'maner');
    expect(l).toMatchObject({ pret: 0, val: 0, toVerify: true, priceStatus: 'ESTIMATED' });
  });

  it('FALLBACK_FIRST_ACTIVE: manerul inactiv e inlocuit cu primul articol activ cu rolul HANDLE', () => {
    const cat = clona(catalog);
    cat.feronerie.find((f: any) => f.id === 'maner').activ = false;
    cat.feronerie.push({ ...cat.feronerie.find((f: any) => f.id === 'maner'), id: 'maner_rezerva', nume: 'Mâner de rezervă', activ: true, role: 'HANDLE' });
    const r = calc(corp('buc_baza', {}, cat), cat, { ...opt, resolved: { ...cuPolitica('FALLBACK_FIRST_ACTIVE'), catalog: cat } });
    expect(r.liniiFeronerie.map((x: any) => x.id)).toContain('maner_rezerva');
    expect(r.avertizari.some((a: string) => a.includes('Mâner de rezervă'))).toBe(true);
  });
});

describe('setul de retete v2 (§9.10): liniile noi sunt „de verificat”, v1 nu se schimba', () => {
  /* catalogul cu articolele propuse pentru rolurile noi, la preturi INVENTATE (1 leu), ESTIMATED */
  const catV2 = clona(catalog);
  for (const r of Object.values(PLATFORM_ROLES)) {
    if (!r.newInV2) continue;
    const lista = catV2[r.list] as any[];
    if (!lista.some(x => x.id === r.legacyId)) lista.push({ id: r.legacyId, nume: `Test ${r.role}`, pret: 1, moneda: 'RON', um: 'buc', activ: true, priceStatus: 'ESTIMATED', actualizat: AZI });
  }

  it('v2 adauga linii noi marcate; v1 pe acelasi catalog = v1 pe catalogul de azi', () => {
    let noi = 0;
    for (const tip of ['buc_baza', 'buc_sertare', 'dor_dulap', 'buc_coloana', 'buc_suspendat']) {
      const c = corp(tip, {}, catV2);
      const v1 = calc(c, catV2), v1azi = calc(corp(tip), catalog);
      expect(v1.costuri).toEqual(v1azi.costuri);
      expect([...v1.liniiFeronerie, ...v1.liniiConsumabile].some((l: any) => l.toVerify)).toBe(false);
      const v2r = calc(c, catV2, { ...opt, recipeSet: 'v2' });
      const marcate = [...v2r.liniiFeronerie, ...v2r.liniiConsumabile].filter((l: any) => l.toVerify);
      expect(marcate.length, tip).toBeGreaterThan(0);
      expect(marcate.every((l: any) => l.priceStatus === 'ESTIMATED' && PLATFORM_ROLES[l.role]?.newInV2)).toBe(true);
      expect(v2r.costuri.total).toBeGreaterThan(v1.costuri.total);
      noi += marcate.length;
    }
    expect(noi).toBeGreaterThan(5);
  });

  it('fara articolele noi in catalog, v2 nu adauga nimic (SKIP) si nu avertizeaza', () => {
    const c = corp('buc_baza');
    const a = calc(c), b = calc(c, catalog, { ...opt, recipeSet: 'v2' });
    expect(b.costuri).toEqual(a.costuri);
    expect(b.avertizari).toEqual(a.avertizari);
  });
});

describe('manopera A si B (§9.7–9.8)', () => {
  const doar = (k: string, v: number, extra: Record<string, unknown> = {}) =>
    resolveCatalog(catalog, { rules: { labourB: { percent: { CARCASS_PAL: 0, FRONT_PAL: 0, FRONT_MDF: 0, GLASS: 0, WORKTOP: 0, EDGE_BAND: 0, HARDWARE: 0, [k]: v }, excludeWaste: false, minPerPiece: 0, minPerCabinet: 0, ...extra } as any } });

  it('A si B se calculeaza mereu; B = procent × cost fara adaos; excludeWaste scoate pierderile', () => {
    const c = corp('buc_baza');
    const r = calc(c, catalog, { ...opt, resolved: doar('CARCASS_PAL', 0.5) });
    close(r.manopera.B.value, 0.5 * (r.costuri.palCorp + r.costuri.pfl));
    expect(r.manopera.A.valoare).toBeGreaterThan(0);
    expect(r.costuri.manopera).toBe(r.manopera.A.valoare);   // pricedBy implicit = A
    const pierderi = REGULI.wasteSheet;
    const fara = calc(c, catalog, { ...opt, resolved: doar('CARCASS_PAL', 0.5, { excludeWaste: true }) });
    close(fara.manopera.B.value, 0.5 * (r.costuri.palCorp + r.costuri.pfl) / (1 + pierderi), 1e-6);
  });

  it('pricedBy = B: manopera din pret e B, cu adaosul pe manopera; termenul ramane din A', () => {
    const R = doar('HARDWARE', 1);
    const RB = { ...R, rules: { ...R.rules, labourPricedBy: 'B' as const } };
    const c = corp('buc_baza');
    const a = calc(c, catalog, { ...opt, resolved: R }), b = calc(c, catalog, { ...opt, resolved: RB });
    close(b.costuri.manopera, b.manopera.B.value);
    close(b.costuri.manopera, a.costuri.feronerie + a.costuri.consumabile);
    expect(b.ore).toBe(a.ore);
    expect(b.costuri.vanzare).not.toBe(a.costuri.vanzare);
  });

  it('minimele pe piesa si pe corp; diferenta ±15 % e semnalata', () => {
    const c = corp('buc_baza');
    const fara = calc(c, catalog, { ...opt, resolved: doar('HARDWARE', 0.01) });
    const cuMinPiesa = calc(c, catalog, { ...opt, resolved: doar('HARDWARE', 0.01, { minPerPiece: 5 }) });
    expect(cuMinPiesa.manopera.B.value).toBeGreaterThan(fara.manopera.B.value);
    const cuMinCorp = calc(c, catalog, { ...opt, resolved: doar('HARDWARE', 0.01, { minPerCabinet: 999 }) });
    expect(cuMinCorp.manopera.B.value).toBe(999);
    expect(fara.manopera.over15).toBe(true);
    expect(typeof fara.manopera.diffPercent).toBe('number');
  });

  it('tarifele pe activitate (modul pe operatii) si serviciile cumparate', () => {
    const cat = aplicaVarianta(catalog, { setari: { manoperaMod: 'operatii' } });
    const c = corp('buc_baza', {}, cat);
    const R = resolveLegacyCatalog(cat);
    const baza = calc(c, cat, { ...opt, resolved: R });
    const rata = R.rules.labourRate;
    const scump = calc(c, cat, { ...opt, resolved: { ...R, rules: { ...R.rules, activityRates: { CUTTING: rata * 2, EDGE_BANDING: rata, DRILLING: rata, ASSEMBLY: rata } } } });
    expect(scump.manopera.A.valoare).toBeGreaterThan(baza.manopera.A.valoare);
    const serviciu = calc(c, cat, { ...opt, resolved: { ...R, rules: { ...R.rules, purchasedServices: ['CUTTING'] } } });
    close(serviciu.ore, Math.round((baza.manopera.A.minutePeActivitate.ASSEMBLY + baza.manopera.A.minutePeActivitate.EDGE_BANDING + baza.manopera.A.minutePeActivitate.DRILLING) / 60 * 100) / 100, 1e-9);
    expect(serviciu.manopera.A.minutePeActivitate.CUTTING).toBe(0);
    /* in modul pe tip de corp serviciul nu schimba orele */
    const corpMod = calc(corp('buc_baza'), catalog, { ...opt, resolved: { ...resolveLegacyCatalog(catalog), rules: { ...resolveLegacyCatalog(catalog).rules, purchasedServices: ['CUTTING'] } } });
    expect(corpMod.ore).toBe(calc(corp('buc_baza')).ore);
  });
});

describe('oferta: echipa, montaj si transport (§9.7, §9.9)', () => {
  const oferta = (ajustari: Record<string, unknown> = {}) => construiesteOferta(tipuri, OFERTE.bucatarie, catalog, ajustari) as Offer & Record<string, any>;
  const tot = (o: any, extra: Record<string, unknown> = {}) => v2.totaluriOferta(clona(o), clona(catalog), { ...opt, ...extra }) as any;

  it('fara campuri noi, oferta v2 = oferta veche (prin fatada)', () => {
    const o = oferta({ montajActiv: true, montajProcent: 8, transport: 150 });
    const a = priceOffer(clona(o), catalog, OPT) as any, b = priceOfferV2(clona(o), catalog, OPT) as any;
    for (const k of ['produse', 'discount', 'montaj', 'transport', 'net', 'tva', 'final', 'cost']) expect(b[k], k).toBe(a[k]);
    expect(b.livrare).toEqual(a.livrare);
  });

  it('echipa da zilele; suprascrierea {people, days} da orele de pret, ca rand separat', () => {
    const o = oferta();
    const t = tot(o, { team: { people: 1, hoursPerDay: 8, efficiency: 1 } });
    expect(t.livrare.oreZi).toBe(8);
    expect(t.livrare.zileLucru).toBe(Math.max(REGULI.minWorkDays, Math.ceil(t.ore / 8 - 1e-9)));
    const azi = tot(o);
    const s = tot(o, { teamOverride: { people: 2, days: 3 } });
    expect(s.manopera.oreEchipa).toBe(48);   // 2 oameni × 3 zile × 8 h (ziua de om implicita; fara echipa definita)
    close(s.man, 48 * REGULI.labourRate, 1e-9);
    close(s.cost, s.mat + s.fer + s.man + s.extra, 1e-9);
    close(s.manopera.ajustareEchipa.cost, s.man - azi.man, 1e-9);
    expect(s.livrare.zileLucru).toBe(Math.max(REGULI.minWorkDays, 3));
    expect(tot(o, { teamOverride: { people: 2, days: 9 } }).livrare.zileLucru).toBe(9);
  });

  it('montajul: procent nou = procent vechi; pe corp, pe ml, pe ore; doar o metoda', () => {
    const vechi = tot(oferta({ montajActiv: true, montajProcent: 8 }));
    expect(tot(oferta({ montaj: { method: 'PERCENT', percent: 8 } })).montaj).toBe(vechi.montaj);
    const o = oferta({ montaj: { method: 'PER_CABINET', perCabinet: 100 } });
    const nrCorpuri = o.corpuri.reduce((s: number, c: any) => s + (c.cantitate || 1), 0);
    expect(tot(o).montaj).toBe(100 * nrCorpuri);
    const ml = tot(oferta({ montaj: { method: 'PER_ML', perMl: 200 } }));
    close(ml.montaj, Math.round(ml.rezultate.reduce((s: number, x: any) => s + x.r.W / 1000 * x.q, 0) * 200), 1e-9);
    expect(tot(oferta({ montaj: { method: 'HOURS', people: 2, hours: 5 } })).montaj).toBe(Math.round(2 * 5 * REGULI.labourRate / REGULI.roundingStep) * REGULI.roundingStep);
    expect(() => priceOfferV2(oferta({ montajActiv: true, montajProcent: 8, montaj: { method: 'HOURS', people: 2, hours: 5 } }), catalog, OPT))
      .toThrow(PricingInputError);
    try { priceOfferV2(oferta({ montajActiv: true, montaj: { method: 'PER_CABINET', perCabinet: 1 } }), catalog, OPT); } catch (e) { expect((e as PricingInputError).code).toBe('INSTALL_METHOD_CONFLICT'); }
  });

  it('transportul: fix + lei/km × km; fara lei/km = azi', () => {
    expect(tot(oferta({ transport: 150 })).transport).toBe(150);
    expect(tot(oferta({ transport: 150, transportPerKm: 2, km: 40 })).transport).toBe(230);
    expect(tot(oferta({ transport: 150, transportPerKm: 2 }), { km: 10 }).transport).toBe(170);
  });

  it('calendarul de lucru vine din afara (optiunea workingDays)', () => {
    const t = priceOfferV2(oferta(), catalog, { ...OPT, workingDays: () => new Date('2030-01-15T00:00:00Z') }) as any;
    expect(new Date(t.livrare.data).toISOString().slice(0, 10)).toBe('2030-01-15');
  });

  it('A si B pe oferta, cu diferenta', () => {
    const t = priceOfferV2(oferta(), catalog, { ...OPT, rules: { labourB: { percent: { CARCASS_PAL: 1, FRONT_PAL: 1, FRONT_MDF: 1, GLASS: 1, WORKTOP: 1, EDGE_BAND: 1, HARDWARE: 1 }, excludeWaste: false, minPerPiece: 0, minPerCabinet: 0 } } }) as any;
    expect(t.manopera.A).toBeGreaterThan(0);
    expect(t.manopera.B).toBeGreaterThan(0);
    expect(t.manopera.pricedBy).toBe('A');
    expect(typeof t.manopera.diffPercent).toBe('number');
  });
});

describe('catalogul rezolvat prin fatada', () => {
  it('resolveCatalog aplica regulile firmei', () => {
    const R = resolveCatalog(catalog as Catalog, { recipeSet: 'v2', rules: { minWorkDays: 7 } });
    expect(R.recipeSet).toBe('v2');
    expect(R.rules.minWorkDays).toBe(7);
    expect(R.rules.labourRate).toBe(REGULI.labourRate);
  });
});
