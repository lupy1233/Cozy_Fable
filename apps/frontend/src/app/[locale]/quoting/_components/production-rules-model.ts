import { production } from '@marketplace/pricing';

// Productie — regulile de gaurire ale firmei, partea fara interfata: valorile intregi (peste implicitele motorului), partea
// care se salveaza (doar ce difera de implicit), variantele gata facute si ce camp conteaza la ce alegere. Limitele, optiunile
// si implicitele vin din motor (production.*); aici nu se rescrie niciuna.

export type Rules = production.ProductionRules;
export type RulesInput = production.ProductionRulesInput;
export type RuleGroup = keyof Rules;
export type RulePath = { [G in RuleGroup]-?: `${G}.${Extract<keyof NonNullable<Rules[G]>, string>}` }[RuleGroup];
export type RuleValue = string | number | true | null;
// imbinarea din ofertare (regula „Imbinarea” din fila Avansat): ce inseamna „ca in oferta” pentru firma asta
export type QuoteJoinery = 'confirmat' | 'demontabil';

type Loose = Record<string, Record<string, RuleValue>>;
export const DEFAULTS: Rules = production.DEFAULT_PRODUCTION_RULES;
// regulile fara valoare implicita nu apar in implicite: vin din lista motorului
export const RULE_PATHS: RulePath[] = [...Object.entries(DEFAULTS).flatMap(([group, keys]) => Object.keys(keys as object).map((k) => `${group}.${k}` as RulePath)), ...production.OPTIONAL_PRODUCTION_RULES];
const OPTIONAL: ReadonlySet<string> = new Set(production.OPTIONAL_PRODUCTION_RULES);
// lipsa = ca pana acum. Cat lipseste, motorul nu o scrie nici in raspuns; de aceea aici se scoate cheia, nu se scrie null
export const isOptional = (path: RulePath): boolean => OPTIONAL.has(path);

const split = (path: RulePath) => path.split('.') as [RuleGroup, string];
export const groupOf = (path: RulePath): RuleGroup => split(path)[0];
export function readRule(rules: Rules, path: RulePath): RuleValue {
  const [group, key] = split(path);
  return (rules as unknown as Loose)[group]?.[key] ?? null;
}
export function writeRule(rules: Rules, path: RulePath, value: RuleValue): Rules {
  const [group, key] = split(path);
  if (value !== null || !isOptional(path)) return { ...rules, [group]: { ...rules[group], [key]: value } };
  const all = { ...(rules as unknown as Loose) }, own = { ...all[group] };
  delete own[key];
  // o grupa care nu are nicio valoare implicita (lucrul de mana) dispare cu totul
  if (Object.keys(own).length) all[group] = own; else delete all[group];
  return all as unknown as Rules;
}
export const limitsOf = (path: RulePath): [number, number] => production.PRODUCTION_RULE_LIMITS[path] ?? [0, 0];
// singura regula numarata, nu masurata: schema cere numar intreg
export const isWhole = (path: RulePath): boolean => path === 'shelves.extraPositions';
// implicit null = „automat” (dupa grosimea placii), in afara de o cota pe care o stie doar fisa sistemului si de regulile fara
// valoare implicita: acolo null = necompletat
export const isNullable = (path: RulePath): boolean => readRule(DEFAULTS, path) === null;
export const isBlankable = (path: RulePath): boolean => path === 'sliding.heightDeductionMm' || isOptional(path);
// „da” sau nimic: motorul nu cunoaste „nu”
export const isYesNo = (path: RulePath): boolean => isOptional(path) && !production.PRODUCTION_RULE_LIMITS[path];

/* ------------------------------ ce se salveaza ------------------------------ */
// sectiunea salvata, completata cu implicitele (o cheie necunoscuta sau in afara limitelor nu strica nimic)
export const fullRules = (stored: unknown): Rules => production.resolveProductionRules((stored ?? {}) as RulesInput);
export const isChanged = (rules: Rules, path: RulePath): boolean => readRule(rules, path) !== readRule(DEFAULTS, path);
export const changedPaths = (rules: Rules, group?: RuleGroup): RulePath[] => RULE_PATHS.filter((p) => (!group || groupOf(p) === group) && isChanged(rules, p));

// doar cheile diferite de implicit; grupele goale dispar, deci {} = totul implicit
export function changedOnly(rules: Rules): RulesInput {
  const out: Loose = {};
  for (const path of changedPaths(rules)) {
    const [group, key] = split(path);
    (out[group] ??= {})[key] = readRule(rules, path);
  }
  return out as RulesInput;
}
export const sameRules = (a: unknown, b: unknown): boolean => JSON.stringify(changedOnly(fullRules(a))) === JSON.stringify(changedOnly(fullRules(b)));

