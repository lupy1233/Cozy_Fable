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
  it('randul fiecarui corp e cel din 3D: un suspendat coborat sub tavan nu impinge corpurile, iar cuierul ramane peste bancheta lui', () => {
    const eng = engine(true);
    const views = (corpuri: AnyRec[], wallMm?: number) => {
      const draft = { camere: [{ id: 'k', tip: 'hol', nume: 'Hol', ...(wallMm ? { pereti: [{ id: 'A', x0: 0, z0: 0, x1: 6000, z1: 0, heightMm: wallMm }] } : {}) }], corpuri: corpuri.map((c, i) => ({ id: `c${i}`, cameraId: 'k', polite: 1, ...c })), extra: [], ajustari: {} };
      const result = JSON.parse(JSON.stringify(priceOfferV2(draft as never, eng.catalog as never, { today: GOLDEN_TODAY, recipeSet: 'v2', resolved: eng.resolved } as never))) as AnyRec;
      const frozen = withFrozenPlacements(draft, result) as AnyRec, [view] = elevations({ draft: frozen, result }), items = sceneOf(frozen, result)[0].items;
      const solid = draft.corpuri.map((c) => { const p = items.find((i) => i.cabinetId === c.id)!.placement; return [Math.round(p.x - Number((c as AnyRec).latime) / 2), Math.round(p.y)]; });
      return { flat: placeElevation(view).map((p) => [Math.round(p.x0), Math.round(p.y0)]), solid: solid.map(([x, y]) => [x - solid[0][0], y]), svg: elevationSvg(view) };
    };
    const base = { tip: 'buc_baza', latime: 800, inaltime: 750, adancime: 530, usi: 2 }, hung = (inaltime: number) => ({ tip: 'buc_suspendat', latime: 800, inaltime, adancime: 320, usi: 2 });
    const chest = views([{ tip: 'dor_comoda', latime: 800, inaltime: 1200, adancime: 450, sertare: 4, usi: 0 }, base, hung(720), hung(1042)], 2300);
    expect(chest.flat).toEqual([[0, 0], [800, 0], [0, 1558], [800, 1258]]);
    expect(chest.svg).toContain('1600 mm');
    for (const wall of [undefined, 2300, 2760]) for (const stand of [750, 1200, 1500]) for (const up of [720, 1042, 1900]) {
      for (const tall of [{ tip: 'buc_coloana', latime: 600, inaltime: 2100, adancime: 560, usi: 2 }, { tip: 'buc_front_frigider', latime: 597, inaltime: 1777, adancime: 18, usi: 2 }, { tip: 'panou_capat', latime: 18, inaltime: 2200, adancime: 580 }]) {
        const v = views([{ ...base, inaltime: stand }, tall, base, hung(720), hung(up)], wall);
        expect([wall, stand, up, tall.tip, v.flat]).toEqual([wall, stand, up, tall.tip, v.solid]);
      }
    }
  });
  type Turn = 0 | 90 | 180 | 270;
  const at = (x: number, y: number, z: number, rot: Turn = 0) => ({ x, y, z, rot });
  // aceeasi asezare, intoarsa pe fiecare perete
  const turn = (p: ReturnType<typeof at>, rot: Turn) => { const [c, s] = { 0: [1, 0], 90: [0, 1], 180: [-1, 0], 270: [0, -1] }[rot]; return { x: 3000 + p.x * c + p.z * s, y: p.y, z: 3000 - p.x * s + p.z * c, rot }; };
  const draw = (corpuri: AnyRec[], rot?: Turn) => {
    const eng = engine(true);
    const draft = { camere: [{ id: 'k', tip: 'hol', nume: 'Hol' }], corpuri: corpuri.map((c, i) => ({ id: `c${i}`, cameraId: 'k', ...c, amplasare: (c.amplasare as ReturnType<typeof at>[]).map((p) => (rot === undefined ? p : turn(p, rot))) })), extra: [], ajustari: {} };
    const result = JSON.parse(JSON.stringify(priceOfferV2(draft as never, eng.catalog as never, { today: GOLDEN_TODAY, recipeSet: 'v2', resolved: eng.resolved } as never))) as AnyRec, all = elevations({ draft, result }), [view] = all;
    const placed = placeElevation(view), svg = elevationSvg(view);
    // cotele de latime scrise peste o piesa (nu s-ar mai citi)
    const covered = [...svg.matchAll(/<text x="([-\d.]+)" y="([-\d.]+)" font-size="[\d.]+" text-anchor="middle" fill="#111827">(\d+)<\/text>/g)]
      .filter(([, x, y]) => placed.some((p) => Number(x) > p.x0 && Number(x) < p.x0 + p.it.layout.width && -Number(y) > p.y0 && -Number(y) < p.y0 + p.it.layout.height)).map((x) => x[3]);
    return { views: all.length, flat: placed.map((p) => [p.it.nr, Math.round(p.x0), Math.round(p.y0)]), total: [...svg.matchAll(/>(\d+) mm<\/text>/g)].map((x) => Number(x[1])), svg, covered };
  };
  it('ce sta in 3D peste sau in alta piesa ramane acolo si in desen, pe orice perete: cuierul cu oglinda, casetiera din birou, doua lavoare, al doilea rand de suspendate', () => {
    const client = { sursa: { cheie: 'room:1' } };
    const cases: [string, AnyRec[], number[][], number[]][] = [
      ['cuierul', [
        { tip: 'hol_pantofar', latime: 1400, inaltime: 370, adancime: 400, usi: 0, polite: 1, amplasare: [at(700, 0, 200)] },
        { tip: 'hol_cuier', latime: 952, inaltime: 1550, adancime: 18, polite: 4, amplasare: [at(476, 450, 9)] },
        { tip: 'mob_oglinda', latime: 448, inaltime: 1410, adancime: 25, piesa: { rama: true }, amplasare: [at(1176, 520, 12.5)] },
      ], [[1, 0, 0], [2, 0, 450], [3, 952, 520]], [1400, 2000]],
      ['biroul', [
        { tip: 'bir_birou', latime: 1600, inaltime: 750, adancime: 600, ...client, amplasare: [at(800, 0, 300)] },
        { tip: 'bir_corp_sertare', latime: 420, inaltime: 712, adancime: 560, sertare: 3, ...client, optiuni: { soclu: 'fara' }, amplasare: [at(1372, 20, 300)] },
      ], [[1, 0, 0], [2, 1162, 20]], [1600, 750]],
      ['lavoarele', [
        { tip: 'bai_masca_suspendata', latime: 1400, inaltime: 510, adancime: 480, sertare: 4, usi: 0, ...client, amplasare: [at(700, 200, 240)] },
        { tip: 'prod_lavoar', latime: 700, inaltime: 150, adancime: 480, cantitate: 2, ...client, amplasare: [at(350, 710, 240), at(1050, 710, 240)] },
      ], [[1, 0, 200], [2, 0, 710], [2, 700, 710]], [1400, 860]],
      ['al doilea rand', [
        ...[0, 600].map((x) => ({ tip: 'buc_baza', latime: 600, inaltime: 750, adancime: 530, usi: 1, polite: 1, amplasare: [at(x + 300, 0, 265)] })),
        ...[0, 600].map((x) => ({ tip: 'buc_suspendat', latime: 600, inaltime: 720, adancime: 320, usi: 1, polite: 1, amplasare: [at(x + 300, 1400, 160)] })),
        { tip: 'buc_suspendat', latime: 1200, inaltime: 360, adancime: 320, usi: 2, polite: 0, amplasare: [at(600, 2120, 160)] },
      ], [[1, 0, 0], [2, 600, 0], [3, 0, 1400], [4, 600, 1400], [5, 0, 2120]], [1200, 2480]],
    ];
    for (const [name, corpuri, flat, total] of cases) for (const rot of [0, 90, 180, 270] as const) {
      const v = draw(corpuri, rot);
      expect([name, rot, v.flat, v.total, v.covered]).toEqual([name, rot, flat, total, []]);
      // fiecare corp isi are latimea scrisa, si cel pe care sta altul
      for (const c of corpuri) expect([name, c.tip, v.svg.includes(`>${String(c.latime)}</text>`)]).toEqual([name, c.tip, true]);
    }
  });
  it('peretii vin unul dupa altul, fiecare in ordinea din 3D, privit din camera; bucatile la fel sunt toate acolo', () => {
    const baza = (latime: number, amplasare: unknown[], more: AnyRec = {}) => ({ tip: 'buc_baza', latime, inaltime: 750, adancime: 530, usi: 1, polite: 1, amplasare, cantitate: amplasare.length, ...more });
    const sus = (latime: number, amplasare: unknown[], more: AnyRec = {}) => ({ tip: 'buc_suspendat', latime, inaltime: 720, adancime: 320, usi: 1, polite: 1, amplasare, cantitate: amplasare.length, ...more });
    const cerut = (perete: string, ordine: number, cotaMm: number) => ({ sursa: { cheie: `ai:${perete}:${ordine}`, pozitie: { perete, ordine, cotaMm } } });
    const cases: [string, AnyRec[], number[][], number][] = [
      // bucataria in L a clientului (cote scrise pe fiecare perete), la care firma pune un suspendat al ei: fara cota si fara perete
      ['in L, cu un corp al firmei', [
        baza(600, [at(300, 0, 265)], cerut('A', 0, 0)), baza(600, [at(900, 0, 265)], cerut('A', 1, 600)),
        baza(600, [at(2735, 0, 900, 270)], cerut('B', 0, 600)), sus(600, [at(300, 1400, 160)]),
      ], [[1, 0, 0], [2, 600, 0], [3, 1200, 0], [4, 0, 1400]], 1800],
      // al doilea corp din lista a fost mutat la capat, cu suspendatul lui
      ['mutat la capat', [
        baza(800, [at(400, 0, 265)]), baza(400, [at(1800, 0, 265)]), sus(400, [at(1800, 1400, 160)]), baza(800, [at(1200, 0, 265)]),
      ], [[1, 0, 0], [2, 1600, 0], [3, 1600, 1400], [4, 800, 0]], 2000],
      // peretele din stanga se citeste din camera: ce e departe de colt vine primul
      ['peretele din stanga', [
        baza(600, [at(265, 0, 900, 90)]), baza(500, [at(265, 0, 1450, 90)]), sus(1100, [at(160, 1400, 1150, 90)]),
      ], [[1, 500, 0], [2, 0, 0], [3, 0, 1400]], 1100],
      ['bucati la fel', [
        baza(600, [at(300, 0, 265), at(900, 0, 265)]), baza(600, [at(1500, 0, 265)]), sus(900, [at(450, 1400, 160), at(1350, 1400, 160)]),
      ], [[1, 0, 0], [1, 600, 0], [2, 1200, 0], [3, 0, 1400], [3, 900, 1400]], 1800],
      // umplerea de 100 si laturile vazute tin si ele loc: corpul urmator vine dupa ele, iar suspendatele raman deasupra bazelor lor
      ['umplere si laturi vazute', [
        baza(600, [at(300, 0, 265)], { optiuni: { umplereDr: 100 } }), baza(800, [at(1100, 0, 265)]),
        sus(600, [at(300, 1400, 160)], { optiuni: { lateralaVazutaDr: true } }), sus(600, [at(1200, 1400, 160)], { optiuni: { lateralaVazutaSt: true } }),
      ], [[1, 0, 0], [2, 700, 0], [3, 0, 1400], [4, 882, 1400]], 1500],
      // insula din fata randului, intoarsa invers, si o masa in fata corpurilor: langa ele, nu peste ele
      ['insula si masa', [
        baza(600, [at(300, 0, 265)]), baza(600, [at(300, 0, 2000, 180)]), baza(900, [at(450, 0, 900)]),
      ], [[1, 0, 0], [2, 600, 0], [3, 1200, 0]], 2100],
    ];
    for (const [name, corpuri, flat, total] of cases) {
      const v = draw(corpuri);
      expect([name, v.views, v.flat, v.total[0], v.covered]).toEqual([name, 1, flat, total, []]);
    }
    // peste 40 de bucati intr-o vedere, fiecare corp se deseneaza o data, tot la inaltimea lui, iar masca de lavoar intre corpurile de jos
    const many = [baza(300, Array.from({ length: 41 }, (_, i) => at(150 + 300 * i, 0, 265))), sus(600, [at(9000, 1380, 160)]), { tip: 'bai_masca_suspendata', latime: 800, inaltime: 510, adancime: 460, usi: 2, polite: 0, amplasare: [at(12700, 200, 230)] }, baza(600, [at(13400, 0, 265)])];
    expect(draw(many).flat).toEqual([[1, 0, 0], [2, 0, 1380], [3, 300, 200], [4, 1100, 0]]);
  });
  it('coltul din stanga e intors ca in 3D: usile spre camera, partea ascunsa la perete', () => {
    const colt = (mirror: boolean) => draw([{ tip: 'buc_colt', latime: 1000, latime2: 900, inaltime: 750, adancime: 530, usi: 2, polite: 1, amplasare: [{ ...at(500, 0, 265), ...(mirror ? { mirror: true } : {}) }] }]).svg;
    const plates = (svg: string) => [...svg.matchAll(/<rect x="([-\d.]+)" y="([-\d.]+)" width="([\d.]+)" height="([\d.]+)" fill="(#[0-9a-f]+)"/g)].slice(1).map((m) => m.slice(1).map((v, i) => (i < 4 ? Number(v) : v)));
    const right = plates(colt(false)) as [number, number, number, number, string][], left = plates(colt(true)), width = Math.max(...right.map(([x, , w]) => x + w));
    const turned = (list: unknown[]) => list.map((p) => JSON.stringify(p)).sort();
    expect(right.length).toBeGreaterThan(3);
    expect(turned(left)).toEqual(turned(right.map(([x, y, w, h, c]) => [Math.round((width - x - w) * 10) / 10, y, w, h, c])));
    expect(turned(left)).not.toEqual(turned(right));
  });
  it('un corp mutat pe alt perete nu mai apare sub titlul peretelui vechi: camera are atunci un singur desen', () => {
    const corp = (perete: string, ordine: number, place: unknown) => ({ tip: 'buc_baza', latime: 600, inaltime: 750, adancime: 530, usi: 1, polite: 1, amplasare: [place], sursa: { cheie: `ai:${perete}:${ordine}`, pozitie: { perete, ordine } } });
    const inL = (last: unknown) => draw([corp('A', 0, at(300, 0, 265)), corp('A', 1, at(900, 0, 265)), corp('B', 0, at(2735, 0, 900, 270)), corp('B', 1, last)]);
    expect(inL(at(2735, 0, 1500, 270)).views).toBe(2);
    expect(inL(at(1500, 0, 265))).toMatchObject({ views: 1, flat: [[1, 0, 0], [2, 600, 0], [3, 1800, 0], [4, 1200, 0]] });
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
