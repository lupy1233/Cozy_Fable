/* Productie (docs/23): contractul modelului de productie. Placa reala, cu locul ei exact in corp, fetele, muchiile si
   gaurile ei. Modelul se face din rezultatul motorului (calculeazaCorp), deci are EXACT placile platite; nu are preturi.

   Sistemul corpului (mm), ca in layout.ts: X = 0 la mijlocul latimii (stanga e minus), Y = 0 la podea (la suspendate la
   fundul corpului), Z = 0 la mijlocul adancimii carcasei, fata corpului spre +Z.

   Placa in sistemul ei (u, v, w):
     u = lungimea (directia fibrei, l1 din motor), v = latimea (l2), w = grosimea
     originea = coltul u = 0, v = 0 pe fata B; fata A e la w = grosime; u × v = n (normala fetei A, spre afara)
     L1 = muchia lunga v = 0 (la carcasa: muchia din FATA; la usa: muchia cu balamale), L2 = muchia lunga v = latime
     W1 = muchia scurta u = 0, W2 = muchia scurta u = lungime
   Fata A = interiorul corpului (la fronturi: spatele frontului); la polite si despartitoarele orizontale: fata de jos.

   Cotele gaurilor sunt pe dimensiunea FINITA (cu cant), din coltul u = 0, v = 0. */

export type Vec3 = [number, number, number];
export type AxisDir = '+X' | '-X' | '+Y' | '-Y' | '+Z' | '-Z';
export interface PartFrame { origin: Vec3; u: AxisDir; v: AxisDir; n: AxisDir }

export const FACE_IDS = ['A', 'B', 'L1', 'L2', 'W1', 'W2'] as const;
export type FaceId = (typeof FACE_IDS)[number];
export type EdgeId = 'L1' | 'L2' | 'W1' | 'W2';
/* cantul muchiei, ca in motor: '' = fara, '0.4' = subtire, '2' = gros */
export type EdgeBand = '' | '0.4' | '2';
export type EdgeBands = Record<EdgeId, EdgeBand>;

/* ------------------------------ prelucrari ------------------------------ */
export const HOLE_PURPOSES = [
  'CAM',              // locasul excentricului (fata)
  'CAM_BOLT_EDGE',    // canalul boltului in muchia placii cu excentric
  'CAM_BOLT_FACE',    // gaura boltului in fata placii pereche
  'CONFIRMAT_FACE',   // trecerea confirmatului
  'CONFIRMAT_EDGE',   // gaura confirmatului in muchie
  'DOWEL_FACE', 'DOWEL_EDGE',
  'SHELF_PIN',
  'HINGE_CUP', 'HINGE_SCREW',
  'HINGE_PLATE',
  'RUNNER',
  'HANDLE',
  'RAIL', 'LEG', 'LIFT', 'HANGER',
  'OTHER',
  /* doar cu regulile de constructie; la coada, ca literele de pe desenele vechi sa nu se mute */
  'SEEN_CUP',         // prinderea care se desface: carcasa Ø25, pe fata dinauntru
  'SEEN_SCREW',       // surubul ei, in cantul placii vecine
  'RAFIX_HOUSING',    // locasul Rafix in polita fixa, deschis spre capatul ei
  'RAFIX_BOLT',       // boltul Rafix in laterala
  'MARK',             // semn de 1–2 mm pentru surubul pus de mana
] as const;
export type HolePurpose = (typeof HOLE_PURPOSES)[number];

/* p, q dupa fata: A / B → p = u, q = v; L1 / L2 → p = u, q = w; W1 / W2 → p = v, q = w */
export interface HoleOp {
  kind: 'HOLE';
  face: FaceId;
  p: number;
  q: number;
  d: number;
  depth: number;
  through?: boolean;
  purpose: HolePurpose;
  /* locas care iese prin muchia placii: marginea lui poate trece de ea */
  open?: true;
  /* gaurile care fac aceeasi imbinare (excentric + canal + bolt) au acelasi id; se intalnesc in spatiu (validate.ts) */
  jointId?: string;
}
/* canal: linia de centru pe fata A sau B */
export interface GrooveOp {
  kind: 'GROOVE';
  face: 'A' | 'B';
  u0: number; v0: number; u1: number; v1: number;
  width: number;
  depth: number;
  purpose: 'BACK' | 'BOTTOM' | 'OTHER';
}
export type MachiningOp = HoleOp | GrooveOp;

