/* Estimarea pe metru liniar pe v2 (OR-4 livrabilul 3): compozitiile si distribuirea sunt portul exact al aplicatiei vechi
   (rapid.js: COMPOZITII, distribuieModule, estimarePeMetru), compunerea e stricta (fara camera / lungime de rezerva), iar
   pretul e cel al ciornei din spatiul de lucru (priceDraftLocal: cutListV2 → nestedSheets → priceOfferV2). Catalogul e cel
   anonimizat din fixtures. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as rapid from '../src/legacy/rapid.js';
import * as tipuri from '../src/legacy/tipuri-corpuri.js';
import { CABINET_TYPE_DEFS, ROOM_TYPE_DEFS, isCabinetType } from '../src/v2/cabinet-types';
import { isFurnitureShape } from '../src/v2/furniture-types';
import { composeFrom, type PerMeterComposed, type PerMeterModule } from '../src/v2/per-meter';
import {
  MAX_NESTED_PIECES, PER_METER_COMPOSITIONS, PER_METER_COVERAGE_TOLERANCE, PER_METER_MAX_CABINETS, PER_METER_MAX_METRES,
  PER_METER_MIN_METRES, PER_METER_ROOM_ID, PER_METER_ROOM_TYPES, composePerMeter, cutListV2, distributeModules, estimatePerMeter,
  estimatePerMeterV2, nestedPieceCountV2, newCabinetFromType, priceOfferV2, resolveCatalog, type Catalog, type PricingOptionsV2,
} from '../src/index';
import { AZI, VARIANTE, aplicaVarianta, clona, corpDin } from './harness.mjs';

type AnyRec = Record<string, any>;
const catalog: Catalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'catalog.snapshot.json'), 'utf8'));
const placiIntregi: Catalog = aplicaVarianta(catalog, VARIANTE.placiIntregi);
const COMPOZITII = rapid.COMPOZITII as Record<string, { nume: string; module: PerMeterModule[]; camera: AnyRec }>;
/* din 0,6 in 0,1 m pana la 12 m (pe un indice intreg, fara erori de adunare), plus lungimi in afara grilei */
const LUNGIMI = [...Array.from({ length: 115 }, (_, i) => (i + 6) / 10), 0.61, 0.95, 1.19, 1.27, 1.33, 1.45, 2.345, 3.333, 5.555, 7.77, 11.99];
const round2 = (n: number) => Math.round(n * 100) / 100;
const OPT: PricingOptionsV2 = { today: AZI };

/* fabrica veche (corpDin din harness = corpNouDinTip): id unic pe corp, materialele = primul PAL si primul blat */
const fabricaVeche = (cat: Catalog) => {
  let n = 0;
  return (tip: string) => corpDin(tipuri, tip, { id: `L${++n}` }, cat);
};
const materialeVechi = (cat: Catalog) => ({ palId: String(cat.pal[0].id), palFrontId: String(cat.pal[0].id), blatId: String((cat.blaturi ?? [])[0]?.id) });
const vechi = (mods: readonly PerMeterModule[], mm: number, tol?: number) =>
  (rapid.distribuieModule(mods, mm, tol) as { modul: PerMeterModule; buc: number }[]).map(({ modul, buc }) => ({ module: modul, count: buc }));
const randuri = (mods: readonly PerMeterModule[]) => {
  const r = new Map<string, PerMeterModule[]>();
  for (const m of mods) {
    const k = m.rand ?? (CABINET_TYPE_DEFS[m.tip]?.superior ? 'upper' : 'lower');
    r.set(k, [...(r.get(k) ?? []), m]);
  }
  return [...r.values()];
};
const ok = (c: ReturnType<typeof composePerMeter>): PerMeterComposed => {
  if (!c.ok) throw new Error(`compunere refuzata: ${c.error}`);
  return c;
};
const acopera = (w: string) => w.startsWith('Compoziția acoperă');
/* OR-4 etapa 2a, runda 1 (birou-filler-second-desk): aplicatia veche umplea restul biroului cu inca un birou la masura (peste
   maxBuc 1: 400 mm la 4,2 m, 16,6 m la 30 m). Compunerea noua pune acolo etajere standard + un rest la masura; primele corpuri
   raman cele vechi, iar lungimea construita aceeasi. */
