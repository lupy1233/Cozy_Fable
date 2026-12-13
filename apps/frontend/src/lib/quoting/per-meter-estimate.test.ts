import { describe, expect, it } from 'vitest';
import { ENGINE_VERSION, estimatePerMeterV2 } from '@marketplace/pricing';
import { quotingDraftSchema, type QuotingDraft } from '@marketplace/shared';
import baseCatalog from '../../../../../packages/pricing/test/fixtures/catalog.snapshot.json';
import { EstimateReadOnlyError, composeEstimate, estimateDraft, estimateFromServer, estimateLocal, insertEstimate, parseMetres, takeExampleRequest } from './per-meter-estimate';
import { priceDraftLocal, pricingFromTotals, type LocalEngine } from './price-local';
import type { CalculateResponse, CalculateSalesResponse } from './types';
import { addCabinet, type DraftCabinet } from './workspace-model';

// OR-4 etapa 2a — estimarea pe metru in spatiul de lucru: aceeasi compozitie si acelasi pret ca o camera a proiectului
// (catalogul anonimizat al pachetului de pret)
const cat = JSON.parse(JSON.stringify(baseCatalog)) as { pal: { id: string }[]; blaturi?: { id: string }[] };
const eng: LocalEngine = { catalog: cat, resolved: undefined, warnings: [], today: '2026-07-22', engineVersion: ENGINE_VERSION };
const materiale = { palId: cat.pal[0].id, palFrontId: cat.pal[0].id, blatId: (cat.blaturi ?? [])[0]?.id };
const empty = { camere: [], corpuri: [], extra: [], ajustari: {}, materiale } as unknown as QuotingDraft;
const finalOf = (d: QuotingDraft) => pricingFromTotals(priceDraftLocal(d, eng) as never, 'local', ENGINE_VERSION, 'x', false).totals.final;

describe('parseMetres', () => {
  it('zecimale cu virgula sau punct; orice altceva → null', () => {
    expect(parseMetres('3')).toBe(3);
    expect(parseMetres(' 4,2 ')).toBe(4.2);
    expect(parseMetres('4.2')).toBe(4.2);
    for (const bad of ['', 'abc', '-1', '1e3', '3 m', '4,2,1']) expect(parseMetres(bad), bad).toBeNull();
  });
});

