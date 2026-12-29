/* Productie: regulile optionale ale firmei — randul din spate al politelor, picioarele, lucrul de mana. Fara ele raspunsul e cel
   de dinainte, octet cu octet; cu ele, fiecare cota se masoara in programul placii, de la muchia ei. O cota care nu se poate
   folosi se spune, cu locul adevarat, iar gaurile raman cele de azi sau se muta in cel mai apropiat loc liber. */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CABINET_TYPES } from '../src/index';
import { productionLabelsHtml } from '../src/production/export/documents';
import { boxOf } from '../src/production/geometry';
import { faceHoleWorld } from '../src/production/joinery';
import { productionResult } from '../src/production/model';
import { programsFor, type CncProgram, type TableEdge } from '../src/production/programs';
import { DEFAULT_PRODUCTION_RULES, OPTIONAL_PRODUCTION_RULES, PRODUCTION_RULE_LIMITS, resolveProductionRules, type ProductionRulesInput } from '../src/production/rules';
import type { EdgeId, HoleOp, HolePurpose, ProductionPart, ProductionResult } from '../src/production/types';
import { AZI, clona } from './harness.mjs';
import { corp, project, sampleOffer } from './production-fixtures';

type AnyRec = Record<string, any>;
const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'catalog.snapshot.json'), 'utf8')) as AnyRec;
const sample = (rules?: unknown) => productionResult(sampleOffer(), clona(catalog) as AnyRec, { azi: AZI }, rules as ProductionRulesInput);
const sha = (x: unknown) => createHash('sha1').update(JSON.stringify(x)).digest('hex').slice(0, 16);
const HAND = { countersinkMm: 11, backScrewStepMm: 120, wallFixFromMm: 1800, worktopFromBelow: true } as const;
const ALL_OLD: ProductionRulesInput = {
  joinery: { system: 'CONFIRMAT', dowels: 'ALL', boxJoint: 'DOWEL' }, shelves: { holes: 'ROWS' }, handles: { holes: 'BAR' }, rails: { holes: 'PINS32' }, legs: { holes: 'AXILO_PRESS' },
  files: { programSize: 'CUT', flipAxis: 'LONG' },
};

describe('regulile optionale: lipsa lor nu schimba nimic', () => {
  it('raspunsul proiectului de proba e cel de dinainte de ele, octet cu octet', () => {
    /* amprentele sunt ale motorului de dinainte de aceste reguli; se schimba doar cand se schimba cu voie gaurile, placile sau planul */
    const before = '4f46dc77cad31394';
    for (const none of [undefined, null, {}, { hand: {} }, { shelves: { rearMm: null }, legs: { frontMm: undefined, rearMm: null }, hand: { worktopFromBelow: false, countersinkMm: null } }]) expect(sha(sample(none)), JSON.stringify(none)).toBe(before);
    expect(sha(sample(ALL_OLD))).toBe('67d244e64dac2543');
  });
  it('nu apar in regulile intregi, nici ca loc gol; se scriu doar valorile bune, la limita', () => {
    expect(JSON.stringify(resolveProductionRules({}))).toBe(JSON.stringify(DEFAULT_PRODUCTION_RULES));
    const rules = (input: unknown) => resolveProductionRules(input as ProductionRulesInput) as unknown as Record<string, AnyRec>;
    for (const bad of ['x', Number.NaN, {}, [], null]) expect(JSON.stringify(rules({ shelves: { rearMm: bad }, legs: { sideMm: bad }, hand: { wallFixFromMm: bad, worktopFromBelow: bad } }))).toBe(JSON.stringify(DEFAULT_PRODUCTION_RULES));
    expect(rules({ hand: { worktopFromBelow: 'da', altceva: 3 } }).hand).toBeUndefined();
    expect(rules({ hand: HAND, shelves: { rearMm: 60 }, legs: { frontMm: 90 } })).toEqual({ ...DEFAULT_PRODUCTION_RULES, shelves: { ...DEFAULT_PRODUCTION_RULES.shelves, rearMm: 60 }, legs: { holes: 'NONE', frontMm: 90 }, hand: HAND });
    for (const path of OPTIONAL_PRODUCTION_RULES) {
      const [group, key] = path.split('.'), limits = PRODUCTION_RULE_LIMITS[path];
      expect((DEFAULT_PRODUCTION_RULES as unknown as Record<string, AnyRec>)[group]?.[key], path).toBeUndefined();
      if (limits) expect([rules({ [group]: { [key]: limits[0] - 5 } })[group][key], rules({ [group]: { [key]: limits[1] + 5 } })[group][key]], path).toEqual(limits);
    }
  });
});

