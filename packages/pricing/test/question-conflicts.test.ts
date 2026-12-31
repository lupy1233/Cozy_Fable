/* Raspunsul unei intrebari ajunge chiar in gauri, orice ar mai fi salvat firma (docs/23 §11): regulile din fila cu toate cotele, scrise din
   26 decembrie, setarile vechi din „Avansat” si celelalte raspunsuri. Se pastreaza valoarea veche, se raspunde altfel, iar corpul de proba
   trebuie sa se schimbe ca la o firma fara ea. O regula noua care ar castiga pe ascuns pica aici, cu numele ei. */
import { describe, expect, it } from 'vitest';
import { buildProduction } from '../src/production/model';
import {
  agreeAll, answerBody, applyAnswers, choicesNow, conditionPaths, currentValue, fieldsNow, firmRules, isAsked, isGiven, isOldValue, lostRunner, olderRule, questionById, QUESTIONS, questionState, readWith, sameAnswer, shelfRowAdvice, shownValue, usedNow, withoutRails,
  type FirmRules, type Question, type QuestionField, type QuestionSample, type ReadAnswer, type RuleKey,
} from '../src/production/questions';
import {
  BALL_RUNNERS, BOX_JOINTS, BOX_RUNNERS, CAM_FACES, DOWEL_MODES, DRAWER_HANDLE_POSITIONS, FLIP_AXES, HANDLE_MODES, HINGE_PLATES, HINGE_SCREW_PATTERNS, JOINERY_SYSTEMS, JOINT_GRIDS, LEG_HOLES, PRODUCTION_RULE_LIMITS, PROGRAM_SIZES, RAIL_HOLES, SHELF_HOLE_MODES,
  START_PRODUCTION_RULES, type ProductionRulesInput,
} from '../src/production/rules';
import type { ProductionModel } from '../src/production/types';
import { ownRecipes } from '../src/v2/catalog-rows';
import { resolveLegacyCatalog } from '../src/v2/catalog-v1';
import { applyConstruction, constructionOfSections, type ConstructionRules } from '../src/v2/construction';
import { AZI, clona } from './harness.mjs';
import { catalog } from './own-construction';
import { corp } from './production-fixtures';

