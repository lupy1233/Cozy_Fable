import { describe, expect, it } from 'vitest';
import { MAX_CABINET_COUNT, MAX_ZONE_CELLS, MAX_ZONE_COLUMNS, MAX_ZONE_COUNTS, MAX_ZONE_TOTAL, MAX_CABINET_FRONTS, QUOTING_RECIPES_MAX, QUOTING_RECIPE_LINES_MAX, recipeInputSchema, advancedRulesSchema, catalogImportRowSchema, catalogItemAttributesSchema, catalogSelectionInputSchema, isPastIsoDate, quotingDocumentCreateSchema, QUOTING_DOCUMENT_KINDS, QUOTING_LABEL_ORDERS, QUOTING_PRODUCTION_SECTIONS, quotingDraftSchema, uniqueCabinetIds, cutAtCharBoundary, MAX_DRAFT_CABINETS, MAX_DRAFT_ROOMS } from './quoting.schemas';

// OR-3, reparatiile dupa review: schema-1 (data verificarii pretului) si schema-2 (limitele regulilor)
describe('quoting.schemas', () => {
  const rand = { supplierName: 'Furnizor', supplierCode: 'A1', listPrice: 10, currency: 'RON' };

  it('schema-1: priceCheckedAt = o data calendaristica reala, nu in viitor', () => {
    const now = new Date('2026-12-10T12:00:00Z');
    expect(isPastIsoDate('2026-12-10', now)).toBe(true);
    expect(isPastIsoDate('2026-12-11', now)).toBe(true); // o zi de toleranta (fusul orar)
    // exportul CSV scrie ziua de la Bucuresti (runda 2): la 00:00 ora Romaniei (21:00 UTC vara) ziua lui de maine trece
    expect(isPastIsoDate('2026-07-11', new Date('2026-07-10T21:00:00Z'))).toBe(true);
    expect(isPastIsoDate('2026-12-12', now)).toBe(false);
    expect(isPastIsoDate('2026-13-01', now)).toBe(false);
    expect(isPastIsoDate('2026-02-30', now)).toBe(false);
    expect(isPastIsoDate('10.12.2026', now)).toBe(false);
    expect(catalogImportRowSchema.safeParse({ ...rand, priceCheckedAt: '2026-13-01' }).success).toBe(false);
    expect(catalogImportRowSchema.safeParse({ ...rand, priceCheckedAt: '2099-01-01' }).success).toBe(false);
    expect(catalogImportRowSchema.safeParse({ ...rand, priceCheckedAt: '2026-06-01' }).success).toBe(true);
  });

  it('schema-2: 0 ore pe zi si sertarul sub usi sub 60 mm se refuza (ca adaptorul setarilor vechi)', () => {
    expect(advancedRulesSchema.safeParse({ workshopHoursPerDay: 0 }).success).toBe(false);
    expect(advancedRulesSchema.safeParse({ workshopHoursPerDay: 1 }).success).toBe(true);
    expect(advancedRulesSchema.safeParse({ drawerHeightUnderDoorsMm: 0 }).success).toBe(false);
    expect(advancedRulesSchema.safeParse({ drawerHeightUnderDoorsMm: 60 }).success).toBe(true);
  });
  it('runda 2: moneda langa preturile variantelor, contrablat si preturile firmei pe variante (optionala, doar RON / EUR)', () => {
    expect(catalogItemAttributesSchema.safeParse({ variants: [{ lengthMm: 500, price: 50, currency: 'EUR' }], backsplashPricePerMl: 20, backsplashCurrency: 'RON' }).success).toBe(true);
    expect(catalogItemAttributesSchema.safeParse({ variants: [{ lengthMm: 500, price: 50 }] }).success).toBe(true);
    expect(catalogItemAttributesSchema.safeParse({ variants: [{ lengthMm: 500, price: 50, currency: 'USD' }] }).success).toBe(false);
    expect(catalogSelectionInputSchema.safeParse({ variantPriceOverrides: [{ lengthMm: 500, price: 52, currency: 'EUR' }] }).success).toBe(true);
    expect(catalogSelectionInputSchema.safeParse({ variantPriceOverrides: [{ lengthMm: 500, price: 52, currency: 'GBP' }] }).success).toBe(false);
  });

  it('runda 3 (usi-loop-before-piece-cap): usi / sertare / polite pe corp = intregi 0 … 50', () => {
    const ciorna = (camp: string, v: unknown) => ({ camere: [], corpuri: [{ id: 'K1', tip: 'dor_dulap', latime: 900, inaltime: 2000, adancime: 600, [camp]: v }], extra: [], ajustari: {} });
    expect(MAX_CABINET_COUNT).toBe(50);
    for (const camp of ['usi', 'sertare', 'polite']) {
      for (const ok of [0, 2, 50]) expect(quotingDraftSchema.safeParse(ciorna(camp, ok)).success).toBe(true);
      for (const rau of [51, 1e9, -1, 2.5, '2', null]) expect([camp, rau, quotingDraftSchema.safeParse(ciorna(camp, rau)).success]).toEqual([camp, rau, false]);
    }
    // fara camp: ramane optional
    expect(quotingDraftSchema.safeParse({ camere: [], corpuri: [{ id: 'K1', tip: 'dor_dulap', latime: 900, inaltime: 2000, adancime: 600 }], extra: [], ajustari: {} }).success).toBe(true);
  });

  it('runda 4 (fronts-array-scan-per-front-unit): cel mult 200 de intrari in fronts pe corp; limita retetelor firmei = 100', () => {
    const ciorna = (fronts: unknown) => ({ camere: [], corpuri: [{ id: 'K1', tip: 'dor_dulap', latime: 900, inaltime: 2000, adancime: 600, fronts }], extra: [], ajustari: {} });
    expect([MAX_CABINET_FRONTS, QUOTING_RECIPES_MAX]).toEqual([200, 100]);
    // runda 5: liniile unui cod (MAX_RECIPE_LINES din motor le acopera, test in backend)
    expect(QUOTING_RECIPE_LINES_MAX).toBe(50);
    const reteta = (n: number) => ({ code: 'X.r', appliesTo: 'X', recipeSet: 'v2', lines: Array.from({ length: n }, () => ({ componentRole: 'HINGE', qty: 1, driver: 'CABINET', missingPolicy: 'WARN_EXCLUDE' })) });
    expect(recipeInputSchema.safeParse(reteta(QUOTING_RECIPE_LINES_MAX)).success).toBe(true);
    expect(recipeInputSchema.safeParse(reteta(QUOTING_RECIPE_LINES_MAX + 1)).success).toBe(false);
    expect(quotingDraftSchema.safeParse(ciorna(Array.from({ length: 200 }, () => ({ kind: 'DOOR' })))).success).toBe(true);
    expect(quotingDraftSchema.safeParse(ciorna(Array.from({ length: 201 }, () => ({})))).success).toBe(false);
  });

  it('runda 4 (duplicate-room-id): id-ul camerei e unic in ciorna', () => {
    const ciorna = (ids: string[]) => ({ camere: ids.map((id) => ({ id, tip: 'bucatarie' })), corpuri: [], extra: [], ajustari: {} });
    expect(quotingDraftSchema.safeParse(ciorna(['r1', 'r2', 'r3'])).success).toBe(true);
    const rau = quotingDraftSchema.safeParse(ciorna(['r1', 'r2', 'r1']));
    expect(rau.success).toBe(false);
    expect(rau.error?.issues.map((i) => i.path.join('.'))).toEqual(['camere.2.id']);
  });
});