describe('lucrul de mana e doar pe hartie', () => {
  it('tesirea, suruburile spatelui, peretele si blatul nu schimba nicio placa, gaura, amprenta sau eticheta', () => {
    for (const base of [{}, ALL_OLD]) {
      const { rules: r0, ...before } = sample(base), { rules: r1, ...after } = sample({ ...base, hand: HAND });
      expect(JSON.stringify(after)).toBe(JSON.stringify(before));
      expect(r1).toEqual({ ...r0, hand: HAND });
      const info = { projectNumber: 'OF-1', projectTitle: 'T', versionNo: 1, day: AZI, companyName: 'F', logoDataUri: null };
      expect(productionLabelsHtml({ ...after, rules: r1 }, info)).toBe(productionLabelsHtml({ ...before, rules: r0 }, info));
    }
  });
});

/* ------------------------------ cotele, in programul placii ------------------------------ */
/* distanta de la o muchie a piesei la gaura, cum o citeste omul de pe desen; la cotele de taiere lipseste cantul muchiei */
const fromEdge = (g: CncProgram, edge: EdgeId, x: number, y: number): number => {
  const side = (Object.keys(g.edges) as TableEdge[]).find((k) => g.edges[k] === edge) as TableEdge;
  return Math.round({ LEFT: x, RIGHT: g.lx - x, BOTTOM: y, TOP: g.ly - y }[side] * 100) / 100;
};
const FILES = (['FINISHED', 'CUT'] as const).flatMap((programSize) => (['SHORT', 'LONG'] as const).map((flipAxis) => ({ programSize, flipAxis })));
const measured = (part: ProductionPart, files: (typeof FILES)[number], purpose: HolePurpose, edge: EdgeId): number[] => {
  const band = files.programSize === 'CUT' && part.edges[edge] === '2' ? 2 : 0;
  return [...new Set(programsFor(part, files).flatMap((g) => g.drills.filter((h) => h.purpose === purpose).map((h) => Math.round((fromEdge(g, edge, h.x, h.y) + band) * 100) / 100)))].sort((a, b) => a - b);
};
const partsOf = (r: ProductionResult, kind: string) => r.model.parts.filter((p) => p.kind === kind);
const count = (r: ProductionResult, ...codes: string[]) => r.model.issues.filter((i) => codes.includes(i.code)).length;
/* anunturile cotelor care nu s-au putut folosi; restul raspunsului, fara ele si fara reguli */
const MOVED = ['LEG_MOVED', 'SHELF_ROW_MOVED'];
const said = (r: ProductionResult, code: string) => r.model.issues.filter((i) => i.code === code).map((i) => [i.severity, i.params]);
const rest = (r: ProductionResult) => JSON.stringify({ ...r, rules: null, model: { ...r.model, issues: r.model.issues.filter((i) => !MOVED.includes(i.code)) } });

