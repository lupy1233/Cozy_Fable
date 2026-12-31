/* Productie: ce a gasit verificarea de tamplarie, de debitare si de fisiere (docs/23). Cate o proba pentru fiecare: usile glisante,
   despartitoarele la cote rotunjite, politele de pe balamale, confirmatul sub panoul de capat, cutiile de sertar, amprenta, limitele. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CABINET_TYPES } from '../src/index';
import { PricingInputError } from '../src/errors';
import { resolveLegacyCatalog } from '../src/v2/catalog-v1';
import * as v2deb from '../src/v2/cut-list';
import { boxOf } from '../src/production/geometry';
import { opsSignature, productionResult } from '../src/production/model';
import { DEFAULT_CUT_SETTINGS, optimizeCutting, optimizeMaterial } from '../src/production/optimizer';
import { firstPlacement, programsFor, type CncProgram } from '../src/production/programs';
import { camDepthFor, resolveProductionRules, type ProductionRulesInput } from '../src/production/rules';
import type { BoardKind, HoleOp, MachiningOp, ProductionMaterial, ProductionPart, ProductionResult } from '../src/production/types';
import { blockedParts } from '../src/production/validate';
import { cncFile, placementText, programProblems } from '../src/production/export/cnc';
import { productionLabelsHtml, productionSheetsHtml, type ProductionDocumentInfo } from '../src/production/export/documents';
import { edgeWords, faceUpLabel } from '../src/production/export/drawing';
import { routerFiles } from '../src/production/export/sheet-dxf';
import { AZI, clona } from './harness.mjs';
import { pageText } from './page-text';
import { corp, offerOf, project, sampleOffer } from './production-fixtures';

type AnyRec = Record<string, any>;
const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'catalog.snapshot.json'), 'utf8')) as AnyRec;
const INFO: ProductionDocumentInfo = { projectNumber: 'OF-0001', versionNo: 2, day: '2026-12-25', companyName: 'Firma de probă' };
const codes = (r: ProductionResult, severity?: string) => [...new Set(r.model.issues.filter((i) => !severity || i.severity === severity).map((i) => i.code))].sort();
const issue = (r: ProductionResult, code: string) => r.model.issues.filter((i) => i.code === code);
const parts = (r: ProductionResult, kind: BoardKind) => r.model.parts.filter((p) => p.kind === kind);
const holes = (p: Pick<ProductionPart, 'ops'>, ...purposes: string[]) => p.ops.filter((o): o is HoleOp => o.kind === 'HOLE' && (!purposes.length || purposes.includes(o.purpose)));
const support = (r: ProductionResult) => r.model.cabinets[0].support;
/* pasajul unui rand de reguli peste mai multe corpuri */
const each = (list: AnyRec[], rules?: ProductionRulesInput) => list.map((c) => project([c], rules));