describe('estimarea pe metru (drumul local, cine vede costurile)', () => {
  it('bucatarie 3 m: pretul estimarii = pretul camerei adaugate in proiect (acelasi motor, aceleasi materiale)', () => {
    const c = composeEstimate('bucatarie', 3);
    if (!c.ok) throw new Error('compozitie');
    const v = estimateLocal('bucatarie', 3, eng, materiale);
    if ('ok' in v) throw new Error('estimare');
    expect(v.sale.final).toBeGreaterThan(0);
    expect(v.costs).not.toBeNull();
    expect(v.sale.perMetreFinal).toBe(Math.round(v.sale.final / v.builtMetres));
    // ciorna trimisa serverului (drumul fara costuri) se calculeaza la acelasi total
    expect(finalOf(estimateDraft(c, materiale))).toBeCloseTo(v.sale.final, 2);
    // „Adauga in proiect”: camera noua intr-un proiect gol, aceleasi materiale → acelasi total
    const inserted = insertEstimate(empty, c);
    expect(finalOf(inserted.draft)).toBeCloseTo(v.sale.final, 2);
    expect(quotingDraftSchema.safeParse(inserted.draft).success).toBe(true);
  });

  it('avertizarile pe tot catalogul (preturi vechi, curs EUR) nu se repeta in estimare: stau o data la proiect', () => {
    const stale = '3 prețuri neactualizate de peste 180 de zile (A, B, C) — verificați catalogul';
    const v = estimateLocal('bucatarie', 3, { ...eng, warnings: [stale] }, materiale);
    if ('ok' in v) throw new Error('estimare');
    expect(v.warnings.some((w) => w.includes('neactualizat'))).toBe(false);
    const c = composeEstimate('hol', 2);
    if (!c.ok) throw new Error('compozitie');
    const res = { engineVersion: ENGINE_VERSION, sales: { totals: { products: 1, discount: 0, afterDiscount: 1, installation: 0, transport: 0, net: 1, vat: 0, final: 1 }, cabinets: [], warnings: [stale, 'Doar a estimării', 'Doar a estimării'] }, cabinets: [] } as CalculateSalesResponse;
    expect(estimateFromServer(c, res).warnings).toEqual(['Doar a estimării']);
  });

  it('runda 1 2a (D): la o data cu preturi vechi, textul repetat pe fiecare corp nu sta in avertizari; lista lor, o data', () => {
    const late = { ...eng, today: '2031-07-22' };
    // motorul chiar repeta textul pe corpuri (altfel filtrul n-ar avea ce filtra)
    const raw = estimatePerMeterV2('bucatarie', 3, cat as never, { today: late.today, projectMaterials: materiale } as never);
    if (!raw.ok) throw new Error('estimare');
    expect(raw.engineWarnings.filter((w) => w.includes('neactualizat')).length).toBeGreaterThan(0);
    const v = estimateLocal('bucatarie', 3, late, materiale);
    if ('ok' in v) throw new Error('estimare');
    expect(v.warnings.some((w) => w.includes('neactualizat'))).toBe(false);
    expect(v.stalePrices.length).toBeGreaterThan(1);
    expect(new Set(v.stalePrices.map((x) => x.id)).size).toBe(v.stalePrices.length);
    expect(v.sale).toEqual((estimateLocal('bucatarie', 3, eng, materiale) as { sale: unknown }).sale);
    // azi (data fixturii): niciun pret vechi
    expect((estimateLocal('bucatarie', 3, eng, materiale) as { stalePrices: unknown[] }).stalePrices).toEqual([]);
  });

  it('runda 1 2a (D): cursul EUR lipsa ramane o data (articolele estimarii pot lipsi din proiect); preturile vechi de la server, o data', () => {
    const c = composeEstimate('hol', 2);
    if (!c.ok) throw new Error('compozitie');
    const eur1 = 'Corpul folosește articole cu preț în EUR, dar cursul EUR (Catalog → Parametri) lipsește sau e invalid — acele articole s-au calculat cu 0 lei.';
    const eur2 = 'Elementele camerei folosesc articole în EUR, dar cursul EUR lipsește sau e invalid — s-au calculat cu 0 lei.';
    // runda 2 2a: forma reala a raspunsului. Cine vede costurile primeste totalurile motorului: textul EUR e pe fiecare corp
    // si la camera, se arata o data
    const viewer = {
      engineVersion: ENGINE_VERSION,
      totals: { final: 1, rezultate: [{ id: 'a', r: { avertizari: [eur1] } }, { id: 'b', r: { avertizari: [eur1] } }], camereCalc: { r1: { avertizari: [eur2] } }, avertizari: [] },
    } as unknown as CalculateResponse;
    expect(estimateFromServer(c, viewer).warnings).toEqual([eur1]);
    // ceilalti primesc forma de vanzare: textul EUR (se termina in „0 lei”) e scos de server ca suma, deci nu vine deloc;
    // preturile vechi vin in lista lor, o data fiecare
    const sp = { id: 'a1', nume: 'Balama', zile: 400 };
    const res = {
      engineVersion: ENGINE_VERSION,
      sales: { totals: { products: 1, discount: 0, afterDiscount: 1, installation: 0, transport: 0, net: 1, vat: 0, final: 1 }, cabinets: [], warnings: [], stalePrices: [sp, sp] },
      cabinets: [],
      projectWarnings: [],
      workHours: 1,
    } as unknown as CalculateSalesResponse;
    const v = estimateFromServer(c, res);
    expect(v.warnings).toEqual([]);
    expect(v.stalePrices).toEqual([{ id: 'a1', name: 'Balama', days: 400 }]);
  });

  it('runda 2 2a: pe drumul serverului, avertizarile corpurilor (materialul neales, din motorul adevarat) apar o data, ca pe drumul local', () => {
    // estimarea fara materialele proiectului: motorul scrie „(nesetat)” pe fiecare corp
    const raw = estimatePerMeterV2('bucatarie', 3, cat as never, { today: eng.today } as never);
    if (!raw.ok) throw new Error('estimare');
    const unset = raw.engineWarnings.find((w) => w.includes('(nesetat)'));
    if (!unset) throw new Error('motorul nu a scris textul materialului neales');
    const local = estimateLocal('bucatarie', 3, eng, undefined);
    if ('ok' in local) throw new Error('estimare');
    expect(local.warnings).toContain(unset);
    const c = composeEstimate('bucatarie', 3);
    if (!c.ok) throw new Error('compozitie');
    const cabinet = (id: string) => ({ cabinetId: id, quantity: 1, zone: 'base', carcass: null, front: null, layout: null, warnings: [unset], workHours: 1, contents: { pieces: [], hardware: [], consumables: [] } });
    const res = {
      engineVersion: ENGINE_VERSION,
      sales: { totals: { products: 1, discount: 0, afterDiscount: 1, installation: 0, transport: 0, net: 1, vat: 0, final: 1 }, cabinets: [], warnings: [], stalePrices: [] },
      cabinets: [cabinet('a'), cabinet('b'), cabinet('c')],
      projectWarnings: [],
      workHours: 3,
    } as unknown as CalculateSalesResponse;
    expect(estimateFromServer(c, res).warnings).toEqual([unset]);
  });

  it('runda 1 2a (B): un raspuns calculat pe proiectul salvat (usedSavedDraft) nu e o estimare', () => {
    const c = composeEstimate('hol', 2);
    if (!c.ok) throw new Error('compozitie');
    const res = { engineVersion: ENGINE_VERSION, usedSavedDraft: true, sales: { totals: { products: 1, discount: 0, afterDiscount: 1, installation: 0, transport: 0, net: 1, vat: 0, final: 1 }, cabinets: [], warnings: [] }, cabinets: [] } as unknown as CalculateSalesResponse;
    expect(() => estimateFromServer(c, res)).toThrow(EstimateReadOnlyError);
  });

  it('intrare gresita: refuzul pachetului, fara pret', () => {
    expect(estimateLocal('pivnita', 3, eng, materiale)).toEqual({ ok: false, error: 'UNKNOWN_ROOM_TYPE' });
    expect(estimateLocal('bucatarie', 0.5, eng, materiale)).toEqual({ ok: false, error: 'INVALID_LENGTH' });
    expect(composeEstimate('bucatarie', Number.NaN)).toEqual({ ok: false, error: 'INVALID_LENGTH' });
  });
});