/* ------------------------------ variantele ------------------------------ */
// O varianta scrie doar cheile ei; restul (diametre, adancimi) ramane cum e. „Ca in oferta” = implicitul motorului (AUTO):
// la o firma noua ofertele sunt cu confirmat, deci implicitul NU se poate numi „excentrice”.
export const PRESETS = {
  AS_QUOTED: { 'joinery.system': 'AUTO', 'joinery.grid': 'SNAP32', 'joinery.frontMm': 37, 'joinery.rearMm': 20, 'joinery.dowels': 'RAILS', 'joinery.confirmatEndMm': 50 },
  ECCENTRIC: { 'joinery.system': 'ECCENTRIC', 'joinery.grid': 'SNAP32', 'joinery.frontMm': 37, 'joinery.rearMm': 20, 'joinery.dowels': 'RAILS' },
  CONFIRMAT: { 'joinery.system': 'CONFIRMAT', 'joinery.confirmatEndMm': 50, 'joinery.dowels': 'RAILS' },
  SYMMETRIC: { 'joinery.system': 'ECCENTRIC', 'joinery.grid': 'SYMMETRIC', 'joinery.frontMm': 37, 'joinery.dowels': 'RAILS' },
} as const satisfies Record<string, Partial<Record<RulePath, RuleValue>>>;
export type PresetKey = keyof typeof PRESETS;
export const PRESET_KEYS = Object.keys(PRESETS) as PresetKey[];

const entriesOf = (key: PresetKey) => Object.entries(PRESETS[key]) as [RulePath, RuleValue][];
export const applyPreset = (rules: Rules, key: PresetKey): Rules => entriesOf(key).reduce((r, [path, value]) => writeRule(r, path, value), rules);
export const presetOf = (rules: Rules): PresetKey | null => PRESET_KEYS.find((key) => entriesOf(key).every(([path, value]) => readRule(rules, path) === value)) ?? null;

/* ------------------------------ ce camp conteaza ------------------------------ */
// Un camp fara efect la alegerile de acum nu se arata (de ex. cotele surubului de balama cand programul nu are gaurile lui).
// „Ca in oferta” poate da ambele imbinari, deci arata cotele amandurora.
export function isUsed(rules: Rules, path: RulePath): boolean {
  const { joinery: j, shelves, hinges, runners, handles, rails } = rules;
  const eccentric = j.system !== 'CONFIRMAT', confirmat = j.system !== 'ECCENTRIC';
  switch (path) {
    // cotele excentricului insusi conteaza si la „Confirmat”: unde surubul nu are loc (de ex. la un spate vazut) motorul
    // pune excentric, la locul confirmatului; grila si distantele de la muchii nu se mai folosesc atunci
    case 'joinery.grid':
    case 'joinery.frontMm':
      return eccentric;
    case 'joinery.rearMm':
      return eccentric && j.grid === 'SNAP32';
    case 'joinery.confirmatEndMm':
      return confirmat;
    case 'joinery.confirmatFaceDiameterMm':
    case 'joinery.confirmatEdgeDiameterMm':
    case 'joinery.confirmatEdgeDepthMm':
    case 'hand.countersinkMm':
      return confirmat || j.boxJoint === 'CONFIRMAT';
    case 'joinery.dowelDiameterMm':
    case 'joinery.dowelFaceDepthMm':
    case 'joinery.dowelEdgeDepthMm':
      return j.dowels !== 'NONE' || j.boxJoint === 'DOWEL';
    case 'shelves.extraPositions':
      return shelves.holes === 'AROUND';
    case 'shelves.diameterMm':
    case 'shelves.depthMm':
    case 'shelves.frontMm':
    case 'shelves.rearMm':
    case 'shelves.supportOffsetMm':
      return shelves.holes !== 'NONE';
    case 'hinges.screwDiameterMm':
    case 'hinges.screwDepthMm':
      return hinges.screwPattern !== 'NONE';
    case 'hinges.plateSetbackMm':
    case 'hinges.plateDiameterMm':
    case 'hinges.plateDepthMm':
      return hinges.plate !== 'NONE';
    case 'runners.diameterMm':
    case 'runners.depthMm':
      return runners.ball !== 'TEMPLATE' || runners.box !== 'TEMPLATE';
    case 'handles.spacingMm':
      return handles.holes === 'BAR';
    case 'handles.diameterMm':
    case 'handles.doorEdgeMm':
    case 'handles.doorEndMm':
    case 'handles.drawer':
    case 'handles.drawerTopMm':
      return handles.holes !== 'NONE';
    case 'rails.diameterMm':
    case 'rails.depthMm':
      return rails.holes !== 'NONE';
    default:
      return true;
  }
}