describe('productie — usi glisante intre fund si capac', () => {
  const dulap = corp('dor_dulap_glisant');
  it('fara cota din fisa sistemului: usa are eroare, deci nici desen, nici cod de bare, nici fisier; corpul e partial', () => {
    const r = project([dulap]), doors = parts(r, 'SLIDING_DOOR');
    expect(support(r)).toBe('PARTIAL');
    expect(issue(r, 'SLIDING_DOOR_SIZE').map((i) => [i.severity, i.partId, i.params])).toEqual([['ERROR', doors[0].id, { opening: 2164 }]]);
    expect([...blockedParts(r.model)]).toEqual([doors[0].id]);
    expect(issue(r, 'SLIDING_DOOR_SIZE')[0].message).toMatch(/2164 mm, cât tot golul.*fișa sistemului cât se scade din înălțime și scrieți în Reguli, fila Producție/);
    /* planul de debitare e hartia de langa fierastrau: spune pe fiecare placa cu usa ca nu se taie inca */
    const stop = `<b>Nu tăiați încă ${doors[0].id}:</b> piesa are o eroare; vedeți „De verificat”.`, sheets = productionSheetsHtml(r, INFO);
    const withDoor = r.plan.materials.flatMap((m) => m.sheets).filter((s) => s.pieces.some((p) => p.partId === doors[0].id)).length;
    expect([sheets.split(stop).length - 1, withDoor > 0]).toEqual([withDoor, true]);
    expect(productionSheetsHtml(project([dulap], { sliding: { heightDeductionMm: 45 } }), INFO)).not.toContain('Nu tăiați încă');
  });
  it('cu cota scrisa: usa se taie mai scunda si sta la mijlocul golului; lista ofertei ramane cum e', () => {
    const before = project([dulap]), r = project([dulap], { sliding: { heightDeductionMm: 45 } }), [door] = parts(r, 'SLIDING_DOOR'), [old] = parts(before, 'SLIDING_DOOR');
    expect(codes(r, 'ERROR')).toEqual([]);
    expect([door.length, door.width, old.length - door.length, old.cutLength - door.cutLength]).toEqual([2119, 891, 45, 45]);
    expect(issue(r, 'SLIDING_DOOR_CUT').map((i) => [i.severity, i.params])).toEqual([['WARN', { cut: 2119, billed: 2164, deduction: 45 }]]);
    /* 18 mm fundul + 22,5 jos si tot atat sus; picioarele ridica tot corpul */
    const cabinet = r.model.cabinets[0], ys = door.frames.map((f) => Math.min(f.origin[1], f.origin[1] + (f.u === '+Y' ? 1 : -1) * door.length)), plinth = Math.min(...parts(r, 'BOTTOM')[0].frames.map((f) => f.origin[1] - (f.n === '-Y' ? 18 : 0)));
    for (const y of ys) expect(y - plinth).toBeCloseTo(18 + 22.5, 1);
    expect(cabinet.H).toBe(2200);
    const cut = (x: unknown) => (v2deb.listaDebitare(offerOf([dulap]), clona(catalog), { azi: AZI, ...(x as object) }) as AnyRec).repere.find((p: AnyRec) => p.reper === 'Ușă');
    expect(cut({}).l).toBe(2164);
    expect(r.plan.materials.flatMap((m) => m.sheets.flatMap((s) => s.pieces.filter((p) => p.partId === door.id).map((p) => Math.max(p.l, p.w))))).toEqual([door.cutLength, door.cutLength]);
  });
  it('sinele ocupa cat scrie in regula: politele si despartitorul se verifica fata de ea, iar suportii stau in spatele lor', () => {
    const r = project([dulap]), D = r.model.cabinets[0].D;
    expect(issue(r, 'SLIDING_SHELF_DEPTH').map((i) => i.params)).toEqual([{ shelf: 570, doors: 82.5, max: D - 85 }]);
    expect(issue(r, 'SLIDING_DIVIDER_DEPTH').map((i) => i.params)).toEqual([{ board: 'Despărțitor vertical (median)', divider: 550, doors: 82.5, less: 85 }]);
    const pins = r.model.parts.filter((p) => p.kind === 'SIDE').flatMap((p) => holes(p, 'SHELF_PIN').map((h) => h.q));
    expect(pins.length).toBeGreaterThan(0);
    /* din fata: sinele 82,5 + 2, apoi cel putin acoperirea politei */
    expect(Math.min(...pins)).toBeGreaterThan(84.5 + 10);
    expect(issue(project([dulap], { sliding: { trackDepthMm: 150 } }), 'SLIDING_SHELF_DEPTH').map((i) => i.params)).toEqual([{ shelf: 570, doors: 150, max: D - 152 }]);
    /* regula de reducere a medianei, pusa cat spune avertizarea, o scoate: despartitorul iese mai scurt si in oferta */
    const resolved = clona(resolveLegacyCatalog(clona(catalog))) as AnyRec; resolved.rules.slidingMedianReductionMm = 85;
    const fixed = productionResult(offerOf([dulap]), clona(catalog), { azi: AZI, resolved });
    expect([parts(fixed, 'DIVIDER')[0].width, codes(fixed).includes('SLIDING_DIVIDER_DEPTH')]).toEqual([D - 85, false]);
  });
  it('un gol prea scund pentru sine si usa se spune pe nume', () => {
    const r = project([corp('liv_comoda_tv', { optiuni: { deschidere: 'glisante' } })], { sliding: { heightDeductionMm: 180 } });
    expect(issue(r, 'SLIDING_DOOR_LOW').map((i) => [i.severity, !!i.partId, i.params])).toEqual([['ERROR', true, { opening: 214, deduction: 180 }]]);
  });
  it('sertarele din spatele usilor: eroare pe fronturile lor; fara placa sub usi: avertizare', () => {
    const cell = (type: string, x: AnyRec = {}) => ({ type, ...x });
    const zones = project([corp('dulap', { latime: 1800, usi: 0, polite: 0, sertare: 0, optiuni: { deschidere: 'glisante' }, zones: { columns: [{ cells: [cell('DOOR'), cell('DRAWERS', { count: 1 })] }, { cells: [cell('DOOR')] }] } })]);
    const plain = project([corp('dulap', { latime: 1800, usi: 2, polite: 0, sertare: 2, optiuni: { deschidere: 'glisante' } })]);
    expect(issue(plain, 'SLIDING_TRACK_SUPPORT').map((i) => i.severity)).toEqual(['WARN']);
    const told = issue(zones, 'SLIDING_DRAWERS'), [front] = parts(zones, 'DRAWER_FRONT');
    expect(told.map((i) => [i.severity, i.partId])).toEqual([['ERROR', front.id]]);
    expect((told[0].params as AnyRec).front).toBeGreaterThan((told[0].params as AnyRec).opening);
    expect([support(zones), blockedParts(zones.model).has(front.id)]).toEqual(['PARTIAL', true]);
    const all = Object.keys(CABINET_TYPES).filter((t) => (CABINET_TYPES as AnyRec)[t].forma === 'standard');
    expect(each(all.map((t) => corp(t))).filter((r) => codes(r).some((c) => c.startsWith('SLIDING_'))).map((r) => r.model.cabinets[0].type)).toEqual(['dor_dulap_glisant']);
  });
});

