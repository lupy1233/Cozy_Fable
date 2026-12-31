/* „Intra in: …” de sub fiecare intrebare spune adevarul (docs/23 §11): se schimba raspunsul si se compara, cu motorul, lista de debitare,
   programele, fisele, modelul 3D, pretul, ce e de cumparat si corpul nou. O iesire uitata sau scrisa in plus pica aici.
   Avertizarile se cer doar unde sunt scrise: orice cota dusa prea departe poate aduce una. */
import { describe, expect, it } from 'vitest';
import { cncFile, formatStops, machineStops } from '../src/production/export/cnc';
import { cutFile } from '../src/production/export/cut-files';
import { PRODUCTION_SECTIONS, productionLabelsHtml, productionSheetsHtml } from '../src/production/export/documents';
import { cutFormatsFor, isSheet14, sheet14, sheet14Csv } from '../src/production/export/list14';
import { buildProduction } from '../src/production/model';
import { orderList } from '../src/production/order-list';
import { programsFor } from '../src/production/programs';
import {
  agreeAll, answerBody, applyAnswers, choicesNow, fieldsNow, firmRules, isAsked, outputsNow, QUESTION_CHAPTERS, QUESTION_OUTPUTS, QUESTIONS, readWith, sameAnswer, shownValue,
  type Question, type QuestionField, type QuestionOutput, type ReadAnswer, type RuleKey,
} from '../src/production/questions';
import { resolveProductionRules, type ProductionRulesInput } from '../src/production/rules';
import type { ProductionResult } from '../src/production/types';
import { blockedParts } from '../src/production/validate';
import { CABINET_TYPE_DEFS } from '../src/v2/cabinet-types.data';
import { necesarAprovizionare, totaluriOferta } from '../src/v2/engine.js';
import { ownCabinet } from '../src/v2/own-cabinet';
import { AZI, clona } from './harness.mjs';
import { catalog, ownResolved } from './own-construction';
import { corp } from './production-fixtures';

type AnyRec = Record<string, any>;
/* cate un corp din fiecare fel, cu ce cer intrebarile: capat liber, masca de perete, sertare, corp fara spate, clapeta, nisa, zone */
const under = { soclu: 'plinta', subBlat: true }, plinth = { soclu: 'plinta' };
const KITCHEN: AnyRec[] = [
  corp('buc_baza', { latime: 600, inaltime: 750, adancime: 530, usi: 1, polite: 1, optiuni: { ...under, lateralaVazutaSt: true, umplereDr: 50 } }),
  corp('buc_baza', { latime: 1000, inaltime: 750, adancime: 530, usi: 2, polite: 1, optiuni: under }),
  corp('buc_sertare', { latime: 600, inaltime: 750, adancime: 530, sertare: 3, optiuni: { ...under, tipSertar: 'bile' } }),
  corp('buc_chiuveta', { latime: 800, inaltime: 750, adancime: 530, usi: 2, optiuni: under }),
  corp('buc_suspendat_clapeta', { latime: 600, inaltime: 360, adancime: 320, usi: 1 }),
  corp('buc_coloana', { latime: 600, inaltime: 2140, adancime: 560, usi: 2, polite: 2, optiuni: { ...plinth, usiStivuite: true, nisa: 600, lateralaVazutaDr: true } }),
];
const BEDROOM: AnyRec[] = [
  corp('dor_comoda', { latime: 1100, inaltime: 800, adancime: 450, sertare: 3, optiuni: { ...plinth, tipSertar: 'bile' } }),
  corp('dor_dulap', { latime: 800, inaltime: 2320, adancime: 580, usi: 2, polite: 4, optiuni: { ...plinth, lateralaVazutaDr: true } }),
  corp('corp_baza', { latime: 1200, inaltime: 2000, adancime: 400, usi: 0, sertare: 0, polite: 0, zones: { columns: [
    { width: null, cells: [{ type: 'OPEN', fill: 'SHELVES', count: 3 }, { type: 'DRAWERS', count: 2, height: 400 }] }, { width: null, cells: [{ type: 'DOOR', fill: 'SHELVES', count: 2 }, { type: 'DOOR', fill: 'SHELVES', count: 1 }] },
  ] } }),
];
/* sertarele sunt cele pe care firma le pune la un corp nou: la laterale de metal, sistemul lor */
const offer = (box = 'HIDDEN'): AnyRec => clona({
  camere: [{ id: 'buc', nume: 'B', tip: 'bucatarie' }, { id: 'dor', nume: 'D', tip: 'dormitor' }], extra: [], ajustari: {},
  corpuri: [...KITCHEN.map((c): AnyRec => ({ ...c, cameraId: 'buc' })), ...BEDROOM.map((c): AnyRec => ({ ...c, cameraId: 'dor' }))]
    .map((c, i) => ({ ...c, id: `k${i + 1}`, ...(box === 'METAL' && c.optiuni?.tipSertar ? { optiuni: { ...c.optiuni, tipSertar: 'tandembox' } } : {}) })),
});
/* fronturile de electrocasnice pornesc de la cota unui corp de 600, nu de la un raspuns despre corpuri */
const NEW_TYPES = Object.keys(CABINET_TYPE_DEFS).filter((t) => !t.startsWith('buc_front_')).map((t) => [t, corp(t)] as const);
const INFO = { projectNumber: 'P-1', versionNo: 1, day: AZI, companyName: 'Firma' }, NO_PLAN = { materials: [] } as unknown as ProductionResult['plan'];
const ANY_DRILL = Array.from({ length: 120 }, (_, i) => (i + 1) / 2);
const once = (f: () => unknown): (() => string) => { let v: string | undefined; return () => (v ??= JSON.stringify(f())); };

