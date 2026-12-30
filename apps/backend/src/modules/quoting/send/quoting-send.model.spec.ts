import { buildEngineCatalog, catalogRowsFromLegacy, newCabinetFromType, priceOfferV2, ratesFromLegacySettings, type EngineCatalog } from '@marketplace/pricing';
import { GOLDEN_TODAY, goldenCatalog } from '../../../test/quoting-fixtures';
import { sceneOf, withFrozenPlacements } from '../scene/quoting-scene.model';
import { front2dSource, legendLines, SEND_IMAGE_SOURCES, sourceOf } from './quoting-send.images';
import {
  buildDescription,
  clampText,
  deliveryDays,
  detailGroups,
  detailHtml,
  elevationSvg,
  elevations,
  furnitureText,
  placeElevation,
  includes,
  priceFor,
  priceOptions,
  roomSplit,
  zonesText,
  type DetailHtmlInput,
} from './quoting-send.model';

// OR-6 — modelul pur al trimiterii, pe un calcul real al motorului (catalogul anonimizat, date inventate):
// pretul din versiune in regimul de TVA ales, impartirea pe camerele cererii la ban, descrierea si detaliul cu zonele (OR-Z)
// si piesele fara corp (OR-P), fara costuri / adaosuri / manopera / suruburi / date de contact, desenele 2D cu cote.

type AnyRec = Record<string, unknown>;
const ROOM_A = '11111111-1111-4111-8111-111111111111';
const ROOM_B = '22222222-2222-4222-8222-222222222222';
const CANARY_PHONE = '0722 123 456';

function priced(over: { linkAll?: boolean; extra?: AnyRec[] } = {}) {
  const catalog = goldenCatalog();
  const dulap = {
    id: 'd1', cameraId: 'cam1', tip: 'dulap', nume: 'Dulap dormitor', latime: 1800, inaltime: 2400, adancime: 600, usi: 0, polite: 0, sertare: 0,
    zones: { columns: [{ cells: [{ type: 'DOOR', fill: 'HANGING' }] }, { cells: [{ type: 'DOOR', fill: 'SHELVES', count: 5 }] }, { cells: [{ type: 'DOOR', fill: 'SHELVES', count: 2 }, { type: 'DRAWERS', count: 4, heightMm: 720 }] }] },
    sursa: { cheie: `room:${ROOM_A}`, lot: 'l1', parte: 'p1', semne: [] },
  };
  const pat = { ...newCabinetFromType('mob_pat', 'pat1', 'cam1'), nume: `Pat matrimonial ${CANARY_PHONE}`, piesa: { depozitare: 'LIFT_UP', tablie: true, baza: 'LAMELE', tapitat: false }, sursa: { cheie: `room:${ROOM_A}`, lot: 'l1', parte: 'p2', semne: [] } };
  const bucatarie = { id: 'k1', cameraId: 'cam2', tip: 'buc_baza', latime: 600, inaltime: 720, adancime: 560, usi: 2, sursa: over.linkAll === false ? undefined : { cheie: `room:${ROOM_B}`, lot: 'l1', parte: 'p3', semne: [] } };
  const draft = {
    camere: [{ id: 'cam1', tip: 'dormitor', nume: 'Dormitor' }, { id: 'cam2', tip: 'bucatarie', nume: 'Bucătărie' }],
    corpuri: [dulap, pat, bucatarie],
    extra: over.extra ?? [{ nume: 'Șuruburi confirmat 7x50', cant: 200, pret: 0.15, um: 'buc' }, { nume: 'Chiuvetă inox', cant: 1, pret: 300, um: 'buc' }],
    ajustari: { transport: 250 },
  };
  const result = JSON.parse(JSON.stringify(priceOfferV2(draft as never, catalog as never, { today: GOLDEN_TODAY }))) as AnyRec;
  return { draft, result };
}