describe('uniqueCabinetIds (OR-4 runda 2, G5)', () => {
  const corp = (id: string, latime = 600) => ({ id, tip: 'buc_baza', latime, inaltime: 720, adancime: 560 });
  it('fara duplicate: acelasi obiect', () => {
    const d = { corpuri: [corp('a'), corp('b')] };
    expect(uniqueCabinetIds(d)).toBe(d);
  });
  it('duplicatele primesc ~2, ~3, fara sa loveasca un id existent; primul ramane; determinist', () => {
    const d = { corpuri: [corp('a', 1), corp('a', 2), corp('a~2', 3), corp('a', 4)] };
    const out = uniqueCabinetIds(d);
    expect(out.corpuri.map((c) => [c.id, c.latime])).toEqual([['a', 1], ['a~3', 2], ['a~2', 3], ['a~4', 4]]);
    expect(uniqueCabinetIds(d)).toEqual(out);
    expect(uniqueCabinetIds(out)).toBe(out);
  });
  it('id-ul lung se taie la 64 de caractere; rezultatul trece schema', () => {
    const lung = 'x'.repeat(64);
    const out = uniqueCabinetIds({ camere: [], corpuri: [corp(lung), corp(lung)], extra: [], ajustari: {} });
    expect(out.corpuri[1].id).toBe('x'.repeat(62) + '~2');
    expect(quotingDraftSchema.safeParse(out).success).toBe(true);
  });
});

