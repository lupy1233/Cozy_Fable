/* OR-3: catalogul firmei din baza de date → motorul, cu aceleasi preturi ca motorul vechi.
   Drumul complet al migrarii, fara Postgres: exportul vechi → randuri (legacy-import) → „baza” (preturi NUMERIC(12,4),
   atribute si reguli prin JSON, date ca Date) → buildEngineCatalog → motorul v2 cu setul v1.
   Acceptarea (docs/20 OR-3): pe toate cele 36 de oferte din setul de aur, totalurile sunt egale la ban cu motorul vechi
   (copia inghetata din src/legacy), cu catalogul exportat. Diferentele asteptate (bifa „Activ”) se listeaza. */
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as motor from '../src/legacy/motor.js';
import * as debitare from '../src/legacy/debitare.js';
import * as tipuri from '../src/legacy/tipuri-corpuri.js';
import * as v2 from '../src/v2/engine';
import * as v2deb from '../src/v2/cut-list';
import { rulesFromLegacySettings } from '../src/v2/catalog-v1';
import {
  buildEngineCatalog, catalogView, priceSnapshot, resolveRecipes, resolvedFromSnapshot, salesOfferView, type CatalogItemRow, type EngineCatalog,
  bucharestDay, stampAttributeCurrencies, stampOverrideCurrencies, type CompanyItemRow, type RoleDefaultRow
} from '../src/v2/catalog-rows';
import { catalogRowsFromLegacy, type LegacyCatalogRows } from '../src/v2/legacy-import';
import { newFirmSections, ratesFromLegacySettings, rulesFromSections, sectionsFromLegacySettings } from '../src/v2/rules-sections';
import { PricingInputError, cutListV2, priceOfferV2 } from '../src/index';
import { AZI, aplicaVarianta, clona, construiesteOferta, placiNestingDin } from './harness.mjs';


/* comparatia adanca din v2-parity (copiata: importul unui fisier de test i-ar rula si testele) */
function abateri(vechi: unknown, nou: unknown, cale = '', ab: string[] = [], max = 40): string[] {
  if (ab.length >= max) return ab;
  if (typeof vechi === 'number' && typeof nou === 'number') {
    const ok = Number.isNaN(vechi) ? Number.isNaN(nou) : vechi === nou || Math.abs(vechi - nou) <= 1e-9 * Math.max(1, Math.abs(vechi));
    if (!ok) ab.push(`${cale}: ${nou} ≠ ${vechi}`);
    return ab;
  }
  if (vechi === null || typeof vechi !== 'object') {
    if (vechi !== nou) ab.push(`${cale}: ${JSON.stringify(nou)} ≠ ${JSON.stringify(vechi)}`);
    return ab;
  }
  if (nou === null || typeof nou !== 'object') { ab.push(`${cale}: lipseste (${JSON.stringify(nou)})`); return ab; }
  if (Array.isArray(vechi)) {
    if (!Array.isArray(nou) || nou.length !== vechi.length) {
      ab.push(`${cale}: lungime ${Array.isArray(nou) ? nou.length : 'nu e lista'} ≠ ${vechi.length}`);
      return ab;
    }
    vechi.forEach((v, i) => abateri(v, nou[i], `${cale}[${i}]`, ab, max));
    return ab;
  }
  for (const [k, v] of Object.entries(vechi as Record<string, unknown>)) {
    if (typeof v === 'function') continue;
    abateri(v, (nou as Record<string, unknown>)[k], cale ? `${cale}.${k}` : k, ab, max);
  }
  return ab;
}

const FIX = path.join(__dirname, 'fixtures');
const citeste = (f: string) => JSON.parse(fs.readFileSync(path.join(FIX, f), 'utf8'));
const catalog = citeste('catalog.snapshot.json');
const oferte = citeste('oferte-extins.json');
const corpuri = citeste('corpuri-extins.json');

const json = <T>(x: T): T => JSON.parse(JSON.stringify(x));
/* ce face Postgres cu un pret NUMERIC(12,4): rotunjire la 4 zecimale, intors ca text (Prisma Decimal) */
const numeric = (v: unknown) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(Number(v).toFixed(4)).toString());

function prinBaza(rows: LegacyCatalogRows, supplierItems: CatalogItemRow[] = []) {
  return {
    supplierItems: supplierItems.map(s => ({ ...s, listPrice: numeric(s.listPrice), attributes: json(s.attributes) })),
    selections: rows.selections.map(s => ({ ...s, priceOverride: numeric(s.priceOverride), variantPriceOverrides: json(s.variantPriceOverrides) })),
    companyItems: rows.companyItems.map(c => ({ ...c, listPrice: numeric(c.listPrice), attributes: json(c.attributes) })),
    roleDefaults: json(rows.roleDefaults),
    sections: json(rows.sections)
  };
}

let seq = 0;
const newId = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;

function catalogulFirmei(cat: Record<string, unknown>, supplierItems: CatalogItemRow[] = []): { rows: LegacyCatalogRows; eng: EngineCatalog } {
  const rows = catalogRowsFromLegacy(cat as never, { newId, supplierItems });
  const b = prinBaza(rows, supplierItems);
  const eng = buildEngineCatalog({ ...b, rates: ratesFromLegacySettings((cat as { setari?: Record<string, unknown> }).setari ?? {}), recipeSet: 'v1' });
  return { rows, eng };
}

const TOTALURI = ['cost', 'mat', 'fer', 'man', 'produse', 'discount', 'dupaDiscount', 'montaj', 'transport', 'net', 'tva', 'final', 'ajustarePlaci'] as const;
const ban = (a: number, b: number) => Math.round(a * 100) === Math.round(b * 100);

/* un catalog comun sintetic: o parte din articolele vechi, cu alt pret de lista (firma isi pastreaza pretul ei) */
function catalogComun(cat: Record<string, any>): CatalogItemRow[] {
  const out: CatalogItemRow[] = [];
  const ia = (list: string, grup: CatalogItemRow['group'], rol: string, pret: (x: any) => number) => {
    for (const x of (cat[list] ?? []) as any[]) {
      if (!x.cod) continue;
      out.push({
        id: newId(), roleCode: rol, group: grup, supplierName: x.furnizor, supplierCode: x.cod, nameRo: `Lista: ${x.nume}`, unit: 'PIECE',
        listPrice: pret(x) * 1.37, currency: x.moneda === 'EUR' ? 'EUR' : 'RON',
        attributes: x.variante ? { variants: x.variante.map((v: any) => ({ lengthMm: v.lungime, code: v.cod, price: Number(v.pret) * 1.37 })), unitLabel: x.um } : { unitLabel: x.um },
        priceStatus: 'LIST', priceUpdatedAt: '2025-01-01', isActive: true
      });
    }
  };
  ia('feronerie', 'HARDWARE', 'OTHER_HARDWARE', x => Number(x.pret));
  ia('cant', 'EDGE_BAND', 'OTHER_EDGE_BAND', x => Number(x.pretMl));
  return out;
}

describe('regulile firmei pe sectiuni', () => {
  it('sectiunile (prin JSON) + cursul exportului dau exact regulile vechi, pe toate variantele setului de aur', () => {
    const variante = [...Object.values(corpuri.variante), ...Object.values(oferte.variante)] as { setari?: Record<string, unknown> }[];
    expect(variante.length).toBeGreaterThan(10);
    for (const v of variante) {
      const s = { ...catalog.setari, ...(v.setari ?? {}) };
      expect(rulesFromSections(json(sectionsFromLegacySettings(s)), ratesFromLegacySettings(s))).toEqual(rulesFromLegacySettings(s));
    }
    /* tariful invalid ramane invalid (motorul avertizeaza), iar tariful in EUR se converteste la cursul platformei */
    const fara = rulesFromSections(json(sectionsFromLegacySettings({ ...catalog.setari, manoperaOra: '' })), { eurRate: 5, eurRateUpdatedAt: null });
    expect(Number.isNaN(fara.labourRate)).toBe(true);
    const eur = rulesFromSections({ simple: { labourRateValue: 10, labourRateCurrency: 'EUR' } }, { eurRate: 5.1, eurRateUpdatedAt: '2026-12-01' });
    expect(eur.labourRate).toBeCloseTo(51, 9);
    expect(eur.stalePriceDays).toBe(90);   // firma noua (D-OR-10)
  });
});

