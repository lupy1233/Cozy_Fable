/* Registrul intrebarilor firmei (docs/23 §11): fiecare regula are o intrebare, limitele vin din reguli, iar ce se trimite nu pierde nimic. */
import { describe, expect, it } from 'vitest';
import { CONSTRUCTION_LIMITS, constructionOfSections, DERIVED_CONSTRUCTION, minDrawerSide, MOVED_ADVANCED_RULES, START_CONSTRUCTION, type ConstructionRules } from '../src/v2/construction';
import { LIST_LIMITS, MACHINE_LIMITS, START_LIST_RULES, START_MACHINE_RULES } from '../src/production/export-rules';
import * as production from '../src/production/index';
import { OPTIONAL_PRODUCTION_RULES, PRODUCTION_RULE_LIMITS, resolveProductionRules, START_PRODUCTION_RULES } from '../src/production/rules';
import {
  agreeAll, agreeChapter, answerBody, answerProblem, applyAnswers, askedQuestions, changedFields, choicesNow, clipAdvice, currentValue, fieldsNow, firmRules, fromShown, FIRST_QUESTIONS, inputLimits, decidingNow, isGiven, isOldValue, laterBody, lostRunner, MOVED_RULE_QUESTIONS, outgrown, outputsNow, proposedValue,
  QUESTION_CHAPTERS, QUESTION_SAMPLES, questionById, questionOf, questionOrder, questionProblems, questionProgress, QUESTIONS, questionState, readWith, RULES_WITHOUT_QUESTION, shownValue, sideAdvice, startValue, toShown, type Question, type RuleKey,
} from '../src/production/questions';
import { ownProject } from './own-construction';
import { corp } from './production-fixtures';

const q = (id: string): Question => questionById(id)!;
const keysOf = (o: object, base = ''): string[] => Object.entries(o).flatMap(([group, own]) => Object.keys(own as object).map((k) => `${base}${group}.${k}`));
const EVERY_RULE = new Set([
  ...keysOf(START_CONSTRUCTION, 'construction.').filter((p) => !DERIVED_CONSTRUCTION.some((d) => p === `construction.${d}`)),
  ...keysOf(START_PRODUCTION_RULES), ...OPTIONAL_PRODUCTION_RULES, ...keysOf({ lists: START_LIST_RULES, machine: START_MACHINE_RULES }),
]);
const fresh = firmRules({});

