/* Lista de comandat la firma cu regulile ei (docs/23 §11): necesarul si, separat, cat se comanda cu rezerva; codurile cantului; feroneria
   noua numarata din gaurile ei; glisierele ascunse, cu articolul din pret alaturi. Fara regulile firmei lista e cea dinainte. */
import { describe, expect, it } from 'vitest';
import { supplyNeedsForDraft } from '../src/compute/draft-compute';
import { supplierNeedsCsv, supplyNeedsV2 } from '../src/index';
import { frontBushings, isOvenNiche, runnerMismatch, runnerMount, runnerReason, runnerWidth } from '../src/production/drawer-runner';
import { productionSheetsHtml } from '../src/production/export/documents';
import { boxOf } from '../src/production/geometry';
import { hardwareTotals, looseFittings, orderList, runnerFacts, runnerHoles, type OrderList } from '../src/production/order-list';
import type { ProductionRulesInput } from '../src/production/rules';
import { HARDWARE_KINDS, type DrawerSlot, type HolePurpose, type ProductionResult } from '../src/production/types';
import { ANSWERS, base, chest, ownBody, SEEN, seenBase, SIDE_BOX, wall, wardrobeRail, type OwnBody } from './own-bodies';
import { AZI } from './harness.mjs';
import { catalog, edges, ownProject, ownResolved } from './own-construction';
import { pageText } from './page-text';
import { corp, project } from './production-fixtures';

const INFO = { projectNumber: 'OF-2026-0001', versionNo: 1, day: '2026-12-25', companyName: 'Firma de probă' };
const list = (r: ProductionResult): OrderList => orderList(r.model, r.plan, r.rules, r.construction);
const pieces = (r: ProductionResult, purpose: HolePurpose): number => r.model.parts.reduce((n, p) => n + p.quantity * p.ops.filter((o) => o.kind === 'HOLE' && o.purpose === purpose).length, 0);
const cell = (html: string, title: string): string[][] => [...(html.split(`<h3>${title}</h3>`)[1] ?? '').split('</table>')[0].matchAll(/<tr>(.*?)<\/tr>/g)].map((m) => [...m[1].matchAll(/<t[dh][^>]*>(.*?)<\/t[dh]>/g)].map((x) => pageText(x[1])));