/** ce iese din regulile unei firme; fiecare iesire se calculeaza doar cand e nevoie de ea */
function made(section: AnyRec, chapter: Question['chapter']): Record<Exclude<QuestionOutput, 'SHEETS'>, () => string> & { SHEETS: (() => string)[] } {
  const cat = clona(catalog) as AnyRec, resolved = ownResolved(section), opt = { azi: AZI, resolved }, construction = resolved.rules.construction, own = resolveProductionRules(section as ProductionRulesInput, { construction });
  /* o gaura pe care masina din raspunsuri nu o poate da scoate programul piesei: tine de intrebarile masinii, nu de cota gaurii */
  const able = { ...own.machine!, drills: ANY_DRILL, edgeDrills: ANY_DRILL, edgeDepthMm: 100, minLengthMm: 0, minWidthMm: 0, maxLengthMm: 9999, maxWidthMm: 9999 };
  const rules = chapter === 'machine' ? own : { ...own, machine: able };
  const project = () => offer(construction.drawers.box), model = buildProduction(project(), cat, opt, section as ProductionRulesInput), wrong = blockedParts(model), result = { model, plan: NO_PLAN, rules, construction, fingerprint: '' };
  const programs = (machine: typeof own.machine) => model.parts.filter((p) => p.ops.length && !wrong.has(p.id)).flatMap((p) => programsFor(p, rules.files)).map((g) => ({ g, stops: machineStops(g, machine).map((s) => s.code) }));
  const files = { mpr: { dialect: rules.machine!.dialect, throughMm: rules.machine!.throughMm }, cix: { throughExtraMm: rules.machine!.throughMm } };
  const price = once(() => { const t = (totaluriOferta as (...a: unknown[]) => AnyRec)(project(), cat, opt); return [[t.mat, t.fer, t.man], [t.avertizari, t.rezultate.map((x: AnyRec) => x.r.avertizari)]]; });
  return {
    /* ultima coloana a listei e numele programului; in afara de intrebarile listei, el tine de gauri */
    CUT: once(() => cutFormatsFor(rules).filter((f) => f.id !== 'cutrite-ptx').map((f) => (!isSheet14(f.id) ? cutFile(f.id, model, {}) : chapter === 'list' ? sheet14Csv(sheet14(model, { ...rules, lists: rules.lists! })) : sheet14Csv(sheet14(model, { ...rules, lists: rules.lists! })).replace(/,[^,\r\n]*(?=\r?$)/gm, '')))),
    /* doua feluri de fisier: fiecare raspuns al masinii intra in unul din ele */
    DRILL: once(() => programs(rules.machine).filter((x) => !x.stops.length).flatMap(({ g }) => (['MPR', 'CIX'] as const).filter((format) => !formatStops(g, format, files).length).map((format) => cncFile(format, g, { partName: g.partId, material: '', quantity: 1 }, files))).map((f) => [f.name, f.content])),
    MODEL: once(() => [model.parts.map((p) => [p.length, p.width, p.thickness, p.frames, p.ops]), model.cabinets.map((c) => [c.plinth, c.hardware, c.motions])]),
    PRICE: () => JSON.stringify(JSON.parse(price())[0]),
    /* „gaurita in program” e un semn pentru montaj, nu ceva de cumparat */
    SUPPLIES: once(() => { const n = (necesarAprovizionare as (...a: unknown[]) => AnyRec)(project(), cat, opt), o = orderList(model, NO_PLAN, rules, construction); return [n.feronerie, n.consumabile, n.cant, n.placi, n.pfl, { ...o, hardware: o.hardware.map(({ drilled: _, ...h }) => h) }]; }),
    CHECKS: () => JSON.stringify([JSON.parse(price())[1], model.issues.map((i) => [i.code, i.severity]), programs(own.machine).map((x) => x.stops)]),
    NEW: once(() => NEW_TYPES.map(([type, c]) => { const n = ownCabinet(c as never, type, construction) as AnyRec; return [n.latime, n.inaltime, n.adancime, n.usi, n.optiuni]; })),
    SHEETS: [once(() => productionSheetsHtml(result, INFO, ['SUMMARY'])), once(() => productionLabelsHtml(result, INFO)), ...PRODUCTION_SECTIONS.filter((s) => s === 'DRILLING' || s === 'CABINETS').map((s) => once(() => productionSheetsHtml(result, INFO, [s])))],
  };
}

