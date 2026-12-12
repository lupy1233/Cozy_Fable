import { create } from 'zustand';

// OR-4 — starea de interfata a spatiului de lucru (doar in memorie, fara date din API si fara preturi):
// corpurile selectate (editare in bloc), corpul deschis in panou, gruparea listei si fila panoului.
export type GroupBy = 'zone' | 'front';
export type PanelTab = 'main' | 'position' | 'advanced';

interface QuotingWorkspaceState {
  projectId: string | null;
  selected: ReadonlySet<string>;
  activeId: string | null;
  groupBy: GroupBy;
  panelTab: PanelTab;
  open: (projectId: string) => void;
  setActive: (id: string | null) => void;
  toggle: (id: string) => void;
  setSelected: (ids: Iterable<string>) => void;
  selectMany: (ids: Iterable<string>, on: boolean) => void;
  clearSelection: () => void;
  setGroupBy: (g: GroupBy) => void;
  setPanelTab: (t: PanelTab) => void;
}

export const useQuotingWorkspace = create<QuotingWorkspaceState>((set) => ({
  projectId: null,
  selected: new Set(),
  activeId: null,
  groupBy: 'zone',
  panelTab: 'main',
  // alt proiect: selectia si corpul deschis nu trec dintr-un proiect in altul
  open: (projectId) =>
    set((s) => (s.projectId === projectId ? s : { projectId, selected: new Set(), activeId: null, panelTab: 'main' })),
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
}));
