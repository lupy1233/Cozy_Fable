/* Intrebarile firmei (docs/23 §11): un rand pe intrebare. Aceeasi lista o citesc ecranul „Cum lucreaza firma”, progresul si salvarea.
   Valorile de pornire, optiunile si limitele NU se rescriu aici: vin din construction.ts, rules.ts si export-rules.ts.
   In sectiunea `production` a firmei: cheia scrisa = raspunsul ei, chiar daca e egala cu pornirea; id-ul din `later` = „Nu stiu acum”.
   Textele sunt in mesajele paginii (Quoting.howWeWork): `q.<id>` si `fields.<cale>`. Un id ajunge in datele firmelor (`later`), deci nu se mai schimba. */
import {
  CONSTRUCTION_CHOICES, CONSTRUCTION_LIMITS, CONSTRUCTION_LISTS, CONSTRUCTION_SWITCHES, constructionOfSections, HINGE_ROWS, minDrawerSide, START_CONSTRUCTION, type ConstructionRules,
} from '../v2/construction';
import {
  BAND_CODE_PATTERN, DRILL_LIST, LIST_FORMATS, LIST_LIMITS, MACHINE_DIALECTS, MACHINE_LIMITS, PART_CODE_KEYS, PART_CODE_PATTERN, PROGRAM_NAMES, resolveListRules, START_LIST_RULES, START_MACHINE_RULES, type ListRules, type MachineRules,
} from './export-rules';
import { shelfFrontCover } from './hardware';
import * as drilling from './rules';
import {
  BALL_RUNNERS, BOX_JOINTS, BOX_RUNNERS, DOWEL_MODES, FIXED_SHELF_JOINTS, HINGE_SCREW_PATTERNS, LEG_BEHIND_PLINTH_MM, LEG_HOLES, PRODUCTION_RULE_LIMITS, resolveProductionRules, SEEN_JOINTS, START_PRODUCTION_RULES,
  SUGGESTED_PRODUCTION_RULES, type HandRules, type ProductionRules, type ProductionRulesInput,
} from './rules';

/* ------------------------------ caile ------------------------------ */
type Keys<T> = { [G in keyof T & string]: `${G}.${keyof NonNullable<T[G]> & string}` }[keyof T & string];
/** o regula din sectiunea `production`, cu calea ei intreaga; un camp redenumit cade la compilare, nu pe ecran */
export type RuleKey = `construction.${Keys<ConstructionRules>}` | Keys<Omit<ProductionRules, 'hand' | 'lists' | 'machine'>> | `hand.${keyof HandRules & string}` | `lists.${keyof ListRules & string}` | `machine.${keyof MachineRules & string}`;

export const QUESTION_CHAPTERS = ['body', 'bands', 'joints', 'shelves', 'doors', 'legs', 'drawers', 'wide', 'list', 'machine'] as const;
export type QuestionChapter = (typeof QUESTION_CHAPTERS)[number];
/** sure = cota obisnuita, se aplica de la inceput; brand = tine de o marca: gaura se da abia dupa raspuns; confirm = valoare propusa, de verificat */
export type Certainty = 'sure' | 'brand' | 'confirm';
/** corpurile pe care se vede raspunsul; pagina le face cu motorul adevarat */
export const QUESTION_SAMPLES = ['base', 'wide', 'drawers', 'lift', 'chest', 'sink', 'oven', 'tall', 'seen'] as const;
export type QuestionSample = (typeof QUESTION_SAMPLES)[number];
/** in ce se vede raspunsul; masurate cu motorul in test/question-outputs.test.ts */
export const QUESTION_OUTPUTS = ['CUT', 'DRILL', 'SHEETS', 'MODEL', 'PRICE', 'SUPPLIES', 'CHECKS', 'NEW'] as const;
export type QuestionOutput = (typeof QUESTION_OUTPUTS)[number];
/** campul sau intrebarea conteaza doar cand alta regula are una din valorile acestea; `and` = si asta, `or` = sau, in locul ei, asta */
export interface Condition { path: RuleKey; is: readonly unknown[]; and?: Condition; or?: Condition }
/** numarul se intreaba altfel decat se pastreaza: HALF = pe fiecare latura, in date e totalul; CUP_CENTRE = centrul gaurii mari a balamalei, in date e marginea ei */
export type ShownAs = 'HALF' | 'CUP_CENTRE';

export type FieldKind = 'NUMBER' | 'CHOICE' | 'SWITCH' | 'NUMBERS' | 'HINGES' | 'CODE' | 'CODES';
export interface QuestionField {
  path: RuleKey;
  kind: FieldKind;
  /** la un numar, null = o numarare: numar intreg, fara unitate */
  unit: 'MM' | 'PERCENT' | null;
  limits?: readonly [number, number];
  shown?: ShownAs;
  choices?: readonly string[];
  /** listele: cel mult atatea valori */
  max?: number;
  pattern?: RegExp;
  when?: Condition;
}
/** o varianta gata facuta: scrie dintr-o apasare mai multe cote */
export interface QuestionPreset { id: string; values: Partial<Record<RuleKey, unknown>> }
export interface Question {
  id: string;
  chapter: QuestionChapter;
  /** conteaza la primul corp: se intreaba la prima trecere. Celelalte stau la „Mai multe cote”, in capitolul lor */
  first: boolean;
  /** primul e raspunsul propriu-zis; celelalte sunt cotele de langa el */
  fields: readonly QuestionField[];
  paths: readonly RuleKey[];
  presets: readonly QuestionPreset[];
  certainty: Certainty;
  /** se arata primul pe care raspunsul chiar schimba ceva; fara niciunul = nu se vede pe un corp */
  samples: readonly QuestionSample[];
  outputs: readonly QuestionOutput[];
  /** iesirile care se schimba doar la o alegere facuta in alta parte */
  outputWhen?: Partial<Record<QuestionOutput, Condition>>;
  when?: Condition;
}

/* optiunile regulilor de gaurire din intrebari (rules.ts nu le da pe cale; testul le tine egale cu ce primeste motorul) */
const DRILLING_CHOICES: Partial<Record<RuleKey, readonly string[]>> = {
  'joinery.dowels': DOWEL_MODES, 'joinery.boxJoint': BOX_JOINTS, 'joinery.seen': SEEN_JOINTS, 'joinery.fixedShelf': FIXED_SHELF_JOINTS,
  'hinges.screwPattern': HINGE_SCREW_PATTERNS, 'runners.ball': BALL_RUNNERS, 'runners.box': BOX_RUNNERS, 'legs.holes': LEG_HOLES,
};
const COUNTS: readonly RuleKey[] = ['construction.shelves.fixedTall', 'construction.shelves.fixedColumn'];
const SHOWN: Partial<Record<RuleKey, ShownAs>> = { 'construction.fronts.gapMm': 'HALF', 'construction.carcass.backShortMm': 'HALF', 'hinges.cupEdgeMm': 'CUP_CENTRE' };

/** intre ce poate scrie firma ACUM o cota de gaurire. Un singur loc: cand rules.ts are si tabelul strans al valorilor noi, se ia el; ce e
    salvat de dinainte in afara lui ajunge aici adus de server la marginea cea mai apropiata (`withinLimits`, docs/23 §11.4) */
const INPUT_LIMITS = (drilling as { PRODUCTION_INPUT_LIMITS?: typeof PRODUCTION_RULE_LIMITS }).PRODUCTION_INPUT_LIMITS;
export const inputLimits = (path: string): [number, number] | undefined => INPUT_LIMITS?.[path] ?? PRODUCTION_RULE_LIMITS[path];

