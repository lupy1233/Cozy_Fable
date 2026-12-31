/* Productie: versiunile trimise inainte de docs/23 se deseneaza exact ca atunci. Amprentele din fixture sunt ale codului de
   dinainte (a4282ed), pe toate tipurile de corp; corpul cu semnul `asezareVeche` (pus de server la citirea versiunii)
   trebuie sa dea acelasi desen. Fara semn, desenul e cel nou, acelasi cu gaurirea (production-picture.test.ts).
   Pretul: old-price.json e facut cu motorul de dinainte de regulile firmei (docs/23 §11), pe retetele v2 — costul si amprenta
   intregului rezultat. O versiune inghetata fara acele reguli se citeste tot asa, deci fixture-ul nu se regenereaza. */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as tipuri from '../src/legacy/tipuri-corpuri.js';
import * as v2 from '../src/v2/engine';
import { CABINET_TYPES, layoutFromResult, resolveCatalog } from '../src/index';
import { ARRANGEMENT_VERSION } from '../src/production/arrangement';
import { assembleCabinet } from '../src/production/assembly';
import { cabinetExtras, type EngineResult } from '../src/production/engine-result';
import { boxOf } from '../src/production/geometry';
import { OLD_LOOK_VARIANTS, oldLookPrint } from './fixtures/old-look.mjs';
import { AZI, clona, corpDin } from './harness.mjs';

const read = (name: string) => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8'));
const catalog = read('catalog.snapshot.json');
const prints = read('old-look.json') as Record<string, string>;
const sha = (text: string) => createHash('sha1').update(text).digest('hex').slice(0, 12);
type AnyRec = Record<string, any>;
const price = (cabinet: AnyRec) => v2.calculeazaCorp(clona(cabinet), clona(catalog), { azi: AZI }) as unknown as EngineResult;

describe('versiunile de dinainte de docs/23', () => {
  it('toate tipurile: acelasi desen ca atunci, cu semnul pus; fara semn, altul acolo unde regulile s-au schimbat', () => {
    const wrong: string[] = [];
    let changed = 0;
    for (const type of Object.keys(CABINET_TYPES))
      for (const [variant, change] of Object.entries(OLD_LOOK_VARIANTS)) {
        const cabinet = corpDin(tipuri, type, change as AnyRec, catalog) as AnyRec;
        const r = price(cabinet);
        const print = (extras: AnyRec) => sha(oldLookPrint(layoutFromResult(r as never, cabinetExtras({ ...cabinet, ...extras }))));
        const key = `${type}|${variant}`;
        if (print({ asezareVeche: true }) !== prints[key]) wrong.push(key);
        if (print({}) !== prints[key]) changed++;
      }
    expect(wrong).toEqual([]);
    expect(Object.keys(prints).length).toBe(Object.keys(CABINET_TYPES).length * Object.keys(OLD_LOOK_VARIANTS).length);
    expect(changed).toBeGreaterThan(20);
  });

  it('toate tipurile, fara regulile firmei: acelasi cost, aceleasi placi si aceeasi feronerie ca inainte de ele', () => {
    const before = read('old-price.json') as Record<string, string>, now: Record<string, string> = {};
    const resolved = resolveCatalog(clona(catalog) as never, { recipeSet: 'v2' } as never);
    for (const type of Object.keys(CABINET_TYPES))
      for (const [variant, change] of Object.entries(OLD_LOOK_VARIANTS)) {
        const cabinet = corpDin(tipuri, type, change as AnyRec, catalog) as AnyRec;
        const r = v2.calculeazaCorp(clona(cabinet), clona(catalog), { azi: AZI, resolved, recipeSet: 'v2' }) as unknown as AnyRec;
        now[`${type}|${variant}`] = `${r.costuri.total.toFixed(2)} ${sha(JSON.stringify(r, (_key, v) => (typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v)))}`;
      }
    expect(now).toEqual(before);
    expect(Object.keys(before).length).toBeGreaterThan(300);
  });

  it('gaurirea lor tine seama de desenul trimis: sertarul jos si balamalele pe sarite', () => {
    const cabinet = corpDin(tipuri, 'buc_baza', { latime: 800, usi: 2, sertare: 1, polite: 0 }, catalog) as AnyRec;
    const at = (extras: AnyRec) => {
      const { boards, doors } = assembleCabinet(price(cabinet), cabinetExtras({ ...cabinet, ...extras }));
      const low = (name: RegExp) => Math.min(...boards.filter((b) => name.test(b.name)).map((b) => boxOf(b).min[1]));
      return { door: low(/^Ușă/), drawer: low(/^Front sertar/), hinges: doors.map((d) => d.hinge) };
    };
    const old = at({ asezareVeche: true }), now = at({});
    expect(old.drawer).toBeLessThan(old.door);
    expect(now.drawer).toBeGreaterThan(now.door);
    expect(old.hinges).toEqual(['LEFT', 'RIGHT']);
    // alegerea firmei trece inaintea semnului
    expect(at({ asezareVeche: true, production: { drawersAt: 'TOP' } })).toEqual(now);
    expect(ARRANGEMENT_VERSION).toBe(2);
  });
});
