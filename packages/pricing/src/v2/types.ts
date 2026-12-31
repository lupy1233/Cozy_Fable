import type { LabourBRules, Team } from './labour';

/* Motorul v2 (OR-2): formele de date din docs/19 §9 (D-OR-6).
   Motorul calculeaza din date (roluri, retete, reguli), nu din id-uri scrise in cod. */

/* ------------------------------ tipurile de corp ------------------------------ */
export interface CabinetTypeDef {
  nume: string;
  camera: string | null;
  emoji: string;
  forma: 'standard' | 'colt' | 'jolly' | 'clapeta' | 'front' | 'panou' | 'masa' | string;
  descriere?: string;
  dims: { latime: number; inaltime: number; adancime: number; latime2?: number };
  campuri: unknown;
  optiuni: string[];
  implicite: Record<string, unknown>;
  oreBaza: number;
  obs?: string;
  suspendat?: boolean;
  superior?: boolean;
  zonaSertare?: number;
  nisaJos?: boolean;
  deschidereFixa?: string;
  muchiiPanou?: Partial<Record<'l1' | 'l2' | 'w1' | 'w2', string>>;
  ascuns?: boolean;
  /* OR-P: produsele cumparate — rolul articolului implicit si orele de montaj propuse */
  rolProdus?: string;
  oreMontaj?: number;
}
export interface RoomTypeDef { tip: string; [k: string]: unknown }

/* ------------------------------ catalogul (forma de azi) ------------------------------ */
export interface CatalogVariant { lungime?: number; pret?: number; cod?: string }
export interface CatalogItem {
  id: string;
  nume?: string;
  cod?: string;
  furnizor?: string;
  um?: string;
  moneda?: 'RON' | 'EUR' | string;
  activ?: boolean;
  actualizat?: string;
  pret?: number;
  pretPlaca?: number;
  pretMl?: number;
  pretM2?: number;
  pretContrablatMl?: number;
  latime?: number;
  inaltime?: number;
  grosime?: number;
  variante?: CatalogVariant[];
  /* OR-2: rolul articolului si starea pretului (ESTIMATED = de verificat) */
  role?: string;
  priceStatus?: 'CONFIRMED' | 'ESTIMATED';
  [k: string]: unknown;
}
export interface LegacyCatalog {
  setari?: Record<string, unknown>;
  pal: CatalogItem[];
  pfl?: CatalogItem[];
  cant: CatalogItem[];
  feronerie: CatalogItem[];
  consumabile: CatalogItem[];
  mdf?: CatalogItem[];
  blaturi?: CatalogItem[];
  /* OR-P: produsele cumparate (grupa PRODUCT) */
  produse?: CatalogItem[];
  [k: string]: unknown;
}

/* ------------------------------ roluri si retete (§9.2–9.4) ------------------------------ */
export type MissingPolicy = 'WARN_EXCLUDE' | 'SKIP' | 'ZERO_PRICE' | 'FALLBACK_FIRST_ACTIVE';
export type ItemList = 'feronerie' | 'consumabile' | 'cant' | 'produse';

export type Driver =
  | 'CABINET' | 'DOOR' | 'HINGE' | 'DRAWER' | 'HANDLE' | 'SHELF'
  | 'JOINT_POINT' | 'JOINT_DOWEL' | 'LINEAR_M' | 'AREA_M2' | 'ADJACENT_PAIR' | 'TALL_CABINET'
  | 'LEG' | 'COMPARTMENT' | 'FILLER' | 'END_PANEL' | 'APPLIANCE_FRONT'
  | 'WORKTOP_CUTOUT' | 'WORKTOP_JOINT' | 'LED_RUN' | 'SLIDING_DOOR' | 'ROOM'
  /* OR-P: piesele fara corp */
  | 'BED_BASE' | 'BED_LIFT' | 'FURNITURE_LEG' | 'MIRROR';

export type Measure = 'EDGE_THIN' | 'EDGE_THICK' | 'BACK_PERIMETER' | 'PLINTH' | 'WORKTOP' | 'LED' | 'CORNICE' | 'FRONT_AREA' | 'GLASS_AREA' | 'SLIDING_TRACK';

