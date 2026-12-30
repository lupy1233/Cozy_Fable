/* Corpul facut dupa regulile firmei (docs/23 §11), asezat in spatiu: pe toate cele 1032 de corpuri din setul de aur si pe mai multe
   raspunsuri ale firmei, fiecare placa are locul ei, cota e intreaga si nicio placa nu intra in alta; desenul ofertei arata acelasi corp. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as tipuri from '../src/legacy/tipuri-corpuri.js';
import * as v2 from '../src/v2/engine';
import { assembleCabinet } from '../src/production/assembly';
import { cabinetExtras, type EngineResult } from '../src/production/engine-result';
import { boxOf } from '../src/production/geometry';
import { resolveProductionRules } from '../src/production/rules';
import type { CabinetAssembly } from '../src/production/types';
import { layoutFromResult } from '../src/v2/layout';
import { AZI, aplicaVarianta, clona, corpDin } from './harness.mjs';
import { catalog, ownResolved } from './own-construction';

type AnyRec = Record<string, any>;
const golden = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'corpuri-extins.json'), 'utf8'));
const catalogs = Object.fromEntries(Object.entries(golden.variante).map(([k, v]) => [k, aplicaVarianta(catalog, v)])) as Record<string, AnyRec>;

/* raspunsurile: pornirea; latura vazuta = chiar laterala, cu glisiera ascunsa; fundul intre laterale, rosturi si retrageri altele; imbinari pe grila */
const ANSWERS: Record<string, AnyRec> = {
  pornire: {},
  'laterala la vedere + glisiera ascunsa': { construction: { panels: { seenSide: 'SIDE' }, plinth: { other: 'BODY' } }, runners: { ball: 'MATRIX_UM_A30' } },
  'fund intre laterale, rost 2,5': {
    construction: {
      carcass: { bottom: 'BETWEEN_SIDES', liftTop: 'BETWEEN_SIDES', lowTop: 'BETWEEN_SIDES', railWidthMm: 100, sinkBack: true, ovenBack: true, middleFromMm: 900 },
      shelves: { frontMm: 20, rearMm: 5, sideMm: 1 }, fronts: { gapMm: 2.5, oneDoorUpToMm: 600 }, plinth: { kitchen: 'PVC', other: 'PVC', returns: false }, panels: { toFloor: true },
    },
    joinery: { grid: 'SNAP32' },
  },
};
/* foile coltului se taie mai inguste, spusa in avertizare; la colt si la piesele fara corp geometria ramane cea dinainte */
const OLD_SHAPES = new Set(['colt', 'masa', 'panou', 'front', 'pat', 'masa_libera', 'banca', 'taburet', 'oglinda', 'produs']);

function overlaps(a: CabinetAssembly, tol = 0.6): string[] {
  const out: string[] = [], bs = a.boards.filter((b) => !b.approximate || b.kind === 'DOOR').map((b) => ({ b, box: boxOf(b) }));
  for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
    const p = bs[i], q = bs[j], d = [0, 1, 2].map((k) => Math.min(p.box.max[k], q.box.max[k]) - Math.max(p.box.min[k], q.box.min[k]));
    if (d.every((x) => x > tol)) out.push(`${p.b.name}/${p.b.position ?? ''} x ${q.b.name}/${q.b.position ?? ''} (${d.map((x) => Math.round(x * 10) / 10).join(', ')})`);
  }
  return out;
}