describe('registrul', () => {
  it('fiecare regula are exact o intrebare sau e scrisa in „doar in toate cotele”', () => {
    const asked = QUESTIONS.flatMap((x) => x.paths as readonly string[]), all = [...asked, ...RULES_WITHOUT_QUESTION];
    expect(all.filter((p, i) => all.indexOf(p) !== i)).toEqual([]);
    expect(all.filter((p) => !EVERY_RULE.has(p))).toEqual([]);
    expect([...EVERY_RULE].filter((p) => !all.includes(p))).toEqual([]);
  });
  it('id-urile sunt unice si se pot imbrica in mesaje; fiecare capitol are intrebari, in ordinea lui', () => {
    const ids = QUESTIONS.map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.filter((a) => ids.some((b) => b !== a && b.startsWith(`${a}.`)))).toEqual([]);
    expect(ids.every((id) => /^[a-z]+\.[A-Za-z]+$/.test(id))).toBe(true);
    expect([...new Set(QUESTIONS.map((x) => x.chapter))]).toEqual([...QUESTION_CHAPTERS]);
  });
  it('la prima trecere se intreaba putin: ce conteaza la primul corp', () => {
    expect(FIRST_QUESTIONS.map((x) => x.id)).toEqual([
      'carcass.bottom', 'carcass.railWidthMm', 'carcass.backGapMm', 'bands.bodyMm', 'bands.frontMm', 'bands.premillMm', 'bands.where', 'joints.hidden', 'joints.euroHoles', 'joints.endMm', 'shelves.setbackMm', 'shelves.rowMm',
      'fronts.gapMm', 'hinges.endMm', 'hinges.cupCentreMm', 'hinges.fix', 'legs.kitchenMm', 'legs.holes', 'plinth.kind', 'plinth.shortMm',
      /* fara ele, sertarele pleaca fara gaurile glisierei si fara prinderi in cutii */
      'drawers.kind', 'drawers.runner', 'drawers.runnerHoles', 'drawers.boxJoint',
    ]);
  });
  it('limitele, optiunile si sabloanele vin din reguli; pornirea si propunerea trec de ele', () => {
    for (const x of QUESTIONS) for (const f of x.fields) {
      if (f.kind === 'NUMBER' || f.kind === 'NUMBERS' || f.kind === 'HINGES') { expect(f.limits, f.path).toBeDefined(); expect(f.limits![1], f.path).toBeGreaterThan(f.limits![0]); }
      if (f.kind === 'CHOICE') expect(f.choices!.length, f.path).toBeGreaterThan(1);
      if (f.kind === 'CODE' || f.kind === 'CODES') expect(f.pattern, f.path).toBeInstanceOf(RegExp);
      expect(answerProblem(f, startValue(f.path)), `pornire ${f.path}`).toBeNull();
      expect(answerProblem(f, proposedValue(f.path)), `propunere ${f.path}`).toBeNull();
    }
    for (const x of QUESTIONS) expect(questionProblems(x, readWith(fresh)), x.id).toEqual({});
  });
  it('nicio limita nu e scrisa a doua oara: fiecare e chiar randul din tabelul motorului', () => {
    /* tabelul strans al valorilor noi, oriunde ar fi exportat; pana apare, cel cu care se citesc si valorile vechi */
    const typed = (production as { PRODUCTION_INPUT_LIMITS?: typeof PRODUCTION_RULE_LIMITS }).PRODUCTION_INPUT_LIMITS, seen: string[] = [];
    for (const f of QUESTIONS.flatMap((x) => x.fields)) {
      if (f.kind !== 'NUMBER') continue;
      const [root, ...rest] = f.path.split('.'), key = rest.join('.'), table = root === 'construction' ? CONSTRUCTION_LIMITS : root === 'machine' ? MACHINE_LIMITS : root === 'lists' ? LIST_LIMITS : null;
      expect(f.limits, f.path).toBe(table ? (table as Record<string, unknown>)[key] : typed?.[f.path] ?? PRODUCTION_RULE_LIMITS[f.path]);
      if (!table) seen.push(f.path);
    }
    expect(seen).toEqual(expect.arrayContaining(['joinery.seenOffsetMm', 'legs.depthMm', 'runners.depthMm', 'joinery.rafixDepthMm', 'joinery.confirmatEdgeDepthMm']));
    for (const path of Object.keys(PRODUCTION_RULE_LIMITS)) expect(inputLimits(path), path).toBe(typed?.[path] ?? PRODUCTION_RULE_LIMITS[path]);
  });
  it('fiecare optiune si fiecare capat de limita ajunge neschimbat in regulile rezolvate', () => {
    const lands = (path: RuleKey, value: unknown) => {
      const production = applyAnswers({}, { production: path.split('.').reduceRight<unknown>((v, k) => ({ [k]: v }), value) as Record<string, unknown> });
      expect(currentValue(firmRules(production), path), `${path} = ${JSON.stringify(value)}`).toEqual(value);
    };
    for (const x of QUESTIONS) for (const f of x.fields) {
      /* TANDEM 560H nu se mai gaureste pe cutia firmei: vezi „glisiera aleasa mai demult” */
      if (f.kind === 'CHOICE') for (const c of f.choices!) if (c !== 'TANDEM_560H') lands(f.path, c);
      if (f.kind === 'SWITCH') for (const v of [true, false]) lands(f.path, v);
      /* cantul gros nu poate cobori sub cel subtire: capatul lui de jos se incearca separat */
      if (f.kind === 'NUMBER') for (const v of f.path === 'construction.bands.thickMm' ? [f.limits![1]] : f.limits!) lands(f.path, v);
      if (f.kind === 'NUMBERS') lands(f.path, [f.limits![0]]);
    }
    for (const x of QUESTIONS) for (const p of x.presets) for (const [path, value] of Object.entries(p.values)) { expect(x.paths, `${x.id} ${p.id}`).toContain(path); lands(path as RuleKey, value); }
  });
  it('conditiile se uita la reguli care exista si la valori posibile', () => {
    for (const x of QUESTIONS) for (const c of [x.when, ...x.fields.map((f) => f.when)]) {
      if (!c) continue;
      expect(EVERY_RULE.has(c.path), `${x.id}: ${c.path}`).toBe(true);
      const field = questionOf(c.path)?.fields.find((f) => f.path === c.path);
      if (field?.choices) expect(c.is.filter((v) => !field.choices!.includes(String(v))), x.id).toEqual([]);
    }
    /* cotele de langa un raspuns apar doar la alegerea lor */
    expect(fieldsNow(q('joints.visible'), readWith(fresh)).length).toBe(4);
    expect(fieldsNow(q('joints.visible'), readWith(fresh, { 'joinery.seen': 'SAME' })).map((f) => f.path)).toEqual(['joinery.seen']);
    expect(fieldsNow(q('drawers.boxJoint'), readWith(fresh, { 'joinery.boxJoint': 'DOWEL' })).map((f) => f.path)).toEqual(['joinery.boxJoint']);
  });
  it('fiecare corp de proba e folosit; o intrebare fara corp spune in ce intra raspunsul', () => {
    expect(new Set(QUESTIONS.flatMap((x) => x.samples))).toEqual(new Set(QUESTION_SAMPLES));
    for (const x of QUESTIONS) { expect(x.outputs.length, x.id).toBeGreaterThan(0); expect(new Set(x.outputs).size, x.id).toBe(x.outputs.length); }
  });
  it('campurile mutate din „Avansat” au toate intrebarea lor', () => {
    expect(Object.keys(MOVED_RULE_QUESTIONS).sort()).toEqual([...MOVED_ADVANCED_RULES].sort());
    for (const [key, { question, path }] of Object.entries(MOVED_RULE_QUESTIONS)) expect(q(question).paths, key).toContain(path);
  });
});

