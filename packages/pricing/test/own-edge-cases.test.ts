/* Cazuri rare, gasite cand prin program au trecut regulile a douazeci de firme inventate (docs/23 §11): sertarul sub cuptor pe glisiere cu
   bile, corpul inalt plin cu sertare, comoda joasa fara raspunsuri, cutia mai lunga decat corpul, gaura de glisiera ocupata, raspunsuri
   care nu pot merge impreuna. */
import { describe, expect, it } from 'vitest';
import { layoutFromResult, priceCabinetV2 } from '../src/index';
import { WALL_CABINET_MOUNT_MM, cabinetExtras, type EngineResult } from '../src/production/engine-result';
import { boxOf, type Box3 } from '../src/production/geometry';
import { undermountBox } from '../src/production/hardware';
import { applyJoinery } from '../src/production/joinery';
import { buildCabinet, productionResult, type CabinetBuild } from '../src/production/model';
import {
  camDepthFor, cupDepthFor, PRODUCTION_INPUT_LIMITS, PRODUCTION_RULE_LIMITS, resolveProductionRules, START_PRODUCTION_RULES, SUGGESTED_PRODUCTION_RULES, type ProductionRulesInput,
} from '../src/production/rules';
import type { BoardKind, HoleOp, PlacedBoard } from '../src/production/types';
import { cutSizeNotes } from '../src/production/export/cut-files';
import { blockedParts } from '../src/production/validate';
import { CONSTRUCTION_LIMITS, resolveConstruction, wallMountMm, type ConstructionRules } from '../src/v2/construction';
import { ownCabinet } from '../src/v2/own-cabinet';
import { AZI, clona } from './harness.mjs';
import { catalog, ownResolved } from './own-construction';
import { corp } from './production-fixtures';

type AnyRec = Record<string, any>;
const ANSWERED = SUGGESTED_PRODUCTION_RULES as AnyRec, K = resolveConstruction();
const BALL = { runners: { ball: 'BALL_45' }, joinery: { boxJoint: 'MINIFIX' }, construction: { drawers: { box: 'BALL' } } };
const hingesFor = (height: number): number => (height <= 900 ? 2 : height <= 1600 ? 3 : height <= 2000 ? 4 : height <= 2400 ? 5 : 6);
interface Body extends CabinetBuild { r: AnyRec }
/* `section` = raspunsurile firmei; null = corpul fara regulile ei */
function body(c: AnyRec, section: AnyRec | null = {}, room = 'bucatarie', cat: AnyRec = catalog): Body {
  const resolved = section ? ownResolved(section, cat) : undefined, k = resolved?.rules.construction as ConstructionRules | undefined;
  const r = priceCabinetV2(c as never, clona(cat) as never, { today: AZI, ...(resolved ? { resolved } : {}), roomType: room } as never) as unknown as EngineResult;
  return { ...buildCabinet(r, cabinetExtras(c), resolveProductionRules((section ?? {}) as ProductionRulesInput, { construction: k }), 2.5, { hingesFor }, k), r: r as unknown as AnyRec };
}
const project = (c: AnyRec | AnyRec[], section: AnyRec, room = 'bucatarie') => productionResult({ camere: [{ id: 'cam', nume: 'Camera', tip: room }], corpuri: [c].flat().map((x, i) => ({ ...x, id: `k${i + 1}`, cameraId: 'cam' })), extra: [], ajustari: {} }, clona(catalog) as AnyRec, { azi: AZI, resolved: ownResolved(section) }, section as ProductionRulesInput).model;
const boards = (b: Body, ...kinds: BoardKind[]) => b.assembly.boards.filter((x) => kinds.includes(x.kind));
const holes = (x: PlacedBoard, ...purposes: string[]): HoleOp[] => x.ops.filter((o): o is HoleOp => o.kind === 'HOLE' && (!purposes.length || purposes.includes(o.purpose)));
const place = (b: Body, x: PlacedBoard): Box3 => { const p = boxOf(x), dy = b.assembly.plinth; return { min: [p.min[0], p.min[1] - dy, p.min[2]], max: [p.max[0], p.max[1] - dy, p.max[2]] }; };
const upright = (b: Body, ...kinds: BoardKind[]): number[][] => boards(b, ...kinds).map((x) => [place(b, x).min[1], place(b, x).max[1]]).sort((p, q) => p[0] - q[0]);
const issue = (b: Pick<Body, 'issues'>, code: string) => b.issues.filter((i) => i.code === code);
const rows = (b: Body, name: RegExp): AnyRec[] => b.r.panouri.filter((p: AnyRec) => name.test(p.nume));
const said = (b: Body, text: RegExp): string[] => b.r.avertizari.filter((w: string) => text.test(w));

