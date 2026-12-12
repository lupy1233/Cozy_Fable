import { describe, expect, it } from 'vitest';
import { CABINET_TYPES, DEFAULT_CABINET_OPTIONS, ENGINE_VERSION } from '@marketplace/pricing';
import type { QuotingDraft } from '@marketplace/shared';
import baseCatalog from '../../../../../packages/pricing/test/fixtures/catalog.snapshot.json';
import golden from '../../../../../packages/pricing/test/fixtures/oferte-extins.json';
import { draftKeyOf, engineMatches, pricingFromResponse, pricingFromTotals, priceDraftLocal, type LocalEngine } from './price-local';
import { zoneOf } from './workspace-model';
import { withInstall, type InstallMethod } from './install';
import type { CalculateSalesResponse } from './types';

// OR-4 — copia din browser a lui priceDraft (backend): pe setul de aur anonimizat, totalul final al fiecarui caz este
// cel din setul de aur (cu taxarea pe placi intregi din nesting, ca pe server). Fara nesting, variantele „placi intregi”
// ar iesi altfel, deci testul prinde o copie care ar sari pasul listei de debitare.
type AnyRec = Record<string, unknown>;
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const TODAY = '2026-07-22';
const g = golden as unknown as {
  variante: Record<string, { setari?: AnyRec; faraFeronerie?: string[] }>;
  oferte: Record<string, { camere: QuotingDraft['camere']; corpuri: { tip: string; supra?: AnyRec }[] }>;
  ajustari: Record<string, AnyRec>;
  cazuri: { id: string; oferta: string; varianta: string; ajustari: string; rezultat: { totaluri: Record<string, number> } }[];
};
const types = CABINET_TYPES as unknown as Record<string, { nume: string; dims: Record<string, number>; implicite?: AnyRec }>;
const defaults = DEFAULT_CABINET_OPTIONS as unknown as AnyRec;

function variant(v: { setari?: AnyRec; faraFeronerie?: string[] } = {}) {
  const c = clone(baseCatalog) as AnyRec & { setari: AnyRec; feronerie: { id: string }[]; pal: { id: string }[]; blaturi?: { id: string }[] };
  if (v.setari) c.setari = { ...c.setari, ...v.setari };
  if (v.faraFeronerie) c.feronerie = c.feronerie.filter((f) => !v.faraFeronerie!.includes(f.id));
  return c;
}
// ca in harness.mjs (corpDin)
function cabinet(tip: string, over: AnyRec = {}, cat: ReturnType<typeof variant>, i: number) {
  const def = types[tip] ?? types.custom;
  const imp = def.implicite ?? {};
  const optiuni: AnyRec = {};
  for (const k of Object.keys(defaults)) optiuni[k] = k in imp ? imp[k] : defaults[k];
  const { optiuni: os, ...rest } = over as { optiuni?: AnyRec };
  return {
    id: `c${i + 1}`, tip, cameraId: 'cam', nume: def.nume, latime: def.dims.latime, latime2: def.dims.latime2 || 0, inaltime: def.dims.inaltime,
    adancime: def.dims.adancime, polite: (imp.polite as number) || 0, usi: (imp.usi as number) || 0, sertare: (imp.sertare as number) || 0, bara: !!imp.bara,
    inaltimeUsi: (imp.inaltimeUsi as number) || 0, optiuni: { ...optiuni, ...(os ?? {}) }, palId: cat.pal[0].id, palFrontId: cat.pal[0].id,
    blatId: (cat.blaturi ?? [])[0]?.id, cantitate: 1, ...rest,
  };
}
function cases() {
  return g.cazuri.map((c) => {
    const cat = variant(g.variante[c.varianta]);
    const def = g.oferte[c.oferta];
    const draft = { camere: def.camere, corpuri: def.corpuri.map((k, i) => cabinet(k.tip, k.supra, cat, i)), extra: [], ajustari: g.ajustari[c.ajustari] ?? {} } as unknown as QuotingDraft;
    const eng: LocalEngine = { catalog: cat, resolved: undefined, warnings: [], today: TODAY, engineVersion: ENGINE_VERSION };
    return { c, draft, eng };
  });
}