describe('ce arata o intrebare', () => {
  it('firma noua: pornirea, iar la gaurile legate de o marca propunerea; nimic nu e raspuns', () => {
    expect(shownValue(fresh, 'construction.fronts.gapMm')).toBe(3);
    expect([shownValue(fresh, 'runners.ball'), currentValue(fresh, 'runners.ball')]).toEqual(['MATRIX_UM_A30', 'TEMPLATE']);
    expect([shownValue(fresh, 'hinges.screwDiameterMm'), currentValue(fresh, 'hinges.screwDiameterMm')]).toEqual([8, 2.5]);
    const asked = askedQuestions(fresh).length;
    expect(questionProgress(fresh)).toEqual({ total: asked, answered: 0, later: 0, open: asked, changed: 0 });
    expect(questionProgress(fresh, FIRST_QUESTIONS)).toEqual({ total: 24, answered: 0, later: 0, open: 24, changed: 0 });
    /* fiecare intrebare cu gauri de marca e chiar cea unde propunerea difera de pornire */
    expect(QUESTIONS.filter((x) => x.paths.some((p) => proposedValue(p) !== startValue(p) && typeof startValue(p) !== 'object')).map((x) => [x.id, x.certainty])).toEqual([
      ['joints.visible', 'brand'], ['shelves.fixed', 'brand'], ['hinges.fix', 'brand'], ['legs.holes', 'brand'], ['drawers.runner', 'brand'], ['drawers.boxJoint', 'brand'],
    ]);
  });
  it('regulile de constructie sunt chiar cele ale motorului si ale serverului, cu tot cu ce se deduce din gaurire', () => {
    const production = { construction: { fronts: { gapMm: 4 } }, joinery: { seen: 'CUP25', dowels: 'RAILS', boxJoint: 'DOWEL' }, hand: { backScrewStepMm: 150 }, runners: { ball: 'BALL_45' } }, advanced = { joinery: 'demontabil' };
    expect(firmRules(production, advanced).construction).toEqual(constructionOfSections({ production, advanced }));
    expect(firmRules(production).construction).toMatchObject({ joints: { seen: 'CUP25', dowels: 'RAILS', boxJoint: 'DOWEL' }, carcass: { backScrewStepMm: 150 } });
  });
  it('raspunsul firmei bate; egal cu pornirea e tot raspuns; valoarea veche din „Avansat” se arata, dar nu e raspuns', () => {
    const firm = firmRules({ construction: { fronts: { gapMm: 4 } }, hinges: { endMm: 100 }, runners: { ball: 'TEMPLATE' } }, { frontGapMm: 2, plinthHeightMm: 150 });
    expect([shownValue(firm, 'construction.fronts.gapMm'), questionState(firm, q('fronts.gapMm'))]).toEqual([4, 'ANSWERED']);
    expect(questionState(firm, q('hinges.endMm'))).toBe('ANSWERED');
    expect(changedFields(firm, q('hinges.endMm'))).toEqual([]);
    expect([shownValue(firm, 'construction.legs.otherMm'), isOldValue(firm, 'construction.legs.otherMm'), questionState(firm, q('legs.otherMm'))]).toEqual([150, true, 'OPEN']);
    expect(changedFields(firm, q('legs.otherMm')).map((f) => f.path)).toEqual(['construction.legs.otherMm']);
    expect(shownValue(firm, 'runners.ball')).toBe('TEMPLATE');
    expect(askedQuestions(firm).map((x) => x.id)).not.toContain('drawers.runnerHoles');
    /* ambele fete dintr-o trecere conteaza doar la programele pentru Weeke si Excitech, cele de pornire */
    expect(askedQuestions(fresh).map((x) => x.id)).toContain('machine.passes');
    expect(askedQuestions(firmRules({ machine: { dialect: 'STANDARD' } })).map((x) => x.id)).not.toContain('machine.passes');
    /* pe grila de 32, aleasa in fila cu toate cotele, locul primei prinderi e deja raspuns, iar numarul lor e fix */
    const grid = firmRules({ joinery: { grid: 'SNAP32' } });
    expect(askedQuestions(grid).filter((x) => ['joints.endMm', 'joints.maxStepMm'].includes(x.id)).map((x) => [x.id, questionState(grid, x)])).toEqual([['joints.endMm', 'ANSWERED']]);
    /* profil la metru in loc de plinta din placa: nu are ce sa se taie sau sa se inadeasca; intoarcerea ramane, ii schimba metrii */
    const profile = askedQuestions(firmRules({ construction: { plinth: { kitchen: 'PVC', other: 'PVC' } } })).map((x) => x.id);
    expect(['plinth.kind', 'plinth.setbackKitchenMm', 'plinth.shortMm', 'plinth.returns', 'plinth.lengths'].filter((id) => profile.includes(id))).toEqual(['plinth.kind', 'plinth.setbackKitchenMm', 'plinth.returns']);
    /* mastile pana la podea opresc plinta doar la fata bifata ca vazuta: comoda libera, fara bifa, isi intoarce plinta mai departe */
    expect(askedQuestions(firmRules({ construction: { panels: { toFloor: true } } })).map((x) => x.id)).toContain('plinth.returns');
    /* corpul cu excentrice: euro-suruburile raman doar in cutia de sertar */
    const cams = (boxJoint: string) => askedQuestions(firmRules({ construction: { joints: { screw: 'CAM' } }, joinery: { boxJoint } })).map((x) => x.id);
    expect([cams('MINIFIX').includes('joints.euroHoles'), cams('DOWEL').includes('joints.euroHoles'), cams('MINIFIX').includes('joints.visible')]).toEqual([true, false, false]);
  });
  it('sertarul: glisierele care se pot alege urmeaza cutia; cu alta cutie, glisiera confirmata se intreaba din nou', () => {
    const runner = q('drawers.runner'), of = (production: unknown) => { const firm = firmRules(production), read = readWith(firm); return fieldsNow(runner, read).map((f) => [f.path, shownValue(firm, f.path), ...choicesNow(f, read)]); };
    expect(of({})).toEqual([['runners.ball', 'MATRIX_UM_A30', 'TEMPLATE', 'MATRIX_UM_A30']]);
    expect(of({ construction: { drawers: { box: 'BALL' } } })).toEqual([['runners.ball', 'TEMPLATE', 'TEMPLATE', 'BALL_45']]);
    expect(of({ construction: { drawers: { box: 'METAL' } } }).map(([path, shown]) => [path, shown])).toEqual([['runners.box', 'TEMPLATE']]);
    const firm = firmRules({ construction: { drawers: { box: 'HIDDEN' } }, runners: { ball: 'MATRIX_UM_A30', depthMm: 13 } });
    expect(answerBody(firm, q('drawers.kind'), readWith(firm, { 'construction.drawers.box': 'BALL' }))).toEqual({ production: { construction: { drawers: { box: 'BALL' } } }, unset: ['runners.ball'] });
    expect(answerBody(firm, q('drawers.kind')).unset).toBeUndefined();
    expect(answerBody(fresh, q('drawers.kind'), readWith(fresh, { 'construction.drawers.box': 'BALL' })).unset).toBeUndefined();
    /* cotele cutiei pe glisiere ascunse se intreaba doar la cutia aceea */
    expect(askedQuestions(firmRules({ construction: { drawers: { box: 'BALL' } } })).filter((x) => x.chapter === 'drawers').map((x) => x.id)).toEqual(['drawers.kind', 'drawers.runner', 'drawers.boxJoint']);
    expect(askedQuestions(firmRules({ construction: { drawers: { box: 'METAL' } } })).filter((x) => x.chapter === 'drawers').map((x) => x.id)).toEqual(['drawers.kind', 'drawers.runner']);
  });
  it('glisiera aleasa mai demult, pe care cutia de acum nu o primeste: se intreaba din nou, cu ce se face acum si cu motivul', () => {
    const firm = firmRules({ runners: { ball: 'TANDEM_560H' } }), runner = q('drawers.runner');
    expect([lostRunner(firm), questionState(firm, runner), currentValue(firm, 'runners.ball'), shownValue(firm, 'runners.ball')]).toEqual(['TANDEM_560H', 'OPEN', 'TEMPLATE', 'MATRIX_UM_A30']);
    /* cutia confirmata asa cum e nu sterge urma ei: motivul se vede la intrebarea urmatoare; raspunsul la ea o inlocuieste */
    const box = applyAnswers(firm.stored, answerBody(firm, q('drawers.kind')));
    expect(lostRunner(firmRules(box))).toBe('TANDEM_560H');
    expect(applyAnswers(box, answerBody(firmRules(box), runner))).toMatchObject({ runners: { ball: 'MATRIX_UM_A30' } });
    /* „toate sunt ale noastre” nu ii da pe ascuns gaurile alteia: ramane intrebarea ei */
    const all = agreeAll(firm);
    expect([all.left.map((x) => x.id), currentValue(firmRules(applyAnswers(firm.stored, all.body)), 'runners.ball')]).toEqual([['drawers.runner'], 'TEMPLATE']);
    expect(agreeAll(fresh).left).toEqual([]);
    /* o glisiera buna pentru cutia ei, una dupa sablon sau laterale de metal: nimic de spus */
    for (const production of [{}, { runners: { ball: 'MATRIX_UM_A30' } }, { runners: { ball: 'BALL_45' } }, { runners: { ball: 'TEMPLATE' } }, { construction: { drawers: { box: 'METAL' } }, runners: { ball: 'TANDEM_560H' } }, { runners: { ball: 'alta' } }]) expect(lostRunner(firmRules(production)), JSON.stringify(production)).toBeNull();
  });
  it('laterala de sertar: cea mai mica e cea pe care o face motorul; propunerea e deja ridicata la ea, iar una mai mica nu se scrie', () => {
    const sides = 'construction.drawers.sideHeightsMm', x = q(sides.replace('construction.', '')), least = minDrawerSide(START_CONSTRUCTION);
    const limits = (firm: ReturnType<typeof firmRules>) => fieldsNow(x, readWith(firm))[0].limits, typed = (firm: ReturnType<typeof firmRules>, list: number[]) => questionProblems(x, readWith(firm, { [sides]: list }));
    expect(START_CONSTRUCTION.drawers.sideHeightsMm[0]).toBe(least);
    for (const list of [startValue(sides), proposedValue(sides), shownValue(fresh, sides)]) expect(list).toEqual([least, 200, 400]);
    expect([limits(fresh)![0], typed(fresh, [60, 200]), typed(fresh, [least, 200])]).toEqual([least, { [sides]: 'RANGE' }, {}]);
    expect([isOldValue(fresh, sides), changedFields(fresh, x)]).toEqual([false, []]);
    /* fundul mai sus cere o laterala mai inalta: tot dupa motor */
    const higher = firmRules({ construction: { drawers: { bottomLiftMm: 14 } } });
    expect([shownValue(higher, sides), limits(higher)![0], isOldValue(higher, sides), changedFields(higher, x)]).toEqual([[least + 3, 200, 400], least + 3, false, []]);
    /* ce a salvat firma se arata cum l-a scris ea */
    const saved = firmRules({ construction: { drawers: { sideHeightsMm: [60, 200] } } });
    expect([shownValue(saved, sides), questionState(saved, x), outgrown(saved, x).map((f) => f.path)]).toEqual([[60, 200], 'ANSWERED', [sides]]);
    expect(outgrown(fresh, x)).toEqual([]);
  });
  it('60 si cea mai mica posibila dau acelasi sertar: propunerea nu schimba nimic', () => {
    const made = (sideHeightsMm: number[]) => ownProject([corp('buc_sertare', { latime: 600, inaltime: 750, adancime: 530, sertare: 5, optiuni: { tipSertar: 'bile' } })], { construction: { drawers: { sideHeightsMm } } }).model.parts;
    expect(made([60, 200, 400])).toEqual(made([minDrawerSide(START_CONSTRUCTION), 200, 400]));
    expect(made([60, 200, 400]).some((p) => p.width === minDrawerSide(START_CONSTRUCTION))).toBe(true);
  });
  it('fundul cutiei mutat mai sus: se spune cand o laterala scrisa de firma ramane prea joasa', () => {
    const lift = 'construction.drawers.bottomLiftMm', x = q('drawers.boxSizes'), least = minDrawerSide(START_CONSTRUCTION), firm = firmRules({ construction: { drawers: { sideHeightsMm: [least, 200] } } });
    expect(sideAdvice(firm, x, readWith(firm))).toBeNull();
    expect(sideAdvice(firm, x, readWith(firm, { [lift]: 14 }))).toEqual({ lowest: least, least: least + 3 });
    /* nescrise de firma: urmeaza singure fundul */
    expect(sideAdvice(fresh, x, readWith(fresh, { [lift]: 14 }))).toBeNull();
    expect(sideAdvice(firm, q('drawers.kind'), readWith(firm, { [lift]: 14 }))).toBeNull();
    expect(sideAdvice(firm, x, readWith(firm, { [lift]: 'x' }))).toBeNull();
  });
  it('cantul intra in programe doar cand se gaureste inainte de cant', () => {
    const at = (programSize: string) => outputsNow(q('bands.bodyMm'), readWith(firmRules({ files: { programSize } })));
    expect(at('CUT')).toEqual(['CUT', 'DRILL', 'SHEETS', 'SUPPLIES']);
    expect(at('FINISHED')).toEqual(['CUT', 'SHEETS', 'SUPPLIES']);
  });
  it('un raspuns pe jumatate ramane deschis; „nu stiu” e mai tarziu pana la raspuns', () => {
    const half = firmRules({ shelves: { frontMm: 50 }, later: ['shelves.rowMm', 'necunoscuta'] });
    expect(questionState(half, q('shelves.rowMm'))).toBe('LATER');
    expect(questionState(firmRules({ shelves: { frontMm: 50 } }), q('shelves.rowMm'))).toBe('OPEN');
    expect(questionState(firmRules({ shelves: { frontMm: 50, rearMm: 40 }, later: ['shelves.rowMm'] }), q('shelves.rowMm'))).toBe('ANSWERED');
    expect(questionProgress(half).later).toBe(1);
  });
  it('date stricate nu strica ecranul', () => {
    for (const bad of [null, 'text', [], { construction: 'x', later: 'da', joinery: null }, { later: [1, null, 'legs.kitchenMm'] }]) expect(questionProgress(firmRules(bad)).answered).toBe(0);
  });
  it('intai intrebarile primului corp, apoi restul', () => {
    const order = questionOrder(fresh), firstEnds = order.findIndex((x) => !x.first);
    expect(order.slice(firstEnds).every((x) => !x.first)).toBe(true);
    expect(order[0].id).toBe('carcass.bottom');
    expect(new Set(order.map((x) => x.id)).size).toBe(askedQuestions(fresh).length);
  });
  it('rostul si spatele se intreaba pe o latura, balamaua la centrul gaurii', () => {
    const read = readWith(fresh), field = (path: RuleKey) => questionOf(path)!.fields.find((f) => f.path === path)!;
    const gap = field('construction.fronts.gapMm'), cup = field('hinges.cupEdgeMm'), leg = field('construction.legs.kitchenMm');
    expect([toShown(gap, 3, read), fromShown(gap, 1.5, read)]).toEqual([1.5, 3]);
    expect([toShown(cup, 5.5, read), fromShown(cup, 22.5, read)]).toEqual([23, 5]);
    expect([toShown(leg, 120, read), fromShown(leg, 120, read)]).toEqual([120, 120]);
    const small = firmRules({ hinges: { cupDiameterMm: 26 } });
    expect(toShown(cup, 5.5, readWith(small))).toBe(18.5);
  });
});

