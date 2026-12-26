/* Productie: ce a gasit ultima verificare inainte de livrare (docs/23). Hartia si programul aceleiasi piese spun mereu aceeasi cota,
   iar ce nu are loc se spune. Cate un grup pentru fiecare constatare; gaurile se socotesc in corpul montat, nu pe placa. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CABINET_TYPES } from '../src/index';
import { resolveLegacyCatalog } from '../src/v2/catalog-v1';
import * as v2deb from '../src/v2/cut-list';
import { boxOf, faceNormal, holeInWorld, type Box3 } from '../src/production/geometry';
import { productionResult } from '../src/production/model';
import { cutFile, cutLines, cutSizeNotes } from '../src/production/export/cut-files';
import { productionLabelsHtml, productionSheetsHtml, type ProductionDocumentInfo } from '../src/production/export/documents';
import { partDrawingSvg } from '../src/production/export/drawing';
import type { ProductionRulesInput } from '../src/production/rules';
import type { BoardKind, HoleOp, HolePurpose, ProductionCabinet, ProductionPart, ProductionResult } from '../src/production/types';
import { blockedParts } from '../src/production/validate';
import { AZI, clona } from './harness.mjs';
import { corp, offerOf, project, sampleOffer } from './production-fixtures';

type AnyRec = Record<string, any>;
const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'catalog.snapshot.json'), 'utf8')) as AnyRec;
const INFO: ProductionDocumentInfo = { projectNumber: 'OF-0001', versionNo: 2, day: '2026-12-25', companyName: 'Firma de probă' };
const TYPES = Object.keys(CABINET_TYPES);
const codes = (r: ProductionResult, no?: string) => new Set(r.model.issues.filter((i) => !no || i.cabinetNo === no).map((i) => i.code));
const issue = (r: ProductionResult, code: string, no?: string) => r.model.issues.filter((i) => i.code === code && (!no || i.cabinetNo === no));
const parts = (r: ProductionResult, ...kinds: BoardKind[]) => r.model.parts.filter((p) => kinds.includes(p.kind));
const partsOf = (r: ProductionResult, no: string, ...kinds: BoardKind[]) => parts(r, ...kinds).filter((p) => p.cabinetNo === no);
const holes = (p: ProductionPart, ...purposes: HolePurpose[]) => p.ops.filter((o): o is HoleOp => o.kind === 'HOLE' && purposes.includes(o.purpose));
const boxes = (p: ProductionPart): Box3[] => p.frames.map((frame) => boxOf({ frame, length: p.length, width: p.width, thickness: p.thickness }));
/* gaurile unui corp, la locul lor: gura si, la cele de trecere, si iesirea */
const placed = (r: ProductionResult, no: string, ...purposes: HolePurpose[]) => r.model.parts.filter((p) => p.cabinetNo === no).flatMap((p) => p.frames.flatMap((frame) => holes(p, ...purposes).map((op) => {
  const at = holeInWorld({ frame, length: p.length, width: p.width, thickness: p.thickness }, op);
  return { part: p.id, op, mouth: at.mouth, bottom: at.bottom };
})));
const notesOf = (r: ProductionResult, p: ProductionPart): string[] => cutSizeNotes(r.model).get(p.id) ?? [];
/* generator cu samanta: aceleasi corpuri si reguli la fiecare rulare */
function random(seed: number) {
  let a = seed | 0;
  const next = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pick = <T,>(l: readonly T[]): T => l[Math.floor(next() * l.length)];
  return { pick, step: (from: number, to: number, by: number) => from + by * Math.floor(next() * ((to - from) / by + 1)) };
}
const RULES = (g: ReturnType<typeof random>): ProductionRulesInput => ({
  joinery: { system: g.pick(['AUTO', 'ECCENTRIC', 'CONFIRMAT']), grid: g.pick(['SNAP32', 'SYMMETRIC']), dowels: g.pick(['NONE', 'RAILS', 'ALL']), boxJoint: g.pick(['NONE', 'CONFIRMAT', 'DOWEL']) },
  shelves: { holes: g.pick(['AROUND', 'ROWS', 'EXACT', 'NONE']), frontMm: g.pick([37, 50, 69]) },
  hinges: { screwPattern: g.pick(['NONE', 'P48_6', 'P45_95', 'P52_55']), plateSetbackMm: g.pick([37, 50]) },
  runners: { ball: g.pick(['TEMPLATE', 'BALL_45', 'MATRIX_UM_A30', 'TANDEM_560H']), box: g.pick(['TEMPLATE', 'MATRIX_BOX_S35', 'LEGRABOX_40']) },
  rails: { holes: 'PINS32', depthMm: g.pick([6, 9, 12, 16]) }, legs: { holes: g.pick(['NONE', 'AXILO_PRESS']) }, sliding: { heightDeductionMm: 82 },
});

