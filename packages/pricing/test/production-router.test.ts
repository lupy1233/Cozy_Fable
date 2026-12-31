/* Productie: placa intreaga pentru router. Fisierul se citeste inapoi cu un cititor DXF scris aici, iar fiecare gaura se duce pe
   piesa finita doar din conturul desenat: piesa e recunoscuta dupa locul ei in plan, apoi se cere aceeasi asezare (rotatie, nu
   oglinda) pentru toate gaurile ei. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { productionResult } from '../src/production/model';
import { routerFiles } from '../src/production/export/sheet-dxf';
import { firstPlacement } from '../src/production/programs';
import type { CutPlacement, HoleOp, ProductionPart, ProductionResult } from '../src/production/types';
import { AZI } from './harness.mjs';
import { ownBody } from './own-bodies';
import { sampleOffer } from './production-fixtures';

const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'catalog.snapshot.json'), 'utf8'));
/* toate feroneriile pornite: cat mai multe feluri de gauri pe placa */
const result = productionResult(sampleOffer() as never, catalog as never, {
  azi: AZI, rules: { runners: { ball: 'BALL_45', box: 'MATRIX_BOX_S35' }, handles: { holes: 'BAR' }, hinges: { screwPattern: 'P45_95' } },
} as never) as ProductionResult;

interface Shape { kind: string; layer: string; points: [number, number][]; radius: number; text: string; height: number }
/* DXF R12: perechi cod / valoare pe doua randuri */
function readDxf(text: string): Shape[] {
  const rows = text.split('\r\n'), pairs: [number, string][] = [];
  for (let i = 0; i + 1 < rows.length; i += 2) pairs.push([Number(rows[i]), rows[i + 1]]);
  const start = pairs.findIndex((p, i) => p[0] === 2 && p[1] === 'ENTITIES' && pairs[i - 1][1] === 'SECTION');
  const out: Shape[] = [];
  let now: Shape | null = null, vertex = false;
  for (const [code, value] of pairs.slice(start + 1)) {
    if (code === 0) {
      if (value === 'ENDSEC') break;
      vertex = value === 'VERTEX';
      if (vertex || value === 'SEQEND') { if (vertex) now?.points.push([NaN, NaN]); continue; }
      now = { kind: value, layer: '', points: value === 'POLYLINE' ? [] : [[NaN, NaN]], radius: 0, text: '', height: 0 };
      out.push(now);
      continue;
    }
    if (!now) continue;
    if (code === 8 && !now.layer) now.layer = value;
    if (now.kind === 'POLYLINE' && !vertex) continue;
    const last = now.points[now.points.length - 1];
    if (code === 10) last[0] = Number(value); else if (code === 20) last[1] = Number(value);
    else if (code === 40) { now.radius = Number(value); now.height = Number(value); } else if (code === 1) now.text = value;
  }
  return out;
}
const box = (s: Shape) => {
  const xs = s.points.map((p) => p[0]), ys = s.points.map((p) => p[1]);
  return { x: Math.min(...xs), y: Math.min(...ys), l: Math.max(...xs) - Math.min(...xs), w: Math.max(...ys) - Math.min(...ys) };
};
const near = (a: number, b: number, e = 0.02) => Math.abs(a - b) <= e;

/* gaurile cerute de piesa pe fata data, in cote de taiere: cantul de 2 mm nu e inca pe placa */
const band = (part: ProductionPart, e: 'L1' | 'W1') => (part.edges[e] === '2' ? 2 : 0);
const wanted = (part: ProductionPart, face: 'A' | 'B') => part.ops
  .filter((o): o is HoleOp => o.kind === 'HOLE' && (o.face === 'A' || o.face === 'B') && (!!o.through || o.face === face))
  .map((o) => ({ u: o.p - band(part, 'W1'), v: o.q - band(part, 'L1'), r: o.d / 2 }));

/* cele patru asezari permise ale fetei A (rotatii) si cele patru ale fetei B (rotatii ale placii intoarse) */
type Map2 = (u: number, v: number) => [number, number];
function turns(part: ProductionPart, face: 'A' | 'B'): { map: Map2; det: number }[] {
  const L = part.cutLength, W = part.cutWidth;
  const base: Map2 = face === 'A' ? (u, v) => [u, v] : (u, v) => [L - u, v];
  return [0, 1, 2, 3].map((k) => ({
    det: face === 'A' ? 1 : -1,
    map: (u, v) => { const [x, y] = base(u, v); return k === 0 ? [x, y] : k === 1 ? [W - y, x] : k === 2 ? [L - x, W - y] : [y, L - x]; },
  }));
}

