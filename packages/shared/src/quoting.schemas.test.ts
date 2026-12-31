import { describe, expect, it } from 'vitest';
import { MAX_CABINET_COUNT, MAX_ZONE_CELLS, MAX_ZONE_COLUMNS, MAX_ZONE_COUNTS, MAX_ZONE_TOTAL, MAX_CABINET_FRONTS, QUOTING_RECIPES_MAX, QUOTING_RECIPE_LINES_MAX, recipeInputSchema, advancedRulesSchema, catalogImportRowSchema, catalogItemAttributesSchema, catalogSelectionInputSchema, isPastIsoDate, quotingDocumentCreateSchema, QUOTING_DOCUMENT_KINDS, QUOTING_LABEL_ORDERS, QUOTING_PRODUCTION_SECTIONS, quotingDraftSchema, uniqueCabinetIds, cutAtCharBoundary, MAX_DRAFT_CABINETS, MAX_DRAFT_ROOMS } from './quoting.schemas';

import { jsonBytes, productionRulesSchema, QUOTING_LATER_QUESTIONS_MAX, QUOTING_PRODUCTION_RULES_MAX_BYTES, quotingRuleAnswersSchema, quotingRuleSectionsSchema } from './quoting.schemas';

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

describe('cum se face latura la vedere la un corp (docs/23 §11)', () => {
  it('alegerea corpului ramane in ciorna, langa celelalte optiuni; fara ea, corpul urmeaza regula firmei', () => {
    for (const vazutaCa of ['', 'masca', 'laterala', undefined]) {
      const optiuni = { lateralaVazutaSt: true, imbinare: '', ...(vazutaCa === undefined ? {} : { vazutaCa }) };
      const corpuri = [{ id: 'a', tip: 'buc_baza', latime: 600, inaltime: 750, adancime: 530, usi: 1, sertare: 0, polite: 1, optiuni }];
      expect(quotingDraftSchema.parse({ camere: [], corpuri }).corpuri).toEqual(corpuri);
    }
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

// limitele si optiunile, camp cu camp, se compara cu motorul in backend (production-rules.spec.ts); aici forma si marginile sectiunii
describe('raspunsurile firmei: constructia, lista, masina si intrebarile sarite (docs/23 §11)', () => {
  type Issues = { path: (string | number)[]; message: string }[];
  const problems = (schema: { safeParse(x: unknown): { error?: { issues: Issues } } }, body: unknown) => schema.safeParse(body).error?.issues.map((i) => i.path.join('.')) ?? [];
  const issues = (body: unknown) => problems(productionRulesSchema, body);

  it('raspunsuri din fiecare grupa trec neschimbate; ce e gresit se refuza cu drumul lui', () => {
    const body = {
      joinery: { grid: 'EVEN', boxJoint: 'MINIFIX', seen: 'CUP25', fixedShelf: 'RAFIX20' },
      runners: { depthMm: 1 },
      hand: { countersinkMm: null, backScrewStepMm: null, wallFixFromMm: null, worktopFromBelow: null },
      construction: {
        carcass: { bottom: 'BETWEEN_SIDES', sinkBack: true },
        shelves: { maxSpanKitchenMm: 700, maxSpanBooksMm: 600, fixedColumn: 2, fixedTall: 4 },
        fronts: { gapMm: 4, maxDoorWidthMm: 700, maxDoorHeightMm: 2700 },
        hinges: { byHeight: [{ maxHeightMm: 900, hinges: 2 }, { maxHeightMm: null, hinges: 3 }] },
        drawers: { box: 'METAL', lengthsMm: [500, 450], maxWidthMm: 1000 },
        bands: { thinMm: 0.4, side: 'FRONT' },
        sizes: { dressingD: 550 },
      },
      lists: { format: 'STANDARD', codes: { SIDE_LEFT: 'L_ST1', DOOR_RIGHT: 'PL_DR 59D' }, bandThin: '22/1-A.B_C' },
      machine: { dialect: 'WEEKE', onePass: false, drills: [4.5, 5, 35] },
      later: ['band-thin', 'runner', 'runners.depthMm'],
    };
    expect(productionRulesSchema.parse(body)).toEqual(body);
    const wrong: [unknown, string[]][] = [
      [{ construction: { fronts: { gapMm: 0.5 } } }, ['construction.fronts.gapMm']],
      [{ construction: { fronts: { gapMm: null } } }, ['construction.fronts.gapMm']],
      [{ construction: { fronts: { gapMm: '4' } } }, ['construction.fronts.gapMm']],
      [{ construction: { fronts: { gap: 4 } } }, ['construction.fronts']],
      [{ construction: { altceva: {} } }, ['construction']],
      [{ construction: { shelves: { fixedColumn: 2.5, fixedTall: 5 } } }, ['construction.shelves.fixedColumn', 'construction.shelves.fixedTall']],
      // la coloana, doua polite fixe sunt mereu ale aparatului
      [{ construction: { shelves: { fixedColumn: 1 } } }, ['construction.shelves.fixedColumn']],
      // o bucata de plinta mai scurta decat un retur obisnuit
      [{ construction: { plinth: { maxWoodMm: 999, maxPlainMm: 500 } } }, ['construction.plinth.maxWoodMm', 'construction.plinth.maxPlainMm']],
      // ce nu incape intr-o placa de 18 mm nu se poate scrie
      [{ legs: { depthMm: 14 }, runners: { depthMm: 16 }, joinery: { rafixDepthMm: 16, seenOffsetMm: 7, confirmatEdgeDepthMm: 32 } }, ['joinery.confirmatEdgeDepthMm', 'joinery.seenOffsetMm', 'joinery.rafixDepthMm', 'runners.depthMm', 'legs.depthMm']],
      // unde feroneria nu s-ar mai putea monta: surubul in afara locasului, polita care nu coboara pe bolt
      [{ joinery: { seenOffsetMm: 10.5, rafixDistanceMm: 9.7 } }, ['joinery.seenOffsetMm', 'joinery.rafixDistanceMm']],
      [{ construction: { carcass: { bottom: 'ALTCEVA', sinkBack: 'da' } } }, ['construction.carcass.bottom', 'construction.carcass.sinkBack']],
      [{ construction: { hinges: { byHeight: [] } } }, ['construction.hinges.byHeight']],
      [{ construction: { hinges: { byHeight: [{ maxHeightMm: 900, hinges: 2.5 }] } } }, ['construction.hinges.byHeight.0.hinges']],
      [{ construction: { drawers: { lengthsMm: [] } } }, ['construction.drawers.lengthsMm']],
      [{ lists: { codes: { ALTA_PIESA: 'X' } } }, ['lists.codes']],
      [{ machine: { drills: Array(25).fill(5) } }, ['machine.drills']],
      [{ joinery: { seen: null } }, ['joinery.seen']],
      // se deduc: asezarea imbinarilor din grila, gaurirea dintr-o trecere din regulile masinii, ce nu a spus firma despre masina ei
      [{ construction: { joints: { layout: 'EVEN' } } }, ['construction.joints']],
      // prinderile si pasul suruburilor spatelui le pune motorul din raspunsurile de gaurire (constructionOfSections)
      ...Object.entries({ system: 'AUTO', dowels: 'NONE', seen: 'SAME', fixedShelf: 'SAME', boxJoint: 'NONE' }).map(([key, value]): [unknown, string[]] => [{ construction: { joints: { [key]: value } } }, ['construction.joints']]),
      [{ construction: { carcass: { backScrewStepMm: 100 } } }, ['construction.carcass']],
      [{ files: { onePass: true } }, ['files']],
      // cum sta placa pe masa nu se mai intreaba: programul o vede mereu dinspre interior (docs/23 §11)
      [{ machine: { insideDown: true } }, ['machine']],
      [{ machine: { assumed: [] } }, ['machine']],
      [{ hand: { worktopFromBelow: false } }, ['hand.worktopFromBelow']],
    ];
    for (const [value, at] of wrong) expect(issues(value), JSON.stringify(value)).toEqual(at);
  });

  it('codurile: litere mari, cifre si semnele lor; fara diacritice, litere din alt alfabet sau rand nou; spatiul, doar intre cuvintele unei piese', () => {
    const part = (code: string) => issues({ lists: { codes: { OTHER: code } } }).length === 0;
    const band = (code: string) => issues({ lists: { bandThin: code } }).length === 0;
    expect(['A', 'PL_ST', 'PL_DR 59D', 'A B C', `A${'9'.repeat(23)}`, `A ${'9'.repeat(22)}`].map(part)).toEqual([true, true, true, true, true, true]);
    expect(['22/1_PREF1', '0.4-ALB', 'A'].map(band)).toEqual([true, true, true]);
    // „ПЛ” si „А1” sunt scrise cu litere chirilice
    const never = ['', ' ', ' PL', 'PL ', 'PL  ST', 'PL\u00a0ST', 'PL\tST', 'ПЛ', 'А1', 'PLĂ', 'pl_st', 'PL\u200bST', 'PL_ST\n', '=1+1', 'A;B', 'A"B', `A${'9'.repeat(24)}`, `A ${'9'.repeat(23)}`];
    for (const bad of never) expect([bad, part(bad), band(bad)]).toEqual([bad, false, false]);
    // in codul piesei nici semnele cantului, nici cifra la inceput: numele programului incepe cu el
    expect(['1A', 'A/B', 'A-B', 'A.B'].map(part)).toEqual([false, false, false, false]);
    expect(['/A', '.A', '-A', '_A', 'A B'].map(band)).toEqual([false, false, false, false, false]);
  });

  it('intrebarile sarite: id-uri scurte, cel mult 120; una necunoscuta azi trece', () => {
    const later = (list: unknown) => issues({ later: list });
    const ids = Array.from({ length: QUOTING_LATER_QUESTIONS_MAX }, (_, i) => `intrebarea-${i}`);
    expect([QUOTING_LATER_QUESTIONS_MAX, later(ids), later([...ids, 'inca-una']), later([])]).toEqual([120, [], ['later'], []]);
    for (const bad of ['', 'a', 'A-b', '1a', '-ab', 'a b', 'ață', 'a_b', `a${'b'.repeat(61)}`, 7, null]) expect([bad, later([bad])]).toEqual([bad, ['later.0']]);
    expect(later('band-thin')).toEqual(['later']);
  });

  it('marimea sectiunii: peste 64 KB se refuza inainte sa se citeasca vreun camp; toate raspunsurile, cat se poate de lungi, incap', () => {
    const section = quotingRuleSectionsSchema.shape.production;
    // un text de `bytes` octeti cu tot cu {"later":""}
    const sized = (bytes: number, letter = 'a') => ({ later: letter.repeat((bytes - '{"later":""}'.length) / new TextEncoder().encode(letter).length) });
    const messages = (body: unknown) => section.safeParse(body).error?.issues.map((i) => i.message) ?? [];
    const limit = QUOTING_PRODUCTION_RULES_MAX_BYTES;
    expect(limit).toBe(65_536);
    const [tooBig] = messages(sized(limit + 1));
    expect(tooBig).toContain(String(limit));
    // la limita vorbeste campul, peste ea doar marimea; se numara octeti, nu litere
    expect(messages(sized(limit))).toEqual(['Expected array, received string']);
    expect(messages(sized(limit + 2, 'ă'))).toEqual([tooBig]);
    expect(messages({ later: Array(300_000).fill('') })).toEqual([tooBig]);
    expect(problems(quotingRuleAnswersSchema, { production: sized(limit + 1) })).toEqual(['production']);

    interface ZodLike { _def: { typeName: string; maxLength?: { value: number } }; shape: Record<string, ZodLike>; element: ZodLike; options: string[]; minValue: number; maxValue: number; isInt: boolean; unwrap(): ZodLike; safeParse(x: unknown): { success: boolean } }
    const longest = (t: ZodLike): unknown => {
      switch (t._def.typeName) {
        case 'ZodOptional': case 'ZodNullable': return longest(t.unwrap());
        case 'ZodObject': return Object.fromEntries(Object.entries(t.shape).map(([k, v]) => [k, longest(v)]));
        case 'ZodArray': return Array.from({ length: t._def.maxLength!.value }, () => longest(t.element));
        case 'ZodEnum': return [...t.options].sort((a, b) => b.length - a.length)[0];
        case 'ZodNumber': return t.isInt ? t.maxValue : t.minValue + (t.maxValue - t.minValue) / 3;
        case 'ZodString': return ['A'.repeat(24), `a${'b'.repeat(60)}`].find((s) => t.safeParse(s).success);
        case 'ZodBoolean': return false;
        case 'ZodLiteral': return true;
        default: throw new Error(t._def.typeName);
      }
    };
    const full = longest(productionRulesSchema as unknown as ZodLike);
    expect(section.parse(full)).toEqual(full);
    expect(JSON.stringify(full).length).toBeLessThan(limit / 2);
  });

  it('mii de liste una in alta: incap in 64 KB, dar masurarea lor umple stiva; se refuza, nu arunca (altfel serverul ar raspunde 500)', () => {
    const deep = JSON.parse('['.repeat(30_000) + ']'.repeat(30_000)) as unknown;
    for (const production of [deep, { construction: { fronts: deep } }]) {
      expect(quotingRuleSectionsSchema.shape.production.safeParse(production).success).toBe(false);
      expect(quotingRuleAnswersSchema.safeParse({ production }).success).toBe(false);
    }
  });

  it('jsonBytes: octetii textului JSON; peste 100 de niveluri = oricat de mult, si la adancimi care inca se pot scrie ca text', () => {
    expect([undefined, null, 'ă', { a: [1, 'b'] }].map(jsonBytes)).toEqual([0, 4, 4, 13]);
    const nested = (levels: number, [open, close]: [string, string]) => JSON.parse(open.repeat(levels) + '1' + close.repeat(levels)) as unknown;
    for (const pair of [['[', ']'], ['{"a":', '}']] as [string, string][]) {
      expect(jsonBytes(nested(100, pair))).toBe(100 * (pair[0].length + pair[1].length) + 1);
      for (const levels of [101, 1_500, 100_000]) expect([levels, jsonBytes({ corpuri: [nested(levels, pair)] })]).toEqual([levels, Infinity]);
    }
  });

  it('PATCH: corp strict; `unset` primeste doar cai de reguli adevarate, cu grupa lor', () => {
    const body = { production: { construction: { fronts: { gapMm: 4 } } }, unset: ['hand.countersinkMm'], later: ['band-thin'] };
    expect(quotingRuleAnswersSchema.parse(body)).toEqual(body);
    expect(quotingRuleAnswersSchema.parse({ production: {} })).toEqual({ production: {} });
    expect(problems(quotingRuleAnswersSchema, {})).toEqual(['production']);
    expect(problems(quotingRuleAnswersSchema, { production: {}, altceva: 1 })).toEqual(['']);
    expect(problems(quotingRuleAnswersSchema, { production: { construction: { fronts: { gapMm: 99 } } } })).toEqual(['production.construction.fronts.gapMm']);
    const unset = (path: unknown) => problems(quotingRuleAnswersSchema, { production: {}, unset: [path] }).length === 0;
    for (const path of ['joinery.grid', 'hand.worktopFromBelow', 'construction.fronts.gapMm', 'construction.hinges.byHeight', 'construction.drawers.box', 'construction.fronts', 'lists.codes', 'lists.codes.SIDE_LEFT', 'machine.drills']) expect([path, unset(path)]).toEqual([path, true]);
    for (const path of [
      '', '.', 'construction', 'later', 'hand', 'hand.', '.hand', 'hand.altceva', 'altceva.gapMm', 'fronts.gapMm', 'simple.vatRate',
      'construction.fronts.gapMm.x', 'construction.hinges.byHeight.0', 'construction.joints.layout', 'files.onePass', 'lists.codes.ALTA', 'later.0',
      '__proto__.x', 'constructor.name', 'hand.__proto__', 'hand.toString', 'construction.constructor.name', 3, null,
    ]) expect([path, unset(path)]).toEqual([path, false]);
  });
});
