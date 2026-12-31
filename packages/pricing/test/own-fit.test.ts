/* Corpul facut dupa regulile firmei (docs/23 §11) trebuie sa se si deschida: cutia sertarului iese pe sub frontul de deasupra, usa de
   sub cuptor se termina la nivelul vecinelor, nisa are chiar milimetrii scrisi, iar usile unui corp nou cad pe peretii lui. */
import { describe, expect, it } from 'vitest';
import { CABINET_TYPES, layoutFromResult, priceCabinetV2 } from '../src/index';
import { cabinetExtras, type EngineResult } from '../src/production/engine-result';
import { boxOf, frameFromBox, type Box3 } from '../src/production/geometry';
import { buildCabinet, productionResult, type CabinetBuild } from '../src/production/model';
import { resolveProductionRules, SUGGESTED_PRODUCTION_RULES } from '../src/production/rules';
import type { BoardKind, HoleOp, PlacedBoard } from '../src/production/types';
import { blockedParts, validateCabinet } from '../src/production/validate';
import { compartmentsFor, resolveConstruction, type ConstructionRules } from '../src/v2/construction';
import { doorsForWidth, ownCabinet } from '../src/v2/own-cabinet';
import { AZI } from './harness.mjs';
import { catalog, ownResolved } from './own-construction';
import { corp } from './production-fixtures';

type AnyRec = Record<string, any>;
const K = resolveConstruction();
const hingesFor = (height: number): number => (height <= 900 ? 2 : height <= 1600 ? 3 : height <= 2000 ? 4 : height <= 2400 ? 5 : 6);
interface Body extends CabinetBuild { r: AnyRec }
/* corpul ca in aplicatie: pretul, apoi placile si gaurile din acelasi rezultat */
function body(c: AnyRec, section: AnyRec = SUGGESTED_PRODUCTION_RULES, roomType = 'bucatarie'): Body {
  const resolved = ownResolved(section), k = resolved.rules.construction as ConstructionRules;
  const r = priceCabinetV2(c as never, catalog as never, { today: AZI, resolved, roomType } as never) as unknown as EngineResult;
  return { ...buildCabinet(r, cabinetExtras(c), resolveProductionRules(section, { construction: k }), 3, { hingesFor }, k), r: r as unknown as AnyRec };
}
/* corpul nou, asa cum il porneste firma */
const fresh = (tip: string, over: AnyRec = {}, k: ConstructionRules = K): AnyRec => ({ ...ownCabinet(corp(tip) as never, tip, k) as AnyRec, ...over });
const place = (b: Body, x: PlacedBoard): Box3 => { const p = boxOf(x), dy = b.assembly.plinth; return { min: [p.min[0], p.min[1] - dy, p.min[2]], max: [p.max[0], p.max[1] - dy, p.max[2]] }; };
const boards = (b: Body, ...kinds: BoardKind[]) => b.assembly.boards.filter((x) => kinds.includes(x.kind));
const heights = (b: Body, ...kinds: BoardKind[]): number[][] => boards(b, ...kinds).map((x) => { const p = place(b, x); return [p.min[1], p.max[1]].map((v) => Math.round(v * 10) / 10); }).sort((p, q) => p[0] - q[0]);
const codes = (b: Body): string[] => b.issues.filter((i) => i.severity !== 'INFO').map((i) => i.code);
const holes = (x: PlacedBoard, ...purposes: string[]): HoleOp[] => x.ops.filter((o): o is HoleOp => o.kind === 'HOLE' && purposes.includes(o.purpose));

