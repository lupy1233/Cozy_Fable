/* Ce se plateste si ce se cumpara e chiar ce se face dupa regulile firmei (docs/23 §11): prinderile pe feluri, latura vazuta, plinta la metru,
   suruburile spatelui, cantul, glisiera si inaltimile. Toate cele 1032 de corpuri, pe feluri de prinderi, sunt in own-joints-cabinets. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { cutListV2, layoutFromResult, priceCabinetV2, priceOfferV2, supplyNeedsV2 } from '../src/index';
import { cabinetExtras, type EngineResult } from '../src/production/engine-result';
import { boxOf, faceNormal } from '../src/production/geometry';
import { shelfFrontCover } from '../src/production/hardware';
import { buildCabinet, productionResult, type CabinetBuild } from '../src/production/model';
import {
  DEFAULT_PRODUCTION_RULES, PRODUCTION_INPUT_LIMITS, PRODUCTION_RULE_LIMITS, resolveProductionRules, SUGGESTED_PRODUCTION_RULES, type ProductionRulesInput,
} from '../src/production/rules';
import type { EdgeId, HoleOp, HolePurpose, ProductionResult } from '../src/production/types';
import { RECIPE_JOINT_DOWEL } from '../src/v2/catalog-v1';
import { bandThickness, buildEngineCatalog, catalogView, ownRecipes, priceSnapshot, resolvedFromSnapshot, type RecipeRow } from '../src/v2/catalog-rows';
import {
  hangingMm,
  BACK_STEP_LIMITS, constructionOfSections, DERIVED_CONSTRUCTION, DRILLED_JOINTS, resolveConstruction, START_CONSTRUCTION, TRACK_LIMITS, wallMountMm, type ConstructionRules,
} from '../src/v2/construction';
import { catalogRowsFromLegacy } from '../src/v2/legacy-import';
import { ownCabinet } from '../src/v2/own-cabinet';
import { ratesFromLegacySettings } from '../src/v2/rules-sections';
import { buildScene, sceneInputFromPriced } from '../src/v2/scene3d';
import { AZI, clona } from './harness.mjs';
import { catalog, ownResolved } from './own-construction';
import { corp } from './production-fixtures';

type AnyRec = Record<string, any>;
const ANSWERED = SUGGESTED_PRODUCTION_RULES as AnyRec;
const hingesFor = (height: number): number => (height <= 900 ? 2 : height <= 1600 ? 3 : height <= 2000 ? 4 : height <= 2400 ? 5 : 6);
const PAL_FRONT = 'pal_egger_h1180', PAINTED = 'mdf_vopsit_mat';
/* un corp prins de motor cu raspunsurile firmei; `set` = reguli de pret schimbate */
function price(c: AnyRec, section: AnyRec = {}, room = 'bucatarie', set: AnyRec = {}): AnyRec {
  const resolved = ownResolved(section);
  Object.assign(resolved.rules, set);
  return priceCabinetV2(c as never, catalog as never, { today: AZI, resolved, roomType: room } as never) as unknown as AnyRec;
}
function body(c: AnyRec, section: AnyRec = {}, room = 'bucatarie'): CabinetBuild & { r: AnyRec } {
  const resolved = ownResolved(section), k = resolved.rules.construction as ConstructionRules, r = priceCabinetV2(c as never, catalog as never, { today: AZI, resolved, roomType: room } as never) as unknown as EngineResult;
  return { ...buildCabinet(r, cabinetExtras(c), resolveProductionRules(section as ProductionRulesInput, { construction: k }), 3, { hingesFor }, k), r: r as unknown as AnyRec };
}
interface Project { offer: AnyRec; made: ProductionResult; needs: AnyRec; options: AnyRec; input: AnyRec }
function project(corpuri: AnyRec[], section: AnyRec | null = {}, room = 'dormitor', cat: AnyRec = catalog): Project {
  const input = { camere: [{ id: 'cam', nume: 'Camera', tip: room }], corpuri: corpuri.map((c, i) => ({ ...c, id: `k${i + 1}`, cameraId: 'cam' })), extra: [], ajustari: {} };
  const options = { today: AZI, ...(section ? { resolved: ownResolved(section, cat) } : {}) };
  return {
    input, options, offer: priceOfferV2(input as never, clona(cat) as never, options as never) as unknown as AnyRec, needs: supplyNeedsV2(input as never, clona(cat) as never, options as never) as unknown as AnyRec,
    made: productionResult(input, clona(cat) as AnyRec, { azi: AZI, ...(section ? { resolved: options.resolved } : {}) }, section as ProductionRulesInput),
  };
}
const bought = (r: AnyRec, role: string): number => [...r.liniiFeronerie, ...r.liniiConsumabile].filter((l) => l.role === role).reduce((s, l) => s + l.buc, 0);
const holes = (b: CabinetBuild, purpose: HolePurpose): HoleOp[] => b.assembly.boards.flatMap((p) => p.ops.filter((o): o is HoleOp => o.kind === 'HOLE' && o.purpose === purpose));
const CHEST = () => corp('dor_comoda', { latime: 800, inaltime: 820, adancime: 450, sertare: 4, optiuni: { tipSertar: 'bile' } });
const WARDROBE = () => corp('dor_dulap', { latime: 900, inaltime: 2320, adancime: 580, usi: 2, polite: 2 });

