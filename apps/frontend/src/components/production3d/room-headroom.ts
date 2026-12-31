import { PerspectiveCamera, type Vector3 } from 'three';
import type { CameraPose } from './camera';

/* Peste imaginea camerei stau butoane (sus) si o nota (jos). Aici se afla cu cat coboara si cat se micsoreaza imaginea, ca mobila
   sa incapa intre ele. Privirea nu se schimba: directia, distanta si rotirea raman cele alese. */

/** cati pixeli sunt ai butoanelor, sus si jos */
export interface Clear { top: number; bottom: number }
/** `zoom` fata de mijlocul imaginii, `down` in pixeli */
export interface Headroom { zoom: number; down: number }
export const FULL_FRAME: Headroom = { zoom: 1, down: 0 };
/* sub atat, mobila ar fi prea mica; mai bine intra putin sub o nota */
const SMALLEST = 0.74;

export function headroom(points: readonly Vector3[], pose: CameraPose, fov: number, width: number, height: number, clear: Clear | undefined): Headroom {
  if (!clear || !points.length || width <= 0 || height <= 0) return FULL_FRAME;
  const camera = new PerspectiveCamera(fov, width / height, 0.05, 200);
  camera.position.copy(pose.position);
  camera.lookAt(pose.target);
  camera.updateMatrixWorld();
  let top = Infinity, bottom = -Infinity;
  for (const p of points) {
    const y = ((1 - p.clone().project(camera).y) / 2) * height;
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  const lowest = height - clear.bottom;
  if (top >= clear.top && bottom <= lowest) return FULL_FRAME;
  const zoom = Math.min(1, Math.max(SMALLEST, (lowest - clear.top) / (bottom - top)));
  const at = (y: number) => height / 2 + (y - height / 2) * zoom;
  /* cat mai putin mutata: doar pana iese de sub butoane; daca tot nu incape, sus are intaietate */
  const down = Math.max(clear.top - at(top), Math.min(0, lowest - at(bottom)));
  return { zoom, down };
}
