import { production, type ConstructionRules } from '@marketplace/pricing';

// Productie — fila cu toate cotele de gaurire, partea fara interfata. Se arata valorile dupa care se lucreaza ACUM: ce a scris
// firma, peste valorile de pornire (cu regulile ei de constructie). In formular sta sectiunea `production` asa cum e salvata, iar o
// schimbare scrie doar cheia ei: raspunsurile de la „Cum lucreaza firma” si grupele pe care fila nu le arata raman neatinse.
// Limitele, optiunile si pornirile vin din motor (production.*); aici nu se rescrie niciuna.

export type Rules = production.ProductionRules;
export type RuleGroup = keyof Rules;
export type RulePath = { [G in RuleGroup]-?: `${G}.${Extract<keyof NonNullable<Rules[G]>, string>}` }[RuleGroup];
export type RuleValue = string | number | true | null;
/** sectiunea `production`, asa cum e in baza: o cheie scrisa = raspunsul firmei, chiar daca e egala cu pornirea */
export type Section = Record<string, unknown>;
// prinderea ascunsa a firmei (intrebarea „Cu ce prinzi placile…”): ce inseamna „ca in oferta” pentru ea
export type QuoteJoinery = 'confirmat' | 'demontabil';

export interface TabRules extends production.FirmRules {
  /** pornirea pentru firma asta: aceleasi reguli, fara nimic scris in fila (picioarele din fata urmeaza plinta ei) */
  start: Rules;
  joinery: QuoteJoinery;
  /** sectiunea veche, pentru corpurile de proba: si ea hotaraste cate ceva din corp */
  advanced: Section;
}
export const joineryOf = (k: ConstructionRules): QuoteJoinery => (k.joints.screw === 'CAM' ? 'demontabil' : 'confirmat');
/** `advanced` = sectiunea veche: valorile mutate de acolo la intrebari conteaza pana le confirma firma */
export function tabRules(stored?: unknown, advanced?: unknown): TabRules {
  const firm = production.firmRules(stored, advanced);
  return { ...firm, start: production.resolveProductionRules({}, { construction: firm.construction }), joinery: joineryOf(firm.construction), advanced: (advanced ?? {}) as Section };
}

/* ------------------------------ asezarea in pagina ------------------------------ */
// `main` se vede mereu; `more` (diametre si adancimi) sta sub „Diametre si adancimi”; `asked` = intrebarile grupei care au si reguli
// fara camp aici: se arata raspunsul, cu drum spre ele. Nicio regula de gaurire nu ramane pe dinafara (testat).
export interface SectionPlan { key: string; groups: RuleGroup[]; asked: string[]; main: RulePath[]; more: RulePath[] }
export const SECTIONS: SectionPlan[] = [
  {
    key: 'joinery', groups: ['joinery'], asked: ['joints.hidden', 'joints.endMm', 'joints.maxStepMm', 'joints.visible', 'shelves.fixed', 'drawers.boxJoint'],
    main: ['joinery.system', 'joinery.grid', 'joinery.frontMm', 'joinery.rearMm', 'joinery.confirmatEndMm', 'joinery.camDistanceMm', 'joinery.camFace', 'joinery.dowels'],
    more: [
      'joinery.camDiameterMm', 'joinery.camDepthMm', 'joinery.boltEdgeDiameterMm', 'joinery.boltFaceDiameterMm', 'joinery.boltFaceDepthMm',
      'joinery.confirmatFaceDiameterMm', 'joinery.confirmatEdgeDiameterMm', 'joinery.confirmatEdgeDepthMm',
      'joinery.dowelDiameterMm', 'joinery.dowelFaceDepthMm', 'joinery.dowelEdgeDepthMm',
    ],
  },
  { key: 'shelves', groups: ['shelves'], asked: ['shelves.setbackMm', 'shelves.fixedCount'], main: ['shelves.holes', 'shelves.extraPositions', 'shelves.frontMm', 'shelves.rearMm', 'shelves.supportOffsetMm'], more: ['shelves.diameterMm', 'shelves.depthMm'] },
  {
    key: 'hinges', groups: ['hinges'], asked: ['hinges.count'],
    main: ['hinges.cupEdgeMm', 'hinges.endMm', 'hinges.screwPattern', 'hinges.plate', 'hinges.plateSetbackMm'],
    more: ['hinges.cupDiameterMm', 'hinges.cupDepthMm', 'hinges.screwDiameterMm', 'hinges.screwDepthMm', 'hinges.plateDiameterMm', 'hinges.plateDepthMm'],
  },
  { key: 'sliding', groups: ['sliding'], asked: [], main: ['sliding.heightDeductionMm', 'sliding.trackDepthMm'], more: [] },
  { key: 'runners', groups: ['runners'], asked: ['drawers.kind'], main: ['runners.ball', 'runners.box'], more: ['runners.diameterMm', 'runners.depthMm'] },
  {
    key: 'handles', groups: ['handles'], asked: [],
    main: ['handles.holes', 'handles.spacingMm', 'handles.doorEdgeMm', 'handles.doorEndMm', 'handles.tallCentreMm', 'handles.drawer', 'handles.drawerTopMm', 'handles.diameterMm'],
    more: [],
  },
  { key: 'railsLegs', groups: ['rails', 'legs'], asked: [], main: ['rails.holes', 'legs.holes', 'legs.frontMm', 'legs.frontOtherMm', 'legs.rearMm', 'legs.sideMm'], more: ['rails.diameterMm', 'rails.depthMm', 'legs.depthMm'] },
  { key: 'files', groups: ['files'], asked: [], main: ['files.flipAxis', 'files.programSize'], more: [] },
  // doar cuvinte, pe fise si la montaj: niciuna nu ajunge in program
  { key: 'hand', groups: ['hand'], asked: [], main: ['hand.countersinkMm', 'hand.backScrewStepMm', 'hand.wallFixFromMm', 'hand.worktopFromBelow'], more: [] },
];
/** regulile care se schimba din fila */
export const RULE_PATHS: RulePath[] = SECTIONS.flatMap((s) => [...s.main, ...s.more]);