const abatereBirou = (vechi: [string, number][]) => vechi.filter(([t]) => t === 'bir_birou').length > 1;
function expectBirouFaraAlDoileaBirou(c: PerMeterComposed, vechi: [string, number][], id: string) {
  const prefix = vechi.slice(0, -1);
  const nou = c.cabinets.map((x) => [x.tip, x.latime] as [string, number]);
  expect(nou.slice(0, prefix.length), id).toEqual(prefix);
  const coada = nou.slice(prefix.length);
  expect(coada.every(([t, w]) => t === 'bir_etajera' && w >= 200 && w < 800 + 200), id).toBe(true);
  expect(coada.reduce((s, [, w]) => s + w, 0), id).toBe(vechi.at(-1)![1]);
}

describe('compozitiile = COMPOZITII din aplicatia veche', () => {
  it('aceleasi tipuri de camera, module, latimi, ponderi, maxime si optiuni de camera; fara nume afisate', () => {
    expect([...PER_METER_ROOM_TYPES]).toEqual(Object.keys(COMPOZITII));
    expect(Object.keys(PER_METER_COMPOSITIONS)).toEqual(Object.keys(COMPOZITII));
    for (const k of PER_METER_ROOM_TYPES) {
      expect(PER_METER_COMPOSITIONS[k]).toEqual({ modules: COMPOZITII[k].module, roomOptions: COMPOZITII[k].camera });
      expect(JSON.stringify(PER_METER_COMPOSITIONS[k])).not.toContain('nume');
    }
  });

  it('fiecare modul e un tip al registrului v2, fiecare camera un tip de camera; tabelul e inghetat', () => {
    const camere = new Set(ROOM_TYPE_DEFS.map((r) => r.tip));
    for (const k of PER_METER_ROOM_TYPES) {
      expect(camere.has(k), k).toBe(true);
      for (const m of PER_METER_COMPOSITIONS[k].modules) expect(isCabinetType(m.tip), m.tip).toBe(true);
    }
    expect(Object.isFrozen(PER_METER_COMPOSITIONS)).toBe(true);
    expect(Object.isFrozen(PER_METER_COMPOSITIONS.bucatarie.modules[0])).toBe(true);
    expect(Object.isFrozen(PER_METER_COMPOSITIONS.bucatarie.roomOptions)).toBe(true);
  });
});

describe('distributeModules = distribuieModule (portul exact)', () => {
  it('fiecare compozitie (toate modulele si fiecare rand), fiecare lungime de la 0,6 la 12 m', () => {
    let n = 0;
    for (const k of PER_METER_ROOM_TYPES) {
      const mods = PER_METER_COMPOSITIONS[k].modules;
      for (const m of LUNGIMI) {
        for (const set of [mods, ...randuri(mods)]) {
          expect(distributeModules(set, m * 1000), `${k} ${m}`).toEqual(vechi(set, m * 1000));
          n++;
        }
      }
    }
    expect(n).toBeGreaterThan(1000);
  });

  it('400 de seturi de module generate (latimi, ponderi, maxime, tolerante, lungimi oarecare)', () => {
    let s = 20261212;
    const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    const pick = <T>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
    for (let i = 0; i < 400; i++) {
      const mods: PerMeterModule[] = Array.from({ length: 1 + Math.floor(rnd() * 4) }, () => ({
        tip: 'buc_baza',
        latime: pick([150, 200, 300, 350, 400, 450, 600, 800, 900, 1000, 1400, 1600, 2400]),
        pondere: pick([0, 0.05, 0.15, 0.2, 0.25, 0.35, 0.45, 0.5, 0.55, 0.7, 1, 2]),
        ...(rnd() < 0.3 ? { maxBuc: pick([1, 2, 3]) } : {}),
      }));
      const mm = 100 + rnd() * 15000;
      const tol = pick([undefined, 0, 0.05, 0.08, 0.15]);
      expect(distributeModules(mods, mm, tol), JSON.stringify({ mods, mm, tol })).toEqual(vechi(mods, mm, tol));
    }
  });

  it('intrari degenerate: aceleasi liste goale', () => {
    const mods = PER_METER_COMPOSITIONS.living.modules;
    for (const mm of [0, -1, NaN]) expect(distributeModules(mods, mm)).toEqual(vechi(mods, mm));
    expect(distributeModules([], 3000)).toEqual([]);
    expect(distributeModules([{ tip: 'buc_baza', latime: 0, pondere: 1 }], 3000)).toEqual(vechi([{ tip: 'buc_baza', latime: 0, pondere: 1 }], 3000));
  });
});