describe('pretul din browser (OR-4)', () => {
  const all = cases();

  it('toate cele 36 de cazuri din setul de aur: totalul final = setul de aur', () => {
    const wrong = all
      .map(({ c, draft, eng }) => ({ id: c.id, got: Number(priceDraftLocal(draft, eng).final), want: c.rezultat.totaluri.final }))
      .filter((x) => Math.round(x.got * 100) !== Math.round(x.want * 100));
    expect(wrong).toEqual([]);
    expect(all).toHaveLength(36);
  });

  it('avertizarile catalogului apar primele (ca pe server) si separat in avertizariCatalog', () => {
    const { draft, eng } = all[0];
    const out = priceDraftLocal(draft, { ...eng, warnings: ['Avertizare de catalog'] });
    expect((out.avertizari as string[])[0]).toBe('Avertizare de catalog');
    expect(out.avertizariCatalog).toEqual(['Avertizare de catalog']);
  });

  it('vederea pentru cine vede costurile: fiecare corp cu desen, vanzare, cost si ore', () => {
    const { draft, eng } = all[0];
    const p = pricingFromTotals(priceDraftLocal(draft, eng), 'local', ENGINE_VERSION, draftKeyOf(draft));
    expect(p.cabinets.map((c) => c.cabinetId)).toEqual(draft.corpuri.map((c) => c.id));
    for (const c of p.cabinets) {
      expect(c.layout?.panels.length).toBeGreaterThan(0);
      expect(c.sale).toBeGreaterThan(0);
      expect(c.cost?.total).toBeGreaterThan(0);
      expect(c.hours?.a).toBeGreaterThan(0);
      // D-OR-18: aceleasi ore ca modelul A, rotunjite la 2 zecimale
      expect(c.workHours).toBeCloseTo(c.hours!.a, 2);
    }
    expect(p.totals.final).toBeGreaterThan(0);
    expect(p.workHours).toBeGreaterThan(0);
  });

  it('desenul in browser: inaltimea carcasei (ca in camp) si soclul separat, ca vederea serverului', () => {
    const { draft, eng } = all[0];
    const totals = priceDraftLocal(draft, eng);
    const p = pricingFromTotals(totals, 'local', ENGINE_VERSION, draftKeyOf(draft));
    const rez = totals.rezultate as { corp: { id: string }; r: { H: number } }[];
    for (const c of p.cabinets) {
      const row = rez.find((x) => x.corp.id === c.cabinetId)!;
      expect(c.layout!.height).toBe(row.r.H);
      expect(c.layout!.base).toBeGreaterThanOrEqual(0);
    }
    const base = draft.corpuri.find((c) => c.tip === 'buc_baza');
    if (base) expect(p.cabinets.find((c) => c.cabinetId === base.id)!.layout!.base).toBeGreaterThan(0);
  });

  it('avertizarile pe tot catalogul (preturi vechi, cursul EUR) nu stau pe fiecare corp: o data, la proiect', () => {
    const { draft, eng } = all[0];
    const totals = priceDraftLocal(draft, eng) as AnyRec & { rezultate: AnyRec[] };
    const stale = '3 prețuri neactualizate de peste 180 de zile (A, B, C) — verificați catalogul';
    const eur = 'Corpul folosește articole cu preț în EUR, dar cursul EUR (Catalog → Parametri) lipsește sau e invalid — acele articole s-au calculat cu 0 lei.';
    totals.rezultate = totals.rezultate.map((row) => ({ ...row, r: { ...(row.r as AnyRec), avertizari: [stale, eur, 'Adâncime prea mică pentru sertare'] } }));
    totals.preturiVechi = [{ id: 'a', nume: 'A', zile: 200 }];
    const p = pricingFromTotals(totals, 'local', ENGINE_VERSION, draftKeyOf(draft));
    for (const c of p.cabinets) expect(c.warnings).toEqual(['Adâncime prea mică pentru sertare']);
    expect(p.projectWarnings).toContain(eur);
    expect(p.projectWarnings).not.toContain(stale);
    expect(p.stalePrices).toEqual([{ id: 'a', name: 'A', days: 200 }]);
  });

  it('raspunsul serverului pentru cine nu vede costurile: vanzarea pe corp lipita de detalii, fara cost si ore', () => {
    const res: CalculateSalesResponse = {
      engineVersion: ENGINE_VERSION,
      sales: { totals: { products: 1, discount: 0, afterDiscount: 1, installation: 0, transport: 0, net: 1, vat: 0.21, final: 1.21 }, cabinets: [{ cabinetId: 'a', type: 'buc_baza', quantity: 2, sale: 500 }], warnings: ['w'] },
      cabinets: [{ cabinetId: 'a', quantity: 2, zone: 'wall', carcass: null, front: null, layout: null, warnings: [], workHours: 1.25, contents: { pieces: [], hardware: [], consumables: [] } }],
      projectWarnings: ['Blatul lipseste in camera'],
      workHours: 2.5,
    };
    const p = pricingFromResponse(res, 'k');
    expect(p.cabinets[0]).toMatchObject({ cabinetId: 'a', sale: 500, zone: 'wall', workHours: 1.25 });
    expect(p.cabinets[0].cost).toBeUndefined();
    expect(p.cabinets[0].hours).toBeUndefined();
    expect(p.totals.final).toBe(1.21);
    // D-OR-18: orele totale; avertizarile proiectului = ale ofertei + ale camerelor
    expect(p.workHours).toBe(2.5);
    expect(p.projectWarnings).toEqual(['w', 'Blatul lipseste in camera']);
    expect(p.draftKey).toBe('k');
    // doar citire: serverul a calculat ciorna salvata, nu pe cea trimisa → rezultatul nu e al ciornei locale
    const saved = pricingFromResponse({ ...res, usedSavedDraft: true }, 'k');
    expect(saved.usedSavedDraft).toBe(true);
    expect(saved.draftKey).not.toBe('k');
  });

  it('montajul ales in Ajustari: fiecare metoda se calculeaza, si pornind de la montajul vechi procentual (D-OR-15)', () => {
    const { draft, eng } = all[0];
    const legacy = { montajActiv: true, montajProcent: 10 };
    const montaj = (ajustari: AnyRec) => Number(priceDraftLocal({ ...draft, ajustari } as QuotingDraft, eng).montaj);
    expect(montaj({})).toBe(0);
    expect(montaj(legacy)).toBeGreaterThan(0);
    const bucati = draft.corpuri.reduce((s, c) => s + (c.cantitate ?? 1), 0);
    const got: Partial<Record<InstallMethod, number>> = {};
    for (const next of [
      { method: 'PERCENT', value: 10 },
      { method: 'PER_CABINET', value: 100 },
      { method: 'PER_ML', value: 100 },
      { method: 'HOURS', people: 2, hours: 3 },
      { method: 'NONE' },
    ] as const) got[next.method] = montaj(withInstall(legacy, next));
    expect(got.PERCENT).toBe(montaj(legacy));
    expect(got.PER_CABINET).toBeCloseTo(bucati * 100, 0);
    expect(got.PER_ML).toBeGreaterThan(0);
    expect(got.HOURS).toBeGreaterThan(0);
    expect(got.NONE).toBe(0);
  });

  it('motorul din pagina diferit de al serverului → nu se calculeaza local', () => {
    expect(engineMatches({ engineVersion: ENGINE_VERSION })).toBe(true);
    expect(engineMatches({ engineVersion: '0.0.0+alt' })).toBe(false);
  });
});

