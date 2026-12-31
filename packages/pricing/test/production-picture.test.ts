/* Productie: ce vede clientul in oferta (layoutFromResult) e corpul care se gaureste (assembleCabinet): usile, sertarele,
   politele si despartitoarele au acelasi loc in amandoua, pe toate tipurile de corp si cu alegerile firmei pe corp. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as tipuri from '../src/legacy/tipuri-corpuri.js';
import * as v2 from '../src/v2/engine';
import { CABINET_TYPES, layoutFromResult } from '../src/index';
import { assembleCabinet } from '../src/production/assembly';
import { cabinetExtras, type EngineResult } from '../src/production/engine-result';
import { boxOf } from '../src/production/geometry';
import { AZI, clona, corpDin } from './harness.mjs';

const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'catalog.snapshot.json'), 'utf8'));
type AnyRec = Record<string, any>;
interface Spot { x: number; y: number; w: number; h: number }
/* piesele pe care le vede omul cand deschide corpul; restul (spate, cutie de sertar) nu are loc in desenul de oferta */
const SEEN = /^(Ușă|Front sertar|Poliță|Despărțitor|Raft)/;

const VARIANTS: { id: string; change: AnyRec }[] = [
  { id: 'cum e', change: {} },
  { id: 'usi si sertare', change: { usi: 2, sertare: 2, polite: 2 } },
  { id: 'doar sertare', change: { usi: 0, sertare: 4, polite: 0 } },
  { id: 'lat, cu bara', change: { latime: 1600, usi: 4, sertare: 1, polite: 3, bara: true } },
  { id: 'sertarele jos, balamale alese', change: { usi: 1, sertare: 1, polite: 1, production: { drawersAt: 'BOTTOM', hinges: ['RIGHT'] } } },
  { id: 'sertarele sus', change: { usi: 2, sertare: 1, polite: 1, production: { drawersAt: 'TOP', hinges: ['LEFT', 'LEFT'] } } },
];

const near = (a: Spot, b: Spot) => Math.abs(a.x - b.x) <= 1.1 && Math.abs(a.y - b.y) <= 1.1 && Math.abs(a.w - b.w) <= 1.1 && Math.abs(a.h - b.h) <= 1.1;
const say = (s: Spot) => `${s.w.toFixed(1)}×${s.h.toFixed(1)} la ${s.x.toFixed(1)}, ${s.y.toFixed(1)}`;

describe('productie — desenul din oferta = corpul gaurit', () => {
  const types = Object.keys(CABINET_TYPES);
  for (const { id, change } of VARIANTS) {
    it(id, () => {
      let compared = 0;
      const wrong: string[] = [];
      for (const type of types) {
        const cabinet = corpDin(tipuri, type, clona(change), catalog) as AnyRec;
        let r: EngineResult;
        try { r = v2.calculeazaCorp(clona(cabinet), clona(catalog), { azi: AZI }) as unknown as EngineResult; } catch { continue; }
        const extras = cabinetExtras(cabinet), made = assembleCabinet(r, extras);
        if (made.support === 'CUT_ONLY') continue;
        const picture = layoutFromResult(r as never, extras);
        const seen = picture.panels.filter((p) => SEEN.test(p.name)).map((p): Spot & { name: string } => ({ name: p.name, x: p.x, y: p.y, w: p.w, h: p.h }));
        const real = made.boards.filter((b) => SEEN.test(b.name) && !b.approximate).map((b): Spot & { name: string } => {
          const box = boxOf(b), [w, h] = [0, 1].map((k) => box.max[k] - box.min[k]);
          return { name: b.name, x: (box.min[0] + box.max[0]) / 2, y: (box.min[1] + box.max[1]) / 2, w, h };
        });
        for (const board of real) {
          const at = seen.findIndex((s) => s.name === board.name && near(s, board));
          if (at < 0) wrong.push(`${type}: ${board.name} ${say(board)}; in desen: ${seen.filter((s) => s.name === board.name).map(say).join(' | ') || 'lipseste'}`);
          else { seen.splice(at, 1); compared += 1; }
        }
      }
      expect(wrong.slice(0, 25)).toEqual([]);
      expect(compared).toBeGreaterThan(50);
    });
  }
});

