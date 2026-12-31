/* Gaurile dupa regulile firmei (docs/23 §11) pe corpurile asezate de motor: cateva cu cotele scrise aici, apoi toate cele 1032 din
   setul de aur, cu mai multe raspunsuri. Corpurile asezate cu mana sunt in own-joints.test.ts. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { priceCabinetV2 } from '../src/index';
import * as tipuri from '../src/legacy/tipuri-corpuri.js';
import * as v2 from '../src/v2/engine';
import { cabinetExtras, type EngineResult } from '../src/production/engine-result';
import { boxOf, holeInWorld, opposite } from '../src/production/geometry';
import { buildCabinet, type CabinetBuild } from '../src/production/model';
import { resolveProductionRules, SUGGESTED_PRODUCTION_RULES } from '../src/production/rules';
import type { HoleOp, PlacedBoard } from '../src/production/types';
import { depthJoints, type ConstructionRules } from '../src/v2/construction';
import { AZI, aplicaVarianta, clona, corpDin } from './harness.mjs';
import { catalog, ownResolved } from './own-construction';

type AnyRec = Record<string, any>;
const hingesFor = (height: number): number => (height <= 900 ? 2 : height <= 1600 ? 3 : height <= 2000 ? 4 : height <= 2400 ? 5 : 6);
const tidy = (x: number): number => Math.round(x * 100) / 100 + 0;
const holes = (b: PlacedBoard): HoleOp[] => b.ops.filter((o): o is HoleOp => o.kind === 'HOLE');
/* gura gaurii, in cotele corpului: x de la latura stanga, y de la fata de jos a fundului, f de la planul din fata */
const mouth = (b: CabinetBuild, p: PlacedBoard, o: HoleOp): { x: number; y: number; f: number; face: string } => {
  const { mouth: m, dir } = holeInWorld(p, o), a = b.assembly;
  return { x: tidy(m[0] + a.W / 2), y: tidy(m[1] - a.plinth), f: tidy(a.D / 2 - m[2]), face: opposite(dir) };
};