// runda 3 (R3-5): redenumirea nu schimba pretul si nu rupe un caracter
describe('uniqueCabinetIds (runda 3, R3-5)', () => {
  const corp = (id: string, latime = 600, cameraId = 'r1') => ({ id, tip: 'buc_suspendat', cameraId, latime, inaltime: 720, adancime: 320 });
  const room = (id: string, optiuni: Record<string, unknown>) => ({ id, tip: 'bucatarie', nume: id, optiuni });

  it('listele de cornisa / LED care tin id-ul vechi primesc si id-ul nou; restul camerelor raman aceleasi obiecte', () => {
    const r1 = room('r1', { cornisa: true, cornisaMembri: ['k1', 'k9'], bandouLed: true, ledMembri: ['k1'] });
    const r2 = room('r2', { cornisa: true, cornisaMembri: ['k9'] });
    const r3 = room('r3', { cornisa: true });
    const d = { camere: [r1, r2, r3], corpuri: [corp('k1', 600), corp('k1', 800), corp('k1', 900), corp('k9', 500)], extra: [], ajustari: {} };
    const before = JSON.stringify(d);
    const out = uniqueCabinetIds(d);
    expect(out.corpuri.map((c) => c.id)).toEqual(['k1', 'k1~2', 'k1~3', 'k9']);
    expect(out.camere[0].optiuni).toEqual({ cornisa: true, cornisaMembri: ['k1', 'k9', 'k1~2', 'k1~3'], bandouLed: true, ledMembri: ['k1', 'k1~2', 'k1~3'] });
    expect(out.camere[1]).toBe(r2);
    expect(out.camere[2]).toBe(r3);
    // nu modifica ciorna primita; o a doua trecere nu mai schimba nimic
    expect(JSON.stringify(d)).toBe(before);
    expect(uniqueCabinetIds(out)).toBe(out);
    expect(quotingDraftSchema.safeParse(out).success).toBe(true);
  });

  it('fara liste de membri (cornisa pe toate suspendatele): camerele raman aceleasi', () => {
    const camere = [room('r1', { cornisa: true })];
    const out = uniqueCabinetIds({ camere, corpuri: [corp('k1'), corp('k1')], extra: [], ajustari: {} });
    expect(out.camere).toBe(camere);
  });

  it('id cu emoji la capat: taierea nu lasa o jumatate de caracter (Postgres jsonb ar refuza salvarea / inghetarea)', () => {
    const id = 'a'.repeat(61) + '😀';
    expect(id.length).toBe(63);
    const out = uniqueCabinetIds({ camere: [], corpuri: [corp(id), corp(id), corp(id)], extra: [], ajustari: {} });
    const ids = out.corpuri.map((c) => c.id);
    expect(new Set(ids).size).toBe(3);
    for (const x of ids) {
      expect(x.length).toBeLessThanOrEqual(64);
      // o jumatate de pereche (surogat singur) arunca URIError la encodeURIComponent
      expect(() => encodeURIComponent(x)).not.toThrow();
      expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(x)).toBe(false);
    }
    expect(ids[1]).toBe('a'.repeat(61) + '~2');
    expect(quotingDraftSchema.safeParse(out).success).toBe(true);
  });
});

describe('runda 1 2a: taierea textelor si limitele ciornei', () => {
  it('cutAtCharBoundary nu lasa jumatatea unui emoji la capat; restul taie ca slice', () => {
    const name = 'a'.repeat(119) + '😀' + 'b';
    expect(name.slice(0, 120)).toMatch(/[\uD800-\uDBFF]$/);
    expect(cutAtCharBoundary(name, 120)).toBe('a'.repeat(119));
    expect(cutAtCharBoundary(name, 121)).toBe('a'.repeat(119) + '😀');
    expect(cutAtCharBoundary('abc', 2)).toBe('ab');
    expect(cutAtCharBoundary('abc', 0)).toBe('');
  });

  it('limitele exportate sunt cele ale schemei', () => {
    const room = (i: number) => ({ id: 'r' + i, tip: 'bucatarie' });
    const base = { corpuri: [], extra: [], ajustari: {} };
    expect(quotingDraftSchema.safeParse({ ...base, camere: Array.from({ length: MAX_DRAFT_ROOMS }, (_, i) => room(i)) }).success).toBe(true);
    expect(quotingDraftSchema.safeParse({ ...base, camere: Array.from({ length: MAX_DRAFT_ROOMS + 1 }, (_, i) => room(i)) }).success).toBe(false);
    expect(MAX_DRAFT_CABINETS).toBe(1_000);
  });
});