describe('runda 2 — eticheta frontului si zona, pe motorul real', () => {
  const cat = variant();
  const eng: LocalEngine = { catalog: cat, resolved: undefined, warnings: [], today: TODAY, engineVersion: ENGINE_VERSION };
  const price = (corpuri: AnyRec[]) => pricingFromTotals(priceDraftLocal({ camere: [], corpuri, extra: [], ajustari: {} } as unknown as QuotingDraft, eng), 'local', ENGINE_VERSION, 'k');

  it('G10: suspendat cu usi de sticla si laterala vazuta / umplere = „sticla” (si cu doua laterale, mai mari decat usile)', () => {
    const extras = [{ lateralaVazutaSt: true }, { umplereDr: 50 }, { lateralaVazutaSt: true, lateralaVazutaDr: true }];
    const p = price(extras.map((o, i) => cabinet('buc_suspendat', { optiuni: { sticla: true, ...o } }, cat, i)));
    expect(p.cabinets.map((c) => c.front?.kind)).toEqual(['GLASS', 'GLASS', 'GLASS']);
    // controlul: acelasi corp fara sticla e PAL
    expect(price([cabinet('buc_suspendat', { optiuni: { lateralaVazutaSt: true } }, cat, 0)]).cabinets[0].front?.kind).toBe('PAL');
  });

  it('G9: zona din lista (zoneOf, fara calcul) = zona motorului, pentru fiecare tip din registru', () => {
    const tips = Object.keys(types);
    const p = price(tips.map((tip, i) => cabinet(tip, {}, cat, i)));
    const got = new Map(p.cabinets.map((c) => [c.cabinetId, c.zone]));
    const diff = tips.map((tip, i) => [tip, zoneOf({ tip }), got.get(`c${i + 1}`)]).filter(([, a, b]) => a !== b);
    expect(diff).toEqual([]);
    expect(got.size).toBe(tips.length);
  });
});
