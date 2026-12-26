// Planul pe care se misca piesa trasa (functii pure, fara three.js in semnatura).
// Regula: punctul apucat ramane sub deget. De aceea raza se taie cu planul ORIZONTAL prin punctul
// apucat, nu cu podeaua: un dulap prins de sus are punctul de pe podea cu metri mai in spate.

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface PointerRay {
  origin: Vec3;
  // versor; y < 0 = priveste in jos
  direction: Vec3;
}

export interface DragPlane {
  y: number;
  // cat se coboara fiecare raza (vedere aproape orizontala sau punct mai sus decat camera)
  bias: number;
}

// Sub panta asta un pixel inseamna prea mult pe podea: raza se inclina artificial pana aici.
const MIN_START_SLOPE = 0.24;
// Panta cea mai mica in timpul miscarii: punctul ramane la distanta finita si peste orizont.
const MIN_MOVE_SLOPE = 0.05;

export const DRAG_THRESHOLD_PX = 6;

const horizontal = (v: { x: number; z: number }) => Math.hypot(v.x, v.z);
// panta razei = cat coboara la un metru pe orizontala
const slopeOf = (direction: Vec3) => -direction.y / Math.max(horizontal(direction), 1e-6);

export function dragPlaneAt(ray: PointerRay, hit: Vec3): DragPlane {
  const slope = slopeOf(ray.direction);
  const bias = Math.max(0, MIN_START_SLOPE - slope);
  if (bias === 0) return { y: hit.y, bias: 0 };
  // planul trece prin raza inclinata, la distanta punctului apucat: la apasare rezultatul e exact punctul apucat
  const reach = horizontal({ x: hit.x - ray.origin.x, z: hit.z - ray.origin.z });
  return { y: ray.origin.y - reach * (slope + bias), bias };
}

export function pointOnDragPlane(ray: PointerRay, plane: DragPlane): { x: number; z: number } {
  const flat = horizontal(ray.direction);
  // drept in jos: nu exista directie orizontala, punctul e chiar sub camera
  if (flat < 1e-6) return { x: ray.origin.x, z: ray.origin.z };
  const slope = Math.max(MIN_MOVE_SLOPE, slopeOf(ray.direction) + plane.bias);
  const reach = Math.max(0, ray.origin.y - plane.y) / slope;
  return {
    x: ray.origin.x + (ray.direction.x / flat) * reach,
    z: ray.origin.z + (ray.direction.z / flat) * reach,
  };
}

// Un deget tremura mai mult decat mouse-ul, dar pragul e acelasi ca la tragerea din biblioteca.
export function passedDragThreshold(start: { x: number; y: number }, now: { x: number; y: number }): boolean {
  return Math.hypot(now.x - start.x, now.y - start.y) >= DRAG_THRESHOLD_PX;
}

// Rotatiile din Studio, in sensul three.js (+Y): punct local → directie in camera si invers.
export function rotateLocal(x: number, z: number, rotation: number): { x: number; z: number } {
  switch (((rotation % 360) + 360) % 360) {
    case 90:
      return { x: z, z: -x };
    case 180:
      return { x: -x, z: -z };
    case 270:
      return { x: -z, z: x };
    default:
      return { x, z };
  }
}

export function toLocal(x: number, z: number, rotation: number): { x: number; z: number } {
  return rotateLocal(x, z, 360 - (((rotation % 360) + 360) % 360));
}