/* ------------------------------ placile ------------------------------ */
export const BOARD_KINDS = [
  'SIDE', 'BOTTOM', 'TOP', 'RAIL', 'SHELF', 'FIXED_SHELF', 'DIVIDER',
  'BACK_PANEL',       // spatele subtire (PFL / HDF), aplicat pe spatele carcasei
  'BACK_BOARD',       // spatele vazut din PAL, aplicat pe spatele carcasei
  'DOOR', 'SLIDING_DOOR', 'FLAP', 'DRAWER_FRONT', 'PULLOUT_FRONT', 'APPLIANCE_FRONT',
  'BOX_SIDE', 'BOX_FRONT', 'BOX_BACK', 'BOX_BOTTOM',
  'END_PANEL', 'FILLER', 'PLINTH',
  'TABLE_TOP', 'TABLE_LEG', 'TABLE_RAIL', 'COAT_PANEL',
  'FURNITURE',        // piesele fara corp (pat, masa, banca, taburet, oglinda): loc exact, fara gauri
  'CORNICE',          // fasia de cornisa a camerei: doar taiere, fara loc in corp
] as const;
export type BoardKind = (typeof BOARD_KINDS)[number];
export type BoardPosition = 'LEFT' | 'RIGHT' | 'FRONT' | 'BACK' | 'ARM_1' | 'ARM_2';
export type HingeSide = 'LEFT' | 'RIGHT' | 'TOP';
export type BoardMat = 'corp' | 'front' | 'pfl' | 'sticla';

/* o placa reala (un exemplar), la locul ei in corp */
export interface PlacedBoard {
  key: string;                 // unic in corp: `${rand}:${exemplar}`
  row: number;                 // indicele randului din panouri (rezultatul motorului)
  instance: number;
  name: string;                // numele din motor („Laterală”)
  kind: BoardKind;
  position?: BoardPosition;
  role?: string;
  component?: string;
  mat: BoardMat;
  materialId: string | null;
  length: number;              // finita, mm intregi ca in lista de debitare
  width: number;
  thickness: number;
  frame: PartFrame;
  edges: EdgeBands;
  hinge?: HingeSide;
  /* usa a k-a / sertarul al k-lea: fata si piesele cutiei au acelasi numar */
  door?: number;
  drawer?: number;
  /* piesele care nu stau in planul de productie complet (locul lor e orientativ) */
  approximate?: boolean;
  ops: MachiningOp[];
}

export interface DrawerSlot {
  index: number;
  column: number;
  y0: number; y1: number;      // zona frontului (inainte de rost), de la fundul carcasei
  innerX0: number; innerX1: number;   // interiorul liber al coloanei, de la latura stanga
  system: 'BALL_SLIDE' | 'BOX_SYSTEM';
  /* corpul firmei: cutia nu are loc (sertarul de sub cuptor), deci placile ei nu sunt in lista. Cat loc are pe inaltime, cat cere si
     lungimea glisierei; gaurile ei nu sunt in program */
  noBox?: { room: number; least: number; runner: number };
}
export interface DoorSlot {
  index: number;
  x0: number; x1: number; y0: number; y1: number;   // conturul usii (de la latura stanga / fundul carcasei)
  hinge: HingeSide | null;                          // null = glisanta
}
/* bara de haine: axul ei, de la latura stanga / fundul carcasei */
export interface RailSlot { x0: number; x1: number; y: number }

/* cum se deschide un front in vizualizator (mm si grade), in sistemul corpului */
export interface FrontMotion {
  key: string;
  boardKeys: string[];         // piesele care se misca impreuna (frontul + cutia)
  type: 'SLIDE' | 'ROTATE_X' | 'ROTATE_Y';
  travel?: Vec3;
  pivot?: Vec3;
  angle?: number;
}

/* ------------------------------ avertizari ------------------------------ */
export type IssueSeverity = 'ERROR' | 'WARN' | 'INFO';
export interface ProductionIssue {
  code: string;                // cheie i18n (Production.issues.<code>)
  severity: IssueSeverity;
  cabinetId?: string;
  cabinetNo?: string;
  partId?: string;
  boardKey?: string;
  params?: Record<string, string | number>;
  message: string;             // textul in romana (documente, rezerva pentru UI)
}

/* FULL = gauri pe toate imbinarile; PARTIAL = o parte ramane de facut dupa sablon (spusa in avertizari);
   CUT_ONLY = doar placile si locul lor, fara gauri */
export type SupportLevel = 'FULL' | 'PARTIAL' | 'CUT_ONLY';