describe('productie — polita fixa din spatele usilor glisante', () => {
  const wardrobe = corp('dor_dulap_glisant', { latime: 1200, inaltime: 2300, adancime: 650, usi: 2, zones: { columns: [{ cells: [{ type: 'DOOR', fill: 'HANGING', count: 1 }, { type: 'DOOR', fill: 'SHELVES', count: 2, heightMm: 800 }] }] } });
  const rules: ProductionRulesInput = { sliding: { heightDeductionMm: 82 } };

  it('are gauri pentru cota din lista: lista spune sa nu fie taiata inca, nu sa fie ingustata de mana', () => {
    const r = project([wardrobe], rules), [shelf] = parts(r, 'FIXED_SHELF');
    expect([shelf.name, shelf.width, holes(shelf, 'CAM').length]).toEqual(['Despărțitor orizontal', 600, 4]);
    expect(notesOf(r, shelf)).toEqual(['Nu se taie la cota din listă: atinge șinele ușilor glisante. Puneți întâi „Reducerea la mediana ușilor glisante” din Reguli, fila Avansat, la cel puțin 85 mm']);
    /* politele mobile n-au gauri: ele chiar se pot taia mai inguste */
    const loose = parts(r, 'SHELF');
    expect(loose.length).toBeGreaterThan(0);
    for (const p of loose) expect([p.ops.length, notesOf(r, p)]).toEqual([0, ['Lățimea finită e de cel mult 565 mm: la cota din listă atinge șinele ușilor glisante']]);
    const [told] = issue(r, 'SLIDING_DIVIDER_DEPTH');
    expect([issue(r, 'SLIDING_DIVIDER_DEPTH').length, told.severity, told.params]).toEqual([1, 'WARN', { board: 'Despărțitor orizontal', divider: 600, doors: 82.5, less: 85 }]);
    expect(told.message).toMatch(/^„Despărțitor orizontal” are 600 mm.*Nu tăiați placa mai îngustă de mână, găurile ei/);
  });
  it('fiecare placa prinsa cu gauri are avertizarea ei, cu numele ei', () => {
    const two = clona(wardrobe) as AnyRec;
    two.zones.columns.push(clona(two.zones.columns[0]));
    expect(issue(project([two], rules), 'SLIDING_DIVIDER_DEPTH').map((i) => i.params?.board)).toEqual(['Despărțitor vertical (median)', 'Despărțitor orizontal']);
  });
  it('cu regula pusa cat spune avertizarea, placa iese mai ingusta din calcul si gaurile ei se intalnesc cu cele din laterale', () => {
    const resolved = clona(resolveLegacyCatalog(clona(catalog))) as AnyRec; resolved.rules.slidingMedianReductionMm = 85;
    const r = productionResult(offerOf([wardrobe]), clona(catalog), { azi: AZI, resolved }, rules), [shelf] = parts(r, 'FIXED_SHELF');
    expect([shelf.width, notesOf(r, shelf), codes(r).has('SLIDING_DIVIDER_DEPTH'), codes(r).has('JOINT_BROKEN')]).toEqual([565, [], false, false]);
  });
});

