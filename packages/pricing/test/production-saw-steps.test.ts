/* Productie: ordinea de la fierastrau. Verificatorul de aici nu foloseste nimic din saw-steps.ts: ia fiecare pas asa cum il
   citeste omul de la masina (ce tine, la cat pune opritorul, ce cade, ce ramane) si il masoara pe planul de debitare. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CABINET_TYPES } from '../src/index';
import { cutSheetSvg } from '../src/production/export/cut-drawing';
import { optimizeMaterial } from '../src/production/optimizer';
import { sawOrder, sawSteps, type SawRect, type SawStep } from '../src/production/saw-steps';
import type { CutMaterialPlan, CutSettings, CutSheet, ProductionMaterial, ProductionModel, ProductionPart } from '../src/production/types';
import { corp, offerOf, project, sampleOffer } from './production-fixtures';
import { AZI, clona } from './harness.mjs';
import { productionResult } from '../src/production/model';

const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'catalog.snapshot.json'), 'utf8'));
const board = (length: number, width: number): ProductionMaterial => ({ id: 'pal', name: 'PAL de probă', code: 'P1', supplier: '', kind: 'pal', thickness: 18, grain: true, sheet: { length, width } });
const part = (i: number, length: number, width: number, quantity: number, grain: boolean): ProductionPart => ({
  id: `C1-${String(i + 1).padStart(2, '0')}`, cabinetId: 'c1', cabinetNo: 'C1', reperId: null, name: 'Piesă', kind: 'SHELF', mat: 'corp', materialId: 'pal', materialName: 'PAL de probă', materialCode: 'P1',
  materialKind: 'pal', thickness: 18, length: Math.ceil(length), width: Math.ceil(width), cutLength: length, cutWidth: width, grain, edges: { L1: '', L2: '', W1: '', W2: '' }, perCabinet: quantity, quantity, boardKeys: [], frames: [], ops: [],
});
const model = (parts: ProductionPart[], material: ProductionMaterial): ProductionModel => ({ version: 1, cabinets: [], parts, materials: [material], issues: [] });

const TOL = 0.021;
const near = (a: number, b: number): boolean => Math.abs(a - b) <= TOL;
const equal = (a: SawRect, b: SawRect): boolean => near(a.x, b.x) && near(a.y, b.y) && near(a.l, b.l) && near(a.w, b.w);
const within = (a: SawRect, b: SawRect): boolean => a.x >= b.x - TOL && a.y >= b.y - TOL && a.x + a.l <= b.x + b.l + TOL && a.y + a.w <= b.y + b.w + TOL;
const area = (r: SawRect): number => r.l * r.w;
/* fara `expect` la fiecare masuratoare: la sute de mii de masuratori asta ar fi tot timpul testului */
function must(ok: boolean, what: string): void { if (!ok) throw new Error(what); }

/* numerele de pe desen: cercul fiecarui numar sta pe linia taieturii lui */
function drawnNumbers(svg: string): { x: number; y: number; r: number; k: number }[] {
  const cuts = svg.slice(svg.indexOf('<g data-cuts="1"'));
  /* numarul care nu are loc pe taietura lui sta alaturi: linia lui porneste de pe taietura si ajunge in cerc */
  const beside = new Map([...cuts.matchAll(/<path data-to="(\d+)" d="M([-\d.]+) ([-\d.]+)L([-\d.]+) ([-\d.]+)"/g)].map((m) => [Number(m[1]), m.slice(2).map(Number)]));
  return [...cuts.matchAll(/<circle cx="([-\d.]+)" cy="([-\d.]+)" r="([\d.]+)"[^>]*\/><text[^>]*>(\d+)<\/text>/g)].map((m) => {
    const [x, y, r, k] = m.slice(1).map(Number), line = beside.get(k);
    if (!line) return { x, y, r, k };
    must(line[2] === x && line[3] === y && Math.hypot(line[0] - x, line[1] - y) <= 24 * r + 0.3, `linia numarului ${k} nu ajunge la el`);
    return { x: line[0], y: line[1], r, k };
  });
}

