/* Productie: ce citim din rezultatul motorului (engine.js, calculeazaCorp). Motorul e JS fara tipuri; aici sunt doar campurile
   folosite, ca o schimbare de nume in motor sa se vada la compilare in productie si in testul de acoperire. */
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

export interface EngineResult {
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
  /* de la podea la zeroul corpului: cota din planificator sau din import, altfel cea obisnuita a tipului */
  mountMm?: number;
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
  const mount = [Array.isArray(c.amplasare) ? c.amplasare[0]?.y : undefined, c.sursa?.pozitie?.inaltimeMontajMm, USUAL_MOUNT_MM[String(c.tip)]]
    .find((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0);
  return { bara: !!c.bara, ...(p && typeof p === 'object' ? { production: p } : {}), ...(mount !== undefined ? { mountMm: mount } : {}), ...(c.asezareVeche === true ? { legacyArrangement: true } : {}) };
}

export const num = (v: unknown, fallback: number): number => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : fallback;
};
export const positive = (v: unknown, fallback: number): number => {
  const n = num(v, fallback);
  return n > 0 ? n : fallback;
};
export const validRow = (p: EngineRow): boolean => p.l1 > 0 && p.l2 > 0 && p.buc > 0;