describe('ce se trimite', () => {
  it('un raspuns scrie toate cotele care conteaza, si cand sunt ca la pornire', () => {
    expect(answerBody(fresh, q('fronts.gapMm'))).toEqual({ production: { construction: { fronts: { gapMm: 3 } } } });
    expect(answerBody(fresh, q('hinges.fix'))).toEqual({ production: { hinges: { screwPattern: 'P45_95', screwDiameterMm: 8, screwDepthMm: 13 } } });
    expect(answerBody(fresh, q('hinges.fix'), readWith(fresh, { 'hinges.screwPattern': 'NONE' }))).toEqual({ production: { hinges: { screwPattern: 'NONE' } } });
    expect(answerBody(fresh, q('machine.bits'), readWith(fresh, { 'machine.drills': [8, 5, 5, 35] })).production).toEqual({ machine: { drills: [5, 8, 35], edgeDrills: [4.5, 5, 8] } });
    expect(answerBody(fresh, q('drawers.backFreeMm'), readWith(fresh, { 'construction.drawers.lengthsMm': [300, 500] })).production).toEqual({ construction: { drawers: { clearanceMm: 18, lengthsMm: [500, 300] } } });
  });
  it('raspunsul o scoate din „mai tarziu”; „nu stiu” o pune o singura data si nu scrie nicio cota', () => {
    const firm = firmRules({ later: ['fronts.gapMm', 'legs.count'] });
    expect(answerBody(firm, q('fronts.gapMm')).later).toEqual(['legs.count']);
    expect(answerBody(firm, q('hinges.endMm')).later).toBeUndefined();
    expect(laterBody(firm, q('fronts.gapMm'))).toEqual({ production: {}, later: ['fronts.gapMm', 'legs.count'] });
    expect(laterBody(firm, q('hinges.endMm')).later).toEqual(['fronts.gapMm', 'legs.count', 'hinges.endMm']);
  });
  it('„toate din capitol”: doar cele sigure; ce tine de o marca ramane de intrebat; un raspuns dat nu se atinge', () => {
    const firm = firmRules({ hinges: { endMm: 90 }, later: ['hinges.cupCentreMm'] }), { body, agreed, left } = agreeChapter(firm, 'doors');
    expect(left.map((x) => x.id)).toEqual(['hinges.fix']);
    expect(agreed.map((x) => x.id)).toEqual(['fronts.gapMm', 'fronts.oneDoorUpToMm', 'fronts.biggest', 'hinges.count', 'hinges.cupCentreMm']);
    expect(body).toEqual({ production: { construction: { fronts: START_CONSTRUCTION.fronts, drawers: { maxWidthMm: 1000 }, hinges: { byHeight: START_CONSTRUCTION.hinges.byHeight } }, hinges: { cupEdgeMm: 5.5 } }, later: [] });
  });
  it('„toate raspunsurile propuse sunt ale noastre”: totul raspuns dintr-o cerere, cu gaurile de marca pornite', () => {
    const { body, left, agreed } = agreeAll(fresh), firm = firmRules(applyAnswers({}, body));
    expect(left).toEqual([]);
    expect(agreed.length).toBe(askedQuestions(fresh).length);
    expect(questionProgress(firm)).toMatchObject({ open: 0, later: 0, changed: 0 });
    expect(firm.rules).toMatchObject({ joinery: { seen: 'CUP25', fixedShelf: 'RAFIX20', boxJoint: 'MINIFIX' }, hinges: { screwPattern: 'P45_95', screwDiameterMm: 8, screwDepthMm: 13 }, runners: { ball: 'MATRIX_UM_A30' }, legs: { holes: 'AXILO_PRESS' } });
    /* laterala cea mai joasa pleaca asa cum o face motorul, nu cu cota din lista pe care ar ridica-o singur; prinderile legate de o marca
       ajung si in regulile dupa care se cumpara, nu doar in gauri */
    expect(firm.construction).toEqual({
      ...START_CONSTRUCTION, joints: { ...START_CONSTRUCTION.joints, seen: 'CUP25', fixedShelf: 'RAFIX20', boxJoint: 'MINIFIX' },
      drawers: { ...START_CONSTRUCTION.drawers, sideHeightsMm: [minDrawerSide(START_CONSTRUCTION), 200, 400] },
    } satisfies ConstructionRules);
    /* restul gauririi ramane ca la pornire: cele nescrise nu se schimba pe ascuns */
    const plain = resolveProductionRules({}, { construction: START_CONSTRUCTION });
    for (const p of RULES_WITHOUT_QUESTION) expect(currentValue(firm, p), p).toEqual(currentValue({ ...fresh, rules: plain }, p));
  });
  it('inainte de „toate”: cotele din care ies pretul si gaurile, fiecare cu intrebarea ei; ce a scris firma nu se mai arata', () => {
    const shown = (stored: Record<string, unknown>) => decidingNow(firmRules(stored)).map((d) => d.path);
    expect(decidingNow(fresh).map((d) => [d.path, d.question?.id ?? null])).toEqual([
      ['construction.bands.thinMm', 'bands.bodyMm'], ['construction.bands.thickMm', 'bands.frontMm'], ['construction.fronts.gapMm', 'fronts.gapMm'],
      ['joinery.confirmatFaceDiameterMm', 'joints.euroHoles'], ['hinges.plateSetbackMm', null], ['construction.drawers.rowMm', 'drawers.boxSizes'],
    ]);
    expect(RULES_WITHOUT_QUESTION).toContain('hinges.plateSetbackMm');
    /* fiecare cu intrebare e chiar printre raspunsurile care se salveaza */
    const saved = agreeAll(fresh).agreed;
    for (const d of decidingNow(fresh)) if (d.question) expect(saved).toContain(d.question);
    /* alta prindere (si la cutia de sertar), fara gaurile placutei, sertar cu bile: cotele lor nu mai hotarasc nimic */
    expect(shown({ construction: { joints: { screw: 'CAM' }, drawers: { box: 'BALL' } }, joinery: { boxJoint: 'DOWEL' }, hinges: { plate: 'NONE' } })).toEqual(['construction.bands.thinMm', 'construction.bands.thickMm', 'construction.fronts.gapMm']);
    expect(shown({ construction: { bands: { thinMm: 1 } }, hinges: { plateSetbackMm: 37 } })).not.toEqual(expect.arrayContaining(['construction.bands.thinMm']));
    expect(shown(applyAnswers({}, agreeAll(fresh).body))).toEqual(['hinges.plateSetbackMm']);
  });
  it('alt cant dupa „toate”: codurile confirmate asa cum erau propuse merg cu el; un cod scris de firma ramane al ei', () => {
    const thinner = (firm: ReturnType<typeof firmRules>) => answerBody(firm, q('bands.bodyMm'), readWith(firm, { 'construction.bands.thinMm': 0.4 })).production;
    const all = firmRules(agreeAll(fresh).body.production);
    expect([isGiven(all, 'lists.bandThin'), currentValue(all, 'lists.bandThin')]).toEqual([true, '22/1_PREF1']);
    expect(thinner(all)).toEqual({ construction: { bands: { thinMm: 0.4 } }, lists: { bandThin: '22/0.4_PREF1' } });
    const after = firmRules(applyAnswers(all.stored, { production: thinner(all) }));
    expect([questionState(after, q('lists.bandCodes')), changedFields(after, q('lists.bandCodes'))]).toEqual(['ANSWERED', []]);
    expect(changedFields(after, q('bands.bodyMm')).map((f) => f.path)).toEqual(['construction.bands.thinMm']);
    /* freza intra in toate trei */
    const flat = answerBody(all, q('bands.premillMm'), readWith(all, { 'construction.bands.premillMm': 0 })).production;
    expect(flat).toEqual({ construction: { bands: { premillMm: 0 } }, lists: { bandThin: '22/1', bandThick: '22/2', bandDouble: '42/2' } });
    const own = firmRules(applyAnswers(all.stored, { production: { lists: { bandThin: 'ABS_1' } } }));
    expect(thinner(own)).toEqual({ construction: { bands: { thinMm: 0.4 } } });
    /* nescris de firma: il face motorul, nu se trimite nimic in plus */
    expect(thinner(fresh)).toEqual({ construction: { bands: { thinMm: 0.4 } } });
  });
  it('„toate” nu sterge ce a raspuns firma si nu intreaba ce nu mai conteaza', () => {
    const stored = { construction: { fronts: { gapMm: 4 }, drawers: { box: 'BALL' } }, runners: { ball: 'TEMPLATE' }, joinery: { system: 'ECCENTRIC' }, altceva: { x: 1 }, later: ['legs.count'] }, before = structuredClone(stored);
    const next = applyAnswers(stored, agreeAll(firmRules(stored)).body);
    expect(next).toMatchObject({ construction: { fronts: { gapMm: 4 } }, runners: { ball: 'TEMPLATE' }, joinery: { system: 'ECCENTRIC' }, altceva: { x: 1 }, later: [] });
    expect((next.construction as Record<string, unknown>).drawers).toEqual({ box: 'BALL', maxWidthMm: 1000 });
    expect(stored).toEqual(before);
    /* schimbate: rostul, cutia si prinderea aleasa mai demult in fila cu toate cotele */
    expect(questionProgress(firmRules(next))).toMatchObject({ open: 0, later: 0, changed: 3 });
  });
  it('sectiunea de dupa salvare: se imbina cheie cu cheie, `unset` sterge doar raspunsul lui', () => {
    const stored = { construction: { fronts: { gapMm: 4, oneDoorUpToMm: 600 }, legs: { kitchenMm: 100 } }, hinges: { endMm: 90 } };
    expect(applyAnswers(stored, { production: { hinges: { cupEdgeMm: 5 }, machine: { drills: [5] } }, unset: ['construction.fronts.gapMm', 'construction.legs.kitchenMm', 'legs.frontMm'] }))
      .toEqual({ construction: { fronts: { oneDoorUpToMm: 600 } }, hinges: { endMm: 90, cupEdgeMm: 5 }, machine: { drills: [5] } });
    expect(isGiven(firmRules(applyAnswers(stored, { production: {}, unset: ['hinges.endMm'] })), 'hinges.endMm')).toBe(false);
  });
});