interface Tally { sheets: number; cuts: number; pieces: number; offcuts: number; plainEnd: number; freed: number; beyond: number; bare: number }
const tally = (): Tally => ({ sheets: 0, cuts: 0, pieces: 0, offcuts: 0, plainEnd: 0, freed: 0, beyond: 0, bare: 0 });

function checkSheet(sheet: CutSheet, settings: CutSettings, t: Tally): SawStep[] {
  const { kerfMm: kerf, marginMm: margin, minOffcutMm } = settings, steps = sawSteps(sheet, settings);
  const whole: SawRect = { x: 0, y: 0, l: sheet.length, w: sheet.width };
  t.sheets += 1; t.cuts += steps.length;
  must(steps.length === sheet.cuts.length, 'cate un pas la fiecare taietura');
  const freed: number[] = [], kept: number[] = [];
  let used = 0;
  steps.forEach((s, i) => {
    const c = sheet.cuts[i], at = `pasul ${i}`, X = c.axis === 'X';
    must(s.index === i && s.stage === c.stage && s.axis === c.axis && s.cut.at === c.at && s.cut.from === c.from && s.cut.to === c.to, `${at}: alta taietura decat in plan`);
    /* ce tine in maini a iesit dintr-un pas dinainte, care stie ca urmeaza acesta; prima data e placa intreaga */
    const origin = s.source === null ? whole : steps[s.source].rest.find((b) => b.next === i)?.rect;
    must(!!origin && equal(origin, s.hold) && (s.source === null) === (i === 0) && (s.source ?? -1) < i, `${at}: bucata din maini nu vine de nicaieri`);
    must(sheet.pieces.every((p, k) => within(p, s.hold) === s.pieces.includes(k)) && s.pieces.length > 0, `${at}: piesele din bucata tinuta`);
    /* bucatile si panza acopera exact ce era in maini */
    const size = (r: SawRect) => (X ? r.w : r.l), pos = (r: SawRect) => (X ? r.y : r.x), long = (r: SawRect) => (X ? r.l : r.w), start = (r: SawRect) => (X ? r.x : r.y);
    const out = [...s.off, ...s.rest].sort((a, b) => pos(a.rect) - pos(b.rect));
    must(out.length >= 1 && out.length <= 2, `${at}: ${out.length} bucati dintr-o taietura`);
    must(near(start(s.hold), c.from) && near(start(s.hold) + long(s.hold), c.to), `${at}: taietura nu trece prin toata bucata`);
    for (const o of out) must(near(start(o.rect), start(s.hold)) && near(long(o.rect), long(s.hold)) && within(o.rect, s.hold), `${at}: bucata iese din ce era in maini`);
    const blade: [number, number] = s.front ? [c.at - kerf, c.at] : [c.at, c.at + kerf], end = pos(s.hold) + size(s.hold);
    const low = out.find((o) => pos(o.rect) < c.at - TOL / 2 && near(pos(o.rect), pos(s.hold))), high = out.find((o) => o !== low);
    if (low) must(near(pos(low.rect) + size(low.rect), blade[0]), `${at}: panza nu sta langa bucata de jos`); else must(blade[0] - pos(s.hold) <= TOL, `${at}: a disparut o bucata`);
    if (high) must(near(pos(high.rect), blade[1]) && near(pos(high.rect) + size(high.rect), end), `${at}: panza nu sta langa bucata de sus`); else must(end - blade[1] <= TOL, `${at}: a disparut o bucata`);
    used += area(s.hold) - out.reduce((sum, o) => sum + area(o.rect), 0);
    /* opritorul: masura bucatii dintre el si panza */
    const measured = out.filter((o) => o.measured);
    if (s.front) must(s.stop === null && !measured.length && near(pos(s.hold), 0) && near(c.at, margin) && margin > 0, `${at}: indreptarea marginii`);
    else {
      must(measured.length === 1 && measured[0] === low && s.stop !== null && near(s.stop, size(measured[0].rect)) && near(s.stop, c.at - pos(s.hold)), `${at}: opritorul nu e cota bucatii`);
      must([...s.off, ...s.rest].filter((o) => o.measured)[0] === (s.off[0]?.measured ? s.off[0] : s.rest[0]), `${at}: bucata de la opritor nu e prima`);
    }
    must(s.phase >= 1 && s.phase <= 3 && (s.stage === 0 ? s.phase < 3 : s.phase === s.stage), `${at}: faza`);
    /* ce iese: piesele la locul si la cota din plan */
    for (const o of s.off) {
      if (o.kind === 'PIECE') {
        const p = sheet.pieces[o.piece];
        must(equal(p, o.rect), `${at}: ${p.partId} iese la alta cota`);
        if (o.measured) must(s.stop === (X ? p.w : p.l), `${at}: opritorul nu e chiar cota piesei ${p.partId}`); else t.beyond += 1;
        if (s.number === null) t.freed += 1;
        freed.push(o.piece);
      } else if (o.kind === 'OFFCUT') {
        const f = sheet.offcuts[o.offcut];
        must(within(f, o.rect) && o.rect.l - f.l <= 2 * margin + TOL && o.rect.w - f.w <= 2 * margin + TOL, `${at}: restul de pastrat nu e bucata aceasta`);
        kept.push(o.offcut);
      } else {
        must(!sheet.pieces.some((p) => p.x < o.rect.x + o.rect.l - TOL && p.x + p.l > o.rect.x + TOL && p.y < o.rect.y + o.rect.w - TOL && p.y + p.w > o.rect.y + TOL), `${at}: o piesa e aruncata`);
        /* fara margine: daca ambele laturi ajung la pragul firmei, trebuia pastrat */
        const net = (a: number, l: number, all: number) => Math.min(a + l, all - margin) - Math.max(a, margin);
        must(Math.min(net(o.rect.x, o.rect.l, sheet.length), net(o.rect.y, o.rect.w, sheet.width)) < Math.max(1, minOffcutMm) + TOL, `${at}: un rest bun e aruncat`);
      }
      used += area(o.rect);
    }
    for (const b of s.rest) must(b.pieces.length > 0 && b.next > i && steps[b.next].source === i && b.pieces.every((k) => within(sheet.pieces[k], b.rect)), `${at}: bucata ramasa`);
    if (!s.front && s.number === null) { t.plainEnd += 1; must(end - c.at <= margin + TOL, `${at}: taietura fara numar care nu e capatul`); }
  });
  /* fiecare piesa o data, fiecare rest o data, iar bucatile + panza = placa */
  const all = sheet.pieces.map((_, i) => i);
  if (steps.length) {
    must(JSON.stringify([...freed].sort((a, b) => a - b)) === JSON.stringify(all), 'fiecare piesa iese o data');
    must(Math.abs(used - area(whole)) <= TOL * steps.length * 10_000, 'bucatile si panza nu fac placa intreaga');
    must(JSON.stringify(sawOrder(sheet, settings)) === JSON.stringify(freed), 'ordinea etichetelor');
  } else { t.bare += 1; must(sheet.pieces.length === 1 && equal(sheet.pieces[0], whole) && JSON.stringify(sawOrder(sheet, settings)) === '[0]', 'placa fara taieturi'); }
  must(JSON.stringify([...kept].sort((a, b) => a - b)) === JSON.stringify(sheet.offcuts.map((_, i) => i)), 'fiecare rest de pastrat iese o data');
  t.pieces += sheet.pieces.length; t.offcuts += kept.length;
  return steps;
}
/* numarul pasului = numarul de pe desen, citit din desen */
function checkNumbers(svg: string, sheet: CutSheet, steps: SawStep[]): void {
  const marks = drawnNumbers(svg), numbered = steps.filter((s) => s.number !== null);
  must(marks.length === numbered.length, `desenul are ${marks.length} numere, pasii ${numbered.length}`);
  marks.forEach((m) => {
    const s = steps.find((x) => x.number === m.k);
    must(!!s, `numarul ${m.k} nu e la niciun pas`);
    const { at, from, to } = s!.cut, onX = s!.axis === 'X';
    /* sta la inceputul taieturii; cand acolo e alt numar, aluneca de-a lungul ei, dar ramane pe ea (sau linia lui porneste de pe ea) */
    const along = onX ? m.x - from : sheet.width - m.y - from, off = onX ? m.y - (sheet.width - at) : m.x - at;
    must(Math.abs(off) <= 0.11 && along >= -m.r * 0.2 - 0.2 && along <= Math.max(to - from, m.r * 1.2) + 0.2, `numarul ${m.k} e desenat la alta taietura`);
    must(to > from, 'taietura goala');
  });
}
function checkPlan(plan: CutMaterialPlan, settings: CutSettings, t: Tally, draw?: ProductionModel): void {
  for (const sheet of plan.sheets) { const steps = checkSheet(sheet, settings, t); if (draw) checkNumbers(cutSheetSvg(draw, plan, sheet, { theme: 'print', showCuts: true }), sheet, steps); }
}

