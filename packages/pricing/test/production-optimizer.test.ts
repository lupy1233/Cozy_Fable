/* Productie: planul de debitare. Verificatorul de aici nu stie nimic despre optimizator: ia placile, face taieturile una cate
   una pe dreptunghiuri adevarate si cere sa iasa exact piesele, fiecare o data, cu fibra pe lungimea placii. */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { cutListV2 } from '../src/index';
import { cutSheetSvg } from '../src/production/export/cut-drawing';
import { ptxForPlan } from '../src/production/export/cut-files';
import { productionResult } from '../src/production/model';
import { DEFAULT_CUT_SETTINGS, optimizeCutting, optimizeMaterial } from '../src/production/optimizer';
import type { CutMaterialPlan, CutSettings, CutSheet, ProductionMaterial, ProductionModel, ProductionPart } from '../src/production/types';
import { AZI, clona } from './harness.mjs';
import { sampleOffer } from './production-fixtures';

const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'catalog.snapshot.json'), 'utf8'));
const BOARD: ProductionMaterial = { id: 'pal', name: 'PAL de probă', code: 'P1', supplier: '', kind: 'pal', thickness: 18, grain: true, sheet: { length: 2800, width: 2070 } };
let seq = 0;
const part = (length: number, width: number, quantity: number, grain = true): ProductionPart => ({
  id: `C1-${String(++seq).padStart(3, '0')}`, cabinetId: 'c1', cabinetNo: 'C1', reperId: null, name: 'Piesă', kind: 'SHELF', mat: 'corp', materialId: 'pal', materialName: BOARD.name, materialCode: BOARD.code,
  materialKind: 'pal', thickness: 18, length, width, cutLength: length, cutWidth: width, grain, edges: { L1: '', L2: '', W1: '', W2: '' }, perCabinet: quantity, quantity, boardKeys: [], frames: [], ops: [],
});
const rng = (seed: number) => { let a = seed; return () => { a = (Math.imul(a, 1103515245) + 12345) & 0x7fffffff; return a / 0x7fffffff; }; };

/* liste cu cote obisnuite de mobilier (nu sunt date de la clienti) */
function kitchen(seed: number, cabinets: number, grain: boolean): ProductionPart[] {
  const r = rng(seed), out: ProductionPart[] = [], one = <T,>(a: T[]): T => a[Math.floor(r() * a.length)];
  for (let i = 0; i < cabinets; i++) {
    const W = one([300, 400, 450, 500, 600, 600, 800, 900, 1000]), kind = r();
    if (kind < 0.5) { out.push(part(720, 560, 2, grain), part(W - 36, 560, 1, grain), part(W - 36, 100, 2, false)); if (r() < 0.6) out.push(part(W - 38, 530, 1, false)); else out.push(part(W - 98, 120, 6, false), part(500, 120, 6, false)); }
    else if (kind < 0.88) { const H = one([720, 900]); out.push(part(H, 320, 2, grain), part(W - 36, 320, 2, grain), part(W - 38, 300, 1, false)); }
    else { const H = one([2070, 2100, 2280]); out.push(part(H, 560, 2, grain), part(W - 36, 560, 3, grain), part(W - 38, 530, 3, false)); }
  }
  return out;
}
function mixed(seed: number, types: number): ProductionPart[] {
  const r = rng(seed);
  return Array.from({ length: types }, () => part(80 + Math.floor(r() ** 1.6 * 2300), 60 + Math.floor(r() ** 1.5 * 900), 1 + Math.floor(r() * 4), r() < 0.5));
}

interface Rect { x: number; y: number; l: number; w: number }
const near = (a: number, b: number) => Math.abs(a - b) < 0.011;