describe('composePerMeter = compunerea din estimarePeMetru', () => {
  it('aceleasi corpuri (tip si latime, in ordine), aceiasi metri construiti si aceeasi avertizare de acoperire, pe toata grila', () => {
    let cuAvertizare = 0, faraAvertizare = 0, biroulAbatere = 0;
    for (const k of PER_METER_ROOM_TYPES) {
      for (const m of LUNGIMI) {
        const L = estimatePerMeter(k, m, catalog, fabricaVeche(catalog), OPT) as AnyRec;
        const c = ok(composePerMeter(k, m));
        const id = `${k} ${m}`;
        const vechi = L.corpuri.map((x: AnyRec) => [x.tip, x.latime]) as [string, number][];
        if (abatereBirou(vechi)) {
          biroulAbatere++;
          expectBirouFaraAlDoileaBirou(c, vechi, id);
        } else expect(c.cabinets.map((x) => [x.tip, x.latime]), id).toEqual(vechi);
        expect(round2(c.builtMetres), id).toBe(L.mlConstruit);
        const w = c.warnings.find((x) => x.code === 'COVERAGE_DIFFERS');
        expect(!!w, id).toBe(L.avertizari.some(acopera));
        if (w) {
          cuAvertizare++;
          expect(w).toEqual({ code: 'COVERAGE_DIFFERS', builtMetres: c.builtMetres, requestedMetres: m });
          expect(Math.abs(c.builtMetres - m) / m).toBeGreaterThan(PER_METER_COVERAGE_TOLERANCE);
        } else {
          faraAvertizare++;
          expect(Math.abs(c.builtMetres - m) / m).toBeLessThanOrEqual(PER_METER_COVERAGE_TOLERANCE);
        }
        expect(c).toMatchObject({ ok: true, roomType: k, requestedMetres: m, room: { id: PER_METER_ROOM_ID, tip: k, optiuni: COMPOZITII[k].camera } });
        expect(c.cabinets.map((x) => x.id)).toEqual(c.cabinets.map((_, i) => `est${i + 1}`));
        for (const x of c.cabinets) {
          expect(x.cameraId).toBe(PER_METER_ROOM_ID);
          expect(x).not.toHaveProperty('palId');
          expect(x).not.toHaveProperty('palFrontId');
          expect(x).not.toHaveProperty('blatId');
          expect(x.latime > 0 && x.latime <= 20_000, id).toBe(true);
        }
        expect(c.cabinets.length).toBeLessThanOrEqual(PER_METER_MAX_CABINETS);
      }
    }
    expect(cuAvertizare).toBeGreaterThan(0);
    expect(faraAvertizare).toBeGreaterThan(cuAvertizare);
    /* singura abatere de la aplicatia veche: biroul cu restul umplut de al doilea birou (runda 1 2a) */
    expect(biroulAbatere).toBe(82);
  });

  it('runda 1 2a (birou-filler-second-desk): un singur birou la orice lungime; restul = etajere standard + un rest la masura (sub 200 mm intra in ultima etajera)', () => {
    for (const m of [4.2, 7.77, 10, 12, 30]) {
      const c = ok(composePerMeter('birou', m));
      const id = `birou ${m}`;
      expect(c.cabinets.filter((x) => x.tip === 'bir_birou').map((x) => x.latime), id).toEqual([1400]);
      for (const x of c.cabinets) {
        const std = PER_METER_COMPOSITIONS.birou.modules.find((mod) => mod.tip === x.tip)!.latime;
        expect([id, x.tip, x.latime < std + 200]).toEqual([id, x.tip, true]);
      }
      expect(c.builtMetres, id).toBe(m);
      expect(c.warnings, id).toEqual([]);
    }
  });

  it('bucataria are doua randuri (suspendatele deasupra bazei); metrii construiti = randul cel mai lung', () => {
    const c = ok(composePerMeter('bucatarie', 4.2));
    const sus = c.cabinets.filter((x) => x.tip === 'buc_suspendat');
    expect(c.rows.upper).toBe(sus.reduce((s, x) => s + x.latime, 0) / 1000);
    expect(c.rows.lower).toBe(c.cabinets.filter((x) => x.tip !== 'buc_suspendat').reduce((s, x) => s + x.latime, 0) / 1000);
    expect(c.builtMetres).toBe(Math.max(c.rows.lower, c.rows.upper));
    expect(c.room.optiuni).toEqual({ cornisa: false, bandouLed: false });
    expect(ok(composePerMeter('dormitor', 3)).rows.upper).toBe(0);
  });

  it('compunerea nu imparte obiecte: doua apeluri dau copii independente', () => {
    const a = ok(composePerMeter('bucatarie', 3));
    a.cabinets[0].optiuni.soclu = 'X';
    a.room.optiuni.cornisa = true;
    const b = ok(composePerMeter('bucatarie', 3));
    expect(b.cabinets[0].optiuni.soclu).not.toBe('X');
    expect(b.room.optiuni.cornisa).toBe(false);
  });
});

