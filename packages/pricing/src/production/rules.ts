/* Productie: regulile de gaurire ale firmei, cu valori implicite pentru PAL de 18 mm. Sursele cotelor sunt in docs/23 §4
   (fisele producatorilor). Ce nu are sursa sigura e OPRIT implicit („dupa sablon”): o gaura lipsa se face cu sablonul,
   o gaura gresita strica placa. Toate cotele in mm. Cu regulile de constructie (docs/23 §11), cele de care tine o placa sau o
   piesa cumparata (imbinarea, glisiera cu bile, pasul suruburilor de spate, sina usilor glisante) schimba si pretul. */
import { BACK_SCREW_STEP_MM, type ConstructionRules } from '../v2/construction';
import { num } from './engine-result';
import { START_MACHINE_RULES, resolveListRules, resolveMachineRules, type ListRules, type MachineRules } from './export-rules';

export const JOINERY_SYSTEMS = ['AUTO', 'ECCENTRIC', 'CONFIRMAT'] as const;      // AUTO = imbinarea din oferta
export const JOINT_GRIDS = ['SNAP32', 'SYMMETRIC', 'EVEN'] as const;        // EVEN: cotele din regulile de constructie (joints)
export const DOWEL_MODES = ['NONE', 'RAILS', 'ALL'] as const;
export const CAM_FACES = ['HIDDEN', 'INSIDE'] as const;
export const SHELF_HOLE_MODES = ['AROUND', 'ROWS', 'EXACT', 'NONE'] as const;
export const HINGE_SCREW_PATTERNS = ['NONE', 'P48_6', 'P45_95', 'P52_55'] as const;
export const HINGE_PLATES = ['EURO32', 'NONE'] as const;
export const BALL_RUNNERS = ['TEMPLATE', 'BALL_45', 'MATRIX_UM_A30', 'TANDEM_560H'] as const;
export const BOX_JOINTS = ['NONE', 'CONFIRMAT', 'DOWEL', 'MINIFIX'] as const;
export const SEEN_JOINTS = ['SAME', 'CUP25'] as const;                      // CUP25 = prinderea care se desface, carcasa Ø25 pe dinauntru
export const FIXED_SHELF_JOINTS = ['SAME', 'RAFIX20'] as const;
export const BOX_RUNNERS = ['TEMPLATE', 'MATRIX_BOX_S35', 'MATRIX_BOX_P35', 'TANDEMBOX_30', 'LEGRABOX_40'] as const;
export const HANDLE_MODES = ['NONE', 'BAR', 'KNOB'] as const;
export const DRAWER_HANDLE_POSITIONS = ['CENTRE', 'TOP'] as const;
export const RAIL_HOLES = ['NONE', 'PINS32'] as const;
export const LEG_HOLES = ['NONE', 'AXILO_PRESS'] as const;
export const FLIP_AXES = ['SHORT', 'LONG'] as const;
export const PROGRAM_SIZES = ['FINISHED', 'CUT'] as const;

