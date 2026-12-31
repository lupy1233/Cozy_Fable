import { Raycaster, Vector2, type Camera } from 'three';

/* Alegerea cu mouse-ul sau cu degetul intr-o camera 3D: raza camerei contra unor cutii drepte, in milimetri, pe procesor. Merge
   la fel in planificator (corpurile se si trag), in oferta clientului si in camera din Productie. */

const M = 0.001;
export interface PickBox { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number }
export interface PickRay { o: [number, number, number]; d: [number, number, number] }

/** raza (mm) contra cutiei: distanta de intrare sau null (metoda placilor) */
export function rayBox(o: [number, number, number], d: [number, number, number], b: PickBox): number | null {
  let t0 = 0, t1 = Infinity;
  for (let a = 0; a < 3; a++) {
    const lo = a === 0 ? b.minX : a === 1 ? b.minY : b.minZ, hi = a === 0 ? b.maxX : a === 1 ? b.maxY : b.maxZ;
    if (Math.abs(d[a]) < 1e-12) {
      if (o[a] < lo || o[a] > hi) return null;
      continue;
    }
    const ta = (lo - o[a]) / d[a], tb = (hi - o[a]) / d[a];
    t0 = Math.max(t0, Math.min(ta, tb));
    t1 = Math.min(t1, Math.max(ta, tb));
    if (t1 < t0) return null;
  }
  return t0;
}

/** cea mai apropiata cutie din calea razei */
export function pickBox<T>(ray: PickRay, items: Iterable<T>, boxOf: (item: T) => PickBox): { item: T; distance: number } | null {
  let best: { item: T; distance: number } | null = null;
  for (const item of items) {
    const distance = rayBox(ray.o, ray.d, boxOf(item));
    if (distance !== null && (!best || distance < best.distance)) best = { item, distance };
  }
  return best;
}

const caster = new Raycaster(), point = new Vector2();
/** raza (mm) prin punctul apasat pe ecran */
export function screenRay(camera: Camera, rect: { left: number; top: number; width: number; height: number }, clientX: number, clientY: number): PickRay | null {
  if (rect.width <= 0 || rect.height <= 0) return null;
  caster.setFromCamera(point.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1), camera);
  const { origin, direction } = caster.ray;
  return { o: [origin.x / M, origin.y / M, origin.z / M], d: [direction.x, direction.y, direction.z] };
}

/** punctul (mm) unde raza taie planul orizontal y; null cand se uita in alta parte */
export function onPlane(ray: PickRay, y: number): { x: number; z: number } | null {
  if (Math.abs(ray.d[1]) < 1e-6) return null;
  const t = (y - ray.o[1]) / ray.d[1];
  return t <= 0 ? null : { x: ray.o[0] + ray.d[0] * t, z: ray.o[2] + ray.d[2] * t };
}
