import { Vector3, type Camera } from 'three';
import type { RoomScene } from './room-scene';

/* Numerele corpurilor pe ecran: aici se hotaraste doar unde stau si care se ascund (in afara imaginii, peste alt numar, in
   spatele altui corp). Elementele le deseneaza fiecare pagina, in stilul ei. */

const GAP = 3;
export interface PlacedRoomLabel { cabinet: number; x: number; y: number }

/** `w`, `h` = marimea unui numar, in px; `max` = cate incap (pe telefon 12); `first` = corpul al carui numar se pune primul */
export function placeRoomLabels(scene: RoomScene, camera: Camera, size: { width: number; height: number }, o: { w: number; h: number; max: number; first?: number | null }): PlacedRoomLabel[] {
  const eye = new Vector3().setFromMatrixPosition(camera.matrixWorld), from = eye.toArray(), at = new Vector3(), kept: PlacedRoomLabel[] = [];
  const list = scene.labels().map((label) => ({ label, far: label.cabinet === o.first ? -1 : at.set(...label.spots[0]).distanceTo(eye) })).sort((a, b) => a.far - b.far);
  for (const { label: { cabinet, spots } } of list) {
    if (kept.length >= o.max) break;
    for (const spot of spots) {
      const v = at.set(...spot).project(camera), x = ((v.x + 1) / 2) * size.width, y = ((1 - v.y) / 2) * size.height;
      if (v.z <= -1 || v.z >= 1 || x < o.w / 2 || x > size.width - o.w / 2 || y < o.h / 2 || y > size.height - o.h / 2) continue;
      if (kept.some((k) => Math.abs(k.x - x) < o.w + GAP && Math.abs(k.y - y) < o.h + GAP)) continue;
      if (scene.covered(cabinet, from, spot)) continue;
      kept.push({ cabinet, x, y });
      break;
    }
  }
  return kept;
}