export interface ProductionRules {
  joinery: {
    system: (typeof JOINERY_SYSTEMS)[number];
    /* SNAP32: pozitiile pe grila 32 din fata; SYMMETRIC: la aceeasi distanta (frontMm) de fata si de spate */
    grid: (typeof JOINT_GRIDS)[number];
    frontMm: number;             // primul conector, de la muchia din fata
    rearMm: number;              // SNAP32: distanta minima a ultimului conector de muchia din spate
    dowels: (typeof DOWEL_MODES)[number];
    dowelDiameterMm: number; dowelFaceDepthMm: number; dowelEdgeDepthMm: number;
    camDiameterMm: number;
    camDistanceMm: number;       // de la capatul placii la centrul excentricului (34 sau 24)
    camDepthMm: number | null;   // null = dupa grosimea placii (fisa Minifix 15)
    camFace: (typeof CAM_FACES)[number];
    boltEdgeDiameterMm: number;
    boltFaceDiameterMm: number; boltFaceDepthMm: number;
    confirmatFaceDiameterMm: number; confirmatEdgeDiameterMm: number; confirmatEdgeDepthMm: number;
    confirmatEndMm: number;
    /* cutia sertarului (pretul nu are conectori pe ea): implicit fara gauri */
    boxJoint: (typeof BOX_JOINTS)[number];
    /* doar cu regulile de constructie: unde capul surubului s-ar vedea, polita fixa si cutia pe glisiere ascunse */
    seen?: (typeof SEEN_JOINTS)[number];
    seenDepthMm?: number;        // carcasa Ø25: adancimea ei
    seenOffsetMm?: number;       // de la mijlocul placii vecine la centrul carcasei
    seenScrewDepthMm?: number;   // surubul Ø5 in cantul vecinei
    fixedShelf?: (typeof FIXED_SHELF_JOINTS)[number];
    rafixDepthMm?: number; rafixDistanceMm?: number;       // locasul Ø20: adancimea si centrul de la capatul politei
    boxCamDistanceMm?: number; boxCamDepthMm?: number;     // Minifixul cutiei, altul decat al corpului
  };
  shelves: {
    holes: (typeof SHELF_HOLE_MODES)[number];
    extraPositions: number;      // AROUND: cate pozitii in sus si in jos, la 32 mm
    diameterMm: number; depthMm: number;
    frontMm: number;
    supportOffsetMm: number;     // fata de jos a politei = centrul gaurii + atat
    rearMm?: number;             // axul randului din spate, de la muchia din spate a lateralei; lipsa = pe grila de 32 din fata
  };
  hinges: {
    cupDiameterMm: number;
    cupDepthMm: number | null;   // null = 13 la usi de minim 18 mm, 12,5 la 16 mm
    cupEdgeMm: number;           // de la muchia usii la marginea cupei (K); centrul = K + raza
    endMm: number;               // prima si ultima balama, de la capetele usii
    screwPattern: (typeof HINGE_SCREW_PATTERNS)[number];
    screwDiameterMm: number; screwDepthMm: number;
    plate: (typeof HINGE_PLATES)[number];
    plateSetbackMm: number; plateDiameterMm: number; plateDepthMm: number;
  };
  /* usile glisante care stau intre fund si capac */
  sliding: {
    /* cu cat e usa mai scunda decat golul (sinele de sus si de jos), din fisa sistemului; null = nescris: usile nu au fisiere */
    heightDeductionMm: number | null;
    trackDepthMm: number;        // cat ocupa sinele din adancime: politele si despartitoarele stau in spatele lor
  };
  runners: { ball: (typeof BALL_RUNNERS)[number]; box: (typeof BOX_RUNNERS)[number]; diameterMm: number; depthMm: number };
  handles: {
    holes: (typeof HANDLE_MODES)[number];
    spacingMm: number; diameterMm: number;
    doorEdgeMm: number;          // de la muchia libera a usii la axul manerului
    doorEndMm: number;           // de la capatul usii la prima gaura
    drawer: (typeof DRAWER_HANDLE_POSITIONS)[number];
    drawerTopMm: number;
    tallCentreMm?: number;       // pe usa inalta: mijlocul manerului, de la podea
  };
  rails: { holes: (typeof RAIL_HOLES)[number]; diameterMm: number; depthMm: number };
  /* axul picioarelor: randul din fata de la fata carcasei, cel din spate de la spatele ei, capetele de la exteriorul corpului;
     lipsa = locurile obisnuite */
  legs: { holes: (typeof LEG_HOLES)[number]; frontMm?: number; frontOtherMm?: number; rearMm?: number; sideMm?: number; depthMm?: number };
  files: {
    flipAxis: (typeof FLIP_AXES)[number];           // cum se intoarce placa pentru fata a doua
    programSize: (typeof PROGRAM_SIZES)[number];    // FINISHED = gaurire dupa cant, CUT = gaurire inainte de cant
    onePass?: boolean;                              // din regulile masinii: ambele fete dintr-o trecere (programs.ts, lieOf)
    minLengthMm?: number;                           // langa onePass, doar cand firma a dat alta limita decat cea de pornire
  };
  hand?: HandRules;
  /* doar cu regulile de constructie: lista de debitare a firmei si masina ei */
  lists?: ListRules;
  machine?: MachineRules;
}
/* lucrul de mana al firmei: doar cuvinte, pe fise si la montaj. Nimic de aici nu devine gaura, program sau fisier de masina */
export interface HandRules {
  countersinkMm?: number | null;        // tesirea pentru capul confirmatului, diametrul ei
  backScrewStepMm?: number | null;      // distanta dintre suruburile spatelui
  wallFixFromMm?: number | null;        // de la ce inaltime (cu tot cu picioare) se prinde corpul de perete; lipsa = 1500
  worktopFromBelow?: true | null;       // blatul se prinde de dedesubt, prin traverse
}

