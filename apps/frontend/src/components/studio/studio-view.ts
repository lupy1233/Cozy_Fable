import { create } from 'zustand';
import type { CameraRequest, CameraView } from './studio-camera';

// Ce se vede acum in camera (nepersistat, in afara ciornei): usile deschise si cererile catre camera de filmat.
interface StudioViewState {
  allOpen: boolean;
  // piesele care fac exceptie de la „toate deschise / toate inchise”
  flipped: ReadonlySet<string>;
  camera: CameraRequest | null;
  setAllOpen: (open: boolean) => void;
  togglePiece: (placementId: string) => void;
  look: (view: CameraView) => void;
}

export const useStudioView = create<StudioViewState>()((set) => ({
  allOpen: false,
  flipped: new Set<string>(),
  camera: null,
  setAllOpen: (allOpen) => set({ allOpen, flipped: new Set<string>() }),
  togglePiece: (id) =>
    set((s) => {
      const flipped = new Set(s.flipped);
      if (!flipped.delete(id)) flipped.add(id);
      return { flipped };
    }),
  look: (view) => set((s) => ({ camera: { view, nonce: (s.camera?.nonce ?? 0) + 1 } })),
}));

// Umbrele camerei se tin in memorie; cine misca ceva cere refacerea lor pentru cateva cadre (secunde de animatie randata,
// nu de ceas: un cadru lung nu consuma tot intervalul).
export const shadowClock = { left: 0 };
export const refreshShadows = (seconds = 1.1) => { shadowClock.left = Math.max(shadowClock.left, seconds); };

export const isPieceOpen = (s: Pick<StudioViewState, 'allOpen' | 'flipped'>, id: string) => s.allOpen !== s.flipped.has(id);