describe('OR-Z: zonele corpului in ciorna (D-OR-31)', () => {
  const ciorna = (zones: unknown) => ({ camere: [], corpuri: [{ id: 'K1', tip: 'dulap', latime: 1800, inaltime: 2400, adancime: 600, zones }], extra: [], ajustari: {} });
  const ok = (zones: unknown) => quotingDraftSchema.safeParse(ciorna(zones)).success;
  const col = (...cells: unknown[]) => ({ cells });

  it('dulapul cu 3 coloane trece; cotele sunt optionale', () => {
    expect(ok({ columns: [col({ type: 'DOOR', fill: 'HANGING' }), { widthMm: 600, ...col({ type: 'DOOR', fill: 'SHELVES', count: 5 }) }, col({ type: 'DOOR', fill: 'SHELVES', count: 2, doorLeaves: 1 }, { type: 'DRAWERS', count: 4, heightMm: 720, frontMaterialId: 'mdf_1' })] })).toBe(true);
    expect(ok({ columns: [col({ type: 'FLAP' }, { type: 'DOOR', joinAbove: true, fill: 'SHOE_RACK', count: 3 })] })).toBe(true);
  });

  it('limitele: coloane, compartimente, numar pe tip, total pe corp', () => {
    expect([MAX_ZONE_COLUMNS, MAX_ZONE_CELLS, MAX_ZONE_TOTAL]).toEqual([10, 10, 50]);
    expect(MAX_ZONE_COUNTS).toEqual({ DRAWERS: 10, SHELVES: 20, HANGING: 3, SHOE_RACK: 10 });
    expect(ok({ columns: Array.from({ length: 10 }, () => col({ type: 'OPEN' })) })).toBe(true);
    expect(ok({ columns: Array.from({ length: 11 }, () => col({ type: 'OPEN' })) })).toBe(false);
    expect(ok({ columns: [col(...Array.from({ length: 11 }, () => ({ type: 'OPEN' })))] })).toBe(false);
    expect(ok({ columns: [col({ type: 'DRAWERS', count: 10 })] })).toBe(true);
    expect(ok({ columns: [col({ type: 'DRAWERS', count: 11 })] })).toBe(false);
    expect(ok({ columns: [col({ type: 'OPEN', fill: 'HANGING', count: 4 })] })).toBe(false);
    expect(ok({ columns: [col({ type: 'OPEN', fill: 'SHELVES', count: 21 })] })).toBe(false);
    // minimul: sertarele, bara si raftul de pantofi au cel putin unul (ca motorul); politele pot fi 0
    expect(ok({ columns: [col({ type: 'OPEN', fill: 'SHELVES', count: 0 })] })).toBe(true);
    expect(ok({ columns: [col({ type: 'OPEN', fill: 'HANGING', count: 0 })] })).toBe(false);
    expect(ok({ columns: [col({ type: 'DOOR', fill: 'SHOE_RACK', count: 0 })] })).toBe(false);
    expect(ok({ columns: [col({ type: 'DRAWERS', count: 0 })] })).toBe(false);
    // 6 coloane × 9 polite = 54 > 50
    expect(ok({ columns: Array.from({ length: 6 }, () => col({ type: 'OPEN', fill: 'SHELVES', count: 9 })) })).toBe(false);
  });

  it('forme gresite: tip necunoscut, camp in plus, coloana fara compartimente, foi 3', () => {
    expect(ok({ columns: [col({ type: 'SHELVES' })] })).toBe(false);
    expect(ok({ columns: [col({ type: 'OPEN', extra: 1 })] })).toBe(false);
    expect(ok({ columns: [{ cells: [] }] })).toBe(false);
    expect(ok({ columns: [] })).toBe(false);
    expect(ok({ columns: [col({ type: 'DOOR', doorLeaves: 3 })] })).toBe(false);
    expect(ok({ columns: [col({ type: 'OPEN', heightMm: -5 })] })).toBe(false);
  });
});

