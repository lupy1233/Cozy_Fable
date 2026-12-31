/* Constructia corpului dupa regulile firmei (docs/23 §11): cum se fac placile, nu cat costa.
   - `PricingRules.construction` lipseste = geometria dinainte (versiunile inghetate, catalogul vechi, testele de aur): totul ramane la bit.
   - ciornele vii il primesc din buildEngineCatalog, doar cand serverul il cere (`withConstruction`);
   - in date se pastreaza doar raspunsurile firmei, in sectiunea `production.construction`; restul sunt valorile de pornire.
   Cotele W, H, D sunt ale corpului: fara picior, blat, usa si spate. Toate in mm. */
import type { ProductionRules } from '../production/rules';
import type { HingeRule, PricingRules } from './types';

export const BOTTOM_PLACES = ['UNDER_SIDES', 'BETWEEN_SIDES'] as const;
export const SEEN_SIDE_PLACES = ['COVERS_BOTTOM', 'ON_BOTTOM'] as const;
export const TOP_PLACES = ['OVER_SIDES', 'BETWEEN_SIDES'] as const;
export const JOINT_SCREWS = ['EURO', 'CAM'] as const;
export const JOINT_LAYOUTS = ['EVEN', 'GRID'] as const;
export const PLINTH_BOARDS = ['FRONT', 'BODY', 'PVC'] as const;
export const SEEN_SIDE_KINDS = ['PANEL', 'SIDE'] as const;
/* HIDDEN = cutia din placa de 18 pe glisiere ascunse, BALL = cutia din placa pe glisiere cu bile, METAL = laterale de metal, din sistem */
export const DRAWER_BOXES = ['HIDDEN', 'BALL', 'METAL'] as const;
export const BAND_PLACES = ['NONE', 'FRONT', 'FRONT_ENDS', 'ALL'] as const;
export type BandPlace = (typeof BAND_PLACES)[number];
type Joinery = Required<ProductionRules['joinery']>;

export interface ConstructionRules {
  carcass: {
    bottom: (typeof BOTTOM_PLACES)[number];            // corpul pe picioare: fundul trece pe sub laterale
    seenSide: (typeof SEEN_SIDE_PLACES)[number];       // la suspendat, comoda si baie: laterala vazuta acopera capatul fundului
    liftTop: (typeof TOP_PLACES)[number];              // la usa cu piston placa de sus trece peste laterala ascunsa
    lowTop: (typeof TOP_PLACES)[number];               // la corpul jos, vazut de sus (comoda)
    railWidthMm: number;                               // traversele de sub blat
    backShortMm: number;                               // cu cat e spatele mai mic decat corpul, pe fiecare cota
    middleFromMm: number;                              // de la ce latime primeste sprijin la mijloc
    sinkBack: boolean;                                 // corpul de chiuveta are spate
    ovenBack: boolean;                                 // corpul de cuptor are spate
    /* dedusa din lucrul de mana (hand.backScrewStepMm), ca pretul sa numere suruburile dupa pasul firmei; null = firma nu are regula */
    backScrewStepMm: number | null;
    /* dedusa din regula usilor glisante (sliding.trackDepthMm): cu cat sunt mai putin adanci despartitoarele si politele din spatele sinelor */
    slidingCutMm: number;
  };
  /* retragerile politei si cat poate fi de lata fara sprijin: haine, vase (bucatarie), carti */
  shelves: {
    frontMm: number; rearMm: number; sideMm: number; maxSpanMm: number; maxSpanKitchenMm: number; maxSpanBooksMm: number;
    /* cate polite sunt fixe la corpul inalt, ca sa nu se strambe: la coloana cu aparat, cu tot cu cele doua ale aparatului (fara ele nu se poate,
       deci numarul porneste de la 2), si la celelalte */
    fixedColumn: number; fixedTall: number;
  };
  /* rostul intreg dintre doua fronturi (pe marginea corpului ramane jumatate); o usa pana la o latime de corp, doua peste; usa cea mai mare */
  fronts: { gapMm: number; oneDoorUpToMm: number; maxDoorWidthMm: number; maxDoorHeightMm: number };
  hinges: { byHeight: HingeRule[] };
  joints: {
    screw: (typeof JOINT_SCREWS)[number];              // EURO = eurosurub, CAM = excentric cu bolt
    endMm: number;                                     // prima imbinare de la fata, ultima de la spate
    maxStepMm: number;                                 // cel mult atat intre doua imbinari
    railEndMm: number;                                 // pe traversa: de la fiecare muchie a ei
    /* dedusa din regulile de gaurire (joinery.grid): EVEN = cotele de mai sus, GRID = numarul de imbinari dinainte */
    layout: (typeof JOINT_LAYOUTS)[number];
    /* tot deduse, copii ale raspunsurilor de la gaurire (production.joinery): pretul numara chiar prinderile care se gauresc */
    system: Joinery['system']; dowels: Joinery['dowels']; seen: Joinery['seen']; fixedShelf: Joinery['fixedShelf']; boxJoint: Joinery['boxJoint'];
  };
  drawers: {
    box: (typeof DRAWER_BOXES)[number];                // la corpul nou; pe un corp anume se poate alege altfel
    sideHeightsMm: number[];                           // inaltimile de laterala: se ia cea mai mare care are loc
    lengthsMm: number[];                               // lungimile de glisiera ascunsa
    clearanceMm: number;                               // ce ramane in spatele glisierei
    playMm: number;                                    // cu cat e cutia mai ingusta decat golul, in total
    rowMm: number;                                     // axul glisierei peste fundul corpului
    belowRowMm: number;                                // marginea de jos a lateralei, sub axul glisierei
    bottomLiftMm: number;                              // fundul cutiei peste marginea de jos a lateralei
    topFreeMm: number;                                 // liber deasupra lateralei
    maxWidthMm: number;                                // frontul de sertar cel mai lat
  };
  legs: { kitchenMm: number; otherMm: number; fourUpToMm: number };
  plinth: {
    kitchen: (typeof PLINTH_BOARDS)[number]; other: (typeof PLINTH_BOARDS)[number];
    shortMm: number;                                   // cu cat e plinta mai joasa decat piciorul
    setbackKitchenMm: number; setbackOtherMm: number;  // fata de fata fundului
    returns: boolean;                                  // la capatul vazut se intoarce pana la perete
    maxWoodMm: number; maxPlainMm: number;             // lungimea dintr-o bucata: decor de lemn (fibra verticala) si uni
  };
  panels: {
    seenSide: (typeof SEEN_SIDE_KINDS)[number];        // latura vazuta: masca separata sau chiar laterala, in decorul fronturilor
    overFrontMm: number;                               // cat iese masca peste usa
    toFloor: boolean;
    fillerExtraMm: number;                             // rezerva mastii de perete, se ajusteaza la montaj
  };
  bands: {
    thinMm: number; thickMm: number;                   // „0.4” si „2” din liste sunt cele doua feluri, subtire si gros; grosimea adevarata e aici
    premillMm: number;                                 // cat ia freza din muchie inainte sa lipeasca
    side: BandPlace; bottom: BandPlace; topOver: BandPlace; top: BandPlace; rail: BandPlace; shelf: BandPlace; divider: BandPlace;
    plinth: BandPlace; panel: BandPlace; filler: BandPlace; drawerBox: BandPlace;
  };
  /* cotele unui corp nou, pe feluri; corpurile din proiect raman cum sunt. wardrobeD = cu usi pe balamale, slidingD = cu usi glisante, cu tot
     cu sine, dressingD = module deschise */
  sizes: { baseH: number; baseD: number; wallH: number; wallD: number; tallD: number; wardrobeD: number; slidingD: number; dressingD: number; bathD: number; shelvesD: number };
}
type DeepPartial<T> = T extends (infer _)[] ? T : T extends object ? { [K in keyof T]?: DeepPartial<T[K]> } : T;
export type ConstructionInput = DeepPartial<ConstructionRules>;