/* laturile vazute, umplerile, panourile fara corp si coltul: aceeasi cutie ca in productie, pe toate axele. Fronturile stau in
   productie cu cel mult 2 mm mai in fata (rostul lor din reguli) */
type Edges = number[];
const PLACED = /^(Panou de capăt|Umplere|Front \/ panou$|Laterală$|Front (bifold|pliant) — foaia)/;
const SIDES: { id: string; optiuni: AnyRec }[] = [
  { id: 'fara laturi', optiuni: {} },
  { id: 'laturi vazute', optiuni: { lateralaVazutaSt: true, lateralaVazutaDr: true } },
  { id: 'umpleri', optiuni: { umplereSt: 50, umplereDr: 30 } },
  { id: 'latura vazuta si umplere pe aceeasi parte', optiuni: { lateralaVazutaSt: true, lateralaVazutaDr: true, umplereSt: 40, umplereDr: 40 } },
];
const pair = (type: string, change: AnyRec) => {
  const cabinet = corpDin(tipuri, type, clona(change), catalog) as AnyRec;
  const r = v2.calculeazaCorp(clona(cabinet), clona(catalog), { azi: AZI }) as unknown as EngineResult, extras = cabinetExtras(cabinet);
  const name = (x: string) => x.replace('pliant', 'bifold');
  const seen = layoutFromResult(r as never, extras).panels.filter((p) => PLACED.test(p.name)).map((p) => ({ name: p.name, at: [p.x - p.w / 2, p.y - p.h / 2, p.z - p.d / 2, p.x + p.w / 2, p.y + p.h / 2, p.z + p.d / 2] as Edges }));
  const real = assembleCabinet(r, extras).boards.filter((b) => PLACED.test(b.name)).map((b) => { const q = boxOf(b); return { name: name(b.name), at: [...q.min, ...q.max] as Edges }; });
  return { r, seen, real };
};
const off = (a: Edges, b: Edges) => Math.max(...a.map((x, i) => Math.abs(x - b[i])));

