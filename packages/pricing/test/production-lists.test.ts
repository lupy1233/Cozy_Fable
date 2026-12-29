/* Productie: lista de comandat si lista pentru cant. Fiecare numar se aduna aici inca o data, direct din model si din plan;
   desenul cantului se compara cu cel tiparit pe eticheta. */
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { edgeJobs, edgePicture, edgeSides, edgeTotals, type EdgeJob } from '../src/production/edge-jobs';
import { CUT_SIZE_ISSUE_CODES, CUT_SIZE_ISSUES, cutLines, cutSizeNotes } from '../src/production/export/cut-files';
import { productionLabelsHtml } from '../src/production/export/documents';
import { DRAWING_TEXTS } from '../src/production/export/drawing-texts';
import { productionResult } from '../src/production/model';
import { hardwareTotals, orderList, type OrderList } from '../src/production/order-list';
import { HARDWARE_KINDS, type EdgeBand, type EdgeId, type ProductionPart, type ProductionResult } from '../src/production/types';
import { blockedParts } from '../src/production/validate';
import { AZI, clona } from './harness.mjs';
import { corp, project, sampleOffer } from './production-fixtures';

const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'catalog.snapshot.json'), 'utf8'));
const EDGES: EdgeId[] = ['L1', 'L2', 'W1', 'W2'];
const side = (p: ProductionPart, e: EdgeId): number => (e.startsWith('L') ? p.length : p.width);
const pieces = (parts: { quantity: number }[]): number => parts.reduce((s, p) => s + p.quantity, 0);
let sample: ProductionResult, other: ProductionResult;
beforeAll(() => {
  sample = productionResult(sampleOffer(), clona(catalog), { azi: AZI });
  /* ce lipseste din proiectul de proba: sticla, MDF gata vopsit, sertare metalice, corp in doua bucati, sertare cu glisiere simple */
  other = project([
    corp('liv_vitrina', { optiuni: { sticla: true } }), { ...corp('buc_baza'), palFrontId: catalog.mdf[0].id }, corp('buc_sertare', { optiuni: { tipSertar: 'tandembox' }, cantitate: 3 }),
    corp('dor_comoda', { sertare: 4 }), corp('dor_dulap', { latime: 1500, inaltime: 2300, adancime: 600, usi: 3, polite: 4, bara: true, cantitate: 2 }), corp('dor_dulap_glisant', { latime: 1800, inaltime: 2300, adancime: 650, usi: 2, polite: 3 }),
  ]);
});
const both = (): [string, ProductionResult][] => [['proiectul de proba', sample], ['celelalte feluri', other]];