describe('migrarea: catalogul exportat → randuri → motorul (setul v1)', () => {
  it('toate cele 36 de oferte: totalurile egale la ban cu motorul vechi; rezultatul intreg identic', () => {
    expect(oferte.cazuri.length).toBe(36);
    const ab: string[] = [];
    let verificate = 0;
    for (const c of oferte.cazuri) {
      const cat = aplicaVarianta(catalog, oferte.variante[c.varianta]);
      const oferta = construiesteOferta(tipuri, oferte.oferte[c.oferta], cat, oferte.ajustari[c.ajustari]);
      const { eng } = catalogulFirmei(cat);
      const debVechi = debitare.listaDebitare(clona(oferta), clona(cat), { azi: AZI });
      const o2 = { azi: AZI, placiNesting: placiNestingDin(debVechi) };
      const vechi = motor.totaluriOferta(clona(oferta), clona(cat), o2);
      const nou = v2.totaluriOferta(clona(oferta), eng.catalog, { ...o2, resolved: eng.resolved });
      for (const k of TOTALURI) if (!ban(vechi[k], nou[k])) ab.push(`${c.id} ${k}: ${nou[k]} ≠ ${vechi[k]}`);
      abateri(vechi, nou, `${c.id} totaluri`, ab);
      abateri(debVechi, v2deb.listaDebitare(clona(oferta), eng.catalog, { azi: AZI, resolved: eng.resolved }), `${c.id} debitare`, ab);
      abateri(motor.necesarAprovizionare(clona(oferta), clona(cat), o2), v2.necesarAprovizionare(clona(oferta), eng.catalog, { ...o2, resolved: eng.resolved }), `${c.id} necesar`, ab);
      verificate++;
      if (ab.length >= 40) break;
    }
    expect(ab).toEqual([]);
    expect(verificate).toBe(36);
  });

  it('cu un catalog comun: articolele potrivite devin selectii, pretul firmei bate pretul de lista, totalurile raman la ban', () => {
    const ab: string[] = [];
    for (const c of oferte.cazuri.filter((x: { ajustari: string }) => x.ajustari === 'fara')) {
      const cat = aplicaVarianta(catalog, oferte.variante[c.varianta]);
      const comun = catalogComun(cat);
      const { rows, eng } = catalogulFirmei(cat, comun);
      expect(rows.selections.length).toBeGreaterThan(10);
      expect(rows.report.matched.length).toBe(rows.selections.length);
      const oferta = construiesteOferta(tipuri, oferte.oferte[c.oferta], cat, oferte.ajustari[c.ajustari]);
      const o2 = { azi: AZI, placiNesting: placiNestingDin(debitare.listaDebitare(clona(oferta), clona(cat), { azi: AZI })) };
      const vechi = motor.totaluriOferta(clona(oferta), clona(cat), o2);
      const nou = v2.totaluriOferta(clona(oferta), eng.catalog, { ...o2, resolved: eng.resolved });
      for (const k of TOTALURI) if (!ban(vechi[k], nou[k])) ab.push(`${c.id} ${k}: ${nou[k]} ≠ ${vechi[k]}`);
    }
    expect(ab).toEqual([]);
  });

  it('o firma fara pret propriu pe un articol selectat plateste pretul de lista; articolul implicit pe rol bate „primul activ”', () => {
    const cat = clona(catalog);
    const comun = catalogComun(cat);
    const { rows } = catalogulFirmei(cat, comun);
    const b = prinBaza(rows, comun);
    const balama = rows.selections.find(s => s.legacyId === 'balama_amortizare')!;
    const lista = comun.find(s => s.id === balama.supplierItemId)!;
    const selectii = b.selections.map(s => (s.legacyId === 'balama_amortizare' ? { ...s, priceOverride: null } : s));
    const eng = buildEngineCatalog({ ...b, selections: selectii, rates: ratesFromLegacySettings(cat.setari), recipeSet: 'v1' });
    const it2 = eng.catalog.feronerie.find(x => x.id === 'balama_amortizare')!;
    expect(it2.pret).toBeCloseTo(Number(lista.listPrice), 4);
    /* PFL: articolul implicit BACK_PANEL ajunge primul activ, chiar daca pozitia lui e dupa altul */
    const pfl2 = { ...b.companyItems.find(x => x.legacyId === 'pfl_alb_3')!, id: newId(), legacyId: 'pfl_alt', nameRo: 'HDF alt', position: 0 };
    const cu = buildEngineCatalog({ ...b, companyItems: [...b.companyItems, pfl2], rates: ratesFromLegacySettings(cat.setari), recipeSet: 'v1' });
    expect(cu.catalog.pfl!.map(x => x.id)).toEqual(['pfl_alb_3', 'pfl_alt']);
    const implicit = { roleCode: 'BACK_PANEL', supplierItemId: null, companyItemId: pfl2.id };
    const cu2 = buildEngineCatalog({ ...b, companyItems: [...b.companyItems, pfl2], roleDefaults: [...b.roleDefaults.filter(r => r.roleCode !== 'BACK_PANEL'), implicit], rates: ratesFromLegacySettings(cat.setari), recipeSet: 'v1' });
    expect(cu2.catalog.pfl![0].id).toBe('pfl_alt');
  });

  it('diferentele asteptate: un articol inactiv nu se mai taxeaza (doar liniile lui se schimba)', () => {
    const cat = clona(catalog);
    for (const it of cat.feronerie) if (it.id === 'maner') it.activ = false;
    const { eng } = catalogulFirmei(cat);
    const oferta = construiesteOferta(tipuri, oferte.oferte.bucatarie, cat, {});
    const vechi = motor.totaluriOferta(clona(oferta), clona(cat), { azi: AZI });
    const nou = v2.totaluriOferta(clona(oferta), eng.catalog, { azi: AZI, resolved: eng.resolved });
    const manere = vechi.rezultate.flatMap((x: any) => x.r.liniiFeronerie.filter((l: any) => l.id === 'maner').map((l: any) => l.val * x.q));
    expect(manere.length).toBeGreaterThan(0);
    const minus = manere.reduce((s: number, v: number) => s + v, 0);
    expect(ban(nou.fer, vechi.fer - minus)).toBe(true);
    expect(nou.final).toBeLessThan(vechi.final);
  });
});

describe('retetele: cod → platforma (baza) → firma', () => {
  it('un rand al platformei inlocuieste doar reteta lui; firma suprascrie, scoate (inactiva) sau adauga', () => {
    const cod = resolveRecipes([], 'v2');
    const [a, b] = cod;
    const linie = { componentRole: 'HINGE', qty: 9, driver: 'DOOR' as const, missingPolicy: 'WARN_EXCLUDE' as const };
    const rows = [
      { companyId: null, code: a.code, appliesTo: a.appliesTo, recipeSet: a.recipeSet, lines: [linie], isActive: true },
      { companyId: 'c1', code: b.code, appliesTo: b.appliesTo, recipeSet: b.recipeSet, lines: b.lines, isActive: false },
      { companyId: 'c1', code: 'CUSTOM.x', appliesTo: 'CABINET', recipeSet: 'v2' as const, lines: [linie], isActive: true }
    ];
    const out = resolveRecipes(rows, 'v2');
    expect(out.length).toBe(cod.length);   // -1 (b scoasa) +1 (CUSTOM.x)
    expect(out.find(r => r.code === a.code && r.recipeSet === a.recipeSet)!.lines).toEqual([linie]);
    expect(out.some(r => r.code === b.code && r.recipeSet === b.recipeSet)).toBe(false);
    expect(out.some(r => r.code === 'CUSTOM.x')).toBe(true);
    /* setul v1 nu vede randurile v2 */
    expect(resolveRecipes(rows, 'v1').some(r => r.code === 'CUSTOM.x')).toBe(false);
  });
});