describe('corpul nou din registrul v2 (corpNouDinTip, fara materiale)', () => {
  it('fiecare tip: cotele, bucatile si optiunile implicite ale corpului vechi', () => {
    /* OR-P: piesele fara corp (mob_*, prod_*) nu exista in aplicatia veche — au testele lor (v2-furniture) */
    for (const tip of Object.keys(CABINET_TYPE_DEFS).filter((t) => !isFurnitureShape(CABINET_TYPE_DEFS[t].forma))) {
      const c = newCabinetFromType(tip, 'x1', 'cam1');
      const v = corpDin(tipuri, tip, {}, catalog) as AnyRec;
      expect({ id: c.id, cameraId: c.cameraId, tip: c.tip, cantitate: c.cantitate }).toEqual({ id: 'x1', cameraId: 'cam1', tip, cantitate: 1 });
      for (const k of ['latime', 'inaltime', 'adancime', 'usi', 'sertare', 'polite', 'optiuni'] as const) expect(c[k], `${tip}.${k}`).toEqual(v[k]);
      expect(c.latime2 ?? 0, tip).toBe(v.latime2);
      expect(!!c.bara, tip).toBe(v.bara);
      expect(c.inaltimeUsi ?? 0, tip).toBe(v.inaltimeUsi);
      expect(Object.keys(c).some((k) => ['palId', 'palFrontId', 'blatId', 'nume'].includes(k)), tip).toBe(false);
    }
  });

  it('un tip necunoscut e o eroare (nu o rezerva pe „custom”)', () => {
    for (const tip of ['nu_exista', 'constructor', '__proto__', 'toString', '']) expect(() => newCabinetFromType(tip, 'x', 'c'), tip).toThrow(TypeError);
  });
});

