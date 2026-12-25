import { create } from 'zustand';

// OR-4 — starea de interfata a spatiului de lucru (doar in memorie, fara date din API si fara preturi):
// corpurile selectate (editare in bloc), corpul deschis in panou, gruparea listei, fila panoului si modul de prezentare.
export type GroupBy = 'zone' | 'front';
export type PanelTab = 'main' | 'position' | 'advanced' | 'zones';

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
  // alt proiect: selectia si corpul deschis nu trec dintr-un proiect in altul
  open: (projectId) =>
    set((s) => (s.projectId === projectId ? s : { projectId, selected: new Set(), activeId: null, panelTab: 'main', presenting: false, panelOpen: false, planner: false, production: false })),
  setActive: (activeId) => set({ activeId }),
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
}));
