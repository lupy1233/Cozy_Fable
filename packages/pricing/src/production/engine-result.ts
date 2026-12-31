/* Productie: ce citim din rezultatul motorului (engine.js, calculeazaCorp). Motorul e JS fara tipuri; aici sunt doar campurile
   folosite, ca o schimbare de nume in motor sa se vada la compilare in productie si in testul de acoperire. */
import type { JointKind } from '../v2/construction';
import type { BoardMat } from './types';

export interface EngineRow {
  nume: string;
  l1: number; l2: number; buc: number;
  mat: BoardMat;
  role?: string;
  ax?: string;
  arm?: number;
  edge?: 'FRONT' | 'BACK';
  side?: 'LEFT' | 'RIGHT';
  component?: string;
  materialId?: string | null;
  /* corpul facut dupa regulile firmei: de unde porneste piesa (laterala: inaltimea fata de fundul carcasei; fund, placa de sus,
     plinta: de la latura stanga) si sertarele carora le apartin bucatile */
  y0?: number;
  x0?: number;
  sertare?: number[];
  muchii?: { l1?: string; l2?: string; w1?: string; w2?: string };
  /* centrul fiecarei bucati: x de la latura stanga, y de la fundul carcasei (mobilier: de la podea), z fata de mijloc */
  at?: { x: number; y: number; z?: number; hinge?: 'LEFT' | 'RIGHT' | 'TOP' }[];
}

/* numele aratat omului (desene, liste, etichete, ecran): „bifold” e cuvantul motorului. Se schimba o singura data, dupa ce
   regulile de asezare au citit numele brut */
export const partName = (name: string): string => name.replace(/^Front bifold\b/, 'Front pliant');

export interface EngineZoneCell {
  index: number; y0: number; y1: number; height: number; frontY0: number; frontY1: number;
  cell: { type: string; fill?: string; count?: number };
}
export interface EngineZoneColumn { index: number; x0: number; x1: number; width: number; frontX0: number; frontX1: number; cells: EngineZoneCell[] }

export interface EngineMaterialRef { id: string; nume?: string; cod?: string; fel?: string; grosime?: unknown; fibra?: unknown }

/* cutia de sertar din placa, pe glisiere ascunse: golul dintre placi (de la latura stanga), marginea de jos a lateralelor, inaltimea
   si lungimea lor; `loc` = cat loc e pe inaltime (mai putin decat `h` = sertarul e prea jos) */
export interface EngineDrawerBox { sertar: number; x0: number; gol: number; y: number; h: number; lungime: number; loc: number }
/* ce spune motorul despre un corp facut dupa regulile de constructie ale firmei; lipsa = geometria dinainte */
export interface EngineConstruction {
  rost: number;
  spate: number;
  retragerePlinta: number;
  vazut: { left: boolean; right: boolean; top: boolean };
  cutii?: EngineDrawerBox[];
  /* nisa libera a aparatului, de la fundul carcasei: chiar cota scrisa, intre placi; `usi` = cate usi stau deasupra ei, `usiJos` = pana unde
     urca fronturile de sub ea (fata cuptorului incepe putin peste polita lui) */
  nisa?: { y0: number; y1: number; usi: number; usiJos?: number };
  /* sertarele a caror cutie nu are loc (cel de sub cuptor): placile ei nu sunt in lista de debitare */
  faraCutie?: { sertar: number; loc: number; minim: number; lungime: number }[];
  /* plinta din profil la metru: bucatile ei, in ordinea montajului */
  plintaProfil?: { position: 'FRONT' | 'LEFT' | 'RIGHT' | 'ARM_1' | 'ARM_2'; mm: number }[];
  /* la cat de podea atarna un corp suspendat caruia nu i s-a scris inaltimea */
  montaj?: number;
  /* usile glisante dintre fund si capac: cat ocupa sinele din adancime, de la fata corpului */
  sine?: number;
  /* cate prinderi de fiecare fel sunt in pret, cu cele ale cutiilor de sertar; pentru SEEN si RAFIX catalogul nu are articol */
  prinderi?: Record<JointKind, number>;
  /* rolurile care au primit articol in pret */
  roluri?: string[];
}