describe('sertarele se deschid', () => {
  /* lateralele care ajung in spatele unui front de deasupra lor, la acelasi loc pe latime: sertarul nu ar iesi */
  const stuck = (b: Body): string[] => boards(b, 'BOX_SIDE').flatMap((side) => {
    const s = place(b, side), told = b.assembly.issues.some((i) => i.code === 'DRAWER_BOX_TIGHT');
    return told ? [] : boards(b, 'DRAWER_FRONT', 'DOOR', 'FLAP', 'APPLIANCE_FRONT').filter((f) => f.drawer !== side.drawer).flatMap((f) => {
      const p = place(b, f), beside = p.max[0] < s.min[0] || p.min[0] > s.max[0];
      return !beside && p.max[1] > s.min[1] && p.min[1] < s.max[1] ? [`sertarul ${side.drawer}: laterala pana la ${s.max[1]}, frontul de la ${p.min[1]}`] : [];
    });
  });
  it('comoda de 800 x 820 x 450 cu patru sertare: 156, 156, 156 si 90 sub placa de sus', () => {
    const b = body(corp('dor_comoda', { latime: 800, inaltime: 820, adancime: 450, sertare: 4 }), SUGGESTED_PRODUCTION_RULES, 'dormitor');
    expect(stuck(b)).toEqual([]);
    expect(b.r.constructie.cutii.map((c: AnyRec) => [c.y, c.h, c.loc])).toEqual([[44, 156, 156], [249, 156, 156], [454, 156, 156], [659, 90, 137]]);
    /* raman cel putin 6 pana la frontul de deasupra, iar randul glisierei lui ramane liber */
    const fronts = heights(b, 'DRAWER_FRONT'), sides = heights(b, 'BOX_SIDE').filter((_, i) => i % 2 === 0);
    for (const i of [0, 1, 2]) { expect(fronts[i + 1][0] - sides[i][1]).toBeGreaterThanOrEqual(6); expect(fronts[i + 1][0] - 1.5 + 18 + K.drawers.rowMm - sides[i][1]).toBeGreaterThan(47.5); }
  });
  it('orice teanc, cu sau fara usi, si pe zone: nicio laterala in spatele altui front', () => {
    const wrong: string[] = [];
    for (let H = 650; H <= 1100; H += 75) for (const n of [2, 3, 4, 5]) for (const tip of ['dor_comoda', 'buc_sertare']) wrong.push(...stuck(body(corp(tip, { latime: 600, inaltime: H, adancime: 500, sertare: n, optiuni: { tipSertar: 'bile' } }))).map((w) => `${tip} ${H} x ${n}: ${w}`));
    for (const over of [{ usi: 1, sertare: 1 }, { usi: 2, sertare: 2, latime: 900 }]) wrong.push(...stuck(body(corp('buc_baza', { latime: 600, inaltime: 750, adancime: 530, optiuni: { tipSertar: 'bile' }, ...over }))));
    wrong.push(...stuck(body(corp('dor_dulap', { latime: 900, inaltime: 2320, adancime: 580, usi: 2, sertare: 3 }), SUGGESTED_PRODUCTION_RULES, 'dormitor')));
    const cells = (...list: AnyRec[]) => body(corp('corp_baza', { latime: 800, inaltime: 2000, adancime: 530, usi: 0, sertare: 0, polite: 0, zones: { columns: [{ cells: list }] } }));
    for (const above of [{ type: 'DOOR', fill: 'SHELVES', count: 2 }, { type: 'DRAWERS', count: 2, heightMm: 500 }, { type: 'FLAP', heightMm: 400 }, { type: 'OPEN', fill: 'SHELVES', count: 1 }]) for (const n of [1, 2, 3]) {
      const b = cells({ type: 'OPEN', fill: 'SHELVES', count: 1 }, above, { type: 'DRAWERS', count: n, heightMm: 700 });
      expect(boards(b, 'BOX_SIDE').length).toBeGreaterThan(0);
      wrong.push(...stuck(b));
    }
    expect(wrong).toEqual([]);
  });
  /* alt drum decat compararea inaltimilor: tot ce tine de un sertar iese in fata, pas cu pas, printre celelalte placi, cu usile deschise */
  const slide = (b: Body): string[] => b.assembly.drawers.flatMap((d) => {
    const own = b.assembly.boards.filter((x) => x.drawer === d.index).map((x) => ({ x, p: place(b, x) }));
    const rest = b.assembly.boards.filter((x) => x.drawer !== d.index && !['DOOR', 'FLAP', 'SLIDING_DOOR'].includes(x.kind)).map((x) => ({ x, p: place(b, x) }));
    for (let out = 0; out <= 600; out += 10) for (const s of own) for (const r of rest) {
      const over = [0, 1, 2].map((k) => Math.min(s.p.max[k] + (k === 2 ? out : 0), r.p.max[k]) - Math.max(s.p.min[k] + (k === 2 ? out : 0), r.p.min[k]));
      if (over.every((mm) => mm > 0.6)) return [`sertarul ${d.index}: „${s.x.name}” in „${r.x.name}” la ${out} mm`];
    }
    return [];
  });
  const told = (b: Body) => b.issues.filter((i) => i.code === 'DRAWER_BLOCKED');
  it('toate tipurile noi cu sertare si zonele: fiecare sertar se trage pana la capat, cu si fara raspunsuri', () => {
    let drawers = 0;
    /* eroarea din program spune la fel ca trasul pas cu pas; un sertar blocat are voie sa ramana doar unde oferta a spus deja ca fronturile
       sunt prea joase pentru cutie */
    const check = (label: string, b: Body) => {
      const stopped = slide(b).length > 0, low = b.r.avertizari.some((w: string) => /^Sertare prea joase/.test(w));
      drawers += b.assembly.drawers.length;
      expect([label, stopped, stopped && !low]).toEqual([label, told(b).length > 0, false]);
    };
    const ROOMS: AnyRec = { bucatarie: 'bucatarie', baie: 'baie', dormitor: 'dormitor', dressing: 'dressing' };
    for (const section of [SUGGESTED_PRODUCTION_RULES, {}] as AnyRec[]) {
      for (const tip of Object.keys(CABINET_TYPES)) {
        const c = fresh(tip);
        if (!(c.sertare > 0)) continue;
        for (const over of [{}, { sertare: c.sertare + 1 }, { latime: c.latime + 300 }]) check(`${tip} ${JSON.stringify(over)}`, body({ ...c, ...over }, section, ROOMS[(CABINET_TYPES as AnyRec)[tip].camera] ?? 'altele'));
      }
      for (const [top, low] of [[300, 500], [600, 900]]) for (const n of [1, 2, 3, 4]) check(`zone ${top}/${low} x ${n}`, body(corp('corp_baza', {
        latime: 1200, inaltime: 2000, adancime: 530, usi: 0, sertare: 0, polite: 0,
        zones: { columns: [{ cells: [{ type: 'DOOR', fill: 'SHELVES', count: 1, heightMm: top }, { type: 'DRAWERS', count: n, heightMm: low }, { type: 'OPEN' }] }, { cells: [{ type: 'OPEN' }, { type: 'DRAWERS', count: 2, heightMm: low }] }] },
      }), section));
    }
    expect(drawers).toBeGreaterThan(150);
  });
  it('un sertar care se loveste de frontul de deasupra are eroare, iar placile lui nu primesc fisiere de masina', () => {
    const b = body(corp('dor_comoda', { latime: 800, inaltime: 820, adancime: 450, sertare: 4 }), SUGGESTED_PRODUCTION_RULES, 'dormitor');
    /* laterala de dinainte: 199, pana la 243, in spatele frontului care incepe la 206,5 */
    const tall = (x: PlacedBoard): PlacedBoard => {
      if (x.kind !== 'BOX_SIDE' || x.drawer !== 0) return x;
      const { min, max } = boxOf(x);
      return { ...x, width: 199, frame: frameFromBox({ min, max: [max[0], min[1] + 199, max[2]] }, x.frame.u, x.frame.v) };
    };
    const assembly = { ...b.assembly, boards: b.assembly.boards.map(tall) }, rules = resolveProductionRules(SUGGESTED_PRODUCTION_RULES, { construction: K });
    expect(heights({ ...b, assembly }, 'BOX_SIDE').slice(0, 2)).toEqual([[44, 243], [44, 243]]);
    const found = validateCabinet(assembly, rules, b.r as never, b.hardware).filter((i) => i.code === 'DRAWER_BLOCKED');
    expect(found.map((i) => [i.severity, i.params])).toEqual([['ERROR', { a: 'Laterală cutie sertar', b: 'Front sertar', mm: 36.5 }], ['ERROR', { a: 'Laterală cutie sertar', b: 'Front sertar', mm: 36.5 }]]);
    const parts = found.map((i, n) => ({ id: `P${n}`, cabinetId: 'c1', key: i.boardKey }));
    expect(blockedParts({ parts: [...parts, { id: 'X', cabinetId: 'c1' }], issues: found.map((i, n) => ({ ...i, cabinetId: 'c1', partId: `P${n}` })) } as never)).toEqual(new Set(['P0', 'P1']));
  });
  it('fronturi de 90, prea joase pentru orice cutie: eroarea ajunge pe piese; fara regulile firmei nu se schimba nimic', () => {
    const section = { runners: { ball: 'BALL_45' }, construction: { drawers: { box: 'BALL' } } }, resolved = ownResolved(section);
    const c = { ...corp('buc_sertare', { latime: 600, inaltime: 750, adancime: 530, sertare: 8, optiuni: { tipSertar: 'bile' } }), id: 'k1', cameraId: 'r1' };
    const offer = { camere: [{ id: 'r1', nume: 'R', tip: 'bucatarie' }], corpuri: [c], extra: [], ajustari: {} };
    const own = productionResult(offer, catalog, { azi: AZI, resolved }, section as never).model, blocked = own.issues.filter((i) => i.code === 'DRAWER_BLOCKED');
    expect(new Set(blocked.map((i) => own.parts.find((p) => p.id === i.partId)?.kind))).toEqual(new Set(['BOX_SIDE', 'BOX_FRONT', 'BOX_BACK', 'BOX_BOTTOM']));
    for (const i of blocked) expect(blockedParts(own).has(i.partId!)).toBe(true);
    const old = productionResult(offer, catalog, { azi: AZI }, { runners: { ball: 'BALL_45' } } as never).model;
    expect(old.issues.filter((i) => i.code === 'DRAWER_BLOCKED')).toEqual([]);
  });
});