describe('productie — imbinari si balamale', () => {
  it('coloane cu latimi rotunjite: imbinarile despartitorului orizontal se intalnesc la orice latime', () => {
    for (const n of [2, 3, 4]) for (let latime = 500 * n; latime <= 560 * n; latime += 1 + n) {
      const r = project([corp('corp_baza', { latime, inaltime: 2000, usi: 0, sertare: 0, polite: 0, zones: { columns: Array.from({ length: n }, () => ({ cells: [{ type: 'OPEN' }, { type: 'OPEN' }] })) } })]);
      expect(codes(r, 'ERROR'), `${n} coloane, ${latime} mm`).toEqual([]);
    }
  });
  it('nicio polita pe placuta unei balamale, cat timp balamaua are alt loc', () => {
    for (const c of [corp('dulap', { inaltime: 2200, polite: 4 }), corp('hol_pantofar', { polite: 1 }), corp('corp_suspendat', { inaltime: 720, polite: 2 }), corp('buc_suspendat', { inaltime: 1000, polite: 3 })]) {
      const r = project([c]);
      expect(codes(r)).not.toContain('SHELF_ON_HINGE');
      const shelves = parts(r, 'SHELF').flatMap((p) => p.frames.map((f) => boxOf({ frame: f, length: p.length, width: p.width, thickness: p.thickness } as never)));
      expect(shelves.length).toBeGreaterThan(0);
      for (const hinge of r.model.cabinets[0].hardware.flatMap((h) => (h.kind === 'HINGE' ? [h.position] : []))) {
        for (const s of shelves) if (hinge[0] > s.min[0] - 60 && hinge[0] < s.max[0] + 60) expect(hinge[1] < s.min[1] - 25 || hinge[1] > s.max[1] + 25, `${r.model.cabinets[0].type}: balama la ${hinge[1]}, polita ${s.min[1]}..${s.max[1]}`).toBe(true);
      }
    }
  });
  it('usa prea mica pentru alt loc al balamalei: se spune ca polita ajunge pe placuta; la corpurile obisnuite, nu', () => {
    expect(issue(project([corp('buc_coloana_frigider', { polite: 3 })]), 'SHELF_ON_HINGE').map((i) => [i.severity, i.params])).toEqual([['WARN', { door: 1 }]]);
    for (const tip of Object.keys(CABINET_TYPES)) expect(codes(project([corp(tip)])), tip).not.toContain('SHELF_ON_HINGE');
  });
  it('confirmatul ramane confirmat si cand corpul are panou de capat: panoul se pune la urma', () => {
    for (const optiuni of [{}, { lateralaVazutaDr: true }, { lateralaVazutaSt: true, lateralaVazutaDr: true }]) {
      const r = project([corp('buc_baza', { optiuni })], { joinery: { system: 'CONFIRMAT' } }), all = r.model.parts.flatMap((p) => holes(p).map((h) => h.purpose));
      expect(all.filter((x) => x === 'CONFIRMAT_FACE').length).toBe(8);
      expect(all).not.toContain('CAM');
      expect(codes(r)).not.toContain('CONFIRMAT_BLOCKED');
    }
  });
  it('locasul excentricului: pana la 19 mm ca in fisa, de la 22 mm la mijlocul placii plus 5', () => {
    const rules = resolveProductionRules({});
    expect([16, 18, 19, 22, 25, 28, 36].map((t) => camDepthFor(rules, t))).toEqual([12.5, 13.5, 14, 16, 17.5, 19, 23]);
  });
  it('fata ascunsa a excentricului tine de inaltimea la care sta corpul', () => {
    /* raft agatat la 1400: despartitorul orizontal e peste ochi, deci locasul e pe fata de sus; pe podea ar fi pe cea de jos */
    const zones = { columns: [{ cells: [{ type: 'OPEN' }, { type: 'OPEN' }] }] }, face = (tip: string) => {
      const [p] = parts(project([corp(tip, { latime: 900, inaltime: 720, adancime: 300, usi: 0, polite: 0, zones })]), 'FIXED_SHELF'), up = p.frames[0].n === '+Y' ? 'A' : 'B';
      return [...new Set(holes(p, 'CAM').map((h) => (h.face === up ? 'SUS' : 'JOS')))];
    };
    expect(face('corp_suspendat')).toEqual(['SUS']);
    expect(face('corp_baza')).toEqual(['JOS']);
  });
  it('grila simetrica: diblul traversei e in oglinda, iar ultimul conector se muta la fel ca primul (mutat de plinta)', () => {
    for (const rules of [{ joinery: { system: 'ECCENTRIC', grid: 'SYMMETRIC' } }, { joinery: { system: 'CONFIRMAT' } }] as ProductionRulesInput[]) for (const soclu of ['picioare', 'plinta']) {
      const r = project([corp('buc_baza', { polite: 0, usi: 0, optiuni: { soclu } })], { ...rules, shelves: { holes: 'NONE' } });
      for (const side of parts(r, 'SIDE')) {
        const at = holes(side).map((h) => `${h.p} ${h.q} ${h.d} ${h.face}`).sort(), mirror = holes(side).map((h) => `${h.p} ${side.width - h.q} ${h.d} ${h.face}`).sort();
        expect(holes(side, 'DOWEL_FACE').length).toBeGreaterThan(0);
        expect(mirror).toEqual(at);
      }
    }
  });
});

