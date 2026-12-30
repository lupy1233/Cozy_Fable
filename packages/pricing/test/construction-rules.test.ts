/* Regulile de constructie ale firmei (docs/23 §11): valorile de pornire, limitele, raspunsurile firmei si ajutoarele de calcul. */
import { describe, expect, it } from 'vitest';
import { resolveProductionRules } from '../src/production/rules';
import {
  bandCut, bandsAt, carcassShape, CONSTRUCTION_CHOICES, CONSTRUCTION_LIMITS, CONSTRUCTION_LISTS, CONSTRUCTION_SWITCHES, depthJoints, DERIVED_CONSTRUCTION, doorWidth, drawerSide, edgeCut, equalFronts,
  hiddenBoxPlay, jointPositions, legCount, railJoints, resolveConstruction, shelfSpan, START_CONSTRUCTION, type CarcassAsk, type ConstructionRules,
} from '../src/v2/construction';

const K = START_CONSTRUCTION;
const at = (o: unknown, path: string): unknown => path.split('.').reduce<unknown>((x, k) => (x as Record<string, unknown> | undefined)?.[k], o);
const leaves = (o: object, base = ''): string[] => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? leaves(v, `${base}${k}.`) : [`${base}${k}`]));

describe('campurile', () => {
  it('fiecare camp are limita, optiuni, lista sau comutator, iar pornirea le respecta', () => {
    const known = new Set([...Object.keys(CONSTRUCTION_LIMITS), ...Object.keys(CONSTRUCTION_CHOICES), ...Object.keys(CONSTRUCTION_LISTS), ...CONSTRUCTION_SWITCHES, ...DERIVED_CONSTRUCTION, 'hinges.byHeight']);
    expect(leaves(K).filter((p) => !known.has(p))).toEqual([]);
    expect([...known].filter((p) => at(K, p) === undefined)).toEqual([]);
    for (const [path, [lo, hi]] of Object.entries(CONSTRUCTION_LIMITS)) { const v = at(K, path) as number; expect(v, path).toBeGreaterThanOrEqual(lo); expect(v, path).toBeLessThanOrEqual(hi); }
    for (const [path, choices] of Object.entries(CONSTRUCTION_CHOICES)) expect(choices, path).toContain(at(K, path));
    for (const [path, { max, limits }] of Object.entries(CONSTRUCTION_LISTS)) {
      const list = at(K, path) as number[];
      expect(list.length, path).toBeLessThanOrEqual(max);
      expect(list.every((n) => n >= limits[0] && n <= limits[1]), path).toBe(true);
    }
  });
  it('raspunsurile firmei intra; ce nu are sens nu strica nimic; pornirea nu se schimba', () => {
    const k = resolveConstruction({
      fronts: { gapMm: 4, oneDoorUpToMm: 'mult' }, bands: { thickMm: 99, side: 'ALL', shelf: 'ORICUM' }, drawers: { sideHeightsMm: [180, 90, 90, 'x', 9000] }, panels: { toFloor: true }, strain: { a: 1 }, legs: null,
    });
    expect(k.fronts).toEqual({ ...K.fronts, gapMm: 4 });
    expect(k.bands).toMatchObject({ thickMm: 3, side: 'ALL', shelf: 'FRONT' });
    expect(k.drawers.sideHeightsMm).toEqual([90, 180, 500]);
    expect(k.panels.toFloor).toBe(true);
    expect(k.legs).toEqual(K.legs);
    expect(resolveConstruction()).toEqual(START_CONSTRUCTION);
    expect(Object.keys(resolveConstruction({ strain: { a: 1 } }))).toEqual(Object.keys(START_CONSTRUCTION));
  });
  it('„Avansat”: ce schimbase firma ramane raspunsul ei, implicitul vechi nu; raspunsul nou bate', () => {
    const old = { frontGapMm: 4, joinery: 'confirmat', plinthOtherRooms: 'pvc', plinthHeightMm: 100, plinthHeightKitchenMm: 120, compartmentMaxMm: 900, endPanelExtraMm: 20 };
    expect(resolveConstruction({}, old)).toEqual(START_CONSTRUCTION);
    const k = resolveConstruction({}, { ...old, frontGapMm: 2, joinery: 'demontabil', plinthOtherRooms: 'front', plinthHeightMm: 150, compartmentMaxMm: 0 });
    expect(k).toMatchObject({ fronts: { gapMm: 2 }, joints: { screw: 'CAM' }, plinth: { other: 'FRONT' }, legs: { otherMm: 150 }, carcass: { middleFromMm: 3000 } });
    expect(resolveConstruction({ fronts: { gapMm: 3 } }, { frontGapMm: 2 }).fronts.gapMm).toBe(3);
  });
  it('asezarea imbinarilor urmeaza regula de gaurire; cutia sertarului e raspuns propriu, pornind de la glisierele ascunse', () => {
    expect(resolveConstruction({}, {}, { grid: 'SNAP32' }).joints.layout).toBe('GRID');
    expect(resolveConstruction({ joints: { layout: 'GRID' } }).joints.layout).toBe('EVEN');
    expect([resolveConstruction(), resolveConstruction({ drawers: { box: 'BALL' } }), resolveConstruction({ drawers: { box: 'METAL' } }), resolveConstruction({ drawers: { box: 'altceva' } })].map((k) => k.drawers.box)).toEqual(['HIDDEN', 'BALL', 'METAL', 'HIDDEN']);
    /* firma care isi gaureste glisierele cu bile si nu a spus ce cutie face ramane pe cutia lor; raspunsul scris bate */
    expect([resolveConstruction({}, {}, { runner: 'BALL_45' }), resolveConstruction({ drawers: { box: 'HIDDEN' } }, {}, { runner: 'BALL_45' })].map((k) => k.drawers.box)).toEqual(['BALL', 'HIDDEN']);
  });
  it('gaurile glisierei doar cu cutia ei; axul piciorului dupa retragerea plintei, cat timp firma nu scrie alta cota', () => {
    const rules = (input: Record<string, unknown>, construction: Record<string, unknown> = {}) => resolveProductionRules(input as never, { construction: resolveConstruction(construction, {}, { runner: (input.runners as { ball?: string } | undefined)?.ball }) });
    expect(rules({ runners: { ball: 'MATRIX_UM_A30' } }).runners.ball).toBe('MATRIX_UM_A30');
    expect(rules({ runners: { ball: 'MATRIX_UM_A30' } }, { drawers: { box: 'BALL' } }).runners.ball).toBe('TEMPLATE');
    expect(rules({ runners: { ball: 'BALL_45' } }).runners.ball).toBe('BALL_45');
    expect(rules({ runners: { ball: 'BALL_45' } }, { drawers: { box: 'HIDDEN' } }).runners.ball).toBe('TEMPLATE');
    const legs = (r: ReturnType<typeof rules>) => [r.legs.frontMm, r.legs.frontOtherMm];
    expect(legs(rules({}))).toEqual([130, 65]);
    expect(legs(rules({}, { plinth: { setbackKitchenMm: 50, setbackOtherMm: 20 } }))).toEqual([110, 80]);
    expect(legs(rules({ legs: { frontMm: 120 } }, { plinth: { setbackKitchenMm: 50 } }))).toEqual([120, 65]);
    expect(resolveProductionRules({}).legs).toEqual({ holes: 'NONE' });
    /* fara regulile de constructie, alegerea noua cade pe cea dinainte */
    expect(resolveProductionRules({ joinery: { boxJoint: 'MINIFIX', grid: 'EVEN' } }).joinery).toMatchObject({ boxJoint: 'NONE', grid: 'SNAP32' });
  });
});