describe('vederi fara preturi de cost (QUOTING_COSTS_VIEW)', () => {
  const { eng } = catalogulFirmei(clona(catalog));
  const oferta = construiesteOferta(tipuri, oferte.oferte.bucatarie, catalog, {});
  /* o linie extra: pretul ei e cost (x.pret); in vedere intra doar valoarea de vanzare */
  oferta.extra = [{ nume: 'Element suplimentar de proba', cant: 2, pret: 123.4567 }];
  const t = JSON.parse(JSON.stringify(v2.totaluriOferta(clona(oferta), eng.catalog, { azi: AZI, resolved: eng.resolved })));

  it('catalogul fara costuri nu are niciun camp de pret; cu costuri, il are', () => {
    const fara = catalogView(eng, { viewCosts: false, today: new Date(AZI) });
    const cu = catalogView(eng, { viewCosts: true, today: new Date(AZI) });
    expect(fara.length).toBe(cu.length);
    const text = JSON.stringify(fara);
    for (const k of ['"price"', '"variants"', '"backsplashPricePerMl"', '"currency"', 'pret']) expect(text).not.toContain(k);
    expect(cu.some(x => typeof x.price === 'number')).toBe(true);
    /* avertizarea de pret vechi se vede si fara costuri (peste zileVechime de la data pretului) */
    expect(fara.some(x => x.stale)).toBe(false);
    expect(catalogView(eng, { viewCosts: false, today: new Date('2027-09-01') }).every(x => x.stale || !x.priceDate)).toBe(true);
  });

  it('rezultatul de vanzare: doar preturi de vanzare, egale cu ale motorului', () => {
    const v = salesOfferView(t);
    expect(v.totals.final).toBeCloseTo(t.final, 2);
    expect(v.totals.net).toBeCloseTo(t.net, 2);
    /* produsele = camerele (corpuri + elementele camerei) + liniile extra */
    const suma = v.rooms.reduce((s, r) => s + r.sale, 0) + v.extras.reduce((s, x) => s + x.value, 0);
    expect(suma).toBeCloseTo(t.produse, 0);
    const text = JSON.stringify(v);
    for (const k of ['cost', 'adaos', 'manopera', 'marja', 'materiale', 'feronerie', 'pretM2', 'pretPlaca']) expect(text.toLowerCase()).not.toContain(k);
    expect(Object.keys(v).sort()).toEqual(['cabinets', 'delivery', 'extras', 'rooms', 'stalePrices', 'toComplete', 'totals', 'warnings']);
    expect(v.toComplete).toEqual([]);   // OR-P: produsele fara pret (aici niciunul)
    expect(v.extras).toHaveLength(1);
    expect(v.extras[0].value).toBeGreaterThan(2 * 123.4567);           // cu adaos
    expect(text).not.toContain('123.4567');                             // costul liniei nu apare
  });

  it('o versiune se recalculeaza singura din fotografie (prin jsonb), la ban, pe toate cele 36 de oferte', () => {
    const ab: string[] = [];
    for (const c of oferte.cazuri) {
      const cat = aplicaVarianta(catalog, oferte.variante[c.varianta]);
      const { eng: e } = catalogulFirmei(cat);
      const of = construiesteOferta(tipuri, oferte.oferte[c.oferta], cat, oferte.ajustari[c.ajustari]);
      const o2 = { azi: AZI, placiNesting: placiNestingDin(debitare.listaDebitare(clona(of), clona(cat), { azi: AZI })) };
      const inainte = v2.totaluriOferta(clona(of), e.catalog, { ...o2, resolved: e.resolved });
      const snap = JSON.parse(JSON.stringify(priceSnapshot(e)));
      const din = resolvedFromSnapshot(snap);
      const dupa = v2.totaluriOferta(clona(of), din.catalog, { ...o2, resolved: din.resolved });
      for (const k of TOTALURI) if (!ban(inainte[k], dupa[k])) ab.push(`${c.id} ${k}: ${dupa[k]} ≠ ${inainte[k]}`);
    }
    expect(ab).toEqual([]);
    /* un tarif de manopera invalid (NaN) ramane invalid dupa jsonb, nu devine 0 */
    const { eng: rau } = catalogulFirmei({ ...clona(catalog), setari: { ...catalog.setari, manoperaOra: '' } });
    const snap = JSON.parse(JSON.stringify(priceSnapshot(rau)));
    expect(snap.rules.labourRate).toBeNull();
    expect(Number.isNaN(resolvedFromSnapshot(snap).resolved.rules.labourRate)).toBe(true);
  });

  it('fotografia de pret are tot catalogul firmei si cursul; un catalog schimbat dupa nu o atinge', () => {
    const snap = priceSnapshot(eng);
    expect(snap.items.length).toBe(eng.items.length);
    expect(snap.eurRate).toBe(Number(catalog.setari.cursEur));
    const inainte = JSON.stringify(snap);
    eng.items[0].price = 999999;
    (eng.resolved.rules as { vatRate: number }).vatRate = 0.5;
    expect(JSON.stringify(snap)).toBe(inainte);
  });
});

/* ------------------------------ reparatiile dupa review (OR-3, 2026-12-10) ------------------------------ */
type Baza = ReturnType<typeof prinBaza>;
/* un articol propriu migrat → selectie a unui articol comun (acelasi id in motor), cu rolurile implicite mutate pe el */
function caSelectie(b: Baza, legacyId: string, sup: CatalogItemRow, sel: Partial<Baza['selections'][number]>): Baza {
  const vechi = b.companyItems.find(c => c.legacyId === legacyId)!;
  return {
    ...b,
    supplierItems: [...b.supplierItems, { ...sup, listPrice: numeric(sup.listPrice), attributes: json(sup.attributes) }],
    companyItems: b.companyItems.filter(c => c !== vechi),
    selections: [...b.selections, {
      supplierItemId: sup.id, isActive: true, priceOverride: null, currencyOverride: null, variantPriceOverrides: null,
      priceStatus: 'CONFIRMED', priceUpdatedAt: '2026-01-01', legacyId, position: vechi.position, ...sel
    }],
    roleDefaults: b.roleDefaults.map(d => (d.companyItemId === vechi.id ? { ...d, companyItemId: null, supplierItemId: sup.id } : d))
  };
}