describe('productie — sertare, manere, polite', () => {
  const metal = corp('buc_sertare');
  it('laterale metalice: fara sistem ales nu se taie cotele din oferta; cu sistem, cotele din fisa lui', () => {
    const none = project([metal]);
    expect(support(none)).toBe('PARTIAL');
    expect(issue(none, 'BOX_SYSTEM_TEMPLATE').map((i) => i.severity)).toEqual(['WARN']);
    const sizes = (box: string) => { const r = project([metal], { runners: { box } } as ProductionRulesInput); expect(support(r)).toBe('PARTIAL'); const p = issue(r, 'BOX_SYSTEM_SIZES')[0].params as AnyRec; return [p.bottomW, p.bottomL, p.backW, p.quoteW, p.quoteL, codes(r).includes('BOX_SYSTEM_BOARDS')]; };
    /* golul 564, lungimea 500: fundul = (LW − 75) × (NL − 24) la Matrix Box S si TANDEMBOX, LW − 62 si NL − 3 la P, LW − 35 si NL − 10 la LEGRABOX */
    expect(sizes('MATRIX_BOX_S35')).toEqual([489, 476, 477, 522, 500, true]);
    expect(sizes('MATRIX_BOX_P35')).toEqual([502, 497, 502, 522, 500, true]);
    expect(sizes('TANDEMBOX_30')).toEqual([489, 476, 477, 522, 500, false]);
    expect(sizes('LEGRABOX_40')).toEqual([529, 490, 526, 522, 500, false]);
  });
  it('Matrix Box P cu deschidere prin apasare: randul de gauri la 59 mm peste fund, nu la 53', () => {
    const row = (deschidere: string) => { const r = project([corp('buc_sertare', { optiuni: { deschidere } })], { runners: { box: 'MATRIX_BOX_P35' } }), [side] = parts(r, 'SIDE').filter((p) => p.position === 'RIGHT'); return Math.min(...holes(side, 'RUNNER').map((h) => h.p)) - 18; };
    expect([row('maner'), row('push')]).toEqual([53, 59]);
  });
  it('glisiera de sub sertar: spune latimea, adancimea si grosimea laturilor pe care le cere', () => {
    const r = project([corp('dor_comoda')], { runners: { ball: 'TANDEM_560H' } });
    expect(issue(r, 'RUNNER_BOX_WIDTH').map((i) => i.params)).toEqual([{ need: 754, box: 738, t: 16 }]);
    expect(issue(r, 'RUNNER_BOX_SIDES').map((i) => i.params)).toEqual([{ max: 16, t: 18 }]);
    expect(issue(r, 'RUNNER_BOX_DEPTH')).toHaveLength(1);
    expect(codes(project([corp('dor_comoda')], { runners: { ball: 'BALL_45' } })).filter((c) => c.startsWith('RUNNER_BOX'))).toEqual([]);
  });
  it('manerul: jos la corpurile de sus, sus la cele de jos; unde nu incape se spune; la sertare si prin fata cutiei', () => {
    const BAR: ProductionRulesInput = { handles: { holes: 'BAR' } };
    const low = (tip: string) => { const r = project([corp(tip)], BAR), [door] = parts(r, 'DOOR').filter((p) => p.hinge === 'LEFT'), hs = holes(door, 'HANDLE').map((h) => h.p); expect(hs.length, tip).toBe(2); return Math.max(...hs) < door.length / 2; };
    expect(['corp_suspendat', 'buc_suspendat', 'dor_supra'].map(low)).toEqual([true, true, true]);
    expect(low('buc_baza')).toBe(false);
    const wide = project([corp('buc_coloana_frigider')], { handles: { holes: 'BAR', spacingMm: 320 } });
    expect(issue(wide, 'HANDLE_NO_ROOM').map((i) => [i.severity, !!i.partId])).toEqual([['WARN', true]]);
    expect(issue(project([corp('dor_comoda')], BAR), 'HANDLE_BOX_FRONT').map((i) => i.severity)).toEqual(['INFO']);
  });
  it('ce ramane dupa sablon se spune o data de fel', () => {
    const r = project([corp('dulap'), corp('dulap', { latime: 900 }), corp('corp_suspendat')]), texts = new Map<string, Set<string>>();
    for (const i of r.model.issues.filter((x) => x.severity === 'INFO')) texts.set(i.code, (texts.get(i.code) ?? new Set()).add(i.message + JSON.stringify(i.params ?? {})));
    expect([...texts.keys()]).toEqual(expect.arrayContaining(['HINGE_SCREW_TEMPLATE', 'LEG_TEMPLATE', 'HANGER_TEMPLATE', 'HANDLE_TEMPLATE']));
    for (const [code, set] of texts) expect(set.size, code).toBe(1);
  });
  it('politele care nu au loc se spun; o placa peste alta la fel; la corpurile obisnuite, niciuna', () => {
    const tight = project([corp('corp_suspendat', { latime: 794, inaltime: 456, adancime: 292, usi: 4, polite: 3, sertare: 2, optiuni: { tipSertar: 'tandembox' } })]);
    expect(issue(tight, 'SHELVES_NO_ROOM').map((i) => i.params)).toEqual([{ n: 3, gap: 0 }]);
    /* traversele de sus, 100 mm fiecare, intr-un corp de 179 mm adancime */
    const thin = project([corp('buc_baza', { latime: 600, adancime: 179 })]);
    expect(issue(thin, 'BOARDS_OVERLAP').map((i) => [i.severity, i.params])).toEqual([['WARN', { a: 'Traversă sus față', b: 'Traversă sus spate' }]]);
    for (const tip of Object.keys(CABINET_TYPES)) expect(codes(project([corp(tip)])).filter((c) => c === 'BOARDS_OVERLAP' || c === 'SHELVES_NO_ROOM'), tip).toEqual([]);
  });
  it('patul cu sertare: fronturile stau pe laturi, cutiile intre fata si spatele lor', () => {
    const { dims, nume } = (CABINET_TYPES as AnyRec).mob_pat, pat = { ...corp('mob_pat'), nume, latime: dims.latime, inaltime: dims.inaltime, adancime: dims.adancime, optiuni: {}, piesa: { depozitare: 'DRAWERS', tablie: true } };
    const r = project([pat]), boxes = r.model.parts.flatMap((p) => p.frames.map((f) => ({ p, b: boxOf({ frame: f, length: p.length, width: p.width, thickness: p.thickness } as never) })));
    const hit = boxes.flatMap((x, i) => boxes.slice(i + 1).filter((y) => [0, 1, 2].every((k) => Math.min(x.b.max[k], y.b.max[k]) - Math.max(x.b.min[k], y.b.min[k]) > 0.6)).map((y) => `${x.p.name} × ${y.p.name}`));
    expect(hit).toEqual([]);
  });
});