type AnyRec = Record<string, any>;
const under = { soclu: 'plinta', subBlat: true }, plinth = { soclu: 'plinta' };
const base = () => corp('buc_baza', { latime: 600, inaltime: 750, adancime: 530, usi: 1, polite: 1, optiuni: { ...under, lateralaVazutaSt: true, umplereDr: 50 } });
const CABINETS: Record<QuestionSample, [room: string, cabinet: AnyRec]> = {
  base: ['bucatarie', base()], seen: ['bucatarie', base()],
  wide: ['bucatarie', corp('buc_baza', { latime: 1000, inaltime: 750, adancime: 530, usi: 2, polite: 1, optiuni: under })],
  drawers: ['bucatarie', corp('buc_sertare', { latime: 600, inaltime: 750, adancime: 530, sertare: 3, optiuni: { ...under, tipSertar: 'bile' } })],
  sink: ['bucatarie', corp('buc_chiuveta', { latime: 800, inaltime: 750, adancime: 530, usi: 2, optiuni: under })],
  lift: ['bucatarie', corp('buc_suspendat_clapeta', { latime: 600, inaltime: 360, adancime: 320, usi: 1 })],
  oven: ['bucatarie', corp('buc_coloana', { latime: 600, inaltime: 2140, adancime: 560, usi: 2, polite: 2, optiuni: { ...plinth, usiStivuite: true, nisa: 600 } })],
  chest: ['dormitor', corp('dor_comoda', { latime: 1000, inaltime: 800, adancime: 450, sertare: 3, optiuni: { ...plinth, tipSertar: 'bile' } })],
  tall: ['dormitor', corp('dor_dulap', { latime: 800, inaltime: 2320, adancime: 580, usi: 2, polite: 4, optiuni: { ...plinth, lateralaVazutaDr: true } })],
};
/** corpul de proba, facut dupa regulile salvate ale firmei; `advanced` = sectiunea „Avansat”, `options` = ce s-a ales doar pe corpul lui */
function made(section: AnyRec, sample: QuestionSample, advanced?: AnyRec, options?: AnyRec): ProductionModel {
  const [tip, given] = CABINETS[sample], resolved = resolveLegacyCatalog(clona(catalog) as never, { recipeSet: 'v2' } as never) as AnyRec;
  applyConstruction(resolved.rules, constructionOfSections({ production: section, advanced }));
  resolved.recipes = ownRecipes(resolved.recipes, undefined, resolved.rules.construction as ConstructionRules);
  /* ca un corp nou al firmei: la laterale de metal, sertarele lui sunt chiar acelea */
  const metal = given.sertare && resolved.rules.construction.drawers.box === 'METAL', cabinet = { ...given, optiuni: { ...given.optiuni, ...(metal ? { tipSertar: 'tandembox' } : {}), ...options } };
  return buildProduction(clona({ camere: [{ id: 'r', nume: 'R', tip }], extra: [], ajustari: {}, corpuri: [{ ...cabinet, id: 'k1', cameraId: 'r' }] }), clona(catalog) as AnyRec, { azi: AZI, resolved }, section as ProductionRulesInput);
}
const seen = new Map<string, string>();
/** tot ce se vede din regula: placile, cantul, gaurile si locul feroneriei */
function look(section: AnyRec, sample: QuestionSample, advanced?: AnyRec): string {
  const key = JSON.stringify([sample, section, advanced ?? null]), old = seen.get(key);
  if (old !== undefined) return old;
  const m = made(section, sample, advanced), now = JSON.stringify([m.parts.map((p) => [p.length, p.width, p.thickness, p.edges, p.ops]), m.cabinets.map((c) => [c.plinth, c.hardware])]);
  seen.set(key, now);
  return now;
}
const holesFor = (m: ProductionModel, purpose: string) => m.parts.reduce((n, p) => n + p.ops.filter((o) => o.kind === 'HOLE' && o.purpose === purpose).length, 0);

const nested = (path: string, value: unknown): AnyRec => path.split('.').reduceRight<unknown>((v, k) => ({ [k]: v }), value) as AnyRec;
const all = (values: Record<string, unknown>): AnyRec => Object.entries(values).reduce<AnyRec>((o, [path, value]) => applyAnswers(o, { production: nested(path, value) }), {});
const answer = (firm: FirmRules, q: Question, values: Partial<Record<RuleKey, unknown>>): AnyRec => applyAnswers(firm.stored, answerBody(firm, q, readWith(firm, values)));
/** alt raspuns la un camp */
function other(f: QuestionField, read: ReadAnswer): unknown {
  const v = read(f.path) as any;
  switch (f.kind) {
    case 'CHOICE': return choicesNow(f, read).find((c) => c !== v);
    case 'SWITCH': return !v;
    case 'NUMBER': { const [min, max] = f.limits!, step = f.unit === null ? 1 : Math.max(1, Math.round((max - min) / 8)); return v + step <= max ? v + step : v - step; }
    case 'NUMBERS': return v.length > 1 ? v.slice(0, -1) : undefined;
    case 'HINGES': return v.map((r: AnyRec) => ({ ...r, hinges: r.hinges + 1 }));
    default: return undefined;
  }
}
/** intrebarile care, cu ce e salvat, se pun si se salveaza fara sa schimbe ceva la corpul lor, desi la o firma obisnuita ar schimba.
    Randurile de cant pe piese raman toate la vedere, si cele ale unei piese pe care corpul de proba nu o are */