/* ------------------------------ asezarea in pagina ------------------------------ */
// `main` se vede mereu; `more` (diametre si adancimi) sta sub „Diametre si adancimi”. Fiecare regula apare o singura data
// (testul verifica lista fata de implicitele motorului).
export interface SectionPlan { key: string; groups: RuleGroup[]; main: RulePath[]; more: RulePath[] }
export const SECTIONS: SectionPlan[] = [
  {
    key: 'joinery', groups: ['joinery'],
    main: ['joinery.system', 'joinery.grid', 'joinery.frontMm', 'joinery.rearMm', 'joinery.confirmatEndMm', 'joinery.camDistanceMm', 'joinery.camFace', 'joinery.dowels', 'joinery.boxJoint'],
    more: [
      'joinery.camDiameterMm', 'joinery.camDepthMm', 'joinery.boltEdgeDiameterMm', 'joinery.boltFaceDiameterMm', 'joinery.boltFaceDepthMm',
      'joinery.confirmatFaceDiameterMm', 'joinery.confirmatEdgeDiameterMm', 'joinery.confirmatEdgeDepthMm',
      'joinery.dowelDiameterMm', 'joinery.dowelFaceDepthMm', 'joinery.dowelEdgeDepthMm',
    ],
  },
  { key: 'shelves', groups: ['shelves'], main: ['shelves.holes', 'shelves.extraPositions', 'shelves.frontMm', 'shelves.rearMm', 'shelves.supportOffsetMm'], more: ['shelves.diameterMm', 'shelves.depthMm'] },
  {
    key: 'hinges', groups: ['hinges'],
    main: ['hinges.cupEdgeMm', 'hinges.endMm', 'hinges.screwPattern', 'hinges.plate', 'hinges.plateSetbackMm'],
    more: ['hinges.cupDiameterMm', 'hinges.cupDepthMm', 'hinges.screwDiameterMm', 'hinges.screwDepthMm', 'hinges.plateDiameterMm', 'hinges.plateDepthMm'],
  },
  { key: 'sliding', groups: ['sliding'], main: ['sliding.heightDeductionMm', 'sliding.trackDepthMm'], more: [] },
  { key: 'runners', groups: ['runners'], main: ['runners.ball', 'runners.box'], more: ['runners.diameterMm', 'runners.depthMm'] },
  {
    key: 'handles', groups: ['handles'],
    main: ['handles.holes', 'handles.spacingMm', 'handles.doorEdgeMm', 'handles.doorEndMm', 'handles.drawer', 'handles.drawerTopMm', 'handles.diameterMm'],
    more: [],
  },
  { key: 'railsLegs', groups: ['rails', 'legs'], main: ['rails.holes', 'legs.holes', 'legs.frontMm', 'legs.rearMm', 'legs.sideMm'], more: ['rails.diameterMm', 'rails.depthMm'] },
  { key: 'files', groups: ['files'], main: ['files.flipAxis', 'files.programSize'], more: [] },
  // doar cuvinte, pe fise si la montaj: niciuna nu ajunge in program
  { key: 'hand', groups: ['hand'], main: ['hand.countersinkMm', 'hand.backScrewStepMm', 'hand.wallFixFromMm', 'hand.worktopFromBelow'], more: [] },
];

// optiunile fiecarei alegeri, din motor
export const CHOICES: Partial<Record<RulePath, readonly string[]>> = {
  'joinery.system': production.JOINERY_SYSTEMS,
  'joinery.grid': production.JOINT_GRIDS,
  'joinery.dowels': production.DOWEL_MODES,
  'joinery.camFace': production.CAM_FACES,
  'joinery.boxJoint': production.BOX_JOINTS,
  'shelves.holes': production.SHELF_HOLE_MODES,
  'hinges.screwPattern': production.HINGE_SCREW_PATTERNS,
  'hinges.plate': production.HINGE_PLATES,
  'runners.ball': production.BALL_RUNNERS,
  'runners.box': production.BOX_RUNNERS,
  'handles.holes': production.HANDLE_MODES,
  'handles.drawer': production.DRAWER_HANDLE_POSITIONS,
  'rails.holes': production.RAIL_HOLES,
  'legs.holes': production.LEG_HOLES,
  'files.flipAxis': production.FLIP_AXES,
  'files.programSize': production.PROGRAM_SIZES,
};

/* ------------------------------ grosimea placii din exemple ------------------------------ */
export const BOARD_MM = 18;
// ce inseamna „automat” la placa / usa din exemple
export function autoValue(rules: Rules, path: RulePath): number {
  if (path === 'joinery.camDepthMm') return production.camDepthFor(writeRule(rules, path, null), BOARD_MM);
  if (path === 'hinges.cupDepthMm') return production.cupDepthFor(writeRule(rules, path, null), BOARD_MM);
  return Number(readRule(DEFAULTS, path) ?? 0);
}