/* taieturile planului, facute pe rand pe o placa intreaga */
function replay(sheet: CutSheet, settings: CutSettings): Rect[] {
  let live: Rect[] = [{ x: 0, y: 0, l: sheet.length, w: sheet.width }];
  for (const cut of sheet.cuts) {
    const k = cut.axis === 'X' ? 'y' : 'x', z = cut.axis === 'X' ? 'w' : 'l', o = cut.axis === 'X' ? 'x' : 'y', q = cut.axis === 'X' ? 'l' : 'w';
    const i = live.findIndex((r) => near(r[o], cut.from) && near(r[o] + r[q], cut.to) && cut.at > r[k] + 0.01 && cut.at < r[k] + r[z] - 0.01);
    if (i < 0) throw new Error(`taietura fara bucata: ${JSON.stringify(cut)}`);
    const [r] = live.splice(i, 1), front = r[k] === 0 && near(cut.at, settings.marginMm);
    const [a, b] = front ? [cut.at - settings.kerfMm, cut.at] : [cut.at, cut.at + settings.kerfMm];
    const low = { ...r, [z]: a - r[k] } as Rect, high = { ...r, [k]: b, [z]: r[k] + r[z] - b } as Rect;
    live.push(...[low, high].filter((x) => x[z] > 0.01));
  }
  return live;
}

function check(plan: CutMaterialPlan, parts: ProductionPart[], settings: CutSettings): void {
  const byId = new Map(parts.map((p) => [p.id, p])), made = new Map<string, number>(), m = settings.marginMm;
  let area = 0;
  for (const s of plan.sheets) {
    const live = replay(s, settings);
    for (const p of s.pieces) {
      const own = byId.get(p.partId) as ProductionPart;
      made.set(p.partId, (made.get(p.partId) ?? 0) + s.repeat);
      expect([p.l, p.w]).toEqual(p.rotated ? [own.cutWidth, own.cutLength] : [own.cutLength, own.cutWidth]);
      if (own.grain) expect(p.rotated).toBe(false);
      expect(p.x >= m - 0.01 && p.y >= m - 0.01 && p.x + p.l <= s.length - m + 0.01 && p.y + p.w <= s.width - m + 0.01).toBe(true);
      if (!live.some((r) => near(r.x, p.x) && near(r.y, p.y) && near(r.l, p.l) && near(r.w, p.w))) throw new Error(`piesa ${p.partId} nu iese din taieturi: ${JSON.stringify(p)}`);
      area += (p.l * p.w * s.repeat) / (s.length * s.width);
    }
    /* resturile de pastrat ies si ele intregi (marginea nedreptata ramane pe ele) si nu acopera nicio piesa */
    for (const o of s.offcuts) {
      expect(Math.min(o.l, o.w)).toBeGreaterThanOrEqual(settings.minOffcutMm);
      expect(live.some((r) => r.x <= o.x + 0.011 && r.y <= o.y + 0.011 && r.x + r.l >= o.x + o.l - 0.011 && r.y + r.w >= o.y + o.w - 0.011)).toBe(true);
      for (const p of s.pieces) expect(p.x + p.l <= o.x + 0.01 || o.x + o.l <= p.x + 0.01 || p.y + p.w <= o.y + 0.01 || o.y + o.w <= p.y + 0.01).toBe(true);
    }
    expect(Math.max(...s.cuts.map((c) => c.stage))).toBeLessThanOrEqual(3);
  }
  for (const p of parts) expect((made.get(p.id) ?? 0) + (plan.unplaced.find((u) => u.partId === p.id)?.count ?? 0), p.id).toBe(p.quantity);
  expect(plan.sheetCount).toBe(plan.sheets.reduce((s, x) => s + x.repeat, 0));
  if (plan.sheetCount) expect(plan.usage).toBeCloseTo(area / plan.sheetCount, 6);
}
const run = (parts: ProductionPart[], settings = DEFAULT_CUT_SETTINGS, material = BOARD) => optimizeMaterial(parts, material, settings) as CutMaterialPlan;

