import type { SceneVisuals } from '@marketplace/pricing';
import type { ProductionSource } from '@/hooks/use-quoting-production';
import type { ProductionIndex } from '@/lib/quoting/production-model';
import type { Freeze } from './calc-sheet';

// Statiile care se deschid din fluxul de lucru (Comanda, Cant, Livrare): aceleasi date ca restul paginii,
// drumul inapoi si deschiderea unei piese la locul ei. Campurile optionale vin mereu din pagina; sunt optionale ca statia
// sa se poata arata singura (in teste) doar cu primele trei.
export interface StationProps {
  index: ProductionIndex;
  onOpenPart: (cabinetId: string, partId?: string) => void;
  onBack: () => void;
  /** proiectul: documentele versiunii („Necesarul pe furnizor”) se cer pe el */
  projectId?: string;
  /** din ce se calculeaza acum: ciorna sau numarul versiunii inghetate */
  source?: ProductionSource;
  readOnly?: boolean;
  /** calculul de pe ecran nu mai e cel de acum: nu se face niciun fisier din el */
  stale?: boolean;
  /** ce e pe ecran are voie in fisiere; null = da, altfel de ce nu */
  filesOff?: string | null;
  /** alta fila a paginii (de ex. „Fișiere” sau „Verificări”) */
  onOpenTab?: (tab: 'checks' | 'cutting' | 'drilling' | 'cabinets' | 'files') => void;
  /** culorile placilor din catalog, ca in restul paginii */
  visuals?: SceneVisuals;
  /** inghetarea versiunii, aceeasi ca in „Flux” si in „Calculul” */
  freeze?: Freeze;
}