describe('excentricele placii de sus, cu o polita mobila chiar sub ea', () => {
  /* peste cele doua sertare raman 72 mm: polita sta la 27 sub placa de sus, chiar peste excentricele ei */
  const TV = (latime: number) => corp('liv_comoda_tv', { latime, inaltime: 490 });
  it('polita mobila se pune dupa ce sunt stranse, deci nu le opreste: placa de sus are toate gaurile', () => {
    for (const latime of [850, 2000]) {
      const b = body(TV(latime), {}, 'living');
      expect([latime, boards(b, 'TOP').map((x) => holes(x).length), issue(b, 'JOINT_NO_ROOM')]).toEqual([latime, [4], []]);
      expect(b.hardware.filter((h) => h.kind === 'CAM' && h.drawer === undefined)).toHaveLength(4);
      expect(issue(b, 'CONNECTORS_DIFFER')).toEqual([]);
    }
  });
  it('cand chiar nu au loc, se spune o data, cu numarul lor; unul singur, ca pana acum', () => {
    const b = body(TV(850), {}, 'living'), rules = resolveProductionRules({}, { construction: K });
    /* aceeasi polita, dar prinsa in laterale: sta deja acolo cand se strang excentricele */
    const again = (kind: BoardKind) => applyJoinery({ ...b.assembly, boards: b.assembly.boards.map((x) => ({ ...x, ops: [], kind: x.kind === 'SHELF' ? kind : x.kind })) }, rules, b.r as never).issues.filter((i) => i.code === 'JOINT_NO_ROOM');
    expect(again('SHELF')).toEqual([]);
    const [lost, ...more] = again('FIXED_SHELF').filter((i) => i.params?.b === 'Capac (sus)');
    expect([more, lost.params]).toEqual([[], { a: 'Laterală', b: 'Capac (sus)', reason: 'SEVERAL', n: 4 }]);
    expect(lost.message).toBe('Conectori fără loc între „Laterală” și „Capac (sus)”: 4. Faceți-i pe loc.');
  });
});

describe('corpul inalt plin cu sertare', () => {
  const TALL = ['dulap', 'dor_dulap', 'hol_dulap', 'buc_coloana', 'buc_coloana_sertar', 'bai_coloana'];
  it('nu primeste polita fixa: nici in pret, nici in program, iar sertarele se deschid', () => {
    const b = body(corp('dulap', { usi: 0, sertare: 3 }), {}, 'dormitor');
    expect([rows(b, /^Poliță fixă/), boards(b, 'FIXED_SHELF'), boards(b, 'SIDE').map((x) => holes(x, 'CONFIRMAT_FACE', 'CONFIRMAT_EDGE').length)]).toEqual([[], [], [6, 6]]);
    /* polita ceruta de om ramane pe lista, cu avertizarea ca nu are loc; ea nu opreste sertarele */
    expect([rows(b, /^Poliță/).length, issue(b, 'SHELVES_NO_ROOM').length, issue(b, 'DRAWER_BLOCKED')]).toEqual([1, 1, []]);
    expect(issue(b, 'CONNECTORS_DIFFER')).toEqual([]);
  });
  it('la orice tip inalt, cu orice numar de usi si sertare: nicio polita fixa prin cutia unui sertar sau prin nisa aparatului', () => {
    const wrong: string[] = [];
    let fixed = 0;
    for (const tip of [...TALL, 'buc_coloana_frigider']) for (const inaltime of [1600, 2200, 2500]) for (const usi of [0, 2]) for (const sertare of [0, 1, 2, 3, 5, 6]) {
      if (tip === 'buc_coloana_frigider' && inaltime < 1900) continue;   // nisa de 1780 nu incape in corp: oferta o spune
      const b = body(corp(tip, { inaltime, usi, sertare, polite: 3 })), n = b.assembly.niche;
      const taken: Box3[] = [...boards(b, 'BOX_SIDE').map((x) => place(b, x)), ...(n ? [{ min: [-1e4, n.y0, -1e4], max: [1e4, n.y1, 1e4] } as Box3] : [])];
      const own = boards(b, 'FIXED_SHELF').filter((x) => !/nișă/.test(x.name)), through = own.map((x) => place(b, x)).filter((s) => taken.some((x) => ([0, 1, 2] as const).every((i) => Math.min(s.max[i], x.max[i]) - Math.max(s.min[i], x.min[i]) > 0.6)));
      /* despartitorul scurt si nisa lipita de placa de sus isi spun singure lipsa (SHORT_DIVIDER, NICHE_AT_TOP) */
      const paid = issue(b, 'CONNECTORS_DIFFER').length && !issue(b, 'SHORT_DIVIDER').length && !issue(b, 'NICHE_AT_TOP').length;
      if (through.length || paid) wrong.push(`${tip} ${inaltime} usi ${usi} sertare ${sertare}`);
      fixed += own.length;
    }
    expect(wrong).toEqual([]);
    expect(fixed).toBeGreaterThan(0);
  });
  it('coloana de frigider cu sertare deasupra: politele care nu mai au loc nu se gauresc in dreptul frigiderului', () => {
    for (const polite of [1, 2, 3]) {
      const b = body({ ...(ownCabinet(corp('buc_coloana_frigider') as never, 'buc_coloana_frigider', K) as AnyRec), usi: 0, sertare: 2, polite });
      /* fundul, placa de sus si polita de deasupra frigiderului: cate trei gauri; nimic altceva */
      expect([polite, boards(b, 'SIDE').map((x) => holes(x).length), boards(b, 'FIXED_SHELF').length, issue(b, 'SHELVES_NO_ROOM').length]).toEqual([polite, [9, 9], 1, 1]);
      expect(rows(b, /^Poliță( |$)/).filter((p) => !/fixă/.test(p.nume)).reduce((s, p) => s + p.buc, 0)).toBe(polite);
    }
  });
  it('peste sertarele cu inaltimile cerute, care nu umplu corpul, polita fixa ramane', () => {
    const fronts = [200, 200, 200].map((heightMm, index) => ({ kind: 'DRAWER_FRONT', index, heightMm }));
    const b = body(corp('dulap', { latime: 900, usi: 0, sertare: 3, polite: 2, fronts }), {}, 'dormitor');
    expect([upright(b, 'DRAWER_FRONT').at(-1)?.[1], boards(b, 'FIXED_SHELF').length, issue(b, 'DRAWER_BLOCKED')]).toEqual([607.5, 1, []]);
  });
});