describe('ce se cumpara si se pune de mana', () => {
  it('coltarele de suspendare: o pereche la fiecare corp agatat, dupa sablon; cand pretul nu le are, se spune', () => {
    const two = ownProject([{ ...wall(), cantitate: 2 }, base()], SEEN), row = (r: ProductionResult) => hardwareTotals(r.model, r.rules).filter((h) => h.kind === 'HANGER');
    expect(row(two).map((h) => [h.unit, h.count, h.drilled, h.notPriced])).toEqual([['PAIR', 2, false, undefined]]);
    const without = { ...catalog, feronerie: (catalog.feronerie as { id: string }[]).map((f) => (f.id === 'agatator_suspendat' ? { ...f, activ: false } : f)) };
    expect(row(ownProject([wall()], SEEN, 'bucatarie', without)).map((h) => [h.count, h.notPriced])).toEqual([[1, 'PRICE']]);
    expect(productionSheetsHtml(two, INFO, ['CABINETS'])).toMatch(/Colțar de suspendare[\s\S]{0,60}<td class="n b">1 pereche/);
  });
  it('suportii politelor fara gauri in program raman pe lista, dupa sablon, cati sunt si in pret', () => {
    const c = base({ polite: 2 }), at = (holes: string) => ownProject([c], { ...ANSWERS, shelves: { ...(ANSWERS as { shelves?: object }).shelves, holes } }, 'bucatarie'), row = (r: ProductionResult) => hardwareTotals(r.model, r.rules).filter((h) => h.kind === 'SHELF_PIN');
    expect([row(at('AROUND')).map((h) => [h.count, h.drilled]), row(at('NONE')).map((h) => [h.count, h.drilled])]).toEqual([[[8, true]], [[8, false]]]);
    const none = at('NONE'), inside = at('AROUND').model.cabinets[0].hardware.filter((h) => h.kind === 'SHELF_PIN').map((h) => h.position[1]);
    expect(none.model.parts.some((p) => p.ops.some((o) => o.kind === 'HOLE' && o.purpose === 'SHELF_PIN'))).toBe(false);
    /* la inaltimea politei, ca sa se vada si in 3D unde vin; fisa de montaj cere mai departe potrivirea de mana */
    expect(none.model.cabinets[0].hardware.filter((h) => h.kind === 'SHELF_PIN').map((h) => h.position[1])).toEqual(inside);
    const html = productionSheetsHtml(none, INFO, ['CABINETS']);
    expect(html).toMatch(/Suport de poliță[\s\S]{0,80}<td class="n b">8/);
    expect(html).toContain('Polițele nu au suporți în program');
    /* fara regulile firmei, ca pana acum */
    expect(row(project([corp('buc_baza', { polite: 2 })], { shelves: { holes: 'NONE' } }))).toEqual([]);
  });
  it('burghiele bucselor de la fronturile sertarelor sunt si ele pe lista de pregatit', () => {
    const rows = cell(productionSheetsHtml(ownBody('chest'), INFO, ['SUMMARY']), 'Burghiele de pregătit').filter((x) => x[4]?.includes('de mână'));
    expect(rows).toEqual([['Ø20', 'în placă', 'până la 11,5 mm', '6', 'bucșele fronturilor de sertar, de mână'], ['Ø5', 'în placă', 'străpunge placa', '6', 'șuruburile acestor bucșe, prin fața cutiei, de mână']]);
    expect(cell(productionSheetsHtml(ownBody('base'), INFO, ['SUMMARY']), 'Burghiele de pregătit').some((x) => x[4]?.includes('bucșe'))).toBe(false);
  });
  it('locul masinii de spalat: frontul e tot ce are in lista, deci traversa si plinta se spun', () => {
    const front = corp('buc_front_masina_vase', { latime: 597, inaltime: 747, adancime: 18 }), said = (r: ProductionResult) => r.model.issues.filter((i) => i.code === 'DISHWASHER_PLACE');
    const [i] = said(ownProject([base(), front], ANSWERS));
    expect([i.severity, i.cabinetNo, i.params, i.message]).toEqual(['WARN', 'C2', { width: 600, rail: 80 }, 'Locul mașinii de spălat are aici doar frontul. Traversa de 600 × 80 mm de sub blat, plinta de 600 mm din fața mașinii și blatul de deasupra ei nu sunt nici în listă, nici în preț: adăugați-le separat.']);
    expect([said(project([front])).length, said(ownProject([corp('buc_front_frigider')], ANSWERS)).length]).toEqual([0, 0]);
  });
  it('fronturile frigiderului: rostul firmei intre ele si pana la usa de deasupra; ies egale, deci se spune ca le hotaraste aparatul', () => {
    const fronts = (section: Record<string, unknown> | null, gapMm: number) => {
      const cabinet = corp('buc_front_frigider', { latime: 600 - gapMm, inaltime: 1780 - gapMm, usi: 2 }), r = section ? ownProject([cabinet], { ...ANSWERS, ...section }) : project([cabinet]), [p] = r.model.parts;
      const at = p.frames.map((frame) => boxOf({ frame, length: p.length, width: p.width, thickness: p.thickness })).sort((a, b) => a.min[1] - b.min[1]);
      return { height: p.length, between: at[1].min[1] - at[0].max[1], total: at[1].max[1] - at[0].min[1], said: r.model.issues.filter((i) => i.code === 'FRIDGE_FRONTS').map((i) => [i.severity, i.cabinetNo, i.message]) };
    };
    const WAITS = [['WARN', 'C1', 'Provizoriu: fronturile frigiderului ies aici egale. Luați înălțimea fiecăruia din fișa aparatului, înainte de tăiere.']];
    for (const [gapMm, height] of [[2, 888], [3, 887], [4, 886], [5, 885]]) expect(fronts({ construction: { fronts: { gapMm } } }, gapMm), `rost ${gapMm}`).toEqual({ height, between: gapMm, total: 2 * height + gapMm, said: WAITS });
    expect(fronts(null, 3).said).toEqual([]);
    /* un singur front nu are cu cine sa fie egal */
    expect(ownProject([corp('buc_front_frigider', { usi: 1 })], ANSWERS).model.issues.some((i) => i.code === 'FRIDGE_FRONTS')).toBe(false);
  });
  it('panoul si umplerea puse ca piese separate au cantul si cota de taiere ale celor prinse de corp', () => {
    const cut = (r: ProductionResult, kind: string) => r.model.parts.filter((p) => p.kind === kind).map((p) => [edges(p), p.length, p.width, p.cutLength, p.cutWidth]);
    const attached = ownProject([base({ optiuni: { lateralaVazutaSt: true, umplereDr: 50 } })], ANSWERS), [[, l, w]] = cut(attached, 'END_PANEL'), [[, fl, fw]] = cut(attached, 'FILLER');
    const alone = ownProject([corp('panou_capat', { inaltime: l, latime: w }), corp('panou_umplere', { inaltime: fl, latime: fw })], ANSWERS);
    expect(cut(alone, 'END_PANEL')).toEqual(cut(attached, 'END_PANEL'));
    expect(cut(alone, 'FILLER')).toEqual(cut(attached, 'FILLER'));
  });
});