describe('productie — piese fara cota, corpuri foarte mici', () => {
  it('nicio cota fara valoare in raspuns, oricat de scund e corpul', () => {
    for (const inaltime of [36, 60, 72, 73, 90, 120]) for (const polite of [1, 3]) {
      const r = project([corp('buc_baza', { inaltime, polite })]);
      expect(JSON.stringify(r)).not.toMatch(/null,null|NaN/);
      for (const p of r.model.parts) for (const f of p.frames) for (const v of f.origin) expect(Number.isFinite(v), `${inaltime} ${p.name}`).toBe(true);
    }
  });
  it('o piesa iesita de zero milimetri sau mai putin e o eroare cu nume, nu dispare pe tacute', () => {
    const r = project([corp('bai_coloana', { latime: 30, inaltime: 280, adancime: 150, usi: 5, polite: 8 })]), bad = r.model.parts.filter((p) => !(p.cutLength > 0 && p.cutWidth > 0));
    expect(bad.length).toBeGreaterThan(0);
    for (const p of bad) expect(issue(r, 'PART_NO_SIZE').some((i) => i.severity === 'ERROR' && i.partId === p.id && i.message.includes(p.id) && i.message.includes(p.name)), p.id).toBe(true);
  });
});

describe('productie — piesele oprite de o eroare, hotarate intr-un singur loc', () => {
  const r = project([corp('buc_baza'), corp('corp_suspendat')]), own = (no: string) => r.model.parts.filter((p) => p.cabinetNo === no).map((p) => p.id);
  const withIssue = (x: AnyRec): ProductionResult => { const c = clona(r) as ProductionResult; c.model.issues.push({ code: 'X', severity: 'ERROR', message: 'O problemă.', ...x } as never); return c; };
  it('eroarea piesei opreste piesa, a corpului toate piesele lui, a proiectului pe toate', () => {
    expect(blockedParts(r.model).size).toBe(0);
    expect([...blockedParts(withIssue({ partId: own('C1')[0], cabinetId: 'k1' }).model)]).toEqual([own('C1')[0]]);
    expect([...blockedParts(withIssue({ cabinetId: 'k2' }).model)]).toEqual(own('C2'));
    expect(blockedParts(withIssue({}).model).size).toBe(r.model.parts.length);
    expect(blockedParts(withIssue({ severity: 'WARN', cabinetId: 'k2' }).model).size).toBe(0);
  });
  it('eroare pe corp: fara desen, fara cod de bare, pe router doar conturul', () => {
    const bad = withIssue({ cabinetId: 'k1', cabinetNo: 'C1' }), sheets = productionSheetsHtml(bad, INFO), labels = productionLabelsHtml(bad, INFO), drilled = r.model.parts.filter((p) => p.ops.length);
    const drawn = [...sheets.matchAll(/<div class="tag"><b>D\d+<\/b><span>([^<]*)<\/span>/g)].flatMap((m) => m[1].split(', '));
    expect(drawn.length).toBeGreaterThan(0);
    expect(drawn.filter((n) => n.startsWith('C1-'))).toEqual([]);
    expect(sheets).toContain(`Fără desen, au erori:</b> ${drilled.filter((p) => p.cabinetNo === 'C1').map((p) => p.id).join(', ')}.`);
    expect((labels.match(/class="bar"/g) ?? []).length).toBe(drilled.filter((p) => p.cabinetNo === 'C2').reduce((s, p) => s + p.quantity, 0));
    expect(labels).toContain('are erori: fără program');
    const count = (x: ProductionResult) => routerFiles(x.model, x.plan).files.reduce((s, f) => s + (f.content.match(/\nCIRCLE\r?\n/g) ?? []).length, 0);
    expect(count(bad)).toBeLessThan(count(r));
    expect(count(withIssue({}))).toBe(0);
    expect(routerFiles(bad.model, bad.plan).warnings.join(' ')).toContain('Doar conturul, fără găuri (piese cu erori): C1-');
  });
  it('un desen care nu iese nu opreste fisele: piesa e scrisa langa cele cu erori', () => {
    const bad = clona(r) as ProductionResult, part = bad.model.parts.find((p) => p.ops.length) as ProductionPart;
    (part.ops[0] as HoleOp).p = Number.NaN;
    const sheets = productionSheetsHtml(bad, INFO);
    expect(sheets).toContain(`Fără desen, au erori:</b> ${part.id}.`);
    expect(sheets).toContain('</html>');
    expect(sheets).not.toContain('NaN');
  });
});

