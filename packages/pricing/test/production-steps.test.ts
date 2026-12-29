/* Productie: montajul pas cu pas. Fiecare placa si fiecare piesa de feronerie a corpului apare intr-un singur pas, la toate
   tipurile de corp; ordinea si notele sunt cele de la masa de lucru. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CABINET_TYPES } from '../src/index';
import { assemblyStepSvgs } from '../src/production/export/isometric';
import { ASSEMBLY_NOTE_ORDER, ASSEMBLY_NOTES, ASSEMBLY_NOTES_MAX, ASSEMBLY_STEP_KINDS, ASSEMBLY_TITLES, assemblySteps, heaviestNotes, type AssemblyNote, type AssemblyStep, type AssemblyStepKind } from '../src/production/steps';
import type { ProductionRulesInput } from '../src/production/rules';
import type { ProductionResult } from '../src/production/types';
import { productionResult } from '../src/production/model';
import { AZI, clona } from './harness.mjs';
import { corp, project, sampleOffer } from './production-fixtures';

type AnyRec = Record<string, any>;
const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'catalog.snapshot.json'), 'utf8')) as AnyRec;
const ALL_HOLES: ProductionRulesInput = {
  joinery: { dowels: 'ALL', boxJoint: 'DOWEL' }, shelves: { holes: 'ROWS' }, hinges: { screwPattern: 'P48_6' },
  runners: { ball: 'BALL_45', box: 'MATRIX_BOX_S35' }, handles: { holes: 'BAR' }, rails: { holes: 'PINS32' }, legs: { holes: 'AXILO_PRESS' },
};
const stepsOf = (r: ProductionResult, i = 0) => assemblySteps(r.model, r.model.cabinets[i].id);
const kinds = (s: AssemblyStep[]) => s.map((x) => x.kind);
const of = (s: AssemblyStep[], kind: AssemblyStepKind) => s.find((x) => x.kind === kind)!;
const boardsIn = (r: ProductionResult, s: AssemblyStep) => s.boards.map((b) => r.model.parts.find((p) => p.id === b.partId)!.kind).sort();
const counts = (s: AssemblyStep) => Object.fromEntries(s.hardware.map((h) => [h.kind, h.count]));

/* fiecare placa si fiecare piesa o singura data, pasii in ordinea lor si fara pasi goi */
function check(r: ProductionResult, label: string): void {
  for (const c of r.model.cabinets) {
    const steps = assemblySteps(r.model, c.id), own = r.model.parts.filter((p) => p.cabinetId === c.id && c.partIds.includes(p.id));
    const wanted = own.flatMap((p) => p.frames.map((_, f) => `${p.id}|${f}`)).sort();
    expect(steps.flatMap((s) => s.boards.map((b) => `${b.partId}|${b.frame}`)).sort(), label).toEqual(wanted);
    if (wanted.length) expect(steps.flatMap((s) => s.hardwareItems).sort((a, b) => a - b), label).toEqual(c.hardware.map((_, i) => i));
    else expect(steps, label).toEqual([]);
    const order = steps.map((s) => ASSEMBLY_STEP_KINDS.indexOf(s.kind));
    expect(order, label).toEqual([...new Set(order)].sort((a, b) => a - b));
    for (const s of steps) {
      expect(s.boards.length + s.hardwareItems.length, `${label} ${s.kind}`).toBeGreaterThan(0);
      expect(s.hardware.reduce((n, h) => n + h.count, 0)).toBe(s.hardwareItems.length);
      expect(new Set(s.notes).size).toBe(s.notes.length);
      expect(s.notes.every((n) => (ASSEMBLY_NOTES as readonly string[]).includes(n))).toBe(true);
      expect(s.notes.length, `${label} ${s.kind}`).toBeLessThanOrEqual(4);
      expect(ASSEMBLY_TITLES.includes(s.title) && s.title.startsWith(s.kind), `${label} ${s.title}`).toBe(true);
    }
    /* conectorul se pune cand ambele placi ale lui sunt la locul lor, niciodata inainte */
    const at = new Map(steps.flatMap((s, i) => s.boards.map((b) => [own.find((p) => p.id === b.partId)!.boardKeys[b.frame], i] as const)));
    steps.forEach((s, i) => { for (const h of s.hardwareItems) { const key = c.hardware[h].boardKey; if (key !== undefined && s.kind !== 'PREPARE') expect(at.get(key)!, `${label} ${s.kind} ${c.hardware[h].kind}`).toBeLessThanOrEqual(i); } });
  }
}