/* locul sinelor si 2 mm joc, in milimetri intregi */
const slidingCut = (tracksMm: number): number => Math.ceil(tracksMm + 2);
/* pasul de pornire al suruburilor spatelui, acelasi pe fisa si in pret */
export const BACK_SCREW_STEP_MM = 100;
/* valorile de pornire: o firma care nu a raspuns inca lucreaza cu ele */
export const START_CONSTRUCTION: ConstructionRules = {
  carcass: { bottom: 'UNDER_SIDES', seenSide: 'COVERS_BOTTOM', liftTop: 'OVER_SIDES', lowTop: 'OVER_SIDES', railWidthMm: 80, backShortMm: 3, middleFromMm: 1000, sinkBack: false, ovenBack: false, backScrewStepMm: BACK_SCREW_STEP_MM, slidingCutMm: 85 },
  shelves: { frontMm: 2, rearMm: 0, sideMm: 0, maxSpanMm: 900, maxSpanKitchenMm: 700, maxSpanBooksMm: 600, fixedColumn: 3, fixedTall: 1 },
  fronts: { gapMm: 3, oneDoorUpToMm: 700, maxDoorWidthMm: 700, maxDoorHeightMm: 2700 },
  hinges: { byHeight: [{ maxHeightMm: 900, hinges: 2 }, { maxHeightMm: 1600, hinges: 3 }, { maxHeightMm: 2000, hinges: 4 }, { maxHeightMm: 2400, hinges: 5 }, { maxHeightMm: null, hinges: 6 }] },
  joints: { screw: 'EURO', endMm: 50, maxStepMm: 450, railEndMm: 20, layout: 'EVEN', system: 'AUTO', dowels: 'NONE', seen: 'SAME', fixedShelf: 'SAME', boxJoint: 'NONE' },
  drawers: { box: 'HIDDEN', sideHeightsMm: [90, 200, 400], lengthsMm: [550, 500, 450, 400, 350, 300, 270], clearanceMm: 18, playMm: 13, rowMm: 46, belowRowMm: 20, bottomLiftMm: 11, topFreeMm: 6, maxWidthMm: 1000 },
  legs: { kitchenMm: 120, otherMm: 80, fourUpToMm: 900 },
  plinth: { kitchen: 'FRONT', other: 'FRONT', shortMm: 2, setbackKitchenMm: 70, setbackOtherMm: 5, returns: true, maxWoodMm: 2050, maxPlainMm: 2780 },
  panels: { seenSide: 'PANEL', overFrontMm: 3, toFloor: false, fillerExtraMm: 20 },
  bands: {
    thinMm: 1, thickMm: 2, premillMm: 1,
    side: 'FRONT_ENDS', bottom: 'FRONT_ENDS', topOver: 'FRONT_ENDS', top: 'FRONT', rail: 'FRONT', shelf: 'FRONT', divider: 'FRONT',
    plinth: 'ALL', panel: 'ALL', filler: 'FRONT_ENDS', drawerBox: 'FRONT',
  },
  sizes: { baseH: 750, baseD: 530, wallH: 720, wallD: 320, tallD: 560, wardrobeD: 580, slidingD: 650, dressingD: 550, bathD: 450, shelvesD: 300 },
};

