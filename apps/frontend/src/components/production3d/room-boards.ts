import type { production, ScenePlacement, SceneViewRoom } from '@marketplace/pricing';
import { cornerReach, JOINT_MAX } from './joints';

/* Camera intreaga in 3D — din ce e facuta: placi drepte (cutii) asezate in camera, in milimetri. Doua surse dau acelasi model:
   oferta (`fromOffer`, room-offer.ts: doar forme, culori si nume, exact ce primeste clientul) si productia (`fromProduction`,
   room-production.ts: placile adevarate, manerele si picioarele). RoomScene le deseneaza la fel. Aici nu e nimic din three. */

export type Vec3 = [number, number, number];
export type AxisDir = production.AxisDir;
export interface Box { min: Vec3; max: Vec3 }

export interface RoomLook { color: string; roughness: number; grain: boolean; glass: boolean; metal: boolean; /** oglinda: opaca, neteda, argintie */ mirror?: boolean; /** o singura bucata din mai multe cutii (soclul): fara muchii intre ele */ plain?: boolean }

/** pe rand: capatul de la inceputul lui u, cel de la sfarsitul lui u, apoi la fel pentru v */
export type Gaps = [number, number, number, number];
export interface RoomBoard {
  /** corpul cu care se misca (indicele in `cabinets`) */
  cabinet: number;
  /** cheia din `looks`: placile cu acelasi aspect se deseneaza impreuna */
  look: string;
  /** lungimea (in lungul fibrei), latimea, grosimea */
  size: Vec3;
  /** mijlocul placii in camera */
  at: Vec3;
  /** axele ei in camera; u merge in lungul fibrei si u × v = n intotdeauna (nimic nu se intoarce pe dos) */
  u: AxisDir; v: AxisDir; n: AxisDir;
  /** usa, fata de sertar sau front de electrocasnic: incotro priveste; altfel null */
  front: AxisDir | null;
  /** rosturile spre fronturile vecine din acelasi corp, in mm (0 = fara) */
  gap: Gaps;
  /** la fel, spre fronturile corpurilor alaturate: dispar cand corpurile se departeaza */
  seam: Gaps;
  /** cat se deplaseaza placa la desfacerea completa a corpului */
  away: Vec3;
  /** cat urca la desfacerea camerei (blatul) */
  lift: number;
  /** numarul de ordine al piesei si al catelea exemplar: din ele vin tonul si locul din imaginea lemnului (showroom-wood) */
  order: number;
  copy: number;
  partId?: string;
}

/** maner sau picior, in forma simpla */
export interface RoomFitting { cabinet: number; kind: 'HANDLE' | 'KNOB' | 'LEG'; size: number; at: Vec3; x: AxisDir; y: AxisDir; z: AxisDir; /** placa pe care sta (indicele in `boards`) */ board: number | null }

export type RoomFlag = 'APPROXIMATE' | 'CORNER_HAND';
export interface RoomCabinet {
  id: string;
  /** al catelea exemplar al aceluiasi corp */
  copy: number;
  no: string;
  name: string;
  /** locul lui in camera; la client lipseste (placile vin gata asezate) */
  placement: ScenePlacement | null;
  /** cutia lui in camera, cu fronturi, fara blat si fara soclu */
  box: Box;
  /** incotro ii privesc fronturile */
  facing: AxisDir;
  /** latimea, inaltimea si adancimea, in mm; null cand nu se pot spune sigur */
  size: Vec3 | null;
  flags: RoomFlag[];
}

export interface RoomModel {
  cabinets: RoomCabinet[];
  boards: RoomBoard[];
  /** ce tine de camera, nu de corpuri: blaturi, soclul neutru, electrocasnice. Se vad, dar nu se aleg */
  context: RoomBoard[];
  fittings: RoomFitting[];
  looks: Record<string, RoomLook>;
  walls: SceneViewRoom['walls'];
  bounds: Box;
}