describe('reparatiile dupa review', () => {
  it('resolver-1: pretul firmei in alta moneda decat lista: variantele si contrablatul neschimbate se convertesc (oferte la ban, si din fotografie)', () => {
    const ab: string[] = [];
    let cuGlisiere = 0;
    for (const c of oferte.cazuri) {
      const cat = aplicaVarianta(catalog, oferte.variante[c.varianta]);
      const curs = Number(cat.setari.cursEur);
      const { rows } = catalogulFirmei(cat);
      let b = prinBaza(rows);
      /* glisiera / tandembox: firma are pret in lei, lista e in EUR (aceleasi valori / curs) si variantele raman ale listei */
      for (const id of ['glisiera_bile', 'tandembox']) {
        const x = cat.feronerie.find((f: any) => f.id === id);
        if (!x || x.moneda === 'EUR' || !b.companyItems.some(ci => ci.legacyId === id)) continue;
        const sup: CatalogItemRow = {
          id: newId(), roleCode: 'OTHER_HARDWARE', group: 'HARDWARE', supplierName: x.furnizor, supplierCode: x.cod, nameRo: x.nume, unit: 'PIECE',
          listPrice: Number(x.pret) / curs, currency: 'EUR',
          attributes: { unitLabel: x.um, variants: x.variante.map((v: any) => ({ lengthMm: v.lungime, code: v.cod, price: Number(v.pret) / curs })) },
          priceStatus: 'LIST', priceUpdatedAt: '2026-01-01', isActive: x.activ !== false
        };
        b = caSelectie(b, id, sup, { priceOverride: numeric(x.pret), currencyOverride: 'RON', isActive: x.activ !== false });
      }
      /* blatul in EUR: lista in lei (contrablat in lei), firma pune pretul blatului in EUR */
      const bl = cat.blaturi.find((y: any) => y.id === 'blat_pal38');
      if (bl && bl.moneda === 'EUR' && b.companyItems.some(ci => ci.legacyId === 'blat_pal38')) {
        const sup: CatalogItemRow = {
          id: newId(), roleCode: 'WORKTOP', group: 'WORKTOP', supplierName: 'Lista', supplierCode: 'B38', nameRo: bl.nume, unit: 'ML',
          listPrice: Number(bl.pretMl) * curs, currency: 'RON',
          attributes: { backsplashPricePerMl: Number(bl.pretContrablatMl) * curs, ...(bl.lungimePlaca !== undefined ? { sheetLengthMm: bl.lungimePlaca } : {}) },
          priceStatus: 'LIST', priceUpdatedAt: '2026-01-01', isActive: bl.activ !== false
        };
        b = caSelectie(b, 'blat_pal38', sup, { priceOverride: numeric(bl.pretMl), currencyOverride: 'EUR', isActive: bl.activ !== false });
      }
      const eng = buildEngineCatalog({ ...b, rates: ratesFromLegacySettings(cat.setari), recipeSet: 'v1' });
      const g = eng.catalog.feronerie.find(f => f.id === 'glisiera_bile') as any;
      if (g?.moneda === 'RON' && eng.items.find(i => i.engineId === 'glisiera_bile')?.source === 'SUPPLIER') cuGlisiere++;
      const oferta = construiesteOferta(tipuri, oferte.oferte[c.oferta], cat, oferte.ajustari[c.ajustari]);
      const o2 = { azi: AZI, placiNesting: placiNestingDin(debitare.listaDebitare(clona(oferta), clona(cat), { azi: AZI })) };
      const vechi = motor.totaluriOferta(clona(oferta), clona(cat), o2);
      const nou = v2.totaluriOferta(clona(oferta), eng.catalog, { ...o2, resolved: eng.resolved });
      const din = resolvedFromSnapshot(JSON.parse(JSON.stringify(priceSnapshot(eng))));
      const inghetat = v2.totaluriOferta(clona(oferta), din.catalog, { ...o2, resolved: din.resolved });
      for (const k of TOTALURI) {
        if (!ban(vechi[k], nou[k])) ab.push(`${c.id} ${k}: ${nou[k]} ≠ ${vechi[k]}`);
        if (!ban(vechi[k], inghetat[k])) ab.push(`${c.id} fotografie ${k}: ${inghetat[k]} ≠ ${vechi[k]}`);
      }
    }
    expect(cuGlisiere).toBeGreaterThan(10);
    expect(ab).toEqual([]);
  });

  it('resolver-1: catalogul motorului primeste variantele convertite; fara pret al firmei nu se converteste nimic', () => {
    const rates = { eurRate: 5, eurRateUpdatedAt: '2026-12-01' };
    const glis: CatalogItemRow = {
      id: 'sup-glis', roleCode: 'OTHER_HARDWARE', group: 'HARDWARE', supplierName: 'F', supplierCode: 'G1', nameRo: 'Glisiera', unit: 'PIECE',
      listPrice: 40, currency: 'EUR', attributes: { variants: [{ lengthMm: 300, code: 'G300', price: 45 }, { lengthMm: 500, code: 'G500', price: 50 }] },
      priceStatus: 'LIST', priceUpdatedAt: '2026-12-01', isActive: true
    };
    const sel = { supplierItemId: 'sup-glis', isActive: true, priceOverride: 200, currencyOverride: 'RON' as const, variantPriceOverrides: [{ lengthMm: 500, price: 260 }], priceStatus: 'CONFIRMED' as const, priceUpdatedAt: '2026-12-02' };
    const eng = buildEngineCatalog({ supplierItems: [glis], selections: [sel], companyItems: [], roleDefaults: [], sections: {}, rates, recipeSet: 'v1' });
    const g = eng.catalog.feronerie[0] as any;
    expect(g).toMatchObject({ moneda: 'RON', pret: 200 });
    expect(g.variante).toEqual([{ lungime: 300, cod: 'G300', pret: 225 }, { lungime: 500, cod: 'G500', pret: 260 }]);
    const fara = buildEngineCatalog({ supplierItems: [glis], selections: [{ ...sel, priceOverride: null, currencyOverride: null, variantPriceOverrides: null }], companyItems: [], roleDefaults: [], sections: {}, rates, recipeSet: 'v1' });
    expect((fara.catalog.feronerie[0] as any)).toMatchObject({ moneda: 'EUR', pret: 40 });
    expect((fara.catalog.feronerie[0] as any).variante.map((v: any) => v.pret)).toEqual([45, 50]);
  });

  it('resolver-4: un catalog fara placi da o eroare de intrare (NO_SHEET_MATERIAL), nu TypeError — pe toate ofertele de aur', () => {
    const gol = buildEngineCatalog({ supplierItems: [], selections: [], companyItems: [], roleDefaults: [], sections: {}, rates: { eurRate: 5, eurRateUpdatedAt: null }, recipeSet: 'v2' });
    let refuzate = 0;
    for (const c of oferte.cazuri) {
      const cat = aplicaVarianta(catalog, oferte.variante[c.varianta]);
      const oferta = construiesteOferta(tipuri, oferte.oferte[c.oferta], cat, oferte.ajustari[c.ajustari]);
      for (const f of [() => cutListV2(clona(oferta), gol.catalog as never, { today: AZI, resolved: gol.resolved }), () => priceOfferV2(clona(oferta), gol.catalog as never, { today: AZI, resolved: gol.resolved })]) {
        try { f(); } catch (e) {
          expect(e).toBeInstanceOf(PricingInputError);
          expect((e as PricingInputError).code).toBe('NO_SHEET_MATERIAL');
          refuzate++;
        }
      }
    }
    expect(refuzate).toBeGreaterThan(0);
    /* o ciorna fara corpuri se calculeaza si pe catalogul gol */
    expect(priceOfferV2({ camere: [], corpuri: [], extra: [], ajustari: {} } as never, gol.catalog as never, { today: AZI, resolved: gol.resolved }).final).toBe(0);
  });

  it('resolver-2 / resolver-6: un articol comun „de verificat” marcheaza liniile; rolul ajunge in catalogul motorului (FALLBACK_FIRST_ACTIVE)', () => {
    const cat = clona(catalog);
    const { rows } = catalogulFirmei(cat);
    const x = cat.feronerie.find((f: any) => f.id === 'balama_amortizare');
    const sup: CatalogItemRow = {
      id: newId(), roleCode: 'HINGE', group: 'HARDWARE', supplierName: 'Lista', supplierCode: 'BAL1', nameRo: x.nume, unit: 'PIECE', listPrice: Number(x.pret),
      currency: x.moneda === 'EUR' ? 'EUR' : 'RON', attributes: { unitLabel: x.um }, priceStatus: 'ESTIMATED', priceUpdatedAt: '2026-01-01', isActive: true
    };
    const b = caSelectie(prinBaza(rows), 'balama_amortizare', sup, { priceStatus: 'ESTIMATED', priceUpdatedAt: null });
    const eng = buildEngineCatalog({ ...b, rates: ratesFromLegacySettings(cat.setari), recipeSet: 'v1' });
    expect(eng.catalog.feronerie.find((f: any) => f.id === 'balama_amortizare')).toMatchObject({ priceStatus: 'ESTIMATED', role: 'HINGE' });
    const oferta = construiesteOferta(tipuri, oferte.oferte.bucatarie, cat, {});
    const t = v2.totaluriOferta(clona(oferta), eng.catalog, { azi: AZI, resolved: eng.resolved });
    const linii = t.rezultate.flatMap((r: any) => r.r.liniiFeronerie.filter((l: any) => l.id === 'balama_amortizare'));
    expect(linii.length).toBeGreaterThan(0);
    expect(linii.every((l: any) => l.toVerify === true && l.priceStatus === 'ESTIMATED')).toBe(true);
    expect(JSON.parse(JSON.stringify(priceSnapshot(eng))).catalog.feronerie.find((f: any) => f.id === 'balama_amortizare').priceStatus).toBe('ESTIMATED');

    /* FALLBACK_FIRST_ACTIVE pe randurile din baza: manerul implicit inactiv → alt articol activ cu rolul HANDLE */
    const cat2 = clona(catalog);
    cat2.feronerie.find((f: any) => f.id === 'maner').activ = false;
    cat2.feronerie.push({ ...cat2.feronerie.find((f: any) => f.id === 'maner'), id: 'maner_rezerva', nume: 'Mâner de rezervă', activ: true });
    const r2 = catalogRowsFromLegacy(cat2 as never, { newId });
    const b2 = prinBaza(r2);
    b2.companyItems = b2.companyItems.map(ci => (ci.legacyId === 'maner_rezerva' ? { ...ci, roleCode: 'HANDLE' } : ci));
    const handle = resolveRecipes([], 'v1').find(r => r.code === 'HANDLE.default')!;
    const recipes = [{ companyId: 'c1', code: handle.code, appliesTo: handle.appliesTo, recipeSet: 'v1' as const, isActive: true,
      lines: handle.lines.map(l => (l.componentRole === 'HANDLE' ? { ...l, missingPolicy: 'FALLBACK_FIRST_ACTIVE' as const } : l)) }];
    const eng2 = buildEngineCatalog({ ...b2, recipes, rates: ratesFromLegacySettings(cat2.setari), recipeSet: 'v1' });
    const t2 = v2.totaluriOferta(clona(construiesteOferta(tipuri, oferte.oferte.bucatarie, cat2, {})), eng2.catalog, { azi: AZI, resolved: eng2.resolved });
    expect(t2.rezultate.some((r: any) => r.r.liniiFeronerie.some((l: any) => l.id === 'maner_rezerva'))).toBe(true);
  });

  it('resolver-3: confirmarea firmei fara pret propriu scoate marcajul; o confirmare mai veche decat pretul listei nu conteaza', () => {
    const sup: CatalogItemRow = {
      id: 'sup-b', roleCode: 'HINGE', group: 'HARDWARE', supplierName: 'F', supplierCode: 'B', nameRo: 'Balama', unit: 'PIECE', listPrice: 3,
      currency: 'RON', attributes: {}, priceStatus: 'ESTIMATED', priceUpdatedAt: '2026-06-01', priceCheckedAt: '2026-06-01', isActive: true
    };
    const sel = (status: 'ESTIMATED' | 'CONFIRMED', data: string | null) => ({ supplierItemId: 'sup-b', isActive: true, priceOverride: null, currencyOverride: null, variantPriceOverrides: null, priceStatus: status, priceUpdatedAt: data });
    const items = (s: ReturnType<typeof sel>) => buildEngineCatalog({ supplierItems: [sup], selections: [s], companyItems: [], roleDefaults: [], sections: {}, rates: { eurRate: 5, eurRateUpdatedAt: null }, recipeSet: 'v1' }).items[0];
    expect(items(sel('ESTIMATED', null))).toMatchObject({ priceStatus: 'ESTIMATED', priceDate: '2026-06-01' });
    expect(items(sel('CONFIRMED', '2026-07-15T10:00:00Z'))).toMatchObject({ priceStatus: 'CONFIRMED', priceDate: '2026-07-15' });
    expect(items(sel('CONFIRMED', '2026-05-01T10:00:00Z'))).toMatchObject({ priceStatus: 'ESTIMATED', priceDate: '2026-06-01' });
    /* adminul a confirmat lista: fara nimic de la firma, statusul e al listei */
    expect(buildEngineCatalog({ supplierItems: [{ ...sup, priceStatus: 'LIST' }], selections: [sel('ESTIMATED', null)], companyItems: [], roleDefaults: [], sections: {}, rates: { eurRate: 5, eurRateUpdatedAt: null }, recipeSet: 'v1' }).items[0].priceStatus).toBe('LIST');
  });

  it('resolver-5: un articol implicit de material inactiv / arhivat nu se foloseste; la feronerie ramane (motorul il exclude cu avertizare)', () => {
    const cat = clona(catalog);
    const { rows } = catalogulFirmei(cat);
    const b = prinBaza(rows);
    const carcasa = b.roleDefaults.find(d => d.roleCode === 'CARCASS_SHEET')!;
    const balama = b.roleDefaults.find(d => d.roleCode === 'HINGE')!;
    const arhivate = new Set([carcasa.companyItemId, balama.companyItemId]);
    const eng = buildEngineCatalog({ ...b, companyItems: b.companyItems.map(ci => (arhivate.has(ci.id) ? { ...ci, archivedAt: '2026-12-01' } : ci)), rates: ratesFromLegacySettings(cat.setari), recipeSet: 'v1' });
    expect(eng.resolved.roleDefaults.CARCASS_SHEET).toBeUndefined();
    expect(eng.resolved.roleDefaults.HINGE).toBeDefined();
    const oferta = construiesteOferta(tipuri, oferte.oferte.bucatarie, cat, {});
    for (const corp of oferta.corpuri) delete corp.palId;
    const t = v2.totaluriOferta(clona(oferta), eng.catalog, { azi: AZI, resolved: eng.resolved });
    const primulActivPal = eng.catalog.pal.find(p => p.activ !== false)!;
    expect(t.rezultate.every((r: any) => r.r.matCorp.id === primulActivPal.id)).toBe(true);
  });

  it('recipes-1: o suprascriere v2 a unei retete v1 (acelasi cod) o inlocuieste, nu se adauga langa ea', () => {
    const baza = resolveRecipes([], 'v2');
    const hinge = baza.find(r => r.code === 'HINGE.standard')!;
    expect(hinge.recipeSet).toBe('v1');
    const linie = { componentRole: 'HINGE', qty: 3, driver: 'DOOR' as const, missingPolicy: 'WARN_EXCLUDE' as const };
    const rows = [{ companyId: 'c1', code: 'HINGE.standard', appliesTo: hinge.appliesTo, recipeSet: 'v2' as const, lines: [linie], isActive: true }];
    const out = resolveRecipes(rows, 'v2');
    expect(out.length).toBe(baza.length);
    expect(out.filter(r => r.code === 'HINGE.standard')).toEqual([{ code: 'HINGE.standard', appliesTo: hinge.appliesTo, recipeSet: 'v2', lines: [linie] }]);
    /* proiectele v1 nu vad randul v2 */
    expect(resolveRecipes(rows, 'v1').find(r => r.code === 'HINGE.standard')).toEqual(hinge);
  });

  it('schema-2: regulile din sectiuni au aceleasi limite ca adaptorul vechi (ore pe zi ≥ 1, sertar sub usi ≥ 60 mm)', () => {
    const s = newFirmSections();
    const r = rulesFromSections({ ...s, advanced: { ...s.advanced, workshopHoursPerDay: 0, drawerHeightUnderDoorsMm: 0 } }, { eurRate: 5, eurRateUpdatedAt: null });
    expect(r.workshopHoursPerDay).toBe(1);
    expect(r.drawerHeightUnderDoorsMm).toBe(60);
  });

  it('mig-2: pretuit cu inactiveNotCharged = false, motorul v2 reface exact motorul vechi (diferenta asteptata se poate dovedi)', () => {
    const cat = clona(catalog);
    for (const it of cat.feronerie) if (it.id === 'maner') it.activ = false;
    const { eng } = catalogulFirmei(cat);
    const oferta = construiesteOferta(tipuri, oferte.oferte.bucatarie, cat, {});
    const vechi = motor.totaluriOferta(clona(oferta), clona(cat), { azi: AZI });
    const taxat = v2.totaluriOferta(clona(oferta), eng.catalog, { azi: AZI, resolved: { ...eng.resolved, inactiveNotCharged: false } });
    for (const k of TOTALURI) expect([k, ban(vechi[k], taxat[k])]).toEqual([k, true]);
  });

  it('mig-3 / mig-4: potrivirea cu catalogul comun cere aceleasi date; un articol comun se potriveste o singura data', () => {
    const cat = clona(catalog);
    const bl = cat.blaturi.find((y: any) => y.cod);
    const gl = cat.feronerie.find((f: any) => f.id === 'glisiera_bile');
    /* acelasi furnizor + cod pe doua articole vechi */
    cat.feronerie.push({ ...gl, id: 'glisiera_dublura', nume: 'Glisieră (dublură)' });
    const comun: CatalogItemRow[] = [
      { id: 'sup-blat', roleCode: 'WORKTOP', group: 'WORKTOP', supplierName: bl.furnizor, supplierCode: bl.cod, nameRo: bl.nume, unit: 'ML', listPrice: 1, currency: bl.moneda === 'EUR' ? 'EUR' : 'RON',
        attributes: { sheetLengthMm: bl.lungimePlaca ?? null, backsplashPricePerMl: null }, priceStatus: 'LIST', priceUpdatedAt: '2026-01-01', isActive: true },
      { id: 'sup-glis', roleCode: 'OTHER_HARDWARE', group: 'HARDWARE', supplierName: gl.furnizor, supplierCode: gl.cod, nameRo: gl.nume, unit: 'PIECE', listPrice: 1, currency: 'RON',
        attributes: { unitLabel: gl.um, variants: gl.variante.slice(1).map((v: any) => ({ lengthMm: v.lungime, code: v.cod, price: 1 })) }, priceStatus: 'LIST', priceUpdatedAt: '2026-01-01', isActive: true }
    ];
    const r = catalogRowsFromLegacy(cat as never, { newId, supplierItems: comun });
    expect(r.selections).toEqual([]);
    expect(r.report.notMatched.find(n => n.legacyId === bl.id)!.reasons).toContain('pretul contrablatului');
    expect(r.report.notMatched.find(n => n.legacyId === 'glisiera_bile')!.reasons).toContain('variantele (lungimi / coduri)');
    expect(r.companyItems.some(ci => ci.legacyId === bl.id && ci.attributes?.backsplashPricePerMl === Number(bl.pretContrablatMl))).toBe(true);
    /* cu variantele la fel, prima se potriveste, dublura devine articol propriu */
    comun[1].attributes = { unitLabel: gl.um, variants: gl.variante.map((v: any) => ({ lengthMm: v.lungime, code: v.cod, price: 1 })) };
    const r2 = catalogRowsFromLegacy(cat as never, { newId, supplierItems: comun });
    expect(r2.selections.map(s => s.legacyId)).toEqual(['glisiera_bile']);
    expect(r2.report.notMatched.find(n => n.legacyId === 'glisiera_dublura')!.reasons).toEqual(['articolul comun e deja potrivit cu alt articol vechi']);
    expect(r2.companyItems.some(ci => ci.legacyId === 'glisiera_dublura')).toBe(true);
  });

  it('mig-7: firma.valabilitate e cheie moarta; setarile AI sunt ignorate, nu necunoscute; `firma` nu apare ca necunoscuta', () => {
    const cat = { ...clona(catalog), setari: { ...catalog.setari, firma: { nume: 'Firma de proba', valabilitate: 'Oferta valabila 30 de zile' }, provider: 'x', anthropicModel: 'm', areGoogle: false } };
    const r = catalogRowsFromLegacy(cat as never, { newId });
    expect(r.report.deadSettings).toContain('firma.valabilitate');
    expect(r.report.ignoredSettings.sort()).toEqual(['anthropicModel', 'areGoogle', 'provider']);
    expect(r.report.unknownSettings).not.toContain('firma');
    expect(r.report.unknownSettings.filter(k => ['provider', 'anthropicModel', 'areGoogle'].includes(k))).toEqual([]);
  });
});

