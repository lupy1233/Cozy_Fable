/* Productie (docs/23): modelul exact al corpului. Acoperire totala (fiecare piesa din motor are o regula de asezare, pe toate
   tipurile si variantele din setul de aur), dimensiunile = cele din lista de debitare, fara placi care intra una in alta. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as tipuri from '../src/legacy/tipuri-corpuri.js';
import * as v2 from '../src/v2/engine';
import { CABINET_TYPES } from '../src/index';
import { assembleCabinet } from '../src/production/assembly';
import type { EngineResult } from '../src/production/engine-result';
import { boxOf } from '../src/production/geometry';
import type { CabinetAssembly, PlacedBoard } from '../src/production/types';
import { AZI, aplicaVarianta, clona, corpDin } from './harness.mjs';

const FIX = path.join(__dirname, 'fixtures');
const citeste = (f: string) => JSON.parse(fs.readFileSync(path.join(FIX, f), 'utf8'));
const catalog = citeste('catalog.snapshot.json');
type AnyRec = Record<string, any>;
const calc = (c: unknown, cat = catalog) => v2.calculeazaCorp(clona(c), clona(cat), { azi: AZI }) as unknown as EngineResult;
const corp = (tip: string, supra: AnyRec = {}, cat = catalog) => corpDin(tipuri, tip, clona(supra), cat) as AnyRec;

/* perechile care se ating prin constructie: usile glisante pe sine, cutia sertarului prinsa de front. Locurile orientative
   nu se compara, in afara de usi: foile de la colt se taie dupa locul lor */
export function overlaps(a: CabinetAssembly, tol = 0.6): string[] {
  const out: string[] = [];
  const bs = a.boards.filter((b) => !b.approximate || b.kind === 'DOOR').map((b) => ({ b, box: boxOf(b) }));
  for (let i = 0; i < bs.length; i++) {
    for (let j = i + 1; j < bs.length; j++) {
      const p = bs[i], q = bs[j];
      const d = [0, 1, 2].map((k) => Math.min(p.box.max[k], q.box.max[k]) - Math.max(p.box.min[k], q.box.min[k]));
      if (d.every((x) => x > tol)) out.push(`${p.b.name}${p.b.position ? '/' + p.b.position : ''} × ${q.b.name}${q.b.position ? '/' + q.b.position : ''} (${d.map((x) => Math.round(x * 10) / 10).join(', ')})`);
    }
  }
  return out;
}
const countRows = (r: EngineResult) => r.panouri.filter((p) => p.l1 > 0 && p.l2 > 0 && p.buc > 0).reduce((s, p) => s + p.buc, 0);

function checkBoards(id: string, r: EngineResult, a: CabinetAssembly): void {
  expect(a.issues.filter((i) => i.code === 'UNKNOWN_PIECE').map((i) => i.message), id).toEqual([]);
  expect(a.boards.length, id).toBe(countRows(r));
  expect(new Set(a.boards.map((b) => b.key)).size, id).toBe(a.boards.length);
  for (const b of a.boards as PlacedBoard[]) {
    const p = r.panouri[b.row];
    /* foile de la colt: mai inguste decat in oferta cu 2 mm + grosimea foii, ca sa nu se suprapuna; plinta coltului: mai lunga, ca
       bucatile sa se intalneasca la 50 mm in spatele fetei */
    const less = p.nume.startsWith('Front bifold') ? 2 + b.thickness : 0;
    const more = p.nume.startsWith('Plintă braț') ? 50 + (p.nume.includes('braț 1') ? -1 : 1) * (b.thickness / 2) : 0;
    if (p.nume === 'Fund sertar PFL') {
      /* cat cutia la exterior, nu cota din oferta; cand difera, scrie si pe corp */
      const sides = a.boards.filter((x) => x.kind === 'BOX_SIDE' && x.drawer === b.drawer).map((x) => boxOf(x)), front = a.boards.find((x) => x.kind === 'BOX_FRONT' && x.drawer === b.drawer)!;
      expect(sides.length, id).toBe(2);
      expect(Math.abs(b.length - (Math.max(...sides.map((s) => s.max[0])) - Math.min(...sides.map((s) => s.min[0])))), `${id} ${b.name}`).toBeLessThanOrEqual(1);
      expect(Math.abs(b.width - (sides[0].max[2] - sides[0].min[2] + 2 * front.thickness)), `${id} ${b.name}`).toBeLessThanOrEqual(1);
      if (Math.abs(b.length - p.l1) > 1 || Math.abs(b.width - p.l2) > 1) expect(a.issues.some((i) => i.code === 'DRAWER_BOTTOM_SIZE' && i.params?.boxW === b.length && i.params?.boxL === b.width), `${id} ${b.name}`).toBe(true);
    } else {
      expect(Math.abs(b.length - Math.round(p.l1) - more), `${id} ${b.name}`).toBeLessThanOrEqual(0.5);
      expect(b.width, `${id} ${b.name}`).toBe(Math.round(p.l2) - less);
    }
    const box = boxOf(b);
    for (const v of [...box.min, ...box.max]) expect(Number.isFinite(v), `${id} ${b.name}`).toBe(true);
    const dims = [0, 1, 2].map((k) => box.max[k] - box.min[k]).sort((x, y) => x - y);
    const want = [b.length, b.width, b.thickness].sort((x, y) => x - y);
    dims.forEach((d, k) => expect(Math.abs(d - want[k]), `${id} ${b.name}`).toBeLessThan(1e-6));
  }
}