describe('productie — laturile, umplerile, panourile fara corp si coltul stau in oferta unde le pune productia', () => {
  for (const { id, optiuni } of SIDES) {
    it(id, () => {
      const wrong: string[] = [];
      let compared = 0;
      for (const type of Object.keys(CABINET_TYPES)) {
        const { seen, real } = pair(type, { optiuni });
        for (const board of real) {
          // foile coltului se taie mai inguste decat cele platite: vezi testul coltului
          if (/bifold/.test(board.name)) continue;
          const best = Math.min(...seen.filter((s) => s.name === board.name).map((s) => off(s.at, board.at)));
          compared += 1;
          if (!(best <= 2.01)) wrong.push(`${type}: ${board.name} la ${board.at.map(Math.round).join()}, in desen cu ${best.toFixed(1)} mm mai incolo`);
        }
      }
      expect(wrong.slice(0, 25)).toEqual([]);
      expect(compared).toBeGreaterThan(60);
    });
  }

  it('coltul: foaia 1 pe bratul 1, foaia 2 pe bratul 2, cu fata spre stanga; capatul bratului e inchis de latura 2', () => {
    for (const [latime, latime2] of [[900, 900], [1000, 900], [900, 1100]]) {
      const { r, seen, real } = pair('buc_colt', { latime, latime2, optiuni: {} }), { W, D } = r, end = D / 2 + latime2 - D;
      const leaf = (k: number) => [seen, real].map((l) => l.find((x) => x.name === `Front bifold — foaia ${k}`)!.at);
      const [first, first0] = leaf(1), [second, second0] = leaf(2);
      // marginea dinspre balamale, respectiv dinspre capatul bratului, si planul foii: ca in productie; latimea ramane cea platita
      expect([first[0], first[1], first[4]]).toEqual([first0[0], first0[1], first0[4]]);
      expect(Math.abs(first[2] - first0[2])).toBeLessThanOrEqual(2);
      expect([second[5], second[1], second[4]]).toEqual([second0[5], second0[1], second0[4]]);
      expect(Math.abs(second[0] - second0[0])).toBeLessThanOrEqual(2);
      expect([first[3] - first[0], second[5] - second[2]]).toEqual([W - D - 4, latime2 - D - 4]);
      expect(first[3]).toBeLessThanOrEqual(W / 2 - D);
      expect(Math.max(...seen.filter((s) => s.name === 'Laterală').map((s) => s.at[5]))).toBe(end);
    }
  });

  it('coltul: blatul acopera amandoua bratele, cat numara pretul; versiunea trimisa inainte ramane cu blatul de atunci', () => {
    for (const [latime, latime2] of [[900, 900], [1000, 900], [900, 1100]]) {
      const cabinet = corpDin(tipuri, 'buc_colt', { latime, latime2, optiuni: { subBlat: true } }, catalog) as AnyRec;
      const r = v2.calculeazaCorp(clona(cabinet), clona(catalog), { azi: AZI }) as AnyRec, { W, D, H, yCarcasa } = r;
      const tops = (extras: AnyRec) => layoutFromResult(r as never, cabinetExtras({ ...cabinet, ...extras })).panels.filter((p) => p.role === 'WORKTOP')
        .map((p) => ({ x: [p.x - p.w / 2, p.x + p.w / 2], y: p.y - p.h / 2, z: [p.z - p.d / 2, p.z + p.d / 2] }));
      const [first, second, ...more] = tops({});
      expect(more).toEqual([]);
      expect(first.x).toEqual([-W / 2, W / 2]);
      // al doilea incepe unde se termina primul si ajunge exact la capatul bratului, la aceeasi inaltime
      expect(second.z).toEqual([first.z[1], D / 2 + latime2 - D]);
      expect(second.x[0]).toBe(W / 2 - D - 20);
      expect([first.y, second.y]).toEqual([yCarcasa + H, yCarcasa + H]);
      // lungimea platita: W + B − D; fata blatului (20 mm) e in primul
      expect(first.x[1] - first.x[0] + second.z[1] - second.z[0] + 20).toBe(Math.round(r.mlBlat * 1000));
      expect(tops({ asezareVeche: true })).toEqual([first]);
    }
  });

  it('coltul cu marimi imposibile si versiunea trimisa inainte raman desenate ca atunci', () => {
    const cabinet = corpDin(tipuri, 'buc_colt', { optiuni: { lateralaVazutaDr: true } }, catalog) as AnyRec;
    const r = v2.calculeazaCorp(clona(cabinet), clona(catalog), { azi: AZI }), draw = (extras: AnyRec) => layoutFromResult(r as never, cabinetExtras({ ...cabinet, ...extras })).panels;
    const doors = (ps: ReturnType<typeof draw>) => ps.filter((p) => p.role === 'DOOR').map((p) => p.normal);
    expect(doors(draw({}))).toEqual(['Z', 'X']);
    expect(doors(draw({ asezareVeche: true }))).toEqual(['Z', 'Z']);
    const narrow = v2.calculeazaCorp(corpDin(tipuri, 'buc_colt', { latime: 500, latime2: 500 }, catalog), clona(catalog), { azi: AZI });
    expect(doors(layoutFromResult(narrow as never).panels)).toEqual(['Z', 'Z']);
    // la corpul drept, umplerea de langa latura vazuta: dupa ea acum, peste ea in versiunile trimise inainte
    const base = corpDin(tipuri, 'buc_baza', { optiuni: { lateralaVazutaDr: true, umplereDr: 40 } }, catalog) as AnyRec;
    const rb = v2.calculeazaCorp(clona(base), clona(catalog), { azi: AZI }), filler = (extras: AnyRec) => layoutFromResult(rb as never, cabinetExtras({ ...base, ...extras })).panels.find((p) => p.role === 'FILLER')!.x;
    expect([filler({}), filler({ asezareVeche: true })]).toEqual([338, 320]);
  });
});