describe('productie — lista de comandat', () => {
  it('placile sunt cele din plan, cu ultima si cu piesele care nu incap', () => {
    for (const [name, r] of both()) {
      const { sheets } = orderList(r.model, r.plan);
      expect(sheets.map((s) => [s.materialId, s.sheets, s.pieces, s.unplaced]), name).toEqual(r.plan.materials.map((m) => [m.materialId, m.sheetCount, m.pieceCount, m.unplaced]));
      for (const s of sheets) {
        const m = r.model.materials.find((x) => x.id === s.materialId)!, plan = r.plan.materials.find((x) => x.materialId === s.materialId)!;
        expect([s.name, s.code, s.supplier, s.thickness, s.length, s.width]).toEqual([m.name, m.code, m.supplier, m.thickness, m.sheet!.length, m.sheet!.width]);
        expect(s.areaM2).toBeCloseTo((s.sheets * s.length * s.width) / 1e6, 2);
        expect(s.usage).toBe(plan.usage);
        expect(plan.sheets.every((x) => x.usage >= s.lastUsage!) && plan.sheets.some((x) => x.usage === s.lastUsage)).toBe(true);
      }
      /* fiecare piesa din placi e ori pe o placa, ori la cele care nu incap */
      const sheeted = r.model.parts.filter((p) => r.model.materials.find((m) => m.id === p.materialId)?.sheet);
      expect(sheets.reduce((s, x) => s + x.pieces + x.unplaced.reduce((n, u) => n + u.count, 0), 0)).toBe(pieces(sheeted));
    }
    const wide = clona(sample) as ProductionResult, p = wide.plan.materials[0];
    p.sheets = []; p.sheetCount = 0; p.pieceCount = 0; p.unplaced = [{ partId: 'C1-01', count: 2 }];
    expect(orderList(wide.model, wide.plan).sheets[0]).toMatchObject({ sheets: 0, areaM2: 0, lastUsage: null, unplaced: [{ partId: 'C1-01', count: 2 }] });
  });

  it('materialele fara placa se comanda la cota finita, cu codurile din lista de debitare', () => {
    const { ready } = orderList(other.model, other.plan), out = other.model.parts.filter((p) => !other.model.materials.find((m) => m.id === p.materialId)?.sheet);
    expect(new Set(ready.map((r) => r.kind))).toEqual(new Set(['sticla', 'mdf']));
    expect(ready.reduce((s, r) => s + r.pieces, 0)).toBe(pieces(out));
    expect(ready.flatMap((r) => r.lines.flatMap((l) => l.parts.map((p) => p.id))).sort()).toEqual(out.map((p) => p.id).sort());
    for (const r of ready) {
      expect(r.areaM2).toBeCloseTo(out.filter((p) => p.materialId === r.materialId).reduce((s, p) => s + (p.length * p.width * p.quantity) / 1e6, 0), 2);
      for (const l of r.lines) expect(cutLines(other.model).find((x) => x.code === l.code)).toEqual(l);
    }
    expect(orderList(sample.model, sample.plan).ready.flatMap((r) => r.lines).every((l) => !l.fromSheet)).toBe(true);
  });

  it('feroneria: fiecare bucata din model o data, glisierele in perechi, cele din setul metalic spuse separat', () => {
    for (const [name, r] of both()) {
      const rows = hardwareTotals(r.model), of = (kind: string) => rows.filter((x) => x.kind === kind);
      for (const kind of HARDWARE_KINDS) {
        const all = r.model.cabinets.reduce((s, c) => s + c.quantity * c.hardware.filter((h) => h.kind === kind).length, 0);
        expect(of(kind).reduce((s, x) => s + x.count, 0), `${name} ${kind}`).toBe(kind === 'RUNNER' ? all / 2 : all);
        expect(of(kind).every((x) => x.unit === (kind === 'RUNNER' ? 'PAIR' : 'PIECE'))).toBe(true);
      }
      for (const x of rows) {
        expect(x.cabinets.reduce((s, c) => s + c.count, 0)).toBe(x.count);
        expect(new Set(x.cabinets.map((c) => c.id)).size).toBe(x.cabinets.length);
      }
      /* cate o pereche pe sertar */
      const drawers = (system: string) => r.model.cabinets.reduce((s, c) => s + c.quantity * c.drawers.filter((d) => d.system === system).length, 0);
      expect(of('RUNNER').filter((x) => x.fromSet).reduce((s, x) => s + x.count, 0)).toBe(drawers('BOX_SYSTEM'));
      expect(of('RUNNER').filter((x) => !x.fromSet).reduce((s, x) => s + x.count, 0)).toBe(drawers('BALL_SLIDE'));
      expect(rows.filter((x) => x.fromSet).every((x) => x.kind === 'RUNNER')).toBe(true);
      expect(rows.map((x) => HARDWARE_KINDS.indexOf(x.kind))).toEqual([...rows.map((x) => HARDWARE_KINDS.indexOf(x.kind))].sort((a, b) => a - b));
    }
    expect(hardwareTotals(other.model).some((x) => x.fromSet)).toBe(true);
    /* cele dupa sablon nu se amesteca cu cele din program */
    const legs = other.model.cabinets.flatMap((c) => c.hardware.filter((h) => h.kind === 'LEG').map((h) => [h.size, h.drilled !== false]));
    expect(hardwareTotals(other.model).filter((x) => x.kind === 'LEG').length).toBe(new Set(legs.map((x) => JSON.stringify(x))).size);
    const mixed = clona(sample) as ProductionResult, cams = hardwareTotals(mixed.model).find((x) => x.kind === 'CAM')!.count, c = mixed.model.cabinets.find((x) => x.quantity === 1 && x.hardware.some((h) => h.kind === 'CAM'))!;
    c.hardware.find((h) => h.kind === 'CAM')!.drilled = false;
    expect(hardwareTotals(mixed.model).filter((x) => x.kind === 'CAM').map((x) => [x.drilled, x.count])).toEqual([[true, cams - 1], [false, 1]]);
  });

  it('piesele cu alta cota decat in plan: aceleasi ca la „Observații”, cu placile pe care stau', () => {
    for (const [, r] of both()) {
      const { otherSizes } = orderList(r.model, r.plan), notes = cutSizeNotes(r.model), wrong = blockedParts(r.model);
      expect(otherSizes.parts.map((p) => p.partId).sort()).toEqual([...notes.keys()].sort());
      for (const p of otherSizes.parts) expect(p.mark).toBe(wrong.has(p.partId) ? 'ERROR' : 'WARN');
      expect(otherSizes.pieces).toBe(pieces(r.model.parts.filter((p) => notes.has(p.id))));
      let touched = 0;
      for (const m of r.plan.materials) for (const s of m.sheets) if (s.pieces.some((p) => notes.has(p.partId))) touched += s.repeat;
      expect(otherSizes.sheets).toBe(touched);
      expect(touched).toBeGreaterThan(0);
      /* aceeasi placa taiata de trei ori se numara de trei ori; o gaura gresita opreste piesa, dar nu ii schimba cota */
      const more = clona(r) as ProductionResult, sheet = more.plan.materials.flatMap((m) => m.sheets).find((s) => s.pieces.some((p) => notes.has(p.partId)))!, fine = more.model.parts.find((p) => !notes.has(p.id) && p.ops.length)!;
      sheet.repeat += 2;
      more.model.issues.push({ code: 'HOLES_COLLIDE', severity: 'ERROR', partId: fine.id, cabinetId: fine.cabinetId, cabinetNo: fine.cabinetNo, message: 'Găuri suprapuse.' });
      expect(blockedParts(more.model).has(fine.id)).toBe(true);
      expect(orderList(more.model, more.plan).otherSizes).toEqual({ ...otherSizes, sheets: touched + 2 });
    }
    expect(CUT_SIZE_ISSUE_CODES).toEqual(Object.keys(CUT_SIZE_ISSUES));
  });

  it('proiectul gol da o lista goala', () => {
    const empty: OrderList = { sheets: [], bands: [], ready: [], hardware: [], otherSizes: { parts: [], pieces: 0, sheets: 0 } };
    expect(orderList({ version: 1, cabinets: [], parts: [], materials: [], issues: [] }, { ...sample.plan, materials: [] })).toEqual(empty);
  });
});