describe('productie — fiecare piesa din motor are locul ei', () => {
  it('toate cele 1032 de corpuri din setul de aur', () => {
    const f = citeste('corpuri-extins.json');
    const cataloage = Object.fromEntries(Object.entries(f.variante).map(([k, v]) => [k, aplicaVarianta(catalog, v)]));
    const bad = new Map<string, string[]>();
    let n = 0;
    for (const c of f.cazuri) {
      const cat = cataloage[c.varianta];
      const input = corp(c.tip, c.supra, cat);
      const r = calc(input, cat);
      const a = assembleCabinet(r, input);
      checkBoards(c.id, r, a);
      /* abaterile fizice ale cotelor platite se spun in avertizari; restul placilor nu au voie sa intre una in alta */
      const known = new Set(a.issues.map((i) => i.code));
      const slides = known.has('SLIDING_SHELF_DEPTH') || known.has('SLIDING_DIVIDER_DEPTH') || known.has('SLIDING_DRAWERS');
      const o = overlaps(a).filter((x) => !(slides && /Ușă/.test(x)) && !(known.has('DRAWER_BOX_TIGHT') && /cutie sertar|Fund sertar/.test(x)));
      if (o.length) bad.set(c.id, o);
      n++;
    }
    expect(n).toBeGreaterThan(1000);
    if (process.env.PROD_DEBUG) {
      const byText = new Map<string, string[]>();
      for (const [id, l] of bad) for (const t of l) { const k = t.replace(/\(.*\)$/, ''); byText.set(k, [...(byText.get(k) ?? []), `${id} ${t.slice(k.length)}`]); }
      for (const [k, l] of [...byText].sort((x, y) => y[1].length - x[1].length)) console.log(l.length, k, l.slice(0, 3).join(' | '));
      console.log('corpuri cu suprapuneri', bad.size, 'din', n);
    }
    expect([...bad.keys()].length).toBe(0);
  });

  it('piesele fara corp si produsele', () => {
    for (const [tip, def] of Object.entries(CABINET_TYPES) as [string, AnyRec][]) {
      if (!/^(mob_|prod_)/.test(tip)) continue;
      const variants: AnyRec[] = [{}];
      if (tip === 'mob_pat') for (const depozitare of ['NONE', 'LIFT_UP', 'DRAWERS']) for (const tablie of [true, false]) variants.push({ piesa: { depozitare, tablie } });
      if (tip === 'mob_banca') for (const stil of ['SIMPLE', 'WITH_STORAGE', 'WITH_SHOE_SPACE']) variants.push({ piesa: { stil } });
      if (['mob_masa', 'mob_taburet', 'mob_oglinda'].includes(tip)) variants.push({ piesa: { rama: false } });
      for (const v of variants) {
        const input = { id: 'x', tip, nume: def.nume, latime: def.dims.latime, inaltime: def.dims.inaltime, adancime: def.dims.adancime, optiuni: {}, palId: catalog.pal[0].id, palFrontId: catalog.pal[0].id, cantitate: 1, ...v };
        const r = calc(input);
        checkBoards(`${tip} ${JSON.stringify(v)}`, r, assembleCabinet(r, input));
      }
    }
  });
});