describe('productie — cutiile de sertar', () => {
  it('sertare metalice in coloane de latimi diferite: fiecare spate are cota coloanei lui, o singura data', () => {
    const cabinet = corp('dor_dulap', { latime: 1400, inaltime: 2200, adancime: 600, usi: 0, sertare: 0, polite: 0, bara: false, optiuni: { tipSertar: 'tandembox' }, zones: { columns: [
      { widthMm: 500, cells: [{ type: 'OPEN', fill: 'SHELVES', count: 2 }, { type: 'DRAWERS', count: 2, heightMm: 500 }] },
      { cells: [{ type: 'OPEN', fill: 'HANGING', count: 1 }, { type: 'DRAWERS', count: 2, heightMm: 500 }] },
    ] } });
    for (const [box, minus] of [['MATRIX_BOX_S35', 87], ['LEGRABOX_40', 38]] as const) {
      const r = project([cabinet], { runners: { box } }), rooms = r.model.cabinets[0].drawers.map((d) => Math.floor(d.innerX1 - d.innerX0));
      expect([...new Set(rooms)]).toEqual([500, 846]);
      const backs = parts(r, 'BOX_BACK');
      expect(backs.map((p) => p.length).sort((a, b) => a - b)).toEqual([458, 804]);
      for (const p of backs) {
        const cut = notesOf(r, p).filter((n) => n.startsWith('Se taie la'));
        expect(cut, `${box} ${p.id} ${p.length}`).toEqual([expect.stringMatching(`^Se taie la ${p.length + 42 - minus} mm lungime finită`)]);
      }
      expect(issue(r, 'BOX_SYSTEM_SIZES').map((i) => i.params?.quoteBackW).sort()).toEqual([458, 804]);
    }
  });
  it('doua coloane mai late una decat alta cu 1 mm: tot cate o singura cota pe piesa', () => {
    const zones = { columns: [500, 501, undefined].map((widthMm) => ({ ...(widthMm ? { widthMm } : {}), cells: [{ type: 'DRAWERS', count: 2 }] })) };
    const r = project([corp('dor_dulap', { latime: 1600, inaltime: 800, adancime: 600, usi: 0, sertare: 0, polite: 0, bara: false, optiuni: { tipSertar: 'tandembox' }, zones })], { runners: { box: 'TANDEMBOX_30' } });
    for (const p of parts(r, 'BOX_BACK', 'BOX_BOTTOM')) expect(notesOf(r, p).filter((n) => n.startsWith('Se taie la')).length, `${p.id} ${p.length}`).toBe(1);
  });
  it('glisiera cere alta cutie decat cea din oferta: gaurile de imbinare nu se pun in program si se spune', () => {
    const cabinet = corp('dre_modul_sertare', { latime: 600, inaltime: 2400, adancime: 500 });
    for (const boxJoint of ['DOWEL', 'CONFIRMAT'] as const) {
      const good = project([cabinet], { joinery: { boxJoint }, runners: { ball: 'BALL_45' } });
      expect(parts(good, 'BOX_SIDE', 'BOX_FRONT', 'BOX_BACK').every((p) => p.ops.length > 0)).toBe(true);
      expect(codes(good).has('DRAWER_BOX_JOINT_SIZE')).toBe(false);
      for (const ball of ['TANDEM_560H', 'MATRIX_UM_A30'] as const) {
        const r = project([cabinet], { joinery: { boxJoint }, runners: { ball } });
        expect(issue(r, 'DRAWER_BOX_JOINT_SIZE').map((i) => i.severity), `${ball} ${boxJoint}`).toEqual(['WARN']);
        for (const p of parts(r, 'BOX_SIDE', 'BOX_FRONT', 'BOX_BACK')) {
          expect(p.ops, `${ball} ${boxJoint} ${p.id}`).toEqual([]);
          expect(notesOf(r, p).some((n) => /^Se taie la \d+ mm lungime finită, nu la cota din listă/.test(n)), `${ball} ${p.id}`).toBe(true);
        }
      }
    }
  });
  it('nicio piesa pe care lista o cere la alta cota nu are gauri pentru cota veche', () => {
    const g = random(3), wrong: string[] = [];
    for (let k = 0; k < 12; k++) {
      const r = project(Array.from({ length: 12 }, (_, i) => corp(g.pick(TYPES), i % 2 ? { sertare: g.pick([1, 2, 3]), optiuni: { tipSertar: g.pick(['bile', 'tandembox']) } } : {})), RULES(g)), notes = cutSizeNotes(r.model);
      for (const p of r.model.parts) if (p.ops.length && (notes.get(p.id) ?? []).some((n) => /^(Se taie la|Lățimea finită e|Din altă placă)/.test(n))) wrong.push(`${r.model.cabinets.find((c) => c.no === p.cabinetNo)?.type} ${p.id} ${p.name}`);
    }
    expect(wrong).toEqual([]);
  });
});