/** felul campului, optiunile si limitele lui, citite din tabelele regulilor */
function fieldOf(path: RuleKey): QuestionField {
  const dot = path.indexOf('.'), root = path.slice(0, dot), key = path.slice(dot + 1);
  const choice = (choices: readonly string[]): QuestionField => ({ path, kind: 'CHOICE', unit: null, choices });
  const yesNo: QuestionField = { path, kind: 'SWITCH', unit: null };
  const number = (limits: readonly [number, number] | undefined, unit: QuestionField['unit'] = COUNTS.includes(path) ? null : 'MM'): QuestionField => ({ path, kind: 'NUMBER', unit, limits, ...(SHOWN[path] ? { shown: SHOWN[path] } : {}) });
  if (root === 'construction') {
    if (key === 'hinges.byHeight') return { path, kind: 'HINGES', unit: 'MM', limits: HINGE_ROWS.heightMm, max: HINGE_ROWS.max };
    if (CONSTRUCTION_LISTS[key]) return { path, kind: 'NUMBERS', unit: 'MM', limits: CONSTRUCTION_LISTS[key].limits, max: CONSTRUCTION_LISTS[key].max };
    if (CONSTRUCTION_CHOICES[key]) return choice(CONSTRUCTION_CHOICES[key]);
    return (CONSTRUCTION_SWITCHES as readonly string[]).includes(key) ? yesNo : number(CONSTRUCTION_LIMITS[key]);
  }
  if (root === 'machine') {
    if (key === 'drills' || key === 'edgeDrills') return { path, kind: 'NUMBERS', unit: 'MM', limits: DRILL_LIST.limits, max: DRILL_LIST.max };
    if (key === 'dialect') return choice(MACHINE_DIALECTS);
    return key === 'onePass' || key === 'insideDown' ? yesNo : number(MACHINE_LIMITS[key as keyof typeof MACHINE_LIMITS]);
  }
  if (root === 'lists') {
    if (key === 'format') return choice(LIST_FORMATS);
    if (key === 'programName') return choice(PROGRAM_NAMES);
    if (key === 'codes') return { path, kind: 'CODES', unit: null, pattern: PART_CODE_PATTERN };
    return key in LIST_LIMITS ? number(LIST_LIMITS[key as keyof typeof LIST_LIMITS], 'PERCENT') : { path, kind: 'CODE', unit: null, pattern: BAND_CODE_PATTERN };
  }
  return DRILLING_CHOICES[path] ? choice(DRILLING_CHOICES[path]) : number(inputLimits(path));
}

/* ------------------------------ lista ------------------------------ */
interface Row extends Omit<Question, 'first' | 'fields' | 'presets'> {
  first?: true;
  /* cotele care conteaza doar la o alegere */
  only?: Partial<Record<RuleKey, Condition>>;
  presets?: readonly QuestionPreset[];
}
const on = (path: RuleKey, ...is: unknown[]): Condition => ({ path, is });
/* pe grila de 32 (aleasa in fila cu toate cotele) locul prinderilor nu se mai intreaba */
const even = on('joinery.grid', 'EVEN');
const boxIs = (...kinds: string[]): Condition => on('construction.drawers.box', ...kinds);
/* plinta din placa, macar intr-un fel de camera; profilul la metru nu are nici inaltime de taiat, nici bucati */
const boardPlinth: Condition = { ...on('construction.plinth.kitchen', 'FRONT', 'BODY'), or: on('construction.plinth.other', 'FRONT', 'BODY') };
const euro = (faceMm: number, edgeMm: number, depthMm: number): QuestionPreset['values'] => ({ 'joinery.confirmatFaceDiameterMm': faceMm, 'joinery.confirmatEdgeDiameterMm': edgeMm, 'joinery.confirmatEdgeDepthMm': depthMm });
/* ce se misca odata cu raspunsul: gaurile; gaurile si cate prinderi sunt; placile, fara gaurile din ele; tot */
const holes: readonly QuestionOutput[] = ['DRILL', 'SHEETS', 'MODEL'], fittings: readonly QuestionOutput[] = [...holes, 'PRICE', 'SUPPLIES'];
const boards: readonly QuestionOutput[] = ['CUT', 'SHEETS', 'MODEL', 'PRICE', 'SUPPLIES'], everything: readonly QuestionOutput[] = ['CUT', ...fittings];
/* cantul se scade din cotele programelor doar cand se gaureste inainte de cant */
const beforeBanding: Question['outputWhen'] = { DRILL: on('files.programSize', 'CUT') };