describe('necesarul si rezerva', () => {
  it('la pornire 15 % la placi, rotunjit la placa intreaga, si 10 % la cant; necesarul ramane langa', () => {
    const r = ownBody('chest'), { sheets, bands, extra } = list(r);
    expect(extra).toEqual({ sheetsPct: 15, bandPct: 10 });
    expect(sheets.map((s) => [s.thickness, s.sheets, s.withExtra])).toEqual([[18, 1, 2], [2.5, 1, 2]]);
    expect(bands.map((b) => [b.band, b.bandMm, b.metres, b.withExtra, b.code])).toEqual([['2', 2, 6.26, 6.89, '22/2_PREF1'], ['0.4', 1, 13.5, 14.85, '22/1_PREF1']]);
    /* necesarul nu se schimba: e cel din plan */
    expect(sheets.map((s) => s.sheets)).toEqual(r.plan.materials.map((m) => m.sheetCount));
  });
  it('procentele firmei: 0 = exact necesarul; fractiile se rotunjesc in sus, niciodata in jos', () => {
    const at = (extraSheetsPct: number, extraBandPct: number) => list(ownProject([base(), chest()], { ...ANSWERS, lists: { extraSheetsPct, extraBandPct } }, 'dormitor'));
    const none = at(0, 0);
    expect([none.sheets.every((s) => s.withExtra === s.sheets), none.bands.every((b) => b.withExtra === b.metres)]).toEqual([true, true]);
    for (const [a, b] of [[1, 1], [7, 3], [50, 25], [100, 100]] as const) {
      const o = at(a, b);
      for (const s of o.sheets) expect([s.sheets * (1 + a / 100) <= s.withExtra! + 1e-6, s.withExtra! - s.sheets * (1 + a / 100) < 1, Number.isInteger(s.withExtra)]).toEqual([true, true, true]);
      for (const x of o.bands) expect([x.metres * (1 + b / 100) <= x.withExtra! + 1e-6, x.withExtra! - x.metres * (1 + b / 100) < 0.01 + 1e-6]).toEqual([true, true]);
    }
  });
  it('codurile cantului sunt cele din lista firmei', () => {
    /* fara cod scris de firma, codul urmeaza cantul ei: banda si frezarea lui */
    const thin = list(ownProject([base()], { ...ANSWERS, construction: { bands: { thinMm: 0.4, premillMm: 0 } } })).bands;
    expect(thin.map((b) => b.code)).toEqual(['22/2', '22/0.4']);
    const { bands } = list(ownProject([base()], { ...ANSWERS, lists: { bandThin: 'SUBTIRE_1', bandThick: 'GROS_2' } }));
    expect(bands.map((b) => [b.band, b.code])).toEqual([['2', 'GROS_2'], ['0.4', 'SUBTIRE_1']]);
  });
  it('prima fisa le scrie pe amandoua, cu procentul in capul coloanei', () => {
    const html = productionSheetsHtml(ownBody('chest'), INFO, ['SUMMARY']), [head, ...rows] = cell(html, 'Materiale'), [bandHead, ...bandRows] = cell(html, 'Cant');
    expect(head.slice(4, 6)).toEqual(['Plăci din plan', 'De comandat, cu 15 %']);
    expect(rows.map((x) => x.slice(4, 6))).toEqual([['1', '2'], ['1', '2']]);
    expect(bandHead.slice(3)).toEqual(['Metri', 'De comandat, cu 10 %']);
    const exact = productionSheetsHtml(ownProject([base()], { ...ANSWERS, lists: { extraSheetsPct: 0, extraBandPct: 0 } }), INFO, ['SUMMARY']);
    expect([cell(exact, 'Materiale')[0][5], cell(exact, 'Cant')[0][4]]).toEqual(['De comandat', 'De comandat']);
    expect(bandRows.map((x) => x.slice(1))).toEqual([['2 mm, la placa de 18', '22/2_PREF1', '6,26', '6,89'], ['1 mm, la placa de 18', '22/1_PREF1', '13,5', '14,85']]);
  });
  it('fara regulile firmei nu exista rezerva, cod sau alta grosime: lista dinainte', () => {
    const r = project([corp('buc_baza')]), o = list(r);
    expect(o).toEqual(orderList(r.model, r.plan));
    expect(['extra' in o, o.sheets.some((s) => 'withExtra' in s), o.bands.some((b) => 'withExtra' in b || 'code' in b || 'bandMm' in b), o.hardware.some((h) => 'hidden' in h)]).toEqual([false, false, false, false]);
    const html = productionSheetsHtml(r, INFO, ['SUMMARY']);
    expect([cell(html, 'Materiale')[0].slice(4), html.includes('<h3>Cant</h3>')]).toEqual([['Plăci', 'Folosit', 'Tăietură (m)'], false]);
  });
});