describe('coloana de cuptor', () => {
  const door = (b: Body) => heights(b, 'DOOR');
  it('usa de jos cat cele vecine (747, pana la 868,5 de podea), restul sus; polita cuptorului la 860, cu 10 sub fata lui', () => {
    const b = body(fresh('buc_coloana'));
    expect([b.assembly.H, b.assembly.plinth]).toEqual([2158, 120]);
    expect(b.r.panouri.filter((p: AnyRec) => /^Ușă/.test(p.nume)).map((p: AnyRec) => [p.nume, p.l1, p.l2, p.buc, p.component])).toEqual([['Ușă (2 suprapuse)', 807, 597, 1, 'DOOR_UPPER'], ['Ușă (2 suprapuse)', 747, 597, 1, 'DOOR_LOWER']]);
    expect(door(b)).toEqual([[1.5, 748.5], [1349.5, 2156.5]]);
    expect(door(b)[0][1] + b.assembly.plinth).toBe(heights(body(fresh('buc_baza')), 'DOOR')[0][1] + 120);
    expect(b.assembly.niche).toEqual({ y0: 740, y1: 1330 });
    expect(b.assembly.niche!.y0 + b.assembly.plinth).toBe(860);
    expect(heights(b, 'FIXED_SHELF').slice(0, 2)).toEqual([[722, 740], [1330, 1348]]);
    /* fata cuptorului (595) sta intre cele doua usi, cu cate un rost de 3 */
    expect(door(b)[1][0] - door(b)[0][1]).toBe(3 + 595 + 3);
    expect(codes(b)).toEqual([]);
  });
  it('aceleasi usi in pret, in desen si la gaurit: balamale pe inaltimea fiecareia', () => {
    for (const [inaltime, upper, hinges] of [[2140, 787, [2, 2]], [2518, 1165, [2, 3]]] as const) {
      const b = body(corp('buc_coloana', { latime: 600, inaltime, adancime: 560 }));
      expect(door(b).map(([y0, y1]) => y1 - y0)).toEqual([747, upper]);
      const cups = boards(b, 'DOOR').sort((x, y) => place(b, x).min[1] - place(b, y).min[1]).map((x) => holes(x, 'HINGE_CUP').length);
      expect([inaltime, cups]).toEqual([inaltime, hinges]);
      expect(b.r.liniiFeronerie.find((l: AnyRec) => l.role === 'HINGE').buc).toBe(hinges[0] + hinges[1]);
      const drawn = layoutFromResult(b.r as never).panels.filter((p) => p.role === 'DOOR').map((p) => [p.y - p.h / 2 - 120, p.y + p.h / 2 - 120]).sort((p, q) => p[0] - q[0]);
      expect(drawn).toEqual(door(b));
    }
  });
  it('alta inaltime de corp jos, un sertar sub usa, trei usi: usa de jos tine de regula firmei', () => {
    expect(door(body(fresh('buc_coloana', {}, resolveConstruction({ sizes: { baseH: 720 } })), { ...SUGGESTED_PRODUCTION_RULES, construction: { sizes: { baseH: 720 } } }))[0]).toEqual([1.5, 718.5]);
    const low = body(corp('buc_coloana', { latime: 600, inaltime: 2158, adancime: 560, sertare: 1, optiuni: { tipSertar: 'bile' } }));
    expect([door(low)[0], heights(low, 'DRAWER_FRONT')]).toEqual([[201.5, 748.5], [[1.5, 198.5]]]);
    const three = body(corp('buc_coloana', { latime: 600, inaltime: 2518, adancime: 560, usi: 3 }));
    expect(door(three)).toEqual([[1.5, 748.5], [1351.5, 1932.5], [1935.5, 2516.5]]);
  });
  it('cand sus nu mai ramane loc de o usa: impartirea egala, si se spune', () => {
    const b = body(corp('buc_coloana', { latime: 600, inaltime: 1480, adancime: 560 }));
    const h = door(b).map(([y0, y1]) => y1 - y0);
    expect(h[0]).toBe(h[1]);
    expect(b.r.avertizari.filter((w: string) => /^Ușa de sub cuptor nu se poate opri la nivelul corpurilor de jos \(750 mm\)/.test(w))).toHaveLength(1);
  });
  it('frigiderul ramane cu nisa de la fund; coloana cu sertar are cuptorul peste sertar', () => {
    expect(body(fresh('buc_coloana_frigider')).assembly.niche).toEqual({ y0: 18, y1: 1798 });
    const b = body(fresh('buc_coloana_sertar'));
    expect([b.assembly.niche, heights(b, 'DRAWER_FRONT'), door(b)]).toEqual([{ y0: 190, y1: 780 }, [[1.5, 198.5]], [[799.5, 2156.5]]]);
  });
});