describe('runda 2 a review-ului OR-3', () => {
  const rates = { eurRate: 5, eurRateUpdatedAt: '2026-12-01' };
  const glis = (over: Partial<CatalogItemRow> = {}): CatalogItemRow => ({
    id: 'sup-glis', roleCode: 'OTHER_HARDWARE', group: 'HARDWARE', supplierName: 'F', supplierCode: 'G1', nameRo: 'Glisiera', unit: 'PIECE',
    listPrice: 40, currency: 'EUR', attributes: stampAttributeCurrencies({ variants: [{ lengthMm: 300, code: 'G300', price: 45 }, { lengthMm: 500, code: 'G500', price: 50 }] }, 'EUR'),
    priceStatus: 'LIST', priceUpdatedAt: '2026-12-01', isActive: true, ...over
  });
  const fer = (e: EngineCatalog) => e.catalog.feronerie[0] as any;
  const eng = (supplierItems: CatalogItemRow[], selections: any[], companyItems: CompanyItemRow[] = []) =>
    buildEngineCatalog({ supplierItems, selections, companyItems, roleDefaults: [], sections: {}, rates, recipeSet: 'v1' });

  it('variant-override-currency (a): pretul firmei pe varianta isi pastreaza moneda cand se schimba moneda pretului firmei sau se sterge pretul', () => {
    /* firma: 40 EUR + varianta 500 la 52 EUR (moneda scrisa langa pret) */
    const sel = { supplierItemId: 'sup-glis', isActive: true, priceOverride: 40, currencyOverride: 'EUR', variantPriceOverrides: stampOverrideCurrencies([{ lengthMm: 500, price: 52 }], 'EUR'), priceStatus: 'CONFIRMED', priceUpdatedAt: '2026-12-02' };
    expect(fer(eng([glis()], [sel])).variante.find((v: any) => v.lungime === 500).pret).toBe(52);
    /* pretul firmei trece pe 200 lei (CSV sau PUT): varianta 500 ramane 52 EUR = 260 lei, nu 52 lei */
    const ron = fer(eng([glis()], [{ ...sel, priceOverride: 200, currencyOverride: 'RON' }]));
    expect(ron).toMatchObject({ moneda: 'RON', pret: 200 });
    expect(ron.variante.map((v: any) => v.pret)).toEqual([225, 260]);
    /* invers: pretul firmei se sterge (urmeaza lista in EUR); variantele firmei scrise in lei se citesc ca lei */
    const inLei = { ...sel, priceOverride: 200, currencyOverride: 'RON', variantPriceOverrides: stampOverrideCurrencies([{ lengthMm: 500, price: 260 }], 'RON') };
    const fara = fer(eng([glis()], [{ ...inLei, priceOverride: null, currencyOverride: null }]));
    expect(fara).toMatchObject({ moneda: 'EUR', pret: 40 });
    expect(fara.variante.map((v: any) => v.pret)).toEqual([45, 52]);
    /* un rand fara moneda (scris inainte) se citeste ca inainte: in moneda efectiva */
    expect(fer(eng([glis()], [{ ...sel, variantPriceOverrides: [{ lengthMm: 500, price: 52 }] }])).variante[1].pret).toBe(52);
  });

  it('csv-currency-switch (b): variantele si contrablatul articolului raman in moneda lor cand articolul isi schimba moneda', () => {
    /* catalogul comun: 40 EUR cu variante in EUR, trecut pe 200 lei; variantele raman EUR → convertite in lei */
    const comun = glis({ listPrice: 200, currency: 'RON' });
    const sel = { supplierItemId: 'sup-glis', isActive: true, priceOverride: null, currencyOverride: null, variantPriceOverrides: null, priceStatus: null, priceUpdatedAt: null };
    const f = fer(eng([comun], [sel]));
    expect(f).toMatchObject({ moneda: 'RON', pret: 200 });
    expect(f.variante.map((v: any) => v.pret)).toEqual([225, 250]);
    /* articolul propriu al firmei: blat 100 lei/ml cu contrablat 20 lei, trecut pe EUR */
    const blat: CompanyItemRow = {
      id: 'own-blat', roleCode: 'WORKTOP', group: 'WORKTOP', supplierName: null, supplierCode: null, nameRo: 'Blat', unit: 'ML', listPrice: 20, currency: 'EUR',
      attributes: stampAttributeCurrencies({ sheetLengthMm: 4100, backsplashPricePerMl: 20 }, 'RON'), priceStatus: 'CONFIRMED', priceUpdatedAt: '2026-12-01', isActive: true
    };
    const own = eng([], [], [blat]);
    expect((own.catalog.blaturi[0] as any)).toMatchObject({ moneda: 'EUR', pretMl: 20, pretContrablatMl: 4 });
    /* variantele articolului propriu, scrise in lei, articolul trecut pe EUR */
    const picior: CompanyItemRow = { ...blat, id: 'own-p', roleCode: 'OTHER_HARDWARE', group: 'HARDWARE', unit: 'PIECE', listPrice: 2, attributes: stampAttributeCurrencies({ variants: [{ lengthMm: 100, price: 10 }] }, 'RON') };
    expect((eng([], [], [picior]).catalog.feronerie[0] as any).variante[0].pret).toBe(2);
  });

  it('migrarea scrie moneda langa variante, contrablat si preturile firmei pe variante (a doua rulare nu vede diferente)', () => {
    const cat = clona(catalog);
    const gl = cat.feronerie.find((f: any) => f.id === 'glisiera_bile');
    const comun: CatalogItemRow[] = [{ id: 'sup-glis', roleCode: 'OTHER_HARDWARE', group: 'HARDWARE', supplierName: gl.furnizor, supplierCode: gl.cod, nameRo: gl.nume, unit: 'PIECE', listPrice: 1, currency: 'EUR',
      attributes: { unitLabel: gl.um, variants: gl.variante.map((v: any) => ({ lengthMm: v.lungime, code: v.cod, price: 1 })) }, priceStatus: 'LIST', priceUpdatedAt: '2026-01-01', isActive: true }];
    const r = catalogRowsFromLegacy(cat as never, { newId, supplierItems: comun });
    const s = r.selections.find(x => x.legacyId === 'glisiera_bile')!;
    const moneda = gl.moneda === 'EUR' ? 'EUR' : 'RON';
    expect(s.variantPriceOverrides!.every(o => o.currency === moneda)).toBe(true);
    for (const ci of r.companyItems) {
      for (const v of ci.attributes?.variants ?? []) if (v.price !== null) expect(v.currency).toBe(ci.currency);
      if (ci.attributes?.backsplashPricePerMl != null) expect(ci.attributes.backsplashCurrency).toBe(ci.currency);
    }
    expect(JSON.stringify(catalogRowsFromLegacy(cat as never, { newId: () => 'x', supplierItems: comun }).selections)).toBe(JSON.stringify(catalogRowsFromLegacy(cat as never, { newId: () => 'x', supplierItems: comun }).selections));
  });

  it('mig-match-inactive + mig-null-base-price: un articol comun inactiv sau un articol vechi fara pret de baza nu se potrivesc', () => {
    const cat = clona(catalog);
    const gl = cat.feronerie.find((f: any) => f.id === 'glisiera_bile');
    const comun = (isActive: boolean): CatalogItemRow[] => [{ id: 'sup-glis', roleCode: 'OTHER_HARDWARE', group: 'HARDWARE', supplierName: gl.furnizor, supplierCode: gl.cod, nameRo: gl.nume, unit: 'PIECE', listPrice: 1, currency: 'EUR',
      attributes: { unitLabel: gl.um, variants: gl.variante.map((v: any) => ({ lengthMm: v.lungime, code: v.cod, price: 1 })) }, priceStatus: 'LIST', priceUpdatedAt: '2026-01-01', isActive }];
    expect(catalogRowsFromLegacy(cat as never, { newId, supplierItems: comun(true) }).selections.map(s => s.legacyId)).toEqual(['glisiera_bile']);
    const r = catalogRowsFromLegacy(cat as never, { newId, supplierItems: comun(false) });
    expect(r.selections).toEqual([]);
    expect(r.report.notMatched.find(n => n.legacyId === 'glisiera_bile')!.reasons).toContain('articolul comun e inactiv');
    expect(r.companyItems.find(ci => ci.legacyId === 'glisiera_bile')!.isActive).toBe(gl.activ !== false);
    /* fara pret de baza (variantele au pret): ramane articol propriu, ca in aplicatia veche */
    gl.pret = '';
    const r2 = catalogRowsFromLegacy(cat as never, { newId, supplierItems: comun(true) });
    expect(r2.selections).toEqual([]);
    expect(r2.report.notMatched.find(n => n.legacyId === 'glisiera_bile')!.reasons).toContain('pretul de baza lipseste');
  });

  it('item-price-date-utc: data pretului e ziua de la Bucuresti; o data fara ora ramane aceeasi', () => {
    expect(bucharestDay('2026-12-10T23:30:00Z')).toBe('2026-12-11');   // 01:30 la Bucuresti (iarna, UTC+2)
    expect(bucharestDay(new Date('2026-07-10T21:30:00Z'))).toBe('2026-07-11'); // 00:30 (vara, UTC+3)
    expect(bucharestDay('2026-12-10T21:59:00Z')).toBe('2026-12-10');
    expect(bucharestDay('2026-12-10')).toBe('2026-12-10');
    expect(bucharestDay(new Date('2026-12-10T00:00:00Z'))).toBe('2026-12-10'); // data din CSV (miezul noptii UTC)
    /* pretul salvat la 01:30 pe 11 decembrie: dupa 90 de zile la Bucuresti nu e inca „vechi” */
    const own: CompanyItemRow = { id: 'own-h', roleCode: 'OTHER_HARDWARE', group: 'HARDWARE', supplierName: null, supplierCode: null, nameRo: 'Maner', unit: 'PIECE', listPrice: 5, currency: 'RON',
      attributes: {}, priceStatus: 'CONFIRMED', priceUpdatedAt: new Date('2026-12-10T23:30:00Z'), priceCheckedAt: new Date('2026-12-10T23:30:00Z'), isActive: true };
    expect(eng([], [], [own]).items[0].priceDate).toBe('2026-12-11');
  });
});