/* limitele campurilor: aceleasi in schema Zod (packages/shared, tinute egale de un test) si aici */
export const CONSTRUCTION_LIMITS: Record<string, [number, number]> = {
  'carcass.railWidthMm': [60, 200], 'carcass.backShortMm': [0, 20], 'carcass.middleFromMm': [500, 3000],
  'shelves.frontMm': [0, 100], 'shelves.rearMm': [0, 50], 'shelves.sideMm': [0, 6], 'shelves.maxSpanMm': [300, 1500], 'shelves.maxSpanKitchenMm': [300, 1500], 'shelves.maxSpanBooksMm': [300, 1500], 'shelves.fixedColumn': [2, 6], 'shelves.fixedTall': [0, 4],
  'fronts.gapMm': [1, 10], 'fronts.oneDoorUpToMm': [300, 1200], 'fronts.maxDoorWidthMm': [300, 1300], 'fronts.maxDoorHeightMm': [1000, 2800],
  'joints.endMm': [20, 150], 'joints.maxStepMm': [100, 1200], 'joints.railEndMm': [10, 60],
  'drawers.clearanceMm': [0, 100], 'drawers.playMm': [5, 60], 'drawers.rowMm': [15, 120], 'drawers.belowRowMm': [0, 60], 'drawers.bottomLiftMm': [0, 30], 'drawers.topFreeMm': [0, 50], 'drawers.maxWidthMm': [400, 1600],
  'legs.kitchenMm': [30, 250], 'legs.otherMm': [30, 250], 'legs.fourUpToMm': [400, 2000],
  'plinth.shortMm': [0, 20], 'plinth.setbackKitchenMm': [0, 150], 'plinth.setbackOtherMm': [0, 150], 'plinth.maxWoodMm': [1000, 5600], 'plinth.maxPlainMm': [1000, 5600],
  'panels.overFrontMm': [0, 50], 'panels.fillerExtraMm': [0, 100],
  'bands.thinMm': [0.3, 1.5], 'bands.thickMm': [0.8, 3], 'bands.premillMm': [0, 3],
  'sizes.baseH': [500, 1000], 'sizes.baseD': [300, 900], 'sizes.wallH': [250, 1400], 'sizes.wallD': [150, 700], 'sizes.tallD': [300, 900], 'sizes.wardrobeD': [300, 900], 'sizes.slidingD': [400, 900], 'sizes.dressingD': [250, 900], 'sizes.bathD': [200, 700], 'sizes.shelvesD': [150, 600],
};
export const CONSTRUCTION_CHOICES: Record<string, readonly string[]> = {
  'carcass.bottom': BOTTOM_PLACES, 'carcass.seenSide': SEEN_SIDE_PLACES, 'carcass.liftTop': TOP_PLACES, 'carcass.lowTop': TOP_PLACES,
  'joints.screw': JOINT_SCREWS, 'drawers.box': DRAWER_BOXES, 'plinth.kitchen': PLINTH_BOARDS, 'plinth.other': PLINTH_BOARDS, 'panels.seenSide': SEEN_SIDE_KINDS,
  ...Object.fromEntries((['side', 'bottom', 'topOver', 'top', 'rail', 'shelf', 'divider', 'plinth', 'panel', 'filler', 'drawerBox'] as const).map((k) => [`bands.${k}`, BAND_PLACES])),
};
export const CONSTRUCTION_SWITCHES = ['carcass.sinkBack', 'carcass.ovenBack', 'plinth.returns', 'panels.toFloor'] as const;
/* listele: cel mult atatea valori, fiecare intre limite */
export const CONSTRUCTION_LISTS: Record<string, { max: number; limits: [number, number] }> = {
  'drawers.sideHeightsMm': { max: 8, limits: [40, 500] }, 'drawers.lengthsMm': { max: 12, limits: [200, 800] },
};
export const HINGE_ROWS = { max: 8, heightMm: [200, 3000] as [number, number], hinges: [1, 10] as [number, number] };
/* nu sunt raspunsuri: se deduc din regulile de gaurire si din lucrul de mana ale firmei */
export const DERIVED_CONSTRUCTION = ['joints.layout', 'joints.system', 'joints.dowels', 'joints.seen', 'joints.fixedShelf', 'joints.boxJoint', 'carcass.backScrewStepMm', 'carcass.slidingCutMm'] as const;
/* optiunile prinderilor, aceleasi ca in production/rules.ts (un test le tine egale) */
export const DRILLED_JOINTS = {
  system: ['AUTO', 'ECCENTRIC', 'CONFIRMAT'], dowels: ['NONE', 'RAILS', 'ALL'], seen: ['SAME', 'CUP25'], fixedShelf: ['SAME', 'RAFIX20'], boxJoint: ['NONE', 'CONFIRMAT', 'DOWEL', 'MINIFIX'],
} as const;
export const BACK_STEP_LIMITS: [number, number] = [40, 300];
export const TRACK_LIMITS: [number, number] = [30, 150];