describe('cuptorul de sub blat', () => {
  it('18 + 106 + 18 + 590 + 18 = 750, frontul de 149, fara spate; aceleasi cote in desen', () => {
    const b = body(fresh('buc_corp_cuptor'));
    expect([b.assembly.W, b.assembly.H, b.assembly.D, b.r.optiuni.nisa]).toEqual([600, 750, 530, 590]);
    expect([heights(b, 'BOTTOM')[0], heights(b, 'FIXED_SHELF')[0], heights(b, 'RAIL')[0]]).toEqual([[0, 18], [124, 142], [732, 750]]);
    expect(b.assembly.niche).toEqual({ y0: 142, y1: 732 });
    expect(heights(b, 'DRAWER_FRONT')).toEqual([[1.5, 150.5]]);
    expect(boards(b, 'BACK_PANEL')).toEqual([]);
    const drawn = layoutFromResult(b.r as never).panels, shelf = drawn.find((p) => p.name === 'Poliță fixă nișă')!;
    expect(shelf.y - 120).toBe(133);
  });
  it('nisa e chiar cota scrisa: la 450 pentru compact, la 600 si la un raft deschis de alt tip', () => {
    for (const [nisa, front] of [[450, 289], [590, 149], [600, 149], [595, 149]]) {
      const b = body(corp('buc_corp_cuptor', { latime: 600, inaltime: 750, adancime: 530, optiuni: { nisa, tipSertar: 'bile' } }));
      const under = heights(b, 'RAIL')[0][0], over = heights(b, 'FIXED_SHELF')[0][1];
      expect([nisa, under - over, boards(b, 'DRAWER_FRONT')[0].length]).toEqual([nisa, nisa, front]);
    }
    const open = body(corp('custom', { latime: 600, inaltime: 750, adancime: 530, usi: 2, polite: 0, optiuni: { nisa: 300 } }));
    expect([heights(open, 'TOP')[0][0] - heights(open, 'FIXED_SHELF')[0][1], heights(open, 'DOOR')[0]]).toEqual([300, [1.5, 430.5]]);
    /* coloana fara usa deasupra: nisa ajunge la placa de sus, cu o singura polita sub ea */
    const top = body(corp('buc_coloana', { latime: 600, inaltime: 2158, adancime: 560, usi: 0, polite: 0 }));
    expect([top.assembly.niche, boards(top, 'FIXED_SHELF').length, codes(top)]).toEqual([{ y0: 1540, y1: 2140 }, 1, []]);
  });
  it('cutia pe glisiere ascunse nu are loc: placile ei nu se taie si nu se platesc, glisiera nu se gaureste, si se spune', () => {
    const b = body(fresh('buc_corp_cuptor'));
    expect([boards(b, 'BOX_SIDE', 'BOX_FRONT', 'BOX_BACK', 'BOX_BOTTOM').length, b.r.panouri.filter((p: AnyRec) => /cutie/.test(p.nume)).length, b.assembly.support]).toEqual([0, 0, 'PARTIAL']);
    expect(b.assembly.boards.flatMap((x) => holes(x, 'RUNNER'))).toEqual([]);
    expect(b.hardware.filter((h) => h.kind === 'RUNNER').map((h) => [h.size, h.drilled])).toEqual([[500, false], [500, false]]);
    expect(b.issues.filter((i) => i.severity === 'WARN').map((i) => [i.code, i.params])).toEqual([['RUNNER_CODE_MISSING', { reason: 'UNDER_OVEN_NO_BOX', length: 500, width: 600, room: 74, least: 90 }]]);
    expect(b.r.avertizari.filter((w: string) => /sub cuptor/.test(w))).toEqual(['Sertarul de sub cuptor are doar 74 mm loc pentru cutie, iar cutia pe glisiere ascunse cere minim 90 mm — plăcile cutiei NU au fost incluse în preț; glisiera din preț e cea obișnuită și trebuie înlocuită.']);
    /* cu nisa de cuptor compact cutia are loc: se taie, iar despre glisiera se spune in continuare */
    const small = body(fresh('buc_corp_cuptor', { optiuni: { ...fresh('buc_corp_cuptor').optiuni, nisa: 450 } }));
    expect([boards(small, 'BOX_SIDE').length, small.issues.find((i) => i.code === 'RUNNER_CODE_MISSING')?.params?.reason]).toEqual([2, 'UNDER_OVEN']);
  });
  it('sertarul lat cere glisiera pentru sarcina mare; cel obisnuit nu cere nimic', () => {
    const reasons = (latime: number) => body(corp('buc_sertare', { latime, inaltime: 750, adancime: 530, sertare: 3, optiuni: { tipSertar: 'bile' } })).issues.filter((i) => i.code === 'RUNNER_CODE_MISSING').map((i) => i.params);
    expect([reasons(799), reasons(800)]).toEqual([[], [{ reason: 'HEAVY', length: 500, width: 800 }]]);
  });
});