const ROWS: readonly Row[] = [
  /* corpul */
  { id: 'carcass.bottom', chapter: 'body', first: true, paths: ['construction.carcass.bottom'], certainty: 'sure', samples: ['base'], outputs: everything },
  { id: 'carcass.railWidthMm', chapter: 'body', first: true, paths: ['construction.carcass.railWidthMm', 'construction.joints.railEndMm'], certainty: 'sure', samples: ['base'], outputs: everything, only: { 'construction.joints.railEndMm': even } },
  { id: 'carcass.backGapMm', chapter: 'body', first: true, paths: ['construction.carcass.backShortMm'], certainty: 'sure', samples: ['base'], outputs: boards },
  { id: 'carcass.noBack', chapter: 'body', paths: ['construction.carcass.sinkBack', 'construction.carcass.ovenBack'], certainty: 'confirm', samples: ['sink', 'oven'], outputs: boards },
  {
    id: 'sizes.new', chapter: 'body', certainty: 'sure', samples: [], outputs: ['NEW', ...everything],
    paths: ['construction.sizes.baseH', 'construction.sizes.baseD', 'construction.sizes.wallH', 'construction.sizes.wallD', 'construction.sizes.tallD', 'construction.sizes.wardrobeD', 'construction.sizes.slidingD', 'construction.sizes.dressingD', 'construction.sizes.bathD', 'construction.sizes.shelvesD'],
  },

  /* cantul */
  { id: 'bands.bodyMm', chapter: 'bands', first: true, paths: ['construction.bands.thinMm'], certainty: 'sure', samples: ['base'], outputs: ['CUT', 'DRILL', 'SHEETS', 'SUPPLIES'], outputWhen: beforeBanding },
  { id: 'bands.frontMm', chapter: 'bands', first: true, paths: ['construction.bands.thickMm'], certainty: 'sure', samples: ['base'], outputs: ['CUT', 'DRILL', 'SHEETS', 'SUPPLIES'], outputWhen: beforeBanding },
  { id: 'bands.premillMm', chapter: 'bands', first: true, paths: ['construction.bands.premillMm'], certainty: 'sure', samples: ['base'], outputs: ['CUT', 'DRILL', 'SHEETS', 'SUPPLIES'], outputWhen: beforeBanding },
  {
    id: 'bands.where', chapter: 'bands', first: true, certainty: 'sure', samples: ['base'], outputs: ['CUT', 'SHEETS', 'PRICE', 'SUPPLIES'],
    paths: [
      'construction.bands.side', 'construction.bands.bottom', 'construction.bands.rail', 'construction.bands.top', 'construction.bands.topOver', 'construction.bands.shelf', 'construction.bands.divider',
      'construction.bands.plinth', 'construction.bands.panel', 'construction.bands.filler', 'construction.bands.drawerBox',
    ],
  },

  /* prinderea placilor. Cutia de sertar cu Minifix are si ea eurosuruburi, si la firma care prinde corpul cu excentrice */
  { id: 'joints.hidden', chapter: 'joints', first: true, paths: ['construction.joints.screw', 'joinery.dowels'], certainty: 'sure', samples: ['base'], outputs: fittings },
  {
    id: 'joints.euroHoles', chapter: 'joints', first: true, paths: ['joinery.confirmatFaceDiameterMm', 'joinery.confirmatEdgeDiameterMm', 'joinery.confirmatEdgeDepthMm'], certainty: 'sure', samples: ['base', 'drawers'], outputs: holes,
    when: { ...on('construction.joints.screw', 'EURO'), or: { ...on('joinery.boxJoint', 'CONFIRMAT', 'MINIFIX'), and: boxIs('HIDDEN', 'BALL') } },
    presets: [{ id: 'D8_D45X33', values: euro(8, 4.5, 33) }, { id: 'D8_D5X33', values: euro(8, 5, 33) }],
  },
  { id: 'joints.endMm', chapter: 'joints', first: true, paths: ['construction.joints.endMm'], certainty: 'sure', samples: ['base'], outputs: fittings },
  { id: 'joints.maxStepMm', chapter: 'joints', paths: ['construction.joints.maxStepMm'], certainty: 'sure', samples: ['base'], outputs: fittings, when: even },
  {
    id: 'joints.visible', chapter: 'joints', paths: ['joinery.seen', 'joinery.seenDepthMm', 'joinery.seenOffsetMm', 'joinery.seenScrewDepthMm'], certainty: 'brand', samples: ['chest'], outputs: fittings, when: on('construction.joints.screw', 'EURO'),
    only: { 'joinery.seenDepthMm': on('joinery.seen', 'CUP25'), 'joinery.seenOffsetMm': on('joinery.seen', 'CUP25'), 'joinery.seenScrewDepthMm': on('joinery.seen', 'CUP25') },
  },

  /* politele */
  { id: 'shelves.setbackMm', chapter: 'shelves', first: true, paths: ['construction.shelves.frontMm', 'construction.shelves.rearMm', 'construction.shelves.sideMm'], certainty: 'sure', samples: ['base'], outputs: everything },
  { id: 'shelves.rowMm', chapter: 'shelves', first: true, paths: ['shelves.frontMm', 'shelves.rearMm'], certainty: 'sure', samples: ['base'], outputs: holes, when: on('shelves.holes', 'AROUND', 'ROWS', 'EXACT') },
  { id: 'shelves.maxSpanMm', chapter: 'shelves', paths: ['construction.shelves.maxSpanMm', 'construction.shelves.maxSpanKitchenMm', 'construction.shelves.maxSpanBooksMm'], certainty: 'sure', samples: [], outputs: ['CHECKS', 'SHEETS'] },
  { id: 'shelves.fixedCount', chapter: 'shelves', paths: ['construction.shelves.fixedTall', 'construction.shelves.fixedColumn'], certainty: 'sure', samples: ['tall', 'oven'], outputs: everything },
  {
    id: 'shelves.fixed', chapter: 'shelves', paths: ['joinery.fixedShelf', 'joinery.rafixDepthMm', 'joinery.rafixDistanceMm'], certainty: 'brand', samples: ['oven'], outputs: fittings,
    only: { 'joinery.rafixDepthMm': on('joinery.fixedShelf', 'RAFIX20'), 'joinery.rafixDistanceMm': on('joinery.fixedShelf', 'RAFIX20') },
  },

  /* usile si balamalele */
  { id: 'fronts.gapMm', chapter: 'doors', first: true, paths: ['construction.fronts.gapMm'], certainty: 'sure', samples: ['base'], outputs: everything },
  /* pe corpul de 800: la cel lat, peretele de la mijloc cere oricum cate o usa in fiecare parte */
  { id: 'fronts.oneDoorUpToMm', chapter: 'doors', paths: ['construction.fronts.oneDoorUpToMm'], certainty: 'sure', samples: ['sink', 'base'], outputs: ['NEW', ...everything, 'CHECKS'] },
  { id: 'fronts.biggest', chapter: 'doors', paths: ['construction.fronts.maxDoorWidthMm', 'construction.fronts.maxDoorHeightMm', 'construction.drawers.maxWidthMm'], certainty: 'sure', samples: [], outputs: ['CHECKS'] },
  { id: 'hinges.count', chapter: 'doors', paths: ['construction.hinges.byHeight'], certainty: 'sure', samples: ['tall', 'base'], outputs: fittings },
  { id: 'hinges.endMm', chapter: 'doors', first: true, paths: ['hinges.endMm'], certainty: 'sure', samples: ['base'], outputs: holes },
  { id: 'hinges.cupCentreMm', chapter: 'doors', first: true, paths: ['hinges.cupEdgeMm'], certainty: 'sure', samples: ['base'], outputs: holes },
  {
    id: 'hinges.fix', chapter: 'doors', first: true, paths: ['hinges.screwPattern', 'hinges.screwDiameterMm', 'hinges.screwDepthMm'], certainty: 'brand', samples: ['base'], outputs: holes,
    only: { 'hinges.screwDiameterMm': on('hinges.screwPattern', 'P48_6', 'P45_95', 'P52_55'), 'hinges.screwDepthMm': on('hinges.screwPattern', 'P48_6', 'P45_95', 'P52_55') },
    presets: [{ id: 'DOWEL8', values: { 'hinges.screwPattern': 'P45_95', 'hinges.screwDiameterMm': 8, 'hinges.screwDepthMm': 13 } }, { id: 'SCREWS', values: { 'hinges.screwPattern': 'NONE' } }],
  },

  /* picioarele si plinta */
  { id: 'legs.kitchenMm', chapter: 'legs', first: true, paths: ['construction.legs.kitchenMm'], certainty: 'sure', samples: ['base'], outputs: boards },
  { id: 'legs.otherMm', chapter: 'legs', paths: ['construction.legs.otherMm'], certainty: 'sure', samples: ['tall'], outputs: boards },
  { id: 'legs.holes', chapter: 'legs', first: true, paths: ['legs.holes', 'legs.depthMm'], certainty: 'brand', samples: ['base'], outputs: holes, only: { 'legs.depthMm': on('legs.holes', 'AXILO_PRESS') } },
  /* randul din fata urmeaza singur retragerea plintei, deci se scrie doar in fila cu toate cotele */
  { id: 'legs.place', chapter: 'legs', paths: ['legs.rearMm', 'legs.sideMm'], certainty: 'sure', samples: ['base'], outputs: holes, outputWhen: { DRILL: on('legs.holes', 'AXILO_PRESS') } },
  /* corpul lat are la pornire perete la mijloc, deci sase picioare orice s-ar raspunde: se vede la cel de sub 1000 si la comoda */
  { id: 'legs.count', chapter: 'legs', paths: ['construction.legs.fourUpToMm'], certainty: 'sure', samples: ['sink', 'chest'], outputs: fittings },
  { id: 'plinth.kind', chapter: 'legs', first: true, paths: ['construction.plinth.kitchen', 'construction.plinth.other'], certainty: 'confirm', samples: ['base', 'tall'], outputs: boards },
  { id: 'plinth.shortMm', chapter: 'legs', first: true, paths: ['construction.plinth.shortMm'], certainty: 'sure', samples: ['base', 'tall'], outputs: boards, when: boardPlinth },
  { id: 'plinth.setbackKitchenMm', chapter: 'legs', paths: ['construction.plinth.setbackKitchenMm'], certainty: 'sure', samples: ['base'], outputs: everything },
  { id: 'plinth.setbackOtherMm', chapter: 'legs', paths: ['construction.plinth.setbackOtherMm'], certainty: 'sure', samples: ['tall'], outputs: everything },
  /* si cand plinta e profil (se schimba metrii lui), si cand mastile coboara pana la podea: o comoda libera pe plinta nu are masca */
  { id: 'plinth.returns', chapter: 'legs', paths: ['construction.plinth.returns'], certainty: 'sure', samples: ['seen', 'tall', 'chest'], outputs: boards, outputWhen: { CUT: boardPlinth } },
  { id: 'plinth.lengths', chapter: 'legs', paths: ['construction.plinth.maxWoodMm', 'construction.plinth.maxPlainMm'], certainty: 'sure', samples: [], outputs: boards, when: boardPlinth },

  /* sertarele. Fara glisiera, gaurile ei si prinderea cutiei, un corp cu sertare pleaca pe jumatate negaurit: se intreaba la primul corp */
  { id: 'drawers.kind', chapter: 'drawers', first: true, paths: ['construction.drawers.box'], certainty: 'confirm', samples: ['drawers'], outputs: [...everything, 'NEW'] },
  {
    id: 'drawers.runner', chapter: 'drawers', first: true, paths: ['runners.ball', 'runners.box'], certainty: 'brand', samples: ['drawers'], outputs: ['CUT', ...holes, 'SUPPLIES', 'CHECKS'],
    /* de sistemul cu laterale de metal tin si placile cutiei; la cutia ascunsa, lista de cumparaturi scrie si codul glisierei */
    outputWhen: { CUT: boxIs('METAL'), SUPPLIES: boxIs('HIDDEN') },
    only: { 'runners.ball': boxIs('HIDDEN', 'BALL'), 'runners.box': boxIs('METAL') },
  },
  {
    /* la cutia firmei, glisiera ascunsa care nu e Matrix ramane dupa sablon: n-are gauri de ales */
    id: 'drawers.runnerHoles', chapter: 'drawers', first: true, paths: ['runners.diameterMm', 'runners.depthMm'], certainty: 'brand', samples: ['drawers'], outputs: holes,
    when: { ...on('runners.ball', 'BALL_45', 'MATRIX_UM_A30'), and: boxIs('HIDDEN', 'BALL'), or: { ...on('runners.box', ...BOX_RUNNERS.filter((x) => x !== 'TEMPLATE')), and: boxIs('METAL') } },
    presets: [{ id: 'HOLE', values: { 'runners.diameterMm': 5, 'runners.depthMm': 13 } }, { id: 'MARK', values: { 'runners.diameterMm': 3, 'runners.depthMm': 2 } }],
  },
  { id: 'drawers.backFreeMm', chapter: 'drawers', paths: ['construction.drawers.clearanceMm', 'construction.drawers.lengthsMm'], certainty: 'sure', samples: ['drawers'], outputs: [...everything, 'CHECKS'], when: boxIs('HIDDEN') },
  { id: 'drawers.sideHeightsMm', chapter: 'drawers', paths: ['construction.drawers.sideHeightsMm'], certainty: 'confirm', samples: ['drawers'], outputs: everything, when: boxIs('HIDDEN') },
  {
    id: 'drawers.boxSizes', chapter: 'drawers', certainty: 'confirm', samples: ['drawers'], outputs: everything, when: boxIs('HIDDEN'),
    paths: ['construction.drawers.playMm', 'construction.drawers.rowMm', 'construction.drawers.belowRowMm', 'construction.drawers.bottomLiftMm', 'construction.drawers.topFreeMm'],
  },
  {
    id: 'drawers.boxJoint', chapter: 'drawers', first: true, paths: ['joinery.boxJoint', 'joinery.boxCamDistanceMm', 'joinery.boxCamDepthMm'], certainty: 'brand', samples: ['drawers'], outputs: fittings, when: boxIs('HIDDEN', 'BALL'),
    only: { 'joinery.boxCamDistanceMm': on('joinery.boxJoint', 'MINIFIX'), 'joinery.boxCamDepthMm': on('joinery.boxJoint', 'MINIFIX') },
  },

  /* corpuri late, laturi vazute si masti */
  { id: 'carcass.middleFromMm', chapter: 'wide', paths: ['construction.carcass.middleFromMm'], certainty: 'sure', samples: ['wide'], outputs: everything, presets: [{ id: 'NEVER', values: { 'construction.carcass.middleFromMm': CONSTRUCTION_LIMITS['carcass.middleFromMm'][1] } }] },
  { id: 'carcass.top', chapter: 'wide', paths: ['construction.carcass.liftTop', 'construction.carcass.lowTop'], certainty: 'confirm', samples: ['chest', 'lift'], outputs: everything },
  { id: 'carcass.visibleSide', chapter: 'wide', paths: ['construction.carcass.seenSide'], certainty: 'sure', samples: ['chest'], outputs: everything, when: on('construction.carcass.bottom', 'UNDER_SIDES') },
  { id: 'panels.kind', chapter: 'wide', paths: ['construction.panels.seenSide'], certainty: 'confirm', samples: ['seen'], outputs: everything },
  { id: 'panels.overFrontMm', chapter: 'wide', paths: ['construction.panels.overFrontMm', 'construction.panels.toFloor'], certainty: 'sure', samples: ['seen'], outputs: boards, when: on('construction.panels.seenSide', 'PANEL') },
  { id: 'fillers.extraMm', chapter: 'wide', paths: ['construction.panels.fillerExtraMm'], certainty: 'sure', samples: ['seen'], outputs: boards },

  /* lista de debitare */
  { id: 'lists.format', chapter: 'list', paths: ['lists.format'], certainty: 'sure', samples: [], outputs: ['CUT'] },
  { id: 'lists.partCodes', chapter: 'list', paths: ['lists.codes'], certainty: 'confirm', samples: [], outputs: ['CUT', 'DRILL', 'SHEETS'] },
  { id: 'lists.bandCodes', chapter: 'list', paths: ['lists.bandThin', 'lists.bandThick', 'lists.bandDouble', 'lists.backTexture'], certainty: 'sure', samples: [], outputs: ['CUT', 'SHEETS', 'SUPPLIES'] },
  { id: 'lists.barcode', chapter: 'list', paths: ['lists.programName'], certainty: 'confirm', samples: [], outputs: ['CUT', 'DRILL', 'SHEETS'] },
  { id: 'lists.extra', chapter: 'list', paths: ['lists.extraSheetsPct', 'lists.extraBandPct'], certainty: 'sure', samples: [], outputs: ['SUPPLIES', 'SHEETS'] },

  /* utilajele */
  {
    id: 'machine.minPartMm', chapter: 'machine', certainty: 'sure', samples: [], outputs: ['CHECKS', 'CUT', 'DRILL', 'SHEETS'],
    paths: ['machine.cutLengthMm', 'machine.cutWidthMm', 'machine.bandLengthMm', 'machine.bandWidthMm', 'machine.minLengthMm', 'machine.minWidthMm'],
  },
  { id: 'machine.maxDrillMm', chapter: 'machine', paths: ['machine.maxLengthMm', 'machine.maxWidthMm', 'machine.maxThicknessMm'], certainty: 'sure', samples: [], outputs: ['CHECKS', 'DRILL', 'SHEETS'] },
  { id: 'machine.bits', chapter: 'machine', paths: ['machine.drills', 'machine.edgeDrills'], certainty: 'sure', samples: [], outputs: ['CHECKS', 'DRILL', 'SHEETS'] },
  { id: 'machine.depths', chapter: 'machine', paths: ['machine.throughMm', 'machine.edgeDepthMm'], certainty: 'sure', samples: [], outputs: [...holes, 'CHECKS'] },
  { id: 'machine.dialect', chapter: 'machine', paths: ['machine.dialect'], certainty: 'confirm', samples: [], outputs: ['DRILL', 'SHEETS'] },
  {
    id: 'machine.passes', chapter: 'machine', paths: ['machine.onePass', 'machine.insideDown'], certainty: 'confirm', samples: [], outputs: ['DRILL', 'SHEETS'], when: on('machine.dialect', 'WEEKE'),
    only: { 'machine.insideDown': on('machine.onePass', true) },
  },
];
export const QUESTIONS: readonly Question[] = ROWS.map(({ only, first, presets, ...row }) => ({
  ...row, first: !!first, presets: presets ?? [],
  fields: row.paths.map((path) => ({ ...fieldOf(path), ...(only?.[path] ? { when: only[path] } : {}) })),
}));
const BY_ID: ReadonlyMap<string, Question> = new Map(QUESTIONS.map((q) => [q.id, q]));
export const questionById = (id: string | null | undefined): Question | undefined => (id ? BY_ID.get(id) : undefined);
const BY_PATH: ReadonlyMap<string, Question> = new Map(QUESTIONS.flatMap((q) => q.paths.map((p) => [p as string, q] as const)));
export const questionOf = (path: string): Question | undefined => BY_PATH.get(path);

