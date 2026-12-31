/* OR-Z (D-OR-31): corpurile cu zone. Trei garantii:
   1. paritatea: un corp cu o singura zona (sau cu coloanele egale pe care motorul le face singur) egala cu forma lui de
      azi da acelasi pret, aceeasi feronerie si aceleasi ore, pe ambele manopere (A pe corp / pe operatii, B) si pe ambele
      seturi de retete;
   2. exemplele (date inventate, catalogul anonimizat): piesele, feroneria si manopera unui dulap cu coloane diferite;
   3. validarea: limitele de numar → CABINET_COUNT_TOO_LARGE; geometria care nu incape → avertizare, fara interior in pret. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PricingInputError, layoutCabinet, priceCabinetV2, priceOfferV2, cutListV2, resolveCabinetZones, readZones, type CabinetZones, type PricingRules } from '../src/index';
import { AZI } from './harness.mjs';

const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'catalog.snapshot.json'), 'utf8'));
type Corp = Record<string, unknown>;
type R = ReturnType<typeof priceCabinetV2> & Record<string, any>;
const pret = (corp: Corp, extra: { rules?: Partial<PricingRules>; recipeSet?: 'v1' | 'v2' } = {}): R => priceCabinetV2(corp as never, catalog, { today: AZI, ...extra }) as R;
const linii = (r: R) => [...r.liniiFeronerie, ...r.liniiConsumabile].map((l: any) => `${l.id}@${l.lungime ?? ''}=${l.buc}`).sort();
const peRol = (r: R, rol: string) => [...r.liniiFeronerie, ...r.liniiConsumabile].filter((l: any) => l.role === rol).reduce((s: number, l: any) => s + l.buc, 0);
/* bucatile apar in text, in ordinea data */
const inOrder = (text: string, ...bits: string[]): boolean => { let at = 0; return bits.every((b) => { const i = text.indexOf(b, at); at = i + b.length; return i >= 0; }); };
const piese = (r: R, nume: string) => r.panouri.filter((p: any) => p.nume === nume).reduce((s: number, p: any) => s + p.buc, 0);

const VARIANTE: { nume: string; extra: { rules?: Partial<PricingRules>; recipeSet?: 'v1' | 'v2' } }[] = [
  { nume: 'A pe corp, v1', extra: {} },
  { nume: 'A pe operatii, v1', extra: { rules: { labourMode: 'operatii' } } },
  { nume: 'B, v1', extra: { rules: { labourPricedBy: 'B' } } },
  { nume: 'A pe corp, v2', extra: { recipeSet: 'v2' } },
  { nume: 'A pe operatii + B, v2', extra: { recipeSet: 'v2', rules: { labourMode: 'operatii', labourPricedBy: 'B' } } },
];

const egal = (a: R, b: R) => {
  for (const k of Object.keys(a.costuri)) expect([k, b.costuri[k]]).toEqual([k, expect.closeTo(a.costuri[k], 6)]);
  expect(linii(b)).toEqual(linii(a));
  expect(b.ore).toBeCloseTo(a.ore, 6);
  expect(b.oreOperatii).toBeCloseTo(a.oreOperatii, 6);
  expect(b.manopera.B.value).toBeCloseTo(a.manopera.B.value, 6);
  expect(b.cant04).toBeCloseTo(a.cant04, 6);
  expect(b.cant2).toBeCloseTo(a.cant2, 6);
  expect([b.usiReale, b.sertareReale]).toEqual([a.usiReale, a.sertareReale]);
};