describe('productie — amprenta calculului', () => {
  const base = project([corp('buc_baza'), corp('dor_dulap')]).fingerprint;
  const mark = (rules?: ProductionRulesInput, cut?: AnyRec, cat?: AnyRec) => project([corp('buc_baza'), corp('dor_dulap')], rules, cut, cat).fingerprint;
  it('acelasi proiect de doua ori: acelasi cod', () => expect(mark()).toBe(base));
  it('tot ce schimba o placa taiata sau gaurita schimba codul', () => {
    const grain = clona(catalog) as AnyRec;
    for (const m of grain.pal) m.fibra = !m.fibra;
    const seen = {
      intoarcere: mark({ files: { flipAxis: 'LONG' } }), cote: mark({ files: { programSize: 'CUT' } }), panza: mark(undefined, { kerfMm: 3.2 }), margine: mark(undefined, { marginMm: 15 }),
      gaura: mark({ hinges: { endMm: 100.04 } }), locas: mark({ hinges: { cupEdgeMm: 5.04 } }), adancime: mark({ joinery: { camDepthMm: 13.54 } }), fibra: mark(undefined, undefined, grain),
      usaGlisanta: project([corp('dor_dulap_glisant')], { sliding: { heightDeductionMm: 45 } }).fingerprint, faraCota: project([corp('dor_dulap_glisant')]).fingerprint,
    };
    for (const [k, v] of Object.entries(seen)) expect(v, k).not.toBe(base);
    expect(new Set(Object.values(seen)).size).toBe(Object.keys(seen).length);
  });
  it('gruparea pieselor ramane la zecimea de milimetru', () => {
    const op = (p: number): MachiningOp => ({ kind: 'HOLE', face: 'A', p, q: 37, d: 5, depth: 13, purpose: 'SHELF_PIN' }) as MachiningOp;
    expect(opsSignature([op(100)])).toBe(opsSignature([op(100.04)]));
    expect(opsSignature([op(100)])).not.toBe(opsSignature([op(100.1)]));
  });
});