describe('cutia de sertar din placa, pe glisiere cu bile', () => {
  const OVEN = (over: AnyRec = {}) => ({ ...(ownCabinet(corp('buc_corp_cuptor') as never, 'buc_corp_cuptor', K) as AnyRec), ...over });
  /* cat ramane liber peste si sub fiecare cutie, pana la placa sau pana la marginea locului ei */
  const inside = (b: Body): boolean => b.assembly.drawers.every((d) => boards(b, 'BOX_SIDE').filter((x) => x.drawer === d.index).every((x) => {
    const p = place(b, x), flat = boards(b, 'BOTTOM', 'TOP', 'RAIL', 'FIXED_SHELF').map((s) => place(b, s)).filter((s) => Math.min(s.max[0], p.max[0]) - Math.max(s.min[0], p.min[0]) > 1);
    return p.min[1] >= d.y0 && p.max[1] <= d.y1 && flat.every((s) => p.max[1] <= s.min[1] || p.min[1] >= s.max[1]);
  }));
  it('sub cuptor: 98 in cei 106 liberi, nu 150; are gaurile glisierei si imbinarile platite', () => {
    const b = body(OVEN(), BALL);
    expect(rows(b, /cutie sertar$/).map((p) => [p.nume, p.l2, p.buc])).toEqual([['Laterală cutie sertar', 98, 2], ['Față/spate cutie sertar', 98, 2]]);
    expect([upright(b, 'BOTTOM')[0][1], upright(b, 'BOX_SIDE'), upright(b, 'FIXED_SHELF')[0][0]]).toEqual([18, [[22, 120], [22, 120]], 124]);
    expect([issue(b, 'DRAWER_BLOCKED'), issue(b, 'DRAWER_BOX_TIGHT'), said(b, /sertar/i)]).toEqual([[], [], []]);
    expect(boards(b, 'BOX_SIDE').map((x) => holes(x, 'CAM').length)).toEqual([4, 4]);
    expect([b.r.constructie.prinderi.ECCENTRIC, b.hardware.filter((h) => h.kind === 'CAM').length]).toEqual([8, 8]);
    expect(boards(b, 'SIDE').map((x) => holes(x, 'RUNNER').length)).toEqual([3, 3]);
    /* si in desen sta intre fund si polita */
    const drawn = layoutFromResult(b.r as never).panels.filter((p) => /^Laterală cutie/.test(p.name)).map((p) => [p.y - p.h / 2 - 120, p.y + p.h / 2 - 120]);
    expect(drawn.length).toBe(2);
    for (const [low, high] of drawn) { expect(low).toBeGreaterThanOrEqual(0); expect(high).toBeLessThanOrEqual(124); }
  });
  it('cand sub cuptor nu ramane nimic folositor: fara placi, ca la glisierele ascunse, si se spune de ce', () => {
    const b = body(OVEN({ inaltime: 720 }), BALL), all = project(OVEN({ inaltime: 720 }), BALL);
    expect([boards(b, 'BOX_SIDE', 'BOX_FRONT', 'BOX_BACK', 'BOX_BOTTOM').length, rows(b, /cutie|PFL/).length]).toEqual([0, 0]);
    expect(said(b, /sertar/i)).toEqual(['Sertarul de sub cuptor are doar 68 mm loc pentru cutie, iar cutia pe glisiere cu bile cere minim 90 mm — plăcile cutiei NU au fost incluse în preț; glisiera din preț e cea obișnuită și trebuie înlocuită.']);
    expect(issue(b, 'RUNNER_CODE_MISSING').map((i) => [i.params, i.message])).toEqual([[{ reason: 'UNDER_OVEN_NO_BOX', length: 450, width: 600, room: 68, least: 90 },
      'Sertarul de sub cuptor are doar 68 mm loc pentru cutie, iar cutia din placă cere 90 mm: plăcile ei nu sunt în lista de debitare. Cereți furnizorului glisiera pentru sub cuptor și faceți cutia după fișa ei.']]);
    expect(all.cabinets[0].boxKind).toBe('BALL');
  });
  it('fiecare cutie intra in locul ei, pe orice inaltime si numar de sertare, pe coloane si pe zone; pretul are aceleasi placi', () => {
    const wrong: string[] = [], seen = new Set<number>();
    const check = (label: string, b: Body) => {
      const cut = rows(b, /^Laterală cutie/).flatMap((p) => Array.from({ length: p.buc }, () => p.l2)).sort(), made = boards(b, 'BOX_SIDE').map((x) => x.width).sort();
      if (!inside(b) || issue(b, 'DRAWER_BLOCKED').length || issue(b, 'DRAWER_BOX_TIGHT').length || JSON.stringify(cut) !== JSON.stringify(made) || issue(b, 'CONNECTORS_DIFFER').length) wrong.push(label);
      for (const h of made) seen.add(h);
      expect([label, made.length]).toEqual([label, 2 * b.assembly.drawers.length]);
    };
    for (const inaltime of [600, 720, 750, 820, 1000]) for (const sertare of [1, 2, 3, 4, 5, 6]) if (inaltime / sertare >= 134) {
      check(`comoda ${inaltime}/${sertare}`, body(corp('dor_comoda', { latime: 800, inaltime, adancime: 500, sertare }), BALL, 'dormitor'));
      check(`doua coloane ${inaltime}/${2 * sertare}`, body(corp('dor_comoda', { latime: 1200, inaltime, adancime: 500, sertare: 2 * sertare }), BALL, 'dormitor'));
    }
    for (const n of [1, 2, 3, 4]) check(`zone ${n}`, body(corp('corp_baza', { latime: 1200, inaltime: 2000, adancime: 530, usi: 0, sertare: 0, polite: 0,
      zones: { columns: [{ cells: [{ type: 'OPEN', heightMm: 600 }, { type: 'DRAWERS', count: n, heightMm: 560 }, { type: 'OPEN' }] }, { cells: [{ type: 'OPEN' }, { type: 'DRAWERS', count: 2, heightMm: 400 }] }] } }), BALL));
    expect(wrong).toEqual([]);
    /* cota din regulile de pret ramane acolo unde are loc */
    expect([Math.max(...seen), Math.min(...seen) < 130, Math.min(...seen) >= 90]).toEqual([150, true, true]);
  });
  it('un singur sertar prea jos: nu se cere „mai putine”; cutia nu creste peste cota scrisa de firma', () => {
    const low = body(corp('buc_corp_cuptor', { latime: 600, inaltime: 750, adancime: 530, usi: 2, sertare: 1, optiuni: { nisa: 300, tipSertar: 'bile' } }), { ...BALL, construction: { ...BALL.construction, sizes: {} } });
    expect(said(low, /reduceți numărul de sertare/)).toEqual([]);
    const one = body(corp('corp_sertare', { latime: 600, inaltime: 120, adancime: 500, sertare: 1 }), BALL);
    expect(said(one, /^Sertar/).map((w) => w.replace(/ —.*/, ''))).toEqual(['Sertar prea jos (120 mm, minim 134 mm pentru cutia pe glisiere cu bile)']);
    expect(said(one, /numărul de sertare/)).toEqual([]);
    const many = body(corp('corp_sertare', { latime: 600, inaltime: 600, adancime: 500, sertare: 6 }), BALL);
    expect(said(many, /^Sertare prea joase/).map((w) => w.replace(/ —.*/, ''))).toEqual(['Sertare prea joase (100 mm fiecare, minim 134 mm pentru cutia pe glisiere cu bile)']);
  });
  it('fara regulile firmei: aceeasi cutie de 150 si aceleasi cuvinte', () => {
    const b = body(OVEN({ sertare: 1 }), null);
    expect(rows(b, /cutie sertar$/).map((p) => [p.l2, p.buc, 'sertare' in p])).toEqual([[150, 2, false], [150, 2, false]]);
    expect(said(body(corp('corp_sertare', { latime: 600, inaltime: 120, adancime: 500, sertare: 1 }), null), /^Sertar/)[0]).toMatch(/^Sertare prea joase \(120 mm fiecare, minim 165 mm pentru cutie PAL de 150 mm\) — reduceți numărul de sertare/);
  });
});