export interface CabinetAssembly {
  /* corpul e facut dupa regulile de constructie ale firmei; atunci se stie si ce fete raman la vedere */
  construction?: import('../v2/construction').ConstructionRules;
  seen?: { left: boolean; right: boolean; top: boolean };
  W: number; H: number; D: number; G: number;
  plinth: number;              // y-ul fundului carcasei fata de podea
  /* de la podea la zeroul corpului (y = 0): 0 la corpurile de pe podea; montajul suspendatelor si al corpului pus pe dulap */
  mountMm: number;
  /* usi glisante intre fund si capac: pana unde intra sinele lor in corp (cu tot cu joc) si golurile din dreptul carora stau */
  tracks?: { depth: number; openings: { x0: number; x1: number; y0: number; y1: number }[] };
  shape: string;
  suspended: boolean;
  boards: PlacedBoard[];
  drawers: DrawerSlot[];
  doors: DoorSlot[];
  rails: RailSlot[];
  niche: { y0: number; y1: number } | null;
  motions: FrontMotion[];
  issues: ProductionIssue[];
  support: SupportLevel;
}

/* ------------------------------ feroneria asezata ------------------------------ */
export const HARDWARE_KINDS = [
  'CAM', 'CAM_BOLT', 'CONFIRMAT', 'DOWEL', 'SHELF_PIN', 'HINGE', 'HINGE_PLATE', 'RUNNER', 'HANDLE', 'LEG', 'RAIL', 'LIFT', 'HANGER',
  'SEEN_JOINT', 'RAFIX',
] as const;
export type HardwareKind = (typeof HARDWARE_KINDS)[number];
export interface HardwareItem {
  kind: HardwareKind;
  position: Vec3;              // sistemul corpului, mm
  dir: AxisDir;                // directia montajului (spre material)
  boardKey?: string;
  jointId?: string;
  size?: number;               // lungimea / diametrul util (glisiera: lungimea ei)
  /* balama: FULL = aplicata, HALF = semiaplicata, INSET = incastrata */
  variant?: string;
  /* false = locul e orientativ, gaurile nu sunt in program (se fac dupa sablon) */
  drilled?: boolean;
  /* sertarul / usa de care tine piesa (se misca impreuna cu ele in vizualizator) */
  drawer?: number;
  door?: number;
}

/* ------------------------------ modelul proiectului ------------------------------ */
export interface ProductionPart {
  id: string;                  // „C1-05”: corpul din lista de debitare + numarul piesei in corp
  cabinetId: string;
  cabinetNo: string;
  reperId: string | null;      // R… din lista de debitare (acelasi rand; laturile stanga / dreapta au acelasi reper)
  name: string;
  kind: BoardKind;
  position?: BoardPosition;
  hinge?: HingeSide;
  mat: BoardMat;
  materialId: string | null;
  materialName: string;
  materialCode: string;
  materialKind: string;        // pal | mdf | pfl | sticla
  thickness: number;
  length: number; width: number;           // finite (cu cant)
  cutLength: number; cutWidth: number;     // de taiere (fara cantul gros), ca in lista de debitare
  grain: boolean;              // true = nu se roteste la debitare
  edges: EdgeBands;
  perCabinet: number;
  quantity: number;            // perCabinet × cantitatea corpului
  boardKeys: string[];
  frames: PartFrame[];
  ops: MachiningOp[];
  /* doar cu regulile de constructie: felul piesei in lista firmei (la fronturile de sertar si al catelea e, de sus in jos), numele
     programului ei (lipsa = piesa fara gauri) si cat se taie mai mic pe fiecare muchie */
  codeKey?: import('./export-rules').PartCodeKey;
  codeNo?: number;
  program?: string;
  trims?: Record<EdgeId, number>;
}

export interface ProductionMaterial {
  id: string;
  name: string;
  code: string;
  supplier: string;
  kind: string;                // pal | mdf | pfl | sticla
  thickness: number;
  grain: boolean;
  /* placa intreaga (lungimea = directia fibrei); null = nu se debiteaza din placi (MDF vopsit, sticla) */
  sheet: { length: number; width: number } | null;
}