/* regulile „Avansat” care au acelasi inteles: o valoare salvata si diferita de vechiul implicit ramane raspunsul firmei */
const OLD_DEFAULTS = { frontGapMm: 4, compartmentMaxMm: 900, plinthHeightKitchenMm: 120, plinthHeightMm: 100, plinthOtherRooms: 'pvc', joinery: 'confirmat', endPanelExtraMm: 20 } as const;
const OLD_HINGES = JSON.stringify([{ maxHeightMm: 900, hinges: 2 }, { maxHeightMm: 1500, hinges: 3 }, { maxHeightMm: 2000, hinges: 4 }, { maxHeightMm: null, hinges: 5 }]);
/* campurile din „Avansat” mutate aici: ecranul le arata doar de citit, cu drum spre intrebare */
export const MOVED_ADVANCED_RULES = [...Object.keys(OLD_DEFAULTS), 'hingesByHeight'] as readonly string[];

type AnyRec = Record<string, unknown>;
const rec = (v: unknown): AnyRec => (v && typeof v === 'object' && !Array.isArray(v) ? (v as AnyRec) : {});
const finite = (v: unknown): number => { const n = typeof v === 'number' ? v : NaN; return Number.isFinite(n) ? n : NaN; };
const within = (n: number, [lo, hi]: [number, number]): number => Math.min(hi, Math.max(lo, n));

function hingeRows(v: unknown): HingeRule[] | null {
  if (!Array.isArray(v) || !v.length) return null;
  const rows = v.slice(0, HINGE_ROWS.max).map((x) => {
    const r = rec(x), h = r.maxHeightMm === null ? null : finite(r.maxHeightMm), n = finite(r.hinges);
    return { maxHeightMm: h === null ? null : within(h, HINGE_ROWS.heightMm), hinges: Math.round(within(n, HINGE_ROWS.hinges)) };
  });
  if (rows.some((r) => (r.maxHeightMm !== null && Number.isNaN(r.maxHeightMm)) || Number.isNaN(r.hinges))) return null;
  rows.sort((a, b) => (a.maxHeightMm ?? Infinity) - (b.maxHeightMm ?? Infinity));
  return rows[rows.length - 1].maxHeightMm === null ? rows : [...rows, { maxHeightMm: null, hinges: rows[rows.length - 1].hinges }];
}

/** ce a ales firma la gaurire si la lucrul de mana, cat conteaza si pentru placi si pret; `joinery` = grupa ei intreaga */
export interface DrillingAnswers { grid?: unknown; runner?: unknown; joinery?: unknown; backScrewStepMm?: unknown; trackDepthMm?: unknown }
/* raspunsurile firmei peste valorile de pornire; un camp lipsa, necunoscut sau in afara limitelor nu strica nimic.
   `advanced` = sectiunea veche a firmei */
export function resolveConstruction(input?: unknown, advanced?: unknown, drilling?: DrillingAnswers): ConstructionRules {
  const out = structuredClone(START_CONSTRUCTION), o = out as unknown as Record<string, AnyRec>;
  const adv = rec(advanced), given = rec(input);
  const kept = (key: keyof typeof OLD_DEFAULTS): unknown => (adv[key] !== undefined && adv[key] !== null && adv[key] !== OLD_DEFAULTS[key] ? adv[key] : undefined);
  const oldNumber = (key: keyof typeof OLD_DEFAULTS, path: string, map: (n: number) => number = (n) => n) => {
    const n = finite(kept(key));
    if (Number.isFinite(n)) { const [g, k] = path.split('.'); o[g][k] = within(map(n), CONSTRUCTION_LIMITS[path]); }
  };
  oldNumber('frontGapMm', 'fronts.gapMm');
  oldNumber('plinthHeightKitchenMm', 'legs.kitchenMm');
  oldNumber('plinthHeightMm', 'legs.otherMm');
  /* latimea interioara de la care se imparte → latimea corpului */
  oldNumber('compartmentMaxMm', 'carcass.middleFromMm', (n) => (n < 200 ? 3000 : n + 37));
  oldNumber('endPanelExtraMm', 'panels.overFrontMm', (n) => n - 18);
  if (kept('joinery') === 'demontabil') out.joints.screw = 'CAM';
  if (typeof kept('plinthOtherRooms') === 'string') out.plinth.other = kept('plinthOtherRooms') === 'front' ? 'FRONT' : 'PVC';
  const oldHinges = JSON.stringify(adv.hingesByHeight ?? null) === OLD_HINGES ? null : hingeRows(adv.hingesByHeight);
  if (oldHinges) out.hinges.byHeight = oldHinges;

  for (const path of Object.keys(CONSTRUCTION_LIMITS)) {
    const [g, k] = path.split('.'), n = finite(rec(given[g])[k]);
    if (Number.isFinite(n)) o[g][k] = within(n, CONSTRUCTION_LIMITS[path]);
  }
  for (const [path, choices] of Object.entries(CONSTRUCTION_CHOICES)) {
    const [g, k] = path.split('.'), v = rec(given[g])[k];
    if (typeof v === 'string' && choices.includes(v)) o[g][k] = v;
  }
  for (const path of CONSTRUCTION_SWITCHES) {
    const [g, k] = path.split('.'), v = rec(given[g])[k];
    if (typeof v === 'boolean') o[g][k] = v;
  }
  for (const [path, { max, limits }] of Object.entries(CONSTRUCTION_LISTS)) {
    const [g, k] = path.split('.'), v = rec(given[g])[k];
    const list = Array.isArray(v) ? [...new Set(v.map(finite).filter(Number.isFinite).map((n) => within(n, limits)))].slice(0, max) : [];
    if (list.length) o[g][k] = list.sort((a, b) => (path === 'drawers.lengthsMm' ? b - a : a - b));
  }
  const rows = hingeRows(rec(given.hinges).byHeight);
  if (rows) out.hinges.byHeight = rows;
  if (out.bands.thickMm < out.bands.thinMm) out.bands.thickMm = out.bands.thinMm;
  out.joints.layout = drilling?.grid === 'SNAP32' || drilling?.grid === 'SYMMETRIC' ? 'GRID' : 'EVEN';
  for (const [key, choices] of Object.entries(DRILLED_JOINTS)) { const v = rec(drilling?.joinery)[key]; if ((choices as readonly unknown[]).includes(v)) o.joints[key] = v; }
  /* prima prindere scrisa in fila „Productie” inainte sa aiba intrebarea ei, fara o grila aleasa: la eurosurub e confirmatEndMm, la excentric
     frontMm. Ramane a firmei pana raspunde altfel; grila de 32 si cea simetrica isi citesc singure cotele */
  const old = rec(drilling?.joinery);
  if (rec(given.joints).endMm === undefined && old.grid === undefined) {
    const cam = old.system === 'ECCENTRIC' || (old.system !== 'CONFIRMAT' && out.joints.screw === 'CAM'), said = finite(cam ? old.frontMm : old.confirmatEndMm);
    if (Number.isFinite(said)) out.joints.endMm = within(said, CONSTRUCTION_LIMITS['joints.endMm']);
  }
  const step = drilling?.backScrewStepMm;
  if (step === null) out.carcass.backScrewStepMm = null; else if (Number.isFinite(finite(step))) out.carcass.backScrewStepMm = within(finite(step), BACK_STEP_LIMITS);
  const tracks = finite(drilling?.trackDepthMm);
  if (Number.isFinite(tracks)) out.carcass.slidingCutMm = slidingCut(within(tracks, TRACK_LIMITS));
  /* cine nu a spus ce cutie face, dar isi gaureste glisierele cu bile, ramane pe cutia lor */
  if (rec(given.drawers).box === undefined && drilling?.runner === 'BALL_45') out.drawers.box = 'BALL';
  return out;
}