describe('corpurile de baza ale firmei, asezate de motor', () => {
  const make = (tip: string, over: AnyRec, section: AnyRec = SUGGESTED_PRODUCTION_RULES): CabinetBuild => {
    const resolved = ownResolved(section), k = resolved.rules.construction as ConstructionRules, { optiuni, ...rest } = over;
    const r = priceCabinetV2({ id: 'c1', tip, nume: tip, latime: 600, inaltime: 750, adancime: 530, usi: 0, polite: 0, sertare: 0, ...rest, optiuni: optiuni ?? {} } as never, catalog as never, { today: AZI, resolved, roomType: 'bucatarie' } as never) as unknown as EngineResult;
    return buildCabinet(r, {}, resolveProductionRules(section, { construction: k }), 3, { hingesFor }, k);
  };
  /* „Ødiametru×adancime fata x/y/f”, pe o placa */
  const program = (b: CabinetBuild, kind: string, position?: string): string[] => {
    const found = b.assembly.boards.filter((x) => x.kind === kind && (!position || x.position === position));
    expect(found.length, `${kind} ${position ?? ''}`).toBe(1);
    return holes(found[0]).map((o) => { const p = mouth(b, found[0], o); return `Ø${o.d}${o.through ? '' : `×${o.depth}`} ${p.face} ${p.x}/${p.y}/${p.f}`; }).sort();
  };
  const grid = (head: string, xs: number[], ys: number[], fs: number[]): string[] => xs.flatMap((x) => ys.flatMap((y) => fs.map((f) => `${head} ${x}/${y}/${f}`)));
  const base = { subBlat: true, soclu: 'plinta' };

  it('corp jos 600 × 750 × 530 cu o usa si o polita', () => {
    const b = make('buc_baza', { usi: 1, polite: 1, optiuni: base });
    expect(b.issues.map((i) => i.code)).toEqual(['HANDLE_TEMPLATE']);
    expect(program(b, 'SIDE', 'LEFT')).toEqual([...grid('Ø4.5×33 -Y', [9], [18], [50, 480]), ...grid('Ø8 -X', [0], [741], [20, 60, 470, 510]), ...grid('Ø5×13 +X', [18], [299, 331, 363, 395, 427], [50, 480]), ...grid('Ø5×13 +X', [18], [85.5, 117.5, 632.5, 664.5], [37])].sort());
    expect(program(b, 'BOTTOM')).toEqual([...grid('Ø8 -Y', [9, 591], [0], [50, 480]), ...grid('Ø10×12 -Y', [36, 100, 500, 564], [0], [98, 162, 418, 482])].sort());
  });
  it('corp cu trei sertare egale: randurile glisierelor la 46, 296 si 546 de capatul de jos al lateralei', () => {
    const b = make('buc_sertare', { sertare: 3, optiuni: { ...base, tipSertar: 'bile' } });
    expect(b.issues.map((i) => i.code)).toEqual(['HANDLE_TEMPLATE']);
    expect(program(b, 'SIDE', 'RIGHT')).toEqual([...grid('Ø4.5×33 -Y', [591], [18], [50, 480]), ...grid('Ø8 +X', [600], [741], [20, 60, 470, 510]), ...grid('Ø5×13 -X', [582], [64, 314, 564], [37, 69, 165, 325])].sort());
  });
  it('coltul: se platesc atatea imbinari cate se gauresc, si la adancimile unde ajung doua pe capat', () => {
    for (const adancime of [560, 450, 400]) {
      const b = make('buc_colt', { latime: 900, latime2: 900, inaltime: 750, adancime, polite: 1, optiuni: base });
      expect(b.assembly.shape).toBe('colt');
      expect(b.issues.filter((i) => i.code === 'CONNECTORS_DIFFER' || i.code === 'JOINT_NO_ROOM').map((i) => i.params), `adancime ${adancime}`).toEqual([]);
    }
  });
  it('coloana cu frigider: suruburile spatelui sunt cele ale bucatii care ramane', () => {
    const screws = (optiuni: AnyRec): number => {
      const resolved = ownResolved({});
      const r = priceCabinetV2({ id: 'c1', tip: 'buc_coloana_frigider', nume: 'F', latime: 600, inaltime: 2158, adancime: 560, usi: 2, polite: 0, sertare: 0, optiuni: { ...base, ...optiuni } } as never, catalog as never, { today: AZI, resolved, room: 'bucatarie' } as never) as unknown as EngineResult & AnyRec;
      return r.liniiConsumabile.filter((l: AnyRec) => l.role === 'WOOD_SCREW_3X16').reduce((s: number, l: AnyRec) => s + l.buc, 0);
    };
    /* la 100 unul de altul, cat scrie si foaia de montaj */
    const whole = Math.ceil((2 * (600 + 2158)) / 100);
    expect(screws({ nisa: 0 })).toBe(whole);
    expect(screws({ nisa: 1780 })).toBeLessThan(whole / 2);
  });
  it('suspendat 800 × 720 × 320 cu doua usi si doua polite', () => {
    const b = make('buc_suspendat', { latime: 800, inaltime: 720, adancime: 320, usi: 2, polite: 2 });
    expect(b.issues.filter((i) => i.severity !== 'INFO')).toEqual([]);
    expect(program(b, 'BOTTOM')).toEqual(grid('Ø8 -Y', [9, 791], [0], [50, 270]).sort());
    expect(program(b, 'TOP')).toEqual([...grid('Ø4.5×33 -X', [18], [711], [50, 270]), ...grid('Ø4.5×33 +X', [782], [711], [50, 270])].sort());
  });
  it('fara niciun raspuns: imbinarile corpului si politele au gauri, ce tine de o marca ramane dupa sablon', () => {
    const b = make('buc_sertare', { sertare: 3, optiuni: { ...base, tipSertar: 'bile' } }, {});
    expect(b.issues.map((i) => i.code).sort()).toEqual(['DRAWER_BOX_JOINT', 'HANDLE_TEMPLATE', 'LEG_TEMPLATE', 'RUNNER_TEMPLATE']);
    expect([...new Set(b.assembly.boards.flatMap(holes).map((o) => o.purpose))].sort()).toEqual(['CONFIRMAT_EDGE', 'CONFIRMAT_FACE']);
  });
});