describe('corpul nou', () => {
  const DOORS = Object.keys(CABINET_TYPES).filter((t) => doorsForWidth(t, 600, K) !== null);
  it('usile se impart exact pe compartimente, la orice latime, si niciuna nu trece de latimea ei; sub chiuveta, cel mult doua', () => {
    expect(DOORS.length).toBeGreaterThan(10);
    for (const tip of DOORS) for (let W = 300; W <= 3000; W += 50) {
      const cut = Number((CABINET_TYPES as AnyRec)[tip].implicite?.decupaje ?? 0) > 0, parts = cut ? 1 : compartmentsFor(K, W), n = doorsForWidth(tip, W, K)!;
      expect([tip, W, n % parts, cut ? n === (W <= 700 ? 1 : 2) : W / n <= 700]).toEqual([tip, W, 0, true]);
    }
    expect([1400, 1450, 2400].map((W) => doorsForWidth('dor_dulap', W, K))).toEqual([2, 4, 6]);
    expect([1000, 1450, 2700].map((W) => doorsForWidth('buc_chiuveta', W, K))).toEqual([2, 2, 2]);
  });
  it('dulapul si corpul de baza la 1450, 1500 si 2400: fiecare usa are placa la balamale', () => {
    for (const tip of ['dor_dulap', 'buc_baza', 'buc_suspendat']) for (const latime of [1450, 1500, 2400]) {
      const b = body(fresh(tip, { latime, usi: doorsForWidth(tip, latime, K) }));
      expect([tip, latime, codes(b).filter((c) => c === 'HINGE_NO_PANEL'), b.r.avertizari.filter((w: string) => /nu se aliniază/.test(w))]).toEqual([tip, latime, [], []]);
      expect(boards(b, 'DOOR').reduce((n, x) => n + holes(x, 'HINGE_CUP').length, 0)).toBe(b.hardware.filter((h) => h.kind === 'HINGE_PLATE').length);
    }
  });
  it('coloana ajunge la nivelul corpurilor suspendate: din cotele firmei, nu un numar fix', () => {
    const top = (sizes: AnyRec) => { const k = resolveConstruction({ sizes }); return ['buc_coloana', 'buc_coloana_sertar', 'buc_coloana_frigider'].map((t) => fresh(t, {}, k).inaltime); };
    expect([top({}), top({ wallH: 900 }), top({ baseH: 720 })]).toEqual([[2158, 2158, 2158], [2338, 2338, 2338], [2128, 2128, 2128]]);
  });
  it('nisa cuptorului porneste de la 590; frigiderul si o nisa schimbata raman', () => {
    expect(['buc_coloana', 'buc_coloana_sertar', 'buc_corp_cuptor', 'buc_coloana_frigider', 'custom'].map((t) => fresh(t).optiuni.nisa)).toEqual([590, 590, 590, 1780, 0]);
    const compact = corp('buc_corp_cuptor', { optiuni: { nisa: 450 } });
    expect((ownCabinet(compact as never, 'buc_corp_cuptor', K) as AnyRec).optiuni.nisa).toBe(450);
  });
});