/** reguli fara intrebare: se schimba doar in fila „Producție”, langa toate cotele */
export const RULES_WITHOUT_QUESTION: readonly RuleKey[] = [
  'joinery.system', 'joinery.grid', 'joinery.frontMm', 'joinery.rearMm', 'joinery.confirmatEndMm', 'joinery.camFace', 'joinery.camDistanceMm', 'joinery.camDiameterMm', 'joinery.camDepthMm', 'joinery.boltEdgeDiameterMm', 'joinery.boltFaceDiameterMm', 'joinery.boltFaceDepthMm',
  'joinery.dowelDiameterMm', 'joinery.dowelFaceDepthMm', 'joinery.dowelEdgeDepthMm',
  'shelves.holes', 'shelves.extraPositions', 'shelves.diameterMm', 'shelves.depthMm', 'shelves.supportOffsetMm',
  'hinges.cupDiameterMm', 'hinges.cupDepthMm', 'hinges.plate', 'hinges.plateSetbackMm', 'hinges.plateDiameterMm', 'hinges.plateDepthMm',
  'sliding.heightDeductionMm', 'sliding.trackDepthMm', 'legs.frontMm', 'legs.frontOtherMm', 'rails.holes', 'rails.diameterMm', 'rails.depthMm',
  'handles.holes', 'handles.spacingMm', 'handles.diameterMm', 'handles.doorEdgeMm', 'handles.doorEndMm', 'handles.tallCentreMm', 'handles.drawer', 'handles.drawerTopMm',
  'files.flipAxis', 'files.programSize', 'hand.countersinkMm', 'hand.backScrewStepMm', 'hand.wallFixFromMm', 'hand.worktopFromBelow',
];
/** campurile vechi din „Avansat” (MOVED_ADVANCED_RULES) → intrebarea care le tine locul */
export const MOVED_RULE_QUESTIONS: Readonly<Record<string, { question: string; path: RuleKey }>> = {
  frontGapMm: { question: 'fronts.gapMm', path: 'construction.fronts.gapMm' }, compartmentMaxMm: { question: 'carcass.middleFromMm', path: 'construction.carcass.middleFromMm' },
  plinthHeightKitchenMm: { question: 'legs.kitchenMm', path: 'construction.legs.kitchenMm' }, plinthHeightMm: { question: 'legs.otherMm', path: 'construction.legs.otherMm' },
  plinthOtherRooms: { question: 'plinth.kind', path: 'construction.plinth.other' }, joinery: { question: 'joints.hidden', path: 'construction.joints.screw' },
  endPanelExtraMm: { question: 'panels.overFrontMm', path: 'construction.panels.overFrontMm' }, hingesByHeight: { question: 'hinges.count', path: 'construction.hinges.byHeight' },
};