export const DEFAULT_PRODUCTION_RULES: ProductionRules = {
  joinery: {
    system: 'AUTO', grid: 'SNAP32', frontMm: 37, rearMm: 20,
    dowels: 'RAILS', dowelDiameterMm: 8, dowelFaceDepthMm: 12, dowelEdgeDepthMm: 20,
    camDiameterMm: 15, camDistanceMm: 34, camDepthMm: null, camFace: 'HIDDEN',
    boltEdgeDiameterMm: 8, boltFaceDiameterMm: 5, boltFaceDepthMm: 13,
    confirmatFaceDiameterMm: 7, confirmatEdgeDiameterMm: 5, confirmatEdgeDepthMm: 38, confirmatEndMm: 50, boxJoint: 'NONE',
  },
  shelves: { holes: 'AROUND', extraPositions: 2, diameterMm: 5, depthMm: 12, frontMm: 37, supportOffsetMm: 2.5 },
  hinges: {
    cupDiameterMm: 35, cupDepthMm: null, cupEdgeMm: 5, endMm: 100,
    screwPattern: 'NONE', screwDiameterMm: 2.5, screwDepthMm: 10,
    plate: 'EURO32', plateSetbackMm: 37, plateDiameterMm: 5, plateDepthMm: 13,
  },
  sliding: { heightDeductionMm: null, trackDepthMm: 82.5 },
  runners: { ball: 'TEMPLATE', box: 'TEMPLATE', diameterMm: 5, depthMm: 13 },
  handles: { holes: 'NONE', spacingMm: 128, diameterMm: 5, doorEdgeMm: 40, doorEndMm: 50, drawer: 'CENTRE', drawerTopMm: 60 },
  rails: { holes: 'NONE', diameterMm: 5, depthMm: 12 },
  legs: { holes: 'NONE' },
  files: { flipAxis: 'SHORT', programSize: 'FINISHED' },
};

/* valorile de pornire cand exista reguli de constructie. Gaurile care tin de o marca (balamaua, glisiera, picioarele, prinderea care se
   desface) raman „dupa sablon” pana le confirma firma: valorile lor propuse sunt in SUGGESTED_PRODUCTION_RULES */
export const START_PRODUCTION_RULES: ProductionRules = {
  ...DEFAULT_PRODUCTION_RULES,
  joinery: {
    ...DEFAULT_PRODUCTION_RULES.joinery, grid: 'EVEN', frontMm: 50, rearMm: 50, dowels: 'NONE',
    confirmatFaceDiameterMm: 8, confirmatEdgeDiameterMm: 4.5, confirmatEdgeDepthMm: 33,
    seen: 'SAME', seenDepthMm: 12.6, seenOffsetMm: 8.5, seenScrewDepthMm: 33, fixedShelf: 'SAME', rafixDepthMm: 15, rafixDistanceMm: 9.5, boxCamDistanceMm: 34, boxCamDepthMm: 13,
  },
  shelves: { ...DEFAULT_PRODUCTION_RULES.shelves, depthMm: 13, frontMm: 50, rearMm: 50, supportOffsetMm: 3 },
  hinges: { ...DEFAULT_PRODUCTION_RULES.hinges, cupEdgeMm: 5.5 },
  handles: { ...DEFAULT_PRODUCTION_RULES.handles, doorEndMm: 40, tallCentreMm: 1000 },
  legs: { holes: 'NONE', frontMm: 130, frontOtherMm: 65, rearMm: 80, sideMm: 55, depthMm: 12 },
  hand: { backScrewStepMm: BACK_SCREW_STEP_MM, wallFixFromMm: 1000 },
};
/* ce propun intrebarile firmei pentru gaurile legate de o marca; se folosesc doar dupa ce firma raspunde */
export const SUGGESTED_PRODUCTION_RULES: ProductionRulesInput = {
  joinery: { seen: 'CUP25', fixedShelf: 'RAFIX20', boxJoint: 'MINIFIX' },
  hinges: { screwPattern: 'P45_95', screwDiameterMm: 8, screwDepthMm: 13 },
  runners: { ball: 'MATRIX_UM_A30' },
  legs: { holes: 'AXILO_PRESS' },
};