describe('intrarea stricta (docs/20 OR-8: fara „camera necunoscuta = bucatarie”, fara „lungime lipsa = 3 m”)', () => {
  it('tip de camera necunoscut → UNKNOWN_ROOM_TYPE', () => {
    for (const rt of ['garaj', '', 'Bucatarie', 'constructor', '__proto__', 'toString', 'hasOwnProperty', undefined, null, 3]) {
      expect(composePerMeter(rt as never, 3), String(rt)).toEqual({ ok: false, error: 'UNKNOWN_ROOM_TYPE' });
    }
    /* camera se verifica inaintea lungimii */
    expect(composePerMeter('garaj', NaN)).toEqual({ ok: false, error: 'UNKNOWN_ROOM_TYPE' });
  });

  it('lungime invalida sau in afara intervalului → INVALID_LENGTH; capetele intervalului trec', () => {
    for (const m of [NaN, Infinity, -Infinity, 0, -1, 0.59, PER_METER_MAX_METRES + 1e-9, 31, 1e9, '3', null, undefined, {}]) {
      expect(composePerMeter('bucatarie', m as never), String(m)).toEqual({ ok: false, error: 'INVALID_LENGTH' });
    }
    expect(composePerMeter('bucatarie', PER_METER_MIN_METRES).ok).toBe(true);
    expect(composePerMeter('bucatarie', PER_METER_MAX_METRES).ok).toBe(true);
  });

  it('estimatePerMeterV2 intoarce refuzul neschimbat, fara sa atinga motorul', () => {
    expect(estimatePerMeterV2('garaj', 3, null as never, {} as never)).toEqual({ ok: false, error: 'UNKNOWN_ROOM_TYPE' });
    expect(estimatePerMeterV2('hol', 0, null as never, {} as never)).toEqual({ ok: false, error: 'INVALID_LENGTH' });
  });

  it('compozitie fara module → NO_MODULES; prea multe corpuri → INVALID_LENGTH', () => {
    expect(composeFrom('bucatarie', { modules: [], roomOptions: {} }, 3)).toEqual({
      ok: true, roomType: 'bucatarie', requestedMetres: 3, builtMetres: 0, rows: { lower: 0, upper: 0 },
      room: { id: PER_METER_ROOM_ID, tip: 'bucatarie', optiuni: {} }, cabinets: [], warnings: [{ code: 'NO_MODULES' }],
    });
    const ingust = { modules: [{ tip: 'buc_jolly', latime: 150, pondere: 1 }], roomOptions: {} };
    expect(composeFrom('bucatarie', ingust, 30)).toEqual({ ok: false, error: 'INVALID_LENGTH' });
    expect(ok(composeFrom('bucatarie', ingust, 3)).cabinets.length).toBe(21);
  });
});

describe('limitele: la lungimea maxima ciorna ramane valida si calculabila', () => {
  it('fiecare camera la 30 m: corpuri sub plafon, latimi in schema, piese sub limita nesting-ului, pret calculat', () => {
    expect(PER_METER_MAX_CABINETS).toBeLessThanOrEqual(1000);
    for (const k of PER_METER_ROOM_TYPES) {
      const c = ok(composePerMeter(k, PER_METER_MAX_METRES));
      expect(c.cabinets.length, k).toBeLessThanOrEqual(PER_METER_MAX_CABINETS);
      expect(new Set(c.cabinets.map((x) => x.id)).size).toBe(c.cabinets.length);
      for (const x of c.cabinets) expect(x.latime > 0 && x.latime <= 20_000).toBe(true);
      const offer = { camere: [c.room], corpuri: c.cabinets, extra: [], ajustari: {} };
      expect(nestedPieceCountV2(clona(offer), catalog, OPT), k).toBeLessThan(MAX_NESTED_PIECES);
      const e = estimatePerMeterV2(k, PER_METER_MAX_METRES, catalog, OPT);
      expect(e.ok && e.totals.final > 0, k).toBe(true);
    }
  });
});