describe('productie — corpul de colt', () => {
  it('cele doua bucati de plinta se intalnesc; avertizarea da amandoua cotele, iar oferta ramane cum e', () => {
    for (const size of [{}, { latime: 1000, latime2: 1000 }, { latime: 1100, latime2: 900, adancime: 600 }]) {
      const offer = offerOf([corp('buc_colt', size)]), r = productionResult(offer, clona(catalog), { azi: AZI }), all = parts(r, 'PLINTH');
      expect(all.map((p) => p.name)).toEqual(['Plintă braț 1 (material front)', 'Plintă braț 2 (material front)']);
      const [[a], [b]] = all.map(boxes), f = (z: number) => r.model.cabinets[0].D / 2 - z;
      /* prima merge pana la fata celei de-a doua, iar a doua trece peste capatul ei: niciun gol si nicio suprapunere */
      expect(b.min[0] - a.max[0]).toBeCloseTo(0, 6);
      expect([f(b.min[2]), f(a.max[2]), f(a.min[2])]).toEqual([59, 41, 59]);
      const list = (v2deb.listaDebitare(clona(offer), clona(catalog), { azi: AZI }) as AnyRec).repere.filter((x: AnyRec) => x.reper.startsWith('Plintă braț'));
      expect(all.map((p) => p.length)).toEqual([list[0].l + 41, list[1].l + 59]);
      expect(all.map((p) => p.cutLength)).toEqual([list[0].lBrut + 41, list[1].lBrut + 59]);
      expect(issue(r, 'CORNER_PLINTH_CUT').map((i) => [i.severity, i.params])).toEqual([['WARN', { first: all[0].length, second: all[1].length, billedFirst: list[0].l, billedSecond: list[1].l }]]);
      expect(codes(r).has('BOARDS_OVERLAP')).toBe(false);
    }
  });
  it('foile de la colt se numesc la fel peste tot: „pliant”, nu cuvantul motorului', () => {
    const r = project([corp('buc_colt')]), leaves = r.model.parts.filter((p) => p.kind === 'DOOR');
    expect(leaves.map((p) => p.name)).toEqual(['Front pliant — foaia 1', 'Front pliant — foaia 2']);
    const texts = [JSON.stringify(r), productionSheetsHtml(r, INFO), productionLabelsHtml(r, INFO), cutFile('supplier-csv', r.model, {}), JSON.stringify(cutLines(r.model)), ...leaves.map((p) => partDrawingSvg(p))];
    for (const text of texts) expect(text).not.toMatch(/bifold/i);
    expect(texts[1]).toContain('Front pliant');
  });
});

