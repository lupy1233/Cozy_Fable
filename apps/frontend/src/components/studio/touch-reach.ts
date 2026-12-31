import { Vector3, type Camera, type Intersection, type Object3D, type Raycaster } from 'three';

/* O piesa mica sau subtire se poate apuca si langa ea: pe ecran, zona ei are cel putin latimea unui deget, oricat de departe e privita
   camera. Zona urmeaza conturul piesei, nu dreptunghiul din jurul lui: altfel o comoda vazuta in diagonala ar prinde si podeaua din
   fata ei, iar de acolo se roteste camera. Ce e atins de-a dreptul (alta piesa, o fereastra) are mereu intaietate. */

export const FINGER_PX = 44;
export interface Spot { x: number; y: number }

/* pozitiv daca p e de partea dinauntru a muchiei a → b */
const side = (a: Spot, b: Spot, p: Spot) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
function half(points: readonly Spot[]): Spot[] {
  const line: Spot[] = [];
  for (const p of points) {
    while (line.length > 1 && side(line[line.length - 2], line[line.length - 1], p) <= 0) line.pop();
    line.push(p);
  }
  return line.slice(0, -1);
}
/** conturul (convex) al punctelor, in ordine */
export function outline(points: readonly Spot[]): Spot[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  return [...half(sorted), ...half(sorted.reverse())];
}

/** cat e pe ecran de la deget pana la piesa: 0 = pe ea; null = prea departe ca sa fie a ei */
export function reachGap(points: readonly Spot[], at: Spot, finger = FINGER_PX): number | null {
  const shape = outline(points);
  let inside = shape.length > 2, gap = Infinity, thin = Infinity;
  shape.forEach((a, i) => {
    // `|| 1`: foarte de departe, piesa e un singur punct
    const b = shape[(i + 1) % shape.length], dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy) || 1;
    if (side(a, b, at) < 0) inside = false;
    const t = Math.min(1, Math.max(0, ((at.x - a.x) * dx + (at.y - a.y) * dy) / length ** 2));
    gap = Math.min(gap, Math.hypot(a.x + t * dx - at.x, a.y + t * dy - at.y));
    thin = Math.min(thin, Math.max(...shape.map((p) => Math.abs(side(a, b, p)))) / length);
  });
  if (inside) return 0;
  // o piesa mai groasa decat degetul nu are nevoie de margine
  return gap <= Math.max(0, finger - thin) / 2 ? gap : null;
}

/* loviturile „pe langa” se pun dupa toate celelalte; intre ele, cea mai apropiata de deget e prima */
const LAST = 1000;
const corner = new Vector3(), onRay = new Vector3();

/** marimea piesei (m) si a ecranului (px) → `raycast` pentru un obiect fara plasa, asezat in mijlocul piesei, pe podea */
export function reachRaycast(size: { w: number; h: number; d: number; y: number }, screen: () => { width: number; height: number }) {
  return function raycast(this: Object3D, raycaster: Raycaster, hits: Intersection[]): void {
    const camera = (raycaster as Raycaster & { camera?: Camera }).camera;
    if (!camera) return;
    const { width, height } = screen();
    const px = (v: Vector3): Spot => ({ x: ((v.x + 1) / 2) * width, y: ((1 - v.y) / 2) * height });
    const points: Spot[] = [];
    for (const x of [-size.w / 2, size.w / 2]) for (const y of [size.y, size.y + size.h]) for (const z of [-size.d / 2, size.d / 2]) {
      corner.set(x, y, z).applyMatrix4(this.matrixWorld).project(camera);
      // in spatele camerei de filmat: nu e nimic de apucat
      if (corner.z > 1) return;
      points.push(px(corner));
    }
    const gap = reachGap(points, px(raycaster.ray.at(1, onRay).project(camera)));
    if (gap === null) return;
    // punctul apucat: pe raza, in dreptul mijlocului piesei, ca si cum degetul ar tine-o de acolo
    corner.set(0, size.y + size.h / 2, 0).applyMatrix4(this.matrixWorld);
    const point = raycaster.ray.closestPointToPoint(corner, new Vector3());
    hits.push({ distance: raycaster.ray.origin.distanceTo(point) + LAST * (1 + gap), point, object: this });
  };
}