/** regulile de constructie din sectiunile salvate ale firmei: o singura compunere, pentru motor, server si paginile din browser */
export function constructionOfSections(sections: { production?: unknown; advanced?: unknown } | null | undefined): ConstructionRules {
  const own = rec(sections?.production), joinery = rec(own.joinery);
  return resolveConstruction(own.construction, sections?.advanced, { grid: joinery.grid, runner: rec(own.runners).ball, joinery, backScrewStepMm: rec(own.hand).backScrewStepMm, trackDepthMm: rec(own.sliding).trackDepthMm });
}

/** pune constructia pe regulile motorului; cheile vechi cu acelasi inteles o urmeaza, ca un corp cu geometria lui (coltul in L,
    biroul) si preturile care le citesc sa nu ramana pe alte cote */
export function applyConstruction(rules: PricingRules, k: ConstructionRules): PricingRules {
  rules.construction = k;
  rules.frontGapMm = k.fronts.gapMm;
  rules.hingesByHeight = structuredClone(k.hinges.byHeight);
  rules.plinthHeightKitchenMm = k.legs.kitchenMm;
  rules.plinthHeightMm = k.legs.otherMm;
  rules.plinthOtherRooms = k.plinth.other === 'PVC' ? 'pvc' : 'front';
  rules.joinery = k.joints.screw === 'CAM' ? 'demontabil' : 'confirmat';
  return rules;
}

/* ------------------------------ ce se calculeaza din reguli ------------------------------ */
/** locurile imbinarilor pe o lungime: prima la `end` de la inceput, ultima la `end` de la capat, cel mult `step` intre ele */
export function jointPositions(length: number, end: number, step: number): number[] {
  const last = length - end;
  /* sub 32 mm intre ele, a doua ar slabi placa: ramane una singura, la mijloc */
  if (last - end < 32) return [length / 2];
  const parts = Math.max(1, Math.ceil((last - end) / step - 1e-6));
  return Array.from({ length: parts + 1 }, (_, i) => end + (i * (last - end)) / parts);
}
/** pe adancimea corpului */
export const depthJoints = (k: ConstructionRules, depth: number): number[] => jointPositions(depth, k.joints.endMm, k.joints.maxStepMm);
/** pe latimea traversei: doua suruburi, cat timp au loc */
export const railJoints = (k: ConstructionRules, width: number): number[] => jointPositions(width, k.joints.railEndMm, k.joints.maxStepMm);

/* ------------------------------ felul prinderilor: ce se gaureste e ce se cumpara ------------------------------ */
export type JointKind = 'CONFIRMAT' | 'ECCENTRIC' | 'SEEN' | 'RAFIX' | 'DOWEL';
export type JointAnswers = Pick<ConstructionRules['joints'], 'system' | 'dowels' | 'seen' | 'fixedShelf' | 'boxJoint'>;
/** felul unei prinderi din carcasa. `euro` = corpul se face cu eurosuruburi; `head` = placa pe care capul surubului ar ramane la vedere.
    Cat timp firma nu a ales prinderea care se desface: pe laterala ramane eurosurubul, cu capul acoperit, iar la placa de sus pusa peste laterale se pune excentric */