/* limitele se vad abia cand un corp le trece: aici se scrie cota la care se ajunge */
const FAR: Record<string, (f: QuestionField) => number> = {
  'shelves.maxSpanMm': (f) => f.limits![0], 'fronts.oneDoorUpToMm': (f) => f.limits![0], 'fronts.biggest': (f) => f.limits![0], 'plinth.lengths': (f) => f.limits![0],
  'machine.minPartMm': (f) => f.limits![1], 'machine.maxDrillMm': (f) => f.limits![0],
};
type Draft = Partial<Record<RuleKey, unknown>>;
/** alte raspunsuri la intrebare: toate cotele mai mari, toate mai mici, apoi fiecare alta alegere */
function others(q: Question, read: ReadAnswer): Draft[] {
  const fields = fieldsNow(q, read);
  const all = (to: (f: QuestionField, v: any) => unknown): Draft => Object.fromEntries(fields.map((f) => [f.path, to(f, read(f.path))] as const).filter(([path, v]) => v !== undefined && !sameAnswer(v, read(path))));
  const moved = (dir: 1 | -1) => all((f, v) => {
    switch (f.kind) {
      case 'NUMBER': { const [min, max] = f.limits!; return Math.min(max, Math.max(min, v + dir * (f.unit === null ? 1 : Math.max(1, Math.round((max - min) / 10))))); }
      case 'SWITCH': return !v;
      case 'NUMBERS': return v.length < 2 ? undefined : dir > 0 ? v.slice(0, -1) : v.slice(-1);
      case 'HINGES': return v.map((r: AnyRec) => ({ ...r, hinges: r.hinges + dir }));
      case 'CODE': return `${v}X`;
      case 'CODES': return { ...v, SIDE_LEFT: 'XX' };
      default: return undefined;
    }
  });
  const choices = fields.filter((f) => f.kind === 'CHOICE').flatMap((f) => choicesNow(f, read).filter((c) => c !== read(f.path)).map((c): Draft => ({ [f.path]: c })));
  return [moved(1), moved(-1), ...choices, ...(FAR[q.id] ? [all((f) => (f.kind === 'NUMBER' ? FAR[q.id](f) : undefined))] : [])].filter((d) => Object.keys(d).length);
}