describe('montajul pas cu pas', () => {
  it('toate tipurile de corp, cu regulile implicite si cu toate gaurile pornite: nimic lipsa, nimic de doua ori', () => {
    const types = Object.keys(CABINET_TYPES);
    expect(types.length).toBeGreaterThanOrEqual(53);
    for (const type of types) for (const rules of [undefined, ALL_HOLES]) check(project([corp(type)], rules), type);
  });

  it('despartitoare, sertare stivuite, colt, inalt, suspendat, panouri de capat, confirmat', () => {
    for (const rules of [undefined, ALL_HOLES]) check(productionResult(sampleOffer(), clona(catalog) as AnyRec, { azi: AZI }, rules ?? null), 'proiectul de proba');
    for (const over of [{ optiuni: { imbinare: 'confirmat' } }, { capatStanga: true, capatDreapta: true }, { inaltime: 2400 }]) check(project([corp('corp_baza', over)]), JSON.stringify(over));
  });

  it('corp cu usi: ordinea, a doua laterala, feroneria fiecarui pas si notele', () => {
    const r = project([corp('buc_baza')]), s = stepsOf(r), cabinet = r.model.cabinets[0];
    expect(kinds(s)).toEqual(['PREPARE', 'FRAME', 'CLOSE', 'BACK', 'FEET', 'INSIDE', 'DOORS', 'FINISH']);
    expect(of(s, 'PREPARE').boards).toEqual([]);
    expect(Object.keys(counts(of(s, 'PREPARE')))).toEqual(['CAM_BOLT', 'SHELF_PIN', 'HINGE_PLATE']);
    expect(boardsIn(r, of(s, 'FRAME'))).toEqual(['BOTTOM', 'RAIL', 'RAIL', 'SIDE']);
    expect(boardsIn(r, of(s, 'CLOSE'))).toEqual(['SIDE']);
    /* excentricele celor doua capete: jumatate la prima laterala, jumatate la a doua */
    expect(counts(of(s, 'FRAME')).CAM).toBe(counts(of(s, 'CLOSE')).CAM);
    expect(counts(of(s, 'FRAME')).CAM + counts(of(s, 'CLOSE')).CAM).toBe(counts(of(s, 'PREPARE')).CAM_BOLT);
    /* laterala din pasul „a doua” e cea din dreapta */
    const last = of(s, 'CLOSE').boards[0], first = of(s, 'FRAME').boards.find((b) => r.model.parts.find((p) => p.id === b.partId)!.kind === 'SIDE')!;
    const x = (b: typeof last) => r.model.parts.find((p) => p.id === b.partId)!.frames[b.frame].origin[0];
    expect(x(first)).toBeLessThan(0);
    expect(x(last)).toBeGreaterThan(0);
    expect(of(s, 'PREPARE').notes).toContain('MIRRORED_SIDES');
    expect(of(s, 'CLOSE').notes).toEqual(['TIGHTEN_CAMS']);
    expect(of(s, 'BACK').notes).toEqual(['CHECK_DIAGONALS', 'BACK_CORNERS_FIRST']);
    expect(counts(of(s, 'FEET'))).toEqual({ LEG: cabinet.hardware.filter((h) => h.kind === 'LEG').length });
    expect(of(s, 'DOORS').notes).toEqual(['TOP_HINGE_FIRST', 'ADJUST_HINGES']);
    expect(of(s, 'FINISH').notes).toEqual(['TEMPLATE']);
  });

  it('sertare: cutiile, apoi fronturile; imbinarea cutiei e spusa cinstit', () => {
    const r = project([corp('dor_comoda')]), s = stepsOf(r);
    expect(kinds(s)).toEqual(expect.arrayContaining(['DRAWERS', 'DRAWER_FRONTS']));
    expect(kinds(s).indexOf('DRAWERS')).toBe(kinds(s).indexOf('DRAWER_FRONTS') - 1);
    expect(of(s, 'DRAWERS').notes).toEqual(['BOX_JOINT_BY_HAND']);
    expect(new Set(boardsIn(r, of(s, 'DRAWER_FRONTS')))).toEqual(new Set(['DRAWER_FRONT']));
    /* glisierele se pun pe laterale inainte de montaj: doua la fiecare sertar */
    expect(counts(of(s, 'PREPARE')).RUNNER).toBe(2 * r.model.cabinets[0].drawers.length);
    const drilled = stepsOf(project([corp('dor_comoda')], ALL_HOLES));
    expect(of(drilled, 'DRAWERS').notes).toEqual(['DOWELS_GLUE']);
    expect(counts(of(drilled, 'DRAWERS')).DOWEL).toBeGreaterThan(0);
    /* o singura cutie ramasa fara gauri (glisiera cere alta cutie): se spune si atunci */
    const some = project([corp('dor_comoda')], ALL_HOLES), c = some.model.cabinets[0];
    expect(c.drawers.length).toBeGreaterThan(1);
    c.hardware = c.hardware.filter((h) => h.drawer !== c.drawers[0].index || (h.kind !== 'DOWEL' && h.kind !== 'CONFIRMAT'));
    expect(of(stepsOf(some), 'DRAWERS').notes).toEqual(['JOINTS_BY_HAND', 'DOWELS_GLUE']);
    /* laterale metalice: cutia e cea a sistemului, din fisa lui */
    expect(of(stepsOf(project([corp('buc_sertare', { optiuni: { tipSertar: 'tandembox' } })])), 'DRAWERS').notes).toEqual(['BOX_SYSTEM_SHEET']);
  });

  it('diblurile: fara adeziv cand corpul se poate demonta, cu adeziv langa confirmate', () => {
    const notes = (over: AnyRec, rules?: ProductionRulesInput) => stepsOf(project([corp('corp_baza', over)], rules)).flatMap((s) => s.notes);
    const all: ProductionRulesInput = { joinery: { dowels: 'ALL' } };
    expect(notes({}, all)).toContain('DOWELS_DRY');
    expect(notes({}, all)).not.toContain('DOWELS_GLUE');
    const screwed = notes({ optiuni: { imbinare: 'confirmat' } }, all);
    expect(screwed).toContain('DOWELS_GLUE');
    expect(screwed).not.toContain('TIGHTEN_CAMS');
    expect(notes({}, { joinery: { dowels: 'NONE' } })).not.toContain('DOWELS_DRY');
  });

  it('prinderea de perete: corpul suspendat si cel inalt, pe ultimul pas al carcasei', () => {
    const at = (r: ProductionResult, code: string) => stepsOf(r).filter((s) => (s.notes as string[]).includes(code)).map((s) => s.kind);
    expect(at(project([corp('buc_suspendat')]), 'HANG_ON_WALL')).toEqual(['BACK']);
    expect(at(project([corp('dor_dulap')]), 'FIX_TO_WALL')).toEqual(['FEET']);
    expect(at(project([corp('buc_baza')]), 'FIX_TO_WALL')).toEqual([]);
  });

  it('ce nu se stie se spune: sinele usilor glisante, usile coltului, ridicatorul clapetei, piesele fara imbinari', () => {
    expect(of(stepsOf(project([corp('dor_dulap_glisant')])), 'DOORS').notes).toEqual(['SLIDING_TRACKS']);
    const corner = stepsOf(project([corp('buc_colt')]));
    expect(of(corner, 'FRAME').notes).toEqual(['JOINTS_BY_HAND']);
    expect(of(corner, 'INSIDE').notes).toEqual(['SHELVES_BY_HAND']);
    expect(of(corner, 'DOORS').notes).toEqual(['CORNER_DOORS', 'TOP_HINGE_FIRST', 'ADJUST_HINGES']);
    /* usa a treia nu are placa verticala langa ea: balamalele ei raman fara placute */
    const wardrobe = project([corp('dor_dulap', { latime: 1500, inaltime: 2300, usi: 3, sertare: 2 })]);
    expect(wardrobe.model.issues.some((i) => i.code === 'HINGE_NO_PANEL')).toBe(true);
    expect(of(stepsOf(wardrobe), 'DOORS').notes).toEqual(['HINGE_NO_PLATE', 'TOP_HINGE_FIRST', 'ADJUST_HINGES']);
    const bed = project([corp('mob_pat')]), loose = stepsOf(bed);
    expect(kinds(loose)).toEqual(['LOOSE']);
    expect(loose[0].notes).toEqual(['NO_JOINTS']);
    /* biroul: intai cadrul din picioare si traversa, apoi blatul; altfel piciorul al doilea ar trebui sa intre deodata pe
       bolturile blatului si pe ale traversei */
    const table = project([corp('bir_birou')]), desk = stepsOf(table);
    expect(boardsIn(table, of(desk, 'FRAME'))).toEqual(['TABLE_LEG', 'TABLE_LEG', 'TABLE_RAIL']);
    expect(boardsIn(table, of(desk, 'CLOSE'))).toEqual(['TABLE_TOP']);
    expect(of(desk, 'CLOSE').notes).toContain('TOP_FACE_DOWN');
    expect(of(desk, 'FRAME').notes).not.toContain('TOP_FACE_DOWN');
    /* despartitorul: intai intre placile orizontale */
    const split = stepsOf(project([corp('corp_baza', { latime: 1200, zones: { columns: [{ width: null, cells: [{ type: 'OPEN' }] }, { width: null, cells: [{ type: 'OPEN' }] }] } })]));
    expect(of(split, 'FRAME').notes).toContain('DIVIDER_FIRST');
    expect(of(stepsOf(project([corp('buc_baza')])), 'FRAME').notes).not.toContain('DIVIDER_FIRST');
    /* polita fixa dintre doi despartitori intra pe bolturile amandurora: prima */
    const three = stepsOf(project([corp('dor_dulap', { latime: 1800, inaltime: 2200, zones: { columns: [
      { width: null, cells: [{ type: 'DOOR' }] }, { width: null, cells: [{ type: 'DRAWERS', count: 2 }, { type: 'DOOR' }] }, { width: null, cells: [{ type: 'DOOR' }] },
    ] } })]));
    expect(of(three, 'FRAME').notes).toContain('SHELF_BETWEEN_DIVIDERS');
    expect(of(three, 'FRAME').notes).not.toContain('DIVIDER_FIRST');
    /* produsul cumparat gata nu are placi, deci nici pasi; corpul necunoscut la fel */
    const bought = Object.keys(CABINET_TYPES).find((t) => /^prod_/.test(t))!;
    expect(stepsOf(project([corp(bought)]))).toEqual([]);
    expect(assemblySteps(bed.model, 'nu-exista')).toEqual([]);
  });

  /* notele de lucru: codurile vechi raman pe locurile lor, cele noi doar la corpul care are lucrul acela */
  const CONFIRMAT: ProductionRulesInput = { joinery: { system: 'CONFIRMAT', dowels: 'ALL' } };
  const HAND: ProductionRulesInput['hand'] = { countersinkMm: 11, backScrewStepMm: 150, wallFixFromMm: 800, worktopFromBelow: true };
  const where = (r: ProductionResult, code: AssemblyNote, i = 0) => assemblySteps(r.model, r.model.cabinets[i].id, r.rules).filter((s) => s.notes.includes(code)).map((s) => s.kind);
  it('codurile noi sunt la sfarsit, iar ordinea dupa greutate le are pe toate, o data', () => {
    expect(ASSEMBLY_NOTES.slice(0, 23)).toEqual(['MIRRORED_SIDES', 'DIVIDER_FIRST', 'SHELF_BETWEEN_DIVIDERS', 'TOP_FACE_DOWN', 'DOWELS_DRY', 'DOWELS_GLUE', 'JOINTS_BY_HAND', 'TIGHTEN_CAMS', 'CHECK_DIAGONALS', 'HANG_ON_WALL', 'FIX_TO_WALL',
      'SHELVES_BY_HAND', 'BOX_JOINT_BY_HAND', 'BOX_SYSTEM_SHEET', 'EVEN_GAPS', 'SLIDING_TRACKS', 'CORNER_DOORS', 'HINGE_NO_PLATE', 'LIFT_TEMPLATE', 'ADJUST_HINGES', 'END_PANELS_LAST', 'TEMPLATE', 'NO_JOINTS']);
    expect([...ASSEMBLY_NOTE_ORDER].sort()).toEqual([...ASSEMBLY_NOTES].sort());
    /* cand nu au loc toate, cele de siguranta raman mereu, in ordinea lor de pe pas */
    const many: AssemblyNote[] = ['TEMPLATE', 'ADJUST_HINGES', 'TOP_HINGE_FIRST', 'FIX_BEFORE_DOORS', 'HANG_ON_WALL', 'FIX_TO_WALL', 'EVEN_GAPS'];
    expect(heaviestNotes(many, 3)).toEqual(['FIX_BEFORE_DOORS', 'HANG_ON_WALL', 'FIX_TO_WALL']);
    expect(heaviestNotes(many, 5)).toEqual(['TOP_HINGE_FIRST', 'FIX_BEFORE_DOORS', 'HANG_ON_WALL', 'FIX_TO_WALL', 'EVEN_GAPS']);
    expect(heaviestNotes(many.slice(0, 2), 5)).toEqual(['TEMPLATE', 'ADJUST_HINGES']);
  });
  it('surubul prinde placa unde sta: la nivel si in cleme, incet; la excentrice nu e nevoie', () => {
    const cams = project([corp('buc_baza')]), screws = project([corp('buc_baza')], CONFIRMAT);
    for (const code of ['PLATES_FLUSH', 'SCREWS_FLUSH'] as const) { expect(where(cams, code), code).toEqual([]); expect(where(screws, code), code).toEqual(['FRAME']); }
    expect(where(screws, 'TIGHTEN_CAMS')).toEqual([]);
    /* cutia prinsa in confirmate, intr-un corp cu excentrice: sfatul vine la sertare */
    expect(where(project([corp('dor_comoda')], { joinery: { system: 'ECCENTRIC', boxJoint: 'CONFIRMAT' } }), 'SCREWS_FLUSH')).toEqual(['DRAWERS']);
  });
  it('spatele, picioarele cu inaltimea lor, plinta, suportii politelor, balamaua de sus', () => {
    const base = project([corp('buc_baza')]), feet = of(stepsOf(base), 'FEET');
    expect(where(base, 'BACK_CORNERS_FIRST')).toEqual(['BACK']);
    expect(feet.params).toEqual({ FEET_HEIGHT: { mm: base.model.cabinets[0].plinth } });
    expect(base.model.cabinets[0].plinth).toBeGreaterThan(0);
    expect(where(base, 'PINS_LEVEL')).toEqual(['INSIDE']);
    expect(where(base, 'TOP_HINGE_FIRST')).toEqual(['DOORS']);
    /* plinta: doar cand corpul are placa ei */
    for (const soclu of ['plinta', 'picioare']) {
      const r = project([corp('buc_baza', { optiuni: { soclu } })]), has = r.model.parts.some((p) => p.kind === 'PLINTH');
      expect(has, soclu).toBe(soclu === 'plinta');
      expect(where(r, 'PLINTH_AFTER_FEET'), soclu).toEqual(has ? ['FEET'] : []);
      expect(where(r, 'FEET_HEIGHT'), soclu).toEqual(['FEET']);
    }
    /* fara picioare, fara spate, fara usi: nimic despre ele */
    const hung = project([corp('buc_suspendat')]);
    expect(where(hung, 'FEET_HEIGHT')).toEqual([]);
    expect(stepsOf(hung).every((s) => !s.params)).toBe(true);
    const table = project([corp('bir_birou')]);
    for (const code of ['BACK_CORNERS_FIRST', 'PINS_LEVEL', 'TOP_HINGE_FIRST', 'FEET_HEIGHT'] as const) expect(where(table, code), code).toEqual([]);
    /* clapeta nu are balama „de sus” */
    expect(where(project([corp('buc_suspendat_clapeta')]), 'TOP_HINGE_FIRST')).toEqual([]);
  });
  it('corpul ingust cu usi se prinde inainte de ele; cel lat, cel suspendat si cel fara usi, nu', () => {
    const at = (type: string, over: AnyRec) => where(project([corp(type, over)]), 'FIX_BEFORE_DOORS');
    expect(at('buc_baza', { latime: 300, usi: 1 })).toEqual(['DOORS']);
    expect(at('buc_baza', { latime: 450, usi: 1 })).toEqual(['DOORS']);
    expect(at('buc_baza', { latime: 451, usi: 1 })).toEqual([]);
    expect(at('buc_suspendat', { latime: 300, usi: 1 })).toEqual([]);
    expect(at('buc_sertare', { latime: 400 })).toEqual([]);
    expect(of(stepsOf(project([corp('buc_baza', { latime: 300, usi: 1 })])), 'DOORS').notes[0]).toBe('FIX_BEFORE_DOORS');
  });
  it('corpul ingust si inalt afla o singura data ca se prinde: de perete, nu si „sau de corpul vecin”', () => {
    const both = (type: string, over: AnyRec, wallFixFromMm?: number) => (['FIX_TO_WALL', 'FIX_BEFORE_DOORS'] as const).map((code) => where(project([corp(type, over)], wallFixFromMm === undefined ? undefined : { hand: { wallFixFromMm } }), code));
    expect(both('dor_dulap', { latime: 400, usi: 1 })).toEqual([['FEET'], []]);
    /* la fel cand firma prinde de perete si corpurile mai joase; deasupra inaltimii ei ramane sfatul de dinainte de usi */
    expect(both('buc_baza', { latime: 300, usi: 1 }, 800)).toEqual([['FEET'], []]);
    expect(both('buc_baza', { latime: 300, usi: 1 }, 1800)).toEqual([[], ['DOORS']]);
  });
  it('biroul nu se prinde de perete, oricat de jos incepe regula firmei: cadrul lui sta singur', () => {
    for (const wallFixFromMm of [500, 700]) {
      expect(where(project([corp('bir_birou')], { hand: { wallFixFromMm } }), 'FIX_TO_WALL')).toEqual([]);
      expect(where(project([corp('buc_baza')], { hand: { wallFixFromMm } }), 'FIX_TO_WALL')).toEqual(['FEET']);
    }
  });
  it('regulile de lucru de mana: apar doar cand firma le are, cu cotele ei', () => {
    for (const code of ['BACK_SCREW_STEP', 'WORKTOP_FROM_BELOW', 'COUNTERSINK'] as const) for (const rules of [undefined, CONFIRMAT]) expect(where(project([corp('buc_baza')], rules), code), code).toEqual([]);
    const r = project([corp('buc_baza')], { ...CONFIRMAT, hand: HAND }), s = assemblySteps(r.model, 'k1', r.rules);
    expect(of(s, 'PREPARE').params).toEqual({ COUNTERSINK: { mm: 11 } });
    expect(of(s, 'BACK').params).toEqual({ BACK_SCREW_STEP: { mm: 150 } });
    expect(of(s, 'FEET').notes).toEqual(expect.arrayContaining(['FEET_HEIGHT', 'WORKTOP_FROM_BELOW', 'FIX_TO_WALL']));
    /* tesirea e pentru capul confirmatului: la excentrice nu are rost */
    expect(where(project([corp('buc_baza')], { hand: HAND }), 'COUNTERSINK')).toEqual([]);
    /* blatul: corpul de podea fara capac; dulapul are capacul lui, corpul suspendat nu are blat */
    for (const type of ['dor_dulap', 'buc_suspendat']) expect(where(project([corp(type)], { hand: HAND }), 'WORKTOP_FROM_BELOW'), type).toEqual([]);
    /* de la ce inaltime se prinde de perete: regula firmei, altfel 1500; se socoteste cu picioarele */
    const tall = (wallFixFromMm?: number) => where(project([corp('buc_baza')], wallFixFromMm === undefined ? undefined : { hand: { wallFixFromMm } }), 'FIX_TO_WALL');
    const height = r.model.cabinets[0].H + r.model.cabinets[0].plinth;
    expect([tall(), tall(height + 1), tall(height)]).toEqual([[], [], ['FEET']]);
    expect(where(project([corp('dor_dulap')], { hand: { wallFixFromMm: 2600 } }), 'FIX_TO_WALL')).toEqual([]);
    /* fara reguli, functia raspunde ca inainte de ele */
    expect(assemblySteps(r.model, 'k1')).toEqual(assemblySteps(r.model, 'k1', { hand: undefined }));
  });
  it('cine cu cine se prinde: cati conectori are pasul, din placa gaurita in fata in cea gaurita in muchie', () => {
    let seen = 0;
    const FACE = { CAM: 'CAM_BOLT_FACE', CONFIRMAT: 'CONFIRMAT_FACE', DOWEL: 'DOWEL_FACE' } as const, EDGE = { CAM: 'CAM_BOLT_EDGE', CONFIRMAT: 'CONFIRMAT_EDGE', DOWEL: 'DOWEL_EDGE' } as const;
    for (const type of Object.keys(CABINET_TYPES)) for (const rules of [undefined, ALL_HOLES, { joinery: { system: 'CONFIRMAT', dowels: 'ALL', boxJoint: 'CONFIRMAT' }, hand: HAND } as ProductionRulesInput]) {
      const r = project([corp(type)], rules);
      for (const s of assemblySteps(r.model, 'k1', r.rules)) {
        expect(s.notes.length, `${type} ${s.kind}`).toBeLessThanOrEqual(ASSEMBLY_NOTES_MAX);
        /* o cota fara nota ei, sau o nota fara cota ei, ar lasa un loc gol in propozitie */
        expect(Object.keys(s.params ?? {}).sort(), `${type} ${s.kind}`).toEqual(s.notes.filter((n) => ['FEET_HEIGHT', 'BACK_SCREW_STEP', 'COUNTERSINK'].includes(n)).sort());
        for (const kind of ['CAM', 'CONFIRMAT', 'DOWEL'] as const) {
          const own = (s.joins ?? []).filter((j) => j.kind === kind);
          expect(own.reduce((n, j) => n + j.count, 0), `${type} ${s.kind} ${kind}`).toBe(counts(s)[kind] ?? 0);
          for (const j of own) {
            seen += 1;
            const [from, into] = [j.from, j.into].map((id) => r.model.parts.find((p) => p.id === id)!), joints = (p: typeof from, purpose: string) => p.ops.flatMap((o) => (o.kind === 'HOLE' && o.purpose === purpose ? [o.jointId] : []));
            const common = joints(from, FACE[kind]).filter((id) => joints(into, EDGE[kind]).includes(id)).length;
            expect(common, `${type} ${JSON.stringify(j)}`).toBeGreaterThan(0);
            /* doua polite fixe la fel sunt o singura piesa: gaurile ei se scriu o data, conectorii se pun la fiecare */
            if (from.frames.length === 1 && into.frames.length === 1) expect(j.count, `${type} ${JSON.stringify(j)}`).toBe(common);
          }
        }
        if (s.joins) expect(s.joins.length).toBeGreaterThan(0);
      }
    }
    expect(seen).toBeGreaterThan(500);
  }, 120_000);
  it('sertarele care nu au loc si intra peste polita fixa: cutia se prinde tot in placile ei, nu in polita', () => {
    const r = project([corp('buc_coloana', { latime: 600, inaltime: 742, adancime: 560, usi: 0, polite: 0, sertare: 2, optiuni: { soclu: 'fara', imbinare: '' } })], ALL_HOLES);
    const kind = (id: string) => r.model.parts.find((p) => p.id === id)!.kind, joins = of(stepsOf(r), 'DRAWERS').joins ?? [];
    expect(r.model.parts.some((p) => p.kind === 'FIXED_SHELF')).toBe(true);
    expect(joins.map((j) => [j.kind, kind(j.from), kind(j.into)])).toEqual([['DOWEL', 'BOX_FRONT', 'BOX_SIDE'], ['DOWEL', 'BOX_BACK', 'BOX_SIDE']]);
    expect(joins.reduce((n, j) => n + j.count, 0)).toBe(r.model.cabinets[0].hardware.filter((h) => h.kind === 'DOWEL' && h.drawer !== undefined).length);
  });

  it('numele pasului spune ce are corpul', () => {
    const titles = (type: string, over: AnyRec = {}) => stepsOf(project([corp(type, over)])).map((s) => s.title);
    expect(titles('buc_baza')).toEqual(['PREPARE', 'FRAME', 'CLOSE', 'BACK', 'FEET', 'INSIDE', 'DOORS', 'FINISH_HANDLES']);
    expect(titles('dor_dulap', { bara: true })).toEqual(expect.arrayContaining(['FEET_LEGS', 'INSIDE_BOTH']));
    expect(titles('bir_birou').slice(0, 3)).toEqual(['PREPARE', 'FRAME_DESK', 'CLOSE_DESK']);
  });

  it('desenul fiecarui pas, la toate tipurile: aceeasi scara, ce vine acum mai inchis, nicio cota lipsa', () => {
    for (const type of Object.keys(CABINET_TYPES)) {
      const r = project([corp(type)]), s = stepsOf(r), svgs = assemblyStepSvgs(r.model, r.model.cabinets[0].id, s);
      expect(svgs.length).toBe(s.length);
      svgs.forEach((svg, i) => {
        expect(svg, type).not.toMatch(/NaN|Infinity|undefined/);
        const now = svg.split('fill="#f2bd9f"').length - 1;
        if (s[i].kind !== 'PREPARE') expect(now, `${type} ${s[i].kind}`).toBeGreaterThanOrEqual(s[i].boards.length);
        /* placile puse nu dispar */
        const all = (x: string) => x.split('stroke-linejoin="round"').length - 1;
        if (i && s[i - 1].kind !== 'PREPARE') expect(all(svg)).toBeGreaterThanOrEqual(all(svgs[i - 1]) + s[i].boards.length);
      });
    }
  });

  it('determinist: acelasi model da aceiasi pasi si nu il schimba', () => {
    const r = project([corp('dor_dulap', { sertare: 2, bara: true })]), before = JSON.stringify(r.model);
    expect(stepsOf(r)).toEqual(stepsOf(project([corp('dor_dulap', { sertare: 2, bara: true })])));
    expect(JSON.stringify(r.model)).toBe(before);
  });
});