describe('productie — picioarele', () => {
  const PLATE = 79;
  /* talpile a doua picioare: mijlocul gaurilor la minim 79 mm, pe latime sau pe adancime. Axul piciorului e la 39,5 mm de capat, iar
     mijlocul gaurilor cu 13 mm mai spre interior (piciorul din mijloc e asezat ca cel din stanga) */
  const check = (r: ProductionResult, c: ProductionCabinet, label: string): number => {
    const legs = c.hardware.filter((h) => h.kind === 'LEG'), press = r.rules.legs.holes === 'AXILO_PRESS', pins = placed(r, c.no, 'LEG');
    if (press) expect(pins.length, label).toBe(4 * legs.filter((h) => h.drilled).length);
    const middle = legs.map((h, i) => {
      /* gaurile vin in ordinea picioarelor, cate patru */
      const own = press && h.drilled ? pins.slice(4 * i, 4 * i + 4) : [];
      const x = own.length ? own.reduce((t, o) => t + o.mouth[0], 0) / 4 : h.position[0] + (h.position[0] > (legs.length > 4 ? c.W / 4 : 1) ? -13 : 13), z = own.length ? own.reduce((t, o) => t + o.mouth[2], 0) / 4 : h.position[2];
      expect(Math.abs(Math.abs(x - h.position[0]) - 13), label).toBeLessThan(0.1);
      expect(Math.abs(z - h.position[2]), label).toBeLessThan(0.1);
      return [x, z];
    });
    middle.forEach((a, i) => middle.slice(i + 1).forEach((b) => expect(Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])), `${label}: ${JSON.stringify(middle)}`).toBeGreaterThanOrEqual(PLATE - 0.1)));
    return legs.length;
  };
  const both = ['AXILO_PRESS', 'NONE'] as const;
  it('corpul de sticle, ingust: cele patru picioare vandute stau decalat, fara sa se calce', () => {
    for (const legs of both) {
      const r = project([150, 160, 180, 200, 210, 220, 300].map((latime) => corp('buc_jolly', { latime })), { legs: { holes: legs } });
      for (const c of r.model.cabinets) expect(check(r, c, `${legs} ${c.W}`), `${legs} ${c.W}`).toBe(4);
      expect(codes(r).has('LEG_NO_ROOM')).toBe(false);
    }
  });
  it('plinta de 22 mm: talpa piciorului incepe dupa ea, si la corpurile putin adanci', () => {
    const cat = clona(catalog) as AnyRec;
    cat.pal.push({ ...cat.pal[0], id: 'pal_22', grosime: 22 });
    const r = project([150, 160, 180, 200, 300].map((adancime) => corp('bir_etajera', { latime: 800, inaltime: 1900, adancime, palFrontId: 'pal_22', optiuni: { soclu: 'plinta' } })), { legs: { holes: 'AXILO_PRESS' } }, undefined, cat);
    expect(new Set(parts(r, 'PLINTH').map((p) => p.thickness))).toEqual(new Set([22]));
    for (const c of r.model.cabinets) {
      expect(check(r, c, `${c.D}`), `${c.D}`).toBe(4);
      for (const h of c.hardware.filter((x) => x.kind === 'LEG')) expect(c.D / 2 - h.position[2], `${c.D}`).toBeGreaterThanOrEqual(50 + 11 + 39.5);
    }
  });
  it('corpul putin adanc pastreaza numarul de picioare vandut, cu pozitii potrivite adancimii', () => {
    for (const legs of both) for (const soclu of ['plinta', 'picioare']) {
      const r = project([800, 1200].flatMap((latime) => Array.from({ length: 15 }, (_, i) => corp('bir_etajera', { latime, inaltime: 1900, adancime: 180 + 10 * i, optiuni: { soclu } }))), { legs: { holes: legs } });
      for (const c of r.model.cabinets) expect(check(r, c, `${legs} ${soclu} ${c.W}x${c.D}`), `${legs} ${soclu} ${c.W}x${c.D}`).toBe(c.W > 1000 ? 6 : 4);
      expect(codes(r).has('LEG_NO_ROOM')).toBe(false);
      /* talpa sta in spatele plintei (fara plinta, in spatele muchiei din fata) si nu iese prin spate */
      for (const c of r.model.cabinets) for (const h of c.hardware.filter((x) => x.kind === 'LEG')) expect([c.D / 2 - h.position[2] >= (soclu === 'plinta' ? 98.5 : 39.5), h.position[2] + c.D / 2 >= 39.5], `${legs} ${soclu} ${c.W}x${c.D}`).toEqual([true, true]);
    }
  });
  it('unde nu incap toate, se pun cate au loc, pe mijloc, si se spune', () => {
    for (const legs of both) {
      const r = project([corp('buc_jolly', { latime: 150, adancime: 260 })], { legs: { holes: legs } }), [c] = r.model.cabinets, feet = c.hardware.filter((h) => h.kind === 'LEG');
      expect(check(r, c, legs)).toBe(2);
      for (const h of feet) expect(h.position[0]).toBeCloseTo(-13, 6);
      expect(issue(r, 'LEG_NO_ROOM').map((i) => [i.severity, i.params])).toEqual([['WARN', { fit: 2, all: 4 }]]);
    }
  });
  it('corpurile obisnuite au picioarele unde erau: pe colturi, la 107 mm de fata si 60 de spate', () => {
    const c = project([corp('buc_baza', { latime: 600 })], {}).model.cabinets[0], at = c.hardware.filter((h) => h.kind === 'LEG').map((h) => [h.position[0] + c.W / 2, c.D / 2 - h.position[2]]);
    expect(at).toEqual([[57.5, 107], [57.5, c.D - 60], [542.5, 107], [542.5, c.D - 60]]);
  });
});