export function jointKind(j: Pick<JointAnswers, 'seen' | 'fixedShelf'>, euro: boolean, head: 'SIDE' | 'TOP' | null, fixedShelf = false): Exclude<JointKind, 'DOWEL'> {
  if (fixedShelf && j.fixedShelf === 'RAFIX20') return 'RAFIX';
  if (!euro) return 'ECCENTRIC';
  if (!head) return 'CONFIRMAT';
  return j.seen === 'CUP25' ? 'SEEN' : head === 'SIDE' ? 'CONFIRMAT' : 'ECCENTRIC';
}
/** peretele despartitor de sub blat atinge doar traversele: pe fiecare raman cotele de pe adancimea corpului care cad pe ea, macar una.
    `asked` = cotele cerute, `at` = unde au loc, la cel putin 18 de capatul atingerii */
export function dividerOnRail(k: ConstructionRules, D: number, from: number, to: number): { asked: number[]; at: number[] } {
  const asked = depthJoints(k, D).filter((x) => x > from && x < to);
  return { asked, at: asked.length ? [...new Set(asked.map((x) => (x < from + 18 - 1e-6 ? from + 18 : x > to - 18 + 1e-6 ? to - 18 : x)))] : [(from + to) / 2] };
}
/** diblurile dintre prinderile `at` ale unei imbinari, cate unul langa fiecare, unde mai e loc: la 32, 48 sau 24, intai spre mijloc.
    `centre` hotaraste partea cand prinderea e chiar la mijloc */
export function dowelSpots(kind: JointKind, at: readonly number[], from: number, to: number, centre = (from + to) / 2): number[] {
  const middle = (from + to) / 2, wall = kind === 'SEEN' ? SEEN_CLEAR_MM : DOWEL_CLEAR_MM, out: number[] = [];
  for (const s of at) {
    const inward = Math.abs(s - middle) < 0.01 ? (s <= centre ? 1 : -1) : s < middle ? 1 : -1;
    const spot = [32, -32, 48, -48, 24, -24].map((x) => s + x * inward).find((d) => d >= from + DOWEL_CLEAR_MM && d <= to - DOWEL_CLEAR_MM && at.every((x) => Math.abs(x - d) >= wall) && out.every((x) => Math.abs(x - d) >= DOWEL_CLEAR_MM));
    if (spot !== undefined) out.push(spot);
  }
  return out;
}
const DOWEL_CLEAR_MM = 12, SEEN_CLEAR_MM = 26;   // intre mijlocul diblului si prindere; la cea care se desface, semnele stau la 15
/** cate prinderi are o cutie de sertar din placa. Pe glisiere ascunse fundul sta intre laterale, iar fata si spatele pe el */
export function boxJoints(j: Pick<JointAnswers, 'boxJoint'>, hidden: boolean): Partial<Record<JointKind, number>> {
  if (j.boxJoint === 'NONE') return {};
  if (j.boxJoint === 'MINIFIX') return hidden ? { ECCENTRIC: 8, DOWEL: 4, CONFIRMAT: 4 } : { ECCENTRIC: 8 };
  return { [j.boxJoint]: hidden ? 16 : 8 };
}

/** cu cat se taie mai mic pe o muchie cu cant: grosimea cantului minus cat ia freza. Fara freza, sub jumatate de milimetru nu se scade */
export function bandCut(bandMm: number, premillMm: number): number {
  const d = Math.round((bandMm - premillMm) * 100) / 100;
  return premillMm === 0 && d < 0.5 ? 0 : d;
}
/** pe clasele din liste: '0.4' = subtire, '2' = gros. Fara reguli de constructie: ca pana acum, doar cantul gros se scade */
export function edgeCut(band: string | undefined, k: ConstructionRules | null | undefined): number {
  if (!band) return 0;
  if (!k) return band === '2' ? 2 : 0;
  return bandCut(band === '2' ? k.bands.thickMm : k.bands.thinMm, k.bands.premillMm);
}
/** grosimea adevarata a cantului, pentru desene si fise */
export const bandMm = (band: string, k: ConstructionRules | null | undefined): number => (!band ? 0 : k ? (band === '2' ? k.bands.thickMm : k.bands.thinMm) : Number(band));

export type RowBands = { l1: string; l2: string; w1: string; w2: string };
/** muchiile unei placi, ca in motor: l1 = muchia din fata; w1 = capatul din stanga (la placile culcate) sau de sus (la cele in picioare). Un capat acoperit nu primeste cant */
export function bandsAt(place: BandPlace, covered: { start?: boolean; end?: boolean } = {}, band: '0.4' | '2' = '0.4'): RowBands {
  const ends = place === 'FRONT_ENDS' || place === 'ALL';
  return { l1: place === 'NONE' ? '' : band, l2: place === 'ALL' ? band : '', w1: ends && !covered.start ? band : '', w2: ends && !covered.end ? band : '' };
}
/** plinta are fibra in sus, deci muchiile ei lungi sunt w1 (sus) si w2 (pe podea), iar l1 si l2 sunt capetele: „doar in fata” inseamna muchia
    lunga de sus, nu capatul din stanga */
export function plinthBands(place: BandPlace): RowBands {
  const { l1, l2, w1, w2 } = bandsAt(place);
  return { l1: w1, l2: w2, w1: l1, w2: l2 };
}