describe('productie — planul de debitare', () => {
  it('fiecare piesa iese o data, din taieturi complete, cu fibra pe lungimea placii', () => {
    for (const parts of [kitchen(1, 8, true), kitchen(2, 14, false), mixed(3, 25), mixed(4, 60), [part(2780, 2050, 3)], [part(600, 600, 7, false)]]) check(run(parts), parts, DEFAULT_CUT_SETTINGS);
  });

  it('merge si cu panza de 3,2 mm, fara margine sau cu alta placa', () => {
    const parts = kitchen(5, 10, true);
    for (const settings of [{ kerfMm: 3.2, marginMm: 10, minOffcutMm: 250 }, { kerfMm: 4.8, marginMm: 0, minOffcutMm: 300 }, { kerfMm: 0, marginMm: 15, minOffcutMm: 0 }]) check(run(parts, settings), parts, settings);
    /* piesa cat placa dreptata intra si cu panza cu zecimale */
    const full = [part(2780, 700, 2)];
    expect(run(full, { kerfMm: 3.2, marginMm: 10, minOffcutMm: 250 }).sheetCount).toBe(1);
    const small = { ...BOARD, sheet: { length: 2440, width: 1220 } }, some = kitchen(6, 6, false).filter((p) => p.cutLength < 2400);
    check(run(some, DEFAULT_CUT_SETTINGS, small), some, DEFAULT_CUT_SETTINGS);
  });

  it('piesele mai mari decat placa se spun, nu dispar', () => {
    const wide = part(1200, 2300, 2, true), turned = part(1200, 2300, 1, false), long = part(3000, 400, 1, false), ok = part(700, 500, 4);
    const parts = [wide, turned, long, ok], plan = run(parts);
    expect(plan.unplaced).toEqual([{ partId: wide.id, count: 2 }, { partId: long.id, count: 1 }]);
    check(plan, parts, DEFAULT_CUT_SETTINGS);
  });

  it('placile la fel se strang intr-un singur desen, doar cu aceleasi piese', () => {
    const same = [part(900, 670, 90)], plan = run(same);
    expect(plan.sheets.length).toBeLessThanOrEqual(2);
    expect(plan.sheetCount).toBe(10);
    check(plan, same, DEFAULT_CUT_SETTINGS);
    /* aceeasi cota, corpuri diferite: codurile raman corecte */
    const split = [part(900, 670, 5), part(900, 670, 13), part(900, 670, 1), part(900, 670, 8)];
    check(run(split), split, DEFAULT_CUT_SETTINGS);
  });

  it('acelasi rezultat de fiecare data; materialele fara placa nu intra in plan', () => {
    const parts = mixed(9, 40), glass = { ...BOARD, id: 'g', sheet: null };
    expect(JSON.stringify(run(parts))).toBe(JSON.stringify(run(clona(parts))));
    expect(optimizeCutting(parts, [glass, BOARD]).materials.map((m) => m.materialId)).toEqual(['pal']);
    expect(optimizeCutting([], [BOARD]).materials).toEqual([]);
  });

  /* foile si etichetele tiparite dintr-o versiune inghetata se potrivesc doar cu planul de atunci: orice schimbare a lui se vede aici.
     Valorile sunt ale cautarii de pe site din 26 decembrie 2026, dinainte de rucsacul rapid */
  const FIXED: [string, CutSettings, [number, number, number, boolean][]][] = [
    ['bucatarie', DEFAULT_CUT_SETTINGS, [[720, 560, 14, true], [564, 560, 7, true], [564, 100, 14, false], [502, 120, 24, false], [720, 320, 12, true], [764, 320, 6, true], [2070, 560, 2, true], [562, 530, 9, false], [716, 596, 11, true], [140, 596, 8, true]]],
    ['fasii inguste', { kerfMm: 3.2, marginMm: 10, minOffcutMm: 250 }, Array.from({ length: 14 }, (_, i) => [260 + ((i * 337) % 1700), 48 + ((i * 29) % 80), 3 + (i % 7), i % 2 === 0])],
    ['piese la fel', DEFAULT_CUT_SETTINGS, [[900, 670, 90, true]]],
    ['cote amestecate', DEFAULT_CUT_SETTINGS, Array.from({ length: 60 }, (_, i) => [180 + ((i * 397) % 1900), 70 + ((i * 211) % 780), 1 + (i % 4), i % 3 === 0])],
    ['multe tipuri', DEFAULT_CUT_SETTINGS, Array.from({ length: 300 }, (_, i) => [150 + ((i * 613) % 2100), 60 + ((i * 271) % 700), 1, i % 2 === 0])],
  ];
  it('planurile de pana acum raman aceleasi, octet cu octet', () => {
    const print = (settings: CutSettings, rows: [number, number, number, boolean][]) => createHash('sha256').update(JSON.stringify(run(rows.map(([l, w, q, grain], i) => ({ ...part(l, w, q, grain), id: `P${i + 1}` })), settings))).digest('hex').slice(0, 16);
    expect(FIXED.map(([name, settings, rows]) => [name, print(settings, rows)])).toEqual([
      ['bucatarie', '4cf4ec28b49739cd'], ['fasii inguste', '03651e3741402d42'], ['piese la fel', '15f52a8109a5e5a3'], ['cote amestecate', '6fda748436b07e63'], ['multe tipuri', '9673dbbda24ca1ee'],
    ]);
  });

  it('proiectul de proba: aceleasi bucati ca lista de debitare, cel mult cate placi da planul vechi, si iese in fisierul de fierastrau', () => {
    const result = productionResult(sampleOffer(), clona(catalog), { azi: AZI }), { model, plan } = result;
    const old = cutListV2(sampleOffer() as never, clona(catalog), { today: AZI } as never) as unknown as { peMaterial: Record<string, { id?: string; nesting?: { placi: unknown[] } }> };
    const oldSheets = new Map(Object.entries(old.peMaterial).filter(([, g]) => g.nesting).map(([id, g]) => [id, g.nesting!.placi.length]));
    let compared = 0;
    for (const m of plan.materials) {
      const own = model.parts.filter((p) => p.materialId === m.materialId);
      check(m, own, plan.settings);
      expect(m.unplaced).toEqual([]);
      const before = oldSheets.get(m.materialId);
      if (before !== undefined) { compared++; expect(m.sheetCount, m.materialId).toBeLessThanOrEqual(before); }
      expect(ptxForPlan(model, plan, { materialId: m.materialId })).toContain('PATTERNS,1,1');
    }
    expect(compared).toBeGreaterThan(1);
    if (process.env.PROD_DEBUG) fs.writeFileSync(process.env.PROD_DEBUG, JSON.stringify(plan.materials.map((m) => ({ id: m.materialId, sheets: m.sheetCount, old: oldSheets.get(m.materialId), usage: m.usage, cut: m.cutLengthM, offcut: Math.max(0, ...m.sheets.flatMap((s) => s.offcuts.map((o) => (o.l * o.w) / 1e6))) })), null, 1));
  });
});