describe('productie — confirmatul, cantul, politele pe randuri', () => {
  it('niciun cap de confirmat in fata de sus a unui blat sau a unui capac care se vede: acolo e excentric', () => {
    let checked = 0;
    const all = project(TYPES.map((t) => corp(t)), { joinery: { system: 'CONFIRMAT' } });
    for (const c of all.model.cabinets) for (const p of partsOf(all, c.no, 'TABLE_TOP', 'TOP')) {
      /* corpul pus pe dulap (supra) e jos ca inaltime, dar sta deasupra ochilor */
      if (p.kind === 'TOP' && (c.suspended || c.H > 1200 || c.type === 'dor_supra')) continue;
      checked++;
      expect(p.frames.flatMap((frame) => holes(p, 'CONFIRMAT_FACE').filter((o) => faceNormal(frame, o.face) === '+Y')), `${c.type} ${p.name}`).toEqual([]);
    }
    expect(checked).toBeGreaterThan(10);
    const desk = project([corp('bir_birou', { latime: 1400, inaltime: 750, adancime: 600 })], { joinery: { system: 'CONFIRMAT' } });
    expect([holes(parts(desk, 'TABLE_TOP')[0], 'CONFIRMAT_FACE', 'CAM_BOLT_FACE').map((o) => o.purpose), holes(parts(desk, 'TABLE_LEG')[0], 'CAM').length]).toEqual([['CAM_BOLT_FACE', 'CAM_BOLT_FACE', 'CAM_BOLT_FACE', 'CAM_BOLT_FACE'], 2]);
    expect(issue(desk, 'CONFIRMAT_BLOCKED').map((i) => i.params)).toEqual([{ a: 'Laterală (picior)', b: 'Blat birou' }]);
    const tv = project([corp('liv_comoda_tv', { latime: 1600, inaltime: 450, adancime: 400 })], { joinery: { system: 'CONFIRMAT' } });
    expect(issue(tv, 'CONFIRMAT_BLOCKED').map((i) => i.params?.b)).toContain('Capac (sus)');
    /* capacul inalt nu se vede de sus: acolo confirmatul ramane confirmat */
    const tall = project([corp('dor_dulap', { latime: 1200, inaltime: 2200, usi: 2 })], { joinery: { system: 'CONFIRMAT' } });
    expect(parts(tall, 'TOP').flatMap((p) => holes(p, 'CONFIRMAT_FACE')).length).toBeGreaterThan(0);
    /* fundul unui corp agatat se vede de dedesubt; al unuia care sta pe picioare nu */
    const zones = { columns: [{ width: null, cells: [{ type: 'OPEN' }] }, { width: null, cells: [{ type: 'OPEN' }] }] };
    const [hung, floor] = ['corp_suspendat', 'corp_baza'].map((t) => project([corp(t, { latime: 1200, zones })], { joinery: { system: 'CONFIRMAT' } }));
    expect(issue(hung, 'CONFIRMAT_BLOCKED').map((i) => i.params)).toContainEqual({ a: 'Despărțitor vertical (median)', b: 'Fund (jos)' });
    expect(parts(hung, 'BOTTOM').flatMap((p) => holes(p, 'CONFIRMAT_FACE'))).toEqual([]);
    expect(parts(floor, 'BOTTOM').flatMap((p) => holes(p, 'CONFIRMAT_FACE')).length).toBeGreaterThan(0);
  });
  it('cantul e cel din lista ofertei: sticla si MDF-ul nu au cant', () => {
    const glass = project([corp('liv_vitrina', { optiuni: { deschidere: 'glisante', sticla: true } })], { sliding: { heightDeductionMm: 82 } }), doors = parts(glass, 'SLIDING_DOOR');
    expect(doors.map((p) => [p.materialKind, p.edges])).toEqual([['sticla', { L1: '', L2: '', W1: '', W2: '' }]]);
    const sorted = (a: string, b: string) => [a, b].sort().join('|');
    for (const change of [{}, { optiuni: { sticla: true } }, { optiuni: { deschidere: 'glisante', sticla: true } }, { palFrontId: catalog.mdf[0].id }]) {
      const offer = offerOf(TYPES.map((t) => ({ ...corp(t, 'optiuni' in change ? change : {}), ...('palFrontId' in change ? change : {}) }))), r = productionResult(offer, clona(catalog), { azi: AZI });
      const list = new Map<string, AnyRec>((v2deb.listaDebitare(clona(offer), clona(catalog), { azi: AZI }) as AnyRec).repere.map((x: AnyRec) => [x.id, x]));
      for (const p of r.model.parts) {
        const m = list.get(p.reperId ?? '')?.muchii;
        expect(m && [sorted(p.edges.L1, p.edges.L2), sorted(p.edges.W1, p.edges.W2)], `${JSON.stringify(change)} ${p.id} ${p.name}`).toEqual([sorted(m.l1, m.l2), sorted(m.w1, m.w2)]);
      }
    }
  });
  it('politele mutate pe randurile de gauri nu ajung pe placuta unei balamale fara sa se spuna', () => {
    const wrong: string[] = [];
    let plates = 0;
    const heights = [620, ...Array.from({ length: 50 }, (_, i) => 640 + 40 * i)];
    const r = project(heights.flatMap((inaltime) => [1, 3, 5].map((polite) => corp('dor_dulap', { latime: 600, inaltime, usi: 1, polite, sertare: 0, bara: false }))), { shelves: { holes: 'ROWS' } });
    for (const c of r.model.cabinets) {
      if (['SHELF_ON_HINGE', 'SHELVES_NO_ROOM', 'HINGE_NO_ROOM'].some((x) => codes(r, c.no).has(x))) continue;
      const shelves = partsOf(r, c.no, 'SHELF').flatMap(boxes);
      for (const h of c.hardware.filter((x) => x.kind === 'HINGE_PLATE')) {
        plates++;
        /* placuta ocupa ±30 mm; sub 0,6 mm e doar rostul */
        for (const x of shelves) if (h.position[1] + 29.3 > x.min[1] && h.position[1] - 29.3 < x.max[1]) wrong.push(`${c.H} mm, ${shelves.length} polite: placuta la ${h.position[1]}, polita ${x.min[1]}..${x.max[1]}`);
      }
    }
    expect(plates).toBeGreaterThan(300);
    expect(wrong).toEqual([]);
  });
});