/* ------------------------------ ce a raspuns firma ------------------------------ */
type AnyRec = Record<string, unknown>;
const rec = (v: unknown): AnyRec => (v && typeof v === 'object' && !Array.isArray(v) ? (v as AnyRec) : {});
const own = (o: AnyRec, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);
const at = (o: unknown, path: string): unknown => path.split('.').reduce<unknown>((x, k) => (own(rec(x), k) ? rec(x)[k] : undefined), o);
export const sameAnswer = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

const START: AnyRec = { ...START_PRODUCTION_RULES, construction: START_CONSTRUCTION, lists: START_LIST_RULES, machine: START_MACHINE_RULES };
/* sub cea mai mica laterala de sertar care se poate face, motorul o ridica singur: ce nu a scris firma se arata deja ridicat, deci
   nici „asa lucram” nu salveaza o cota care ar iesi alta */
const SIDES: RuleKey = 'construction.drawers.sideHeightsMm';
const raised = (path: RuleKey, value: unknown, k: ConstructionRules): unknown => (path === SIDES && Array.isArray(value) ? [...new Set((value as number[]).map((h) => Math.max(minDrawerSide(k), h)))] : value);
/** valoarea de pornire, cea dupa care se lucreaza inainte de raspuns; undefined = regula nu are una */
export const startValue = (path: RuleKey, k: ConstructionRules = START_CONSTRUCTION): unknown => raised(path, at(START, path), k);
/* glisiera ascunsa se propune doar la cutia ei */
const suggestedValue = (path: RuleKey, box: ConstructionRules['drawers']['box']): unknown => (path === 'runners.ball' && box !== 'HIDDEN' ? undefined : at(SUGGESTED_PRODUCTION_RULES, path));
/* codul cantului urmeaza cantul firmei: latimea benzii / grosimea, apoi cat ia freza */
const BAND_CODES: readonly RuleKey[] = ['lists.bandThin', 'lists.bandThick', 'lists.bandDouble'];
const bandCodeOf = (path: RuleKey, bands: ConstructionRules['bands']): unknown => at({ lists: resolveListRules({}, bands) }, path);
/** ce propune intrebarea: la gaurile legate de o marca altceva decat pornirea, care e „dupa sablon” */
export const proposedValue = (path: RuleKey, k: ConstructionRules = START_CONSTRUCTION): unknown => suggestedValue(path, k.drawers.box) ?? (BAND_CODES.includes(path) ? bandCodeOf(path, k.bands) : startValue(path, k));
/* cutia pe glisiere ascunse are cotele glisierei Matrix: TANDEM 560H cere alta cutie, cu laterale de cel mult 16 mm, deci nu i se dau gauri
   (test/question-conflicts.test.ts incearca fiecare glisiera pe fiecare cutie) */
const RUNNER: RuleKey = 'runners.ball', HIDDEN_BOX_RUNNERS: readonly string[] = ['TEMPLATE', 'MATRIX_UM_A30'], BALL_BOX_RUNNERS: readonly string[] = ['TEMPLATE', 'BALL_45'];
/** glisierele care se potrivesc cu cutia: motorul le lasa „dupa sablon” pe celelalte */
export const choicesNow = (f: QuestionField, read: ReadAnswer): readonly string[] =>
  (f.path === RUNNER ? BALL_RUNNERS.filter((c) => (read('construction.drawers.box') === 'HIDDEN' ? HIDDEN_BOX_RUNNERS : BALL_BOX_RUNNERS).includes(c)) : f.choices ?? []);

export interface FirmRules {
  /** sectiunea `production`, asa cum e salvata */
  stored: Readonly<AnyRec>;
  /** ales in „Avansat”: sub blat vine o placa intreaga, deci nu exista traverse */
  fullTop: boolean;
  later: ReadonlySet<string>;
  /** regulile dupa care se lucreaza acum: raspunsurile peste pornire si peste valorile vechi din „Avansat” */
  construction: ConstructionRules;
  rules: ProductionRules;
}
export function firmRules(production: unknown, advanced?: unknown): FirmRules {
  const stored = rec(production);
  /* aceeasi compunere ca la motor si la server: si ce se deduce din gaurire (prinderile, suruburile spatelui) intra in pretul corpului de proba */
  const construction = constructionOfSections({ production: stored, advanced });
  const later = Array.isArray(stored.later) ? stored.later.filter((x): x is string => typeof x === 'string') : [];
  return { stored, fullTop: rec(advanced).worktopRails === false, later: new Set(later), construction, rules: resolveProductionRules(stored as ProductionRulesInput, { construction }) };
}

/* Reguli din fila cu toate cotele care hotarasc acelasi lucru ca o intrebare. Cat timp sunt scrise, motorul le asculta pe ele: intrebarea
   arata ce iese de fapt, iar raspunsul ei le sterge. Altfel s-ar salva „cu eurosurub”, iar masina ar gauri in continuare excentrice.
   Una noua, uitata aici, pica in test/question-conflicts.test.ts */