describe('productie — lista pentru cant', () => {
  const direct = (r: ProductionResult, band: EdgeBand, materialId: string | null, thickness: number) => {
    const own = r.model.parts.filter((p) => p.materialId === materialId && p.thickness === thickness && EDGES.some((e) => p.edges[e] === band)), on = own.flatMap((p) => EDGES.filter((e) => p.edges[e] === band).map((e) => ({ p, e })));
    return {
      metres: on.reduce((s, { p, e }) => s + (side(p, e) * p.quantity) / 1000, 0), edges: on.reduce((s, { p }) => s + p.quantity, 0), pieces: pieces(own), codes: own.length,
      shortest: Math.min(...on.map(({ p, e }) => side(p, e))), narrowest: Math.min(...on.map(({ p, e }) => (e.startsWith('L') ? p.width : p.length))),
    };
  };
  const files = () => sample.rules.files;

  it('metrii, laturile si piesele sunt cele din model; intai cantul de 2 mm', () => {
    for (const [name, r] of both()) {
      const totals = edgeTotals(r.model);
      expect(totals.length, name).toBeGreaterThan(1);
      expect(totals.map((t) => t.band)).toEqual([...totals.map((t) => t.band)].sort((a, b) => Number(b === '2') - Number(a === '2')));
      expect(new Set(totals.map((t) => JSON.stringify([t.materialId, t.thickness, t.band]))).size).toBe(totals.length);
      for (const t of totals) {
        const d = direct(r, t.band, t.materialId, t.thickness);
        expect(t.metres).toBeCloseTo(d.metres, 2);
        expect([t.edges, t.pieces, t.codes, t.shortest.mm, t.narrowest.mm]).toEqual([d.edges, d.pieces, d.codes, d.shortest, d.narrowest]);
        const p = r.model.parts.find((x) => x.id === t.shortest.partId)!;
        expect(EDGES.some((e) => p.edges[e] === t.band && side(p, e) === t.shortest.mm)).toBe(true);
      }
      const all = r.model.parts.reduce((s, p) => s + p.quantity * EDGES.filter((e) => p.edges[e]).length, 0);
      expect(totals.reduce((s, t) => s + t.edges, 0)).toBe(all);
      expect(orderList(r.model, r.plan).bands).toEqual(totals);
    }
  });

  it('fiecare piesa cu cant e o data in lista cantului ei, pe randul cu cota si laturile ei', () => {
    for (const [, r] of both()) {
      const jobs = edgeJobs(r.model, r.rules.files), byId = new Map(r.model.parts.map((p) => [p.id, p]));
      expect(jobs.map(({ rows: _rows, ...total }) => total)).toEqual(edgeTotals(r.model));
      for (const j of jobs) {
        const ids = j.rows.flatMap((x) => x.parts.map((p) => p.id));
        expect([...ids].sort()).toEqual(r.model.parts.filter((p) => p.materialId === j.materialId && p.thickness === j.thickness && EDGES.some((e) => p.edges[e] === j.band)).map((p) => p.id).sort());
        expect(j.rows.reduce((s, x) => s + x.quantity, 0)).toBe(j.pieces);
        expect(j.rows.reduce((s, x) => s + x.quantity * x.sides.reduce((n, y) => n + y.mm, 0), 0) / 1000).toBeCloseTo(j.metres, 1);
        for (const row of j.rows) {
          expect(row.sides.length).toBeGreaterThan(0);
          expect(row.sides.every((s) => s.band === j.band) && row.others.every((s) => s.band !== j.band)).toBe(true);
          for (const { id, quantity } of row.parts) {
            const p = byId.get(id)!;
            expect([p.name, p.length, p.width, p.cutLength, p.cutWidth, p.quantity]).toEqual([row.name, row.length, row.width, row.cutLength, row.cutWidth, quantity]);
            expect(row.sides.map((s) => s.mm)).toEqual(EDGES.filter((e) => p.edges[e] === j.band).map((e) => side(p, e)).sort((a, b) => b - a));
            expect(row.others.length).toBe(EDGES.filter((e) => p.edges[e] && p.edges[e] !== j.band).length);
          }
        }
        expect(j.rows.map((x) => x.width)).toEqual([...j.rows.map((x) => x.width)].sort((a, b) => b - a));
      }
    }
  });

  /* desenul de pe eticheta, citit din HTML: ce latura e trasa si cu ce grosime, si cuvintele de langa ea */
  const onLabel = (html: string, id: string) => {
    const label = html.split('<div class="label').find((x) => x.includes(`<div class="code">${id}</div>`))!, svg = label.match(/<svg class="edges".*?<\/svg>/s)![0];
    const lines = [...svg.matchAll(/<path d="M([\d.]+) ([\d.]+)L([\d.]+) ([\d.]+)" stroke="#000" stroke-width="([\d.]+)"/g)].map((m) => m.slice(1).map(Number));
    const words = [...svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)"[^>]*>([^<]*)<\/text>/g)].map((m) => ({ x: Number(m[1]), y: Number(m[2]), text: m[3] }));
    const at = (x: number, y: number, turned: boolean) => (turned ? (x < 50 ? 'LEFT' : 'RIGHT') : y < 26 ? 'TOP' : 'BOTTOM');
    return {
      bands: Object.fromEntries(lines.map(([x0, y0, x1, y1, w]) => [at((x0 + x1) / 2, (y0 + y1) / 2, x0 === x1), w > 3 ? '2' : '0.4'])),
      words: Object.fromEntries(words.map((w) => [at(w.x, w.y, w.x !== 50), w.text])),
      up: label.match(/<\/svg>([^<]*) în sus<\/div>/)![1],
    };
  };
  it('desenul e chiar cel de pe eticheta: aceleasi laturi, aceleasi cuvinte, aceeasi fata in sus', () => {
    const info = { projectNumber: 'OF-1', versionNo: 1, day: '2026-12-25', companyName: 'Firma' };
    let banded = 0, short = 0;
    /* piesa cu eroare nu are program: pe eticheta sta cu fata A in sus, chiar daca gaurile ei ar cere-o invers */
    const wrongOne = clona(sample) as ProductionResult, down = wrongOne.model.parts.find((p) => edgePicture(p, files()).faceUp === 'B' && edgeSides(edgePicture(p, files())).length)!;
    wrongOne.model.issues.push({ code: 'HOLES_COLLIDE', severity: 'ERROR', partId: down.id, cabinetId: down.cabinetId, cabinetNo: down.cabinetNo, message: 'Găuri suprapuse.' });
    expect(edgePicture(down, files(), false).faceUp).toBe('A');
    for (const [, r] of [...both(), ['piesa cu eroare', wrongOne] as const]) {
      const html = productionLabelsHtml(r, info), wrong = blockedParts(r.model), rows = new Map(edgeJobs(r.model, r.rules.files).flatMap((j) => j.rows.flatMap((x) => x.parts.map((p) => [`${p.id}|${j.band}`, x] as const))));
      for (const p of r.model.parts) {
        const picture = edgePicture(p, r.rules.files, !wrong.has(p.id)), label = onLabel(html, p.id);
        expect(Object.fromEntries(Object.entries(picture.bands).filter(([, b]) => b)), p.id).toEqual(label.bands);
        expect(picture.words, p.id).toEqual(label.words);
        expect(picture.up).toBe(label.up);
        for (const e of edgeSides(picture)) {
          banded += 1;
          /* latura scurta cantuita la piesele mai late decat lungi: exact cele desenate gresit in liste pana acum */
          if (p.width > p.length && e.mm === p.length) short += 1;
          expect(e.mm).toBe(e.at === 'BOTTOM' || e.at === 'TOP' ? picture.lx : picture.ly);
          const row = rows.get(`${p.id}|${e.band}`)!;
          expect(row.picture.bands).toEqual(picture.bands);
          expect(row.picture.up).toBe(label.up);
          expect(row.sides.find((s) => s.at === e.at)?.word ?? null).toBe(label.words[e.at] ?? null);
        }
        expect(picture.lx >= picture.ly).toBe(true);
        expect([picture.lx, picture.ly].sort((a, b) => a - b)).toEqual([p.length, p.width].sort((a, b) => a - b));
      }
    }
    expect(banded).toBeGreaterThan(200);
    expect(short).toBeGreaterThan(5);
  });

  it('o placa cu ambele feluri de cant e in amandoua listele, fiecare cu laturile ei; in engleza cuvintele sunt in engleza', () => {
    const r = clona(sample) as ProductionResult, p = r.model.parts.find((x) => x.name === 'Laterală' && x.edges.L1 === '0.4')!;
    p.edges = { L1: '2', L2: '0.4', W1: '', W2: '0.4' };
    const mine = (jobs: EdgeJob[]) => jobs.flatMap((j) => j.rows.filter((x) => x.parts.some((y) => y.id === p.id)).map((x) => ({ band: j.band, own: x.sides.map((s) => s.mm), rest: x.others.map((s) => s.mm), words: x.sides.map((s) => s.word) })));
    const ro = mine(edgeJobs(r.model, files())), en = mine(edgeJobs(r.model, files(), 'en'));
    expect(ro.map((x) => [x.band, x.own, x.rest])).toEqual([['2', [p.length], [p.length, p.width]], ['0.4', [p.length, p.width], [p.length]]]);
    const { ro: a, en: b } = DRAWING_TEXTS;
    expect(ro[0].words).toEqual([a.sides.FRONT]);
    expect(en[0].words).toEqual([b.sides.FRONT]);
  });

  it('gaurire inainte de cant: placa sta pe masa dupa cotele de taiere, ca pe eticheta ei', () => {
    const r = project([corp('dor_dulap', { latime: 1500, inaltime: 2300, adancime: 600, usi: 3, polite: 4, sertare: 2 })], { files: { programSize: 'CUT', flipAxis: 'LONG' } }), html = productionLabelsHtml(r, { projectNumber: 'OF-1', versionNo: null, day: '2026-12-25', companyName: '' });
    const wrong = blockedParts(r.model);
    for (const p of r.model.parts) expect(edgePicture(p, r.rules.files, !wrong.has(p.id)).words, p.id).toEqual(onLabel(html, p.id).words);
  });
});