describe('feroneria noua', () => {
  const count = (r: ProductionResult, kind: string): number => list(r).hardware.filter((h) => h.kind === kind).reduce((n, h) => n + h.count, 0);
  it('cate prinderi, atatea carcase si suruburi gaurite; un excentric la o carcasa', () => {
    for (const name of ['base', 'seen', 'wall', 'chest', 'zones', 'column', 'wardrobe', 'all'] as OwnBody[]) {
      const r = ownBody(name);
      expect([name, count(r, 'SEEN_JOINT'), count(r, 'RAFIX'), count(r, 'CONFIRMAT'), count(r, 'CAM'), count(r, 'DOWEL')])
        .toEqual([name, pieces(r, 'SEEN_CUP'), pieces(r, 'RAFIX_HOUSING'), pieces(r, 'CONFIRMAT_FACE'), pieces(r, 'CAM'), pieces(r, 'DOWEL_FACE')]);
      expect([name, pieces(r, 'SEEN_SCREW'), pieces(r, 'RAFIX_BOLT')]).toEqual([name, pieces(r, 'SEEN_CUP'), pieces(r, 'RAFIX_HOUSING')]);
    }
    expect([count(ownBody('seen'), 'SEEN_JOINT'), count(ownBody('zones'), 'RAFIX'), count(ownBody('base'), 'CONFIRMAT')]).toEqual([4, 8, 12]);
  });
  it('bolturile de alta lungime decat cea obisnuita au randul lor, cu lungimea; cele de 34 raman ca pana acum', () => {
    const bolts = (r: ProductionResult) => list(r).hardware.filter((h) => h.kind === 'CAM_BOLT').map((h) => [h.size, h.count]), cams = (joinery: Record<string, unknown>) => ownProject([chest(700)], { ...ANSWERS, joinery: { ...ANSWERS.joinery, seen: 'SAME', system: 'CAM', ...joinery } } as never, 'dormitor');
    const usual = bolts(cams({})), two = bolts(cams({ boxCamDistanceMm: 24 }));
    expect([usual.length, usual[0][0]]).toEqual([1, null]);
    expect(two.map(([size]) => size)).toEqual([24, null]);
    expect(two.reduce((n, [, count]) => n + Number(count), 0)).toBe(usual[0][1]);
    expect(bolts(project([corp('buc_baza')])).every(([size]) => size === null)).toBe(true);
  });
  it('doua corpuri la fel cer de doua ori mai multa; randurile stau in ordinea felurilor', () => {
    const one = ownProject([seenBase()], SEEN), two = ownProject([{ ...seenBase(), cantitate: 2 }], SEEN);
    for (const kind of ['SEEN_JOINT', 'CONFIRMAT', 'HINGE'] as const) expect([kind, count(two, kind)]).toEqual([kind, 2 * count(one, kind)]);
    const order = list(ownBody('all')).hardware.map((h) => HARDWARE_KINDS.indexOf(h.kind));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
});

describe('glisierele ascunse', () => {
  const runners = (r: ProductionResult) => list(r).hardware.filter((h) => h.kind === 'RUNNER');
  it('un rand pe lungime, in perechi, cu codul lungimii; dupa sablon, fara cod', () => {
    expect(runners(ownBody('narrow'))).toMatchObject([{ hidden: true, article: '433.03.755', size: 500, unit: 'PAIR', count: 3, drilled: true }]);
    const [template] = runners(ownBody('startChest'));
    expect(template).toMatchObject({ hidden: true, size: 500, unit: 'PAIR', count: 3, drilled: false });
    expect('article' in template).toBe(false);
  });
  it('codul fiecarei lungimi; la 270 nu avem unul', () => {
    const r = ownBody('narrow'), c = r.model.cabinets[0], item = c.hardware.find((h) => h.kind === 'RUNNER')!, rules = { runners: { ball: 'MATRIX_UM_A30' as const } };
    expect([270, 300, 350, 400, 450, 500, 550].map((size) => runnerFacts( c, { ...item, size }, rules)?.article))
      .toEqual([undefined, '433.03.751', '433.03.752', '433.03.753', '433.03.754', '433.03.755', '433.03.756']);
  });
  it('sertarul care se deschide prin apasare are alt sir de coduri; pe lista furnizorului sta pe randul lui', () => {
    const push = (latime = 700) => ({ ...chest(latime), optiuni: { deschidere: 'push' } }), r = ownProject([push()], ANSWERS, 'dormitor');
    expect(runners(r)).toMatchObject([{ hidden: true, push: true, article: '433.03.775', size: 500, count: 3 }]);
    expect(runners(r)[0]).not.toHaveProperty('missing');
    const c = r.model.cabinets[0], item = c.hardware.find((h) => h.kind === 'RUNNER')!, matrix = { runners: { ball: 'MATRIX_UM_A30' as const } };
    expect([270, 300, 350, 400, 450, 500, 550].map((size) => runnerFacts(c, { ...item, size }, matrix)?.article ?? runnerFacts(c, { ...item, size }, matrix)?.missing))
      .toEqual(['PUSH', '433.03.771', '433.03.772', '433.03.773', '433.03.774', '433.03.775', '433.03.776']);
    /* fara glisiera confirmata nu se stie nici codul acesta, iar articolul obisnuit nu trece drept el */
    expect(runnerFacts(c, item, { runners: { ball: 'TEMPLATE' as never } })).toMatchObject({ push: true, missing: 'PUSH' });
    expect(runnerFacts({ ...c, runnerArticle: 'Glisiere Matrix UM A30 500 mm' }, item, matrix)).toHaveProperty('priced');
    expect(runnerFacts({ ...c, runnerArticle: 'Glisiere Matrix UM A30 push 500 mm' }, item, matrix)).not.toHaveProperty('priced');
    /* sertarul lat cere si sarcina mare: codul lui tot lipseste */
    expect(runners(ownProject([push(1000)], ANSWERS, 'dormitor'))).toMatchObject([{ push: true, missing: 'HEAVY' }]);
    /* lista furnizorului: doua corpuri cu acelasi articol in pret, doar unul prin apasare */
    const needs = (corpuri: Record<string, unknown>[], rules?: ProductionRulesInput) => {
      const { feronerie } = supplyNeedsForDraft({ camere: [{ id: 'cam', nume: 'Dormitor', tip: 'dormitor' }], corpuri: corpuri.map((x, i) => ({ ...x, id: `k${i}`, cameraId: 'cam' })) }, { catalog, resolved: ownResolved(ANSWERS) } as never, '2026-12-25', rules);
      return Object.values(feronerie as unknown as Record<string, { nume: string; cod: string; buc: number }[]>).flat().filter((x) => /glisier/i.test(x.nume)).map((x) => [/apăsare/.test(x.nume), x.buc, x.cod, /cod lipsă/.test(x.nume)]);
    };
    const [usual] = needs([chest(700)], ANSWERS);
    expect(usual.slice(0, 2)).toEqual([false, 3]);
    expect(needs([chest(700), push()], ANSWERS)).toEqual([usual, [true, 3, '433.03.775', false]]);
    expect(needs([push()], ANSWERS)).toEqual([[true, 3, '433.03.775', false]]);
    expect(needs([push()])).toEqual([[true, 3, '', true]]);
  });
  it('articolul din pret se spune alaturi, ca nepotrivirea sa se vada', () => {
    const r = ownBody('narrow'), cabinets = r.model.cabinets.map((c) => ({ ...c, runnerArticle: 'Glisieră fără nume 500' }));
    expect(hardwareTotals({ cabinets, parts: r.model.parts }, r.rules).filter((h) => h.kind === 'RUNNER')).toMatchObject([{ hidden: true, priced: 'Glisieră fără nume 500' }]);
    /* chiar glisiera confirmata, la lungimea ei: numele nu se mai repeta; la alta lungime se spune */
    const row = (name: string) => hardwareTotals({ cabinets: r.model.cabinets.map((c) => ({ ...c, runnerArticle: name })), parts: r.model.parts }, r.rules).find((h) => h.kind === 'RUNNER')!;
    expect(row('Glisiere Häfele Matrix UM A30, amortizare — 500 mm')).not.toHaveProperty('priced');
    expect(row('Glisiere Häfele Matrix UM A30, amortizare — 450 mm')).toHaveProperty('priced');
  });
  it('cu cutia pe glisiere cu bile, cu laterale de metal sau fara regulile firmei nu e nimic ascuns', () => {
    for (const box of ['BALL', 'METAL']) {
      const rows = runners(ownProject([corp('dor_comoda', { latime: 800, inaltime: 750, adancime: 530, sertare: 3, ...(box === 'METAL' ? { optiuni: { tipSertar: 'tandembox' } } : {}) })], { ...ANSWERS, construction: { drawers: { box } } }, 'dormitor'));
      expect([box, rows.length > 0, rows.some((h) => h.hidden)]).toEqual([box, true, false]);
    }
    expect(runners(project([chest() as never])).some((h) => 'hidden' in h)).toBe(false);
  });
  it('de la 800 mm latime si sub cuptor glisiera obisnuita nu e buna: niciun cod, ci motivul', () => {
    const wide = (latime: number) => runners(ownProject([chest(latime)], ANSWERS, 'dormitor'));
    expect(wide(799)).toMatchObject([{ hidden: true, article: '433.03.755' }]);
    for (const latime of [800, 1000]) { const [row] = wide(latime); expect([latime, row.missing, 'article' in row, row.count]).toEqual([latime, 'HEAVY', false, 3]); }
    for (const name of ['ovenBase', 'ovenDrawer'] as OwnBody[]) expect([name, runners(ownBody(name)).map((h) => [h.missing, h.article])]).toEqual([name, [['UNDER_OVEN', undefined]]]);
    /* in corpul lat cu despartitor conteaza coloana sertarului */
    expect(runners(ownBody('zones')).map((h) => h.missing)).toEqual([undefined]);
    /* pe hartie: la corp si pe prima fisa, fara codul glisierei obisnuite. Gaurile din program sunt ale ei, unde cutia are loc */
    const heavy = 'cod lipsă: cereți furnizorului glisieră pentru sarcină mare', oven = 'cod lipsă: cereți furnizorului glisieră pentru sertarul de sub cuptor';
    const said: [OwnBody, string, string, boolean][] = [['chest', heavy, 'Glisiere ascunse, 500 mm', true], ['ovenDrawer', oven, 'Glisiere ascunse, 500 mm', true], ['ovenBase', oven, 'Glisiere, 500 mm', false]];
    for (const [name, text, title, drilled] of said) {
      const r = ownBody(name), page = productionSheetsHtml(r, INFO, ['CABINETS']), rows = cell(productionSheetsHtml(r, INFO, ['SUMMARY']), 'Feronerie de lămurit înainte de comandă');
      expect([name, page.includes(text), /433\.03\./.test(page), rows.some((x) => x[0] === title && x[2].startsWith(text))]).toEqual([name, true, false, true]);
      expect([name, page.includes('sunt ale glisierei obișnuite, verificați-le după fișa celei cerute')]).toEqual([name, drilled]);
    }
  });
  it('sub cuptorul de sub blat cutia nu are loc: glisiera se cere, placile cutiei nu sunt in lista, iar felul ei nu se presupune', () => {
    const r = ownBody('ovenBase'), [row] = runners(r);
    expect([r.model.cabinets[0].drawers.map((d) => !!d.noBox), r.model.parts.filter((p) => p.kind.startsWith('BOX_')).length]).toEqual([[true], 0]);
    expect([row.count, row.unit, row.hidden, row.side, row.drilled]).toEqual([1, 'PAIR', undefined, undefined, false]);
    expect('fittings' in list(r)).toBe(false);
  });
  it('sub cuptor e doar sertarul lipit de nisa lui; frigiderul nu are cuptor deasupra', () => {
    const slot = (index: number, y0: number, y1: number, over: Partial<DrawerSlot> = {}): DrawerSlot => ({ index, column: 0, y0, y1, innerX0: 18, innerX1: 582, system: 'BALL_SLIDE', ...over }), niche = { y0: 700, y1: 1290 };
    const at = (drawers: DrawerSlot[], more: object = {}) => drawers.map((d) => runnerReason({ G: 18, drawers, niche, ...more }, d.index));
    expect(at([slot(0, 0, 300), slot(1, 300, 690)])).toEqual([null, 'UNDER_OVEN']);
    expect(at([slot(0, 1300, 1600)])).toEqual([null]);
    expect(at([slot(0, 0, 300)], { doors: [{ x0: 0, x1: 600, y0: 303, y1: 690 }] })).toEqual([null]);
    expect(at([slot(0, 1810, 2000)], { niche: { y0: 18, y1: 1798 } })).toEqual([null]);
    expect(at([slot(0, 300, 690, { system: 'BOX_SYSTEM' })])).toEqual([null]);
    expect([runnerWidth({ G: 18 }, slot(0, 0, 1)), at([slot(0, 0, 1, { innerX1: 782 })], { niche: null }), runnerReason({ G: 18, drawers: [], niche }, undefined)]).toEqual([600, ['HEAVY'], null]);
  });
  it('nisa care sta pe fund e a frigiderului, cea de mai sus e a cuptorului; corpul fara aparat nu are', () => {
    const oven = (name: OwnBody) => { const c = ownBody(name).model.cabinets[0]; return c.niche && isOvenNiche(c); };
    expect((['column', 'ovenDrawer', 'ovenBase', 'fridge', 'base', 'chest'] as OwnBody[]).map(oven)).toEqual([true, true, true, false, undefined, undefined]);
    expect('niche' in project([corp('buc_coloana')]).model.cabinets[0]).toBe(false);
  });
  it('cutia si articolul din pret: ce se taie, ce e in pret si, cand nu se potrivesc, scris clar', () => {
    /* catalogul platformei are glisiera ascunsa; cutia ceruta e cea cu glisiere cu bile */
    const [ball] = runners(ownBody('ball'));
    expect([ball.side, ball.hidden, ball.mismatch, /Matrix UM A30/.test(ball.priced ?? '')]).toEqual([true, undefined, 'HIDDEN', true]);
    const named = (r: ProductionResult, runnerArticle: string) => hardwareTotals({ cabinets: r.model.cabinets.map((c) => ({ ...c, runnerArticle })), parts: r.model.parts }, r.rules).find((h) => h.kind === 'RUNNER')!;
    expect(named(ownBody('narrow'), 'Glisiere cu bile, 500 mm')).toMatchObject({ hidden: true, priced: 'Glisiere cu bile, 500 mm', mismatch: 'SIDE' });
    for (const [r, name] of [[ownBody('narrow'), 'Glisieră 500'], [ownBody('ball'), 'Glisieră 500'], [ownBody('ball'), 'Glisiere cu bile, 450 mm']] as const) expect([name, 'mismatch' in named(r, name)]).toEqual([name, false]);
    const page = productionSheetsHtml(ownBody('ball'), INFO, ['CABINETS']), first = cell(productionSheetsHtml(ownBody('ball'), INFO, ['SUMMARY']), 'Feronerie de lămurit înainte de comandă');
    for (const text of ['Glisiere cu bile, 450 mm', 'în preț: Glisiere sub sertar', 'nu se potrivesc: cutia e tăiată pentru glisiere cu bile, iar în preț sunt glisiere ascunse']) expect([text, page.includes(text), first.some((x) => x.join(' ').includes(text))]).toEqual([text, true, true]);
  });
  it('felul glisierei se citeste din numele ei doar cand numele il spune', () => {
    const names: [string, ReturnType<typeof runnerMount>][] = [
      ['Glisiere sub sertar Matrix UM A30, amortizare — 400 mm', 'HIDDEN'], ['Glisieră ascunsă 500', 'HIDDEN'], ['TANDEM 560H 500', 'HIDDEN'], ['Quadro V6', 'HIDDEN'], ['Glisiere cu bile 45 mm', 'SIDE'], ['Glisieră cu role 500', 'SIDE'],
      ['Tandembox 500', null], ['Glisiere cu amortizare 500', null], ['Glisieră ascunsă sau cu bile', null], ['', null],
    ];
    expect(names.map(([name]) => [name, runnerMount(name)])).toEqual(names);
    expect(runnerMount(undefined)).toBe(null);
    /* aceeasi intrebare pentru fise, lista si avertizare: articolul se monteaza altfel decat cere cutia sertarului? */
    const at = (body: Parameters<typeof ownBody>[0], article: string | null, change: Record<string, unknown> = {}): ReturnType<typeof runnerMismatch> => { const c = { ...ownBody(body).model.cabinets[0], ...change }; return runnerMismatch(c, c.drawers[0].index, article); };
    expect([at('narrow', 'Glisiere cu bile'), at('narrow', 'Glisiere ascunse'), at('narrow', 'Glisieră 500'), at('narrow', null)]).toEqual(['SIDE', null, null, null]);
    expect([at('ball', 'Glisiere ascunse'), at('ball', 'Glisiere cu bile'), at('ball', 'Set glisiere G45')]).toEqual(['HIDDEN', null, null]);
    /* setul metalic are glisiera lui; sub cuptor inca nu se stie care vine */
    expect([at('narrow', 'Glisiere cu bile', { boxKind: 'METAL' }), at('ovenBase', 'Glisiere cu bile'), runnerMismatch(ownBody('narrow').model.cabinets[0], undefined, 'Glisiere cu bile')]).toEqual([null, null, null]);
  });
  it('cutia o spune modelul: ecranul nu are nevoie de lista de piese', () => {
    const { model, rules } = ownBody('chest');
    expect(hardwareTotals({ cabinets: model.cabinets }, rules)).toEqual(hardwareTotals(model, rules));
    expect(hardwareTotals({ cabinets: model.cabinets }, rules).find((h) => h.kind === 'RUNNER')).toMatchObject({ hidden: true, missing: 'HEAVY' });
  });
});

describe('glisiera careia ii lipseste o gaura', () => {
  /* prima imbinare la 37 mm, adica exact unde vine prima gaura a glisierei: excentricul ii ia locul */
  const CAMS = { ...ANSWERS, joinery: { ...ANSWERS.joinery, system: 'ECCENTRIC', grid: 'SNAP32', frontMm: 37, rearMm: 20, dowels: 'RAILS' }, runners: { ball: 'MATRIX_UM_A30' } };
  it('se prinde in celelalte gauri: nu e „după șablon”, iar pagina corpului trimite la avertizarea care spune ce gaura lipseste', () => {
    const r = ownProject([corp('buc_sertare', { latime: 600, optiuni: { tipSertar: 'bile' } })], CAMS), short = r.model.issues.filter((i) => i.code === 'RUNNER_NO_ROOM');
    expect(short.length).toBeGreaterThan(0);
    const c = r.model.cabinets[0], states = c.hardware.filter((h) => h.kind === 'RUNNER').map((h) => [h.drawer! + 1, runnerHoles(c, h, r.model.parts)] as const);
    for (const [drawer, state] of states) expect([drawer, state]).toEqual([drawer, short.some((i) => i.params!.drawer === drawer) ? 'SOME' : 'ALL']);
    /* in lista de feronerie toate stau pe un rand, cu gaurile in program, o pereche la sertar */
    expect(hardwareTotals(r.model, r.rules).filter((h) => h.kind === 'RUNNER').map((h) => [h.drilled, h.count])).toEqual([[true, c.drawers.length]]);
    const rows = cell(productionSheetsHtml(r, INFO, ['CABINETS']), 'Feroneria unui corp și găurile ei').filter((x) => x[0].startsWith('Glisiere'));
    expect(rows.some((x) => /^Ø5 × 13 mm.*; nu toate au loc: vedeți „De verificat la acest corp”$/.test(x[2]))).toBe(true);
    expect(rows.some((x) => x[2].includes('șablon'))).toBe(false);
  });
  it('fara nicio gaura in program ramane „după șablon”; fara regulile firmei nu se schimba nimic', () => {
    const none = ownProject([chest(700)], { ...ANSWERS, runners: { ball: 'TEMPLATE' } }, 'dormitor'), c = none.model.cabinets[0];
    expect(new Set(c.hardware.filter((h) => h.kind === 'RUNNER').map((h) => runnerHoles(c, h, none.model.parts)))).toEqual(new Set(['NONE']));
    expect(hardwareTotals(none.model, none.rules).filter((h) => h.kind === 'RUNNER').every((h) => !h.drilled)).toBe(true);
    /* corpul vechi, cu glisiera insemnata ca neterminata: randul ramane cel dinainte */
    const old = project([corp('dor_comoda')], { runners: { ball: 'BALL_45' } }), marked = { ...old.model, cabinets: old.model.cabinets.map((x) => ({ ...x, hardware: x.hardware.map((h) => (h.kind === 'RUNNER' ? { ...h, drilled: false } : h)) })) };
    expect(hardwareTotals(marked, old.rules).filter((h) => h.kind === 'RUNNER').every((h) => !h.drilled)).toBe(true);
    expect(productionSheetsHtml({ ...old, model: marked }, INFO, ['CABINETS'])).not.toContain('nu toate au loc');
  });
});

describe('ce nu are articol sau cod', () => {
  const kinds = (r: ProductionResult) => list(r).hardware.filter((h) => h.notPriced).map((h) => [h.kind, h.count, h.notPriced]);
  it('prinderea demontabila si Rafix sunt numarate si spuse ca nu au articol; felurile obisnuite, nu', () => {
    expect([kinds(ownBody('seen')), kinds(ownBody('zones')), kinds(ownBody('base'))]).toEqual([[['SEEN_JOINT', 4, 'CATALOG']], [['RAFIX', 8, 'CATALOG']], []]);
    /* ce lipseste din pret spune modelul, nu felul piesei */
    const r = ownBody('zones'), told = (noArticle: string[]) => ({ ...r, model: { ...r.model, cabinets: r.model.cabinets.map((c) => ({ ...c, noArticle })) } }) as unknown as ProductionResult;
    expect([kinds(told(['CONFIRMAT'])).map(([kind, , why]) => [kind, why]), kinds(told([]))]).toEqual([[['CONFIRMAT', 'PRICE']], []]);
    const page = productionSheetsHtml(r, INFO, ['CABINETS']), rows = cell(productionSheetsHtml(r, INFO, ['SUMMARY']), 'Feronerie de lămurit înainte de comandă');
    expect(page).toMatch(/Prindere Rafix<div[^>]*>fără articol în catalog</);
    expect(rows.find((x) => x[0] === 'Prindere Rafix')).toEqual(['Prindere Rafix', '8 buc.', 'fără articol în catalog', 'C1']);
  });
  it('excentricul care nu ajunge in pret, fiindca firma nu il are in catalog: „nu e în preț”, cu numarul lui', () => {
    /* politele fixe la aceeasi inaltime pe cele doua parti ale despartitorului cer excentric; cu el in catalog nu e nimic de spus */
    const bare = { ...catalog, consumabile: catalog.consumabile.filter((x: { id: string }) => !x.id.startsWith('minifix_')) };
    const r = ownProject([wardrobeRail()], {}, 'dormitor', bare), told = kinds(r);
    expect([told, kinds(ownProject([wardrobeRail()], {}, 'dormitor'))]).toEqual([[['CAM', 6, 'PRICE'], ['CAM_BOLT', 6, 'PRICE']], []]);
    const page = productionSheetsHtml(r, INFO, ['CABINETS']), rows = cell(productionSheetsHtml(r, INFO, ['SUMMARY']), 'Feronerie de lămurit înainte de comandă');
    expect(rows.slice(1).map((x) => [x[1], x[2]])).toEqual(told.map(([, count]) => [`${count} buc.`, 'nu e în preț']));
    expect([page.match(/>nu e în preț</g)?.length, /fără articol/.test(page)]).toEqual([2, false]);
  });
  it('bucsele fronturilor: doua la un front cu cutie din placa, dupa numarul de corpuri; la sertarul metalic niciuna', () => {
    const { model } = ownBody('chest');
    expect([frontBushings(model.parts, model.cabinets[0]), list(ownBody('chest')).fittings]).toEqual([6, [{ kind: 'FRONT_BUSHING', count: 6, cabinets: [{ id: 'k1', no: 'C1', count: 6 }] }]]);
    expect(looseFittings(ownProject([{ ...chest(700), cantitate: 2 }], ANSWERS, 'dormitor').model)[0].count).toBe(12);
    const metal = ownProject([corp('dor_comoda', { latime: 700, inaltime: 750, adancime: 530, sertare: 3, optiuni: { tipSertar: 'tandembox' } })], SIDE_BOX, 'dormitor');
    expect(['fittings' in list(metal), 'fittings' in list(ownBody('base'))]).toEqual([false, false]);
    const rows = cell(productionSheetsHtml(ownBody('chest'), INFO, ['SUMMARY']), 'Feronerie de lămurit înainte de comandă');
    expect(rows.at(-1)).toEqual(['Bucșă pentru front de sertar, Ø20 × 11,5 mm', '6 buc.', 'cod lipsă: cereți-l furnizorului', 'C1']);
    expect(productionSheetsHtml(ownBody('chest'), INFO, ['CABINETS'])).toMatch(/Bucșă pentru front de sertar, Ø20 × 11,5 mm<div[^>]*>cod lipsă: cereți-l furnizorului<\/div><\/td><td class="n b">6 buc\.</);
  });
  it('corpul la care nu e nimic de lamurit nu are tabelul; fara regulile firmei nu exista nici el, nici bucsele', () => {
    expect(productionSheetsHtml(ownBody('base'), INFO)).not.toContain('Feronerie de lămurit');
    const r = project([chest() as never]), o = list(r);
    expect(['fittings' in o, o.hardware.some((h) => 'notPriced' in h || 'missing' in h || 'side' in h || 'priced' in h)]).toEqual([false, false]);
    expect(productionSheetsHtml(r, INFO)).not.toMatch(/Feronerie de lămurit|Bucșă|cod lipsă|fără articol|nu e în preț/);
  });
});

describe('„Necesarul pe furnizor” spune la fel despre glisierele fara cod', () => {
  type Row = { id: string; nume: string; cod: string; furnizor: string; buc: number; val: number; lungime: number | null };
  const draft = (corpuri: object[]) => ({ camere: [{ id: 'cam', nume: 'Camera', tip: 'bucatarie' }], corpuri: corpuri.map((c, i) => ({ ...c, id: `k${i + 1}`, cameraId: 'cam' })) });
  const chestOf = (latime: number, x: object = {}) => corp('buc_sertare', { latime, inaltime: 750, adancime: 560, sertare: 3, optiuni: { tipSertar: 'bile' }, ...x });
  const oven = () => corp('buc_corp_cuptor', { latime: 600, optiuni: { tipSertar: 'bile' } });
  const all = (feronerie: object): Row[] => Object.values(feronerie as Record<string, Row[]>).flat();
  const both = (corpuri: object[], cat = catalog, resolved: unknown = ownResolved(ANSWERS, cat)) => {
    const plain = supplyNeedsV2({ ...draft(corpuri), extra: [], ajustari: {} } as never, cat as never, { today: AZI, resolved } as never), said = supplyNeedsForDraft(draft(corpuri), { catalog: cat, resolved } as never, AZI);
    return { plain: all(plain.feronerie), said: all(said.feronerie), csv: supplierNeedsCsv(said, { withPrices: false }) };
  };
  const runners = (rows: Row[]) => rows.filter((r) => r.id.startsWith('glisiera_bile')).map((r) => [r.id.split('@')[1] ?? 'cu cod', r.buc, r.lungime]);
  const sum = (rows: Row[]): number => Math.round(rows.reduce((n, r) => n + r.val, 0) * 100) / 100;

  it('sertarele late si cel de sub cuptor ies din randul glisierei obisnuite; pretul total ramane', () => {
    const { plain, said, csv } = both([chestOf(900, { cantitate: 2 }), chestOf(600), oven()]);
    const [[, count, length]] = runners(plain);
    expect(runners(plain)).toEqual([['cu cod', 10, length]]);
    expect(runners(said)).toEqual([['cu cod', 3, length], ['HEAVY', 6, length], ['UNDER_OVEN', 1, length]]);
    expect([count, sum(said)]).toEqual([10, sum(plain)]);
    expect(csv).toContain(`Feronerie;Fără furnizor;Glisieră pentru sarcină mare, ${length} mm (cod lipsă: cereți-l furnizorului);;6;`);
    expect(csv).toContain(`Feronerie;Fără furnizor;Glisieră pentru sertarul de sub cuptor, ${length} mm (cod lipsă: cereți-l furnizorului);;1;`);
    /* aceleasi numere ca pe lista de la „Cumpara materiale” */
    const workshop = hardwareTotals(ownProject([chestOf(900, { cantitate: 2 }), chestOf(600), oven()], ANSWERS).model).filter((h) => h.kind === 'RUNNER');
    expect(workshop.map((h) => [h.missing ?? 'cu cod', h.count, h.size]).sort()).toEqual(runners(said).sort());
  });
  it('cand toate sunt late, randul obisnuit dispare cu totul; restul listei nu se schimba', () => {
    const { plain, said } = both([chestOf(900)]);
    expect(runners(said).map((r) => r[0])).toEqual(['HEAVY']);
    expect(said.filter((r) => !r.id.startsWith('glisiera_bile'))).toEqual(plain.filter((r) => !r.id.startsWith('glisiera_bile')));
  });
  it('fara sertare late nu se schimba nimic; sertarele metalice au glisiera lor', () => {
    for (const corpuri of [[chestOf(600), chestOf(790)], [chestOf(900, { optiuni: { tipSertar: 'tandembox' } })]]) { const { plain, said } = both(corpuri); expect(said).toEqual(plain); }
  });
  it('fara regulile firmei lista e cea dinainte, si la sertarele late', () => {
    const { rules, ...rest } = ownResolved(ANSWERS) as unknown as { rules: Record<string, unknown> }, { construction: _, ...before } = rules;
    const { plain, said } = both([chestOf(900), oven()], catalog, { ...rest, rules: before });
    expect(said).toEqual(plain);
  });
});