/* mulberry32: sir la intamplare, acelasi pe orice calculator */
function random(seed: number): () => number {
  let a = seed | 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const KERFS = [0, 1, 2.2, 3, 3.2, 3.333, 4, 4.4, 4.8, 6, 8, 12], MARGINS = [0, 1, 2, 5, 8, 10, 12.5, 15], OFFCUTS = [0, 50, 250, 300], BOARDS = [[2800, 2070], [2440, 1220], [2070, 2800], [3050, 1300], [2799.5, 2069.5]];
function randomList(seed: number): { parts: ProductionPart[]; material: ProductionMaterial; settings: CutSettings } {
  const r = random(seed), one = <T,>(a: T[]): T => a[Math.floor(r() * a.length)], [L, W] = one(BOARDS), grain = r(), half = r() < 0.3;
  /* mai mult liste mici: acolo ies placile cu forma neobisnuita */
  const count = r() < 0.8 ? 1 + Math.floor(r() * 12) : 12 + Math.floor(r() * 30);
  const settings = { kerfMm: one(KERFS), marginMm: one(MARGINS), minOffcutMm: one(OFFCUTS) };
  const parts = Array.from({ length: count }, (_, i) => {
    const full = r() < 0.06, l = full ? L - 2 * settings.marginMm : 60 + Math.floor(r() ** 1.4 * (L - 80)), w = r() < 0.06 ? W - 2 * settings.marginMm : 40 + Math.floor(r() ** 1.6 * (W * 0.7));
    return part(i, half && l > 100 ? l - 0.5 : l, w, 1 + Math.floor(r() * (r() < 0.2 ? 12 : 4)), grain < 0.35 ? true : grain < 0.7 ? false : r() < 0.5);
  });
  return { parts, material: board(L, W), settings };
}

describe('productie — ordinea de la fierastrau', () => {
  /* 480 de liste: panza de la 0 la 12 mm, marginea de la 0 la 15 mm, cu si fara fibra, cinci marimi de placa.
     Planul nu trebuie sa fie cel mai bun, deci optimizatorul primeste putini pasi */
  const BLOCKS = 8, PER_BLOCK = 60;
  const all = tally();
  it.each(Array.from({ length: BLOCKS }, (_, i) => i))('liste la intamplare, grupa %i: fiecare piesa iese o data, la cota ei', (block) => {
    for (let k = 0; k < PER_BLOCK; k++) {
      const seed = 1000 * (block + 1) + k, { parts, material, settings } = randomList(seed);
      const plan = optimizeMaterial(parts, material, settings, 0.02) as CutMaterialPlan;
      try { checkPlan(plan, settings, all, model(parts, material)); } catch (e) { throw new Error(`lista ${seed} ${JSON.stringify(settings)}: ${(e as Error).message}`); }
    }
  });
  it('listele au trecut prin toate cazurile rare', () => {
    expect(all.sheets).toBeGreaterThan(800);
    expect(all.pieces).toBeGreaterThan(5000);
    /* taieturi fara numar care dau cota; dintre ele, unele scot chiar o piesa; piese iesite dincolo de panza; resturi de pastrat */
    expect(all.plainEnd).toBeGreaterThan(50);
    expect(all.freed).toBeGreaterThan(20);
    expect(all.beyond).toBeGreaterThan(20);
    expect(all.offcuts).toBeGreaterThan(300);
  });

  it('proiectul de proba: toate placile, iar numerele sunt cele de pe desen', () => {
    const { model: m, plan } = productionResult(sampleOffer(), clona(catalog), { azi: AZI }), t = tally();
    for (const x of plan.materials) checkPlan(x, plan.settings, t, m);
    expect(t.pieces).toBe(plan.materials.reduce((s, x) => s + x.sheets.reduce((n, y) => n + y.pieces.length, 0), 0));
    expect(t.sheets).toBeGreaterThan(5);
  });

  it('toate felurile de corp, cu patru fierastraie diferite', () => {
    const cabinets = Object.keys(CABINET_TYPES).map((tip) => corp(tip)), t = tally();
    expect(offerOf(cabinets).corpuri.length).toBeGreaterThan(40);
    for (const cut of [{}, { kerfMm: 3.2, marginMm: 0, minOffcutMm: 300 }, { kerfMm: 12, marginMm: 10, minOffcutMm: 250 }, { kerfMm: 0, marginMm: 15, minOffcutMm: 0 }]) {
      const { plan } = project(cabinets, undefined, cut);
      for (const x of plan.materials) checkPlan(x, plan.settings, t);
    }
    expect(t.pieces).toBeGreaterThan(1000);
  });

  const run = (parts: ProductionPart[], settings: CutSettings, material = board(2800, 2070)) => optimizeMaterial(parts, material, settings, 0.02) as CutMaterialPlan;

  it('piesa cat placa: nicio taietura, piesa e gata', () => {
    const settings = { kerfMm: 4, marginMm: 0, minOffcutMm: 250 }, { sheets } = run([part(0, 2800, 2070, 1, true)], settings);
    expect(sheets[0].cuts).toEqual([]);
    expect(sawSteps(sheets[0], settings)).toEqual([]);
    expect(sawOrder(sheets[0], settings)).toEqual([0]);
  });

  it('piesa cat placa indreptata: patru indreptari, iar ultima scoate piesa la cota ei', () => {
    const settings = { kerfMm: 4, marginMm: 10, minOffcutMm: 250 }, { sheets } = run([part(0, 2780, 2050, 1, true)], settings), steps = sawSteps(sheets[0], settings);
    expect(steps.map((s) => [s.phase, s.front, s.stop, s.number])).toEqual([[1, true, null, null], [1, false, 2050, null], [2, true, null, null], [2, false, 2780, null]]);
    expect(steps[3].off).toEqual([{ kind: 'PIECE', piece: 0, rect: { x: 10, y: 10, l: 2780, w: 2050 }, measured: true }, { kind: 'WASTE', rect: { x: 2794, y: 10, l: 6, w: 2050 }, measured: false }]);
    checkSheet(sheets[0], settings, tally());
  });

  it('panza mai groasa decat marginea ia tot capatul; fara panza, bucatile se ating', () => {
    const thick = { kerfMm: 12, marginMm: 10, minOffcutMm: 250 }, sheet = run([part(0, 700, 500, 6, true)], thick).sheets[0], steps = sawSteps(sheet, thick);
    checkSheet(sheet, thick, tally());
    expect(steps[0]).toMatchObject({ front: true, stop: null, off: [] });
    expect(steps[0].rest[0].rect).toEqual({ x: 0, y: 10, l: 2800, w: 2060 });
    const none = { kerfMm: 0, marginMm: 0, minOffcutMm: 0 }, plain = run([part(0, 1400, 1035, 4, true)], none).sheets[0], cuts = sawSteps(plain, none);
    checkSheet(plain, none, tally());
    /* patru piese din trei taieturi: la ultimele doua ies cate doua deodata, iar opritorul e al celei dintai */
    expect(cuts.map((s) => [s.stop, s.off.map((o) => o.measured)])).toEqual([[1035, []], [1400, [true, false]], [1400, [true, false]]]);
  });

  it('nu ghiceste: un plan care nu se potriveste da eroare, nu un raspuns gresit', () => {
    const settings = { kerfMm: 4, marginMm: 10, minOffcutMm: 250 }, { sheets } = run([part(0, 700, 500, 5, true), part(1, 640, 300, 4, false)], settings), sheet = sheets[0];
    const bad = (change: (s: CutSheet) => void): (() => void) => { const s = clona(sheet) as CutSheet; change(s); return () => { sawSteps(s, settings); }; };
    const sizing = sheet.cuts.findIndex((c) => c.stage === 2);
    expect(sizing).toBeGreaterThan(0);
    expect(sheet.offcuts.length).toBeGreaterThan(0);
    expect(() => sawSteps(sheet, settings)).not.toThrow();
    expect(bad((s) => { s.cuts.splice(sizing, 1); })).toThrow(/fierastrau: placa 1/);
    expect(bad((s) => { s.cuts.push(s.cuts[sizing]); })).toThrow(/0 bucati potrivite/);
    expect(bad((s) => { s.cuts[sizing].at -= 1; })).toThrow(/fierastrau/);
    expect(bad((s) => { s.cuts[sizing].at += 1; })).toThrow(/fierastrau/);
    expect(bad((s) => { s.cuts[sizing].to -= 1; })).toThrow(/0 bucati potrivite/);
    expect(bad((s) => { s.cuts[sizing].stage = 0; })).toThrow(/nici margine, nici capat/);
    expect(bad((s) => { s.pieces[0].x = 2700; })).toThrow(/iese din placa/);
    expect(bad((s) => { s.offcuts.push({ x: 20, y: 20, l: 100, w: 100 }); })).toThrow(/rest de pastrat/);
    expect(bad((s) => { s.cuts = []; })).toThrow(/piese fara taieturi/);
    /* o piesa taiata in doua, desi toate celelalte se potrivesc: nu are voie sa dispara fara un cuvant */
    const placed = (partId: string, x: number, y: number, l: number, w: number) => ({ partId, x, y, l, w, rotated: false });
    const through: CutSheet = { index: 7, length: 1000, width: 500, repeat: 1, usage: 0.25, offcuts: [], pieces: [placed('C1-01', 0, 0, 400, 250), placed('C1-02', 0, 250, 600, 250)],
      cuts: [{ stage: 2, axis: 'Y', at: 400, from: 0, to: 500 }, { stage: 3, axis: 'X', at: 250, from: 0, to: 400 }] };
    expect(() => sawSteps(through, { kerfMm: 0, marginMm: 0 })).toThrow(/placa 7, taietura 1: trece printr-o piesa/);
    /* alt fierastrau decat cel din plan */
    expect(() => sawSteps(sheet, { ...settings, kerfMm: 3 })).toThrow(/fierastrau/);
    expect(() => sawSteps(sheet, { ...settings, marginMm: 8 })).toThrow(/fierastrau/);
  });
});
