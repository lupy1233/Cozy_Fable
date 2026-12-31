/* Locul mobilei pe podea — doar numere, fara three si fara browser. Metri, Y in sus, ca in WebXR; unghiuri in radiani, in jurul
   verticalei, pozitive spre stanga (vazut de sus, invers acelor); 0 = fata mobilei priveste spre +Z. */

export interface Spot { x: number; z: number }
export interface Point extends Spot { y: number }
export interface Ray { from: Point; /** directia, de lungime 1 */ to: Point }
export interface Place extends Spot { yaw: number }
/** cat ocupa mobila pe podea, cu fata spre om */
export interface Foot { width: number; depth: number }
/** o matrice 4×4 pe coloane (WebXR) */
export type Matrix = ArrayLike<number>;

/* cat de departe se poate pune mobila si cat loc ramane intre om si fata ei */
const FAR_M = 8, NEAR_M = 0.6;
/** un pas al butonului „Roteste” */
export const STEP = Math.PI / 12;

/** raza care pleaca din telefon prin punctul (nx, ny) al ecranului: −1 … 1, cu 1 in dreapta si sus */
export function screenRay(pose: Matrix, projection: Matrix, nx: number, ny: number): Ray {
  const x = (nx + projection[8]) / projection[0], y = (ny + projection[9]) / projection[5], n = Math.hypot(x, y, 1);
  const turn = (i: number) => (pose[i] * x + pose[4 + i] * y - pose[8 + i]) / n;
  return { from: { x: pose[12], y: pose[13], z: pose[14] }, to: { x: turn(0), y: turn(1), z: turn(2) } };
}

/** unde atinge raza podeaua; deasupra orizontului sau prea departe, cel mai departat punct din directia ei */
export function floorSpot({ from, to }: Ray, floor: number, far = FAR_M): Spot {
  const flat = Math.hypot(to.x, to.z) || 1e-9, long = to.y < 0 ? Math.max(0, (floor - from.y) / to.y) * flat : far, reach = Math.min(long, far);
  return { x: from.x + (to.x / flat) * reach, z: from.z + (to.z / flat) * reach };
}

/** incotro priveste omul, in planul podelei (lungime 1). Cu telefonul aproape culcat, inainte e incotro arata marginea lui de sus */
export function headingOf(pose: Matrix): Spot {
  const [x, y, z] = [-pose[8], -pose[9], -pose[10]], flat = Math.hypot(x, z), ahead = { x: x * flat - pose[4] * y, z: z * flat - pose[6] * y }, n = Math.hypot(ahead.x, ahead.z) || 1;
  return { x: ahead.x / n, z: ahead.z / n };
}
/** intoarsa cu fata spre omul care priveste intr-acolo */
export const facing = (ahead: Spot): number => Math.atan2(-ahead.x, -ahead.z);
/** diferenta cea mai scurta intre doua directii */
export const turnBetween = (from: number, to: number): number => Math.atan2(Math.sin(to - from), Math.cos(to - from));
/** incotro priveste axa Z a unei matrice, in planul podelei */
export const yawOf = (m: Matrix): number => Math.atan2(m[8], m[10]);

/** cat loc e intre om si mobila, incotro priveste el; negativ = a ajuns in ea sau e in spatele lui */
export function gapOf(at: Place, { width, depth }: Foot, person: Spot, ahead: Spot): number {
  const [c, s] = [Math.cos(at.yaw), Math.sin(at.yaw)], reach = (Math.abs(ahead.x * c - ahead.z * s) * width + Math.abs(ahead.x * s + ahead.z * c) * depth) / 2;
  return (at.x - person.x) * ahead.x + (at.z - person.z) * ahead.z - reach;
}
/** mobila nu vine peste om: o impinge inainte pana raman `gap` metri */
export function keepAhead(at: Place, foot: Foot, person: Spot, ahead: Spot, gap = NEAR_M): Place {
  const miss = Math.min(gap, NEAR_M) - gapOf(at, foot, person, ahead);
  return miss > 0 ? { ...at, x: at.x + ahead.x * miss, z: at.z + ahead.z * miss } : at;
}

/** cat din drum se face intr-un cadru, ca miscarea sa fie la fel de lina la orice viteza a telefonului */
export const ease = (dt: number, ms: number): number => 1 - Math.exp(-dt / ms);

/* podeaua sta sub telefon: nici pe masa de langa el, nici la etajul de jos (sau in oglinda unei podele lucioase) */
const HIGHEST = 0.35, LOWEST = 2.6;
/* doua inaltimi mai apropiate de atat sunt aceeasi suprafata */
const SAME = 0.06;
/* de cate ori trebuie vazuta o suprafata, si pana unde se numara: masa privita un minut nu are voie sa intreaca podeaua */
const NEED = 4, MOST = 60, KEPT = 12;
interface Level { y: number; votes: number }
/** Podeaua, din inaltimile pe care le tot da telefonul: cea mai joasa suprafata vazuta de destule ori. Masa si canapeaua sunt mai sus;
 *  o inaltime gresita, vazuta de cateva ori, nu are voturi cat podeaua adevarata. */
export class FloorFinder {
  private levels: Level[] = [];
  private held: Level | null = null;
  /** inaltimea podelei; null = inca nu se stie */
  get floor(): number | null {
    if (this.held) return this.held.y;
    const need = Math.max(NEED, Math.max(0, ...this.levels.map((l) => l.votes)) / 8);
    return this.levels.reduce<Level | null>((low, l) => (l.votes >= need && (!low || l.y < low.y) ? l : low), null)?.y ?? null;
  }
  /** o suprafata orizontala vazuta la inaltimea `y`, cu telefonul la `phone` */
  see(y: number, phone: number): void {
    if (!(phone - y >= HIGHEST && phone - y <= LOWEST)) return;
    const level = this.levels.reduce<Level | null>((near, l) => (Math.abs(l.y - y) <= SAME && (!near || Math.abs(l.y - y) < Math.abs(near.y - y)) ? l : near), null);
    if (level) { level.votes = Math.min(MOST, level.votes + 1); level.y += (y - level.y) * Math.max(0.05, 1 / level.votes); return; }
    /* cele mai slabe pleaca, ca lista sa ramana scurta si dupa o plimbare lunga */
    if (this.levels.length >= KEPT) this.levels = this.levels.filter((l) => l.votes >= NEED || l === this.held).slice(1 - KEPT);
    this.levels.push({ y, votes: 1 });
  }
  /** dupa asezare mobila ramane pe podeaua ei (care se masoara tot mai bine), chiar daca se mai vede ceva mai jos */
  hold(on: boolean): void {
    const at = this.floor;
    this.held = on && at !== null ? this.levels.find((l) => l.y === at)! : null;
  }
}