const golden = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'corpuri-extins.json'), 'utf8'));
const catalogs = Object.fromEntries(Object.entries(golden.variante).map(([k, v]) => [k, aplicaVarianta(catalog, v)])) as Record<string, AnyRec>;
/* cat se scade din usa glisanta, din fisa sistemului: fara cota aceasta usa nu are fisiere, oricare ar fi restul regulilor */
const SLIDING = { sliding: { heightDeductionMm: 40 } };
const ALL: AnyRec = { ...SUGGESTED_PRODUCTION_RULES, ...SLIDING }, SIDE_SEEN = { panels: { seenSide: 'SIDE' } };
const joinery = (over: AnyRec): AnyRec => ({ ...ALL.joinery, ...over });
const ANSWERS: Record<string, AnyRec> = {
  'niciunul': { ...SLIDING, construction: SIDE_SEEN },
  'cele propuse': ALL,
  'laterala la vedere, cu dibluri': { ...ALL, joinery: joinery({ dowels: 'ALL' }), construction: SIDE_SEEN },
  'placi intre laterale': { ...ALL, construction: { ...SIDE_SEEN, carcass: { bottom: 'BETWEEN_SIDES', liftTop: 'BETWEEN_SIDES', lowTop: 'BETWEEN_SIDES' } } },
  'excentric': { ...ALL, construction: { ...SIDE_SEEN, joints: { screw: 'CAM' } } },
  'grila de 32': { ...ALL, joinery: joinery({ grid: 'SNAP32' }), construction: SIDE_SEEN },
  'capete la 100, traversa de 80': { ...ALL, construction: { ...SIDE_SEEN, joints: { endMm: 100 }, carcass: { railWidthMm: 80 } } },
  'cutii pe bile': { ...ALL, runners: { ball: 'BALL_45' }, construction: { drawers: { box: 'BALL' } } },
  'corpul cere laterala la vedere': ALL,
  'corpul cere masca': { ...ALL, construction: SIDE_SEEN },
};
/* ce cere corpul insusi, peste regula firmei */
const both = (vazutaCa: string): AnyRec => ({ lateralaVazutaSt: true, lateralaVazutaDr: true, vazutaCa });
const ASKED: Record<string, AnyRec> = { 'corpul cere laterala la vedere': both('laterala'), 'corpul cere masca': both('masca') };
/* corpuri pe zone: polite fixe si mobile de o parte si de alta a despartitorului, la aceeasi inaltime, aproape sau departe */
const column = (...cells: AnyRec[]): AnyRec => ({ cells }), high = (heightMm?: number): AnyRec => (heightMm ? { heightMm } : {});
const open = (count: number, h?: number): AnyRec => ({ type: 'OPEN', fill: 'SHELVES', count, ...high(h) }), door = (count: number): AnyRec => ({ type: 'DOOR', fill: 'SHELVES', count }), drawers = (count: number, h?: number): AnyRec => ({ type: 'DRAWERS', count, ...high(h) });
const ZONES: Record<string, AnyRec[]> = {
  'egale': [column(open(1), open(1)), column(open(1), open(1))],
  'alta inaltime': [column(open(1, 400), open(1)), column(open(1, 700), open(1))],
  'la 13 mm': [column(open(0, 500), open(0)), column(open(0, 513), open(0))],
  'la 14 mm': [column(open(0, 500), open(0)), column(open(0, 514), open(0))],
  'polita mobila dincolo': [column(open(0, 991), open(0)), column(open(1))],
  'trei coloane': [column(open(1), drawers(2, 500)), column(door(2), open(1, 500)), column(open(1, 300), door(1), drawers(1, 250))],
  'sertare': [column(door(1), drawers(3, 700)), column(drawers(2, 500), door(1))],
};
/* pe feluri: cate prinderi s-au platit, atatea s-au gaurit, iar pe lista furnizorului sunt tot atatea articole */
const KINDS = [['CONFIRMAT', 'CONFIRMAT'], ['ECCENTRIC', 'CAM'], ['SEEN', 'SEEN_JOINT'], ['RAFIX', 'RAFIX'], ['DOWEL', 'DOWEL']] as const;
const LISTED = [['CONNECTOR_CONFIRMAT', 'CONFIRMAT'], ['CONNECTOR_MINIFIX_CAM', 'ECCENTRIC'], ['CONNECTOR_MINIFIX_BOLT', 'ECCENTRIC'], ['WOOD_DOWEL', 'DOWEL']] as const;
const madeOf = (b: CabinetBuild, placed: string): number => b.hardware.filter((h) => h.kind === placed).length;
const billedOf = (r: AnyRec, role: string): number => [...r.liniiFeronerie, ...r.liniiConsumabile].filter((l: AnyRec) => l.role === role).reduce((s: number, l: AnyRec) => s + l.buc, 0);