/* contextul unui eveniment de driver: ce stie geometria despre locul in care a aparut */
export interface DriverContext {
  shape?: string;
  opening?: string;
  drawerSystem?: 'BALL_SLIDE' | 'BOX_SYSTEM';
  slideLengthMm?: number;
  plinthHeightMm?: number;
  socle?: string;
  /* 'vazut' si 'rafix' = prinderile fara articol in catalog (docs/23 §11): nicio linie a platformei nu le ia */
  joinery?: 'confirmat' | 'demontabil' | 'vazut' | 'rafix';
  corner?: boolean;
  site?: string;
  withHandle?: boolean;
  frontsEnabled?: boolean;
}

export interface Condition {
  shape?: string[];
  notShape?: string[];
  opening?: string[];
  notOpening?: string[];
  drawerSystem?: 'BALL_SLIDE' | 'BOX_SYSTEM';
  socle?: string[];
  joinery?: 'confirmat' | 'demontabil';
  corner?: boolean;
  site?: string[];
  withHandle?: boolean;
  frontsEnabled?: boolean;
}

export interface RecipeLine {
  componentRole: string;
  qty: number;
  driver: Driver;
  measure?: Measure;
  step?: number;
  rounding?: 'NONE' | 'CEIL' | 'FLOOR' | 'ROUND' | 'ROUND2';
  condition?: Condition;
  variantBy?: 'SLIDE_LENGTH_FROM_DEPTH' | 'PLINTH_HEIGHT' | 'DOOR_HEIGHT';
  missingPolicy: MissingPolicy;
  group?: string;
  fallbackRecipe?: string;
}

export interface Recipe { code: string; appliesTo: string; recipeSet: 'v1' | 'v2'; lines: RecipeLine[] }

/* un rol al platformei: lista din catalog in care traieste articolul si rezervele de id pe varianta */
export interface RoleDef {
  role: string;
  list: ItemList;
  /* id-ul de azi (adaptorul v1 il foloseste ca articol implicit al firmei) */
  legacyId: string;
  /* pentru PLINTH_PVC: id-ul variantei pe inaltime (`plinta_pvc_${h}`), cu rezerva legacyId */
  variantIdPattern?: string;
  newInV2?: boolean;
  /* OR-P: rol fara articol in catalogul vechi; fara articol implicit ales, primul articol activ al rolului */
  autoDefault?: boolean;
}

/* ------------------------------ regulile firmei (§9.5, §9.11) ------------------------------ */
export interface HingeRule { maxHeightMm: number | null; hinges: number }
export interface PricingRules {
  /* simple */
  markup: { base: number; materials: number; hardware: number; labour: number };
  labourRate: number;              // lei / ora dupa conversia EUR; NaN = tarif invalid (motorul avertizeaza si calculeaza cu 0)
  labourRateGiven: boolean;        // tariful brut e un numar >= 0 (pentru textul avertizarii)
  labourRateCurrency: 'RON' | 'EUR';
  roundingStep: number;            // 0 = fara, 1 = la leu, 10 = la 10 lei
  vatRate: number;
  eurRate: number;
  eurRateUpdatedAt: string | null;
  installPercentDefault: number;   // procentul de montaj propus unei oferte noi (0..1)
  /* constantele de constructie (docs/19 §9.11), implicit ca azi */
  sheetThicknessMm: number;        // rezerva; grosimea vine din articolul de carcasa cand o are
  frontGapMm: number;              // rostul fronturilor (2 + 2)
  stackedGapMm: number;            // rostul intre fronturi suprapuse
  hingesByHeight: HingeRule[];     // ultimul prag: maxHeightMm = null (fara limita)
  drawerBoxHeightMm: number;
  drawerDepthClearanceMm: number;
  ballSlideLengths: number[];
  boxSystemLengths: number[];
  corniceBandMm: number;
  slidingMedianReductionMm: number;
  compartmentMaxMm: number;
  worktopRails: boolean;
  worktopWholeSheet: boolean;
  plinthHeightKitchenMm: number | null;
  plinthHeightMm: number;
  plinthOtherRooms: string;        // 'front' = plinta din materialul fronturilor in afara bucatariei
  joinery: 'confirmat' | 'demontabil';
  drawerHeightUnderDoorsMm: number;
  endPanelExtraMm: number;
  fillerMaxMm: number;
  wasteSheet: number;
  wasteEdge: number;
  glassPriceSet: number;           // pretul setat (0 / lipsa → rezerva, cu avertizare)
  glassPriceFallback: number;
  stalePriceDays: number;
  /* manopera A (§9.7) */
  labourMode: 'corp' | 'operatii';
  baseHours: Record<string, number>;
  baseHoursFallback: number;
  hourIncrements: Record<string, number>;
  opMinutes: Record<string, number>;
  activityRates: Record<string, number> | null;   // tarif pe activitate (lei/ora); null = toate = labourRate
  purchasedServices: ('CUTTING' | 'EDGE_BANDING')[];   // cumparate ca serviciu: minutele activitatii se anuleaza (§9.8)
  /* manopera B (§9.8) si alegerea ei */
  labourB: LabourBRules;
  labourPricedBy: 'A' | 'B';
  /* echipa (§9.7); null = capacitatea zilnica veche (workshopHoursPerDay) */
  team: Team | null;
  /* oferta si livrarea */
  sheetPricing: 'procent' | 'placiIntregi';
  targetRatioPal: number;
  targetRatioMdf: number;
  workshopHoursPerDay: number;
  minWorkDays: number;
  supplyDays: number;
  holidays: string[] | null;
  /* debitarea */
  defaultSheetLengthMm: number;
  nestingMarginMm: number;
  kerfMm: number;
  minOffcutMm: number;
  /* constructia corpului (docs/23 §11); lipsa = geometria dinainte */
  construction?: import('./construction').ConstructionRules;
}