describe('prinderile, pe feluri', () => {
  it('comoda cu patru sertare: prinderi care se desfac la vedere, excentrice, dibluri si eurosuruburi la cutii; toate pe lista', () => {
    const { offer, made } = project([CHEST(), WARDROBE()], ANSWERED), [chest, wardrobe] = offer.rezultate.map((x: AnyRec) => x.r);
    expect(chest.constructie.prinderi).toEqual({ CONFIRMAT: 16, ECCENTRIC: 32, SEEN: 8, RAFIX: 0, DOWEL: 16 });
    expect(['CONNECTOR_CONFIRMAT', 'CONNECTOR_MINIFIX_CAM', 'CONNECTOR_MINIFIX_BOLT', 'WOOD_DOWEL'].map((role) => bought(chest, role))).toEqual([16, 32, 32, 16]);
    expect(wardrobe.constructie.prinderi).toEqual({ CONFIRMAT: 12, ECCENTRIC: 0, SEEN: 0, RAFIX: 6, DOWEL: 0 });
    /* o data pe proiect, cu numarul lor; pe corp se vede ce nu are articol */
    expect(offer.avertizari.filter((w: string) => /^Prinderile/.test(w))).toEqual(['Prinderile cu carcasă Ø25 și Rafix nu au articol în catalog: 8 cu carcasă Ø25 și 6 Rafix NU au fost incluse în preț.']);
    expect(made.model.cabinets.map((c) => c.noArticle)).toEqual([['SEEN_JOINT'], ['RAFIX']]);
  });
  it('fara raspunsuri: cutia nu are prinderi in program, deci nici pe lista, si nimic nu e spus ca lipsa', () => {
    const { offer, made } = project([CHEST(), WARDROBE()], {});
    expect(offer.rezultate.map((x: AnyRec) => x.r.constructie.prinderi)).toEqual([{ CONFIRMAT: 4, ECCENTRIC: 4, SEEN: 0, RAFIX: 0, DOWEL: 0 }, { CONFIRMAT: 18, ECCENTRIC: 0, SEEN: 0, RAFIX: 0, DOWEL: 0 }]);
    expect(offer.rezultate.map((x: AnyRec) => bought(x.r, 'WOOD_DOWEL'))).toEqual([0, 0]);
    expect([offer.avertizari.filter((w: string) => /^Prinderile/.test(w)), made.model.cabinets.map((c) => c.noArticle)]).toEqual([[], [[], []]]);
  });
  it('un singur fel fara articol: textul il numara o data', () => {
    expect(project([WARDROBE(), WARDROBE()], ANSWERED).offer.avertizari).toContain('Prinderile Rafix nu au articol în catalog: 12 bucăți NU au fost incluse în preț.');
  });
  it('politele fixe de o parte si de alta a despartitorului: la aceeasi inaltime au excentric, la alta trec suruburile', () => {
    const zoned = (second: number): AnyRec => corp('dulap', { latime: 1200, inaltime: 2000, adancime: 530, usi: 0, sertare: 0, polite: 0, zones: { columns: [{ cells: [{ type: 'OPEN', heightMm: 700 }, { type: 'OPEN' }] }, { cells: [{ type: 'OPEN', heightMm: second }, { type: 'OPEN' }] }] } });
    for (const [second, cams] of [[700, 4], [713, 4], [714, 0], [900, 0]]) {
      const b = body(zoned(second), {}, 'dormitor');
      expect([second, b.r.constructie.prinderi.ECCENTRIC, b.hardware.filter((h) => h.kind === 'CAM').length, bought(b.r, 'CONNECTOR_MINIFIX_CAM')]).toEqual([second, cams, cams, cams]);
    }
  });
  it('polita mobila de pe cealalta fata a despartitorului nu opreste surubul: se pune dupa ce e strans', () => {
    /* a doua coloana are o polita mobila la 991; in prima, o polita fixa la aceeasi inaltime sau putin mai jos ori mai sus */
    const zoned = (first: number): AnyRec => corp('dulap', { latime: 1200, inaltime: 2000, adancime: 530, usi: 0, sertare: 0, polite: 0, zones: { columns: [{ cells: [{ type: 'OPEN', heightMm: first }, { type: 'OPEN' }] }, { cells: [{ type: 'OPEN', fill: 'SHELVES', count: 1 }] }] } });
    for (const first of [973, 964, 983, 1200]) {
      const b = body(zoned(first), {}, 'dormitor'), made = (kind: string) => b.hardware.filter((h) => h.kind === kind).length, { CONFIRMAT, ECCENTRIC } = b.r.constructie.prinderi;
      expect([first, ECCENTRIC, made('CAM'), bought(b.r, 'CONNECTOR_CONFIRMAT')]).toEqual([first, 0, 0, made('CONFIRMAT')]);
      expect(CONFIRMAT).toBe(made('CONFIRMAT'));
    }
  });
  it('un rol fara articol in catalog ajunge la fel pe corp', () => {
    const cat = clona(catalog) as AnyRec;
    cat.feronerie = cat.feronerie.filter((x: AnyRec) => !/^maner/.test(x.id));
    const c = project([WARDROBE()], ANSWERED, 'dormitor', cat).made.model.cabinets[0];
    expect(c.noArticle).toEqual(c.hardware.some((h) => h.kind === 'HANDLE') ? ['HANDLE', 'RAFIX'] : ['RAFIX']);
  });
  it('fara regulile firmei nu apar nici prinderile pe feluri, nici ce lipseste', () => {
    const { offer, made } = project([CHEST()], null);
    expect([offer.rezultate[0].r.constructie, made.model.cabinets[0].noArticle, made.model.cabinets[0].plinthProfile]).toEqual([undefined, undefined, undefined]);
  });
});

describe('latura la vedere, facuta chiar din laterala', () => {
  const SIDE = { construction: { panels: { seenSide: 'SIDE' } } }, KINDS = { lateralaVazutaSt: true, lateralaVazutaDr: true };
  const sides = (r: AnyRec) => r.panouri.filter((p: AnyRec) => /^(Laterală|Panou de capăt)/.test(p.nume)).map((p: AnyRec) => [p.nume, p.mat, p.materialId ?? null]);
  const told = (r: AnyRec) => r.avertizari.filter((w: string) => /^Latura văzută nu se poate/.test(w));
  it('usi din PAL de grosimea corpului: laterala are decorul lor, fara masca', () => {
    const r = price(corp('buc_baza', { palFrontId: PAL_FRONT, optiuni: { lateralaVazutaSt: true } }), SIDE);
    expect([sides(r).filter((x: unknown[]) => x[1] === 'front'), told(r)]).toEqual([[['Laterală', 'front', PAL_FRONT]], []]);
    expect(r.panouri.some((p: AnyRec) => /capăt/.test(p.nume))).toBe(false);
  });
  it('usi vopsite: latura primeste masca din materialul lor si se spune; inainte ramanea alba, fara un cuvant', () => {
    for (const over of [{}, { vazutaCa: 'laterala' }]) {
      const r = price(corp('buc_baza', { palFrontId: PAINTED, optiuni: { lateralaVazutaSt: true, ...over } }), Object.keys(over).length ? {} : SIDE);
      expect(sides(r).at(-1)).toEqual(['Panou de capăt stânga', 'front', PAINTED]);
      expect(told(r)).toEqual(['Latura văzută nu se poate face din placa ușilor: „MDF vopsit mat (RAL la alegere) 18mm” nu e PAL de 18 mm — s-a pus o mască separată, din același material.']);
      expect(r.constructie.vazut.left).toBe(false);
    }
  });
  it('doua laturi, doua decoruri: fiecare dupa placa ei', () => {
    const r = price(corp('buc_baza', { palFrontId: PAINTED, fronts: [{ kind: 'END_PANEL', materialId: PAINTED }, { kind: 'END_PANEL', materialId: PAL_FRONT }], optiuni: KINDS }), SIDE);
    expect(sides(r).filter((x: unknown[]) => x[1] === 'front')).toEqual([['Laterală', 'front', PAL_FRONT], ['Panou de capăt stânga', 'front', PAINTED]]);
    expect([r.constructie.vazut, told(r).length]).toEqual([{ left: false, right: true, top: false }, 1]);
  });
  it('usi de sticla: laterala ia decorul ales pentru fronturi', () => {
    const r = price(corp('buc_suspendat', { palFrontId: PAL_FRONT, optiuni: { sticla: true, lateralaVazutaSt: true } }), SIDE);
    expect([sides(r).filter((x: unknown[]) => x[1] === 'front'), told(r)]).toEqual([[['Laterală', 'front', PAL_FRONT]], []]);
  });
  it('manopera pe operatii: minutele mastii doar unde e o masca', () => {
    const minutes = (tip: string, optiuni: AnyRec, section: AnyRec, front = PAL_FRONT): number => Math.round(price(corp(tip, { palFrontId: front, optiuni }), section, 'bucatarie', { labourMode: 'operatii', opMinutes: { ...ownResolved(section).rules.opMinutes, opCapatMin: 1000 } }).oreOperatii * 60 / 1000);
    expect([minutes('buc_baza', KINDS, SIDE), minutes('buc_baza', KINDS, {}), minutes('buc_baza', KINDS, SIDE, PAINTED), minutes('buc_baza', {}, SIDE)]).toEqual([0, 2, 2, 0]);
    /* coltul are mereu masca */
    expect(minutes('buc_colt', { lateralaVazutaSt: true }, SIDE)).toBe(1);
  });
});