describe('feroneria isi vede vecinii', () => {
  it('placuta balamalei ocoleste polita mobila si cand polita e taiata cu joc', () => {
    const at = (sideMm: number) => {
      const b = body(corp('dor_dulap', { latime: 1000, inaltime: 2320, adancime: 580, usi: 2, polite: 5 }), { ...ANSWERED, construction: { shelves: { sideMm } } }, 'dormitor');
      return { plates: [...new Set(b.hardware.filter((h) => h.kind === 'HINGE_PLATE').map((h) => Math.round(h.position[1] - b.assembly.plinth)))].sort((p, q) => p - q), shelves: upright(b, 'SHELF') };
    };
    const tight = at(0), loose = at(2);
    expect(loose.plates).toEqual(tight.plates);
    expect(loose.plates.filter((y) => loose.shelves.some(([from, to]) => y > from - 9 && y < to + 9))).toEqual([]);
  });
  it('boltul de excentric are lungimea ceruta de distanta firmei, pe corp si pe cutia de sertar', () => {
    const bolts = (section: AnyRec, type: string) => [...new Set(body(corp(type, { latime: 600, inaltime: 750, adancime: 530, ...(type === 'dor_comoda' ? { sertare: 3 } : {}) }), { ...ANSWERED, ...section }).hardware.filter((h) => h.kind === 'CAM_BOLT').map((h) => h.size))];
    const box = (boxCamDistanceMm?: number) => ({ joinery: { ...ANSWERED.joinery, ...(boxCamDistanceMm ? { boxCamDistanceMm } : {}) } });
    expect([bolts(box(), 'dor_comoda'), bolts(box(24), 'dor_comoda')]).toEqual([[34], [24]]);
    const cams = (camDistanceMm: number) => ({ joinery: { ...ANSWERED.joinery, camDistanceMm }, construction: { joints: { screw: 'CAM' } } });
    expect([bolts(cams(24), 'buc_baza'), bolts(cams(34), 'buc_baza')]).toEqual([[24], [34]]);
  });
  it('glisiera fara cutie, sub cuptor, sta pe laterale: primul pas de montaj le numeste', () => {
    const b = body({ ...(ownCabinet(corp('buc_corp_cuptor') as never, 'buc_corp_cuptor', K) as AnyRec) }, {}), runners = b.hardware.filter((h) => h.kind === 'RUNNER');
    expect(runners).toHaveLength(2);
    expect(runners.map((h) => b.assembly.boards.find((x) => x.key === h.boardKey)?.kind)).toEqual(['SIDE', 'SIDE']);
  });
});