const OLDER: Partial<Record<RuleKey, { path: RuleKey; means: (firm: FirmRules) => unknown }>> = {
  'construction.joints.screw': { path: 'joinery.system', means: ({ rules }) => (rules.joinery.system === 'ECCENTRIC' ? 'CAM' : rules.joinery.system === 'CONFIRMAT' ? 'EURO' : undefined) },
  /* pe grila de 32 sau simetric, prima prindere sta la cota de acolo, iar numarul lor e fix */
  'construction.joints.endMm': { path: 'joinery.grid', means: (firm) => (firm.rules.joinery.grid === 'EVEN' ? undefined : currentValue(firm, 'construction.joints.screw') === 'CAM' ? firm.rules.joinery.frontMm : firm.rules.joinery.confirmatEndMm) },
};
/** regula mai veche care hotaraste acum in locul raspunsului; null = raspunsul (sau pornirea) e cel folosit */
export function olderRule(firm: FirmRules, path: RuleKey): { path: RuleKey; value: unknown } | null {
  const older = OLDER[path], value = older && at(firm.stored, older.path) !== undefined ? older.means(firm) : undefined;
  return older && value !== undefined ? { path: older.path, value } : null;
}
/** glisiera scrisa de firma, pe care cutia ei de acum nu o primeste: gaurile ei nu mai sunt in program. Nu mai e un raspuns: intrebarea se pune
    din nou si spune de ce. null = nu e cazul */
export function lostRunner(firm: FirmRules): string | null {
  const said = at(firm.stored, RUNNER), box = firm.construction.drawers.box;
  if (box === 'METAL' || said === 'TEMPLATE' || !(BALL_RUNNERS as readonly unknown[]).includes(said)) return null;
  return firm.rules.runners.ball === 'TEMPLATE' || (box === 'HIDDEN' && !HIDDEN_BOX_RUNNERS.includes(said as string)) ? (said as string) : null;
}
/** firma a hotarat ea valoarea, aici sau printr-o regula mai veche; null conta doar in fila veche, ca „lipsa” */
export const isGiven = (firm: FirmRules, path: RuleKey): boolean => {
  const v = at(firm.stored, path);
  return (v !== undefined && v !== null && !(path === RUNNER && lostRunner(firm))) || olderRule(firm, path) !== null;
};
/** valoarea dupa care se lucreaza acum; cea scrisa de firma, asa cum a scris-o ea */
export function currentValue(firm: FirmRules, path: RuleKey): unknown {
  const older = olderRule(firm, path);
  if (older) return older.value;
  if (path === RUNNER && lostRunner(firm)) return 'TEMPLATE';
  const v = at(path.startsWith('construction.') ? firm : firm.rules, path);
  return isGiven(firm, path) ? v : raised(path, v, firm.construction);
}
/** ce arata intrebarea: raspunsul firmei, altfel propunerea, altfel valoarea dupa care se lucreaza */
export const shownValue = (firm: FirmRules, path: RuleKey): unknown => (isGiven(firm, path) ? currentValue(firm, path) : suggestedValue(path, firm.construction.drawers.box) ?? currentValue(firm, path));
/** valoare veche din „Avansat”, inca neconfirmata aici. Doar constructia are asa ceva; codul cantului, de pilda, urmeaza grosimea lui */
export const isOldValue = (firm: FirmRules, path: RuleKey): boolean => path.startsWith('construction.') && !isGiven(firm, path) && !sameAnswer(currentValue(firm, path), startValue(path, firm.construction));

export type ReadAnswer = (path: RuleKey) => unknown;
/** raspunsurile de pe ecran peste ce arata intrebarea */
export const readWith = (firm: FirmRules, draft: Partial<Record<RuleKey, unknown>> = {}): ReadAnswer => (path) => (own(draft, path) ? draft[path] : shownValue(firm, path));
const holds = (c: Condition | undefined, read: ReadAnswer): boolean => !c || (c.is.includes(read(c.path)) && holds(c.and, read)) || (!!c.or && holds(c.or, read));
/** regulile de care depinde daca se pune intrebarea */
export const conditionPaths = (c: Condition | undefined): RuleKey[] => (c ? [c.path, ...conditionPaths(c.and), ...conditionPaths(c.or)] : []);
/* laterala de sertar porneste de la cea mai mica posibila la fundul de pe ecran, nu de la limita larga a listei */
const drawersOf = (read: ReadAnswer): ConstructionRules => ({ ...START_CONSTRUCTION, drawers: Object.fromEntries(Object.entries(START_CONSTRUCTION.drawers).map(([key, start]) => { const v = read(`construction.drawers.${key}` as RuleKey); return [key, typeof v === typeof start ? v : start]; })) as unknown as ConstructionRules['drawers'] });
const limitedNow = (f: QuestionField, read: ReadAnswer): QuestionField => (f.path === SIDES && f.limits ? { ...f, limits: [Math.max(f.limits[0], minDrawerSide(drawersOf(read))), f.limits[1]] } : f);
/** campurile care conteaza la valorile de acum, cu limitele de acum */
export const fieldsNow = (q: Question, read: ReadAnswer): QuestionField[] => q.fields.filter((f) => holds(f.when, read)).map((f) => limitedNow(f, read));
/** in ce se vede raspunsul la alegerile de acum */
export const outputsNow = (q: Question, read: ReadAnswer): QuestionOutput[] => q.outputs.filter((o) => holds(q.outputWhen?.[o], read));
/* cotele traverselor de sub blat: la cine pune o placa intreaga (din „Avansat”) nu schimba nimic */
const RAILS: readonly RuleKey[] = ['construction.carcass.railWidthMm', 'construction.joints.railEndMm', 'construction.bands.rail'];
/** intrebarea vorbeste si despre traverse, dar firma nu are: pagina o spune, cu drumul spre setarea ei */
export const withoutRails = (firm: FirmRules, q: Question): boolean => firm.fullTop && q.paths.some((p) => RAILS.includes(p));
/** intrebarea conteaza la raspunsurile de acum */
export const isAsked = (firm: FirmRules, q: Question): boolean => holds(q.when, readWith(firm)) && !(firm.fullTop && q.paths.every((p) => RAILS.includes(p)));
export const askedQuestions = (firm: FirmRules, list: readonly Question[] = QUESTIONS): Question[] => list.filter((q) => isAsked(firm, q));

/** Ce se face ACUM la o intrebare fara raspuns, cand e altceva decat propunerea ei: gaurile legate de o marca nu se dau pana nu raspunde firma.
    null = propunerea e chiar valoarea folosita. `off` = nici macar nu se ajunge la ea (glisiera insasi e inca dupa sablon) */
export function usedNow(firm: FirmRules, q: Question): { read: ReadAnswer; off: boolean } | null {
  if (questionState(firm, q) === 'ANSWERED') return null;
  const read: ReadAnswer = (path) => currentValue(firm, path), off = !holds(q.when, read);
  return off || fieldsNow(q, readWith(firm)).some((f) => !sameAnswer(shownValue(firm, f.path), read(f.path))) ? { read, off } : null;
}

export type QuestionState = 'ANSWERED' | 'LATER' | 'OPEN';
export function questionState(firm: FirmRules, q: Question): QuestionState {
  if (fieldsNow(q, readWith(firm)).every((f) => isGiven(firm, f.path))) return 'ANSWERED';
  return firm.later.has(q.id) ? 'LATER' : 'OPEN';
}
/** campurile la care firma lucreaza altfel decat propunerea */
export const changedFields = (firm: FirmRules, q: Question): QuestionField[] =>
  fieldsNow(q, readWith(firm)).filter((f) => (isGiven(firm, f.path) || isOldValue(firm, f.path)) && !sameAnswer(shownValue(firm, f.path), proposedValue(f.path, firm.construction)));

export const FIRST_QUESTIONS: readonly Question[] = QUESTIONS.filter((q) => q.first);
export interface QuestionProgress { total: number; answered: number; later: number; open: number; changed: number }
export function questionProgress(firm: FirmRules, list: readonly Question[] = QUESTIONS): QuestionProgress {
  const out: QuestionProgress = { total: 0, answered: 0, later: 0, open: 0, changed: 0 };
  for (const q of askedQuestions(firm, list)) {
    const state = questionState(firm, q);
    out.total += 1;
    out[state === 'ANSWERED' ? 'answered' : state === 'LATER' ? 'later' : 'open'] += 1;
    if (changedFields(firm, q).length) out.changed += 1;
  }
  return out;
}
/** ordinea in care se raspunde: intai ce conteaza la primul corp */
export const questionOrder = (firm: FirmRules): Question[] => { const list = askedQuestions(firm); return [...list.filter((q) => q.first), ...list.filter((q) => !q.first)]; };