function check(shapes: Shape[], pieces: CutPlacement[], parts: Map<string, ProductionPart>, sheet: { length: number; width: number }): { holes: number; turned: number } {
  const plate = shapes.filter((s) => s.layer === 'INFO_SHEET');
  expect(plate).toHaveLength(1);
  expect(box(plate[0])).toEqual({ x: 0, y: 0, l: sheet.length, w: sheet.width });
  const outlines = shapes.filter((s) => s.layer.startsWith('PANEL_T'));
  expect(outlines).toHaveLength(pieces.length);
  const circles = shapes.filter((s) => s.kind === 'CIRCLE');
  let holes = 0, turned = 0;
  for (const at of pieces) {
    const part = parts.get(at.partId) as ProductionPart;
    const outline = outlines.filter((s) => { const b = box(s); return near(b.x, at.x) && near(b.y, at.y) && near(b.l, at.l) && near(b.w, at.w); });
    expect(outline, `${at.partId}: conturul ei`).toHaveLength(1);
    expect(near(at.l, at.rotated ? part.cutWidth : part.cutLength) && near(at.w, at.rotated ? part.cutLength : part.cutWidth), `${at.partId}: cota de taiere`).toBe(true);
    if (at.rotated) turned += 1;
    const here = circles.filter((c) => { const [x, y] = c.points[0]; return x > at.x && x < at.x + at.l && y > at.y && y < at.y + at.w; })
      .map((c) => ({ x: c.points[0][0] - at.x, y: c.points[0][1] - at.y, r: c.radius }));
    /* exista o fata si o rotatie care pun TOATE gaurile la locul lor, cu lungimea piesei pe directia spusa de plan */
    const fits = (['A', 'B'] as const).flatMap((face) => {
      const holesOf = wanted(part, face);
      if (holesOf.length !== here.length) return [];
      return turns(part, face).filter((_, k) => (k % 2 === 1) === at.rotated)
        .filter((t) => holesOf.every((h) => { const [x, y] = t.map(h.u, h.v); return here.some((c) => near(c.x, x) && near(c.y, y) && near(c.r, h.r)); })).map(() => face);
    });
    expect(fits.length, `${at.partId}: ${here.length} gauri la locul lor`).toBeGreaterThan(0);
    holes += here.length;
  }
  expect(holes, 'nicio gaura in afara pieselor').toBe(circles.length);
  return { holes, turned };
}