describe('randul din spate al politelor (shelves.rearMm)', () => {
  const list = [corp('corp_baza'), corp('dor_dulap'), corp('raft', { adancime: 400 })];
  for (const rearMm of [45, 60, 80]) {
    it(`${rearMm} mm: de la muchia din spate a lateralei, pe ambele laterale, in orice program; randul din fata nu se misca`, () => {
      const usual = project(list, { shelves: { holes: 'ROWS' } }), own = project(list, { shelves: { holes: 'ROWS', rearMm } });
      const sides = partsOf(own, 'SIDE').filter((p) => p.ops.some((o) => o.purpose === 'SHELF_PIN'));
      expect(sides).toHaveLength(6);
      for (const part of sides) for (const files of FILES) {
        const rows = measured(part, files, 'SHELF_PIN', 'L2'), was = measured(usual.model.parts.find((p) => p.id === part.id) as ProductionPart, files, 'SHELF_PIN', 'L1');
        expect(rows, `${part.id} ${JSON.stringify(files)}`).toHaveLength(2);
        expect(rows[0]).toBe(rearMm);
        expect(measured(part, files, 'SHELF_PIN', 'L1')[0]).toBe(was[0]);
      }
      expect(own.model.parts.reduce((n, p) => n + p.ops.length, 0)).toBe(usual.model.parts.reduce((n, p) => n + p.ops.length, 0));
      expect(own.model.issues.map((i) => i.code)).toEqual(usual.model.issues.map((i) => i.code));
    });
  }
  it('pe despartitor, aceeasi adancime ca pe laterale: polita sta dreapta', () => {
    const own = project([corp('dor_dulap')], { shelves: { rearMm: 60 } });
    const depth = (part: ProductionPart) => [...new Set(part.ops.filter((o): o is HoleOp => o.kind === 'HOLE' && o.purpose === 'SHELF_PIN')
      .map((op) => Math.round(faceHoleWorld({ board: { ...part, frame: part.frames[0] } as never, op })[2] * 10) / 10))].sort((a, b) => a - b);
    const [divider] = partsOf(own, 'DIVIDER'), [side] = partsOf(own, 'SIDE').filter((p) => p.ops.some((o) => o.purpose === 'SHELF_PIN'));
    expect(depth(divider)).toHaveLength(2);
    expect(depth(divider)).toEqual(depth(side));
  });
  it('un corp prea putin adanc: randul cerut ar sta langa cel din fata, deci raman gaurile de azi', () => {
    const usual = project([corp('bai_oglinda')]), own = project([corp('bai_oglinda')], { shelves: { rearMm: 90 } });
    expect(own.rules.shelves.rearMm).toBe(90);
    expect(rest(own)).toBe(rest(usual));
    /* firma afla unde e randul, de la muchia de unde l-a cerut */
    const [side] = partsOf(own, 'SIDE'), [rear] = measured(side, FILES[0], 'SHELF_PIN', 'L2');
    expect(rear).toBeLessThan(60);
    expect(said(own, 'SHELF_ROW_MOVED')).toEqual([['INFO', { rear }]]);
    expect(said(usual, 'SHELF_ROW_MOVED')).toEqual([]);
  });
  it('randul din spate ramane in spatele mijlocului politei, altfel polita s-ar rasturna; atunci raman gaurile de azi si se spune', () => {
    /* politele care nu stau: mijlocul adancimii lor nu e intre cele doua randuri de suporti */
    const tipping = (r: ProductionResult) => r.model.cabinets.flatMap((c) => partsOf(r, 'SHELF').filter((p) => p.cabinetId === c.id)
      .flatMap((p) => p.frames.map((frame) => boxOf({ frame, length: p.length, width: p.width, thickness: p.thickness }))).filter((box) => {
        const z = c.hardware.filter((h) => h.kind === 'SHELF_PIN' && Math.abs(h.position[1] - box.min[1]) < 20 && h.position[0] > box.min[0] - 3 && h.position[0] < box.max[0] + 3).map((h) => h.position[2]);
        return z.length > 0 && !(Math.min(...z) < (box.min[2] + box.max[2]) / 2 - 5 && Math.max(...z) > (box.min[2] + box.max[2]) / 2 + 5);
      })).length;
    for (const [adancime, rearMm] of [[280, 150], [320, 150], [250, 120]] as const) {
      const list = [corp('buc_suspendat', { adancime }), corp('raft', { adancime })], usual = project(list), own = project(list, { shelves: { rearMm } });
      expect(tipping(own), `${adancime} / ${rearMm}`).toBe(0);
      expect(rest(own)).toBe(rest(usual));
      expect(count(own, 'SHELF_ROW_MOVED')).toBe(2);
    }
    /* acelasi corp, o cota buna: randul e unde s-a cerut si nu e nimic de spus */
    const good = project([corp('buc_suspendat', { adancime: 320 })], { shelves: { rearMm: 110 } });
    expect(measured(partsOf(good, 'SIDE')[0], FILES[0], 'SHELF_PIN', 'L2')[0]).toBe(110);
    expect([tipping(good), said(good, 'SHELF_ROW_MOVED')]).toEqual([0, []]);
    for (const adancime of [250, 300, 400, 560]) {
      const list = Object.keys(CABINET_TYPES).map((t) => corp(t, { adancime })), usual = tipping(project(list));
      for (const rearMm of [100, 120, 150]) expect(tipping(project(list, { shelves: { rearMm } })), `${adancime} / ${rearMm}`).toBeLessThanOrEqual(usual);
    }
  }, 120_000);
});