/* ------------------------------ carcasa ------------------------------ */
export interface CarcassAsk {
  W: number; H: number; D: number; G: number;
  hung: boolean;                                       // suspendat
  low: boolean;                                        // corp jos, liber, cu partea de sus la vedere (comoda)
  bath: boolean;
  rails: boolean;                                      // sub blat: doua traverse in loc de placa de sus
  lift: boolean;                                       // usa cu piston
  led: boolean;                                        // banda LED in fund: fundul se frezeaza, deci trece pe sub laterale
  seen: { left: boolean; right: boolean };
}
export interface CarcassSpan { length: number; from: number }
export interface CarcassShape {
  /* laterala: lungimea ei si inaltimea de la care porneste */
  side: { left: CarcassSpan; right: CarcassSpan };
  bottom: CarcassSpan;                                 // de la stanga
  top: CarcassSpan;
  /* capetele acoperite de laterala: fara cant */
  bottomCovered: { start: boolean; end: boolean };
  topCovered: { start: boolean; end: boolean };
  topOver: boolean;                                    // placa de sus trece peste cel putin o laterala
}
/** cotele carcasei. Interiorul e acelasi oricum s-ar imbina: (W − 2G) × (H − 2G), deci politele, sertarele si usile nu se muta */
export function carcassShape(k: ConstructionRules, a: CarcassAsk): CarcassShape {
  const covers = (seen: boolean) => k.carcass.bottom === 'BETWEEN_SIDES' || (seen && (a.hung || a.low || a.bath) && !a.led && k.carcass.seenSide === 'COVERS_BOTTOM');
  const over = (seen: boolean) => !a.rails && (a.lift ? k.carcass.liftTop === 'OVER_SIDES' && !seen : a.low && k.carcass.lowTop === 'OVER_SIDES');
  const shape = (seen: boolean) => {
    const from = covers(seen) ? 0 : a.G;
    return { from, length: a.H - from - (over(seen) ? a.G : 0) };
  };
  const span = (startCovered: boolean, endCovered: boolean): CarcassSpan => ({ from: startCovered ? a.G : 0, length: a.W - (startCovered ? a.G : 0) - (endCovered ? a.G : 0) });
  const bottomCovered = { start: covers(a.seen.left), end: covers(a.seen.right) };
  const topCovered = { start: !over(a.seen.left), end: !over(a.seen.right) };
  return {
    side: { left: shape(a.seen.left), right: shape(a.seen.right) },
    bottom: span(bottomCovered.start, bottomCovered.end), top: span(topCovered.start, topCovered.end),
    bottomCovered, topCovered, topOver: !topCovered.start || !topCovered.end,
  };
}

/** rostul dintre corp si front, pe adancime: masca laterala (adancime + usa + adaosul firmei) iese la fel cu usa cand adaosul e atat */
export const OWN_FRONT_SETBACK_MM = 3;

/* piesele de sine statatoare, cu laturile si partea de sus la vedere prin felul lor; la celelalte se bifeaza pe corp */
const LOW_TYPES: ReadonlySet<string> = new Set(['dor_comoda', 'dor_noptiera', 'liv_comoda_tv', 'hol_pantofar', 'corp_sertare', 'bir_corp_sertare']);
export const isLowPiece = (type: string, H: number): boolean => LOW_TYPES.has(type) && H <= 1200;

/* blatul si distanta de deasupra lui nu sunt intre raspunsurile firmei: cele obisnuite, ca in regulile scrise */
const WORKTOP_MM = 38, ABOVE_WORKTOP_MM = 650;
export const WALL_MOUNT_DEFAULT_MM = 1450;
/** la cat de podea atarna un corp suspendat caruia nu i-a scris nimeni inaltimea; fara regulile firmei, ca pana acum */
export const wallMountMm = (k?: ConstructionRules | null): number => (k ? k.legs.kitchenMm + k.sizes.baseH + WORKTOP_MM + ABOVE_WORKTOP_MM : WALL_MOUNT_DEFAULT_MM);
/** pana unde se poate atarna: inaltimea peretelui, cand nu se stie alta */
export const CEILING_MM = 2600;
/** inaltimea de prindere a firmei e pentru corpurile de deasupra blatului; cel inalt coboara cat sa incapa sub tavan */
export const hangingMm = (mountMm: number, heightMm: number, wallMm: number = CEILING_MM): number => Math.max(0, Math.min(mountMm, wallMm - heightMm));
/* nu toate corpurile prinse pe perete stau deasupra blatului: masca de lavoar incepe la 250 de podea (cu lavoarul pe ea ajunge la 850),
   iar dulapul cu oglinda se termina la 2000, ca oglinda sa fie in dreptul ochilor */
const OWN_PLACE: ReadonlyMap<string, (heightMm: number) => number> = new Map([['bai_masca_suspendata', () => 250], ['bai_oglinda', (h: number) => Math.max(0, 2000 - h)]]);
/** la cat de podea atarna un tip care nu tine de blat; null = ca suspendatele de bucatarie */
export const ownPlaceMm = (type: string, heightMm: number): number | null => OWN_PLACE.get(type)?.(heightMm) ?? null;
/** la cat de podea atarna la firma un corp suspendat din tipul dat */
export const typeMountMm = (type: string, heightMm: number, k: ConstructionRules): number => ownPlaceMm(type, heightMm) ?? wallMountMm(k);
/** randul al carui loc il tine pe perete un corp atarnat: sub nivelul blatului pe cel de jos, iar daca trece si mai sus, pe amandoua */
export const hungLevel = (mountMm: number, heightMm: number): 'base' | 'wall' | 'tall' => (mountMm >= 900 ? 'wall' : mountMm + heightMm > 1300 ? 'tall' : 'base');
/** coloana noua se termina la nivelul corpurilor suspendate de langa ea */
export const columnHeight = (k: ConstructionRules): number => wallMountMm(k) - k.legs.kitchenMm + k.sizes.wallH;

