import { create } from 'zustand';

// OR-4 — starea de interfata a spatiului de lucru (doar in memorie, fara date din API si fara preturi):
// corpurile selectate (editare in bloc), corpul deschis in panou, gruparea listei, fila panoului si modul de prezentare.
export type GroupBy = 'zone' | 'front';
export type PanelTab = 'main' | 'position' | 'advanced' | 'zones';
export type ProductionTab = 'flow' | 'checks' | 'cutting' | 'drilling' | 'cabinets' | 'files';
/** cele sapte statii ale fluxului de lucru, in ordinea obisnuita (cantul si gaurirea se pot schimba intre ele) */
export type ProductionStation = 'check' | 'order' | 'cut' | 'edge' | 'drill' | 'assemble' | 'deliver';
/** pasul la care a ramas omul intr-o statie. `fingerprint` = calculul din care e: la alt calcul pasul nu mai inseamna nimic */
export interface ProductionStep {
  fingerprint: string;
  kind: 'cut' | 'drill' | 'assemble';
  material?: string;
  sheet?: number;
  partId?: string;
  n: number;
}
/** docs/23: unde a ramas omul in „Producție”; la intoarcere se deschide tot acolo (alt proiect o ia de la capat).
    Doar in memorie: la reincarcarea paginii se porneste iar de la fluxul de lucru */
export interface ProductionPlace {
  source: 'draft' | number;
  tab: ProductionTab;
  /** null = niciunul ales aici: se porneste de la corpul deschis in spatiul de lucru */
  cabinetId: string | null;
  /** statia deschisa in fila „Flux” (materiale, cant, livrare); lipsa = lista statiilor. Lipsa, nu null: testele compara locul */
  station?: ProductionStation;
  /** ultima statie deschisa, cu calculul ei: din ea se face „Continuă” */
  last?: { station: ProductionStation; fingerprint: string };
  step?: ProductionStep;
}
export const PRODUCTION_START: ProductionPlace = { source: 'draft', tab: 'flow', cabinetId: null };

interface QuotingWorkspaceState {
  projectId: string | null;
  selected: ReadonlySet<string>;
  activeId: string | null;
  groupBy: GroupBy;
  panelTab: PanelTab;
  // etapa 2a: oferta aratata clientului (doar preturi de vanzare), in locul listei si al panoului
  presenting: boolean;
  // OR-4 2d: sub 1024 px panoul corpului acopera tot ecranul; se deschide doar la cererea omului (atingerea unui rand),
  // nu odata cu corpul ales automat la deschiderea proiectului. Pe PC panoul e mereu la vedere si starea nu conteaza
  panelOpen: boolean;
  // OR-7b: planificatorul 3D in locul listei (panoul corpului ramane in dreapta)
  planner: boolean;
  // docs/23: vederea „Producție” (corpuri 3D, gaurire, debitare, fisiere), in locul intregului spatiu de lucru
  production: boolean;
  productionPlace: ProductionPlace;
  open: (projectId: string) => void;
  setActive: (id: string | null) => void;
  toggle: (id: string) => void;
  setSelected: (ids: Iterable<string>) => void;
  selectMany: (ids: Iterable<string>, on: boolean) => void;
  clearSelection: () => void;
  setGroupBy: (g: GroupBy) => void;
  setPanelTab: (t: PanelTab) => void;
  setPresenting: (on: boolean) => void;
  setPanelOpen: (on: boolean) => void;
  setPlanner: (on: boolean) => void;
  setProduction: (on: boolean) => void;
  setProductionPlace: (change: Partial<ProductionPlace>) => void;
}

export const useQuotingWorkspace = create<QuotingWorkspaceState>((set) => ({
  projectId: null,
  selected: new Set(),
  activeId: null,
  groupBy: 'zone',
  panelTab: 'main',
  presenting: false,
  panelOpen: false,
  planner: false,
  production: false,
  productionPlace: PRODUCTION_START,
  // alt proiect: selectia si corpul deschis nu trec dintr-un proiect in altul
  open: (projectId) =>
    set((s) => (s.projectId === projectId ? s : { projectId, selected: new Set(), activeId: null, panelTab: 'main', presenting: false, panelOpen: false, planner: false, production: false, productionPlace: PRODUCTION_START })),
  // alt corp deschis in spatiul de lucru e alegerea cea mai noua: „Producție” porneste de la el
  setActive: (activeId) => set((s) => (activeId === s.activeId ? s : { activeId, productionPlace: { ...s.productionPlace, cabinetId: null } })),
  toggle: (id) =>
    set((s) => {
      const next = new Set(s.selected);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return { selected: next };
    }),
  setSelected: (ids) => set({ selected: new Set(ids) }),
  selectMany: (ids, on) =>
    set((s) => {
      const next = new Set(s.selected);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return { selected: next };
    }),
  clearSelection: () => set({ selected: new Set() }),
  setGroupBy: (groupBy) => set({ groupBy }),
  setPanelTab: (panelTab) => set({ panelTab }),
  setPresenting: (presenting) => set({ presenting }),
  setPanelOpen: (panelOpen) => set({ panelOpen }),
  setPlanner: (planner) => set({ planner }),
  setProduction: (production) => set({ production }),
  setProductionPlace: (change) => set((s) => ({ productionPlace: { ...s.productionPlace, ...change } })),
}));