describe('plinta', () => {
  const PVC = { construction: { plinth: { kitchen: 'PVC', other: 'PVC' } } };
  const metres = (r: AnyRec): number => Math.round([...r.liniiFeronerie, ...r.liniiConsumabile].filter((l: AnyRec) => l.role === 'PLINTH_PVC').reduce((s: number, l: AnyRec) => s + l.buc, 0) * 100) / 100;
  const boards = (r: AnyRec): [string, number][] => r.panouri.filter((p: AnyRec) => p.role === 'PLINTH').map((p: AnyRec) => [p.nume, p.l2 * p.buc]);
  const CASES: [string, AnyRec, number[]][] = [
    ['corpul intre altele', corp('buc_baza', { latime: 600, inaltime: 750, adancime: 530 }), [600]],
    ['un capat liber si o umplere', corp('buc_baza', { latime: 600, inaltime: 750, adancime: 530, optiuni: { lateralaVazutaSt: true, umplereDr: 60 } }), [660, 482]],
    ['coloana mai adanca, la acelasi perete', corp('buc_coloana', { latime: 600, inaltime: 2158, adancime: 560, optiuni: { lateralaVazutaDr: true } }), [600, 482]],
    ['coloana mai adanca decat locul de la perete', corp('buc_coloana', { latime: 600, inaltime: 2158, adancime: 620, optiuni: { lateralaVazutaDr: true } }), [600, 535]],
    ['corpul de jos mai putin adanc', corp('buc_baza', { latime: 600, inaltime: 750, adancime: 450, optiuni: { lateralaVazutaSt: true, lateralaVazutaDr: true } }), [600, 402, 402]],
    ['coltul', corp('buc_colt', { latime: 900, latime2: 900, inaltime: 750, adancime: 530 }), [440, 458]],
  ];
  it.each(CASES)('%s: din placa sau din profil la metru, aceleasi lungimi', (_, c, lengths) => {
    expect(boards(price(c)).map(([, mm]) => mm)).toEqual(lengths);
    const r = price(c, PVC);
    expect([boards(r), metres(r)]).toEqual([[], Math.round(lengths.reduce((s, mm) => s + mm, 0) / 10) / 100]);
    expect(r.constructie.plintaProfil.map((p: AnyRec) => p.mm)).toEqual(lengths);
  });
  it('in afara bucatariei corpul e lipit de perete: intoarcerea tine de adancimea lui', () => {
    const c = corp('dor_dulap', { latime: 900, inaltime: 2320, adancime: 580, usi: 2, optiuni: { soclu: 'plinta', lateralaVazutaSt: true } });
    expect(boards(price(c, {}, 'dormitor')).map(([, mm]) => mm)).toEqual([900, 580 + 3 - 5 - 18]);
  });
  it('„nu o intorci” conteaza si la profil; bucatile ajung in model, pentru montaj', () => {
    const c = corp('buc_baza', { latime: 600, inaltime: 750, adancime: 530, optiuni: { lateralaVazutaSt: true } });
    const cabinet = (section: AnyRec) => project([c], section, 'bucatarie').made.model.cabinets[0];
    expect(cabinet(PVC).plinthProfile).toEqual({ setbackMm: 70, pieces: [{ position: 'FRONT', mm: 600 }, { position: 'LEFT', mm: 482 }] });
    expect(cabinet({ construction: { plinth: { ...PVC.construction.plinth, returns: false } } }).plinthProfile?.pieces).toEqual([{ position: 'FRONT', mm: 600 }]);
    expect(cabinet({}).plinthProfile).toBeUndefined();
  });
  it('cantul „doar in fata” sta pe muchia lunga de sus, nu pe capatul din stanga; „fata si capetele” le ia si pe ele', () => {
    const edges = (place: string, c: AnyRec): string[][] => body(c, { construction: { bands: { plinth: place } } }).assembly.boards.filter((p) => p.kind === 'PLINTH')
      .map((p) => (['L1', 'L2', 'W1', 'W2'] as EdgeId[]).filter((e) => p.edges[e]).map((e) => faceNormal(p.frame, e)).sort());
    const base = corp('buc_baza', { latime: 600, inaltime: 750, adancime: 530, optiuni: { lateralaVazutaSt: true, lateralaVazutaDr: true } }), corner = corp('buc_colt', { latime: 900, latime2: 900, inaltime: 750, adancime: 530 });
    expect([edges('FRONT', base), edges('FRONT', corner)]).toEqual([[['+Y'], ['+Y'], ['+Y']], [['+Y'], ['+Y']]]);
    expect(edges('FRONT_ENDS', base)).toEqual([['+X', '+Y', '-X'], ['+Y', '+Z', '-Z'], ['+Y', '+Z', '-Z']]);
    expect(edges('NONE', base)).toEqual([[], [], []]);
    /* metrii de cant din pret: muchiile acelea, atat */
    const thin = (place: string): number => price(base, { construction: { bands: { plinth: place } } }).cant04;
    expect(thin('FRONT') - thin('NONE')).toBeCloseTo((600 + 482 + 482) / 1000, 6);
  });
});