function deadAnswers(stored: AnyRec, fresh: AnyRec, own: string, advanced?: AnyRec): string[] {
  const firm = firmRules(stored, advanced), clean = firmRules(fresh), read = readWith(firm);
  return QUESTIONS.filter((q) => q.samples.length && !q.paths.includes(own as RuleKey) && isAsked(firm, q) && isAsked(clean, q)).flatMap((q) => fieldsNow(q, read).filter((f) => !/^construction\.bands\.(?!.*Mm$)/.test(f.path)).flatMap((f) => {
    const now = read(f.path), then = other(f, read);
    if (then === undefined || !fieldsNow(q, readWith(clean)).some((x) => x.path === f.path)) return [];
    const moves = (who: FirmRules, adv?: AnyRec) => q.samples.some((s) => look(answer(who, q, { [f.path]: now }), s, adv) !== look(answer(who, q, { [f.path]: then }), s, adv));
    return moves(firm, advanced) || !moves(clean) ? [] : [`${q.id}: ${f.path}`];
  }));
}
const ANSWERED = applyAnswers({}, agreeAll(firmRules({})).body);

/* ce se putea salva in fila cu toate cotele: fiecare alegere pe rand, apoi toate cotele deodata */
const OLD_CHOICES: Record<string, readonly string[]> = {
  'joinery.system': JOINERY_SYSTEMS, 'joinery.grid': JOINT_GRIDS, 'joinery.dowels': DOWEL_MODES, 'joinery.camFace': CAM_FACES, 'joinery.boxJoint': BOX_JOINTS, 'shelves.holes': SHELF_HOLE_MODES, 'hinges.screwPattern': HINGE_SCREW_PATTERNS, 'hinges.plate': HINGE_PLATES,
  'runners.ball': BALL_RUNNERS, 'runners.box': BOX_RUNNERS, 'handles.holes': HANDLE_MODES, 'handles.drawer': DRAWER_HANDLE_POSITIONS, 'rails.holes': RAIL_HOLES, 'legs.holes': LEG_HOLES, 'files.flipAxis': FLIP_AXES, 'files.programSize': PROGRAM_SIZES,
};
const startOf = (path: string) => { const [group, key] = path.split('.'); return (START_PRODUCTION_RULES as unknown as AnyRec)[group!]?.[key!]; };
const OLD_NUMBERS = Object.fromEntries(Object.entries(PRODUCTION_RULE_LIMITS).filter(([path]) => !path.startsWith('hand.') && !isAskedPath(path)).map(([path, [min, max]]) => { const v = Number(startOf(path) ?? min), step = Math.max(1, Math.round((max - min) / 6)); return [path, v + step <= max ? v + step : v - step]; }));
function isAskedPath(path: string): boolean { return QUESTIONS.some((q) => q.paths.includes(path as RuleKey)); }
/* setarile din „Avansat” care vorbesc despre acelasi corp */
const ADVANCED: Record<string, unknown> = {
  worktopRails: false, frontGapMm: 6, compartmentMaxMm: 700, plinthHeightKitchenMm: 100, plinthHeightMm: 140, plinthOtherRooms: 'front', joinery: 'demontabil', endPanelExtraMm: 40, hingesByHeight: [{ maxHeightMm: null, hinges: 4 }],
  drawerBoxHeightMm: 170, drawerDepthClearanceMm: 90, ballSlideLengths: [300, 400], boxSystemLengths: [300, 400], drawerHeightUnderDoorsMm: 200, stackedGapMm: 9, fillerMaxMm: 60,
};