/* ------------------------------ cum se arata un numar ------------------------------ */
const two = (n: number): number => Math.round(n * 100) / 100;
const cupRadius = (read: ReadAnswer): number => (Number(read('hinges.cupDiameterMm')) || START_PRODUCTION_RULES.hinges.cupDiameterMm) / 2;
/** numarul din date → cel intrebat */
export const toShown = (f: Pick<QuestionField, 'shown'>, n: number, read: ReadAnswer): number => (f.shown === 'HALF' ? two(n / 2) : f.shown === 'CUP_CENTRE' ? two(n + cupRadius(read)) : n);
/** numarul scris pe ecran → cel din date */
export const fromShown = (f: Pick<QuestionField, 'shown'>, n: number, read: ReadAnswer): number => (f.shown === 'HALF' ? two(n * 2) : f.shown === 'CUP_CENTRE' ? two(n - cupRadius(read)) : n);

/* ------------------------------ ce se trimite ------------------------------ */
/** corpul lui PATCH /quoting/rules/answers: `production` se imbina cheie cu cheie, `unset` sterge raspunsuri, `later` e lista intreaga */
export interface AnswersBody { production: AnyRec; unset?: string[]; later?: string[] }
function put(target: AnyRec, path: string, value: unknown): void {
  const keys = path.split('.'), last = keys.pop() as string;
  let o = target;
  for (const k of keys) { if (!own(o, k)) o[k] = {}; o = o[k] as AnyRec; }
  o[last] = value;
}
/* listele de numere pleaca asa cum le citeste motorul: fara dubluri, in ordinea lor */
const tidy = (f: QuestionField, v: unknown): unknown =>
  f.kind === 'NUMBERS' && Array.isArray(v) ? [...new Set(v as number[])].sort((a, b) => (f.path === 'construction.drawers.lengthsMm' ? b - a : a - b)) : v;
const withoutLater = (firm: FirmRules, ids: readonly string[]): Pick<AnswersBody, 'later'> => (ids.some((id) => firm.later.has(id)) ? { later: [...firm.later].filter((id) => !ids.includes(id)) } : {});

/** un raspuns: toate campurile care conteaza, scrise si cand sunt egale cu pornirea */
export function answerBody(firm: FirmRules, q: Question, read: ReadAnswer = readWith(firm)): AnswersBody {
  const production: AnyRec = {};
  for (const f of fieldsNow(q, read)) { const v = read(f.path); if (v !== undefined) put(production, f.path, tidy(f, v)); }
  /* alt cant: codul confirmat asa cum era propus se schimba odata cu el, altfel lista ar cere in continuare banda de dinainte */
  const bands = { ...firm.construction.bands } as ConstructionRules['bands'] & AnyRec;
  for (const p of ['thinMm', 'thickMm', 'premillMm'] as const) { const path = `construction.bands.${p}` as const, v = read(path); if (q.paths.includes(path) && typeof v === 'number') bands[p] = v; }
  for (const p of BAND_CODES) { const now = bandCodeOf(p, bands); if (at(firm.stored, p) === bandCodeOf(p, firm.construction.bands) && at(firm.stored, p) !== now) put(production, p, now); }
  /* regula mai veche care ar hotari altfel decat raspunsul pleaca odata cu el. Cat spun acelasi lucru ramane: ea tine si peste prinderea
     aleasa pe un singur corp, deci o simpla confirmare nu schimba nimic */
  const unset: string[] = fieldsNow(q, read).flatMap((f) => { const older = olderRule(firm, f.path); return older && !sameAnswer(older.value, read(f.path)) ? [older.path] : []; });
  /* alta cutie de sertar: glisiera confirmata pentru cea dinainte se intreaba din nou */
  const box: RuleKey = 'construction.drawers.box', runner = questionOf(RUNNER)?.fields.find((f) => f.path === RUNNER), old = at(firm.stored, RUNNER);
  if (q.paths.includes(box) && read(box) !== firm.construction.drawers.box && runner && typeof old === 'string' && !choicesNow(runner, read).includes(old)) unset.push(RUNNER);
  return { production, ...(unset.length ? { unset } : {}), ...withoutLater(firm, [q.id]) };
}
/** „Nu stiu acum” */
export const laterBody = (firm: FirmRules, q: Question): AnswersBody => ({ production: {}, later: [...new Set([...firm.later, q.id])] });

export interface AgreeAnswer {
  body: AnswersBody;
  /** intrebarile la care se raspunde acum, dintr-o apasare */
  agreed: Question[];
  /** raman de intrebat pe rand: ce tine de o marca sau e de verificat */
  left: Question[];
  /** au un raspuns scris pe ecran si inca nesalvat: pornirea nu se confirma pe deasupra lui, omul il salveaza singur */
  typed: Question[];
}
const NONE_TYPED: ReadonlySet<string> = new Set();
function agree(firm: FirmRules, list: readonly Question[], takes: (q: Question) => boolean, ids: ReadonlySet<string>): AgreeAnswer {
  const production: AnyRec = {}, agreed: Question[] = [], left: Question[] = [], typed: Question[] = [], read = readWith(firm);
  for (const q of askedQuestions(firm, list)) {
    if (ids.has(q.id)) { typed.push(q); continue; }
    if (questionState(firm, q) === 'ANSWERED') continue;
    if (!takes(q)) { left.push(q); continue; }
    /* un raspuns dat ramane neatins; se scriu doar cotele care lipsesc */
    for (const f of fieldsNow(q, read)) if (!isGiven(firm, f.path)) put(production, f.path, read(f.path));
    agreed.push(q);
  }
  return { body: { production, ...withoutLater(firm, agreed.map((q) => q.id)) }, agreed, left, typed };
}
/** „Toate din capitol sunt ca la noi”: doar cotele sigure; ce tine de o marca sau e de verificat se intreaba pe rand. `typed` = intrebarile
    cu un raspuns scris si nesalvat */
export const agreeChapter = (firm: FirmRules, chapter: QuestionChapter, typed = NONE_TYPED): AgreeAnswer => agree(firm, QUESTIONS.filter((q) => q.chapter === chapter), (q) => q.certainty === 'sure', typed);
/** „Toate raspunsurile propuse sunt ale noastre”: si gaurile legate de o marca. Firma care a ales o glisiera pentru alta cutie nu primeste pe
    ascuns gaurile celei propuse: intrebarea ei ramane de raspuns */
export const agreeAll = (firm: FirmRules, typed = NONE_TYPED): AgreeAnswer => agree(firm, QUESTIONS, (q) => !(q.paths.includes(RUNNER) && lostRunner(firm)), typed);

/** sectiunea dupa ce serverul primeste corpul: pentru proba de pe ecran, inainte de salvare */
export function applyAnswers(stored: unknown, body: AnswersBody): AnyRec {
  const merge = (a: unknown, b: AnyRec): AnyRec => {
    const out = { ...rec(a) };
    for (const [k, v] of Object.entries(b)) out[k] = v && typeof v === 'object' && !Array.isArray(v) ? merge(out[k], v as AnyRec) : v;
    return out;
  };
  const drop = (o: AnyRec, [key, ...rest]: string[]): AnyRec => {
    if (!own(o, key)) return o;
    const { [key]: value, ...others } = o;
    if (!rest.length) return others;
    const inner = drop(rec(value), rest);
    return Object.keys(inner).length ? { ...others, [key]: inner } : others;
  };
  const out = (body.unset ?? []).reduce((o, path) => drop(o, path.split('.')), merge(stored, body.production));
  return body.later ? { ...out, later: [...body.later] } : out;
}