describe('spatele', () => {
  const screws = (hand: AnyRec | undefined, recipes?: RecipeRow[]): number => {
    const section = hand ? { hand } : {}, resolved = ownResolved(section);
    if (recipes) resolved.recipes = ownRecipes(resolved.recipes, recipes, resolved.rules.construction);
    return bought(priceCabinetV2(corp('buc_baza', { latime: 600, inaltime: 750, adancime: 530 }) as never, catalog as never, { today: AZI, resolved, roomType: 'bucatarie' } as never) as unknown as AnyRec, 'WOOD_SCREW_3X16');
  };
  it('suruburile au pasul scris de firma, acelasi ca pe foaia de montaj', () => {
    const around = 2 * (600 + 750);
    expect([undefined, { backScrewStepMm: 150 }, { backScrewStepMm: 80 }].map((hand) => screws(hand))).toEqual([100, 150, 80].map((step) => Math.ceil(around / step)));
    /* „nu facem”: ramane reteta platformei */
    expect(screws({ backScrewStepMm: null })).toBe(Math.ceil(around / 150));
  });
  it('reteta scrisa de firma pentru spate castiga, la fel cea pentru dibluri', () => {
    const own = (code: string): RecipeRow => ({ code, companyId: 'f1', recipeSet: 'v1', isActive: true, appliesTo: null, lines: [] }) as unknown as RecipeRow;
    const before = ownResolved({}).recipes as { code: string; lines: unknown[] }[], k = resolveConstruction();
    const again = ownRecipes([{ code: 'BACK.screws', lines: [{ measure: 'BACK_PERIMETER', step: 120 }] }, { code: 'CABINET.body', lines: [{ componentRole: 'WOOD_DOWEL' }] }] as never, [own('BACK.screws'), own('CABINET.body')], k) as unknown as { code: string; lines: AnyRec[] }[];
    expect([again[0].lines[0].step, again[1].lines.length]).toEqual([120, 1]);
    /* diblurile puse din oficiu ies: raman cele gaurite, cu reteta lor */
    for (const code of ['CABINET.body', 'FILLER.default']) expect(before.find((r) => r.code === code)!.lines.some((l) => (l as AnyRec).componentRole === 'WOOD_DOWEL'), code).toBe(false);
    expect(before.filter((r) => r.code === RECIPE_JOINT_DOWEL.code)).toHaveLength(1);
  });
});