/* corpul de azi si geamanul lui cu zone (campurile vechi golite, ca in editor) */
const PERECHI: { nume: string; azi: Corp; zone: CabinetZones }[] = [
  {
    nume: 'corp de baza cu 2 usi si o polita',
    azi: { id: 'Z1', tip: 'buc_baza', latime: 600, inaltime: 742, adancime: 560, usi: 2, polite: 1, sertare: 0 },
    zone: { columns: [{ cells: [{ type: 'DOOR', fill: 'SHELVES', count: 1, doorLeaves: 2 }] }] },
  },
  {
    nume: 'comoda cu 4 sertare',
    azi: { id: 'Z2', tip: 'dor_comoda', latime: 800, inaltime: 820, adancime: 450, sertare: 4 },
    zone: { columns: [{ cells: [{ type: 'DRAWERS', count: 4 }] }] },
  },
  {
    nume: 'dulap de 1000 cu 2 usi si 4 polite (medianul automat = 2 coloane egale)',
    azi: { id: 'Z3', tip: 'dor_dulap', latime: 1000, inaltime: 2200, adancime: 560, usi: 2, polite: 4, sertare: 0 },
    zone: { columns: [{ cells: [{ type: 'DOOR', fill: 'SHELVES', count: 4 }] }, { cells: [{ type: 'DOOR', fill: 'SHELVES', count: 4 }] }] },
  },
  {
    nume: 'modul deschis cu bara (2 compartimente automate = 2 coloane cu bara)',
    azi: { id: 'Z4', tip: 'dre_modul_bara', latime: 1000, inaltime: 2400, adancime: 500, bara: true, polite: 0 },
    zone: { columns: [{ cells: [{ type: 'OPEN', fill: 'HANGING' }] }, { cells: [{ type: 'OPEN', fill: 'HANGING' }] }] },
  },
  {
    nume: 'modul deschis cu 5 polite',
    azi: { id: 'Z5', tip: 'dre_modul_polite', latime: 600, inaltime: 2400, adancime: 500, polite: 5 },
    zone: { columns: [{ cells: [{ type: 'OPEN', fill: 'SHELVES', count: 5 }] }] },
  },
  {
    nume: 'dulap glisant de 1800 cu 2 usi (2 coloane automate)',
    azi: { id: 'Z6', tip: 'dor_dulap_glisant', latime: 1800, inaltime: 2200, adancime: 600, usi: 2, polite: 0 },
    zone: { columns: [{ cells: [{ type: 'OPEN' }] }, { cells: [{ type: 'OPEN' }] }] },
  },
];

describe('OR-Z paritatea: o zona egala cu forma de azi = acelasi pret', () => {
  for (const p of PERECHI) {
    for (const v of VARIANTE) {
      it(`${p.nume} — ${v.nume}`, () => {
        const azi = pret(p.azi, v.extra);
        const cu = pret({ ...p.azi, usi: 0, polite: 0, sertare: 0, bara: false, zones: p.zone }, v.extra);
        expect(cu.zoneAplicate).toBe(true);
        expect(azi.zone).toBeNull();
        egal(azi, cu);
      });
    }
  }

  it('un corp fara zone nu primeste nimic nou in rezultat (zone = null) si nu schimba avertizarile', () => {
    const r = pret(PERECHI[0].azi);
    expect(r.zone).toBeNull();
    expect(r.zoneAplicate).toBe(false);
    expect(r.avertizari.some((a: string) => /zone/i.test(a))).toBe(false);
  });

  it('campurile vechi trimise alaturi de zone: aceleasi preturi, cu o avertizare care le numeste', () => {
    const p = PERECHI[0];
    const cu = pret({ ...p.azi, zones: p.zone });
    egal(pret(p.azi), cu);
    expect(cu.avertizari.find((a: string) => a.startsWith('Corpul are zone'))).toMatch(/— ignorate: uși, polițe/);
  });
});

/* Exemplul 1: dulap 1800 × 2400 × 600, trei coloane diferite (haine · polite · polite + 4 sertare) */
const DULAP: Corp = {
  id: 'E1', tip: 'dulap', latime: 1800, inaltime: 2400, adancime: 600, usi: 0, polite: 0, sertare: 0,
  zones: {
    columns: [
      { cells: [{ type: 'DOOR', fill: 'HANGING' }] },
      { cells: [{ type: 'DOOR', fill: 'SHELVES', count: 5 }] },
      { cells: [{ type: 'DOOR', fill: 'SHELVES', count: 2 }, { type: 'DRAWERS', count: 4, heightMm: 720 }] },
    ],
  },
};

