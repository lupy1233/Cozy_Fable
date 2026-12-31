import type { SceneViewRoom } from '@marketplace/pricing';
import { Vector3 } from 'three';
import { fitView } from '@/components/production3d/camera';
import { ROOM_FOV, type RoomPreset } from '@/components/production3d/room-camera';
import { bestSide, fitPosition, isClientRoom } from './client-room';

/* De unde se priveste camera ofertei: fiecare prezentare incadreaza toata mobila, pe orice forma de ecran (pe telefon camera se
   departeaza, nu taie corpurile din margine). Camera desenata de client se vede toata, cu peretii ei. */

const M = 0.001;
export const SCENE_FOV = ROOM_FOV;
export type ScenePreset = RoomPreset;
export interface ScenePose { position: [number, number, number]; target: [number, number, number] }
/* o noptiera singura nu se priveste de la o palma distanta */
const NEAREST = 2.4;

/** centrul si marimea camerei (metri) pentru cadrare */
export function roomFrame(room: SceneViewRoom): { center: [number, number, number]; size: number } {
  const [x0, y0, z0] = room.bounds.min;
  const [x1, y1, z1] = room.bounds.max;
  return { center: [((x0 + x1) / 2) * M, ((y0 + y1) / 2) * M, ((z0 + z1) / 2) * M], size: Math.max(x1 - x0, y1 - y0, z1 - z0, 600) * M };
}

/* colturile fiecarui corp, de la podea in sus */
function furniturePoints(room: SceneViewRoom): Vector3[] {
  const boxes = new Map<number, [number, number, number, number, number, number]>();
  for (const { i, b: [x, y, z, w, h, d] } of room.panels) {
    const o = boxes.get(i) ?? [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    boxes.set(i, [Math.min(o[0], x - w / 2), Math.min(o[1], y - h / 2), Math.min(o[2], z - d / 2), Math.max(o[3], x + w / 2), Math.max(o[4], y + h / 2), Math.max(o[5], z + d / 2)]);
  }
  return [...boxes.values()].flatMap(([x0, y0, z0, x1, y1, z1]) => [x0, x1].flatMap((x) => [y0 < 400 ? 0 : y0, y1].flatMap((y) => [z0, z1].map((z) => new Vector3(x * M, y * M, z * M)))));
}

/** locul privitorului si punctul privit; `aspect` = latimea ecranului fata de inaltime */
export function presetView(room: SceneViewRoom, preset: ScenePreset, aspect = 1.6): ScenePose {
  const { center: [cx, cy, cz] } = roomFrame(room), { corner, front } = bestSide(room);
  if (isClientRoom(room)) {
    const direction: [number, number, number] = preset === 'top' ? [0, 1, 0.002] : preset === 'corner' ? [corner[0] * 0.62, 0.62, corner[1] * 0.78] : [front[0], 0.22, front[1]];
    return { position: fitPosition(room.bounds, [cx, cy * 0.8, cz], direction, aspect), target: [cx, cy * 0.8, cz] };
  }
  const direction = preset === 'top' ? new Vector3(0, 1, 0.012) : preset === 'corner' ? new Vector3(corner[0] * 0.62, 0.4, corner[1] * 0.78) : new Vector3(front[0], 0.14, front[1]);
  const { position, target } = fitView(furniturePoints(room), direction, aspect, 0.88, SCENE_FOV), away = position.clone().sub(target);
  if (away.length() < NEAREST) position.copy(target).addScaledVector(away.normalize(), NEAREST);
  return { position: position.toArray(), target: target.toArray() };
}
export const presetPosition = (room: SceneViewRoom, preset: ScenePreset, aspect = 1.6): [number, number, number] => presetView(room, preset, aspect).position;