/* picioarele, de la fata, de la spate si de la exteriorul corpului (fundul sta intre laterale: + grosimea lor) */
const PRESS = { holes: 'AXILO_PRESS' } as const;
const PINS: Record<'W1' | 'W2', [number, number]> = { W1: [-19, 45], W2: [-19, 45] };
const feet = (r: ProductionResult, i = 0) => {
  const c = r.model.cabinets[i], n = (x: number) => Math.round(x * 10) / 10;
  return c.hardware.filter((h) => h.kind === 'LEG').map((h) => ({ side: n(Math.min(h.position[0] + c.W / 2, c.W / 2 - h.position[0])), left: n(h.position[0] + c.W / 2), front: n(c.D / 2 - h.position[2]), rear: n(h.position[2] + c.D / 2), drilled: h.drilled }));
};
describe('picioarele (legs.frontMm, rearMm, sideMm)', () => {
  it('axul fiecarui picior de la capete e unde a cerut firma, iar gaurile lui sunt pe fund la cotele astea, in orice program', () => {
    const own = project([corp('corp_baza', { latime: 800 })], { legs: { ...PRESS, frontMm: 120, rearMm: 95, sideMm: 70 } });
    expect(feet(own).map((f) => [f.side, f.front < f.rear ? `fata ${f.front}` : `spate ${f.rear}`, f.drilled])).toEqual([[70, 'fata 120', true], [70, 'spate 95', true], [70, 'fata 120', true], [70, 'spate 95', true]]);
    const [bottom] = partsOf(own, 'BOTTOM'), G = 18;
    for (const files of FILES) {
      const label = JSON.stringify(files);
      expect(measured(bottom, files, 'LEG', 'L1').slice(0, 2), label).toEqual([120 - 32, 120 + 32]);
      expect(measured(bottom, files, 'LEG', 'L2').slice(0, 2), label).toEqual([95 - 32, 95 + 32]);
      for (const edge of ['W1', 'W2'] as const) expect(measured(bottom, files, 'LEG', edge).slice(0, 2), `${label} ${edge}`).toEqual(PINS[edge].map((d) => 70 - G + d));
    }
    expect(own.model.issues.filter((i) => i.severity === 'ERROR')).toEqual([]);
  });
  it('fiecare cota singura: celelalte raman cum erau', () => {
    const usual = feet(project([corp('corp_baza')], { legs: PRESS }));
    const only = (legs: AnyRec) => feet(project([corp('corp_baza')], { legs: { ...PRESS, ...legs } }));
    expect(only({ frontMm: 130 })).toEqual(usual.map((f) => (f.front < f.rear ? { ...f, front: 130, rear: f.front + f.rear - 130 } : f)));
    expect(only({ sideMm: 75 }).map((f) => [f.side, f.front])).toEqual(usual.map((f) => [75, f.front]));
    expect(only({ rearMm: 90 }).filter((f) => f.front > f.rear).map((f) => f.rear)).toEqual([90, 90]);
  });
  it('sase picioare: cele din mijloc stau pe aceleasi randuri, la mijlocul latimii', () => {
    const own = feet(project([corp('dor_dulap_glisant')], { legs: { ...PRESS, frontMm: 130, rearMm: 100, sideMm: 80 } }));
    expect(own).toHaveLength(6);
    expect(new Set(own.map((f) => Math.min(f.front, f.rear)))).toEqual(new Set([130, 100]));
    expect(own.filter((f) => f.side !== 80).map((f) => f.left)).toEqual([900, 900]);
  });
  it('plinta, marginea fundului, talpi una peste alta, corpul de colt: raman locurile de azi, exact, si se spune care sunt', () => {
    const same = (cabinet: AnyRec, legs: AnyRec, real: AnyRec) => {
      const usual = project([cabinet], { legs: PRESS }), own = project([cabinet], { legs: { ...PRESS, ...legs } });
      expect(rest(own), JSON.stringify(legs)).toBe(rest(usual));
      expect(said(own, 'LEG_MOVED'), JSON.stringify(legs)).toEqual([['INFO', real]]);
      expect(said(usual, 'LEG_MOVED')).toEqual([]);
    };
    same(corp('buc_baza', { optiuni: { soclu: 'plinta' } }), { frontMm: 60 }, { front: 115, rear: 60, side: 57.5 });   // talpa ar intra in plinta
    same(corp('corp_baza'), { sideMm: 40 }, { front: 107, rear: 60, side: 57.5 });                                     // stifturile ar iesi din fund
    same(corp('corp_baza', { latime: 400 }), { sideMm: 180 }, { front: 107, rear: 60, side: 57.5 });                   // talpile s-ar suprapune
    for (const mm of [130, 150]) same(corp('corp_baza', { adancime: 320 }), { frontMm: mm, rearMm: mm }, { front: 107, rear: 76, side: 57.5 });
    /* la colt, capatul fara laterala (39,5 mm de marginea fundului) nu se masoara; doua picioare din rand pot sta la cote diferite */
    same(corp('buc_colt'), { frontMm: 90, rearMm: 90, sideMm: 90 }, { front: '107 / 115', rear: 60, side: 57.5 });
  });
  it('gaurile imbinarilor muta piciorul in cel mai apropiat loc liber: se spune unde sta, o data pe corp, masurat ca in reguli', () => {
    const legs = { ...PRESS, frontMm: 130, rearMm: 80, sideMm: 55 };
    for (const [system, rear] of [['AUTO', 88], ['CONFIRMAT', 96]] as const) {
      const r = project([corp('buc_baza', { cantitate: 3, optiuni: { soclu: 'plinta' } })], { joinery: { system }, legs }), [bottom] = partsOf(r, 'BOTTOM');
      expect(feet(r).map((f) => (f.front < f.rear ? f.front : -f.rear)), system).toEqual([130, -rear, 130, -rear]);
      expect(measured(bottom, FILES[0], 'LEG', 'L2').slice(0, 2), system).toEqual([rear - 32, rear + 32]);
      const own = r.model.issues.filter((i) => i.code === 'LEG_MOVED');
      expect(own.map((i) => [i.severity, i.cabinetNo, i.partId, i.params]), system).toEqual([['INFO', 'C1', bottom.id, { front: 130, rear, side: 55 }]]);
      expect(own[0].message).toBe(`Picioarele nu pot sta chiar la cotele cerute: aici sunt la 130 mm de marginea din față, la ${rear} mm de marginea din spate și la 55 mm de fața din afară a lateralelor.`);
    }
    /* cele de la capete se muta, cele din mijloc nu: ambele cote; pe hartie cu virgula */
    const wide = project([corp('buc_baza', { latime: 1200 })], { legs: { ...PRESS, rearMm: 80 } });
    expect(said(wide, 'LEG_MOVED')).toEqual([['INFO', { front: '107 / 115', rear: '80 / 88', side: 57.5 }]]);
    expect(wide.model.issues.find((i) => i.code === 'LEG_MOVED')?.message).toContain('la 80 / 88 mm de marginea din spate și la 57,5 mm de fața din afară');
    /* si fara gauri in program: locul e cel din desenul corpului */
    expect(said(project([corp('buc_baza', { optiuni: { soclu: 'plinta' } })], { legs: { frontMm: 60 } }), 'LEG_MOVED')).toEqual([['INFO', { front: 107, rear: 60, side: 57.5 }]]);
  });
  it('randul cerut peste mijloc ar rasturna corpul: raman locurile de azi si se spune', () => {
    for (const [adancime, legs] of [[320, { frontMm: 180 }], [400, { frontMm: 200 }], [400, { frontMm: 250 }], [560, { frontMm: 300 }], [400, { rearMm: 200 }], [560, { rearMm: 300 }]] as const) {
      const usual = project([corp('corp_baza', { adancime })], { legs: PRESS }), own = project([corp('corp_baza', { adancime })], { legs: { ...PRESS, ...legs } });
      expect(rest(own), `${adancime} ${JSON.stringify(legs)}`).toBe(rest(usual));
      expect(count(own, 'LEG_MOVED')).toBe(1);
    }
    /* pana aproape de mijloc cota se foloseste */
    expect(feet(project([corp('corp_baza')], { legs: { ...PRESS, frontMm: 255 } })).map((f) => f.front)).toContain(255);
    /* pe toate tipurile: mijlocul adancimii ramane intre picioarele din fata si cele din spate */
    for (const adancime of [320, 400, 560]) for (const legs of [{ frontMm: 180 }, { frontMm: 300 }, { rearMm: 250 }]) {
      const r = project(Object.keys(CABINET_TYPES).map((t) => corp(t, { adancime })), { legs: { ...PRESS, ...legs } });
      r.model.cabinets.forEach((c, i) => {
        const at = feet(r, i);
        if (at.length > 2) expect(at.some((f) => f.front < f.rear) && at.some((f) => f.rear < f.front), `${c.type} ${adancime} ${JSON.stringify(legs)}`).toBe(true);
      });
    }
  }, 120_000);
  it('anuntul apare exact cand un picior sta altundeva decat s-a cerut, pe toate tipurile; fara cote cerute, niciodata', () => {
    const list = Object.keys(CABINET_TYPES).map((t) => corp(t)), far = (a: number, b?: number) => b !== undefined && Math.abs(a - b) > 1;
    let told = 0, kept = 0;
    for (const system of ['AUTO', 'CONFIRMAT'] as const) for (const legs of [{}, { frontMm: 130, rearMm: 80, sideMm: 55 }, { frontMm: 60 }, { rearMm: 50 }, { sideMm: 70 }, { frontMm: 110, sideMm: 60 }] as { frontMm?: number; rearMm?: number; sideMm?: number }[]) {
      const r = project(list, { joinery: { system }, shelves: { holes: 'ROWS' }, legs: { ...PRESS, ...legs } });
      if (!Object.keys(legs).length) expect(r.model.issues.filter((i) => MOVED.includes(i.code))).toEqual([]);
      r.model.cabinets.forEach((c, i) => {
        const at = feet(r, i), own = r.model.issues.filter((x) => x.code === 'LEG_MOVED' && x.cabinetId === c.id);
        if (c.shape === 'colt' || at.length < 4) return;
        const wrong = at.some((f, k) => (f.front < f.rear ? far(f.front, legs.frontMm) : far(f.rear, legs.rearMm)) || ((k < 2 || k >= at.length - 2) && far(f.side, legs.sideMm)));
        expect(own.length, `${c.type} ${system} ${JSON.stringify(legs)}`).toBe(wrong ? 1 : 0);
        if (wrong) told += 1; else if (Object.keys(legs).length) kept += 1;
      });
    }
    expect(Math.min(told, kept)).toBeGreaterThan(50);
  }, 120_000);
  it('orice cerere, pe toate tipurile: nicio eroare, niciun picior sau suport de polita in minus fata de azi, randurile raman in ordine', () => {
    const list = Object.keys(CABINET_TYPES).map((t) => corp(t));
    for (const joinery of [{}, { system: 'CONFIRMAT', confirmatEndMm: 30 }] as const) {
      const base: ProductionRulesInput = { joinery, shelves: { holes: 'ROWS' }, legs: PRESS }, usual = project(list, base);
      const errors = (r: ProductionResult) => r.model.issues.filter((i) => i.severity === 'ERROR').length;
      const drilled = (r: ProductionResult, i: number, kind: string) => r.model.cabinets[i].hardware.filter((h) => h.kind === kind && h.drilled).length;
      for (const mm of [41, 60, 150, 300]) {
        const own = project(list, { ...base, shelves: { holes: 'ROWS', rearMm: Math.min(150, mm) }, legs: { ...PRESS, frontMm: mm, rearMm: mm, sideMm: mm } });
        expect(errors(own), `${mm}`).toBe(errors(usual));
        expect(count(own, 'LEG_NO_ROOM', 'SHELF_PIN_NO_ROOM', 'SHELF_UNSUPPORTED'), `${mm}`).toBeLessThanOrEqual(count(usual, 'LEG_NO_ROOM', 'SHELF_PIN_NO_ROOM', 'SHELF_UNSUPPORTED'));
        own.model.cabinets.forEach((c, i) => {
          for (const kind of ['LEG', 'SHELF_PIN']) expect(drilled(own, i, kind), `${c.type} ${kind} ${mm}`).toBe(drilled(usual, i, kind));
          const at = feet(own, i);
          if (at.length === 4) expect(at[0].front < at[1].front && at[2].front < at[3].front && Math.max(at[0].left, at[1].left) < Math.min(at[2].left, at[3].left), `${c.type} ${mm}`).toBe(true);
        });
      }
    }
  });
});

describe('confirmatul de 50: gaura din muchie', () => {
  it('cel putin lungimea surubului dincolo de placa, plus 1 mm; mai adanc, cat cere firma', () => {
    const depth = (confirmatEdgeDepthMm?: number) => new Set(project([corp('corp_baza')], { joinery: { system: 'CONFIRMAT', ...(confirmatEdgeDepthMm ? { confirmatEdgeDepthMm } : {}) } }).model.parts.flatMap((p) => p.ops.filter((o): o is HoleOp => o.purpose === 'CONFIRMAT_EDGE').map((o) => o.depth)));
    expect(depth()).toEqual(new Set([38]));
    expect(depth(20)).toEqual(new Set([33]));
    expect(depth(33)).toEqual(new Set([33]));
    expect(depth(40)).toEqual(new Set([40]));
  });
});
