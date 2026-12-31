import { Vector3 } from 'three';
import { fitView, type CameraPose } from './camera';
import { axisIndex, axisSign, SPREAD, spreadOrigin } from './room-boards';
import type { RoomScene } from './room-scene';

/* De unde se priveste camera intreaga: din partea din care se vad cele mai multe fronturi, atat de departe cat incap toate
   corpurile pe orice forma de ecran. Distantele in metri, ca in scena. */

export type RoomPreset = 'corner' | 'front' | 'top';
export const ROOM_FOV = 35;
const M = 0.001, NEAREST = 2.4;

/** incadrarea de acum a camerei (cu tot cu desfacerea ei); `cabinet` = doar corpul acela */
export function roomView(scene: RoomScene, preset: RoomPreset, aspect: number, cabinet: number | null = null): CameraPose {
  const votes = { '1,0': 0, '-1,0': 0, '0,1': 0, '0,-1': 0 } as Record<string, number>;
  scene.model.cabinets.forEach(({ facing }, i) => { if (cabinet === null || i === cabinet) votes[axisIndex(facing) === 0 ? `${axisSign(facing)},0` : `0,${axisSign(facing)}`] += 1; });
  const x = votes['1,0'] >= votes['-1,0'] ? 1 : -1, z = votes['0,1'] >= votes['0,-1'] ? 1 : -1, front = Object.keys(votes).reduce((a, b) => (votes[b] > votes[a] ? b : a), '0,1').split(',').map(Number);
  const direction = preset === 'top' ? new Vector3(0, 1, 0.012) : preset === 'corner' ? new Vector3(x * 0.62, 0.4, z * 0.78) : new Vector3(front[0], 0.14, front[1]);
  const pose = fitView(scene.points(cabinet), direction, aspect, cabinet === null ? 0.88 : 0.6, ROOM_FOV), away = pose.position.clone().sub(pose.target);
  if (away.length() < NEAREST) pose.position.copy(pose.target).addScaledVector(away.normalize(), NEAREST);
  return pose;
}

/** muta un punct odata cu camera care se desface (de la `from` la `to`, amandoua `apart` 0…1), ca privirea omului sa ramana aceeasi;
 *  `level` = inaltimea care ramane pe loc: podeaua, sau mijlocul corpului ramas singur (corpurile se departeaza doar in lateral) */
export function followSpread(plan: Parameters<typeof spreadOrigin>[0], p: { x: number; y: number; z: number }, from: number, to: number, level = 0): void {
  const [ox, oz] = spreadOrigin(plan), k = (1 + SPREAD * to) / (1 + SPREAD * from);
  p.x = ox * M + (p.x - ox * M) * k; p.y = level + (p.y - level) * k; p.z = oz * M + (p.z - oz * M) * k;
}