describe('avertizarile spun cauza', () => {
  it('picioarele scrise de firma mai in fata decat plinta: se dau unde pot si se spune unde, si la lateralele care stau pe fund', () => {
    const at = (section: AnyRec) => {
      const b = body(corp('buc_baza', { latime: 600, inaltime: 750, adancime: 530 }), { ...ANSWERED, ...section });
      const rows = [...new Set(boards(b, 'BOTTOM').flatMap((x) => holes(x, 'LEG').map((o) => o.q)))].sort((p, q) => p - q);
      return [(rows[0] + rows[1]) / 2, issue(b, 'LEG_MOVED').map((i) => i.params?.front)];
    };
    const legs = (frontMm: number) => ({ legs: { ...ANSWERED.legs, frontMm } });
    expect(at(legs(128))).toEqual([128, []]);
    expect(at(legs(100))).toEqual([128, [128]]);
    expect(at({ ...legs(100), construction: { carcass: { bottom: 'BETWEEN_SIDES' } } })[1]).toEqual([128]);
  });
  it('cutia mai lunga decat corpul: de marit e adancimea, nu de coborat cutia', () => {
    const c = corp('dor_comoda', { latime: 600, inaltime: 750, adancime: 250 }), b = body(c, {}, 'dormitor'), found = issue(b, 'DRAWER_BLOCKED');
    expect(found.length).toBeGreaterThan(0);
    for (const i of found) expect([i.severity, i.params, i.message]).toEqual(['ERROR', { reason: 'DEEP', box: 270, body: 250, need: 288 },
      'Cutia sertarului are 270 mm lungime, iar corpul 250 mm adâncime: măriți adâncimea la cel puțin 288 mm sau alegeți o glisieră mai scurtă. Până atunci piesa nu are program.']);
    expect(b.r.avertizari.some((w: string) => /măriți adâncimea la minim 288 mm/.test(w))).toBe(true);
    /* la cota ceruta, sertarul intra */
    expect(issue(body({ ...c, adancime: 288 }, {}, 'dormitor'), 'DRAWER_BLOCKED')).toEqual([]);
    const list = body(corp('buc_sertare', { latime: 600, adancime: 400, optiuni: { tipSertar: 'bile' } }), { construction: { drawers: { lengthsMm: [550, 500, 450] } } });
    expect(new Set(issue(list, 'DRAWER_BLOCKED').map((i) => JSON.stringify(i.params)))).toEqual(new Set([JSON.stringify({ reason: 'DEEP', box: 450, body: 400, need: 468 })]));
    /* placile ei nu primesc fisiere; restul corpului, da */
    const model = project(c, {}, 'dormitor'), stopped = blockedParts(model);
    expect(new Set(model.parts.filter((p) => stopped.has(p.id)).map((p) => p.kind))).toEqual(new Set(['BOX_SIDE', 'BOX_BOTTOM', 'BOX_BACK']));
  });
  it('la cutia pe bile fata si spatele stau in afara lateralelor: pe toate placile e lungimea cutiei intregi, cea cu care chiar intra', () => {
    const chest = (adancime: number) => project(corp('dor_comoda', { latime: 700, inaltime: 750, adancime }), BALL, 'dormitor');
    const sizes = (m: ReturnType<typeof project>) => { const kind = new Map(m.parts.map((p) => [p.id, p.kind])); return [...new Set(m.issues.filter((i) => i.code === 'DRAWER_BLOCKED').map((i) => `${kind.get(i.partId!)} ${i.params?.box}/${i.params?.body}/${i.params?.need}`))].sort(); };
    expect([250, 270].map((d) => sizes(chest(d)))).toEqual([250, 270].map((d) => ['BOX_BACK', 'BOX_BOTTOM', 'BOX_SIDE'].map((kind) => `${kind} 286/${d}/286`)));
    expect(sizes(chest(286))).toEqual([]);
  });
  it('gaura de glisiera care lipseste: care e si ce sta in locul ei', () => {
    const c = corp('buc_sertare', { latime: 600, optiuni: { tipSertar: 'bile' } }), CAMS = { system: 'ECCENTRIC', grid: 'SNAP32', frontMm: 37, rearMm: 20, dowels: 'RAILS' };
    const b = body(c, { joinery: CAMS, runners: { ball: 'MATRIX_UM_A30' } });
    expect(issue(b, 'RUNNER_NO_ROOM').map((i) => [i.params, i.message])).toEqual([[{ drawer: 1, reason: 'CAM', at: 37 },
      'Glisiera sertarului 1 rămâne fără gaura de la 37 mm: acolo e excentricul. Prindeți-o în celelalte găuri sau mutați prima îmbinare mai în spate.']]);
    /* cu primul excentric la 50 nu lipseste nimic */
    expect(issue(body(c, { joinery: { ...CAMS, frontMm: 50 }, runners: { ball: 'MATRIX_UM_A30' } }), 'RUNNER_NO_ROOM')).toEqual([]);
    /* fara regulile firmei ramane fraza dinainte */
    const old = body({ ...c, sertare: 6 }, null);
    for (const i of issue(old, 'RUNNER_NO_ROOM')) expect(Object.keys(i.params ?? {})).toEqual(['drawer']);
  });
  it('TANDEM 560H pe cutia firmei: un singur motiv, iar cutia care trebuie refacuta nu are nicio gaura', () => {
    const c = corp('buc_sertare', { latime: 600, optiuni: { tipSertar: 'bile' } });
    for (const boxJoint of ['NONE', 'MINIFIX', 'DOWEL']) {
      const b = body(c, { runners: { ball: 'TANDEM_560H' }, joinery: { boxJoint } });
      expect([boxJoint, b.issues.map((i) => i.code).filter((x) => /^RUNNER|JOINT_SIZE/.test(x))]).toEqual([boxJoint, ['RUNNER_OTHER_BOX']]);
      expect([b.assembly.boards.flatMap((x) => holes(x, 'RUNNER')), boards(b, 'BOX_SIDE', 'BOX_FRONT', 'BOX_BACK', 'BOX_BOTTOM').flatMap((x) => x.ops)]).toEqual([[], []]);
    }
    /* pe cutia cu bile (glisiera se poate monta si acolo) si „dupa sablon” nu se schimba nimic */
    expect(issue(body(c, { runners: { ball: 'TEMPLATE' } }), 'RUNNER_TEMPLATE')).toHaveLength(1);
    expect(issue(body(c, { runners: { ball: 'TANDEM_560H' }, construction: { drawers: { box: 'BALL' } } }), 'RUNNER_OTHER_BOX')).toEqual([]);
  });
  it('laterale mai groase decat primeste glisiera: cutia se face din alta placa, deci nu se gaureste cea din lista', () => {
    const c = corp('buc_sertare', { latime: 600, optiuni: { tipSertar: 'bile' } });
    const made = (grosime: number) => { const cat = clona(catalog) as AnyRec; for (const x of cat.pal) x.grosime = grosime; return body(c, { runners: { ball: 'MATRIX_UM_A30' }, joinery: { boxJoint: 'MINIFIX' } }, 'bucatarie', cat); };
    const seen = (b: Body) => [boards(b, 'BOX_SIDE', 'BOX_FRONT', 'BOX_BACK', 'BOX_BOTTOM').filter((x) => x.ops.length).length > 0, ...['RUNNER_BOX_SIDES', 'DRAWER_BOX_JOINT_SIZE'].map((code) => issue(b, code).length)];
    expect([19, 22].map((t) => seen(made(t)))).toEqual([[true, 0, 0], [false, 1, 1]]);
    /* gaurile glisierei din laterala corpului raman: nu tin de grosimea cutiei */
    expect(boards(made(22), 'SIDE').every((x) => holes(x, 'RUNNER').length > 0)).toBe(true);
  });
});