describe('dulapul cu bara', () => {
  it('intre bara de 30 si polita raman 50, deci axul ei e la 65; 400 peste polita de sus; la fel pe zone', () => {
    const b = body(corp('dor_dulap', { latime: 900, inaltime: 2320, adancime: 580, usi: 2, polite: 1, bara: true }), SUGGESTED_PRODUCTION_RULES, 'dormitor');
    const shelf = heights(b, 'SHELF', 'FIXED_SHELF').at(-1)!, top = heights(b, 'TOP')[0];
    expect([top[0] - shelf[1], shelf[0] - b.assembly.rails[0].y]).toEqual([400, 65]);
    const bare = body(corp('dre_modul_bara', { latime: 900, inaltime: 2400, adancime: 550, polite: 0, bara: true }), SUGGESTED_PRODUCTION_RULES, 'dressing');
    expect(heights(bare, 'TOP')[0][0] - bare.assembly.rails[0].y).toBe(65);
    const zoned = body(corp('corp_baza', { latime: 900, inaltime: 2320, adancime: 580, usi: 0, sertare: 0, polite: 0, zones: { columns: [{ cells: [{ type: 'OPEN', fill: 'SHELVES', count: 1, heightMm: 400 }, { type: 'DOOR', fill: 'HANGING', count: 1 }] }] } }), SUGGESTED_PRODUCTION_RULES, 'dormitor');
    expect(heights(zoned, 'FIXED_SHELF')[0][0] - zoned.assembly.rails[0].y).toBe(65);
  });
});