/* ------------------------------ axe ------------------------------ */
const DIRS: readonly (readonly [AxisDir, AxisDir])[] = [['+X', '-X'], ['+Y', '-Y'], ['+Z', '-Z']];
export const axisIndex = (d: AxisDir): 0 | 1 | 2 => (d[1] === 'X' ? 0 : d[1] === 'Y' ? 1 : 2);
export const axisSign = (d: AxisDir): 1 | -1 => (d[0] === '+' ? 1 : -1);
export const axisDir = (i: number, sign: number): AxisDir => DIRS[i][sign < 0 ? 1 : 0];
/** a treia axa a unui reper drept (u × v) */
export function crossDir(u: AxisDir, v: AxisDir): AxisDir {
  const i = axisIndex(u), j = axisIndex(v), turn = (j - i + 3) % 3 === 1 ? 1 : -1;
  return axisDir(3 - i - j, axisSign(u) * axisSign(v) * turn);
}

export const boxAt = (at: Vec3, size: Vec3): Box => ({ min: [at[0] - size[0] / 2, at[1] - size[1] / 2, at[2] - size[2] / 2], max: [at[0] + size[0] / 2, at[1] + size[1] / 2, at[2] + size[2] / 2] });
export const boxSize = (b: Box): Vec3 => [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]];
export const boxCenter = (b: Box): Vec3 => [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2];
export function joinBoxes(boxes: readonly Box[]): Box {
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const b of boxes) for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], b.min[i]); max[i] = Math.max(max[i], b.max[i]); }
  return boxes.length ? { min, max } : { min: [0, 0, 0], max: [0, 0, 0] };
}
/** cutia placii, din marimile si axele ei */
export function boardBox(b: Pick<RoomBoard, 'at' | 'size' | 'u' | 'v' | 'n'>): Box {
  const size: Vec3 = [0, 0, 0];
  size[axisIndex(b.u)] = b.size[0]; size[axisIndex(b.v)] = b.size[1]; size[axisIndex(b.n)] = b.size[2];
  return boxAt(b.at, size);
}

/* ------------------------------ rosturile dintre fronturi, in toata camera ------------------------------ */
export const noGaps = (): Gaps => [0, 0, 0, 0];
/* usile glisante: cat se suprapun si cat stau una in fata celeilalte, cel mult; linia o deseneaza numai usa din fata, deci e dubla */
const PASS_MAX = 60, PASS_LINE = 6;
/** gaseste rosturile dintre fronturi: in acelasi corp (`gap`) si intre corpuri alaturate (`seam`) */
export function markJoints(boards: readonly RoomBoard[]): void {
  type Face = { board: RoomBoard; box: Box; i: 0 | 1 | 2 };
  const by: Face[][] = [[], [], []];
  for (const board of boards) if (board.front) { const i = axisIndex(board.n); by[i].push({ board, box: boardBox(board), i }); }
  const mark = (own: RoomBoard, other: RoomBoard, axis: number, up: boolean, distance: number) => {
    const along = axis === axisIndex(own.u) ? own.u : own.v, k = (along === own.u ? 0 : 2) + (up === (axisSign(along) > 0) ? 1 : 0), to = other.cabinet === own.cabinet ? own.gap : own.seam;
    to[k] = Math.max(to[k], distance, 0.2);
  };
  const meet = (a: Face, b: Face, axis: number, other: number) => {
    if (Math.min(a.box.max[other], b.box.max[other]) - Math.max(a.box.min[other], b.box.min[other]) <= 1) return;
    const [lo, hi] = a.box.min[axis] <= b.box.min[axis] ? [a, b] : [b, a], distance = hi.box.min[axis] - lo.box.max[axis];
    /* fronturile a doua corpuri asezate unul peste altul se pot calca cu 1-2 mm: rostul lor se vede tot */
    if (distance < -2 || distance > JOINT_MAX) return;
    mark(lo.board, hi.board, axis, true, distance);
    mark(hi.board, lo.board, axis, false, distance);
  };
  /* usile glisante stau una in fata celeilalte, suprapuse cu cativa milimetri sau alaturate: linia dintre ele o are marginea celei din fata */
  const pass = (a: Face, b: Face, axis: number, other: number) => {
    const [near, far] = a.board.at[a.i] * axisSign(a.board.front!) > b.board.at[b.i] * axisSign(b.board.front!) ? [a, b] : [b, a];
    if (Math.min(a.box.max[other], b.box.max[other]) - Math.max(a.box.min[other], b.box.min[other]) <= 1) return;
    const over = Math.min(a.box.max[axis], b.box.max[axis]) - Math.max(a.box.min[axis], b.box.min[axis]);
    if (over >= -JOINT_MAX && over <= PASS_MAX) mark(near.board, far.board, axis, near.box.max[axis] < far.box.max[axis], PASS_LINE);
  };
  /* in ordinea lor pe o axa, un front se compara doar cu cele care incep inainte sa se termine el: merge si la sute de corpuri */
  by.forEach((list, i) => {
    const p = i === 0 ? 1 : 0, q = i === 2 ? 1 : 2;
    list.sort((a, b) => a.box.min[p] - b.box.min[p]);
    list.forEach((a, k) => {
      for (let j = k + 1; j < list.length && list[j].box.min[p] <= a.box.max[p] + JOINT_MAX; j++) {
        const b = list[j];
        const deep = Math.abs(a.board.at[i] - b.board.at[i]), join = deep <= 10 ? meet : deep <= PASS_MAX && a.board.cabinet === b.board.cabinet && a.board.front === b.board.front ? pass : null;
        join?.(a, b, p, q);
        join?.(a, b, q, p);
      }
    });
  });
  /* usa pliata a coltului: prima foaie se prelungeste, inchisa la culoare, in spatele celeilalte (shaderul umple jumatate din rost) */
  const own = new Map<number, Face[]>();
  for (const f of by.flat()) own.set(f.board.cabinet, [...(own.get(f.board.cabinet) ?? []), f]);
  for (const list of own.values()) list.forEach((a, k) => list.slice(k + 1).forEach((b) => {
    const corner = a.i === b.i ? null : cornerReach(a.box, b.box, a.i, b.i);
    if (corner) mark(a.board, b.board, b.i, corner.up, corner.reach * 2);
  }));
}