describe('OR-Z exemplele (date inventate)', () => {
  it('1. dulapul cu 3 coloane: piesele, cotele si feroneria', () => {
    const r = pret(DULAP);
    expect(r.zoneAplicate).toBe(true);
    const g = r.grosime as number;
    expect(g).toBe(18);
    /* coloanele libere: (1800 − 2×18 − 2×18) / 3 = 576 */
    const col = r.zone.columns.map((c: any) => Math.round(c.width));
    expect(col).toEqual([576, 576, 576]);
    expect(piese(r, 'Despărțitor vertical (median)')).toBe(2);
    expect(r.panouri.find((p: any) => p.nume === 'Despărțitor vertical (median)')).toMatchObject({ l1: 2364, l2: 600 });
    expect(piese(r, 'Despărțitor orizontal')).toBe(1);
    expect(piese(r, 'Poliță')).toBe(7);
    /* 3 usi, cate una pe coloana (front 603 / 594 / 603 → o foaie); usa coloanei 3 coboara pana la despartitor */
    const usi = r.panouri.filter((p: any) => p.nume === 'Ușă');
    expect(usi.map((p: any) => [Math.round(p.l1), Math.round(p.l2), p.buc])).toEqual([[2396, 599, 1], [2396, 590, 1], [1649, 599, 1]]);
    expect(r.usiReale).toBe(3);
    /* 4 sertare in 747 mm de front: 186,75 pe sertar */
    expect(r.sertareReale).toBe(4);
    const fs4 = r.panouri.find((p: any) => p.nume === 'Front sertar');
    expect(fs4.buc).toBe(4);
    expect(fs4.l1).toBeCloseTo(182.75, 6);
    expect(fs4.l2).toBeCloseTo(599, 6);
    /* feroneria din retete: balamale dupa inaltime (2396 → 5, 1649 → 4), manere pe usi + sertare, suporti pe polite,
       o bara, glisiere pe sertare, 2×4 + 1×4 + 12 puncte de imbinare */
    expect(peRol(r, 'HINGE')).toBe(5 + 5 + 4);
    expect(peRol(r, 'HANDLE')).toBe(3 + 4);
    expect(peRol(r, 'SHELF_SUPPORT')).toBe(7 * 4);
    expect(peRol(r, 'HANGING_RAIL')).toBe(1);
    expect(peRol(r, 'DRAWER_BALL_SLIDE')).toBe(4);
    expect(r.nrConectori).toBe(2 * 4 + 4 + 12);
    /* doar avertizarile de azi (materialul neales in catalogul de test, usile peste 2350 mm), nimic despre zone */
    expect(r.avertizari.filter((a: string) => !/nesetat|Fronturi peste 2350/.test(a))).toEqual([]);
  });

  it('1. manopera: A pe corp aduna cresterile pieselor noi, pe operatii minutele lor, B pe piese', () => {
    /* imbinarea confirmat: cea demontabila adauga si minutele de excentric pe fiecare punct (separat de cresteri) */
    const r = pret(DULAP, { rules: { joinery: 'confirmat' } });
    const fara = pret({ ...DULAP, zones: { columns: [{ cells: [{ type: 'OPEN' }] }] } }, { rules: { joinery: 'confirmat' } });
    const inc = { MEDIAN: 0.4, NICHE_FIXED_SHELF: 0.2, SHELF: 0.15, HANGING_RAIL: 0.2, DOOR_HINGED: 0.35, DRAWER_BALL: 0.6 };
    const asteptat = 2 * inc.MEDIAN + inc.NICHE_FIXED_SHELF + 7 * inc.SHELF + inc.HANGING_RAIL + 3 * inc.DOOR_HINGED + 4 * inc.DRAWER_BALL;
    expect(r.oreCorp - fara.oreCorp).toBeCloseTo(asteptat, 6);
    expect(r.oreOperatii).toBeGreaterThan(fara.oreOperatii);
    expect(r.manopera.B.value).toBeGreaterThan(fara.manopera.B.value);
    const op = pret(DULAP, { rules: { labourMode: 'operatii' } });
    expect(op.ore).toBeCloseTo(op.oreOperatii, 2);
  });

  it('2. comoda cu 2 coloane × 4 sertare: un median, 8 sertare pe latimea coloanei', () => {
    const r = pret({ id: 'E2', tip: 'corp_sertare', latime: 1200, inaltime: 820, adancime: 500, sertare: 0, zones: { columns: [{ cells: [{ type: 'DRAWERS', count: 4 }] }, { cells: [{ type: 'DRAWERS', count: 4 }] }] } });
    expect(r.sertareReale).toBe(8);
    expect(piese(r, 'Despărțitor vertical (median)')).toBe(1);
    expect(r.panouri.filter((p: any) => p.nume === 'Front sertar').map((p: any) => [p.l1, p.l2, p.buc])).toEqual([[201, 596, 4], [201, 596, 4]]);
    expect(peRol(r, 'HANDLE')).toBe(8);
  });

  it('3. biblioteca cu usa comuna peste doua compartimente si o coloana deschisa', () => {
    const r = pret({
      id: 'E3', tip: 'liv_biblioteca', latime: 900, inaltime: 2000, adancime: 350, polite: 0, usi: 0,
      zones: { columns: [{ cells: [{ type: 'DOOR', fill: 'SHELVES', count: 2 }, { type: 'DOOR', joinAbove: true, fill: 'SHELVES', count: 1 }] }, { cells: [{ type: 'OPEN', fill: 'SHELVES', count: 4 }] }] },
    });
    const usi = r.panouri.filter((p: any) => p.nume === 'Ușă');
    /* o singura usa pe toata inaltimea coloanei 1: front 0…450 (pana la mijlocul medianului), 2000 − 4 */
    expect(usi.map((p: any) => [p.l1, p.l2, p.buc])).toEqual([[1996, 446, 1]]);
    expect(r.usiReale).toBe(1);
    expect(piese(r, 'Despărțitor orizontal')).toBe(1);
    expect(piese(r, 'Poliță')).toBe(7);
    expect(peRol(r, 'HINGE')).toBe(4);
  });

  it('4. pantofar cu clapeta sus si raft de pantofi cu 2 usi; usa de sus PAL, sertarele MDF (material pe compartiment)', () => {
    const r = pret({
      id: 'E4', tip: 'hol_pantofar', latime: 800, inaltime: 1000, adancime: 350, usi: 0, polite: 0,
      zones: { columns: [{ cells: [{ type: 'FLAP', heightMm: 300 }, { type: 'DOOR', fill: 'SHOE_RACK', count: 3, doorLeaves: 2 }] }] },
    });
    expect(piese(r, 'Front clapetă')).toBe(1);
    expect(piese(r, 'Poliță pantofi')).toBe(3);
    expect(peRol(r, 'LIFT_PISTON')).toBe(1);
    /* clapeta: 2 balamale; cele 2 usi (inalte de ~646 mm, sub 900): cate 2 balamale */
    const usa = r.panouri.find((p: any) => p.nume === 'Ușă');
    expect(usa.buc).toBe(2);
    expect(peRol(r, 'HINGE')).toBe(2 + 2 * 2);
    expect(r.usiReale).toBe(3);

    const mat = pret({
      id: 'E4b', tip: 'dulap', latime: 600, inaltime: 2000, adancime: 560, usi: 0,
      zones: { columns: [{ cells: [{ type: 'DOOR', fill: 'SHELVES', count: 3 }, { type: 'DRAWERS', count: 3, heightMm: 600, frontMaterialId: 'mdf_vopsit_mat' }] }] },
    });
    const ids = Object.keys(mat.frontPeMaterial);
    expect(ids).toContain('mdf_vopsit_mat');
    expect(ids.length).toBe(2);
    expect(mat.panouri.find((p: any) => p.nume === 'Front sertar').materialId).toBe('mdf_vopsit_mat');
    expect(mat.panouri.find((p: any) => p.nume === 'Ușă').materialId).not.toBe('mdf_vopsit_mat');
    /* MDF-ul vopsit nu primeste cant ABS */
    expect(mat.panouri.find((p: any) => p.nume === 'Front sertar').muchii).toEqual({ l1: '', l2: '', w1: '', w2: '' });
  });

  it('4b. acelasi material prin frontMaterials (OR-2): usile PAL, sertarele MDF', () => {
    const r = pret({
      id: 'E4c', tip: 'dulap', latime: 600, inaltime: 2000, adancime: 560, usi: 0, frontMaterials: { DRAWER_FRONT: 'mdf_vopsit_mat' },
      zones: { columns: [{ cells: [{ type: 'DOOR', fill: 'SHELVES', count: 3 }, { type: 'DRAWERS', count: 3, heightMm: 600 }] }] },
    });
    expect(r.panouri.find((p: any) => p.nume === 'Front sertar').materialId).toBe('mdf_vopsit_mat');
  });

  it('5. usile glisante pe un dulap cu 3 coloane: 3 usi pe toata inaltimea, usile compartimentelor nu se pun', () => {
    const r = pret({
      id: 'E5', tip: 'dor_dulap_glisant', latime: 2400, inaltime: 2400, adancime: 650, usi: 0,
      zones: { columns: [{ cells: [{ type: 'DOOR', fill: 'HANGING' }] }, { cells: [{ type: 'OPEN', fill: 'SHELVES', count: 6 }] }, { cells: [{ type: 'OPEN', fill: 'HANGING' }] }] },
    });
    expect(r.usiReale).toBe(3);
    expect(r.panouri.filter((p: any) => p.nume === 'Ușă').reduce((s: number, p: any) => s + p.buc, 0)).toBe(3);
    expect(peRol(r, 'HINGE')).toBe(0);
    expect(peRol(r, 'HANGING_RAIL')).toBe(2);
  });
});