describe('runda 3 a review-ului OR-3', () => {
  const rates = { eurRate: 5, eurRateUpdatedAt: '2026-12-01' };
  afterEach(() => { vi.useRealTimers(); });

  it('mig-backsplash-currency-check-ignores-stamp: contrablatul se compara in moneda lui, nu in a articolului', () => {
    const cat = clona(catalog);
    const blat = cat.blaturi.find((b: any) => b.id === 'blat_pal38');
    const comun = (currency: 'RON' | 'EUR', backsplashCurrency: 'RON' | 'EUR'): CatalogItemRow[] => [{ id: 'sup-blat', roleCode: 'WORKTOP', group: 'WORKTOP', supplierName: blat.furnizor, supplierCode: blat.cod, nameRo: blat.nume, unit: 'ML', listPrice: 1, currency,
      attributes: { sheetLengthMm: blat.lungimePlaca, backsplashPricePerMl: blat.pretContrablatMl, backsplashCurrency }, priceStatus: 'LIST', priceUpdatedAt: '2026-01-01', isActive: true }];
    const potrivit = (r: LegacyCatalogRows) => r.selections.some(x => x.legacyId === 'blat_pal38');
    const motive = (r: LegacyCatalogRows) => r.report.notMatched.find(n => n.legacyId === 'blat_pal38')?.reasons ?? [];
    /* blatul vechi e in EUR, cu contrablatul in EUR */
    expect(potrivit(catalogRowsFromLegacy(cat as never, { newId, supplierItems: comun('EUR', 'EUR') }))).toBe(true);
    /* articolul comun in EUR, dar contrablatul lui in RON (schimbat de admin): aceleasi cifre, alta moneda → nu se potriveste */
    const r1 = catalogRowsFromLegacy(cat as never, { newId, supplierItems: comun('EUR', 'RON') });
    expect(potrivit(r1)).toBe(false);
    expect(motive(r1)).toContain('pretul contrablatului');
    /* articolul comun trecut pe RON, contrablatul ramas in EUR: acelasi contrablat → se potriveste (pretul firmei e al ei) */
    const r2 = catalogRowsFromLegacy(cat as never, { newId, supplierItems: comun('RON', 'EUR') });
    expect(motive(r2)).not.toContain('pretul contrablatului');
  });

  it('catalogview-stale-instant-vs-bucharest-day: catalogul numara zilele de la ziua de la Bucuresti, ca motorul', () => {
    const own: CompanyItemRow = { id: 'own-s', roleCode: 'OTHER_HARDWARE', group: 'HARDWARE', supplierName: null, supplierCode: null, nameRo: 'Surub', unit: 'PIECE', listPrice: 1, currency: 'RON',
      attributes: {}, priceStatus: 'CONFIRMED', priceUpdatedAt: '2026-12-11', priceCheckedAt: '2026-12-11', isActive: true };
    const e = buildEngineCatalog({ supplierItems: [], selections: [], companyItems: [own], roleDefaults: [], sections: {}, rates, recipeSet: 'v1' });
    const limita = e.resolved.rules.stalePriceDays;
    const dupa = (zile: number, oraUtc: string) => new Date(`${new Date(Date.parse('2026-12-11') + zile * 86400000).toISOString().slice(0, 10)}T${oraUtc}Z`);
    /* ziua limita + 1 la Bucuresti incepe la 22:00 UTC (iarna): la 23:00 UTC pretul e deja vechi, ca in motor */
    vi.useFakeTimers();
    vi.setSystemTime(dupa(limita, '23:00:00'));
    expect(catalogView(e, { viewCosts: true })[0].stale).toBe(true);
    vi.setSystemTime(dupa(limita, '21:00:00'));
    expect(catalogView(e, { viewCosts: true })[0].stale).toBe(false);
  });

  it('role-default-invalidated-by-item-edit: un articol implicit care nu mai e din grupa / lista rolului se ignora, cu o avertizare', () => {
    const own = (id: string, roleCode: string, group: CompanyItemRow['group'], unit: CompanyItemRow['unit'], listPrice: number): CompanyItemRow => ({
      id, roleCode, group, supplierName: null, supplierCode: null, nameRo: id, unit, listPrice, currency: 'RON', attributes: {}, priceStatus: 'CONFIRMED', priceUpdatedAt: '2026-12-01', isActive: true
    });
    const sticla = own('sticla', 'GLASS_FRONT', 'GLASS', 'M2', 480);
    const surub = own('surub', 'OTHER_HARDWARE', 'HARDWARE', 'PIECE', 5);    // articolul de sticla mutat pe feronerie prin CSV
    const pal = own('pal', 'CARCASS_SHEET', 'SHEET', 'SHEET', 200);           // un PAL pus implicit pe spate
    const def = (roleCode: string, companyItemId: string): RoleDefaultRow => ({ roleCode, companyItemId, supplierItemId: null });
    const roleGroups = { GLASS_FRONT: 'GLASS', BACK_PANEL: 'SHEET', CARCASS_SHEET: 'SHEET' } as const;
    const build = (roleDefaults: RoleDefaultRow[], withGroups = true) =>
      buildEngineCatalog({ supplierItems: [], selections: [], companyItems: [sticla, surub, pal], roleDefaults, sections: {}, rates, recipeSet: 'v1', ...(withGroups ? { roleGroups } : {}) });
    const implicit = build([]).resolved.rules.glassPriceSet;
    /* articol bun: se aplica, fara avertizare */
    const bun = build([def('GLASS_FRONT', 'sticla'), def('CARCASS_SHEET', 'pal')]);
    expect([bun.resolved.rules.glassPriceSet, bun.resolved.roleDefaults.CARCASS_SHEET, bun.warnings]).toEqual([480, 'pal', []]);
    /* feronerie pe GLASS_FRONT (grupa gresita) si PAL pe spate (lista gresita): ignorate, sticla ramane la pretul regulilor */
    const rau = build([def('GLASS_FRONT', 'surub'), def('BACK_PANEL', 'pal')]);
    expect(rau.resolved.rules.glassPriceSet).toBe(implicit);
    expect(rau.glassItem).toBeNull();
    expect(rau.resolved.roleDefaults.BACK_PANEL).toBeUndefined();
    expect(rau.warnings).toHaveLength(2);
    expect(rau.warnings.join(' ')).toMatch(/GLASS_FRONT.*ROLE_GROUP_MISMATCH/);
    expect(rau.warnings.join(' ')).toMatch(/BACK_PANEL.*ROLE_LIST_MISMATCH/);
    expect(rau.warnings.join(' ')).not.toMatch(/\d+([.,]\d+)? ?(lei|RON|EUR)/);
    /* fara grupele rolurilor (apelanti vechi): ca inainte */
    expect(build([def('GLASS_FRONT', 'surub')], false).resolved.rules.glassPriceSet).toBe(5);
  });
});