describe('productie — bara de haine', () => {
  /* pentru fiecare bara: gaurile de la amandoua capetele la aceeasi inaltime si adancime, chiar unde sta bara in lista de feronerie */
  function check(r: ProductionResult, label: string): { drilled: number; moved: number } {
    let drilled = 0, moved = 0;
    for (const c of r.model.cabinets) {
      const rails = c.hardware.filter((h) => h.kind === 'RAIL'), all = placed(r, c.no, 'RAIL');
      if (rails.some((h) => !h.drilled)) expect(r.model.issues.some((i) => i.cabinetNo === c.no && i.code === 'RAIL_NO_ROOM'), `${label} ${c.no}`).toBe(true);
      const used = new Set<unknown>();
      for (const h of rails.filter((x) => x.drilled)) {
        drilled++;
        if (Math.abs(h.position[2]) > 1) moved++;
        for (const end of [-1, 1]) for (const dy of [-16, 16]) {
          const x = h.position[0] + (end * (h.size ?? 0)) / 2;
          const hit = all.find((o) => Math.abs(o.mouth[0] - x) < 1.3 && Math.abs(o.mouth[1] - h.position[1] - dy) < 0.05 && Math.abs(o.mouth[2] - h.position[2]) < 0.05);
          expect(hit, `${label} ${c.no}: bara la x ${h.position[0]}, y ${h.position[1]}, z ${h.position[2]}, capatul ${end}`).toBeTruthy();
          used.add(hit);
        }
      }
      expect(used.size, `${label} ${c.no}: gauri fara bara lor`).toBe(all.length);
    }
    return { drilled, moved };
  }
  it('un despartitor cu bara de ambele parti: a doua bara se muta toata, cu amandoua capetele', () => {
    const r = project([corp('dor_dulap', { latime: 1500, inaltime: 2300, adancime: 600, usi: 3, polite: 0, sertare: 0, bara: true })], { rails: { holes: 'PINS32' } });
    const rails = r.model.cabinets[0].hardware.filter((h) => h.kind === 'RAIL');
    expect(rails.length).toBeGreaterThan(1);
    expect(check(r, 'dulap')).toEqual({ drilled: rails.length, moved: Math.floor(rails.length / 2) });
    expect([codes(r).has('RAIL_NO_ROOM'), codes(r).has('HOLES_COLLIDE')]).toEqual([false, false]);
    const sample = productionResult(sampleOffer(), clona(catalog), { azi: AZI }, { rails: { holes: 'PINS32' } });
    expect(check(sample, 'proiectul de proba').drilled).toBeGreaterThan(2);
  });
  it('toate tipurile, zone cu bare la inaltimi diferite si reguli la intamplare', () => {
    const g = random(11), seen = { drilled: 0, moved: 0 };
    const add = (x: { drilled: number; moved: number }) => { seen.drilled += x.drilled; seen.moved += x.moved; };
    for (const change of [{}, { bara: true }, { bara: true, latime: 2400 }]) add(check(project(TYPES.map((t) => corp(t, change)), RULES(g)), JSON.stringify(change)));
    for (let k = 0; k < 20; k++) {
      const list = Array.from({ length: 10 }, () => {
        const columns = Array.from({ length: g.pick([1, 2, 3, 4]) }, () => ({ cells: Array.from({ length: g.pick([1, 1, 2]) }, () => ({ type: g.pick(['OPEN', 'DOOR']), fill: g.pick(['HANGING', 'HANGING', 'SHELVES']), count: g.pick([1, 1, 2]) })) }));
        return corp(g.pick(['dor_dulap', 'corp_baza', 'dor_dulap_glisant']), { latime: g.step(500, 3000, 10) + 300 * (columns.length - 1), inaltime: g.step(1200, 2600, 10), adancime: g.step(300, 700, 5), usi: 2, sertare: 0, polite: 0, zones: { columns } });
      });
      add(check(project(list, RULES(g)), `zone ${k}`));
    }
    expect(seen.drilled).toBeGreaterThan(200);
    expect(seen.moved).toBeGreaterThan(30);
  });
  it('unde bara nu are loc la aceeasi cota pe ambele capete, gaurile ei nu se pun deloc si se spune', () => {
    /* corp de 80 mm adancime: la mijloc trece canalul imbinarii despartitorului, iar mai in fata sau in spate gaura iese din placa */
    const c = corp('corp_baza', { latime: 1200, inaltime: 1800, adancime: 80, usi: 0, sertare: 0, polite: 0, zones: { columns: [1, 2].map(() => ({ cells: [{ type: 'OPEN', fill: 'HANGING', count: 1 }] })) } });
    const r = project([c], { rails: { holes: 'PINS32' } });
    expect(check(r, 'putin adanc')).toEqual({ drilled: 0, moved: 0 });
    expect(placed(r, 'C1', 'RAIL')).toEqual([]);
    expect(issue(r, 'RAIL_NO_ROOM').map((i) => i.severity)).toEqual(['WARN']);
  });
});

describe('productie — ce nu are eroare are program pentru cota din lista', () => {
  it('nicio piesa noua nu e oprita de reparatiile acestea: toate tipurile, reguli implicite', () => {
    const r = project(TYPES.map((t) => corp(t)));
    expect([...new Set([...blockedParts(r.model)].map((id) => r.model.parts.find((p) => p.id === id)?.kind))]).toEqual(['SLIDING_DOOR']);
  });
});