/* ------------------------------ o regula ------------------------------ */
const split = (path: string) => path.split('.') as [RuleGroup, string];
export const groupOf = (path: RulePath): RuleGroup => split(path)[0];
/* grupa care chiar are cheia; undefined = nescrisa */
function holder(section: unknown, path: string): Section | undefined {
  const [group, key] = split(path), own = (section as Record<string, unknown> | null | undefined)?.[group];
  return own && typeof own === 'object' && Object.prototype.hasOwnProperty.call(own, key) ? (own as Section) : undefined;
}
export const readRule = (rules: Rules, path: RulePath): RuleValue => (holder(rules, path)?.[split(path)[1]] as RuleValue | undefined) ?? null;
const nest = (path: string, value: unknown): Section => ({ [split(path)[0]]: { [split(path)[1]]: value } });

/** Sectiunea cu o regula schimbata. Valoarea de pornire nu se scrie (ar parea un raspuns pe care firma nu l-a dat), in afara de
    intrebarile la care a raspuns deja: raspunsul ramane, cu valoarea noua. `saved` = sectiunea de pe server */
export function writeRule(tab: TabRules, saved: unknown, path: RulePath, value: RuleValue): Section {
  const answered = !!holder(saved, path) && !!production.questionOf(path);
  return production.applyAnswers(tab.stored, value === readRule(tab.start, path) && !answered ? { production: {}, unset: [path] } : { production: nest(path, value) });
}
const writeAll = (tab: TabRules, saved: unknown, values: readonly (readonly [RulePath, RuleValue])[]): Section =>
  values.reduce<Section>((stored, [path, value]) => writeRule({ ...tab, stored }, saved, path, value), tab.stored as Section);

/** intre ce se poate scrie acum o cota (aceleasi limite ca la intrebari); pe cele salvate de dinainte serverul le aduce inauntrul lor */
export const limitsOf = (path: RulePath): [number, number] => production.inputLimits(path) ?? [0, 0];
// singura regula numarata, nu masurata: schema cere numar intreg
export const isWhole = (path: RulePath): boolean => path === 'shelves.extraPositions';
/** gol = „nu se scrie”: lucrul de mana pe care firma nu il vrea in fise si cota pe care o stie doar fisa sistemului */
export const isBlankable = (path: RulePath): boolean => path === 'sliding.heightDeductionMm' || groupOf(path) === 'hand';
/** pornirea e „automat”, dupa grosimea placii */
export const isNullable = (path: RulePath): boolean => path === 'joinery.camDepthMm' || path === 'hinges.cupDepthMm';
// „da” sau nimic: motorul nu cunoaste „nu”
export const isYesNo = (path: RulePath): boolean => path === 'hand.worktopFromBelow';

export const isChanged = (tab: TabRules, path: RulePath): boolean => readRule(tab.rules, path) !== readRule(tab.start, path);
export const changedPaths = (tab: TabRules, group?: RuleGroup): RulePath[] => RULE_PATHS.filter((p) => (!group || groupOf(p) === group) && isChanged(tab, p));
export const resetAll = (tab: TabRules, saved: unknown): Section => writeAll(tab, saved, changedPaths(tab).map((p) => [p, readRule(tab.start, p)]));