describe('runda 4 a review-ului OR-3', () => {
  it('skipped-default-bypasses-firm-fallback-policy: la feronerie, implicitul nepotrivit ramane si decide politica liniei (FALLBACK_FIRST_ACTIVE)', () => {
    /* manerul implicit al firmei e mutat pe consumabile (import CSV); reteta firmei pe HANDLE are FALLBACK_FIRST_ACTIVE */
    const cat = clona(catalog);
    cat.feronerie.push({ ...cat.feronerie.find((f: any) => f.id === 'maner'), id: 'maner_rezerva', nume: 'Mâner de rezervă', activ: true });
    const b = prinBaza(catalogRowsFromLegacy(cat as never, { newId }));
    const maner = b.companyItems.find(ci => ci.legacyId === 'maner')!;
    expect(b.roleDefaults.some(d => d.roleCode === 'HANDLE' && d.companyItemId === maner.id)).toBe(true);
    b.companyItems = b.companyItems.map(ci =>
      ci.legacyId === 'maner_rezerva' ? { ...ci, roleCode: 'HANDLE' }
      : ci.legacyId === 'maner' ? { ...ci, roleCode: 'OTHER_CONSUMABLE', group: 'CONSUMABLE' as const, unit: 'PIECE' as const }
      : ci);
    const handle = resolveRecipes([], 'v1').find(r => r.code === 'HANDLE.default')!;
    const recipes = [{ companyId: 'c1', code: handle.code, appliesTo: handle.appliesTo, recipeSet: 'v1' as const, isActive: true,
      lines: handle.lines.map(l => (l.componentRole === 'HANDLE' ? { ...l, missingPolicy: 'FALLBACK_FIRST_ACTIVE' as const } : l)) }];
    const eng = buildEngineCatalog({ ...b, recipes, rates: ratesFromLegacySettings(cat.setari), recipeSet: 'v1', roleGroups: { HANDLE: 'HARDWARE' } });
    expect(eng.warnings).toHaveLength(1);
    expect(eng.warnings[0]).toMatch(/HANDLE.*ROLE_GROUP_MISMATCH.*regula pentru articol lipsă/);
    expect(eng.resolved.roleDefaults.HANDLE).toBe('maner');
    const t = v2.totaluriOferta(clona(construiesteOferta(tipuri, oferte.oferte.bucatarie, cat, {})), eng.catalog, { azi: AZI, resolved: eng.resolved });
    /* manerele se pretuiesc cu primul articol activ HANDLE (politica liniei), nu sunt lasate in afara pretului */
    expect(t.rezultate.some((r: any) => r.r.liniiFeronerie.some((l: any) => l.id === 'maner_rezerva'))).toBe(true);
    expect(t.avertizari.join(' ')).not.toMatch(/HANDLE nu are articol ales/);
    /* materialele raman ca in runda 3: implicitul nepotrivit nu se mai foloseste */
    const pal = b.companyItems.find(ci => ci.group === 'SHEET' && ci.roleCode === 'CARCASS_SHEET')!;
    const rau = buildEngineCatalog({ ...b, roleDefaults: [{ roleCode: 'GLASS_FRONT', companyItemId: pal.id, supplierItemId: null }], recipes, rates: ratesFromLegacySettings(cat.setari), recipeSet: 'v1', roleGroups: { GLASS_FRONT: 'GLASS' } });
    expect([rau.glassItem, rau.resolved.roleDefaults.GLASS_FRONT]).toEqual([null, undefined]);
    expect(rau.warnings[0]).toMatch(/GLASS_FRONT.*— ignorat;/);
  });

  it('role-default-warning-dropped-for-nonviewer-by-name: avertizarile catalogului ajung la cine nu vede costurile, oricare ar fi numele', () => {
    const rates = { eurRate: 5, eurRateUpdatedAt: '2026-12-01' };
    const own = (id: string, nameRo: string, roleCode: string, group: CompanyItemRow['group'], unit: CompanyItemRow['unit'], listPrice: number): CompanyItemRow => ({
      id, roleCode, group, supplierName: null, supplierCode: null, nameRo, unit, listPrice, currency: 'RON', attributes: {}, priceStatus: 'CONFIRMED', priceUpdatedAt: '2026-12-01', isActive: true
    });
    for (const nume of ['PAL Egger H1145 18 Eurodekor', 'Sticla 6 Ronda', 'Blat 38mm 4100 Euro', 'Balama 100%']) {
      const x = own('x', nume, 'OTHER_HARDWARE', 'HARDWARE', 'PIECE', 4321.5);
      const eng = buildEngineCatalog({ supplierItems: [], selections: [], companyItems: [x], roleDefaults: [{ roleCode: 'GLASS_FRONT', companyItemId: 'x', supplierItemId: null }], sections: {}, rates, recipeSet: 'v1', roleGroups: { GLASS_FRONT: 'GLASS' } });
      expect(eng.warnings).toHaveLength(1);
      /* avertizarea nu are pretul articolului */
      expect(eng.warnings[0]).not.toMatch(/4321|4\.321/);
      /* ca in priceDraft: in avertizari si, separat, in avertizariCatalog; o avertizare cu bani a motorului ramane filtrata */
      const cuBani = 'Linia X: 12,50 lei';
      const totals = { avertizari: [...eng.warnings, cuBani], avertizariCatalog: [...eng.warnings] };
      const s = salesOfferView(JSON.parse(JSON.stringify(totals)));
      expect(s.warnings).toEqual(eng.warnings);
      /* fara lista separata (versiuni vechi): filtrul de bani, ca inainte */
      expect(salesOfferView({ avertizari: [cuBani] }).warnings).toEqual([]);
    }
  });
});