describe('OR-Z validarea', () => {
  it('geometria care nu incape: avertizare, carcasa in pret, fara interior si fronturi', () => {
    const r = pret({ id: 'V1', tip: 'dulap', latime: 1000, inaltime: 2200, adancime: 560, usi: 0, zones: { columns: [{ widthMm: 900, cells: [{ type: 'DOOR', fill: 'SHELVES', count: 3 }] }, { cells: [{ type: 'DOOR' }] }] } });
    expect(r.zoneAplicate).toBe(false);
    expect(r.avertizari.find((a: string) => a.startsWith('Zonele corpului nu încap'))).toMatch(/coloana 2.*NU au fost incluse în preț/);
    expect(r.usiReale).toBe(0);
    expect(piese(r, 'Poliță')).toBe(0);
    expect(piese(r, 'Laterală')).toBe(2);
    expect(r.costuri.total).toBeGreaterThan(0);
  });

  it('sertarele prea joase intr-un compartiment nu intra in pret, restul da', () => {
    const r = pret({ id: 'V2', tip: 'dulap', latime: 600, inaltime: 2000, adancime: 560, usi: 0, zones: { columns: [{ cells: [{ type: 'DOOR', fill: 'SHELVES', count: 2 }, { type: 'DRAWERS', count: 5, heightMm: 600 }] }] } });
    expect(r.sertareReale).toBe(0);
    expect(r.usiReale).toBe(1);
    expect(r.avertizari.some((a: string) => inOrder(a, 'Sertare prea joase ', 'compartimentul 2', 'NU au fost incluse'))).toBe(true);
  });

  it('bara intr-un corp prea putin adanc sau prea jos: avertizari', () => {
    const r = pret({ id: 'V3', tip: 'dulap', latime: 600, inaltime: 1200, adancime: 450, usi: 0, zones: { columns: [{ cells: [{ type: 'OPEN', fill: 'HANGING', count: 2 }] }] } });
    expect(r.avertizari.some((a: string) => /umerașele cer minim 550/.test(a))).toBe(true);
    expect(r.avertizari.some((a: string) => inOrder(a, '2 bare de haine ', 'minim 1600 mm'))).toBe(true);
  });

  it('usa comuna fara usa deasupra → usa proprie, cu avertizare', () => {
    const r = pret({ id: 'V4', tip: 'dulap', latime: 600, inaltime: 2000, adancime: 560, usi: 0, zones: { columns: [{ cells: [{ type: 'OPEN' }, { type: 'DOOR', joinAbove: true }] }] } });
    expect(r.usiReale).toBe(1);
    expect(r.avertizari.some((a: string) => a.startsWith('Ușa comună'))).toBe(true);
  });

  it('zonele pe un tip care nu e standard se ignora, cu avertizare', () => {
    const r = pret({ id: 'V5', tip: 'buc_colt', zones: { columns: [{ cells: [{ type: 'OPEN' }] }] } });
    expect(r.zone).toBeNull();
    expect(r.avertizari.some((a: string) => a.startsWith('Zonele se aplică doar'))).toBe(true);
  });

  const cod = (f: () => unknown) => {
    try { f(); return null; } catch (e) { return e instanceof PricingInputError ? e.code : String(e); }
  };
  it('limitele de numar → CABINET_COUNT_TOO_LARGE pe fiecare drum', () => {
    const prea: CabinetZones[] = [
      { columns: Array.from({ length: 11 }, () => ({ cells: [{ type: 'OPEN' as const }] })) },
      { columns: [{ cells: Array.from({ length: 11 }, () => ({ type: 'OPEN' as const })) }] },
      { columns: [{ cells: [{ type: 'DRAWERS', count: 11 }] }] },
      { columns: [{ cells: [{ type: 'OPEN', fill: 'SHELVES', count: 21 }] }] },
      { columns: Array.from({ length: 6 }, () => ({ cells: [{ type: 'OPEN' as const, fill: 'SHELVES' as const, count: 9 }] })) },
    ];
    for (const zones of prea) {
      const corp = { id: 'L', tip: 'dulap', latime: 3000, inaltime: 2400, adancime: 600, zones };
      const oferta = { camere: [], corpuri: [corp], extra: [], ajustari: {} } as never;
      expect(cod(() => pret(corp))).toBe('CABINET_COUNT_TOO_LARGE');
      expect(cod(() => priceOfferV2(oferta, catalog, { today: AZI }))).toBe('CABINET_COUNT_TOO_LARGE');
      expect(cod(() => cutListV2(oferta, catalog, { today: AZI }))).toBe('CABINET_COUNT_TOO_LARGE');
    }
    expect(cod(() => pret({ id: 'L', tip: 'dulap', latime: 3000, inaltime: 2400, adancime: 600, zones: { columns: Array.from({ length: 10 }, () => ({ cells: [{ type: 'OPEN' }] })) } }))).toBeNull();
  });

  it('tipurile vechi ale configuratorului se citesc ca acolo (SHELVES / HANGING → OPEN + fill, TILT_OUT → DRAWERS)', () => {
    const z = readZones({ columns: [{ cells: [{ type: 'SHELVES', count: 3 }, { type: 'HANGING' }, { type: 'TILT_OUT', count: 2 }, { type: 'NIMIC' }] }] })!;
    expect(z.columns[0].cells).toEqual([{ type: 'OPEN', fill: 'SHELVES', count: 3 }, { type: 'OPEN', fill: 'HANGING' }, { type: 'DRAWERS', count: 2 }, { type: 'OPEN' }]);
  });

  it('rezolvarea: blocate + libere egale; ultima coloana ia restul chiar daca are cota', () => {
    const r = resolveCabinetZones({ columns: [{ widthMm: 500, cells: [{ type: 'OPEN' }] }, { widthMm: 100, cells: [{ type: 'OPEN' }] }] }, { W: 1000, H: 2000, G: 18 });
    expect(r.ok).toBe(true);
    expect(r.columns.map(c => c.width)).toEqual([500, 1000 - 54 - 500]);
  });
});