describe('productie — placa intreaga pentru router', () => {
  const parts = new Map(result.model.parts.map((p) => [p.id, p]));
  it('fara freza data: exact planul de debitare; fiecare piesa cu gaurile ei, nicio oglindire', () => {
    const made = routerFiles(result.model, result.plan);
    expect(made.plan).toBe(result.plan);
    const sheets = result.plan.materials.flatMap((m) => m.sheets.map((s) => ({ m, s })));
    expect(made.files).toHaveLength(sheets.length);
    let holes = 0, turned = 0;
    made.files.forEach((f, i) => {
      const { m, s } = sheets[i];
      expect([f.materialId, f.sheet, f.repeat, f.pieces]).toEqual([m.materialId, s.index, s.repeat, s.pieces.length]);
      const got = check(readDxf(f.content), s.pieces, parts, s);
      holes += got.holes; turned += got.turned;
    });
    expect(holes).toBeGreaterThan(500);
    expect(turned, 'se probeaza si piese rotite').toBeGreaterThan(0);
  });
  it('cu freza de 12: planul se reface, intre conturi raman cel putin 12 mm, piesele sunt aceleasi', () => {
    const made = routerFiles(result.model, result.plan, { cutterMm: 12 });
    expect(made.plan.settings).toEqual({ ...result.plan.settings, kerfMm: 12 });
    const count = (plan: typeof made.plan) => plan.materials.map((m) => m.pieceCount + m.unplaced.reduce((n, u) => n + u.count, 0));
    expect(count(made.plan)).toEqual(count(result.plan));
    const sheets = made.plan.materials.flatMap((m) => m.sheets);
    made.files.forEach((f, i) => {
      check(readDxf(f.content), sheets[i].pieces, parts, sheets[i]);
      const p = sheets[i].pieces;
      for (let a = 0; a < p.length; a++) for (let b = a + 1; b < p.length; b++) {
        const dx = Math.max(p[a].x - (p[b].x + p[b].l), p[b].x - (p[a].x + p[a].l)), dy = Math.max(p[a].y - (p[b].y + p[b].w), p[b].y - (p[a].y + p[a].w));
        expect(Math.max(dx, dy)).toBeGreaterThanOrEqual(12 - 0.011);
      }
    });
    expect(made.warnings.at(-1)).toContain('12 mm');
  });
  it('verificarea de mai sus chiar prinde o piesa gaurita in oglinda', () => {
    const { files } = routerFiles(result.model, result.plan), sheets = result.plan.materials.flatMap((m) => m.sheets);
    let tried = 0;
    for (let i = 0; i < files.length && tried < 12; i++) {
      const sheet = sheets[i], shapes = readDxf(files[i].content);
      for (const at of sheet.pieces) {
        const here = new Set(shapes.filter((s) => s.kind === 'CIRCLE' && s.points[0][0] > at.x && s.points[0][0] < at.x + at.l && s.points[0][1] > at.y && s.points[0][1] < at.y + at.w));
        const flip = (x: number, y: number): [number, number] => [2 * at.x + at.l - x, y];
        /* o piesa simetrica fata de o axa e aceeasi si in oglinda (eventual intoarsa cu 180 de grade), iar cu gauri doar de trecere
           se poate face si de pe cealalta fata: acolo nu e nicio greseala de prins */
        const covers = (turn: boolean) => [...here].every((h) => {
          const [fx, fy] = flip(...h.points[0]), x = turn ? 2 * at.x + at.l - fx : fx, y = turn ? 2 * at.y + at.w - fy : fy;
          return [...here].some((k) => near(k.points[0][0], x) && near(k.points[0][1], y) && near(k.radius, h.radius));
        });
        const blind = (parts.get(at.partId) as ProductionPart).ops.some((o) => o.kind === 'HOLE' && !o.through && (o.face === 'A' || o.face === 'B'));
        if (!blind || covers(false) || covers(true)) continue;
        tried += 1;
        const wrong = shapes.map((s) => (here.has(s) ? { ...s, points: [flip(...s.points[0])] } : s));
        expect(() => check(wrong, sheet.pieces, parts, sheet), `${at.partId} in oglinda`).toThrow();
      }
    }
    expect(tried, 'piese fara simetrie').toBeGreaterThanOrEqual(12);
  });
  it('spune ce ramane de facut in afara routerului: muchiile si fata a doua', () => {
    const { warnings } = routerFiles(result.model, result.plan);
    expect(warnings.some((w) => w.startsWith('Găurile din muchii nu sunt'))).toBe(true);
    const double = result.model.parts.filter((p) => ['A', 'B'].every((f) => p.ops.some((o) => o.face === f && !(o.kind === 'HOLE' && o.through))));
    expect(warnings.some((w) => w.startsWith('Mai au găuri și pe fața a doua'))).toBe(double.length > 0);
  });
  it('polita fixa cu Rafix are locasurile ei deschise, fara sa fie numita ca problema; nu ating piesa vecina', () => {
    const r = ownBody('zones'), kerf = r.plan.settings.kerfMm, { files, warnings } = routerFiles(r.model, r.plan, { flipAxis: r.rules.files.flipAxis });
    expect(warnings.join(' ')).not.toMatch(/iese din conturul/);
    let pockets = 0;
    for (const f of files) {
      const shapes = readDxf(f.content), panels = shapes.filter((s) => s.layer.startsWith('PANEL')).map(box);
      for (const c of shapes.filter((s) => s.kind === 'CIRCLE' && near(s.radius, 10) && /_P15_F1$/.test(s.layer))) {
        const [x, y] = c.points[0], own = panels.filter((p) => x > p.x && x < p.x + p.l && y > p.y && y < p.y + p.w);
        expect(own, `${f.name} ${x} × ${y}`).toHaveLength(1);
        const past = [own[0].x - x, own[0].y - y, x - own[0].x - own[0].l, y - own[0].y - own[0].w].map((d) => d + 10).filter((d) => d > 0.01);
        expect(past, `${f.name} ${x} × ${y}`).toHaveLength(1);
        expect(past[0]).toBeCloseTo(0.5, 2);
        expect(past[0]).toBeLessThan(kerf / 2);
        pockets += f.repeat;
      }
    }
    expect(pockets).toBe(r.model.parts.flatMap((p) => p.ops.filter((o) => o.kind === 'HOLE' && o.open).map(() => p.quantity)).reduce((s, n) => s + n, 0));
  });
  it('masina care da ambele fete dintr-o trecere nu are programul „_2”: restul gaurilor se fac dupa fisa', () => {
    const r = ownBody('all'), said = (onePass?: boolean) => routerFiles(r.model, r.plan, { onePass }).warnings.find((w) => /fața a doua/.test(w)) ?? '';
    expect(said()).toMatch(/cu programul „_2” al piesei\.$/);
    expect(said(r.rules.files.onePass)).toBe(said().replace('cu programul „_2” al piesei', 'după fișa piesei'));
  });
  it('numeste piesele desenate cu alta fata in sus decat pe eticheta', () => {
    const r = ownBody('all'), said = (onePass?: boolean) => routerFiles(r.model, r.plan, { onePass }).warnings.find((w) => w.startsWith('Pe desen stă în sus fața cu mai multe găuri.')) ?? '';
    const blind = (p: ProductionPart, face: 'A' | 'B') => p.ops.filter((o) => o.face === face && !(o.kind === 'HOLE' && o.through)).length;
    /* pe desen, fata cu mai multe gauri; pe eticheta, cea pe care o vede programul de gaurit */
    const other = r.model.parts.filter((p) => p.ops.length > 0 && (blind(p, 'B') > blind(p, 'A') ? 'B' : 'A') !== firstPlacement(p, { onePass: true }).faceUp), ids = other.map((p) => p.id);
    expect(other.length).toBeGreaterThan(0);
    /* toate, oricat de lunga e lista: in alt loc nu scrie care sunt */
    expect([...(said(true).match(/C\d+-\d+/g) ?? [])].sort()).toEqual([...ids].sort());
    /* fata si spatele cutiei au locasurile excentricelor in sus si pe desen, si pe eticheta */
    expect(other.filter((p) => p.kind === 'BOX_FRONT' || p.kind === 'BOX_BACK')).toEqual([]);
    expect(said()).toBe('');
  });
  it('piesa cu o eroare are doar conturul', () => {
    const id = result.plan.materials[0].sheets[0].pieces.find((p) => (parts.get(p.partId)?.ops.length ?? 0) > 4)!.partId;
    const model = { ...result.model, issues: [...result.model.issues, { code: 'X', severity: 'ERROR' as const, partId: id, message: 'x' }] };
    const made = routerFiles(model, result.plan), file = made.files[0], sheet = result.plan.materials[0].sheets[0];
    const at = sheet.pieces.filter((p) => p.partId === id);
    const inside = readDxf(file.content).filter((s) => s.kind === 'CIRCLE' && at.some((p) => s.points[0][0] > p.x && s.points[0][0] < p.x + p.l && s.points[0][1] > p.y && s.points[0][1] < p.y + p.w));
    expect(inside).toHaveLength(0);
    expect(made.warnings.some((w) => w.startsWith('Doar conturul') && w.includes(id))).toBe(true);
  });
  it('nume unice si sigure, text ASCII, aceiasi octeti la fiecare scriere', () => {
    const a = routerFiles(result.model, result.plan, { cutterMm: 8 }), b = routerFiles(result.model, result.plan, { cutterMm: 8 });
    expect(a).toEqual(b);
    expect(new Set(a.files.map((f) => f.name.toLowerCase())).size).toBe(a.files.length);
    for (const f of a.files) {
      expect(f.name).toMatch(/^[A-Za-z0-9._-]+\.dxf$/);
      expect(/^[\x20-\x7e\r\n]*$/.test(f.content)).toBe(true);
      expect(f.content).not.toMatch(/NaN|Infinity|undefined/);
    }
    expect(() => routerFiles(result.model, result.plan, { cutterMm: Number.NaN })).toThrow('diametru');
  });
  it('textele stau in piesa lor si titlul in marginea placii', () => {
    const { files, plan } = routerFiles(result.model, result.plan, { cutterMm: 12 });
    const sheets = plan.materials.flatMap((m) => m.sheets);
    files.forEach((f, i) => {
      const texts = readDxf(f.content).filter((s) => s.kind === 'TEXT');
      expect(texts.length).toBeGreaterThanOrEqual(sheets[i].pieces.length);
      for (const t of texts) {
        const [x, y] = t.points[0], home = sheets[i].pieces.find((p) => x > p.x && x < p.x + p.l && y > p.y && y < p.y + p.w);
        if (home) { expect(t.text.startsWith(home.partId)).toBe(true); expect(y + t.height).toBeLessThanOrEqual(home.y + home.w); }
        else expect(y + t.height).toBeLessThan(Math.min(...sheets[i].pieces.map((p) => p.y)));
      }
    });
  });
});