describe('raspunsul castiga', () => {
  it.each(Object.entries(OLD_CHOICES).map(([path, options]) => [path, options] as const))('peste ce era salvat la %s', (path, options) => {
    for (const option of options) {
      const old = nested(path, option), agreed = applyAnswers(old, agreeAll(firmRules(old)).body), firm = firmRules(agreed);
      /* glisiera altei cutii tine in loc gaurile sertarului pana se raspunde la intrebarea ei, ceea ce si spune ea */
      const stored = lostRunner(firm) ? answer(firm, questionById('drawers.runner')!, {}) : agreed;
      expect.soft(deadAnswers(stored, ANSWERED, path), `${path} = ${option}`).toEqual([]);
    }
  }, 60_000);
  it('peste cotele salvate, toate deodata', () => {
    const old = all(OLD_NUMBERS);
    expect(Object.keys(OLD_NUMBERS)).toEqual(expect.arrayContaining(['joinery.frontMm', 'joinery.confirmatEndMm', 'legs.frontMm', 'legs.frontOtherMm']));
    expect(deadAnswers(applyAnswers(old, agreeAll(firmRules(old)).body), ANSWERED, '')).toEqual([]);
  }, 60_000);
  it.each(Object.entries(ADVANCED))('peste setarea veche %s', (key, value) => {
    const advanced = { [key]: value };
    expect(deadAnswers(applyAnswers({}, agreeAll(firmRules({}, advanced)).body), ANSWERED, '', advanced)).toEqual([]);
  }, 60_000);
  it.each(QUESTIONS.filter((q) => q.id !== 'bands.where' && q.chapter !== 'list' && q.chapter !== 'machine' && q.fields.some((f) => f.kind === 'CHOICE' || f.kind === 'SWITCH')).map((q) => [q.id, q] as const))('sau nu se mai pune, dupa alt raspuns la %s', (_, q) => {
    for (const f of q.fields) for (const option of f.kind === 'SWITCH' ? [true, false] : choicesNow(f, readWith(firmRules(ANSWERED)))) {
      if (sameAnswer(readWith(firmRules(ANSWERED))(f.path), option)) continue;
      expect.soft(deadAnswers(applyAnswers(ANSWERED, { production: nested(f.path, option) }), ANSWERED, f.path), `${f.path} = ${option}`).toEqual([]);
    }
  }, 60_000);
});

describe('prima prindere, scrisa inainte sa aiba intrebarea ei', () => {
  const END = 'construction.joints.endMm';
  const first = (section: AnyRec) => { const bottom = made(section, 'base').parts.find((p) => p.kind === 'BOTTOM')!; return Math.min(...bottom.ops.flatMap((o) => (o.kind === 'HOLE' && o.purpose.startsWith('CONFIRMAT') ? [o.q] : []))); };
  it('ramane a firmei: la eurosurub cota lui, la excentric cota lui; pagina o arata ca valoare veche', () => {
    for (const [old, mm] of [[{ confirmatEndMm: 40 }, 40], [{ system: 'ECCENTRIC', frontMm: 60 }, 60], [{ system: 'CONFIRMAT', confirmatEndMm: 70, frontMm: 40 }, 70], [{ frontMm: 40, rearMm: 30 }, 50], [{ confirmatEndMm: 5 }, 20]] as const) {
      const firm = firmRules({ joinery: old });
      expect([firm.construction.joints.endMm, shownValue(firm, END)], JSON.stringify(old)).toEqual([mm, mm]);
      expect([isOldValue(firm, END), questionState(firm, questionById('joints.endMm')!)], JSON.stringify(old)).toEqual([mm !== 50, 'OPEN']);
    }
    expect([first({ joinery: { confirmatEndMm: 40 } }), first({})]).toEqual([40, 50]);
  });
  it('raspunsul firmei o inlocuieste, iar grila aleasa isi pastreaza regula ei', () => {
    expect(constructionOfSections({ production: { joinery: { confirmatEndMm: 40 }, construction: { joints: { endMm: 60 } } } }).joints.endMm).toBe(60);
    for (const grid of ['SNAP32', 'SYMMETRIC']) expect(constructionOfSections({ production: { joinery: { grid, confirmatEndMm: 40, frontMm: 40 } } }).joints).toMatchObject({ endMm: 50, layout: 'GRID' });
  });
});