describe('OR-Z layoutCabinet: zonele si piesele la locul lor', () => {
  it('fronturile stau in carcasa, sertarele nu se suprapun, zonele ies in layout', () => {
    const l = layoutCabinet(DULAP as never, catalog, { today: AZI });
    expect(l.zones?.columns.length).toBe(3);
    expect(l.zones!.columns[2].cells.map(c => c.type)).toEqual(['DOOR', 'DRAWERS']);
    const fronturi = l.panels.filter(p => p.role === 'DOOR' || p.role === 'DRAWER_FRONT');
    for (const p of fronturi) {
      expect(p.x - p.w / 2).toBeGreaterThanOrEqual(-900 - 0.01);
      expect(p.x + p.w / 2).toBeLessThanOrEqual(900 + 0.01);
    }
    const sertare = l.panels.filter(p => p.role === 'DRAWER_FRONT').sort((a, b) => a.y - b.y);
    expect(sertare.length).toBe(4);
    for (let i = 1; i < sertare.length; i++) expect(sertare[i].y - sertare[i].h / 2).toBeGreaterThanOrEqual(sertare[i - 1].y + sertare[i - 1].h / 2);
    /* sertarele in coloana 3 (dreapta), usa coloanei 3 deasupra lor */
    expect(sertare.every(p => p.x > 300)).toBe(true);
    const usa3 = l.panels.filter(p => p.role === 'DOOR').find(p => p.x > 300)!;
    expect(usa3.y - usa3.h / 2).toBeGreaterThan(sertare[3].y + sertare[3].h / 2);
    /* despartitoarele orizontale / verticale la mijlocul golurilor */
    const med = l.panels.filter(p => p.role === 'DIVIDER').map(p => Math.round(p.x));
    expect(med).toEqual([Math.round(18 + 576 + 9 - 900), Math.round(18 + 2 * 576 + 18 + 9 - 900)]);
  });

  it('un corp fara zone: layoutul nu are zones', () => {
    const l = layoutCabinet(PERECHI[0].azi as never, catalog, { today: AZI });
    expect(l.zones).toBeUndefined();
  });
});