describe('verificarea unui raspuns', () => {
  const problems = (id: string, draft: Partial<Record<RuleKey, unknown>>) => Object.values(questionProblems(q(id), readWith(fresh, draft)));
  it('gol, in afara limitelor, lista prea lunga, cod gresit', () => {
    expect(problems('legs.kitchenMm', { 'construction.legs.kitchenMm': null })).toEqual(['EMPTY']);
    expect(problems('legs.kitchenMm', { 'construction.legs.kitchenMm': 12 })).toEqual(['RANGE']);
    expect(problems('machine.bits', { 'machine.drills': [] })).toEqual(['EMPTY']);
    expect(problems('machine.bits', { 'machine.drills': Array.from({ length: 30 }, (_, i) => i + 1) })).toEqual(['TOO_MANY']);
    expect(problems('machine.bits', { 'machine.drills': [5, 90] })).toEqual(['RANGE']);
    /* o numarare e numar intreg; o cota poate avea zecimale */
    expect(problems('shelves.fixedCount', { 'construction.shelves.fixedTall': 1.5 })).toEqual(['RANGE']);
    expect(problems('shelves.fixedCount', { 'construction.shelves.fixedTall': 0, 'construction.shelves.fixedColumn': 6 })).toEqual([]);
    expect(problems('legs.kitchenMm', { 'construction.legs.kitchenMm': 102.5 })).toEqual([]);
    expect(problems('lists.bandCodes', { 'lists.bandThin': 'cant alb' })).toEqual(['CODE']);
    expect(problems('lists.partCodes', { 'lists.codes': { ...START_LIST_RULES.codes, BOTTOM: 'fund' } })).toEqual(['CODE']);
    expect(problems('lists.partCodes', { 'lists.codes': { ...START_LIST_RULES.codes, SIDE_LEFT: 'PL', SIDE_RIGHT: 'PL_DR 59D' } })).toEqual([]);
  });
  it('treptele de balamale urca, iar ultima e „peste”; cotele pereche nu se intrec', () => {
    const rows = (...r: [number | null, number][]) => ({ 'construction.hinges.byHeight': r.map(([maxHeightMm, hinges]) => ({ maxHeightMm, hinges })) });
    expect(problems('hinges.count', rows([900, 2], [null, 3]))).toEqual([]);
    expect(problems('hinges.count', rows([1600, 3], [900, 2], [null, 4]))).toEqual(['STEPS']);
    expect(problems('hinges.count', rows([900, 2], [1600, 3]))).toEqual(['STEPS']);
    expect(problems('hinges.count', rows([900, 2.5], [null, 3]))).toEqual(['RANGE']);
    expect(problems('bands.frontMm', { 'construction.bands.thickMm': 0.8 })).toEqual(['THIN_THICK']);
    expect(problems('machine.maxDrillMm', { 'machine.maxWidthMm': 300 })).toEqual([]);
    /* gaura din capat cat cea prin placa: surubul nu ar tine in nimic */
    expect(problems('joints.euroHoles', { 'joinery.confirmatEdgeDiameterMm': 8 })).toEqual(['SCREW_HOLD']);
    expect(problems('joints.euroHoles', { 'joinery.confirmatFaceDiameterMm': 5, 'joinery.confirmatEdgeDiameterMm': 7 })).toEqual(['SCREW_HOLD']);
    expect(problems('joints.euroHoles', { 'joinery.confirmatEdgeDiameterMm': 7.5 })).toEqual([]);
  });
  it('plinta si picioarele din fata: sfatul apare doar cand firma a scris ea cota picioarelor si clipsul nu mai ajunge', () => {
    const advice = (production: unknown, id: string, draft: Partial<Record<RuleKey, unknown>> = {}) => { const firm = firmRules(production); return clipAdvice(firm, q(id), readWith(firm, draft)); };
    /* fara cota scrisa, picioarele urmeaza plinta */
    expect(currentValue(firmRules({ construction: { plinth: { setbackKitchenMm: 50 } } }), 'legs.frontMm')).toBe(110);
    expect(advice({}, 'plinth.setbackKitchenMm', { 'construction.plinth.setbackKitchenMm': 50 })).toBeNull();
    expect(advice({ legs: { frontMm: 130 } }, 'plinth.setbackKitchenMm')).toBeNull();
    expect(advice({ legs: { frontMm: 130 } }, 'plinth.setbackKitchenMm', { 'construction.plinth.setbackKitchenMm': 50 })).toEqual({ legMm: 130, wantedMm: 110 });
    expect(advice({ legs: { frontMm: 130, frontOtherMm: 65 } }, 'plinth.setbackOtherMm', { 'construction.plinth.setbackOtherMm': 7 })).toBeNull();
    expect(advice({ legs: { frontMm: 130 } }, 'legs.kitchenMm')).toBeNull();
    expect(advice({ legs: { frontMm: 130 } }, 'plinth.setbackKitchenMm', { 'construction.plinth.setbackKitchenMm': null })).toBeNull();
  });
});