describe.each(Object.entries(ANSWERS))('toate corpurile, cu raspunsurile: %s', (label, section) => {
  const wrong = { errors: [] as string[], differ: [] as string[], kinds: [] as string[], list: [] as string[], pierced: [] as string[], place: [] as string[], runners: [] as string[], legs: [] as string[], backs: [] as string[], hinges: [] as string[] };
  const codes = new Map<string, string[]>(), resolved = Object.fromEntries(Object.entries(catalogs).map(([k, cat]) => [k, ownResolved(section, cat)]));
  const total: Record<string, number> = {};
  let n = 0, joints = 0, backs = 0, fixed = 0, seenSides = 0, covered = 0;
  for (const c of golden.cazuri as AnyRec[]) {
    const cat = catalogs[c.varianta], res = resolved[c.varianta], k = res.rules.construction as ConstructionRules, input = corpDin(tipuri, c.tip, clona(c.supra), cat) as AnyRec;
    if (ASKED[label]) input.optiuni = { ...input.optiuni, ...ASKED[label] };
    const r = v2.calculeazaCorp(clona(input), clona(cat), { azi: AZI, resolved: res }) as unknown as EngineResult & AnyRec;
    const rules = resolveProductionRules(section, { construction: k }), b = buildCabinet(r, cabinetExtras(input), rules, 3, { hingesFor }, k), a = b.assembly;
    const has = (code: string): boolean => b.issues.some((i) => i.code === code), first = (list: string[], text: string) => { list.push(`${c.id} ${text}`); };
    n++;
    for (const i of b.issues) {
      if (i.severity === 'ERROR') first(wrong.errors, `${i.code} ${i.message}`);
      codes.set(`${i.severity} ${i.code}`, [...(codes.get(`${i.severity} ${i.code}`) ?? []), `${c.id}: ${i.message}`]);
    }
    /* nisa lipita de placa de sus: prinderile din interior ale celor doua placi nu incap (avertizate) */
    if (has('CONNECTORS_DIFFER') && !(has('NICHE_AT_TOP') && has('JOINT_NO_ROOM'))) first(wrong.differ, JSON.stringify(b.issues.find((i) => i.code === 'CONNECTORS_DIFFER')?.params));
    const paid = r.constructie!.prinderi!;
    if (a.support !== 'CUT_ONLY') for (const [kind, placed] of KINDS) {
      const made = madeOf(b, placed);
      if (made !== paid[kind]) first(wrong.kinds, `${kind}: ${paid[kind]} platite, ${made} gaurite`);
      total[kind] = (total[kind] ?? 0) + made;
    }
    for (const [role, kind] of LISTED) if (billedOf(r, role) !== paid[kind]) first(wrong.list, `${role}: ${billedOf(r, role)} pe lista, ${paid[kind]} prinderi`);
    /* pe fetele vazute nu iese nimic, cand firma are prinderea care se desface */
    if (rules.joinery.seen === 'CUP25') for (const p of a.boards) {
      const seen = p.kind === 'TOP' ? a.seen?.top : p.kind === 'SIDE' && (p.position === 'LEFT' ? a.seen?.left : a.seen?.right);
      if (seen && holes(p).some((o) => o.through)) first(wrong.pierced, `${p.kind} ${p.position ?? ''}`);
      if (seen && p.kind === 'SIDE') seenSides++;
    }
    covered += a.boards.filter((p) => p.kind === 'END_PANEL').length;
    /* fiecare imbinare pe adancime e la cotele firmei; una mutata are nota ei */
    if (k.joints.layout === 'EVEN') {
      const want = depthJoints(k, a.D), moved = new Set(b.issues.filter((i) => i.code === 'JOINT_MOVED').map((i) => i.params!.a));
      for (const p of a.boards) if (['SIDE', 'BOTTOM', 'TOP', 'DIVIDER', 'FIXED_SHELF'].includes(p.kind) && !moved.has(p.name)) for (const o of holes(p)) {
        if (!['CONFIRMAT_EDGE', 'SEEN_SCREW', 'RAFIX_HOUSING', 'CAM_BOLT_EDGE'].includes(o.purpose)) continue;
        const { f, face } = mouth(b, p, o);
        /* coltul are un brat intors, iar spatele vazut se prinde de muchiile din spate */
        if (a.shape === 'colt' || face.endsWith('Z')) continue;
        joints++;
        if (!want.some((x) => Math.abs(x - f) < 0.02)) first(wrong.place, `${p.name} ${f} (${want.join('/')})`);
      }
    }
    /* glisiera ascunsa: cutia firmei are cotele ei, deci nu se mai judeca dupa fisa; fara glisiera aleasa nu iese nicio gaura */
    if (k.drawers.box === 'HIDDEN' && (has('RUNNER_BOX_WIDTH') || has('RUNNER_BOX_DEPTH') || has('RUNNER_BOX_SIDES'))) first(wrong.runners, 'avertizarea cutiei cu bile');
    if (rules.runners.ball === 'TEMPLATE' && a.boards.some((p) => holes(p).some((o) => o.purpose === 'RUNNER'))) first(wrong.runners, 'gauri fara glisiera aleasa');
    const shelves = a.boards.filter((p) => p.kind === 'FIXED_SHELF' && !p.approximate).map(boxOf);
    fixed += shelves.length;
    /* spatele in doua bucati, in dreptul nisei: fiecare se opreste la marginea corpului sau pe mijlocul unei polite fixe, de care se prinde */
    const backing = a.boards.filter((p) => p.kind === 'BACK_PANEL');
    if (a.shape === 'standard' && backing.length === 2) {
      backs++;
      const ends = [a.plinth + k.carcass.backShortMm / 2, a.plinth + a.H - k.carcass.backShortMm / 2, ...shelves.map((s) => (s.min[1] + s.max[1]) / 2)];
      for (const x of backing.flatMap((p) => [boxOf(p).min[1], boxOf(p).max[1]])) if (!ends.some((y) => Math.abs(x - y) <= 1)) first(wrong.backs, `${x} (${ends.join(' / ')})`);
      if (backing.some((p) => p.ops.length)) first(wrong.backs, 'spatele are gauri');
    }
    /* polita fixa nu se muta: placuta balamalei o ocoleste, cu cupa la aceeasi inaltime */
    for (const h of b.hardware.filter((x) => x.kind === 'HINGE_PLATE')) for (const s of shelves) {
      if (h.dir.endsWith('X') && h.position[0] >= s.min[0] - 2 && h.position[0] <= s.max[0] + 2 && h.position[1] + 30 > s.min[1] + 0.6 && h.position[1] - 30 < s.max[1] - 0.6) first(wrong.hinges, `placuta la ${h.position[1]}, polita ${s.min[1]}..${s.max[1]}`);
    }
    /* picioarele puse sunt cele din oferta */
    const sold = r.liniiFeronerie.filter((l) => l.role === 'LEG').reduce((s, l) => s + l.buc, 0), placed = b.hardware.filter((h) => h.kind === 'LEG').length;
    if (sold && placed && a.shape === 'standard' && placed !== sold && !has('LEG_NO_ROOM')) first(wrong.legs, `${placed} din ${sold}`);
  }
  if (process.env.PROD_DEBUG) {
    console.log(label, n, joints);
    for (const [k, l] of [...codes].sort((x, y) => y[1].length - x[1].length)) console.log(`   ${k} ${l.length} — ${l.slice(0, Number(process.env.PROD_DEBUG)).join('\n        ')}`);
  }
  const few = (list: string[]) => list.slice(0, 8);
  it('nicio eroare (deci orice sertar se deschide), iar imbinarile gaurite sunt cele numarate in oferta', () => {
    expect(n).toBeGreaterThan(1000);
    expect(few(wrong.errors)).toEqual([]);
    expect(few(wrong.differ)).toEqual([]);
  });
  it('ce se gaureste e ce se cumpara: pe fiecare fel de prindere', () => {
    expect([few(wrong.kinds), few(wrong.list)]).toEqual([[], []]);
    const used = Object.keys(total).filter((k) => total[k] > 0).sort();
    expect(used).toEqual(label === 'niciunul' ? ['CONFIRMAT', 'ECCENTRIC'] : label === 'cutii pe bile' ? ['CONFIRMAT', 'ECCENTRIC', 'RAFIX', 'SEEN'] : ['CONFIRMAT', 'DOWEL', 'ECCENTRIC', 'RAFIX', 'SEEN']);
  });
  it('la fel pe zone: nici politele de pe cealalta fata a despartitorului nu despart pretul de program', () => {
    const cat = catalogs[Object.keys(catalogs)[0]], res = resolved[Object.keys(catalogs)[0]], k = res.rules.construction as ConstructionRules, rules = resolveProductionRules(section, { construction: k }), list: string[] = [];
    let zoned = 0;
    for (const tip of ['corp_baza', 'dulap', 'buc_baza', 'liv_biblioteca']) for (const [name, columns] of Object.entries(ZONES)) for (const latime of [1200, 1800]) for (const extra of [{}, { lateralaVazutaSt: true, vazutaCa: 'laterala' }, { spateVazut: true }]) {
      const input = { ...corpDin(tipuri, tip, { latime, inaltime: tip === 'buc_baza' ? 750 : 2000, adancime: 530, usi: 0, sertare: 0, polite: 0, optiuni: { tipSertar: 'bile', ...extra } }, cat), zones: { columns } } as AnyRec;
      const r = v2.calculeazaCorp(clona(input), clona(cat), { azi: AZI, resolved: res }) as unknown as EngineResult & AnyRec, b = buildCabinet(r, cabinetExtras(input), rules, 3, { hingesFor }, k), paid = r.constructie!.prinderi!;
      zoned++;
      const bad = [...KINDS.filter(([kind, placed]) => madeOf(b, placed) !== paid[kind]).map(([kind, placed]) => `${kind}: ${paid[kind]} platite, ${madeOf(b, placed)} gaurite`),
        ...LISTED.filter(([role, kind]) => billedOf(r, role) !== paid[kind]).map(([role, kind]) => `${role}: ${billedOf(r, role)} pe lista, ${paid[kind]} prinderi`), ...b.issues.filter((i) => i.severity === 'ERROR').map((i) => i.code)];
      if (bad.length) list.push(`${tip}, ${name}, ${latime} ${JSON.stringify(extra)}: ${bad.join('; ')}`);
    }
    expect([few(list), zoned]).toEqual([[], 168]);
  });
  it('locul: cotele firmei, nimic pe fetele vazute, picioarele platite', () => {
    if (section.joinery?.grid !== 'SNAP32') expect(joints).toBeGreaterThan(5000);
    expect([few(wrong.place), few(wrong.pierced), few(wrong.legs)]).toEqual([[], [], []]);
    if (label === 'corpul cere laterala la vedere') expect(seenSides).toBeGreaterThan(1900);
    if (label === 'corpul cere masca') expect([seenSides, covered > 1900]).toEqual([0, true]);
  });
  it('politele fixe tin spatele in doua bucati si muta balamaua, nu invers', () => {
    expect([backs, fixed].map((x) => x > 60)).toEqual([true, true]);
    expect([few(wrong.backs), few(wrong.hinges)]).toEqual([[], []]);
  });
  it('glisierele: gauri doar pentru cea aleasa, fara avertizarile cutiei cu bile', () => { expect(few(wrong.runners)).toEqual([]); });
});