/* ------------------------------ camera care se desface ------------------------------ */
/* cat se departeaza corpurile unele de altele la capatul glisorului */
export const SPREAD = 0.35;
/* blatul urca, ca sa se vada in corpuri */
export const WORKTOP_LIFT = 260;
type Plan = Pick<SceneViewRoom, 'walls' | 'bounds'>;
/** punctul de pe podea din care pleaca toate: coltul sau peretele camerei, ca nimic sa nu intre in zid */
export function spreadOrigin({ walls, bounds }: Plan): [number, number] {
  const from = (axis: 0 | 2, lo: (w: Plan['walls'][number]) => number, hi: (w: Plan['walls'][number]) => number): number => {
    const min = bounds.min[axis], max = bounds.max[axis], lines = walls.filter((w) => Math.abs(lo(w) - hi(w)) <= 1).map(lo);
    const low = lines.some((c) => c <= min + 1), high = lines.some((c) => c >= max - 1);
    return low && !high ? min : high && !low ? max : (min + max) / 2;
  };
  return [from(0, (w) => w.x0, (w) => w.x1), from(2, (w) => w.z0, (w) => w.z1)];
}
/** camera (peretii, golurile, podeaua) la desfacerea `t` (0…1): creste odata cu distantele dintre corpuri */
export function spreadRoom<T extends Plan & { openings?: readonly { offset: number; width: number }[] }>(room: T, t: number): T {
  if (t <= 0) return room;
  const [ox, oz] = spreadOrigin(room), k = 1 + SPREAD * t, x = (v: number) => ox + (v - ox) * k, z = (v: number) => oz + (v - oz) * k;
  return {
    ...room,
    walls: room.walls.map((w) => ({ ...w, x0: x(w.x0), z0: z(w.z0), x1: x(w.x1), z1: z(w.z1) })),
    bounds: { min: [x(room.bounds.min[0]), room.bounds.min[1], z(room.bounds.min[2])], max: [x(room.bounds.max[0]), room.bounds.max[1], z(room.bounds.max[2])] },
    ...(room.openings ? { openings: room.openings.map((o) => ({ ...o, offset: (o.offset + o.width / 2) * k - o.width / 2 })) } : {}),
  };
}