describe.each(Object.entries(ANSWERS))('corpurile din setul de aur, raspunsuri: %s', (label, section) => {
  const resolved = Object.fromEntries(Object.entries(catalogs).map(([k, cat]) => [k, ownResolved(section, cat)]));
  it('fiecare placa la locul ei, intreaga, fara sa intre in alta; desenul ofertei = corpul gaurit', () => {
    const bad = new Map<string, string[]>(), wrong: string[] = [], picture: string[] = [];
    let n = 0;
    for (const c of golden.cazuri as AnyRec[]) {
      const cat = catalogs[c.varianta], res = resolved[c.varianta], k = res.rules.construction;
      const input = corpDin(tipuri, c.tip, clona(c.supra), cat) as AnyRec;
      const r = v2.calculeazaCorp(clona(input), clona(cat), { azi: AZI, resolved: res }) as unknown as EngineResult & AnyRec;
      const a = assembleCabinet(r, cabinetExtras(input), { construction: k, rules: resolveProductionRules(section, { construction: k }) });
      n++;
      if (a.issues.some((i) => i.code === 'UNKNOWN_PIECE')) wrong.push(`${c.id}: ${a.issues.filter((i) => i.code === 'UNKNOWN_PIECE').map((i) => i.message)}`);
      const count = r.panouri.filter((p) => p.l1 > 0 && p.l2 > 0 && p.buc > 0).reduce((s, p) => s + p.buc, 0);
      if (a.boards.length !== count) wrong.push(`${c.id}: ${a.boards.length} placi asezate din ${count}`);
      if (r.constructie && !OLD_SHAPES.has(r.forma)) for (const p of r.panouri) if (p.buc > 0 && p.l1 > 0 && !(Number.isInteger(p.l1) && Number.isInteger(p.l2))) wrong.push(`${c.id}: ${p.nume} ${p.l1} x ${p.l2}`);
      const known = new Set(a.issues.map((i) => i.code));
      const slides = known.has('SLIDING_SHELF_DEPTH') || known.has('SLIDING_DIVIDER_DEPTH') || known.has('SLIDING_DRAWERS');
      const o = overlaps(a).filter((x) => !(slides && /Ușă/.test(x)) && !(known.has('DRAWER_BOX_TIGHT') && /cutie sertar|Fund sertar/.test(x)));
      if (o.length) bad.set(c.id, o);

      /* usile si fronturile de sertar din desen, la zecimea de mm */
      if (OLD_SHAPES.has(r.forma)) continue;
      const y0 = r.suspendat ? 0 : r.yCarcasa, spot = (x: number, y: number, w: number, h: number) => [x, y, w, h].map((v) => Math.round(v * 10) / 10).join('/');
      const drawn = layoutFromResult(r as never, cabinetExtras(input)).panels.filter((p) => ['DOOR', 'DRAWER_FRONT', 'PLINTH', 'SIDE', 'BOTTOM', 'TOP', 'END_PANEL', 'DRAWER_BOX'].includes(p.role));
      const kinds: Record<string, string[]> = { DOOR: ['DOOR', 'SLIDING_DOOR', 'FLAP'], DRAWER_FRONT: ['DRAWER_FRONT', 'PULLOUT_FRONT'], PLINTH: ['PLINTH'], SIDE: ['SIDE'], BOTTOM: ['BOTTOM'], TOP: ['TOP', 'RAIL'], END_PANEL: ['END_PANEL'], DRAWER_BOX: ['BOX_SIDE', 'BOX_FRONT', 'BOX_BACK', 'BOX_BOTTOM'] };
      for (const [role, list] of Object.entries(kinds)) {
        /* cutia cu bile si cea metalica raman desenate orientativ */
        if ((role === 'DRAWER_BOX' && !r.constructie?.cutii) || (role === 'DOOR' && r.deschidere === 'glisante')) continue;
        const want = a.boards.filter((b) => list.includes(b.kind)).map((b) => { const x = boxOf(b); return spot((x.min[0] + x.max[0]) / 2, (x.min[1] + x.max[1]) / 2 - a.plinth, x.max[0] - x.min[0], x.max[1] - x.min[1]); }).sort();
        const got = drawn.filter((p) => p.role === role).map((p) => spot(p.x, p.y - y0, p.w, p.h)).sort();
        if (JSON.stringify(want) !== JSON.stringify(got)) picture.push(`${c.id} ${role}: productie ${want.join(' ')} desen ${got.join(' ')}`);
      }
    }
    expect(n).toBeGreaterThan(1000);
    expect(wrong.slice(0, 12)).toEqual([]);
    if (process.env.PROD_DEBUG) {
      const byText = new Map<string, string[]>();
      for (const [id, l] of bad) for (const t of l) { const key = t.replace(/ \(.*\)$/, ''); byText.set(key, [...(byText.get(key) ?? []), `${id} ${t.slice(key.length)}`]); }
      for (const [key, l] of [...byText].sort((x, y) => y[1].length - x[1].length)) console.log(label, l.length, key, l.slice(0, 3).join(' | '));
      console.log(label, 'desen diferit', picture.length, picture.slice(0, 6).join('\n   '));
    }
    expect([...bad].slice(0, 5)).toEqual([]);
    expect(picture.slice(0, 5)).toEqual([]);
  });
});