const nested = (path: string, value: unknown): AnyRec => path.split('.').reduceRight<unknown>((v, k) => ({ [k]: v }), value) as AnyRec;
const ANSWERED = applyAnswers({}, agreeAll(firmRules({})).body);
/* mai multe intrebari pornesc de la aceleasi reguli: foile lor se scriu o singura data */
const starts = new Map<string, ReturnType<typeof made>>();
const startOf = (stored: AnyRec, chapter: Question['chapter']) => {
  const key = JSON.stringify([stored, chapter === 'machine', chapter === 'list']);
  if (!starts.has(key)) starts.set(key, made(stored, chapter));
  return starts.get(key)!;
};
/** ce se schimba cu adevarat cand firma raspunde altfel, pornind de la regulile `stored` */
function seenIn(q: Question, stored: AnyRec): QuestionOutput[] {
  const asked = isAsked(firmRules(stored), q) ? stored : applyAnswers(stored, { production: nested(q.when!.path, q.when!.is[0]) });
  const firm = firmRules(asked), read = readWith(firm), before = startOf(asked, q.chapter), seen = new Set<QuestionOutput>();
  for (const draft of others(q, read)) {
    const after = made(applyAnswers(asked, answerBody(firm, q, readWith(firm, draft))), q.chapter);
    for (const o of QUESTION_OUTPUTS) if (!seen.has(o) && (o === 'SHEETS' ? before.SHEETS.some((page, i) => page() !== after.SHEETS[i]()) : before[o]() !== after[o]())) seen.add(o);
  }
  return QUESTION_OUTPUTS.filter((o) => seen.has(o) && (o !== 'CHECKS' || q.outputs.includes(o)));
}

/* regulile de la care se masoara: toate raspunsurile propuse; apoi cele la care se vede in plus ceva; la sertare, si celelalte cutii */
const BOX = 'construction.drawers.box';
const statesOf = (q: Question): AnyRec[] => [
  ANSWERED,
  ...Object.values(q.outputWhen ?? {}).map((c) => applyAnswers(ANSWERED, { production: nested(c!.path, c!.is[0]) })),
  ...(q.chapter === 'drawers' && !q.paths.includes(BOX) ? ['BALL', 'METAL'].map((box) => applyAnswers(ANSWERED, { production: nested(BOX, box) })).filter((s) => isAsked(firmRules(s), q)) : []),
];

describe('unde se vede raspunsul, masurat cu motorul', () => {
  it.each(QUESTION_CHAPTERS.map((c) => [c]))('%s', (chapter) => {
    for (const q of QUESTIONS.filter((x) => x.chapter === chapter)) {
      for (const stored of statesOf(q)) {
        const said = outputsNow(q, readWith(firmRules(stored)));
        expect.soft(seenIn(q, stored), `${q.id}, cu ${JSON.stringify([stored.files, stored.construction.drawers.box])}`).toEqual(QUESTION_OUTPUTS.filter((o) => said.includes(o)));
      }
    }
  });
  it('corpurile de aici ating fiecare fel de proba: niciunul nu e oprit de o eroare', () => {
    const model = buildProduction(offer(), clona(catalog) as AnyRec, { azi: AZI, resolved: ownResolved(ANSWERED) }, ANSWERED as ProductionRulesInput);
    expect(model.issues.filter((i) => i.severity === 'ERROR')).toEqual([]);
    expect(shownValue(firmRules(ANSWERED), 'runners.ball')).toBe('MATRIX_UM_A30');
  });
});