/* cat e axul piciorului in spatele plintei, ca sa ajunga clipsul: 130 la plinta retrasa cu 70, 65 la cea retrasa cu 5 */
export const LEG_BEHIND_PLINTH_MM = 60;

/* limitele cu care se citesc regulile, si cele inghetate in versiunile trimise: nu se strang, altfel s-ar schimba gaurile lor */
export const PRODUCTION_RULE_LIMITS: Record<string, [number, number]> = {
  'joinery.frontMm': [15, 200], 'joinery.rearMm': [10, 200],
  'joinery.dowelDiameterMm': [5, 12], 'joinery.dowelFaceDepthMm': [5, 16], 'joinery.dowelEdgeDepthMm': [10, 40],
  'joinery.camDiameterMm': [10, 26], 'joinery.camDistanceMm': [15, 60], 'joinery.camDepthMm': [6, 25],
  'joinery.boltEdgeDiameterMm': [5, 10], 'joinery.boltFaceDiameterMm': [3, 10], 'joinery.boltFaceDepthMm': [6, 18],
  'joinery.confirmatFaceDiameterMm': [5, 10], 'joinery.confirmatEdgeDiameterMm': [3, 8], 'joinery.confirmatEdgeDepthMm': [20, 70], 'joinery.confirmatEndMm': [20, 150],
  'shelves.extraPositions': [0, 10], 'shelves.diameterMm': [3, 8], 'shelves.depthMm': [6, 16], 'shelves.frontMm': [20, 150], 'shelves.supportOffsetMm': [0, 10],
  'hinges.cupDiameterMm': [26, 40], 'hinges.cupDepthMm': [8, 16], 'hinges.cupEdgeMm': [3, 9], 'hinges.endMm': [50, 250],
  'hinges.screwDiameterMm': [1.5, 10], 'hinges.screwDepthMm': [5, 14], 'hinges.plateSetbackMm': [20, 70], 'hinges.plateDiameterMm': [2, 10], 'hinges.plateDepthMm': [6, 16],
  'sliding.heightDeductionMm': [10, 200], 'sliding.trackDepthMm': [30, 150],
  'runners.diameterMm': [2, 8], 'runners.depthMm': [1, 16],
  'handles.spacingMm': [16, 1200], 'handles.diameterMm': [3, 8], 'handles.doorEdgeMm': [15, 200], 'handles.doorEndMm': [15, 600], 'handles.drawerTopMm': [15, 200],
  'rails.diameterMm': [3, 8], 'rails.depthMm': [6, 16],
  'shelves.rearMm': [20, 150], 'legs.frontMm': [41, 300], 'legs.rearMm': [41, 300], 'legs.sideMm': [40, 300],
  'joinery.seenDepthMm': [8, 16], 'joinery.seenOffsetMm': [5, 15], 'joinery.seenScrewDepthMm': [15, 60],
  'joinery.rafixDepthMm': [8, 17], 'joinery.rafixDistanceMm': [5, 40], 'joinery.boxCamDistanceMm': [15, 60], 'joinery.boxCamDepthMm': [6, 16],
  'handles.tallCentreMm': [700, 1500], 'legs.frontOtherMm': [41, 300], 'legs.depthMm': [6, 16],
  'hand.countersinkMm': [8, 16], 'hand.backScrewStepMm': [40, 300], 'hand.wallFixFromMm': [500, 2600],
};
/** ce se poate SCRIE acum (schema din packages/shared, intrebarile, ecranul): mai strans doar unde o placa de 18 mm nu poate primi gaura
    scrisa sau unde locasul n-ar mai ajunge la bolt, ca pe piesa sa iasa chiar cota firmei */
export const PRODUCTION_INPUT_LIMITS: Record<string, [number, number]> = {
  ...PRODUCTION_RULE_LIMITS,
  'joinery.dowelFaceDepthMm': [5, 15], 'joinery.camDepthMm': [9.5, 20], 'joinery.boltFaceDepthMm': [6, 15], 'joinery.confirmatEdgeDepthMm': [33, 70],
  /* peste 10, gaura surubului iese din locasul Ø25; la Rafix, peste 9,6 locasul Ø20 nu se mai deschide destul in capatul politei ca ea
     sa coboare pe bolt, iar sub 8 intra in laterala */
  'joinery.seenOffsetMm': [7.5, 10], 'joinery.rafixDepthMm': [10, 15], 'joinery.rafixDistanceMm': [8, 9.6], 'joinery.boxCamDepthMm': [9.5, 16],
  'shelves.depthMm': [6, 15], 'hinges.plateDepthMm': [6, 15], 'runners.depthMm': [1, 15], 'rails.depthMm': [6, 15], 'legs.depthMm': [6, 13],
};
/* reguli fara valoare implicita: cat timp firma nu le scrie, lipsesc si din regulile intregi, deci nimic nu se schimba in raspuns.
   Cele fara limite sunt „da” sau lipsa. Se sterg scotand campul (null inseamna tot lipsa) */