/** Ce are de trimis fila (PATCH /quoting/rules/answers): doar regulile ei care difera de ce e salvat; null = nimic */
export function editsOf(saved: unknown, next: unknown): production.AnswersBody | null {
  let changed: Section = {};
  const unset: string[] = [];
  for (const path of RULE_PATHS) {
    const [, key] = split(path), a = holder(saved, path), b = holder(next, path);
    if (!b) { if (a) unset.push(path); } else if (!a || a[key] !== b[key]) changed = production.applyAnswers(changed, { production: nest(path, b[key]) });
  }
  return Object.keys(changed).length || unset.length ? { production: changed, ...(unset.length ? { unset } : {}) } : null;
}

/** euro-surubul are in ce sa tina: gaura din capat e mai ingusta decat cea prin placa (aceeasi verificare ca la intrebarea lor) */
export const SCREW_HOLE: RulePath = 'joinery.confirmatFaceDiameterMm';
export const screwHolds = (tab: TabRules): boolean =>
  !isUsed(tab.rules, SCREW_HOLE) || production.questionProblems(production.questionOf(SCREW_HOLE)!, (p) => production.currentValue(tab, p))[SCREW_HOLE] !== 'SCREW_HOLD';

/* ------------------------------ variantele ------------------------------ */
// O varianta scrie doar cheile ei; restul (diametre, adancimi) ramane cum e. Prima = pornirea: prinderea din oferta, la distantele
// raspunse la intrebari; celelalte sunt pentru cine lucreaza pe grila de 32 sau cu o singura prindere la toate corpurile. Primul
// excentric sta la 50: la 37 ar lua locul gaurii din fata a glisierei de la cel mai de jos sertar.
export const PRESETS = {
  AS_QUOTED: { 'joinery.system': 'AUTO', 'joinery.grid': 'EVEN' },
  CONFIRMAT: { 'joinery.system': 'CONFIRMAT', 'joinery.grid': 'EVEN' },
  ECCENTRIC: { 'joinery.system': 'ECCENTRIC', 'joinery.grid': 'SNAP32', 'joinery.frontMm': 50, 'joinery.rearMm': 20, 'joinery.dowels': 'RAILS' },
  SYMMETRIC: { 'joinery.system': 'ECCENTRIC', 'joinery.grid': 'SYMMETRIC', 'joinery.frontMm': 50, 'joinery.dowels': 'RAILS' },
} as const satisfies Record<string, Partial<Record<RulePath, RuleValue>>>;
export type PresetKey = keyof typeof PRESETS;
export const PRESET_KEYS = Object.keys(PRESETS) as PresetKey[];

const entriesOf = (key: PresetKey) => Object.entries(PRESETS[key]) as [RulePath, RuleValue][];
export const presetOf = (rules: Rules): PresetKey | null => PRESET_KEYS.find((key) => entriesOf(key).every(([path, value]) => readRule(rules, path) === value)) ?? null;
/** varianta care a scris regulile; o recunoaste si in forma salvata pana pe 30 decembrie, cu primul excentric la 37: nu mai e o varianta gata
    facuta, dar ce a scris ea se intoarce la fel cand firma alege alta */
const writtenBy = (rules: Rules): PresetKey | null =>
  presetOf(rules) ?? PRESET_KEYS.find((key) => 'joinery.frontMm' in PRESETS[key] && entriesOf(key).every(([path, value]) => readRule(rules, path) === (path === 'joinery.frontMm' ? 37 : value))) ?? null;
/** Varianta aleasa. Ce a scris cea dinainte si cea noua nu cere (cotele grilei, diblurile de la traverse) se intoarce la ce era
    salvat sau, daca tot o varianta l-a salvat, la pornire: doua variante incercate la rand nu se aduna */
export function applyPreset(tab: TabRules, saved: unknown, key: PresetKey): Section {
  const past = tabRules(saved, tab.advanced), from = writtenBy(tab.rules), kept = writtenBy(past.rules);
  const has = (preset: PresetKey | null, path: RulePath) => preset !== null && path in PRESETS[preset];
  const back = from === null ? [] : entriesOf(from).filter(([path]) => !has(key, path)).map(([path]) => [path, readRule(has(kept, path) ? tab.start : past.rules, path)] as const);
  return writeAll(tab, saved, [...back, ...entriesOf(key)]);
}

