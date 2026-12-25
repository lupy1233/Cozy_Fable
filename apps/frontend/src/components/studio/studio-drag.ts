import { create } from 'zustand';
import type { StudioCollisionReason, StudioRotation, StudioWall } from '@marketplace/shared';
import type { SnapGuide } from './placement-magnet';

// Previzualizarea unei trageri, in afara studio-store: la fiecare miscare se redeseneaza doar piesa trasa,
// liniile ajutatoare si cotele. Studioul primeste rezultatul o singura data, la sfarsit (un pas de undo, o scriere pe disc).
export interface DragPreview {
  // asezarea mutata; null = piesa noua, trasa din biblioteca
  placementId: string | null;
  pieceId: string;
  x: number;
  z: number;
  rotation: StudioRotation;
  wall: StudioWall | null;
  guides: SnapGuide[];
  // de ce nu poate ajunge acolo (piesa se opreste la obstacol, iar piesa noua se arata cu rosu)
  reason: StudioCollisionReason | null;
}

interface StudioDragState {
  preview: DragPreview | null;
  // usa, fereastra sau priza trasa acum de-a lungul peretelui
  openingId: string | null;
  // o piesa sau un gol e tinut apasat (si inainte de pragul tragerii): gestul nu roteste camera
  held: boolean;
}

export const useStudioDrag = create<StudioDragState>()(() => ({ preview: null, openingId: null, held: false }));

// se trage ceva prin camera: panourile si semnele se dau la o parte
export const isDragging = (s: StudioDragState) => s.preview !== null || s.openingId !== null;

export const setDragPreview = (preview: DragPreview | null) => {
  if (preview === null && useStudioDrag.getState().preview === null) return;
  useStudioDrag.setState({ preview });
};

// pozitia aratata pentru o asezare: cea trasa acum sau cea din studio
export const useDraggedSpot = (placementId: string | null): DragPreview | null =>
  useStudioDrag((s) => (placementId !== null && s.preview?.placementId === placementId ? s.preview : null));
