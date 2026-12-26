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