/* HIDDEN = cutia din placa pe glisiere ascunse, BALL = cutia din placa pe glisiere cu bile, METAL = laterale de metal, din sistem */
export type BoxKind = 'HIDDEN' | 'BALL' | 'METAL';
export interface ProductionCabinet {
  id: string;
  no: string;                  // „C1”
  name: string;
  type: string;
  shape: string;
  roomId: string | null;
  roomName: string;
  quantity: number;
  W: number; H: number; D: number; G: number; plinth: number;
  suspended: boolean;
  partIds: string[];
  hardware: HardwareItem[];
  motions: { key: string; type: FrontMotion['type']; travel?: Vec3; pivot?: Vec3; angle?: number; instances: { partId: string; frame: number }[] }[];
  doors: DoorSlot[];
  drawers: DrawerSlot[];
  support: SupportLevel;
  /* de aici in jos, doar la corpul facut dupa regulile firmei. Articolul glisierei din pret (numele din catalog): fisa il spune langa
     glisiera ascunsa */
  runnerArticle?: string;
  /* pe ce fel de glisiere e taiata cutia sertarelor; lipsa = corp fara sertare sau fara cutii */
  boxKind?: BoxKind;
  /* fronturile se deschid prin apasare */
  push?: true;
  /* nisa libera a aparatului, de la fundul carcasei */
  niche?: { y0: number; y1: number };
  /* laterala insasi ramane la vedere (fara panou de capat), deci in partea aceea nu e alt corp */
  seenSides?: ('LEFT' | 'RIGHT')[];
  /* plinta din profil la metru: cat e retrasa si bucatile ei; lipsa = plinta din placa sau corp fara plinta */
  plinthProfile?: { setbackMm: number; pieces: { position: 'FRONT' | 'LEFT' | 'RIGHT' | 'ARM_1' | 'ARM_2'; mm: number }[] };
  /* felurile din `hardware` pentru care pretul corpului nu are articol: nu sunt nici in oferta, nici in „Necesarul pe furnizor” */
  noArticle?: HardwareKind[];
}

export interface ProductionModel {
  version: 1;
  cabinets: ProductionCabinet[];
  parts: ProductionPart[];
  materials: ProductionMaterial[];
  issues: ProductionIssue[];
}

/* ------------------------------ planul de debitare ------------------------------
   Placa sta cu lungimea (fibra) pe X; originea e in coltul din stanga jos. Cotele pieselor sunt cele de TAIERE. */
export interface CutSettings {
  kerfMm: number;              // grosimea panzei
  marginMm: number;            // dreptarea placii pe contur
  minOffcutMm: number;         // de la cat (pe ambele laturi) se pastreaza un rest
}
export interface CutPlacement { partId: string; x: number; y: number; l: number; w: number; rotated: boolean }
/* o taietura completa a unui dreptunghi, in ordinea in care se fac: axis X = paralela cu lungimea placii, la y = at;
   axis Y = de-a curmezisul, la x = at. stage 0 = dreptarea marginii, 1 = fasii, 2 = bucati, 3+ = retaieri.
   at = muchia piesei pastrate: panza sta dincolo de ea (la dreptarea din fata, inaintea ei) */
export interface CutStep { stage: number; axis: 'X' | 'Y'; at: number; from: number; to: number }
export interface CutOffcut { x: number; y: number; l: number; w: number }
export interface CutSheet {
  index: number;               // 1, 2, 3… in material
  length: number; width: number;
  repeat: number;              // cate placi se taie la fel
  pieces: CutPlacement[];
  offcuts: CutOffcut[];        // resturile de pastrat
  cuts: CutStep[];
  usage: number;               // 0…1, aria pieselor din aria placii
}
export interface CutMaterialPlan {
  materialId: string;
  sheets: CutSheet[];
  sheetCount: number;          // cu tot cu cele repetate
  pieceCount: number;
  usage: number;
  cutLengthM: number;          // metri de taietura
  unplaced: { partId: string; count: number }[];   // nu incap pe placa
}
export interface CutPlan { version: 1; settings: CutSettings; materials: CutMaterialPlan[] }

/* ------------------------------ raspunsul serverului ------------------------------
   POST /quoting/projects/:id/production: ciorna curenta (sau o versiune inghetata) → modelul, planul si regulile folosite */
export interface ProductionResult {
  model: ProductionModel;
  plan: CutPlan;
  rules: import('./rules').ProductionRules;
  /* regulile de constructie folosite; lipsa = geometria dinainte */
  construction?: import('../v2/construction').ConstructionRules;
  /* amprenta modelului: aceeasi pe desene, etichete si fisiere; doua amprente diferite = fisiere din calcule diferite */
  fingerprint: string;
}
export interface ProductionDto extends ProductionResult {
  source: 'DRAFT' | 'VERSION';
  versionNo: number | null;
  /* de unde vin regulile: inghetate in versiune, cele de acum ale firmei, sau implicite */
  rulesSource: 'VERSION' | 'COMPANY' | 'DEFAULT';
  projectNumber: string;
  projectTitle: string;
}
