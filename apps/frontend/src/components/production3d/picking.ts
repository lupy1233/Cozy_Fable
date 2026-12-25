import { Matrix4, Ray, Vector3, type Plane } from 'three';
import { M } from './board-geometry';
import type { ViewerBoard } from './viewer-model';

/* Productie — ce placa e sub cursor: raza camerei contra cutiei fiecarei placi, in sistemul ei (deci merge si la usi deschise,
   si la corpul desfacut). Partea ascunsa de sectiune nu se poate alege. */

/** `inverse` = din scena in sistemul placii (tinut la zi de CabinetScene, nu se inverseaza la fiecare raza) */
export interface PickTarget { board: ViewerBoard; inverse: Matrix4 }
export interface PickHit { board: ViewerBoard; distance: number }

const local = new Ray();

function boxHit(ray: Ray, inverse: Matrix4, size: [number, number, number]): [number, number] | null {
  local.copy(ray).applyMatrix4(inverse);
  let t0 = -Infinity, t1 = Infinity;
  const o = [local.origin.x, local.origin.y, local.origin.z], d = [local.direction.x, local.direction.y, local.direction.z];
  for (let a = 0; a < 3; a++) {
    if (Math.abs(d[a]) < 1e-12) { if (o[a] < 0 || o[a] > size[a]) return null; continue; }
    const x = -o[a] / d[a], y = (size[a] - o[a]) / d[a];
    t0 = Math.max(t0, Math.min(x, y));
    t1 = Math.min(t1, Math.max(x, y));
  }
  return t1 >= Math.max(0, t0) ? [Math.max(0, t0), t1] : null;
}

/* intervalul razei care ramane vizibil dupa sectiune (planul pastreaza partea cu distanta pozitiva) */
function clipped(ray: Ray, plane: Plane | null, hit: [number, number]): [number, number] | null {
  if (!plane) return hit;
  const at = plane.distanceToPoint(ray.origin), slope = plane.normal.dot(ray.direction);
  if (Math.abs(slope) < 1e-9) return at >= 0 ? hit : null;
  const t = -at / slope, out: [number, number] = slope > 0 ? [Math.max(hit[0], t), hit[1]] : [hit[0], Math.min(hit[1], t)];
  return out[1] > out[0] ? out : null;
}

export function pickBoard(ray: Ray, targets: readonly PickTarget[], plane: Plane | null = null, accept: (b: ViewerBoard) => boolean = () => true): PickHit | null {
  let best: PickHit | null = null;
  for (const t of targets) {
    if (!accept(t.board)) continue;
    const { part } = t.board;
    const hit = boxHit(ray, t.inverse, [part.length * M, part.width * M, part.thickness * M]);
    const seen = hit && clipped(ray, plane, hit);
    if (seen && (!best || seen[0] < best.distance)) best = { board: t.board, distance: seen[0] };
  }
  return best;
}

/** punctul e ascuns de alta placa? (pentru numerele pieselor) */
export function isOccluded(point: Vector3, camera: Vector3, targets: readonly PickTarget[], own: ViewerBoard, plane: Plane | null = null): boolean {
  const direction = point.clone().sub(camera), distance = direction.length();
  const hit = pickBoard(new Ray(camera.clone(), direction.normalize()), targets, plane, (b) => b !== own);
  return !!hit && hit.distance < distance - 0.004;
}