/* referinta construita de mana: aceeasi compunere ca priceDraftLocal (apps/frontend/src/lib/quoting/price-local.ts) */
function referinta(k: string, m: number, cat: Catalog, opts: PricingOptionsV2) {
  const c = ok(composePerMeter(k, m));
  const offer = { camere: [{ id: PER_METER_ROOM_ID, tip: k, optiuni: { ...COMPOZITII[k].camera } }], corpuri: clona(c.cabinets), extra: [], ajustari: {} };
  const cut = cutListV2(clona(offer), cat, opts) as AnyRec;
  const nestedSheets: Record<string, { nrPlaci: number }> = {};
  for (const g of Object.values(cut.peMaterial ?? {}) as AnyRec[]) if (g.nesting) nestedSheets[g.id] = { nrPlaci: g.nesting.nrPlaci };
  const t = priceOfferV2(clona(offer), cat, { ...opts, nestedSheets }) as AnyRec;
  const fara = priceOfferV2(clona(offer), cat, opts) as AnyRec;
  return { c, t, fara };
}

describe('pretul = priceOfferV2 pe aceeasi oferta, ca ciorna din spatiul de lucru', () => {
  it('totalurile, pretul pe metru, avertizarile si costurile vin neschimbate din motor (catalogul de baza si placi intregi)', () => {
    let nestingConteaza = 0;
    /* ultimul caz: catalogul deja rezolvat pe setul v2, forma pe care o trimite spatiul de lucru (options.resolved) */
    const cazuri: [string, Catalog, PricingOptionsV2][] = [
      ['baza', catalog, OPT],
      ['placiIntregi', placiIntregi, OPT],
      ['rezolvat v2, placi intregi', placiIntregi, { ...OPT, resolved: resolveCatalog(placiIntregi, { recipeSet: 'v2' }) }],
    ];
    for (const [nume, cat, opts] of cazuri) {
      for (const k of PER_METER_ROOM_TYPES) {
        for (const m of [1.19, 3, 4.2, 7.77]) {
          const id = `${nume} ${k} ${m}`;
          const { c, t, fara } = referinta(k, m, cat, opts);
          const e = estimatePerMeterV2(k, m, cat, opts);
          if (!e.ok) throw new Error(id);
          const { totals, perMetre, engineWarnings, costs, stalePrices, ...compunere } = e;
          expect(compunere, id).toEqual(c);
          expect(totals, id).toEqual({ products: round2(t.produse), net: round2(t.net), vat: t.tva, final: t.final, hours: t.ore });
          expect(perMetre, id).toEqual({ net: Math.round(t.net / c.builtMetres), final: Math.round(t.final / c.builtMetres) });
          const camera = t.camereCalc[PER_METER_ROOM_ID].avertizari as string[];
          const corpuri = (t.rezultate as AnyRec[]).flatMap((x) => x.r.avertizari as string[]);
          expect(engineWarnings, id).toEqual([...new Set([...camera, ...corpuri])]);
          expect(costs, id).toEqual({ cost: round2(t.cost), materialsRatio: t.raportMateriale, targetRatio: t.raportTinta, warnings: t.avertizari });
          expect(stalePrices, id).toEqual((t.preturiVechi as AnyRec[]).map((x) => ({ id: String(x.id), name: x.nume, days: x.zile })));
          if (fara.final !== t.final) nestingConteaza++;
        }
      }
    }
    /* pe placi intregi nesting-ul schimba pretul: fara pasul cutListV2 testul de mai sus ar cadea */
    expect(nestingConteaza).toBeGreaterThan(0);
  });

  it('runda 1 2a: preturile vechi ale estimarii = lista motorului (o data fiecare, fara sume); azi nu sunt, peste 5 ani toate', () => {
    const azi = estimatePerMeterV2('bucatarie', 3, catalog, OPT);
    const tarziu = estimatePerMeterV2('bucatarie', 3, catalog, { ...OPT, today: '2031-07-22' });
    if (!azi.ok || !tarziu.ok) throw new Error('refuz');
    expect(azi.stalePrices).toEqual([]);
    expect(tarziu.stalePrices.length).toBeGreaterThan(1);
    expect(new Set(tarziu.stalePrices.map((x) => x.id)).size).toBe(tarziu.stalePrices.length);
    for (const x of tarziu.stalePrices) expect(Object.keys(x).sort()).toEqual(['days', 'id', 'name']);
    /* acelasi pret: lista nu schimba nimic din calcul */
    expect(tarziu.totals).toEqual(azi.totals);
  });

  it('fara materialele proiectului motorul calculeaza cu prima placa / primul blat activ si avertizeaza', () => {
    const cu = estimatePerMeterV2('bucatarie', 3, catalog, { ...OPT, projectMaterials: materialeVechi(catalog) });
    const fara = estimatePerMeterV2('bucatarie', 3, catalog, OPT);
    if (!cu.ok || !fara.ok) throw new Error('refuz');
    expect(cu.engineWarnings).toEqual([]);
    expect(fara.engineWarnings.length).toBeGreaterThan(0);
  });
});