describe('intrebarile ascunse', () => {
  /* o intrebare se pune doar la unele alegeri: la celelalte raspunsul ei nu are voie sa schimbe ceva, altfel cota nu s-ar mai putea schimba de nicaieri */
  it.each(QUESTIONS.filter((q) => q.when && q.samples.length).map((q) => [q.id, q] as const))('%s: cat nu se pune, raspunsul ei nu schimba nimic', (_, q) => {
    const optionsOf = (path: RuleKey): readonly unknown[] => {
      const field = QUESTIONS.flatMap((x) => x.fields).find((f) => f.path === path);
      /* TANDEM 560H nu se mai poate alege la nicio cutie */
      return field?.kind === 'SWITCH' ? [true, false] : (OLD_CHOICES[path] ?? field?.choices ?? []).filter((c) => c !== 'TANDEM_560H');
    };
    /* toate alegerile de care tine, impreuna: unele se ascund doar cand doua raspunsuri se potrivesc */
    const states = [...new Set(conditionPaths(q.when))].reduce<Record<string, unknown>[]>((list, path) => list.flatMap((s) => optionsOf(path).map((option) => ({ ...s, [path]: option }))), [{}]);
    const hidden = states.map((s) => ({ s, stored: applyAnswers(ANSWERED, { production: all(s) }) })).filter(({ stored }) => !isAsked(firmRules(stored), q));
    expect(hidden.length).toBeGreaterThan(0);
    for (const { s, stored } of hidden) for (const f of q.fields) {
      const then = other(f, readWith(firmRules(stored)));
      if (then !== undefined) expect.soft(q.samples.filter((sample) => look(applyAnswers(stored, { production: nested(f.path, then) }), sample) !== look(stored, sample)), `${JSON.stringify(s)}: ${f.path}`).toEqual([]);
    }
  }, 60_000);
});

describe('glisierele', () => {
  it('cele care se pot alege la o cutie sunt chiar cele carora masina le da gaurile; TANDEM 560H, pe cutia de glisiere ascunse, nu', () => {
    const runner = questionById('drawers.runner')!, drilled = (box: string, ball: string) => holesFor(made({ construction: { drawers: { box } }, runners: { ball } }, 'drawers'), 'RUNNER') > 0;
    for (const box of ['HIDDEN', 'BALL']) {
      const offered = choicesNow(runner.fields.find((f) => f.path === 'runners.ball')!, (p) => (p === 'construction.drawers.box' ? box : undefined));
      expect(offered.map((ball) => [box, ball, drilled(box, ball)])).toEqual(offered.map((ball) => [box, ball, ball !== 'TEMPLATE']));
      if (box === 'HIDDEN') expect(BALL_RUNNERS.filter((ball) => drilled(box, ball))).toEqual(offered.filter((ball) => ball !== 'TEMPLATE'));
    }
  });
});

describe('gaurile de eurosurub', () => {
  it('„fara gauri in program” scrie doar la firma la care chiar nu se da niciuna', () => {
    const q = questionById('joints.euroHoles')!, cams = { construction: { joints: { screw: 'CAM' } } };
    const says = (section: AnyRec, advanced?: AnyRec) => {
      const firm = firmRules(section, advanced), n = (['base', 'drawers'] as const).reduce((sum, s) => sum + holesFor(made(section, s, advanced), 'CONFIRMAT_FACE'), 0);
      return [isAsked(firm, q), usedNow(firm, q)?.off ? 'NONE' : 'DRILLED', n ? 'DRILLED' : 'NONE'];
    };
    expect(says({})).toEqual([true, 'DRILLED', 'DRILLED']);
    expect(says({}, { joinery: 'demontabil' })).toEqual([true, 'NONE', 'NONE']);
    expect(says(cams)).toEqual([true, 'NONE', 'NONE']);
    expect(says({ ...cams, joinery: { boxJoint: 'MINIFIX' } })).toEqual([true, 'DRILLED', 'DRILLED']);
  });
});