describe('„Adauga in proiect”', () => {
  it('o camera noua a tipului, corpurile cu id-uri noi (nu est1…), langa camerele existente', () => {
    const start = addCabinet(empty, 'dor_dulap').draft;
    const c = composeEstimate('bucatarie', 2.4);
    if (!c.ok) throw new Error('compozitie');
    const out = insertEstimate(start, c);
    expect(out.draft.camere).toHaveLength(2);
    const room = out.draft.camere[1];
    expect(room.tip).toBe('bucatarie');
    expect(out.ids).toHaveLength(c.cabinets.length);
    expect(out.ids.some((id) => id.startsWith('est'))).toBe(false);
    expect(room.id).not.toBe('estimate');
    for (const id of out.ids) expect((out.draft.corpuri.find((x) => x.id === id) as DraftCabinet).cameraId).toBe(room.id);
    expect(out.draft.corpuri.slice(1).map((x) => [x.tip, x.latime])).toEqual(c.cabinets.map((x) => [x.tip, x.latime]));
  });
});

describe('drumul serverului (cine nu vede costurile)', () => {
  it('doar preturi de vanzare si ore; pretul pe metru pe metrii construiti; nimic de cost', () => {
    const c = composeEstimate('dormitor', 3);
    if (!c.ok) throw new Error('compozitie');
    const res: CalculateSalesResponse = {
      engineVersion: ENGINE_VERSION,
      sales: { totals: { products: 9000, discount: 0, afterDiscount: 9000, installation: 0, transport: 0, net: 9000, vat: 1710, final: 10710 }, cabinets: [], warnings: ['Avertizare de vânzare'] },
      cabinets: [],
      projectWarnings: ['Avertizarea proiectului'],
      workHours: 12.5,
    };
    const v = estimateFromServer(c, res);
    expect(v.costs).toBeNull();
    expect(v.hours).toBe(12.5);
    expect(v.sale).toEqual({ products: 9000, vat: 1710, final: 10710, perMetreNet: Math.round(9000 / c.builtMetres), perMetreFinal: Math.round(10710 / c.builtMetres) });
    expect(v.warnings).toEqual(expect.arrayContaining(['Avertizarea proiectului', 'Avertizare de vânzare']));
    expect(JSON.stringify(v)).not.toMatch(/"cost":|materialsRatio|targetRatio/);
  });
});

describe('bucataria exemplu din asistent (OR-4 2d)', () => {
  it('?example=bucatarie&m=3.6 se citeste o data, iar adresa ramane fara parametri (restul adresei neatins)', () => {
    const r = takeExampleRequest('http://localhost:3000/ro/quoting/p1?example=bucatarie&m=3.6&x=1');
    expect(r).toEqual({ room: 'bucatarie', metres: 3.6, cleanHref: 'http://localhost:3000/ro/quoting/p1?x=1' });
    expect(takeExampleRequest('http://localhost:3000/ro/quoting/p1')).toBeNull();
  });

  it('o ciorna goala primeste bucataria pe 3 m, cu corpuri de bucatarie; o lungime gresita nu compune nimic', () => {
    const c = composeEstimate('bucatarie', 3);
    if (!c.ok) throw new Error('compunere');
    const empty = { camere: [], corpuri: [], extra: [], ajustari: {} } as unknown as QuotingDraft;
    const out = insertEstimate(empty, c);
    expect(out.ids.length).toBeGreaterThan(0);
    expect(out.draft.corpuri.length).toBe(out.ids.length);
    expect(out.draft.corpuri.every((x) => x.tip.startsWith('buc_'))).toBe(true);
    expect(composeEstimate('bucatarie', Number('abc')).ok).toBe(false);
  });
});