describe('productie — limite', () => {
  it('peste 5.000 de piese: aceeasi eroare si acelasi text ca la pret', () => {
    const big = offerOf([corp('dor_dulap', { cantitate: 1000 })]), fail = (f: () => unknown): PricingInputError => { try { f(); } catch (e) { return e as PricingInputError; } throw new Error('nu s-a oprit'); };
    const price = fail(() => v2deb.listaDebitare(clona(big), clona(catalog), { azi: AZI })), made = fail(() => project([corp('dor_dulap', { cantitate: 1000 })]));
    expect(made).toBeInstanceOf(PricingInputError);
    expect([made.code, made.message]).toEqual([price.code, price.message]);
    expect(made.code).toBe('TOO_MANY_PIECES');
  });
  it('cel mult 5.000 de etichete intr-un document (fronturile fara placa nu intra in limita de piese)', () => {
    const many = clona(project([corp('buc_baza')])) as ProductionResult;
    many.model.parts[0].quantity = 5_000;
    const total = many.model.parts.reduce((s, p) => s + p.quantity, 0);
    expect(total).toBeGreaterThan(5000);
    expect(() => productionLabelsHtml(many, INFO)).toThrow(`Proiectul are ${total} etichete; un document are cel mult 5000.`);
    expect(() => productionSheetsHtml(many, INFO)).not.toThrow();
  });
  it('munca de cautare a planului se imparte intre materiale: sute de materiale nu tin serverul ocupat', () => {
    const part = (i: number, k: number): ProductionPart => ({ id: `P${i}-${k}`, cabinetId: 'c', cabinetNo: 'C1', materialId: `m${i}`, materialName: `m${i}`, name: 'Placă', kind: 'SIDE', mat: 'corp', thickness: 18, length: 700 + k * 37, width: 300 + ((i * 7 + k * 53) % 290), cutLength: 700 + k * 37, cutWidth: 300 + ((i * 7 + k * 53) % 290), grain: true, quantity: 1, perCabinet: 1, edges: { L1: '', L2: '', W1: '', W2: '' }, frames: [], ops: [], boardKeys: [] }) as unknown as ProductionPart;
    const n = 240, ids = Array.from({ length: n }, (_, i) => i), materials = ids.map((i): ProductionMaterial => ({ id: `m${i}`, name: `m${i}`, code: `m${i}`, supplier: '', kind: 'pal', thickness: 18, grain: true, sheet: { length: 2800, width: 2070 } }) as ProductionMaterial);
    const list = ids.flatMap((i) => Array.from({ length: 12 }, (_, k) => part(i, k))), t0 = Date.now(), plan = optimizeCutting(list, materials);
    expect(Date.now() - t0).toBeLessThan(12_000);
    expect(plan.materials.reduce((s, m) => s + m.sheets.reduce((x, y) => x + y.pieces.length * y.repeat, 0), 0)).toBe(list.length);
    expect(JSON.stringify(optimizeCutting(list.slice(0, 120), materials))).toBe(JSON.stringify(optimizeCutting(list.slice(0, 120), materials)));
  }, 40_000);
  it('lista mica din verificare: 9 placi, cat metoda veche, nu 10', () => {
    const sizes: [number, number, number][] = [[1800, 1496, 3], [2096, 1796, 3], [2096, 996, 1], [2096, 446, 1], [1296, 1796, 3], [2096, 596, 2], [716, 1796, 3]];
    const list = sizes.map(([l, w, q], i) => ({ id: `P${i + 1}`, cabinetId: 'c', cabinetNo: 'C1', materialId: 'm', materialName: 'm', name: 'Placă', kind: 'SIDE', mat: 'corp', thickness: 18, length: l, width: w, cutLength: l, cutWidth: w, grain: false, quantity: q, perCabinet: q, edges: { L1: '', L2: '', W1: '', W2: '' }, frames: [], ops: [], boardKeys: [] }) as unknown as ProductionPart);
    const plan = optimizeMaterial(list, { id: 'm', name: 'm', code: 'm', supplier: '', kind: 'pal', thickness: 18, grain: true, sheet: { length: 2800, width: 2070 } } as ProductionMaterial, { ...DEFAULT_CUT_SETTINGS, kerfMm: 4, marginMm: 10, minOffcutMm: 250 });
    expect(plan?.sheetCount).toBe(9);
  });
});