describe('OR-Z dupa revizie: tipSertar, fete imposibile, minimul count', () => {
  const sertareJos: CabinetZones = { columns: [{ cells: [{ type: 'DOOR', fill: 'SHELVES', count: 2 }, { type: 'DRAWERS', count: 2, heightMm: 400 }] }] };
  it('un dulap de hol (tip fara tipSertar) cu sertare in zone: sistemul ales conteaza, fara avertizare „ignorate”', () => {
    const baza = { tip: 'hol_dulap', latime: 600, inaltime: 2200, adancime: 560, zones: sertareJos };
    const bile = pret({ ...baza, optiuni: { tipSertar: 'bile' } });
    const tandem = pret({ ...baza, optiuni: { tipSertar: 'tandembox' } });
    expect(tandem.costuri.total).not.toBeCloseTo(bile.costuri.total, 2);
    expect(tandem.avertizari.join(' ')).not.toMatch(/tipul sertarelor|nu se aplică tipului/);
  });
  it('fara zone, acelasi dulap de hol tot ignora tipSertar (calea de azi neschimbata)', () => {
    const baza = { tip: 'hol_dulap', latime: 600, inaltime: 2200, adancime: 560 };
    expect(pret({ ...baza, optiuni: { tipSertar: 'tandembox' } }).costuri.total).toBeCloseTo(pret({ ...baza, optiuni: { tipSertar: 'bile' } }).costuri.total, 6);
  });
  it('un modul fara fronturi cu usa / clapeta in zone: avertizare, nu dispare pe tacute', () => {
    const r = pret({ tip: 'dre_modul_polite', latime: 600, inaltime: 2400, adancime: 500, zones: { columns: [{ cells: [{ type: 'FLAP', heightMm: 400 }, { type: 'DOOR', fill: 'SHELVES', count: 3 }] }] } });
    const t = r.avertizari.join('\n');
    expect(t).toMatch(/nu are fronturi — clapeta din coloana 1, compartimentul 1 NU a fost inclusă în preț/);
    expect(t).toMatch(/nu are fronturi — ușa din coloana 1, compartimentul 2 NU a fost inclusă în preț/);
  });
  it('clapeta in spatele usilor glisante: avertizare', () => {
    const r = pret({ tip: 'dor_dulap_glisant', latime: 1800, inaltime: 2200, adancime: 600, zones: { columns: [{ cells: [{ type: 'FLAP', heightMm: 400 }, { type: 'OPEN', fill: 'HANGING' }] }] } });
    expect(r.avertizari.join('\n')).toMatch(/Clapeta din coloana 1, compartimentul 1 stă în spatele ușilor glisante/);
  });
  it('bara si raftul de pantofi au cel putin unul: count 0 se citeste ca 1 (pretul = desenul)', () => {
    const z = (count?: number): CabinetZones => ({ columns: [{ cells: [{ type: 'OPEN', fill: 'HANGING', ...(count === undefined ? {} : { count }) }] }] });
    const baza = { tip: 'dor_dulap', latime: 800, inaltime: 2200, adancime: 600 };
    const unu = pret({ ...baza, zones: z() });
    expect(pret({ ...baza, zones: z(0) }).costuri.total).toBeCloseTo(unu.costuri.total, 6);
    const gol = pret({ ...baza, zones: { columns: [{ cells: [{ type: 'OPEN' }] }] } });
    expect(unu.costuri.total).toBeGreaterThan(gol.costuri.total);
  });
});
