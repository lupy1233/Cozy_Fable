import { Vector3 } from 'three';

/* Productie — incadrarea: camera se asaza la distanta de la care incap toate colturile placilor si se centreaza pe ele, din
   orice directie si pe orice forma de ecran. */

export type ViewPreset = 'front' | 'corner' | 'back' | 'inside';
export const FOV = 28;

const DIRECTIONS: Record<ViewPreset, [number, number, number]> = { front: [0, 0.09, 1], corner: [0.66, 0.4, 1], back: [-0.7, 0.42, -1], inside: [0.1, 0.34, 1] };
/* cat din ecran ocupa corpul: „interior” intra peste margine */
const FILL: Record<ViewPreset, number> = { front: 0.82, corner: 0.84, back: 0.84, inside: 1.02 };

export interface CameraPose { position: Vector3; target: Vector3 }

/** tinta si pozitia camerei care privesc pe `direction` (dinspre camera spre corp, inversata) si cuprind toate punctele */
export function fitView(points: readonly Vector3[], direction: Vector3, aspect: number, fill = FILL.corner, fov = FOV): CameraPose {
  const d = direction.clone().normalize(), up = Math.abs(d.y) > 0.98 ? new Vector3(0, 0, -1) : new Vector3(0, 1, 0);
  const right = new Vector3().crossVectors(up, d).normalize(), top = new Vector3().crossVectors(d, right);
  const tanY = Math.tan((fov * Math.PI) / 360), tanX = tanY * Math.max(aspect, 0.05);
  const local = points.map((p) => [p.dot(right), p.dot(top), p.dot(d)] as const);
  if (!local.length) return { target: new Vector3(), position: d };
  const span = (i: 0 | 1 | 2) => local.reduce(([lo, hi], p) => [Math.min(lo, p[i]), Math.max(hi, p[i])], [Infinity, -Infinity]);
  const [x0, x1] = span(0), [y0, y1] = span(1), [z0, z1] = span(2), z = (z0 + z1) / 2;
  let x = (x0 + x1) / 2, y = (y0 + y1) / 2, distance = 0;
  /* in perspectiva colturile din fata ies mai mult: cateva treceri aduc marginile la egalitate pe amandoua directiile */
  for (let k = 0; k < 6; k++) {
    distance = 0.25;
    for (const p of local) distance = Math.max(distance, p[2] - z + Math.max(Math.abs(p[0] - x) / tanX, Math.abs(p[1] - y) / tanY) / fill);
    const edge = [Infinity, -Infinity, Infinity, -Infinity];
    for (const p of local) {
      const depth = distance - (p[2] - z), sx = (p[0] - x) / depth, sy = (p[1] - y) / depth;
      edge[0] = Math.min(edge[0], sx); edge[1] = Math.max(edge[1], sx); edge[2] = Math.min(edge[2], sy); edge[3] = Math.max(edge[3], sy);
    }
    x += ((edge[0] + edge[1]) / 2) * distance;
    y += ((edge[2] + edge[3]) / 2) * distance;
  }
  const target = new Vector3().addScaledVector(right, x).addScaledVector(top, y).addScaledVector(d, z);
  return { target, position: target.clone().addScaledVector(d, distance) };
}

/** drumul dintre doua incadrari (`t` 0…1), pe arc in jurul mobilei, nu prin ea: directia si distanta se amesteca separat */
export function blendPose(from: CameraPose, to: CameraPose, t: number): CameraPose {
  const target = from.target.clone().lerp(to.target, t), a = from.position.clone().sub(from.target), b = to.position.clone().sub(to.target);
  const la = a.length(), lb = b.length(), ya = Math.atan2(a.x, a.z), yb = Math.atan2(b.x, b.z), pa = Math.asin(a.y / la), pb = Math.asin(b.y / lb);
  const yaw = ya + Math.atan2(Math.sin(yb - ya), Math.cos(yb - ya)) * t, pitch = pa + (pb - pa) * t, l = la + (lb - la) * t;
  return { target, position: new Vector3(target.x + Math.sin(yaw) * Math.cos(pitch) * l, target.y + Math.sin(pitch) * l, target.z + Math.cos(yaw) * Math.cos(pitch) * l) };
}

/** `side` = -1: din stanga (corpul de colt cu usile spre stanga) */
export function framePreset(points: readonly Vector3[], preset: ViewPreset, aspect: number, side: 1 | -1 = 1): CameraPose {
  /* in corpul de colt, laterala de la capatul bratului al doilea ar sta in fata interiorului: privirea vine din partea deschisa */
  const [x, y, z]: [number, number, number] = preset === 'inside' && side < 0 ? [0.6, 0.42, 1] : DIRECTIONS[preset];
  return fitView(points, new Vector3(x * side, y, z), aspect, FILL[preset]);
}