describe('latimea cutiei pe glisiere ascunse, dupa grosimea placii', () => {
  /* intre lateralele cutiei raman golul - 42 la laterale de cel mult 17 mm si golul - 49 la cele de 18 si 19 (fisa glisierei) */
  const made = (grosime: number, drawers: AnyRec = {}) => {
    const cat = clona(catalog) as AnyRec;
    for (const x of cat.pal) x.grosime = grosime;
    return body(corp('buc_sertare', { latime: 600, optiuni: { tipSertar: 'bile' } }), { runners: { ball: 'MATRIX_UM_A30' }, joinery: { boxJoint: 'DOWEL' }, construction: { drawers } }, 'bucatarie', cat);
  };
  const inside = (b: Body) => [...new Set(boards(b, 'BOX_FRONT', 'BOX_BACK', 'BOX_BOTTOM').map((x) => x.length))], wide = (b: Body) => issue(b, 'RUNNER_BOX_WIDTH').map((i) => i.params);
  it('cat timp firma lasa pornirea, numarul vine din fisa glisierei, iar cutia sta la mijlocul golului', () => {
    const THICK = [16, 17, 18, 18.6, 19];
    expect(THICK.map((t) => inside(made(t)))).toEqual([[526], [524], [515], [513], [513]]);
    for (const t of THICK) {
      const b = made(t), slot = b.assembly.drawers[0], w = undermountBox(b.assembly.boards, slot, { runners: { ...START_PRODUCTION_RULES.runners, ball: 'MATRIX_UM_A30' } }, true)!;
      expect([t, w.box, wide(b)]).toEqual([t, w.need, []]);
      const [left, right] = ['LEFT', 'RIGHT'].map((side) => boxOf(boards(b, 'BOX_SIDE').find((x) => x.drawer === slot.index && x.position === side)!));
      expect(left.min[0]).toBeCloseTo(-right.max[0], 6);
      expect(right.min[0] - left.max[0]).toBeCloseTo(inside(b)[0], 6);
    }
  });
  it('la placa de 22 lateralele se fac din alta placa, iar fata, spatele si fundul au deja cota buna pentru ele', () => {
    const b = made(22);
    expect([inside(b), wide(b), issue(b, 'RUNNER_BOX_SIDES').map((i) => i.params)]).toEqual([[507], [], [{ max: 19, t: 22 }]]);
  });
  it('numarul scris de firma se pastreaza; daca nu se potriveste cu placa ei, se spune', () => {
    const typed = (t: number, playMm: number) => { const b = made(t, { playMm }); return [inside(b), wide(b)]; };
    expect(typed(16, 10)).toEqual([[526], []]);
    expect(typed(18, 10)).toEqual([[518], [{ need: 551, box: 554, t: 18 }]]);
    expect(typed(18, 12)).toEqual([[516], []]);
    expect(typed(18, 26)).toEqual([[502], [{ need: 551, box: 538, t: 18 }]]);
    expect(issue(made(18, { playMm: 10 }), 'RUNNER_BOX_WIDTH')[0].message).toBe('Glisiera aleasă cere o cutie de sertar lată de 551 mm la exterior, cu laterale de 18 mm, iar cea din ofertă are 554 mm — corectați cutia înainte de tăiere.');
    /* si in lista de debitare: fata, spatele si fundul stau intre laterale, deci cota lor e fara ele */
    const said = (playMm: number) => { const model = project(corp('buc_sertare', { latime: 600, optiuni: { tipSertar: 'bile' } }), { runners: { ball: 'MATRIX_UM_A30' }, joinery: { boxJoint: 'DOWEL' }, construction: { drawers: { playMm } } }), notes = cutSizeNotes(model); return [...new Set(model.parts.filter((p) => notes.has(p.id)).map((p) => `${p.kind} ${p.length}: ${notes.get(p.id)!.join()}`))]; };
    const cut = (length: number, tail = '') => ['BOX_FRONT', 'BOX_BACK', 'BOX_BOTTOM'].map((kind) => `${kind} ${length}: Se taie la 515 mm lungime finită, nu la cota din listă: așa cere glisiera${tail}`);
    expect(said(10)).toEqual(cut(518));
    expect(said(26)).toEqual(cut(502, '. E mai mare decât în plan: îi trebuie alt loc pe placă'));
    expect(said(13)).toEqual([]);
  });
});