/* ------------------------------ ce camp conteaza ------------------------------ */
// Un camp fara efect la alegerile de acum nu se arata (de ex. cotele surubului de balama cand programul nu are gaurile lui).
// „Ca in oferta” poate da ambele imbinari, deci arata cotele amandurora.
export function isUsed(rules: Rules, path: RulePath, box: ConstructionRules['drawers']['box'] = 'HIDDEN'): boolean {
  const { joinery: j, shelves, hinges, runners, handles, rails, legs } = rules;
  const eccentric = j.system !== 'CONFIRMAT', confirmat = j.system !== 'ECCENTRIC';
  switch (path) {
    // la „distante egale” locul prinderilor vine din raspunsurile firmei, nu din cotele acestea. Cotele excentricului insusi
    // conteaza si la „Confirmat”: unde surubul nu are loc (de ex. la un spate vazut) motorul pune excentric
    case 'joinery.frontMm':
      return j.grid !== 'EVEN' && eccentric;
    case 'joinery.rearMm':
      return j.grid === 'SNAP32' && eccentric;
    case 'joinery.confirmatEndMm':
      return j.grid !== 'EVEN' && confirmat;
    // cutia de sertar cu Minifix are si dibluri, si euro-suruburi
    case 'joinery.confirmatFaceDiameterMm':
    case 'joinery.confirmatEdgeDiameterMm':
    case 'joinery.confirmatEdgeDepthMm':
    case 'hand.countersinkMm':
      return confirmat || j.boxJoint === 'CONFIRMAT' || j.boxJoint === 'MINIFIX';
    case 'joinery.dowelDiameterMm':
    case 'joinery.dowelFaceDepthMm':
    case 'joinery.dowelEdgeDepthMm':
      return j.dowels !== 'NONE' || j.boxJoint === 'DOWEL' || j.boxJoint === 'MINIFIX';
    case 'shelves.extraPositions':
      return shelves.holes === 'AROUND';
    case 'shelves.diameterMm':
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
      /* la cutia pe glisiere ascunse TANDEM 560H ramane dupa sablon: cutia are cotele celeilalte glisiere */
      return (runners.ball !== 'TEMPLATE' && !(runners.ball === 'TANDEM_560H' && box === 'HIDDEN')) || runners.box !== 'TEMPLATE';
    case 'handles.spacingMm':
      return handles.holes === 'BAR';
    case 'handles.diameterMm':
    case 'handles.doorEdgeMm':
    case 'handles.doorEndMm':
    case 'handles.tallCentreMm':
    case 'handles.drawer':
    case 'handles.drawerTopMm':
      return handles.holes !== 'NONE';
    case 'rails.diameterMm':
    case 'rails.depthMm':
      return rails.holes !== 'NONE';
    case 'legs.depthMm':
      return legs.holes !== 'NONE';
    // boltul politei fixe intra la fel de adanc
    case 'shelves.depthMm':
      return shelves.holes !== 'NONE' || j.fixedShelf === 'RAFIX20';
    default:
      return true;
  }
}

// optiunile fiecarei alegeri, din motor
export const CHOICES: Partial<Record<RulePath, readonly string[]>> = {
  'joinery.system': production.JOINERY_SYSTEMS,
  // intai pornirea
  'joinery.grid': ['EVEN', ...production.JOINT_GRIDS.filter((g) => g !== 'EVEN')],
  'joinery.dowels': production.DOWEL_MODES,
  'joinery.camFace': production.CAM_FACES,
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
/** optiunile care se pot alege acum: glisiera trebuie sa se potriveasca cu cutia de sertar a firmei, altfel motorul o ignora */
export function choicesOf(tab: TabRules, path: RulePath): readonly string[] {
  if (path !== 'runners.ball') return CHOICES[path] ?? [];
  const field = production.questionOf(path)!.fields.find((f) => f.path === path)!, now = readRule(tab.rules, path);
  const fits = production.choicesNow(field, (p) => production.currentValue(tab, p));
  return (CHOICES[path] ?? []).filter((c) => fits.includes(c) || c === now);
}

/* ------------------------------ grosimea placii din exemple ------------------------------ */
export const BOARD_MM = 18;
// ce inseamna „automat” la placa / usa din exemple
export function autoValue(rules: Rules, path: RulePath): number {
  if (path === 'joinery.camDepthMm') return production.camDepthFor({ ...rules, joinery: { ...rules.joinery, camDepthMm: null } }, BOARD_MM);
  if (path === 'hinges.cupDepthMm') return production.cupDepthFor({ ...rules, hinges: { ...rules.hinges, cupDepthMm: null } }, BOARD_MM);
  return Number(readRule(rules, path) ?? 0);
}