/* ------------------------------ soclul neutru ------------------------------ */
export const BASE_LOOK = 'BASE';
export const BASE: RoomLook = { color: '#b9ad9c', roughness: 0.8, grain: false, glass: false, metal: false, plain: true };
/* la 2 mm de podea: umbra de contact se masoara de la podea in sus si altfel nu l-ar vedea */
const BASE_FLOOR = 2, BASE_BACK = 60, BASE_MIN = 40, BASE_MAX = 260;
/** corpul de jos fara plinta ar pluti: sub fundul lui se pune un soclu neutru, retras 60 mm sub fronturi. Nu e o piesa */
export function neutralBase(cabinet: number, bottoms: readonly Box[], fronts: readonly { box: Box; n: number }[]): RoomBoard[] {
  return bottoms.flatMap((b, k) => {
    const top = b.min[1], lo: [number, number] = [b.min[0], b.min[2]], hi: [number, number] = [b.max[0], b.max[2]];
    if (top < BASE_MIN || top > BASE_MAX) return [];
    ([0, 2] as const).forEach((axis, i) => {
      const other = axis === 0 ? 2 : 0;
      for (const up of [false, true]) {
        const face = up ? b.max[axis] : b.min[axis];
        const near = fronts.some((f) => f.n === axis && Math.abs((up ? f.box.min[axis] : f.box.max[axis]) - face) <= 25 && Math.min(f.box.max[other], b.max[other]) - Math.max(f.box.min[other], b.min[other]) > 20);
        /* al doilea brat al coltului se prelungeste pana la soclul retras al primului */
        const meets = k > 0 && bottoms.some((o, j) => j < k && Math.abs((up ? o.min[axis] : o.max[axis]) - face) <= 1);
        const move = near ? -BASE_BACK : meets ? BASE_BACK : 0;
        if (up) hi[i] += move; else lo[i] -= move;
      }
    });
    const size: Vec3 = [hi[0] - lo[0], top - BASE_FLOOR, hi[1] - lo[1]];
    if (size[0] < 20 || size[2] < 20) return [];
    return [{ cabinet, look: BASE_LOOK, size: [size[0], size[2], size[1]], at: [(lo[0] + hi[0]) / 2, (top + BASE_FLOOR) / 2, (lo[1] + hi[1]) / 2], u: '+X', v: '-Z', n: '+Y', front: null, gap: noGaps(), seam: noGaps(), away: [0, 0, 0], lift: 0, order: 0, copy: 0 }];
  });
}

/* ------------------------------ fronturile fara corp ------------------------------ */
export interface FrontRow {
  /** cutia placilor de corp; null = randul are doar fronturi */
  shell: Box | null;
  /** la ce inaltime incepe fundul corpului: plinta si panoul care merge pana la podea sunt tot placi ale lui, deci cutia nu o spune */
  base: number | null;
  fronts: readonly { box: Box; n: number }[];
}
/** mutarea randului, vecinul dupa care s-a facut si, cand vecinul e langa el (nu in spate), locul pe care il tine: de aici soclul merge
 *  mai departe pe sub front */
export interface FrontMove { move: Vec3; seat: Box | null; by: number }
const middle = (b: Box, i: number) => (b.min[i] + b.max[i]) / 2;
/** Frontul masinii de vase sau al frigiderului e un rand separat, fara corp: asezarea il lasa pe podea, cu 18 mm mai in spate.
 *  Intr-o bucatarie montata sta in rand cu fronturile vecine, la inaltimea soclului lor. */
export function frontMoves(rows: readonly FrontRow[]): (FrontMove | null)[] {
  return rows.map((row, i) => {
    const own = row.fronts[0];
    if (row.shell || !own || own.n === 1) return null;
    const box = joinBoxes(row.fronts.map((f) => f.box)), side = own.n === 0 ? 2 : 0;
    if (Math.abs(box.min[1]) > 5) return null;
    let best: (FrontMove & { far: number }) | null = null;
    for (const [j, { shell, base, fronts }] of rows.entries()) {
      const front = fronts.find((f) => f.n === own.n);
      if (i === j || !shell || base === null || !front || base < BASE_MIN || base > BASE_MAX) continue;
      const far = Math.max(shell.min[side] - box.max[side], box.min[side] - shell.max[side]), depth = middle(front.box, own.n) - middle(own.box, own.n);
      if (far > 30 || Math.abs(depth) > 40 || (best && best.far <= far)) continue;
      const move: Vec3 = [0, base + 2 - box.min[1], 0], seat: Box = { min: [...shell.min], max: [...shell.max] };
      move[own.n] = depth;
      seat.min[1] = base;
      seat.min[side] = box.min[side] - 2;
      seat.max[side] = box.max[side] + 2;
      best = { far, move, seat: far > -5 ? seat : null, by: j };
    }
    return best && { move: best.move, seat: best.seat, by: best.by };
  });
}