describe('productie — hartiile', () => {
  const r = project([corp('buc_baza', { cantitate: 2 }), corp('dor_dulap')]);
  it('fisele si etichetele au numarul proiectului, niciodata titlul; „Piese” numara placile unui corp', () => {
    const extra = { ...INFO, projectTitle: 'Bucătăria familiei Ionescu' } as ProductionDocumentInfo, sheets = productionSheetsHtml(r, extra), labels = productionLabelsHtml(r, extra);
    for (const html of [sheets, labels]) { expect(html).not.toContain('Ionescu'); expect(html).toContain('OF-0001'); }
    for (const c of r.model.cabinets) {
      const row = [...sheets.matchAll(/<tr>(.*?)<\/tr>/g)].map((m) => [...m[1].matchAll(/<td[^>]*>(.*?)<\/td>/g)].map((x) => pageText(x[1]))).find((x) => x[0] === c.no && x.length > 4) as string[];
      expect(row[5], c.no).toBe(String(r.model.parts.filter((p) => p.cabinetId === c.id).reduce((s, p) => s + p.perCabinet, 0)));
    }
    expect(sheets).toContain('e scrisă și pe etichete și în numele dosarului cu programe');
  });
  it('un desen foarte inalt se micsoreaza pe o pagina', () => expect(productionSheetsHtml(r, INFO)).toMatch(/\.draw svg \{[^}]*max-height: \d+mm/));
  it('eticheta arata placa asa cum sta pe masa la primul program si spune ce fata e in sus', () => {
    const html = productionLabelsHtml(r, INFO), labels = html.split('<div class="label').slice(1);
    let words = 0;
    for (const p of r.model.parts) {
      const label = labels.find((l) => l.includes(`<div class="code">${p.id}</div>`)) as string, program = programsFor(p, r.rules.files)[0], lies = firstPlacement(p, r.rules.files);
      if (program) expect([lies.faceUp, lies.edges]).toEqual([program.faceUp, program.edges]); else expect(lies.faceUp).toBe('A');
      expect(label, p.id).toContain(`${faceUpLabel(p, lies.faceUp)} în sus</div>`);
      /* usa care merge si pe stanga, si pe dreapta nu are cuvinte: marginile ei nu au un singur nume */
      const own = Object.values(edgeWords(p, lies));
      expect(own.length, p.id).toBe(p.kind === 'DOOR' && !p.hinge ? 0 : 4);
      for (const word of own) { words += 1; expect(word).toBeTruthy(); expect(label, p.id).toContain(`>${word}<`); }
    }
    expect(words).toBeGreaterThan(40);
    /* fundul se gaureste intai pe fata cu excentricele, de dedesubt: pe eticheta scrie fata aceea, nu cea din interior */
    const bottom = r.model.parts.find((p) => p.kind === 'BOTTOM') as ProductionPart;
    expect(programsFor(bottom)[0].faceUp).toBe('B');
    expect(labels.find((l) => l.includes(`>${bottom.id}</div>`))).toContain(`${faceUpLabel(bottom, 'B')} în sus`);
  });
});

describe('productie — fisierele pentru masini', () => {
  const r = project([corp('buc_baza'), corp('dor_dulap')]);
  it('TPA (.tcn): randul cu asezarea placii ramane mereu, oricat de lung e numele', () => {
    for (const p of r.model.parts) for (const program of programsFor(p, r.rules.files)) for (const partName of [p.name, 'Un nume de piesă foarte lung, cu multe cuvinte, care nu încape pe un rând { } '.repeat(3)]) {
      const text = cncFile('TCN', program, { partName, material: p.materialName, quantity: p.quantity, project: 'OF-0001' }).content, note = /\$=(.*?)\r?\n/.exec(text)?.[1] ?? '';
      expect(note, program.name).toContain(placementText(program));
      expect(note).toContain(p.id);
      expect(note.length).toBeLessThanOrEqual(100);
      expect(note).not.toMatch(/[{}]/);
      expect(note.split(placementText(program))).toHaveLength(2);
    }
  });
  it('un canal iesit din contur e o problema a programului; unul deschis la capat nu', () => {
    const program = programsFor(r.model.parts.find((p) => p.kind === 'SIDE') as ProductionPart)[0], groove = (x: Partial<CncProgram['grooves'][number]>): CncProgram => ({ ...program, grooves: [{ x0: 0, y0: 20, x1: program.lx, y1: 20, width: 4, depth: 8, purpose: 'BACK', ...x } as CncProgram['grooves'][number]] });
    expect(programProblems(groove({}))).toEqual([]);
    for (const bad of [{ x1: program.lx + 5 }, { x0: -3 }, { y0: 1, y1: 1 }, { y0: program.ly - 1, y1: program.ly - 1 }]) expect(programProblems(groove(bad)).join(' '), JSON.stringify(bad)).toContain('Un canal iese din conturul plăcii.');
  });
  it('proiectul de proba: fara probleme in programe', () => {
    const s = project(sampleOffer().corpuri);
    expect(s.model.parts.flatMap((p) => programsFor(p, s.rules.files).flatMap(programProblems))).toEqual([]);
  });
});