describe('runda 5 a review-ului OR-3', () => {
  const rates = ratesFromLegacySettings(catalog.setari);
  const grupe = { EDGE_BAND_THIN: 'EDGE_BAND' } as const;
  const costCant = (t: any) => t.rezultate.reduce((s: number, x: any) => s + x.r.costuri.cant * x.q, 0);

  it('kept-edge-band-default-priced-as-consumable: un cant implicit mutat pe consumabile se ignora; o linie de reteta pe rolul de cant nu-l mai taxeaza', () => {
    const cat = clona(catalog);
    const b = prinBaza(catalogRowsFromLegacy(cat as never, { newId }));
    const cant = b.companyItems.find(ci => ci.legacyId === 'cant_04')!;
    expect(b.roleDefaults.some(d => d.roleCode === 'EDGE_BAND_THIN' && d.companyItemId === cant.id)).toBe(true);
    /* editare / CSV al firmei: articolul de cant devine consumabil (ML e permis la consumabile), implicitul ramane */
    const mutat = { ...b, companyItems: b.companyItems.map(ci => (ci.legacyId === 'cant_04' ? { ...ci, roleCode: 'OTHER_CONSUMABLE', group: 'CONSUMABLE' as const } : ci)) };
    const of = construiesteOferta(tipuri, oferte.oferte.bucatarie, cat, {});
    const fara = buildEngineCatalog({ ...mutat, rates, recipeSet: 'v1', roleGroups: grupe });
    const t0 = v2.totaluriOferta(clona(of), fara.catalog, { azi: AZI, resolved: fara.resolved });
    for (const missingPolicy of ['WARN_EXCLUDE', 'ZERO_PRICE'] as const) {
      const recipes = [{ companyId: 'c1', code: 'CANT_TEST.r', appliesTo: 'X', recipeSet: 'v1' as const, isActive: true, lines: [{ componentRole: 'EDGE_BAND_THIN', qty: 1, driver: 'CABINET' as const, missingPolicy }] }];
      const eng = buildEngineCatalog({ ...mutat, recipes, rates, recipeSet: 'v1', roleGroups: grupe });
      expect(eng.resolved.roleDefaults.EDGE_BAND_THIN).toBeUndefined();
      expect(eng.warnings).toHaveLength(1);
      expect(eng.warnings[0]).toMatch(/EDGE_BAND_THIN.*ROLE_GROUP_MISMATCH.*— ignorat;/);
      const t = v2.totaluriOferta(clona(of), eng.catalog, { azi: AZI, resolved: eng.resolved });
      /* linia exclusa / la pret 0 nu taxeaza articolul mutat pe consumabile; costul e cel fara reteta */
      expect(t.rezultate.some((x: any) => x.r.liniiConsumabile.some((l: any) => l.id === 'cant_04' && l.val > 0))).toBe(false);
      expect(t.cost).toBeCloseTo(t0.cost, 6);
      /* cantul insusi: ca fara implicit (motorul il cauta doar in lista cant) */
      expect(costCant(t)).toBeCloseTo(costCant(t0), 6);
    }
  });

  it('kept-edge-band-default-priced-as-consumable: un cant implicit inactiv, dar inca din grupa rolului, ramane si se pretuieste cu avertizare', () => {
    const cat = clona(catalog);
    const b = prinBaza(catalogRowsFromLegacy(cat as never, { newId }));
    const inactiv = { ...b, companyItems: b.companyItems.map(ci => (ci.legacyId === 'cant_04' ? { ...ci, isActive: false } : ci)) };
    const eng = buildEngineCatalog({ ...inactiv, rates, recipeSet: 'v1', roleGroups: grupe });
    expect(eng.resolved.roleDefaults.EDGE_BAND_THIN).toBe('cant_04');
    expect(eng.warnings).toEqual([]);
    const t = v2.totaluriOferta(clona(construiesteOferta(tipuri, oferte.oferte.bucatarie, cat, {})), eng.catalog, { azi: AZI, resolved: eng.resolved });
    expect(t.rezultate.some((x: any) => x.r.avertizari.some((a: string) => /^Cantul .* este marcat inactiv/.test(a)))).toBe(true);
    expect(costCant(t)).toBeGreaterThan(0);
  });
});