describe('pretul si regimul de TVA (docs/19 §7.2)', () => {
  const t = { netTotal: 1000, finalTotal: 1210, eurRonRate: 5 };
  it('platitor cu aceeasi cota: VAT_INCLUDED = final, VAT_EXCLUDED = net; NOT_VAT_PAYER refuzat', () => {
    const o = priceOptions(t, true, 0.21, 21);
    expect(priceFor(o, 'VAT_INCLUDED', 'RON')).toBe(1210);
    expect(priceFor(o, 'VAT_EXCLUDED', 'RON')).toBe(1000);
    expect(priceFor(o, 'VAT_EXCLUDED', 'EUR')).toBe(200);
    expect(priceFor(o, 'NOT_VAT_PAYER', 'RON')).toBeNull();
    expect(o.find((x) => x.vatMode === 'NOT_VAT_PAYER')!.reason).toBe('VAT_PAYER');
  });
  it('neplatitor: doar NOT_VAT_PAYER, cu netul', () => {
    const o = priceOptions(t, false, 0.21, 21);
    expect(priceFor(o, 'NOT_VAT_PAYER', 'RON')).toBe(1000);
    expect(priceFor(o, 'VAT_INCLUDED', 'RON')).toBeNull();
    expect(o.find((x) => x.vatMode === 'VAT_INCLUDED')!.reason).toBe('NOT_VAT_PAYER');
  });
  it('cota din reguli diferita de a platformei: regimurile cu TVA refuzate (RATE_DIFFERS)', () => {
    const o = priceOptions(t, true, 0.19, 21);
    expect(o.filter((x) => x.allowed)).toEqual([]);
    expect(o.find((x) => x.vatMode === 'VAT_INCLUDED')!.reason).toBe('RATE_DIFFERS');
  });
  it('termenul din rezultat (1…520) si transportul / montajul din liniile > 0', () => {
    expect(deliveryDays({ livrare: { zileTotal: 12.4 } })).toBe(12);
    expect(deliveryDays({ livrare: { zileTotal: 0 } })).toBeNull();
    expect(deliveryDays({ livrare: { zileTotal: 9999 } })).toBe(520);
    expect(includes({ transport: 250, montaj: 0 })).toEqual({ transport: true, assembly: false });
  });
});

describe('impartirea pe camerele cererii (roomPrices)', () => {
  const rooms = [{ id: ROOM_A, roomType: 'BEDROOM' }, { id: ROOM_B, roomType: 'KITCHEN' }];
  it('toate corpurile legate: suma = pretul, la ban, pentru orice pret', () => {
    const { draft, result } = priced();
    for (const price of [1234.57, 99999.99, 0.05 + 777.77, 5000]) {
      const s = roomSplit(draft, result, rooms, price);
      expect(s.available).toBe(true);
      expect(Math.round(s.rooms.reduce((a, r) => a + r.price, 0) * 100)).toBe(Math.round(price * 100));
      expect(s.rooms.every((r) => r.price > 0)).toBe(true);
    }
  });
  it('un corp nelegat → lipseste (UNLINKED_CABINETS)', () => {
    const { draft, result } = priced({ linkAll: false });
    expect(roomSplit(draft, result, rooms, 1000)).toMatchObject({ available: false, reason: 'UNLINKED_CABINETS', rooms: [] });
  });
  it('o camera a cererii fara nimic → lipseste (ROOM_WITHOUT_PRICE); cerere fara camere → NO_REQUEST_ROOMS', () => {
    const { draft, result } = priced();
    const extra = { id: '33333333-3333-4333-8333-333333333333', roomType: 'HALLWAY' };
    expect(roomSplit(draft, result, [...rooms, extra], 1000).reason).toBe('ROOM_WITHOUT_PRICE');
    expect(roomSplit(draft, result, [], 1000).reason).toBe('NO_REQUEST_ROOMS');
  });
  it('legatura spre o camera care nu e a cererii → lipseste', () => {
    const { draft, result } = priced();
    expect(roomSplit(draft, result, [rooms[0]], 1000).reason).toBe('UNLINKED_CABINETS');
  });
});