/* ------------------------------ catalogul rezolvat ------------------------------ */
export interface ResolvedCatalog {
  catalog: LegacyCatalog;
  roles: Record<string, RoleDef>;
  /* articolul implicit al firmei pe rol (company_role_defaults) */
  roleDefaults: Record<string, string>;
  recipes: Recipe[];
  rules: PricingRules;
  recipeSet: 'v1' | 'v2';
  /* OR-2: articolele inactive nu se mai taxeaza (reparatia mutata din OR-1); false = comportamentul vechi */
  inactiveNotCharged: boolean;
}

/* ------------------------------ fronturi (§9.6) ------------------------------ */
export type FrontComponent = 'DOOR' | 'DOOR_UPPER' | 'DOOR_LOWER' | 'DRAWER_FRONT' | 'END_PANEL' | 'FILLER' | 'PLINTH' | 'CORNICE' | 'APPLIANCE_FRONT';
export type FrontZone = 'frontLower' | 'frontUpper' | 'frontTall';
export interface FrontSpec { kind: FrontComponent; heightMm?: number; materialId?: string }
export interface MaterialContext {
  room?: Partial<Record<FrontZone | 'carcass' | 'worktop', string>>;
  project?: { palFrontId?: string; palId?: string; blatId?: string };
}

/* ------------------------------ iesiri ------------------------------ */
export type PanelRole = 'SIDE' | 'TOP' | 'BOTTOM' | 'BACK' | 'SHELF' | 'DOOR' | 'DRAWER_FRONT' | 'END_PANEL' | 'FILLER' | 'PLINTH'
  | 'WORKTOP' | 'RAIL' | 'MEDIAN' | 'DRAWER_SIDE' | 'DRAWER_FRONT_BACK' | 'DRAWER_BOTTOM' | 'DRAWER_BACK' | 'FIXED_SHELF'
  | 'APPLIANCE_FRONT' | 'PANEL' | 'DESK_TOP' | 'DESK_LEG' | 'DESK_RAIL' | 'CORNICE';
export type PanelMat = 'corp' | 'front' | 'pfl' | 'sticla';
export interface Edges { l1: string; l2: string; w1: string; w2: string }
export interface Panel {
  nume: string;
  role: PanelRole;
  l1: number;
  l2: number;
  buc: number;
  mat: PanelMat;
  materialId: string;
  component?: FrontComponent;
  muchii?: Edges;
}

export interface ItemLine {
  id: string;
  role: string;
  lungime?: number | null;
  nume: string;
  cod: string;
  furnizor: string;
  buc: number;
  um?: string;
  pret: number;
  val: number;
  priceStatus?: 'CONFIRMED' | 'ESTIMATED';
  toVerify?: boolean;
}

export interface LabourB {
  byCategory: Record<string, { base: number; percent: number; value: number }>;
  hours: number;           // B exprimat in ore (valoare / tarif), doar informativ
  value: number;           // lei, fara adaos
}