/* ------------------------------ verificarea unui raspuns ------------------------------ */
export type AnswerProblem = 'EMPTY' | 'RANGE' | 'TOO_MANY' | 'CODE' | 'STEPS' | 'THIN_THICK' | 'MIN_MAX' | 'SCREW_HOLD';
/** cate balamale poate avea o usa */
export const HINGE_COUNTS: readonly [number, number] = HINGE_ROWS.hinges;
const inside = (v: unknown, limits: readonly [number, number] | undefined): boolean => typeof v === 'number' && Number.isFinite(v) && (!limits || (v >= limits[0] && v <= limits[1]));
/** de ce nu se poate salva valoarea unui camp; null = e buna */
export function answerProblem(field: QuestionField, value: unknown): AnswerProblem | null {
  if (value === null || value === undefined || value === '') return 'EMPTY';
  switch (field.kind) {
    case 'NUMBER': return inside(value, field.limits) && (field.unit !== null || Number.isInteger(value)) ? null : 'RANGE';
    case 'CHOICE': return field.choices?.includes(String(value)) ? null : 'EMPTY';
    case 'SWITCH': return typeof value === 'boolean' ? null : 'EMPTY';
    case 'CODE': return typeof value === 'string' && field.pattern?.test(value) ? null : 'CODE';
    case 'CODES': return PART_CODE_KEYS.every((k) => { const code = rec(value)[k]; return typeof code === 'string' && !!field.pattern?.test(code); }) ? null : 'CODE';
    case 'NUMBERS': {
      if (!Array.isArray(value) || !value.length) return 'EMPTY';
      if (field.max && value.length > field.max) return 'TOO_MANY';
      return value.every((v) => inside(v, field.limits)) ? null : 'RANGE';
    }
    case 'HINGES': {
      if (!Array.isArray(value) || !value.length) return 'EMPTY';
      if (field.max && value.length > field.max) return 'TOO_MANY';
      const rows = value.map(rec), heights = rows.map((r) => r.maxHeightMm);
      if (rows.some((r) => !inside(r.hinges, HINGE_COUNTS) || !Number.isInteger(r.hinges)) || heights.slice(0, -1).some((h) => !inside(h, field.limits))) return 'RANGE';
      /* treptele urca, iar ultima e „peste” */
      return heights.every((h, i) => (i === heights.length - 1 ? h === null : i === 0 || (h as number) > (heights[i - 1] as number))) ? null : 'STEPS';
    }
  }
}
/* doua cote care nu se pot intrece: cea mica, cea mare; `apart` = nici macar egale (surubul nu ar mai tine in nimic) */
const PAIRS: readonly [low: RuleKey, high: RuleKey, problem: AnswerProblem, apart?: true][] = [
  ['joinery.confirmatEdgeDiameterMm', 'joinery.confirmatFaceDiameterMm', 'SCREW_HOLD', true],
  ['construction.bands.thinMm', 'construction.bands.thickMm', 'THIN_THICK'], ['machine.minLengthMm', 'machine.maxLengthMm', 'MIN_MAX'], ['machine.minWidthMm', 'machine.maxWidthMm', 'MIN_MAX'],
];
/** problemele unui raspuns intreg, pe campuri */
export function questionProblems(q: Question, read: ReadAnswer): Partial<Record<RuleKey, AnswerProblem>> {
  const out: Partial<Record<RuleKey, AnswerProblem>> = {};
  for (const f of fieldsNow(q, read)) { const p = answerProblem(f, read(f.path)); if (p) out[f.path] = p; }
  for (const [low, high, problem, apart] of PAIRS) {
    const path = q.paths.includes(high) ? high : q.paths.includes(low) ? low : null, a = read(low), b = read(high);
    if (path && !out[path] && typeof a === 'number' && typeof b === 'number' && (a > b || (apart && a === b))) out[path] = problem;
  }
  return out;
}

/** cotele salvate care nu se mai pot scrie azi, fiindca alt raspuns al firmei le-a strans limitele: se arata asa cum sunt si se lucreaza cu
    ele pana cand firma salveaza alt raspuns la intrebarea lor */
export const outgrown = (firm: FirmRules, q: Question): QuestionField[] =>
  fieldsNow(q, readWith(firm)).filter((f) => isGiven(firm, f.path) && (f.kind === 'NUMBER' || f.kind === 'NUMBERS') && answerProblem(f, currentValue(firm, f.path)) === 'RANGE');
/** cutia cu fundul mai sus cere laterale mai inalte: cea mai joasa scrisa de firma si cea mai mica posibila; null = lista ei e buna */
export function sideAdvice(firm: FirmRules, q: Question, read: ReadAnswer): { lowest: number; least: number } | null {
  if (!q.paths.includes('construction.drawers.bottomLiftMm') || !isGiven(firm, SIDES)) return null;
  const lowest = Math.min(...(currentValue(firm, SIDES) as number[])), least = minDrawerSide(drawersOf(read));
  return lowest < least ? { lowest, least } : null;
}

/** randul din fata al gaurilor de polita, cand polita e retrasa prea mult pentru cota scrisa: motorul il muta din 32 in 32 spre spate.
    null = se da chiar unde scrie */
export function shelfRowAdvice(firm: FirmRules, q: Question, read: ReadAnswer): { asked: number; drilled: number; setback: number; cover: number } | null {
  const asked = read('shelves.frontMm'), setback = read('construction.shelves.frontMm');
  if (!q.paths.some((p) => p === 'shelves.frontMm' || p === 'construction.shelves.frontMm') || read('shelves.holes') === 'NONE' || typeof asked !== 'number' || typeof setback !== 'number') return null;
  const cover = shelfFrontCover(firm.construction), drilled = asked + 32 * Math.max(0, Math.ceil((setback + cover - asked) / 32));
  return drilled === asked ? null : { asked, drilled, setback, cover };
}

/* cotele din care ies pretul si gaurile: se citesc pe nume inainte de „toate raspunsurile propuse sunt ale noastre”. Placuta balamalei
   nu are intrebare, se schimba in fila „Productie” */
const DECIDING: readonly { path: RuleKey; when?: Condition }[] = [
  { path: 'construction.bands.thinMm' }, { path: 'construction.bands.thickMm' }, { path: 'construction.fronts.gapMm' }, { path: 'joinery.confirmatFaceDiameterMm' },
  { path: 'hinges.plateSetbackMm', when: on('hinges.plate', 'EURO32') }, { path: 'construction.drawers.rowMm' },
];
/** cele nescrise inca de firma, care conteaza la alegerile ei de acum; `question` null = cota fara intrebare */
export function decidingNow(firm: FirmRules): { path: RuleKey; question: Question | null }[] {
  const read = readWith(firm);
  return DECIDING.flatMap(({ path, when }) => {
    const question = questionOf(path) ?? null, counts = !question || (isAsked(firm, question) && fieldsNow(question, read).some((f) => f.path === path));
    return counts && holds(when, read) && !isGiven(firm, path) ? [{ path, question }] : [];
  });
}

/* axul picioarelor din fata urmeaza singur plinta; o cota scrisa de firma nu se mai muta */
const CLIP_PLAY_MM = 2;
const LEGS_OF_PLINTH: Readonly<Partial<Record<RuleKey, RuleKey>>> = { 'construction.plinth.setbackKitchenMm': 'legs.frontMm', 'construction.plinth.setbackOtherMm': 'legs.frontOtherMm' };
/** picioarele scrise de firma nu mai ajung la clipsul plintei: unde sunt si unde ar trebui sa fie; null = clipsul ajunge */
export function clipAdvice(firm: FirmRules, q: Question, read: ReadAnswer): { legMm: number; wantedMm: number } | null {
  for (const path of q.paths) {
    const leg = LEGS_OF_PLINTH[path], back = leg && isGiven(firm, leg) ? read(path) : undefined, legMm = leg ? currentValue(firm, leg) : undefined;
    if (typeof back === 'number' && typeof legMm === 'number' && Math.abs(legMm - back - LEG_BEHIND_PLINTH_MM) > CLIP_PLAY_MM) return { legMm, wantedMm: back + LEG_BEHIND_PLINTH_MM };
  }
  return null;
}