describe('setul de retete v1 = estimatePerMeter vechi, la ban', () => {
  it('bucataria la 3 m si 4,2 m (si celelalte camere), pe catalogul de baza si pe placi intregi', () => {
    const doarCorpuri = new Set<string>();
    for (const [nume, cat] of [['baza', catalog], ['placiIntregi', placiIntregi]] as const) {
      for (const k of PER_METER_ROOM_TYPES) {
        for (const m of k === 'bucatarie' ? [3, 4.2, 1.19, 7.77] : [1.19, 3, 4.2]) {
          const id = `${nume} ${k} ${m}`;
          const L = estimatePerMeter(k, m, cat, fabricaVeche(cat), OPT) as AnyRec;
          /* biroul la 4,2 m: aplicatia veche umplea restul cu al doilea birou (400 mm); compunerea noua pune o etajera
             (runda 1 2a, testul de mai sus) — alte corpuri, deci alt pret; restul grilei ramane la ban */
          if (abatereBirou(L.corpuri.map((x: AnyRec) => [x.tip, x.latime]))) continue;
          const e = estimatePerMeterV2(k, m, cat, { ...OPT, recipeSet: 'v1', projectMaterials: materialeVechi(cat) });
          if (!e.ok) throw new Error(id);
          expect([e.totals.net, e.totals.final, e.totals.products, e.totals.hours], id).toEqual([L.net, L.final, L.produse, L.ore]);
          expect([e.perMetre.net, e.perMetre.final], id).toEqual([L.pePmlNet, L.pePmlFinal]);
          expect([e.costs.cost, e.costs.targetRatio], id).toEqual([L.cost, L.raportTinta]);
          expect(Math.abs(e.costs.materialsRatio - L.raportMateriale), id).toBeLessThan(1e-9);
          /* vechea dadea doar avertizarile camerei (plus textul de acoperire, acum codul COVERAGE_DIFFERS); v2 le da si
             pe ale corpurilor (ex. corpul de rest al dulapului, ingust, cu usile implicite ale tipului) */
          for (const w of L.avertizari.filter((x: string) => !acopera(x))) expect(e.engineWarnings, id).toContain(w);
          const corpuri = (e.engineWarnings as string[]).filter((w) => !L.avertizari.includes(w));
          if (corpuri.length) doarCorpuri.add(k);
        }
      }
    }
    /* dormitorul la 4,2 m: dulapul de rest (200 mm) pastreaza cele 2 usi ale tipului → „Usi inguste” */
    expect(doarCorpuri.has('dormitor')).toBe(true);
  });
});