describe('productie — desenul placii', () => {
  const model = (parts: ProductionPart[]): ProductionModel => ({ version: 1, cabinets: [], parts, materials: [BOARD], issues: [] });
  it('niciun numar de taietura nu e ascuns sub altul; fiecare sta pe taietura lui', () => {
    let numbers = 0;
    for (let seed = 1; seed <= 12; seed += 1) {
      const parts = kitchen(seed, 8, seed % 2 === 0), plan = run(parts);
      for (const sheet of plan.sheets) for (const widthPx of [900, 1000]) {
        const svg = cutSheetSvg(model(parts), plan, sheet, { theme: 'print', widthPx, showCuts: true }), marks = [...svg.slice(svg.indexOf('<g data-cuts="1"')).matchAll(/<circle cx="([-\d.]+)" cy="([-\d.]+)" r="([\d.]+)"/g)].map((m) => m.slice(1).map(Number));
        numbers += marks.length;
        marks.forEach(([x, y, r], i) => marks.slice(i + 1).forEach(([x2, y2, r2]) => expect(Math.hypot(x - x2, y - y2), `sirul ${seed}, numarul ${i + 1}`).toBeGreaterThan(r + r2)));
      }
    }
    expect(numbers).toBeGreaterThan(300);
  });
  it('pe fasiile inguste numerele nu acopera codurile pieselor si nu se acopera intre ele', () => {
    /* 180 de panouri de sertar de 60–110 mm pe o placa: cercul intreg nu incape intre doua coduri. Un numar poate atinge un cod
       cu cel mult doi pixeli din cei 718 ai foii tiparite */
    const parts = [62, 74, 88, 96, 110].flatMap((w, i) => [150, 210, 330].map((l, j) => part(l, w, 9 + i + j, false))), plan = run(parts);
    let numbers = 0, aside = 0, less = 0;
    for (const sheet of plan.sheets) {
      const svg = cutSheetSvg(model(parts), plan, sheet, { theme: 'print', widthPx: 718, showCuts: true }), px = (sheet.length * 1.06) / 718;
      const [pieces, cuts] = [svg.slice(0, svg.indexOf('<g data-cuts="1"')), svg.slice(svg.indexOf('<g data-cuts="1"'))];
      const marks = [...cuts.matchAll(/<circle cx="([-\d.]+)" cy="([-\d.]+)" r="([\d.]+)"/g)].map((m) => m.slice(1).map(Number));
      const codes = [...pieces.matchAll(/<text x="([-\d.]+)" y="([-\d.]+)" font-size="([\d.]+)"[^>]*font-weight="600"( transform="rotate[^"]*")?>([^<]*)</g)].map((m) => { const f = Number(m[3]), half = (m[5].length * f * 0.5) / 2, tall = f * 0.34; return { x: Number(m[1]), y: Number(m[2]), w: m[4] ? tall : half, h: m[4] ? half : tall }; });
      numbers += marks.length; aside += (cuts.match(/data-to=/g) ?? []).length; less += marks.filter(([, , r]) => r < 7.9 * px).length;
      marks.forEach(([x, y, r], i) => {
        marks.slice(i + 1).forEach(([x2, y2, r2]) => expect(Math.hypot(x - x2, y - y2), `numarul ${i + 1}`).toBeGreaterThan(r + r2 - 0.2));
        for (const t of codes) expect(Math.hypot(Math.max(0, Math.abs(t.x - x) - t.w), Math.max(0, Math.abs(t.y - y) - t.h)), `numarul ${i + 1}`).toBeGreaterThan(r - 2 * px);
      });
    }
    expect([numbers > 100, aside > 5, less > 5]).toEqual([true, true, true]);
  });
  it('are fiecare piesa cu codul ei, resturile si taieturile, fara text strain neprotejat', () => {
    const parts = kitchen(7, 6, true);
    parts[0].name = 'Laterală <b>"x"</b> & y';
    const plan = run(parts), sheet = plan.sheets[0], svg = cutSheetSvg(model(parts), plan, sheet, { showCuts: true, highlightPartId: parts[0].id });
    expect(svg.match(/data-part="/g)).toHaveLength(sheet.pieces.length);
    expect(svg).not.toContain('<b>');
    expect(svg).not.toMatch(/NaN|undefined|Infinity/);
    expect((svg.match(/<line /g) ?? []).length).toBe(sheet.cuts.length);
    /* etichetele deschise = etichetele inchise */
    for (const tag of ['g', 'text', 'title', 'svg']) expect((svg.match(new RegExp(`<${tag}[ >]`, 'g')) ?? []).length).toBe((svg.match(new RegExp(`</${tag}>`, 'g')) ?? []).length);
    const print = cutSheetSvg(model(parts), plan, sheet, { theme: 'print', widthPx: 1000 });
    expect(print).not.toContain('var(--');
    if (process.env.PROD_SVG) { fs.writeFileSync(process.env.PROD_SVG, print); fs.writeFileSync(process.env.PROD_SVG.replace('.svg', '-cuts.svg'), cutSheetSvg(model(parts), plan, sheet, { theme: 'print', widthPx: 1000, showCuts: true })); }
  });
});