describe('descrierea si detaliul: zonele, piesele fara corp, fara costuri si suruburi', () => {
  const { draft, result } = priced();
  const src = { draft, result };

  it('zonele si alegerile patului in cuvinte', () => {
    expect(zonesText({ columns: [{ cells: [{ type: 'DOOR', fill: 'HANGING' }] }, { cells: [{ type: 'DRAWERS', count: 4 }] }] } as never)).toBe('2 coloane: ușă (bară de haine) · 4 sertare');
    expect(furnitureText('mob_pat', { depozitare: 'DRAWERS', tablie: true, baza: 'SOMIERA' })).toBe('sertare de depozitare, tăblie, somieră');
    expect(furnitureText('mob_masa', { forma: 'ROUND', picioare: 1 })).toBe('rotundă, 1 picioare');
  });

  it('descrierea: camerele, dulapul cu cele 3 coloane, patul cu lada, fara suruburi, preturi sau telefon', () => {
    const d = buildDescription(src, includes(result), deliveryDays(result));
    expect(d).toContain('Dormitor');
    expect(d).toContain('Bucătărie');
    expect(d).toContain('Dulap dormitor');
    expect(d).toMatch(/3 coloane: ușă \(bară de haine\) · ușă \(5 polițe\) · ușă \(2 polițe\) \+ 4 sertare/);
    expect(d).toContain('ladă de depozitare cu ridicare');
    expect(d).toContain('Chiuvetă inox');
    expect(d).toContain('Transportul este inclus.');
    expect(d).not.toMatch(/urub/i);
    expect(d).not.toMatch(/\blei\b|RON/);
    expect(d).not.toContain('0722');
    expect(d.length).toBeLessThanOrEqual(5000);
  });

  it('detaliul: aceleasi randuri, pretul de vanzare; fara chei sau sume de cost ale motorului', () => {
    const groups = detailGroups(src);
    const names = groups.flatMap((g) => g.rows.map((r) => r.name));
    expect(names).toContain('Dulap dormitor');
    expect(names.some((n) => /urub/i.test(n))).toBe(false);
    const dulap = groups.flatMap((g) => g.rows).find((r) => r.name === 'Dulap dormitor')!;
    expect(dulap.extra).toMatch(/^3 coloane/);
    const pat = groups.flatMap((g) => g.rows).find((r) => r.name.startsWith('Pat matrimonial'))!;
    expect(pat.extra).toBe('ladă de depozitare cu ridicare, tăblie, bază cu lamele');
    expect(pat.name).not.toContain('0722');
  });

  it('detaliul: linia de suruburi nu apare cu cantitatea ei, dar valoarea ramane („Accesorii de montaj”), deci grupele se aduna la subtotalul produselor', () => {
    const groups = detailGroups(src);
    const acc = groups.flatMap((g) => g.rows).find((r) => r.name === 'Accesorii de montaj')!;
    // valoarea de vanzare a liniei (pretul cu adaosul liniilor extra), nu cantitatea × pretul de achizitie
    expect(acc.qty).toBe('1');
    expect(acc.value).toBeGreaterThan(0);
    expect(groups.flatMap((g) => g.rows).some((r) => /\b200\b/.test(r.qty))).toBe(false);
    const sum = Math.round(groups.reduce((t, g) => t + g.subtotal, 0) * 100) / 100;
    expect(sum).toBeCloseTo(Number(result.produse), 2);
  });

  it('descrierea: liniile extra cu unitatea lor, fara „buc buc”', () => {
    const p = priced({ extra: [{ nume: 'Blat compact', cant: 2, pret: 100, um: 'm²' }, { nume: 'Mâner', cant: 3, pret: 10, um: 'buc' }] });
    const d = buildDescription(p, includes(p.result), null);
    expect(d).toMatch(/Blat compact.* — 2 m²/);
    expect(d).toMatch(/Mâner.* — 3 buc/);
    expect(d).not.toMatch(/buc buc|m² buc/);
  });

  it('pagina detaliului: blocul firmei ca PDF-ul platformei, fara telefon / e-mail; totalul in regimul trimis; fara costuri', () => {
    const base: DetailHtmlInput = {
      ...src,
      company: { name: 'Firmă de probă SRL', cui: 'RO123', regCom: 'J00/1/2026', address: 'Str. Exemplu 1, Oraș' },
      request: { title: 'Dormitor și bucătărie', location: 'Oraș, Județ' },
      project: { number: 'OF-2026-0001', versionNo: 2, day: '2026-12-13' },
      vatMode: 'VAT_INCLUDED',
      vatRatePercent: 21,
      totals: { net: Number(result.net), final: Number(result.final), products: Number(result.produse), discount: 0, installation: 0, transport: Number(result.transport) },
      currency: 'RON',
      price: Number(result.final),
      eurRonRate: 5,
      validityDays: 30,
      drawings: [],
    };
    // doar corpul paginii (CSS-ul are fontul incorporat, in base64)
    const html = detailHtml(base).split('</style>')[1];
    expect(html).toContain('Firmă de probă SRL');
    expect(html).toContain('CUI RO123');
    expect(html).toContain(`data-total="${Number(result.final).toFixed(2)}"`);
    expect(html).not.toMatch(/Tel\.|@/);
    expect(html).not.toMatch(/urub/i);
    // nicio suma de cost a motorului (costul total, materialele) nu apare pe pagina
    const cost = Number(result.cost).toFixed(2).replace('.', ',');
    expect(html).not.toContain(cost);
    const nv = detailHtml({ ...base, vatMode: 'NOT_VAT_PAYER', vatRatePercent: 0, price: Number(result.net) });
    expect(nv).toContain(`data-total="${Number(result.net).toFixed(2)}"`);
    expect(nv).not.toMatch(/TVA \(/);
    const eur = detailHtml({ ...base, currency: 'EUR', price: 123.45 });
    expect(eur).toContain('123,45 EUR');
  });
});

describe('desenele 2D (D-OR-9): sursa front_2d', () => {
  const { draft, result } = priced();
  const src = { draft, result };
  it('o vedere pe camera, cu cotele latimii fiecarui corp si latimea totala', () => {
    const e = elevations(src);
    expect(e.map((x) => x.title)).toEqual(['Dormitor', 'Bucătărie']);
    const svg = elevationSvg(e[0]);
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('>1800<');
    expect(svg).toMatch(/>\d{4} mm</);
    expect(svg).not.toContain('<script');
  });
  it('pe pereti cand toate corpurile camerei au peretele (import / AI), in ordinea de pe perete', () => {
    const d2 = JSON.parse(JSON.stringify(draft)) as { camere: AnyRec[]; corpuri: AnyRec[] };
    d2.corpuri[0].sursa = { cheie: 'x', lot: 'l', parte: 'a', semne: [], pozitie: { perete: 'B', ordine: 0 } };
    d2.corpuri[1].sursa = { cheie: 'y', lot: 'l', parte: 'b', semne: [], pozitie: { perete: 'A', ordine: 0 } };
    const e = elevations({ draft: d2, result });
    expect(e.map((x) => x.title)).toEqual(['Dormitor, peretele B', 'Dormitor, peretele A', 'Bucătărie']);
  });
  it('sursele au id-uri `<kind>:<cheie>`; o sursa necunoscuta nu are randare', async () => {
    const list = front2dSource.list(src);
    expect(list.map((x) => x.id)).toEqual(['front_2d:cam1', 'front_2d:cam2']);
    expect(list[0].previewSvg).toContain('Dormitor');
    expect(SEND_IMAGE_SOURCES.map((s) => s.kind)).toEqual(['front_2d', 'view_3d']);   // OR-7a: cadrele 3D, sursa noua
    expect(sourceOf('3d:cam1')).toBeUndefined();
    const png = jest.fn(async () => Buffer.from('png'));
    const f = await front2dSource.render(src, 'front_2d:cam2', { png });
    expect(f).toMatchObject({ mimeType: 'image/png', filename: 'desen-bucatarie.png' });
    expect(png).toHaveBeenCalledWith(expect.stringContaining('<svg'), 1600, expect.any(Number));
    expect(await front2dSource.render(src, 'front_2d:nu-exista', { png })).toBeNull();
  });
});

describe('desenele 2D: asezarea si legenda (revizie)', () => {
  const box = (w: number, h: number, y0 = 0) => ({ width: w, panels: [{ x: w / 2, y: y0 + h / 2, z: 0, w, h, d: 10, mat: 'front', role: 'DOOR' }] }) as never;
  it('fara cote: coloana inalta ocupa si randul de sus, suspendatele nu se suprapun peste ea', () => {
    const items = [
      { nr: 1, name: 'Baza', layout: box(600, 720, 100), wall: false, xMm: null, mountMm: null },
      { nr: 2, name: 'Suspendat 1', layout: box(600, 720), wall: true, xMm: null, mountMm: null },
      { nr: 3, name: 'Coloana', layout: box(600, 2100), wall: false, xMm: null, mountMm: null },
      { nr: 4, name: 'Suspendat 2', layout: box(800, 720), wall: true, xMm: null, mountMm: null },
    ];
    const p = placeElevation({ key: 'k', title: 'Bucătărie', items });
    expect(p.map((x) => x.x0)).toEqual([0, 0, 600, 1200]);
    const tall = p[2];
    for (const w of p.filter((x) => x.it.wall)) expect(w.x0 >= tall.x0 + 600 || w.x0 + w.it.layout.width <= tall.x0).toBe(true);
  });
  it('fara cote: suspendatele mai late decat baza imping coloana inalta dupa ele', () => {
    const items = [
      { nr: 1, name: 'Baza', layout: box(600, 720, 100), wall: false, xMm: null, mountMm: null },
      { nr: 2, name: 'Suspendat 1', layout: box(900, 720), wall: true, xMm: null, mountMm: null },
      { nr: 3, name: 'Coloana', layout: box(600, 2100), wall: false, xMm: null, mountMm: null },
      { nr: 4, name: 'Suspendat 2', layout: box(600, 720), wall: true, xMm: null, mountMm: null },
    ];
    expect(placeElevation({ key: 'k', title: 'B', items }).map((x) => x.x0)).toEqual([0, 0, 900, 1500]);
  });
  it('legenda: un nume fara spatii mai lung decat randul se rupe fortat, fara caractere pierdute', () => {
    const long = '1. ' + 'X'.repeat(200);
    const lines = legendLines([long], 800);
    expect(lines.length).toBeGreaterThan(2);
    expect(lines.join('').replace(/\s/g, '')).toBe(long.replace(/\s/g, ''));
  });
  it('cu cote: pozitiile din import raman', () => {
    const items = [
      { nr: 1, name: 'Coloana', layout: box(600, 2100), wall: false, xMm: 0, mountMm: null },
      { nr: 2, name: 'Suspendat', layout: box(600, 720), wall: true, xMm: 600, mountMm: 1500 },
    ];
    expect(placeElevation({ key: 'k', title: 'B', items }).map((x) => [x.x0, x.y0])).toEqual([[0, 0], [600, 1500]]);
  });
  it('legenda lunga se rupe pe randuri intre piese, fiecare cat incape in latime', () => {
    const parts = Array.from({ length: 12 }, (_, i) => `${i + 1}. Corp de bucătărie cu sertare ${i + 1}`);
    const lines = legendLines(parts, 800);
    expect(lines.length).toBeGreaterThan(2);
    expect(lines.join(' · ')).toBe(parts.join(' · '));
    const max = Math.floor((800 - 48) / (18 * 0.55));
    for (const l of lines) expect(l.length).toBeLessThanOrEqual(max);
  });
});

describe('desenele 2D: inaltimea corpurilor suspendate (docs/23 §11)', () => {
  const engine = (withConstruction: boolean, construction: AnyRec = {}) => {
    let id = 0;
    const legacy = goldenCatalog();
    const rows = catalogRowsFromLegacy(legacy as never, { newId: () => `00000000-0000-4000-8000-${String(++id).padStart(12, '0')}` });
    return buildEngineCatalog({ supplierItems: [], ...rows, sections: { ...rows.sections, production: { construction } }, rates: ratesFromLegacySettings(legacy.setari as never), recipeSet: 'v2', withConstruction } as never);
  };
  /** cotele la care stau corpurile suspendate in desenul 2D si in vederea 3D ale aceleiasi versiuni */
  const heights = (eng: EngineCatalog, sursa?: AnyRec) => {
    const draft = {
      camere: [{ id: 'k', tip: 'bucatarie', nume: 'Bucătărie' }],
      corpuri: [
        { id: 'jos', cameraId: 'k', tip: 'buc_baza', latime: 600, inaltime: 750, adancime: 530, usi: 1, polite: 1 },
        { id: 'sus', cameraId: 'k', tip: 'buc_suspendat', latime: 600, inaltime: 720, adancime: 320, usi: 1, polite: 1, ...(sursa ? { sursa } : {}) },
      ],
      extra: [], ajustari: {},
    };
    const result = JSON.parse(JSON.stringify(priceOfferV2(draft as never, eng.catalog as never, { today: GOLDEN_TODAY, recipeSet: 'v2', resolved: eng.resolved } as never))) as AnyRec;
    const flat = elevations({ draft, result }).flatMap((e) => placeElevation(e)).find((p) => p.it.wall)!.y0;
    const solid = sceneOf(draft, result)[0].items.find((i) => i.cabinetId === 'sus')!.placement.y;
    return [flat, solid];
  };

  it('fiecare versiune dupa regulile din rezultatul ei: ale firmei sau, inainte de ele, 1450; la fel in 2D si in 3D', () => {
    expect(heights(engine(false))).toEqual([1450, 1450]);
    expect(heights(engine(true))).toEqual([1558, 1558]);
    expect(heights(engine(true, { sizes: { baseH: 720 } }))).toEqual([1528, 1528]);
  });
  it('baia: masca de lavoar, oglinda (si cea cat peretele) si suspendatul stau in acelasi loc in 2D si in 3D', () => {
    const eng = engine(true);
    for (const inaltime of [700, 1999, 2000, 2150]) {
      const corpuri = [
        { id: 'masca', cameraId: 'k', tip: 'bai_masca_suspendata', latime: 800, inaltime: 500, adancime: 460, usi: 2, polite: 0 },
        { id: 'baza', cameraId: 'k', tip: 'buc_baza', latime: 600, inaltime: 750, adancime: 530, usi: 1, polite: 1 },
        { id: 'oglinda', cameraId: 'k', tip: 'bai_oglinda', latime: 500, inaltime, adancime: 150, usi: 1, polite: 2 },
        { id: 'sus', cameraId: 'k', tip: 'buc_suspendat', latime: 600, inaltime: 720, adancime: 320, usi: 1, polite: 1 },
      ];
      const draft = { camere: [{ id: 'k', tip: 'baie', nume: 'Baie' }], corpuri, extra: [], ajustari: {} };
      const result = JSON.parse(JSON.stringify(priceOfferV2(draft as never, eng.catalog as never, { today: GOLDEN_TODAY, recipeSet: 'v2', resolved: eng.resolved } as never))) as AnyRec;
      const flat = elevations({ draft, result }).flatMap((e) => placeElevation(e)).map((p) => [Math.round(p.x0), Math.round(p.y0)]);
      const items = sceneOf(draft, result)[0].items, left = (id: string) => { const i = items.find((it) => it.cabinetId === id)!, c = corpuri.find((x) => x.id === id)!; return [Math.round(i.placement.x - c.latime / 2), Math.round(i.placement.y)]; };
      const solid = corpuri.map((c) => left(c.id)), from = solid[0][0] - flat[0][0];
      expect([inaltime, flat]).toEqual([inaltime, solid.map(([x, y]) => [x - from, y])]);
      expect([inaltime, flat[2][1]]).toEqual([inaltime, Math.max(0, 2000 - inaltime)]);
    }
  });
  it('corpul prea inalt coboara sub tavan si in desenul 2D, cat in 3D-ul versiunii; cuierul de hol sta pe podea in amandoua', () => {
    const eng = engine(true);
    const both = (tip: string, inaltime: number, wallMm?: number, more: AnyRec = {}) => {
      const draft = {
        camere: [{ id: 'k', tip: 'bucatarie', nume: 'Bucătărie', ...(wallMm ? { pereti: [{ id: 'A', x0: 0, z0: 0, x1: 4000, z1: 0, heightMm: wallMm }] } : {}) }],
        corpuri: [
          { id: 'jos1', cameraId: 'k', tip: 'buc_baza', latime: 600, inaltime: 750, adancime: 530, usi: 1, polite: 1 },
          { id: 'jos2', cameraId: 'k', tip: 'buc_baza', latime: 600, inaltime: 750, adancime: 530, usi: 1, polite: 1 },
          { id: 'sus', cameraId: 'k', tip, latime: 400, inaltime, adancime: 320, usi: 1, polite: 1, ...more },
        ],
        extra: [], ajustari: {},
      };
      const result = JSON.parse(JSON.stringify(priceOfferV2(draft as never, eng.catalog as never, { today: GOLDEN_TODAY, recipeSet: 'v2', resolved: eng.resolved } as never))) as AnyRec;
      const frozen = withFrozenPlacements(draft, result) as AnyRec;
      const flat = elevations({ draft: frozen, result }).flatMap((e) => placeElevation(e)).find((p) => p.it.nr === 3)!, solid = sceneOf(frozen, result)[0].items.find((i) => i.cabinetId === 'sus')!.placement;
      const first = sceneOf(frozen, result)[0].items.find((i) => i.cabinetId === 'jos1')!.placement;
      expect([tip, inaltime, Math.round(flat.y0)]).toEqual([tip, inaltime, Math.round(solid.y)]);
      if (!more.amplasare) expect(Math.round(flat.x0)).toBe(Math.round(solid.x - first.x + 100));
      return Math.round(flat.y0);
    };
    expect([720, 1042, 1100, 1900].map((h) => both('buc_suspendat', h))).toEqual([1558, 1558, 1500, 700]);
    expect(both('buc_suspendat', 900, 2400)).toBe(1500);
    expect(both('hol_cuier', 1800)).toBe(0);
    // mutat cu mana in 3D dupa ce cererea avea o inaltime scrisa: ramane unde l-a pus omul
    expect(both('buc_suspendat', 720, undefined, { sursa: { cheie: 'x', pozitie: { perete: 'A', ordine: 1, inaltimeMontajMm: 1500 } }, amplasare: [{ x: 1400, y: 1380, z: 160, rot: 0 }] })).toBe(1380);
  });
  it('inaltimea scrisa de om ramane a lui', () => {
    const sursa = { cheie: 'x', lot: 'l', parte: 'p', semne: [], pozitie: { perete: 'A', ordine: 0, inaltimeMontajMm: 1500 } };
    for (const own of [false, true]) expect([own, heights(engine(own), sursa)]).toEqual([own, [1500, 1500]]);
  });
});

describe('limita descrierii', () => {
  it('textul lung se taie la un rand, cu trimiterea la PDF', () => {
    const t = clampText(Array.from({ length: 500 }, (_, i) => `rand ${i} ${'x'.repeat(20)}`).join('\n'), 5000);
    expect(t.length).toBeLessThanOrEqual(5000);
    expect(t.endsWith('PDF-ul „Detaliu ofertă”)')).toBe(true);
  });
});