describe('cantul din pret fata de cel pentru care se taie', () => {
  /* catalogul firmei din randuri, ca pe server: `names` = numele articolelor de cant, `production` = raspunsurile ei */
  const build = (names: { thin?: string; thick?: string }, production: AnyRec = {}, withConstruction = true, attributes: AnyRec = {}) => {
    const cat = clona(catalog) as AnyRec;
    for (const [id, name] of [['cant_04', names.thin], ['cant_2', names.thick]] as const) if (name) cat.cant.find((x: AnyRec) => x.id === id).nume = name;
    let seq = 0;
    const rows = catalogRowsFromLegacy(cat as never, { newId: () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`, supplierItems: [] });
    for (const c of rows.companyItems) if (c.legacyId === 'cant_04') c.attributes = { ...c.attributes, ...attributes } as never;
    return buildEngineCatalog({ ...rows, supplierItems: [], sections: { ...rows.sections, production }, rates: ratesFromLegacySettings(cat.setari ?? {}), recipeSet: 'v2', withConstruction } as never);
  };
  const warnings = (...x: Parameters<typeof build>): string[] => build(...x).warnings.filter((w) => /^Cantul din preț/.test(w));
  it('0,4 in pret si 1 mm in reguli: se spune, cu numele articolului; la potrivire nu', () => {
    expect(warnings({})).toEqual(['Cantul din preț „Cant ABS REHAU 22×0,4mm” are 0,4 mm, iar piesele se taie pentru cant de 1 mm: alege articolul potrivit sau schimbă grosimea la „Cum lucrează firma”.']);
    expect([warnings({ thin: 'Cant ABS 22×1mm' }), warnings({}, { construction: { bands: { thinMm: 0.4 } } }), warnings({}, {}, false)]).toEqual([[], [], []]);
    expect(warnings({ thin: 'Cant ABS 22×1mm', thick: 'Cant ABS 23×1,3mm' })).toEqual([expect.stringContaining('„Cant ABS 23×1,3mm” are 1,3 mm, iar piesele se taie pentru cant de 2 mm')]);
  });
  it('un nume fara grosime nu spune nimic; grosimea scrisa in catalog are intaietate', () => {
    expect(warnings({ thin: 'Cant alb mat' })).toEqual([]);
    expect(warnings({ thin: 'Cant alb mat' }, {}, true, { thicknessMm: 0.8 })).toEqual([expect.stringContaining('are 0,8 mm')]);
    const read = (nameRo: string) => bandThickness({ nameRo, attributes: null } as never);
    expect(['Cant ABS 22×0,4mm', 'Cant 1 mm alb', 'ABS 43/2 stejar', 'Cant 2x22', 'Cant 22 mm', 'Cant 2024 lucios', 'Cant alb', 'Cant 1 mm sau 2 mm'].map(read)).toEqual([0.4, 1, 2, 2, null, null, null, null]);
  });
  it('catalogul de pe pagina arata aceeasi grosime ca avertizarea, si cand e scrisa doar in nume', () => {
    const built = build({}), bands = catalogView(built, { viewCosts: false }).filter((x) => x.group === 'EDGE_BAND');
    expect(bands.map((x) => [x.name, x.thicknessMm])).toEqual(built.items.filter((x) => x.row.group === 'EDGE_BAND').map((x) => [x.row.nameRo, bandThickness(x.row)]));
    expect(bands.map((x) => x.thicknessMm)).toEqual(expect.arrayContaining([0.4, 2]));
  });
});

describe('glisiera si cutia sertarului', () => {
  const codes = (p: Project, code: string) => p.made.model.issues.filter((i) => i.code === code);
  const named = (name: string): AnyRec => { const cat = clona(catalog) as AnyRec; cat.feronerie.find((x: AnyRec) => x.id === 'glisiera_bile').nume = name; return cat; };
  it('articolul din pret se monteaza altfel decat cere cutia: se spune o data pe corp, in ambele sensuri', () => {
    const ball = { construction: { drawers: { box: 'BALL' } } };
    const hidden = project([CHEST(), CHEST()], ball), side = project([CHEST()], {}, 'dormitor', named('Glisiere cu bile, extragere totala'));
    expect(codes(hidden, 'RUNNER_ARTICLE_MISMATCH').map((i) => [i.severity, i.cabinetNo, i.params?.reason])).toEqual([['WARN', 'C1', 'HIDDEN'], ['WARN', 'C2', 'HIDDEN']]);
    expect(codes(side, 'RUNNER_ARTICLE_MISMATCH').map((i) => i.message)).toEqual(['Cutia sertarului e tăiată pentru glisiere ascunse, iar în preț sunt glisiere cu bile: „Glisiere cu bile, extragere totala — 400 mm”. Schimbați felul cutiei în reguli sau articolul din catalog, înainte de tăiere.']);
  });
  it('potrivite, sau un nume care nu spune cum se monteaza: nicio avertizare; fara regulile firmei nici atat', () => {
    for (const p of [project([CHEST()]), project([CHEST()], {}, 'dormitor', named('Set glisiere G45')), project([CHEST()], null, 'dormitor', named('Glisiere cu bile'))]) expect(codes(p, 'RUNNER_ARTICLE_MISMATCH')).toEqual([]);
    /* felul cutiei taiate si articolul din pret stau pe corp, si la cutia pe bile */
    const cabinet = project([CHEST()], { construction: { drawers: { box: 'BALL' } } }).made.model.cabinets[0];
    expect([cabinet.boxKind, cabinet.runnerArticle]).toEqual(['BALL', expect.stringMatching(/^Glisiere sub sertar/)]);
  });
  it('laterala de 60 din lista nu se poate face: o data pe proiect, cu amandoua numerele; doar cand o cutie a iesit asa', () => {
    const low = () => corp('dor_comoda', { latime: 800, inaltime: 700, adancime: 450, sertare: 4, optiuni: { tipSertar: 'bile' } });
    const said = { construction: { drawers: { sideHeightsMm: [60, 200, 400] } } };
    const [told, ...more] = codes(project([low(), low()], said), 'DRAWER_SIDE_LIST');
    expect([told.severity, told.params, told.cabinetId, more]).toEqual(['INFO', { asked: 60, made: 90 }, undefined, []]);
    expect(told.message).toBe('În lista firmei sunt laterale de sertar de 60 mm, dar sub 90 mm nu mai încap găurile cutiei și glisiera: cutiile joase se fac de 90 mm.');
    /* lista de pornire se poate face toata: fara raspuns nu e nimic de spus */
    expect(codes(project([low(), low()]), 'DRAWER_SIDE_LIST')).toEqual([]);
    expect(codes(project([low()], { construction: { drawers: { sideHeightsMm: [100, 200] } } }), 'DRAWER_SIDE_LIST')).toEqual([]);
    expect(codes(project([corp('dor_comoda', { latime: 800, inaltime: 750, adancime: 450, sertare: 2, optiuni: { tipSertar: 'bile' } })], said), 'DRAWER_SIDE_LIST')).toEqual([]);
    expect(codes(project([low()], { construction: { drawers: { box: 'BALL', sideHeightsMm: [60, 200, 400] } } }), 'DRAWER_SIDE_LIST')).toEqual([]);
  });
});

describe('inaltimile', () => {
  it('corpul suspendat atarna la 650 peste blatul firmei; fara reguli, la 1450', () => {
    expect([wallMountMm(null), wallMountMm(undefined), wallMountMm(resolveConstruction())]).toEqual([1450, 1450, 120 + 750 + 38 + 650]);
    expect(wallMountMm(resolveConstruction({ sizes: { baseH: 720 }, legs: { kitchenMm: 100 } }))).toBe(100 + 720 + 38 + 650);
    /* partea de sus, la nivelul coloanei */
    const k = resolveConstruction(), column = ownCabinet(corp('buc_coloana') as never, 'buc_coloana', k) as AnyRec;
    expect(wallMountMm(k) + k.sizes.wallH).toBe(k.legs.kitchenMm + column.inaltime);
  });
  it('scena o ia din calculul corpului; o inaltime scrisa de om ramane a lui', () => {
    const c = { ...corp('buc_suspendat'), id: 'k1' }, r = price(c), old = priceCabinetV2(c as never, catalog as never, { today: AZI, recipeSet: 'v2' } as never);
    expect([layoutFromResult(r as never).mountMm, layoutFromResult(old as never).mountMm]).toEqual([1558, undefined]);
    /* cat de sus e marginea de jos a corpului in camera */
    const at = (cabinet: AnyRec, res: unknown): number => {
      const camere = [{ id: 'cam', nume: 'B', tip: 'bucatarie' }], placed = { ...cabinet, cameraId: 'cam' };
      const { rooms, cabinets } = sceneInputFromPriced({ camere, corpuri: [placed] }, { rezultate: [{ corp: placed, r: res, q: 1 }] }, () => 'Corp suspendat');
      return buildScene(rooms, cabinets)[0].items[0].placement.y;
    };
    const onWall = (extra: AnyRec) => ({ ...c, sursa: { cheie: 'x', pozitie: { perete: 'A', ordine: 1, ...extra } } });
    expect([at(onWall({}), r), at(onWall({}), old)]).toEqual([1558, 1450]);
    const byHand = onWall({ inaltimeMontajMm: 1300 });
    expect([at(byHand, r), at(byHand, old)]).toEqual([1300, 1300]);
    /* corpul inalt coboara cat sa incapa sub tavan, la fel in scena, in productie si la asezarea cu mana */
    const tall = { ...corp('buc_suspendat', { inaltime: 1660, polite: 4 }), id: 'k1' }, high = price(tall);
    expect([at({ ...tall, sursa: onWall({}).sursa }, high), at({ ...tall, sursa: byHand.sursa }, high)]).toEqual([940, 1300]);
    expect([hangingMm(1558, 720), hangingMm(1558, 1660), hangingMm(1558, 1660, 3000), hangingMm(1558, 2700)]).toEqual([1558, 940, 1340, 0]);
  });
});

describe('corpul inalt, montat culcat', () => {
  const said = (over: AnyRec, walls?: number[], tip = 'dor_dulap'): AnyRec[] => {
    const offer = { camere: [{ id: 'cam', nume: 'Dormitor', tip: 'dormitor', ...(walls ? { pereti: walls.map((heightMm, i) => ({ id: String.fromCharCode(65 + i), x0: 0, z0: i * 3000, x1: 4000, z1: i * 3000, heightMm })) } : {}) }], corpuri: [{ ...corp(tip, { latime: 1000, adancime: 600, usi: 2, ...over }), id: 'k1', cameraId: 'cam' }], extra: [], ajustari: {} };
    return productionResult(offer as never, clona(catalog) as never, { azi: AZI, resolved: ownResolved(ANSWERED) }, ANSWERED as never).model.issues.filter((i) => i.code === 'TALL_TO_RAISE' || i.code === 'TALLER_THAN_ROOM') as AnyRec[];
  };
  const raised = (over: AnyRec, walls?: number[]): AnyRec | undefined => said(over, walls).find((i) => i.code === 'TALL_TO_RAISE');
  it('se spune cand diagonala lui nu incape sub tavan: 2600, sau peretele cel mai scund al camerei desenate', () => {
    /* 2520 + picioare de 80 si 600 adancime: 2668,3 la ridicare */
    expect(raised({ inaltime: 2520 })?.params).toEqual({ height: 2669, room: 2600 });
    expect(raised({ inaltime: 2320 })).toBeUndefined();
    expect(raised({ inaltime: 2530 }, [2800, 2700])).toBeUndefined();
    expect(raised({ inaltime: 2320 }, [2700, 2400])?.params).toEqual({ height: Math.ceil(Math.hypot(2400, 600)), room: 2400 });
  });
  it('corpul care nu are loc nici in picioare: se spune atat, fara sfatul de a-l monta in picioare', () => {
    const told = (over: AnyRec, walls?: number[], tip?: string) => said(over, walls, tip).map((i) => [i.code, i.params, i.message]);
    expect(told({ inaltime: 2700 }, [2500])).toEqual([['TALLER_THAN_ROOM', { height: 2780, room: 2500, legs: 1 }, 'Cu 2780 mm înălțime, cu tot cu picioare, corpul nu încape într-o cameră de 2500 mm. Verificați înălțimea camerei sau faceți corpul mai scund.']]);
    expect(told({ inaltime: 2560 }).map(([code]) => code)).toEqual(['TALLER_THAN_ROOM']);
    /* exact cat camera: sta in picioare, dar nu se mai poate ridica */
    expect(told({ inaltime: 2520 }).map(([code]) => code)).toEqual(['TALL_TO_RAISE']);
    /* cel agatat nu are picioare si nu se ridica de pe podea */
    expect(told({ inaltime: 2610, adancime: 320 }, undefined, 'buc_suspendat').map(([code, params]) => [code, params])).toEqual([['TALLER_THAN_ROOM', { height: 2610, room: 2600, legs: 0 }]]);
  });
  it('corpul agatat nu se ridica de pe podea, iar fara regulile firmei nu apare nimic', () => {
    const hung = productionResult({ camere: [{ id: 'cam', nume: 'B', tip: 'bucatarie' }], corpuri: [{ ...corp('buc_suspendat', { inaltime: 2590 }), id: 'k1', cameraId: 'cam' }], extra: [], ajustari: {} } as never, clona(catalog) as never, { azi: AZI, resolved: ownResolved(ANSWERED) }, ANSWERED as never);
    const old = productionResult({ camere: [{ id: 'cam', nume: 'D', tip: 'dormitor' }], corpuri: [{ ...corp('dor_dulap', { inaltime: 2590, adancime: 600 }), id: 'k1', cameraId: 'cam' }], extra: [], ajustari: {} } as never, clona(catalog) as never, { azi: AZI }, null);
    expect([hung, old].map((r) => r.model.issues.filter((i) => i.code === 'TALL_TO_RAISE').length)).toEqual([0, 0]);
  });
});

describe('ce scrie firma e ce iese', () => {
  /* la fiecare capat al limitelor de scris, gaura are chiar cota scrisa, pe placi de 18 */
  const DEPTHS: [string, HolePurpose, AnyRec][] = [
    ['joinery.dowelFaceDepthMm', 'DOWEL_FACE', { joinery: { dowels: 'RAILS', boxJoint: 'NONE' } }], ['joinery.dowelEdgeDepthMm', 'DOWEL_EDGE', { joinery: { dowels: 'RAILS', boxJoint: 'NONE' } }],
    ['joinery.camDepthMm', 'CAM', { construction: { joints: { screw: 'CAM' } }, joinery: { boxJoint: 'NONE' } }], ['joinery.boltFaceDepthMm', 'CAM_BOLT_FACE', { construction: { joints: { screw: 'CAM' } }, joinery: { boxJoint: 'NONE' } }],
    ['joinery.confirmatEdgeDepthMm', 'CONFIRMAT_EDGE', {}], ['joinery.seenDepthMm', 'SEEN_CUP', {}], ['joinery.seenScrewDepthMm', 'SEEN_SCREW', {}], ['joinery.rafixDepthMm', 'RAFIX_HOUSING', {}], ['joinery.boxCamDepthMm', 'CAM', {}],
    ['shelves.depthMm', 'SHELF_PIN', {}], ['hinges.cupDepthMm', 'HINGE_CUP', {}], ['hinges.screwDepthMm', 'HINGE_SCREW', {}], ['hinges.plateDepthMm', 'HINGE_PLATE', {}], ['rails.depthMm', 'RAIL', { rails: { holes: 'PINS32' } }], ['legs.depthMm', 'LEG', {}],
  ];
  const CABINETS = [corp('buc_baza', { latime: 600, inaltime: 750, adancime: 530, polite: 1, usi: 1, optiuni: { lateralaVazutaSt: true, vazutaCa: 'laterala' } }), corp('dor_dulap', { latime: 900, inaltime: 2320, adancime: 580, usi: 2, polite: 2, sertare: 1, bara: true, optiuni: { tipSertar: 'bile' } })];
  const merged = (path: string, value: number, extra: AnyRec): AnyRec => {
    const out = clona({ ...ANSWERED, ...extra, joinery: { ...ANSWERED.joinery, ...(extra.joinery ?? {}) } }) as AnyRec, [group, key] = path.split('.');
    out[group] = { ...out[group], [key]: value };
    return out;
  };
  const made = (section: AnyRec) => CABINETS.map((c) => body(c, section));
  const broken = (list: CabinetBuild[]): string[] => [...new Set(list.flatMap((b) => b.issues.filter((i) => i.severity === 'ERROR' || i.code === 'JOINT_NO_ROOM').map((i) => i.code)))];
  /* locasul excentricului se poate scrie pana la 20, fiindca placa de 25 cere 17,5: pe placi de 18 incap 16, iar diferenta se spune */
  it.each(DEPTHS)('%s: ambele capete se gauresc intocmai, sau se spune cat incape', (path, purpose, extra) => {
    for (const mm of PRODUCTION_INPUT_LIMITS[path]) {
      const list = made(merged(path, mm, extra)), depths = [...new Set(list.flatMap((b) => holes(b, purpose)).filter((o) => o.depth > 0).map((o) => o.depth))], fits = path === 'joinery.camDepthMm' ? Math.min(mm, 16) : mm;
      const told = [...new Set(list.flatMap((b) => b.issues.filter((i) => i.code === 'HOLE_DEPTH_CUT').map((i) => `${i.params?.made} din ${i.params?.asked}`)))];
      expect([path, mm, depths, broken(list), told]).toEqual([path, mm, [fits], [], fits < mm ? [`${fits} din ${mm}`] : []]);
    }
  });
  it('locul carcasei care se desface: intre 7,5 si 10; mai aproape nu incape, mai departe surubul iese din locas, deci nu se pot scrie', () => {
    const cups = (mm: number): [number, string[]] => { const list = made(merged('joinery.seenOffsetMm', mm, {})); return [list.flatMap((b) => holes(b, 'SEEN_CUP')).length, broken(list)]; };
    const [near, far] = PRODUCTION_INPUT_LIMITS['joinery.seenOffsetMm'], all = cups(8.5)[0];
    expect([near, far]).toEqual([7.5, 10]);
    expect([cups(near), cups(far), cups(7)]).toEqual([[all, []], [all, []], [0, ['JOINT_NO_ROOM']]]);
    /* gaura de 5 a surubului, toata in locasul de 25 */
    expect(far + 5 / 2).toBeLessThanOrEqual(25 / 2);
  });
  it('Rafix: locasul de 20 se deschide in capatul politei cat trece boltul de 5, fara sa intre in laterala mai mult de 2 mm', () => {
    const [near, far] = PRODUCTION_INPUT_LIMITS['joinery.rafixDistanceMm'], opening = (mm: number) => 2 * Math.sqrt(10 ** 2 - mm ** 2);
    expect([near, far]).toEqual([8, 9.6]);
    expect([opening(far) >= 5, opening(far + 0.1) >= 5, 10 - near]).toEqual([true, false, 2]);
  });
  it('tabelul de scris e mai strans doar unde trebuie; cel cu care se citesc versiunile trimise ramane neatins', () => {
    const tighter = Object.keys(PRODUCTION_RULE_LIMITS).filter((p) => PRODUCTION_INPUT_LIMITS[p] !== PRODUCTION_RULE_LIMITS[p]);
    expect(Object.fromEntries(tighter.map((p) => [p, [PRODUCTION_RULE_LIMITS[p], PRODUCTION_INPUT_LIMITS[p]]]))).toEqual({
      'joinery.dowelFaceDepthMm': [[5, 16], [5, 15]], 'joinery.camDepthMm': [[6, 25], [9.5, 20]], 'joinery.boltFaceDepthMm': [[6, 18], [6, 15]], 'joinery.confirmatEdgeDepthMm': [[20, 70], [33, 70]],
      'joinery.seenOffsetMm': [[5, 15], [7.5, 10]], 'joinery.rafixDepthMm': [[8, 17], [10, 15]], 'joinery.rafixDistanceMm': [[5, 40], [8, 9.6]], 'joinery.boxCamDepthMm': [[6, 16], [9.5, 16]],
      'shelves.depthMm': [[6, 16], [6, 15]], 'hinges.plateDepthMm': [[6, 16], [6, 15]], 'runners.depthMm': [[1, 16], [1, 15]], 'rails.depthMm': [[6, 16], [6, 15]], 'legs.depthMm': [[6, 16], [6, 13]],
    });
    expect(Object.keys(PRODUCTION_INPUT_LIMITS)).toEqual(Object.keys(PRODUCTION_RULE_LIMITS));
    /* o valoare veche din afara lui se citeste ca pana acum, si cea dintr-o versiune inghetata */
    for (const options of [{}, { construction: resolveConstruction() }, { construction: resolveConstruction(), frozen: true }]) for (const p of tighter) {
      const [group, key] = p.split('.'), [lo, hi] = PRODUCTION_RULE_LIMITS[p];
      for (const mm of [lo, hi]) {
        const got = (resolveProductionRules({ [group]: { [key]: mm } } as ProductionRulesInput, options) as unknown as AnyRec)[group][key], known = key in ((DEFAULT_PRODUCTION_RULES as unknown as AnyRec)[group] ?? {}) || 'construction' in options;
        expect([p, mm, got]).toEqual([p, mm, known ? mm : undefined]);
      }
    }
  });
  it('politele fixe ale coloanei: cate cere raspunsul, atatea are corpul nou', () => {
    const fixed = (tip: string, n: number): number => { const section = { construction: { shelves: { fixedColumn: n } } }; return body(ownCabinet(corp(tip) as never, tip, resolveConstruction(section.construction)) as AnyRec, section).assembly.boards.filter((p) => p.kind === 'FIXED_SHELF').length; };
    for (const tip of ['buc_coloana', 'buc_coloana_sertar']) expect([tip, [2, 3, 4, 6].map((n) => fixed(tip, n))]).toEqual([tip, [2, 3, 4, 6]]);
    /* sub doua nu se poate: cele ale aparatului */
    expect(resolveConstruction({ shelves: { fixedColumn: 0 } }).shelves.fixedColumn).toBe(2);
  });
  it('randul din fata al suportilor ramane la 37 cand polita e retrasa cu 20; fara reguli, ca pana acum', () => {
    expect([shelfFrontCover(resolveConstruction()), shelfFrontCover(null)]).toEqual([15, 20]);
    const front = (back: number): number => {
      const b = body(corp('buc_baza', { latime: 600, inaltime: 750, adancime: 530, polite: 1, usi: 1 }), { ...ANSWERED, shelves: { frontMm: 37 }, construction: { shelves: { frontMm: back } } });
      return Math.min(...b.hardware.filter((h) => h.kind === 'SHELF_PIN').map((h) => b.assembly.D / 2 - h.position[2]));
    };
    expect([2, 18, 20, 22, 23].map(front)).toEqual([37, 37, 37, 37, 69]);
  });
  it('surubul se numeste eurosurub la firma cu regulile ei', () => {
    const text = (section: AnyRec | null, cabinet: AnyRec) => project([cabinet], section, 'bucatarie').made.model.issues.filter((i) => i.code === 'CONFIRMAT_BLOCKED').map((i) => i.message.split(' ')[0]);
    const back = () => corp('buc_baza', { latime: 600, inaltime: 750, adancime: 530, optiuni: { spateVazut: true, imbinare: 'confirmat' } });
    /* despartitorul are cate o polita fixa pe fiecare parte: prin el intra un singur rand de suruburi */
    expect([new Set(text({}, corp('dor_dulap', { latime: 1200 }))), new Set(text(null, back()))]).toEqual([new Set(['Euroșurubul']), new Set(['Confirmatul'])]);
    /* spatele vazut din placa se prinde din start cu excentric: nu e un surub care n-a avut loc */
    expect(text({}, back())).toEqual([]);
  });
});

describe('copiile din regulile de constructie', () => {
  it('sunt aceleasi optiuni si limite ca la gaurire, si nu se pot scrie ca raspuns', () => {
    for (const [key, choices] of Object.entries(DRILLED_JOINTS)) for (const v of choices) expect((resolveProductionRules({ joinery: { [key]: v } } as ProductionRulesInput, { construction: resolveConstruction() }).joinery as AnyRec)[key], `${key} ${v}`).toBe(v);
    expect(BACK_STEP_LIMITS).toEqual(PRODUCTION_RULE_LIMITS['hand.backScrewStepMm']);
    expect(TRACK_LIMITS).toEqual(PRODUCTION_RULE_LIMITS['sliding.trackDepthMm']);
    for (const path of DERIVED_CONSTRUCTION) {
      const [group, key] = path.split('.');
      expect([path, (resolveConstruction({ [group]: { [key]: key === 'backScrewStepMm' ? 55 : 'ALL' } }) as unknown as AnyRec)[group][key]]).toEqual([path, (START_CONSTRUCTION as unknown as AnyRec)[group][key]]);
    }
  });
  it('o versiune inghetata ramane cu prinderile si cu suruburile ei: pretul si gaurile vin din aceeasi fotografie', () => {
    /* drumul adevarat: randurile firmei → catalogul motorului → fotografia din baza → calculul versiunii */
    let seq = 0;
    const rows = catalogRowsFromLegacy(clona(catalog) as never, { newId: () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`, supplierItems: [] });
    const eng = (production: AnyRec) => buildEngineCatalog({ ...rows, supplierItems: [], sections: { ...rows.sections, production }, rates: ratesFromLegacySettings((catalog as AnyRec).setari ?? {}), recipeSet: 'v2', withConstruction: true } as never);
    /* catalogul din fixture vine cu „demontabil” in setarile vechi: raspunsul de aici il inlocuieste */
    const live = eng({ ...ANSWERED, construction: { joints: { screw: 'EURO' } }, hand: { backScrewStepMm: 80 } }), snap = resolvedFromSnapshot(JSON.parse(JSON.stringify(priceSnapshot(live)))), k = snap.resolved.rules.construction as ConstructionRules, c = CHEST();
    const run = (cat: { catalog: unknown; resolved: unknown }) => priceCabinetV2(c as never, cat.catalog as never, { today: AZI, resolved: cat.resolved, roomType: 'dormitor' } as never) as unknown as EngineResult & AnyRec;
    const r = run(snap), today = run(eng({}));
    expect([k.joints.seen, k.joints.fixedShelf, k.joints.boxJoint, k.carcass.backScrewStepMm]).toEqual(['CUP25', 'RAFIX20', 'MINIFIX', 80]);
    expect(r.constructie!.prinderi).toEqual({ CONFIRMAT: 16, ECCENTRIC: 32, SEEN: 8, RAFIX: 0, DOWEL: 16 });
    expect(r.costuri).toEqual(run(live).costuri);
    expect([r, today].map((x) => bought(x, 'WOOD_SCREW_3X16'))).toEqual([80, 100].map((step) => Math.ceil(2 * (800 + 820) / step)));
    const b = buildCabinet(r, cabinetExtras(c), resolveProductionRules(JSON.parse(JSON.stringify(ANSWERED)), { construction: k, frozen: true }), 3, { hingesFor }, k);
    expect(['CONFIRMAT', 'CAM', 'SEEN_JOINT', 'DOWEL'].map((kind) => b.hardware.filter((h) => h.kind === kind).length)).toEqual([16, 32, 8, 16]);
  });
  it('fara ele (scrise de mana, sau o fotografie mai veche) corpul se face ca la pornire, nu fara prinderi', () => {
    const old = clona(resolveConstruction()) as AnyRec;
    for (const path of DERIVED_CONSTRUCTION) { const [group, key] = path.split('.'); if (path !== 'joints.layout') delete old[group][key]; }
    const start = ownResolved({}), bare = ownResolved({});
    bare.rules.construction = old;
    const run = (resolved: AnyRec) => priceCabinetV2(CHEST() as never, catalog as never, { today: AZI, resolved, roomType: 'dormitor' } as never) as unknown as AnyRec;
    expect(run(bare).constructie).toEqual(run(start).constructie);
    expect(run(bare).costuri).toEqual(run(start).costuri);
    expect(ownRecipes(start.recipes as never, undefined, old as never).find((x) => x.code === 'BACK.screws')).toEqual((start.recipes as AnyRec[]).find((x) => x.code === 'BACK.screws'));
  });
  it('le pune un singur loc: nimeni altcineva nu compune regulile din sectiuni, nici serverul, nici paginile', () => {
    const root = path.join(__dirname, '../../..'), where: string[] = [];
    for (const dir of ['packages/pricing/src', 'apps/backend/src', 'apps/frontend/src']) {
      const files = fs.readdirSync(path.join(root, dir), { recursive: true, encoding: 'utf8' }).filter((f) => /(?<!\.(test|spec))\.(tsx?|js)$/.test(f));
      expect([dir, files.length > 40]).toEqual([dir, true]);
      where.push(...files.filter((f) => /\bresolveConstruction\(/.test(fs.readFileSync(path.join(root, dir, f), 'utf8'))).map((f) => `${dir}/${f.replace(/\\/g, '/')}`));
    }
    /* al doilea e mobila de proba a testelor si a paginilor /dev: regulile de pornire, fara nicio firma */
    expect(where).toEqual(['packages/pricing/src/v2/construction.ts', 'apps/frontend/src/components/production3d/sample-model.ts']);
  });
  it('lista de debitare si modelul vin din acelasi calcul: laturile vazute, plinta si cutiile', () => {
    const p = project([CHEST(), corp('buc_baza', { latime: 600, inaltime: 750, adancime: 530, optiuni: { lateralaVazutaSt: true } })], ANSWERED, 'bucatarie');
    const list = cutListV2(p.input as never, clona(catalog) as never, p.options as never) as unknown as AnyRec, count = (rows: AnyRec[]) => rows.reduce((s, r) => s + r.buc, 0);
    expect(count(list.repere)).toBe(p.made.model.parts.reduce((s, x) => s + x.quantity, 0));
    /* nicio placa in afara corpului: plinta pe podea, sub fund */
    for (const c of [body(corp('buc_baza', { latime: 600, inaltime: 750, adancime: 530 }), ANSWERED)]) for (const x of c.assembly.boards.filter((y) => y.kind === 'PLINTH')) expect([boxOf(x).min[1], boxOf(x).max[1]]).toEqual([0, 118]);
  });
});