// OR-7a: locurile din camera (scrise la inghetare / de planificator) sunt validate, nu trec orice
describe('OR-7a — amplasare pe corp si pereti pe camera', () => {
  const draft = (cab: Record<string, unknown>, room: Record<string, unknown> = {}) => ({
    camere: [{ id: 'r1', tip: 'bucatarie', ...room }],
    corpuri: [{ id: 'K1', tip: 'buc_baza', latime: 600, inaltime: 742, adancime: 560, cameraId: 'r1', ...cab }],
    extra: [], ajustari: {},
  });
  const ok = (cab: Record<string, unknown>, room?: Record<string, unknown>) => quotingDraftSchema.safeParse(draft(cab, room)).success;
  it('accepta locurile valide', () => {
    expect(ok({ amplasare: [{ x: 300, y: 0, z: 280, rot: 0 }, { x: 280, y: 0, z: 1200, rot: 90, mirror: true }] }, { pereti: [{ id: 'A', x0: 0, z0: 0, x1: 3600, z1: 0, heightMm: 2600 }] })).toBe(true);
  });
  it('refuza rotatiile care nu sunt multipli de 90°, campurile in plus si coordonatele absurde', () => {
    expect(ok({ amplasare: [{ x: 0, y: 0, z: 0, rot: 45 }] })).toBe(false);
    expect(ok({ amplasare: [{ x: 0, y: 0, z: 0, rot: 0, scale: 2 }] })).toBe(false);
    expect(ok({ amplasare: [{ x: 1e9, y: 0, z: 0, rot: 0 }] })).toBe(false);
    expect(ok({}, { pereti: [{ id: 'A', x0: 0, z0: 0, x1: NaN, z1: 0 }] })).toBe(false);
    expect(ok({}, { pereti: Array.from({ length: 13 }, (_, i) => ({ id: `P${i}`, x0: 0, z0: 0, x1: 1, z1: 0 })) })).toBe(false);
  });
});

describe('documentele: ce se poate alege la tiparire (docs/23)', () => {
  const ok = (body: unknown) => quotingDocumentCreateSchema.safeParse(body).success;
  const issues = (body: unknown) => quotingDocumentCreateSchema.safeParse(body).error?.issues.map((i) => i.path.join('.')) ?? [];

  it('fara optiuni, cererea ramane ca inainte, la orice fel de document', () => {
    for (const kind of QUOTING_DOCUMENT_KINDS) {
      expect(quotingDocumentCreateSchema.parse({ kind })).toEqual({ kind });
      expect(ok({ kind, options: {} })).toBe(true);
    }
    expect([ok({}), ok({ kind: 'altceva' }), ok({ kind: 'labels_pdf', altceva: 1 })]).toEqual([false, false, false]);
  });

  it('etichetele: ordinea si ce scrie pe ele; fisele: partile, fiecare o data', () => {
    for (const order of QUOTING_LABEL_ORDERS) {
      const body = { kind: 'production_labels_pdf' as const, options: { labels: { order, cutSize: true, barcodeOnAll: false } } };
      expect(quotingDocumentCreateSchema.parse(body)).toEqual(body);
    }
    expect(ok({ kind: 'production_labels_pdf', options: { labels: {} } })).toBe(true);
    expect(ok({ kind: 'production_sheets_pdf', options: { sheets: [...QUOTING_PRODUCTION_SECTIONS] } })).toBe(true);
    expect(ok({ kind: 'production_sheets_pdf', options: { sheets: ['SAW'] } })).toBe(true);
    expect(issues({ kind: 'production_labels_pdf', options: { labels: { order: 'saw' } } })).toEqual(['options.labels.order']);
    expect(issues({ kind: 'production_labels_pdf', options: { labels: { cutSize: 'da' } } })).toEqual(['options.labels.cutSize']);
    expect(issues({ kind: 'production_labels_pdf', options: { labels: { marime: 1 } } })).toEqual(['options.labels']);
    expect(issues({ kind: 'production_sheets_pdf', options: { sheets: ['EDGE'] } })).toEqual(['options.sheets.0']);
    for (const sheets of [[], ['SAW', 'SAW'], ['SUMMARY', 'SAW', 'CABINETS', 'DRILLING', 'SAW']]) expect(issues({ kind: 'production_sheets_pdf', options: { sheets } })[0], sheets.join()).toBe('options.sheets');
    expect(issues({ kind: 'production_sheets_pdf', options: { altceva: true } })).toEqual(['options']);
  });

  it('o optiune ceruta la alt fel de document se refuza, nu se trece cu vederea', () => {
    for (const kind of QUOTING_DOCUMENT_KINDS) {
      expect(issues({ kind, options: { labels: { order: 'SAW' } } }), kind).toEqual(kind === 'production_labels_pdf' ? [] : ['options.labels']);
      expect(issues({ kind, options: { sheets: ['SAW'] } }), kind).toEqual(kind === 'production_sheets_pdf' ? [] : ['options.sheets']);
    }
  });
});