export const OPTIONAL_PRODUCTION_RULES = [
  'shelves.rearMm', 'legs.frontMm', 'legs.rearMm', 'legs.sideMm',
  'hand.countersinkMm', 'hand.backScrewStepMm', 'hand.wallFixFromMm', 'hand.worktopFromBelow',
] as const;
export type OptionalProductionRule = (typeof OPTIONAL_PRODUCTION_RULES)[number];
/* „nu” scris de firma peste o valoare de pornire: null ramane in regulile rezolvate, ca o versiune inghetata sa nu-l piarda */
const REFUSABLE = new Set<string>(['hand.countersinkMm', 'hand.backScrewStepMm', 'hand.wallFixFromMm', 'hand.worktopFromBelow']);
const CHOICES: Record<string, readonly string[]> = {
  'joinery.seen': SEEN_JOINTS, 'joinery.fixedShelf': FIXED_SHELF_JOINTS, 'joinery.system': JOINERY_SYSTEMS, 'joinery.grid': JOINT_GRIDS, 'joinery.dowels': DOWEL_MODES, 'joinery.camFace': CAM_FACES, 'joinery.boxJoint': BOX_JOINTS,
  'shelves.holes': SHELF_HOLE_MODES, 'hinges.screwPattern': HINGE_SCREW_PATTERNS, 'hinges.plate': HINGE_PLATES,
  'runners.ball': BALL_RUNNERS, 'runners.box': BOX_RUNNERS, 'handles.holes': HANDLE_MODES, 'handles.drawer': DRAWER_HANDLE_POSITIONS,
  'rails.holes': RAIL_HOLES, 'legs.holes': LEG_HOLES, 'files.flipAxis': FLIP_AXES, 'files.programSize': PROGRAM_SIZES,
};
const NULLABLE = new Set(['joinery.camDepthMm', 'hinges.cupDepthMm', 'sliding.heightDeductionMm']);

export type ProductionRulesInput = { [G in keyof ProductionRules]?: Partial<ProductionRules[G]> };
export interface ResolveProductionOptions {
  /* corpul e facut dupa regulile de constructie: valorile de pornire, lista si masina firmei */
  construction?: ConstructionRules | null;
  /* regulile unei versiuni inghetate: ce lipseste din ele nu se completeaza cu valori de azi */
  frozen?: boolean;
}