describe('prinderea aleasa mai demult in fila cu toate cotele', () => {
  const hidden = questionById('joints.hidden')!, SCREW: RuleKey = 'construction.joints.screw';
  it('intrebarea arata ce se gaureste de fapt, iar raspunsul se gaureste chiar el: toate cele opt perechi', () => {
    for (const system of [undefined, ...JOINERY_SYSTEMS.filter((s) => s !== 'EVEN' as never)]) for (const screw of ['EURO', 'CAM']) {
      const firm = firmRules(system ? { joinery: { system } } : {}), forced = system === 'ECCENTRIC' ? 'CAM' : 'EURO';
      const kinds = (section: AnyRec) => { const m = made(section, 'wide'); return holesFor(m, 'CONFIRMAT_FACE') ? (holesFor(m, 'CAM') ? 'BOTH' : 'EURO') : 'CAM'; };
      expect([system, shownValue(firm, SCREW), kinds(firm.stored)]).toEqual([system, forced, forced]);
      const after = answer(firm, hidden, { [SCREW]: screw });
      expect([system, screw, kinds(after)]).toEqual([system, screw, screw]);
      expect(currentValue(firmRules(after), SCREW)).toBe(screw);
    }
  });
  it('un raspuns de acord cu regula veche nu schimba niciun corp, nici pe cel cu prinderea lui', () => {
    const holes = (section: AnyRec, imbinare?: string) => JSON.stringify(made(section, 'wide', undefined, imbinare ? { imbinare } : undefined).parts.map((p) => [p.kind, p.ops]));
    /* corpul ales altfel chiar iese altfel cand hotaraste raspunsul, nu regula veche */
    expect(holes({ construction: { joints: { screw: 'CAM' } } }, 'confirmat')).not.toBe(holes({ joinery: { system: 'ECCENTRIC' } }, 'confirmat'));
    for (const system of ['ECCENTRIC', 'CONFIRMAT']) for (const imbinare of [undefined, 'confirmat', 'demontabil']) {
      const firm = firmRules({ joinery: { system } }), body = answerBody(firm, hidden);
      expect(body.unset).toBeUndefined();
      expect(holes(applyAnswers(firm.stored, body), imbinare) === holes(firm.stored, imbinare), `${system}, corp ${imbinare}`).toBe(true);
    }
    /* la fel asezarea pe grila: aceeasi prima prindere o lasa cum e */
    for (const joinery of [{ grid: 'SNAP32' }, { system: 'ECCENTRIC', grid: 'SYMMETRIC', frontMm: 40 }]) {
      const firm = firmRules({ joinery });
      expect(holes(applyAnswers(firm.stored, answerBody(firm, questionById('joints.endMm')!))) === holes(firm.stored), JSON.stringify(joinery)).toBe(true);
    }
  });
  it('regula veche pleaca doar cand o contrazice raspunsul ei; „toate sunt ale noastre” lasa prinderea cum e', () => {
    const firm = firmRules({ joinery: { system: 'ECCENTRIC' } });
    expect(answerBody(firm, hidden, readWith(firm, { [SCREW]: 'EURO' }))).toMatchObject({ production: { construction: { joints: { screw: 'EURO' } } }, unset: ['joinery.system'] });
    expect(answerBody(firm, questionById('fronts.gapMm')!).unset).toBeUndefined();
    const agreed = agreeAll(firm).body, now: AnyRec = applyAnswers(firm.stored, agreed);
    expect([agreed.unset, now.joinery.system, shownValue(firmRules(now), SCREW), questionState(firmRules(now), hidden)]).toEqual([undefined, 'ECCENTRIC', 'CAM', 'ANSWERED']);
  });
  it('pe grila de 32 sau simetric: prima prindere de acolo, raspuns dat; alta cota trece la distante egale', () => {
    const q = questionById('joints.endMm')!, END: RuleKey = 'construction.joints.endMm', step = questionById('joints.maxStepMm')!;
    for (const [joinery, first] of [[{ system: 'ECCENTRIC', grid: 'SYMMETRIC', frontMm: 40 }, 40], [{ grid: 'SNAP32', confirmatEndMm: 64 }, 64]] as const) {
      const firm = firmRules({ joinery });
      expect([olderRule(firm, END), isGiven(firm, END), questionState(firm, q), isAsked(firm, step)]).toEqual([{ path: 'joinery.grid', value: first }, true, 'ANSWERED', false]);
      /* „toate sunt ale noastre” nu ii schimba asezarea */
      expect(agreeAll(firm).body.production).not.toHaveProperty('construction.joints.endMm');
      const after = answer(firm, q, { [END]: 60 }), now = firmRules(after);
      expect([after.joinery.grid, currentValue(now, END), isAsked(now, step), now.construction.joints.layout]).toEqual([undefined, 60, true, 'EVEN']);
    }
  });
  it('placa intreaga sub blat („Avansat”): latimea traversei nu se mai intreaba, iar pagina are de ce sa o spuna', () => {
    const rail = questionById('carcass.railWidthMm')!, bands = questionById('bands.where')!, firm = firmRules({}, { worktopRails: false });
    expect([isAsked(firm, rail), withoutRails(firm, rail), withoutRails(firm, bands), withoutRails(firm, hidden)]).toEqual([false, true, true, false]);
    expect([isAsked(firmRules({}, { worktopRails: true }), rail), withoutRails(firmRules({}), rail)]).toEqual([true, false]);
  });
});