describe('raspunsuri care nu pot merge', () => {
  it('gaura din cant cat cea de trecere: eurosurubul nu tine, deci corpul nu primeste fisiere pana se corecteaza', () => {
    const loose = (edge: number, extra: AnyRec = {}) => project(corp('buc_baza', { latime: 600 }), { joinery: { confirmatEdgeDiameterMm: edge, ...extra } });
    const model = loose(8), [i, ...more] = model.issues.filter((x) => x.code === 'CONFIRMAT_LOOSE');
    expect([more, i.severity, i.params, i.partId, blockedParts(model).size]).toEqual([[], 'ERROR', { edge: 8, face: 8 }, undefined, model.parts.length]);
    expect(loose(7).issues.filter((x) => x.code === 'CONFIRMAT_LOOSE')).toEqual([]);
    /* un corp prins numai cu excentrice nu are de-a face cu eurosurubul */
    expect(loose(8, { system: 'ECCENTRIC' }).issues.filter((x) => x.code === 'CONFIRMAT_LOOSE')).toEqual([]);
    /* fara regulile firmei programul ramane cum era */
    expect(issue(body(corp('buc_baza', { latime: 600 }), null), 'CONFIRMAT_LOOSE')).toEqual([]);
  });
  it('bucata de plinta: cel putin 1000; returul unui corp foarte adanc se imparte si isi are locul', () => {
    expect([CONSTRUCTION_LIMITS['plinth.maxPlainMm'], CONSTRUCTION_LIMITS['plinth.maxWoodMm'], resolveConstruction({ plinth: { maxPlainMm: 500 } }).plinth.maxPlainMm]).toEqual([[1000, 5600], [1000, 5600], 1000]);
    const c = corp('dor_dulap', { latime: 900, inaltime: 2200, adancime: 1100, optiuni: { lateralaVazutaSt: true, soclu: 'plinta' } });
    const b = body(c, { construction: { plinth: { maxPlainMm: 1000, maxWoodMm: 1000 } } }, 'dormitor'), back = boards(b, 'PLINTH').filter((x) => x.position === 'LEFT').map((x) => place(b, x)).sort((p, q) => q.max[2] - p.max[2]);
    expect([b.assembly.support, issue(b, 'UNKNOWN_PIECE'), back.length]).toEqual(['FULL', [], 2]);
    expect(back[1].max[2]).toBe(back[0].min[2]);
    const drawn = layoutFromResult(b.r as never).panels.filter((p) => /^Retur plintă/.test(p.name)).sort((p, q) => q.z - p.z);
    expect(drawn[0].z - drawn[0].d / 2).toBeCloseTo(drawn[1].z + drawn[1].d / 2, 6);
  });
  it('traversele nu se suprapun: cel mult jumatate din adancime, si se spune', () => {
    const wide = { construction: { carcass: { railWidthMm: 200 } } }, b = body(corp('buc_baza', { latime: 600, adancime: 320 }), wide);
    const [front, back] = ['FRONT', 'BACK'].map((position) => place(b, boards(b, 'RAIL').find((x) => x.position === position)!));
    expect([rows(b, /^Traversă/).map((p) => p.l2), front.min[2], back.max[2], issue(b, 'BOARDS_OVERLAP')]).toEqual([[160, 160], 0, 0, []]);
    expect(said(b, /^Traversele/)).toEqual(['Traversele de sub blat au 160 mm, nu 200 mm: într-un corp adânc de 320 mm, două mai late s-ar suprapune.']);
    const deep = body(corp('buc_baza', { latime: 600, adancime: 530 }), wide);
    expect([rows(deep, /^Traversă/).map((p) => p.l2), said(deep, /^Traversele/)]).toEqual([[200, 200], []]);
    expect(rows(body(corp('buc_baza', { latime: 600, adancime: 180 }), null), /^Traversă/).map((p) => p.l2)).toEqual([100, 100]);
  });
});