describe('calculele', () => {
  it('imbinarile: 530 → 50 · 480, 600 → 50 · 300 · 550, traversa 20 · 60', () => {
    expect(depthJoints(K, 530)).toEqual([50, 480]);
    expect(depthJoints(K, 600)).toEqual([50, 300, 550]);
    expect(depthJoints(K, 550)).toEqual([50, 500]);
    expect(railJoints(K, 80)).toEqual([20, 60]);
    expect(jointPositions(120, 50, 450)).toEqual([60]);
    for (let d = 100; d <= 1200; d += 7) {
      const p = depthJoints(K, d);
      expect(p.every((x, i) => !i || (x - p[i - 1] <= 450 + 1e-6 && x > p[i - 1])), String(d)).toBe(true);
      expect(p[0] + p[p.length - 1], String(d)).toBeCloseTo(d, 6);
    }
  });
  it('cantul: 1 mm nu schimba cota, 2 mm scade 1 pe muchie; fara freza, 0,4 nu se scade; fara reguli, ca pana acum', () => {
    expect([edgeCut('0.4', K), edgeCut('2', K), edgeCut('', K)]).toEqual([0, 1, 0]);
    expect([bandCut(0.4, 0), bandCut(0.8, 0), bandCut(2, 0), bandCut(0.4, 1)]).toEqual([0, 0.8, 2, -0.6]);
    expect([edgeCut('0.4', null), edgeCut('2', undefined)]).toEqual([0, 2]);
  });
  it('fronturile: 744 / 741 / 738 in total, doua usi la 805 → 399, restul la frontul de jos', () => {
    expect([2, 3, 4].map((n) => equalFronts(K, 750, n))).toEqual([[372, 372], [247, 247, 247], [185, 185, 184, 184]]);
    expect([doorWidth(K, 600, 1), doorWidth(K, 800, 2), doorWidth(K, 805, 2)]).toEqual([597, 397, 399]);
  });
  it('picioarele si laterala de sertar', () => {
    expect([legCount(K, 600, 1), legCount(K, 901, 1), legCount(K, 1300, 2), legCount(K, 2100, 3)]).toEqual([4, 6, 6, 8]);
    /* cea mai mare din lista care incape; cand urmatoarei ii lipsesc cel mult 30 sau cea care incape ar umple cel mult 60 % din loc, se taie
       cat e loc, dar nu peste cea mai inalta din lista; cea mica nu coboara sub 90, ca fata cutiei sa ramana de 60 */
    expect([244, 182, 199.5, 369, 380, 300, 500, 120, 95, 70].map((room) => drawerSide(K, room))).toEqual([200, 182, 199, 369, 380, 200, 400, 90, 90, 90]);
    expect([137, 149, 150, 156, 333, 334, 900].map((room) => drawerSide(K, room))).toEqual([90, 90, 150, 156, 200, 334, 400]);
    const dense = resolveConstruction({ drawers: { sideHeightsMm: [100, 150, 200] } });
    expect([182, 199, 168].map((room) => drawerSide(dense, room))).toEqual([182, 199, 150]);
  });
  it('jocul cutiei pe glisiere ascunse: 13 e pentru laterale de 18; la alta placa il da fisa glisierei, iar numarul firmei ramane al ei', () => {
    expect(START_CONSTRUCTION.drawers.playMm).toBe(13);
    expect([16, 17, 18, 19, 22, 25, 28].map((side) => hiddenBoxPlay(K, side))).toEqual([10, 8, 13, 11, 5, 0, 0]);
    const typed = resolveConstruction({ drawers: { playMm: 26 } });
    expect([16, 18, 22].map((side) => hiddenBoxPlay(typed, side))).toEqual([26, 26, 26]);
  });
  it('cat poate fi polita de lata: haine 900, vase 700, carti 600', () => {
    expect([shelfSpan(K, 'dor_dulap', 'dormitor'), shelfSpan(K, 'buc_baza', 'bucatarie'), shelfSpan(K, 'liv_biblioteca', 'living'), shelfSpan(K, 'raft', 'bucatarie')]).toEqual([900, 700, 600, 600]);
  });
  it('muchiile: fata si capetele, fara cele acoperite', () => {
    expect(bandsAt('FRONT_ENDS')).toEqual({ l1: '0.4', l2: '', w1: '0.4', w2: '0.4' });
    expect(bandsAt('FRONT_ENDS', { end: true })).toEqual({ l1: '0.4', l2: '', w1: '0.4', w2: '' });
    expect(bandsAt('ALL', {}, '2')).toEqual({ l1: '2', l2: '2', w1: '2', w2: '2' });
    expect(bandsAt('NONE')).toEqual({ l1: '', l2: '', w1: '', w2: '' });
  });
});