/* regulile firmei peste valorile implicite; un camp lipsa, necunoscut sau in afara limitelor cade pe implicit / limita */
export function resolveProductionRules(input?: ProductionRulesInput | null, { construction, frozen }: ResolveProductionOptions = {}): ProductionRules {
  const base = construction ? START_PRODUCTION_RULES : DEFAULT_PRODUCTION_RULES;
  const out = JSON.parse(JSON.stringify(base)) as unknown as Record<string, Record<string, unknown>>;
  const given = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  if (construction && frozen) {
    /* doar campurile pe care le avea la inghetare: cele obligatorii raman, cele aparute dupa ea nu */
    for (const [group, own] of Object.entries(out)) for (const key of Object.keys(own)) {
      const before = (DEFAULT_PRODUCTION_RULES as unknown as Record<string, Record<string, unknown> | undefined>)[group];
      if (!(before && key in before) && !(key in ((given[group] ?? {}) as object))) delete own[key];
    }
  }
  for (const group of Object.keys(out)) {
    const g = given[group];
    if (!g || typeof g !== 'object') continue;
    for (const key of Object.keys(out[group])) {
      const path = `${group}.${key}`, value = (g as Record<string, unknown>)[key];
      if (value === undefined) continue;
      if (CHOICES[path]) { if (CHOICES[path].includes(String(value))) out[group][key] = value; continue; }
      if (value === null) { if (NULLABLE.has(path) || (construction && REFUSABLE.has(path))) out[group][key] = null; continue; }
      const n = num(value, NaN), limits = PRODUCTION_RULE_LIMITS[path];
      if (!Number.isFinite(n) || !limits) continue;
      out[group][key] = Math.min(limits[1], Math.max(limits[0], n));
    }
  }
  for (const path of OPTIONAL_PRODUCTION_RULES) {
    const [group, key] = path.split('.'), g = given[group], limits = PRODUCTION_RULE_LIMITS[path];
    const value = g && typeof g === 'object' ? (g as Record<string, unknown>)[key] : undefined;
    if (value === undefined || value === null) { if (value === null && construction && REFUSABLE.has(path)) (out[group] ??= {})[key] = null; continue; }
    if (!limits) { if (value === true) (out[group] ??= {})[key] = true; continue; }
    const n = num(value, NaN);
    if (Number.isFinite(n)) (out[group] ??= {})[key] = Math.min(limits[1], Math.max(limits[0], n));
  }
  if (out.hand && !Object.keys(out.hand).length) delete out.hand;
  const rules = out as unknown as ProductionRules;
  if (!construction) {
    /* fara regulile de constructie lipsesc cotele lui EVEN si ale Minifixului de cutie: ramane alegerea dinainte */
    if (rules.joinery.grid === 'EVEN') rules.joinery.grid = DEFAULT_PRODUCTION_RULES.joinery.grid;
    if (rules.joinery.boxJoint === 'MINIFIX') rules.joinery.boxJoint = DEFAULT_PRODUCTION_RULES.joinery.boxJoint;
  } else {
    /* gaurile glisierei se potrivesc doar cu cutia ei */
    const hidden = construction.drawers.box === 'HIDDEN';
    if (rules.runners.ball === (hidden ? 'BALL_45' : 'MATRIX_UM_A30')) rules.runners.ball = 'TEMPLATE';
    /* clipsul prinde plinta de piciorul aflat la 60 in spatele ei: axul urmeaza retragerea, cat timp firma nu scrie alta cota */
    if (!frozen) for (const [key, setback] of [['frontMm', construction.plinth.setbackKitchenMm], ['frontOtherMm', construction.plinth.setbackOtherMm]] as const) {
      const said = (given.legs as Record<string, unknown> | undefined)?.[key], [lo, hi] = PRODUCTION_RULE_LIMITS[`legs.${key}`];
      if (said === undefined || said === null) rules.legs[key] = Math.min(hi, Math.max(lo, setback + LEG_BEHIND_PLINTH_MM));
    }
  }
  if (construction && !(frozen && !given.lists)) rules.lists = resolveListRules(given.lists, construction.bands);
  if (construction && !(frozen && !given.machine)) rules.machine = resolveMachineRules(given.machine);
  /* de aici o citesc programul, desenul, eticheta si fisele, ca placa sa stea la fel peste tot */
  if (rules.machine?.dialect === 'WEEKE' && rules.machine.onePass) {
    rules.files.onePass = true;
    if (rules.machine.minLengthMm !== START_MACHINE_RULES.minLengthMm) rules.files.minLengthMm = rules.machine.minLengthMm;
  }
  return rules;
}

/* adancimea locasului de excentric dupa grosimea placii (Hafele Minifix 15); de la 22 mm: jumatatea placii, unde sta boltul, + 5 */
export function camDepthFor(rules: ProductionRules, thickness: number): number {
  if (rules.joinery.camDepthMm !== null) return rules.joinery.camDepthMm;
  if (thickness >= 22) return thickness / 2 + 5;
  if (thickness >= 19) return 14;
  if (thickness >= 17.5) return 13.5;
  if (thickness >= 16) return 12.5;
  if (thickness >= 15) return 12;
  if (thickness >= 13) return 11;
  return 9.5;
}
export function cupDepthFor(rules: ProductionRules, thickness: number): number {
  if (rules.hinges.cupDepthMm !== null) return Math.min(rules.hinges.cupDepthMm, thickness - 2);
  return thickness >= 17.5 ? 13 : Math.max(8, Math.min(12.5, thickness - 3.5));
}
export const HINGE_PATTERNS: Record<Exclude<ProductionRules['hinges']['screwPattern'], 'NONE'>, { spacing: number; offset: number }> = {
  P48_6: { spacing: 48, offset: 6 }, P45_95: { spacing: 45, offset: 9.5 }, P52_55: { spacing: 52, offset: 5.5 },
};