describe('randul din fata al politelor', () => {
  it('nota spune exact unde gaureste motorul', () => {
    const q = questionById('shelves.rowMm')!, pins = (section: AnyRec) => { const m = made(section, 'base'), side = m.parts.find((p) => p.kind === 'SIDE')!; return Math.min(...side.ops.flatMap((o) => (o.kind === 'HOLE' && o.purpose === 'SHELF_PIN' ? [o.q] : []))); };
    const told: number[] = [];
    for (const [row, setback] of [[50, 2], [37, 2], [37, 20], [37, 22], [37, 23], [37, 30], [50, 35], [50, 36], [20, 60]] as const) {
      const section = { shelves: { frontMm: row }, construction: { shelves: { frontMm: setback } } }, firm = firmRules(section), advice = shelfRowAdvice(firm, q, readWith(firm));
      expect([row, setback, advice?.drilled ?? row]).toEqual([row, setback, pins(section)]);
      if (advice) told.push(advice.drilled);
    }
    /* perechea obisnuita, 37 cu polita retrasa cu 20, ramane pe loc */
    expect(told).toEqual([69, 69, 82, 84]);
    const firm = firmRules({});
    expect(shelfRowAdvice(firm, questionById('shelves.setbackMm')!, readWith(firm, { 'construction.shelves.frontMm': 60 }))).toMatchObject({ asked: 50, setback: 60, drilled: 82 });
    expect(shelfRowAdvice(firm, questionById('fronts.gapMm')!, readWith(firm, { 'construction.shelves.frontMm': 60 }))).toBeNull();
  });
});

describe('variantele gata facute', () => {
  it('merg pe masina de pornire: niciuna nu cere un burghiu lipsa sau o gaura mai adanca decat ajunge ea', () => {
    const firm = firmRules(ANSWERED), stops = (section: AnyRec) => (Object.keys(CABINETS) as QuestionSample[]).flatMap((s) => made(section, s).issues).filter((i) => ['DRILL_BIT_MISSING', 'EDGE_BIT_MISSING', 'EDGE_HOLE_DEEP'].includes(i.code)).map((i) => i.code);
    expect(stops(ANSWERED)).toEqual([]);
    for (const q of QUESTIONS.filter((x) => x.chapter !== 'machine')) for (const preset of q.presets) expect.soft(stops(answer(firm, q, preset.values)), `${q.id}: ${preset.id}`).toEqual([]);
  }, 60_000);
});