export interface EngineResult {
  constructie?: EngineConstruction | null;
  panouri: EngineRow[];
  W: number; H: number; D: number;
  grosime: number;
  yCarcasa: number;
  forma: string;
  deschidere: string;
  compartimente: number;
  suspendat: boolean;
  optiuni: { nisa?: number; tipSertar?: string; subBlat?: boolean; spateVazut?: boolean; soclu?: string; [k: string]: unknown };
  matCorp: EngineMaterialRef;
  matFront: EngineMaterialRef;
  frontPeMaterial: Record<string, { material: EngineMaterialRef }>;
  zone?: { ok: boolean; columns: EngineZoneColumn[] } | null;
  zoneAplicate?: boolean;
  imbinare?: string;
  nrConectori?: number;
  liniiFeronerie?: { id: string; role?: string | null; buc: number; lungime?: number | null; nume?: string }[];
}

/* ce stie corpul din ciorna si nu ajunge in rezultat */
export interface CabinetExtras {
  bara?: boolean;
  /* alegerile de productie ale firmei pe corp (nu schimba pretul) */
  production?: {
    hinges?: ('LEFT' | 'RIGHT' | null)[];
    drawersAt?: 'TOP' | 'BOTTOM';
  } | null;
  /* de la podea la zeroul corpului: cota din planificator sau din import */
  mountMm?: number;
  /* fara ea, cea obisnuita a tipului; regulile firmei o au pe a lor */
  usualMountMm?: number;
  /* tavanul camerei desenate: sub el coboara corpul suspendat prea inalt, ca in imaginea camerei */
  ceilingMm?: number;
  /* corpul unei versiuni inghetate inainte de docs/23: se deseneaza ca in imaginile trimise atunci (sertarele jos, balamalele
     pe sarite) si se gaureste cat mai aproape de ele. Semnul il pune serverul la citire (versionDraft), nu ciorna */
  legacyArrangement?: boolean;
}
/* inaltimile de montaj obisnuite, cand proiectul nu le spune; de ele tin doar partea manerului si fata ascunsa a excentricului.
   Corpul pus pe dulap sta la inaltimea dulapului, masca de lavoar suspendata mult sub corpurile de perete */
export const WALL_CABINET_MOUNT_MM = 1400;
const USUAL_MOUNT_MM: Record<string, number> = { dor_supra: 2200, bai_masca_suspendata: 350 };

/* ce ia desenul si productia din corpul ciornei (oferta, vizualizarea 3D, gaurirea): un singur loc, ca toate sa arate acelasi corp */
export function cabinetExtras(cabinet: unknown): CabinetExtras {
  const c = (cabinet && typeof cabinet === 'object' ? cabinet : {}) as {
    bara?: unknown; production?: unknown; asezareVeche?: unknown; tip?: unknown; amplasare?: { y?: unknown }[]; sursa?: { pozitie?: { inaltimeMontajMm?: unknown } | null } | null;
  };
  const p = c.production as CabinetExtras['production'];
  const mount = [Array.isArray(c.amplasare) ? c.amplasare[0]?.y : undefined, c.sursa?.pozitie?.inaltimeMontajMm]
    .find((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0), usual = USUAL_MOUNT_MM[String(c.tip)];
  return { bara: !!c.bara, ...(p && typeof p === 'object' ? { production: p } : {}), ...(mount !== undefined ? { mountMm: mount } : {}), ...(usual !== undefined ? { usualMountMm: usual } : {}), ...(c.asezareVeche === true ? { legacyArrangement: true } : {}) };
}

export const num = (v: unknown, fallback: number): number => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : fallback;
};
export const positive = (v: unknown, fallback: number): number => {
  const n = num(v, fallback);
  return n > 0 ? n : fallback;
};
/* randul unui sertar in lista de cutii a motorului */
export const drawerBoxOf = (r: Pick<EngineResult, 'constructie'>, drawer: number): EngineDrawerBox | undefined => r.constructie?.cutii?.find((c) => c.sertar === drawer);
export const validRow = (p: EngineRow): boolean => p.l1 > 0 && p.l2 > 0 && p.buc > 0;