/** in cate compartimente se imparte un corp lat, cu cate un perete despartitor intre ele */
export const compartmentsFor = (k: ConstructionRules, W: number, G = 18): number => (W >= k.carcass.middleFromMm ? Math.min(10, Math.floor((W - G) / (k.carcass.middleFromMm - G)) + 1) : 1);
/** cat acopera fata cuptorului, mai inalta decat nisa lui: 595 la nisa de 590 (si la cea de 600), 455 la cea de 450 */
export const ovenFace = (nicheMm: number): number => (nicheMm > 590 && nicheMm <= 600 ? 595 : nicheMm + 5);

/** cate picioare are corpul: 2 × (compartimente + 1); la un singur compartiment 4 pana la `legs.fourUpToMm`, peste 6 */
export const legCount = (k: ConstructionRules, W: number, compartments: number): number => (compartments > 1 ? 2 * (compartments + 1) : W <= k.legs.fourUpToMm ? 4 : 6);

/** fronturile egale dintr-o zona: in total zona − rost − rost × (n − 1); milimetrii care nu se impart raman la cele de jos (primele) */
export function equalFronts(k: ConstructionRules, zoneMm: number, n: number): number[] {
  const g = k.fronts.gapMm, total = Math.floor(zoneMm - g - g * (n - 1) + 1e-6), base = Math.floor(total / n), rest = total - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < rest ? 1 : 0));
}
/** rafturile de carti: fara usi isi arata spatele, iar polita lor tine mai mult */
export const BOOK_TYPES: ReadonlySet<string> = new Set(['liv_biblioteca', 'raft', 'bir_etajera']);
/** cat poate fi polita de lata fara sprijin, dupa ce tine */
export const shelfSpan = (k: ConstructionRules, type: string, room: string): number =>
  (BOOK_TYPES.has(type) ? k.shelves.maxSpanBooksMm : room === 'bucatarie' ? k.shelves.maxSpanKitchenMm : k.shelves.maxSpanMm);
/** latimea unei usi din n pe o latime: rotunjita in jos, iar ce ramane mareste rostul de la mijloc */
export const doorWidth = (k: ConstructionRules, spanMm: number, n: number): number => Math.floor((spanMm - k.fronts.gapMm * n) / n + 1e-6);

/* fata si spatele cutiei stau pe fund, deci sunt mai scunde decat laterala; sub 60 nu trec nici prin cantuitoare, nici prin masina */
const BOX_FRONT_MIN_MM = 60;
/** cu cat e interiorul cutiei pe glisiera Matrix UM mai ingust decat golul corpului, dupa grosimea lateralelor ei (din fisa glisierei) */
export const matrixInner = (sideMm: number): number => (sideMm <= 17 ? 42 : 49);
/** cu cat e cutia pe glisiere ascunse mai ingusta decat golul, in total. Cat timp firma lasa pornirea, numarul vine din fisa glisierei, dupa
    grosimea lateralei: 13 la 18, 10 la 16, 11 la 19. La o placa mai groasa decat primeste glisiera lateralele se fac din alta, iar fata,
    spatele si fundul au deja cota buna pentru ele. Un numar scris de firma se pastreaza */
export const hiddenBoxPlay = (k: ConstructionRules, sideMm: number): number =>
  (k.drawers.playMm !== START_CONSTRUCTION.drawers.playMm ? k.drawers.playMm : Math.max(0, matrixInner(sideMm) - 2 * sideMm));
/** cu cat sunt fata si spatele cutiei mai scunde decat laterala: ridicarea fundului, fundul si 1 mm */
export const boxFrontLess = (k: ConstructionRules, G: number): number => k.drawers.bottomLiftMm + G + 1;
/** cea mai mica laterala de sertar care se poate face; sub atata loc, sertarul e prea jos */
export const minDrawerSide = (k: ConstructionRules, G = 18): number => boxFrontLess(k, G) + BOX_FRONT_MIN_MM;
/** inaltimea lateralei de sertar: cea mai mare din lista firmei care incape. Se taie cat e loc, dar nu peste cea mai inalta din lista, in doua
   cazuri: cand urmatoarea nu incape la putin (laterala de 200 devine 182 sub traversele unui corp cu trei sertare egale) si cand cea care
   incape ar umple cel mult 60 % din loc (sub un front de 203 incap 156, nu doar 90) */
export const drawerSide = (k: ConstructionRules, roomMm: number, G = 18): number => {
  const room = Math.floor(roomMm + 1e-6), least = minDrawerSide(k, G);
  const list = k.drawers.sideHeightsMm.map((h) => Math.max(least, h)), fits = Math.max(least, ...list.filter((h) => h <= room));
  const next = Math.min(...list.filter((h) => h > room));
  return Number.isFinite(next) && ((next - room <= SIDE_CUT_MM && room - fits > SIDE_CUT_MM) || fits <= SIDE_LEAST_USE * room) ? room : fits;
};
const SIDE_CUT_MM = 30, SIDE_LEAST_USE = 0.6;
/** cat trece laterala cutiei de fundul locului ei: axul glisierei peste placa de dedesubt, minus cat coboara laterala sub ax */
export const boxSideLift = (k: ConstructionRules): number => k.drawers.rowMm - k.drawers.belowRowMm;