describe('carcasa (W 600 / 782 / 1300 din regulile scrise)', () => {
  const ask = (o: Partial<CarcassAsk>): CarcassAsk => ({ W: 600, H: 750, D: 530, G: 18, hung: false, low: false, bath: false, rails: false, lift: false, led: false, seen: { left: false, right: false }, ...o });
  const sizes = (a: CarcassAsk, k: ConstructionRules = K) => { const s = carcassShape(k, a); return [s.side.left.length, s.side.right.length, s.bottom.length, s.top.length]; };
  it('pe picioare: lateralele stau pe fund, chiar si cele vazute', () => {
    expect(sizes(ask({ rails: true }))).toEqual([732, 732, 600, 564]);
    expect(sizes(ask({ H: 2320, seen: { left: true, right: true } }))).toEqual([2302, 2302, 600, 564]);
  });
  it('suspendat: laterala vazuta acopera capatul fundului; cu LED amandoua stau pe fund', () => {
    expect(sizes(ask({ H: 720, hung: true }))).toEqual([702, 702, 600, 564]);
    expect(sizes(ask({ H: 1660, W: 800, hung: true, seen: { left: false, right: true } }))).toEqual([1642, 1660, 782, 764]);
    expect(sizes(ask({ H: 720, hung: true, seen: { left: true, right: true } }))).toEqual([720, 720, 564, 564]);
    expect(sizes(ask({ H: 720, hung: true, led: true, seen: { left: true, right: true } }))).toEqual([702, 702, 600, 564]);
  });
  it('comoda: placa de sus peste laterale; clapeta: peste laterala ascunsa', () => {
    expect(sizes(ask({ W: 1300, H: 200, low: true, seen: { left: true, right: true } }))).toEqual([182, 182, 1264, 1300]);
    expect(sizes(ask({ W: 700, H: 200, low: true, seen: { left: false, right: true } }))).toEqual([164, 182, 682, 700]);
    expect(sizes(ask({ W: 600, H: 360, hung: true, lift: true, seen: { left: true, right: false } }))).toEqual([360, 324, 582, 582]);
  });
  it('interiorul e acelasi oricum se imbina, iar piesele umplu exact conturul', () => {
    const flags = [false, true];
    for (const hung of flags) for (const low of flags) for (const lift of flags) for (const rails of flags) for (const led of flags) for (const left of flags) for (const right of flags) for (const bottom of ['UNDER_SIDES', 'BETWEEN_SIDES'] as const) {
      const a = ask({ hung, low, lift, rails, led, seen: { left, right } }), s = carcassShape({ ...K, carcass: { ...K.carcass, bottom } }, a);
      for (const side of [s.side.left, s.side.right]) { expect([0, 18]).toContain(side.from); expect([0, 18]).toContain(a.H - side.from - side.length); }
      for (const [span, first, last] of [[s.bottom, s.side.left.from === 0, s.side.right.from === 0], [s.top, a.H - s.side.left.from - s.side.left.length === 0, a.H - s.side.right.from - s.side.right.length === 0]] as const) {
        expect(span.from).toBe(first ? 18 : 0);
        expect(a.W - span.from - span.length).toBe(last ? 18 : 0);
      }
    }
  });
});