describe('adancimile care tin de placa', () => {
  it('ce alege singur programul, la orice placa de la 16 la 25, se poate si scrie', () => {
    const auto = resolveProductionRules({}, { construction: K }), outside: string[] = [];
    const within = (path: string, value: number) => { const [lo, hi] = PRODUCTION_INPUT_LIMITS[path]; return value >= lo && value <= hi; };
    for (let t = 16; t <= 25; t += 0.5) for (const [path, value] of [['joinery.camDepthMm', camDepthFor(auto, t)], ['hinges.cupDepthMm', cupDepthFor(auto, t)]] as const) if (!within(path, value)) outside.push(`${path} ${t}: ${value}`);
    for (const rules of [START_PRODUCTION_RULES, resolveProductionRules(ANSWERED, { construction: K })] as unknown as AnyRec[]) for (const path of Object.keys(PRODUCTION_INPUT_LIMITS)) {
      const [group, key] = path.split('.'), value = rules[group]?.[key];
      if (typeof value === 'number' && !within(path, value)) outside.push(`${path}: ${value}`);
    }
    expect(outside).toEqual([]);
    expect([camDepthFor(auto, 25), PRODUCTION_INPUT_LIMITS['joinery.camDepthMm'], PRODUCTION_RULE_LIMITS['joinery.camDepthMm']]).toEqual([17.5, [9.5, 20], [6, 25]]);
  });
  it('o adancime care nu incape in placa se da cat se poate si se spune, o data pe proiect', () => {
    const chest = corp('dor_comoda', { latime: 800, inaltime: 820, adancime: 450, sertare: 2 }), cams = (camDepthMm: number | null): AnyRec => ({ joinery: { system: 'ECCENTRIC', camDepthMm } });
    const deep = (camDepthMm: number | null) => body(chest, cams(camDepthMm), 'dormitor');
    expect(issue(deep(20), 'HOLE_DEPTH_CUT').map((i) => [i.severity, i.params, i.message])).toEqual([['INFO', { t: 18, hole: 'excentric', made: 16, asked: 20 }, 'În placa de 18 mm nu încape adâncimea cerută pentru excentric: gaura se dă de 16 mm, nu de 20 mm.']]);
    /* tine de regula si de placa, nu de un corp */
    expect(issue(project([chest, { ...chest, latime: 700 }, chest], cams(20), 'dormitor'), 'HOLE_DEPTH_CUT').map((i) => [i.cabinetId, i.partId, i.params?.made])).toEqual([[undefined, undefined, 16]]);
    for (const fine of [null, 13.5, 16]) expect(issue(deep(fine), 'HOLE_DEPTH_CUT')).toEqual([]);
    expect(issue(body(corp('dor_comoda', { latime: 800 }), null), 'HOLE_DEPTH_CUT')).toEqual([]);
  });
});

describe('corpul suspendat', () => {
  it('atarna la nivelul regulilor firmei si in programul de gaurire, nu doar in desen', () => {
    const c = corp('buc_suspendat', { latime: 600 });
    expect([body(c).assembly.mountMm, body(c, null).assembly.mountMm]).toEqual([wallMountMm(K), WALL_CABINET_MOUNT_MM]);
    expect(wallMountMm(K)).toBe(1558);
    expect(body(c, { construction: { sizes: { baseH: 720 } } }).assembly.mountMm).toBe(1528);
    /* cel inalt, din hol sau din baie, nu poate atarna mai sus decat ii da voie tavanul */
    expect(body(corp('buc_suspendat', { latime: 600, inaltime: 1660 })).assembly.mountMm).toBe(940);
  });
});
