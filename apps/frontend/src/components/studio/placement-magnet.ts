import {
  openingSize,
  pieceElevation,
  placementHalfExtents,
  resolveStudioMove,
  studioFootprint,
  studioPlacementReason,
  studioRoomPosition,
  studioVerticalOverlap,
  type Piece3dKind,
  type PieceConfig3d,
  type StudioCollisionReason,
  type StudioFootprint,
  type StudioOpening,
  type StudioRoom,
  type StudioRotation,
  type StudioWall,
} from '@marketplace/shared';
import { rotateLocal } from './drag-plane';

// Magnetul Studioului: mobila se aseaza singura cu spatele la perete si cu muchiile lipite de vecini.
// Functii pure. Regulile de coliziune raman cele din shared si au ultimul cuvant (resolveDrag).

export type Spot = { x: number; z: number; rotation: StudioRotation };
export type PlanRect = { left: number; right: number; back: number; front: number };
export interface SnapGuide {
  from: { x: number; z: number };
  to: { x: number; z: number };
}
export interface MagnetTarget extends Spot {
  wall: StudioWall | null;
  guides: SnapGuide[];
}

type SizedConfig = Pick<PieceConfig3d, 'widthM' | 'heightM' | 'depthM' | 'mountingHeightM'>;

// cu spatele la perete, fata priveste in camera
export const BACK_TO_WALL: Record<StudioWall, StudioRotation> = { N: 0, W: 90, S: 180, E: 270 };
const WALLS: readonly StudioWall[] = ['N', 'W', 'E', 'S'];

// de la ce distanta prinde peretele, cat il mai tine si cand cedeaza altui perete
const WALL_REACH = 0.22;
const WALL_RELEASE = 0.12;
const WALL_SWITCH = 0.3;
// muchiile vecinilor
export const EDGE_SNAP = 0.06;
const EDGE_NEIGHBOUR = 1;
const EPS = 1e-6;

const grid = (v: number) => Math.round(v * 100) / 100;
const FREE_KINDS: ReadonlySet<Piece3dKind> = new Set<Piece3dKind>(['TABLE', 'ARMCHAIR', 'OTTOMAN']);

// MOUNTED = prinsa pe perete (nu poate pluti in mijlocul camerei), BACKED = sta cu spatele la perete, FREE = oriunde
export function wallHabit(kind: Piece3dKind, config: SizedConfig): 'MOUNTED' | 'BACKED' | 'FREE' {
  if (pieceElevation(config) > 0) return 'MOUNTED';
  return FREE_KINDS.has(kind) ? 'FREE' : 'BACKED';
}

const alongX = (wall: StudioWall) => wall === 'N' || wall === 'S';
const wallSpan = (room: StudioRoom, wall: StudioWall) => (alongX(wall) ? room.widthM : room.depthM);

// distanta dintre spatele piesei (asezata cu spatele la peretele acela) si perete
export function backGap(room: StudioRoom, config: SizedConfig, wall: StudioWall, at: { x: number; z: number }): number {
  const half = config.depthM / 2;
  if (wall === 'N') return at.z - half + room.depthM / 2;
  if (wall === 'S') return room.depthM / 2 - at.z - half;
  if (wall === 'W') return at.x - half + room.widthM / 2;
  return room.widthM / 2 - at.x - half;
}

// peretele de care piesa e deja lipita cu spatele
export function wallBehind(room: StudioRoom, config: SizedConfig, spot: Spot): StudioWall | null {
  return WALLS.find((wall) => BACK_TO_WALL[wall] === spot.rotation && Math.abs(backGap(room, config, wall, spot)) <= 0.02) ?? null;
}

function atWall(room: StudioRoom, config: SizedConfig, wall: StudioWall, along: number): Spot {
  const half = config.depthM / 2;
  const limit = Math.max(0, wallSpan(room, wall) / 2 - config.widthM / 2);
  const a = Math.min(limit, Math.max(-limit, along));
  const rotation = BACK_TO_WALL[wall];
  if (wall === 'N') return { x: a, z: -room.depthM / 2 + half, rotation };
  if (wall === 'S') return { x: a, z: room.depthM / 2 - half, rotation };
  if (wall === 'W') return { x: -room.widthM / 2 + half, z: a, rotation };
  return { x: room.widthM / 2 - half, z: a, rotation };
}

const fitsWall = (room: StudioRoom, config: SizedConfig, wall: StudioWall) =>
  studioRoomPosition(room, config, BACK_TO_WALL[wall], { x: 0, z: 0 }) !== null;

interface Candidate { value: number; rank: number; guide?: SnapGuide }

// Muchii si axe apropiate pe o axa: lipire de perete sau de vecin, muchii aliniate, centre aliniate.
function snapAxis(
  axis: 'x' | 'z',
  spot: { x: number; z: number },
  half: { hx: number; hz: number },
  self: StudioFootprint,
  room: StudioRoom,
  obstacles: readonly StudioFootprint[],
  centres: readonly { value: number; guide?: SnapGuide }[],
): Candidate | null {
  const other = axis === 'x' ? 'z' : 'x';
  const h = axis === 'x' ? half.hx : half.hz;
  const ho = axis === 'x' ? half.hz : half.hx;
  const span = (axis === 'x' ? room.widthM : room.depthM) / 2;
  const list: Candidate[] = [
    { value: -span + h, rank: 0 },
    { value: span - h, rank: 0 },
    ...centres.map((c) => ({ ...c, rank: 2 })),
  ];
  const point = (along: number, across: number) => (axis === 'x' ? { x: along, z: across } : { x: across, z: along });
  for (const o of obstacles) {
    const oh = axis === 'x' ? o.hx : o.hz;
    const oho = axis === 'x' ? o.hz : o.hx;
    const across = Math.abs(o[other] - spot[other]) - oho - ho;
    if (across > EDGE_NEIGHBOUR) continue;
    const lo = Math.min(o[other] - oho, spot[other] - ho);
    const hi = Math.max(o[other] + oho, spot[other] + ho);
    const line = (at: number): SnapGuide => ({ from: point(at, lo), to: point(at, hi) });
    if (across < 0.05 && studioVerticalOverlap(self, o)) {
      list.push({ value: o[axis] - oh - h, rank: 0, guide: line(o[axis] - oh) }, { value: o[axis] + oh + h, rank: 0, guide: line(o[axis] + oh) });
    }
    list.push(
      { value: o[axis] - oh + h, rank: 1, guide: line(o[axis] - oh) },
      { value: o[axis] + oh - h, rank: 1, guide: line(o[axis] + oh) },
      { value: o[axis], rank: 2, guide: line(o[axis]) },
    );
  }
  let best: Candidate | null = null;
  let bestCost = Infinity;
  for (const c of list) {
    const distance = Math.abs(c.value - spot[axis]);
    if (distance > EDGE_SNAP + EPS || Math.abs(c.value) > span - h + EPS) continue;
    const cost = distance + c.rank * 0.008;
    if (cost < bestCost) { best = c; bestCost = cost; }
  }
  return best;
}

export interface MagnetInput {
  room: StudioRoom;
  kind: Piece3dKind;
  config: SizedConfig;
  // punctul de sub deget, in planul apucat
  pointer: { x: number; z: number };
  // punctul apucat, in coordonatele piesei
  grab: { x: number; z: number };
  rotation: StudioRotation;
  // peretele de care e lipita acum
  wall: StudioWall | null;
  obstacles: readonly StudioFootprint[];
  openings: readonly StudioOpening[];
  enabled: boolean;
  // unde taie cursorul planul vertical paralel cu peretele, la distanta data de el (coordonata de-a lungul peretelui)
  alongWall?: (wall: StudioWall, fromWall: number) => number | null;
}

export function magnetTarget({ room, kind, config, pointer, grab, rotation, wall, obstacles, openings, enabled, alongWall }: MagnetInput): MagnetTarget {
  const centreFor = (r: StudioRotation) => {
    const g = rotateLocal(grab.x, grab.z, r);
    return { x: pointer.x - g.x, z: pointer.z - g.z };
  };
  const plain = centreFor(rotation);
  const free: MagnetTarget = { x: grid(plain.x), z: grid(plain.z), rotation, wall: null, guides: [] };
  if (!enabled) return free;

  const habit = wallHabit(kind, config);
  let chosen: StudioWall | null = null;
  if (habit !== 'FREE') {
    const reach = habit === 'MOUNTED' ? Infinity : WALL_REACH;
    // dincolo de perete = la perete: un perete depasit cu mult nu e „mai aproape” decat cel de care e lipita piesa
    const gaps = WALLS.filter((w) => fitsWall(room, config, w)).map((w) => {
      const raw = backGap(room, config, w, centreFor(BACK_TO_WALL[w]));
      return { w, raw, gap: Math.max(0, raw) };
    });
    const current = gaps.find((g) => g.w === wall);
    const best = gaps.reduce<(typeof gaps)[number] | null>((a, b) => (!a || b.gap < a.gap || (b.gap === a.gap && b.raw < a.raw) ? b : a), null);
    const margin = habit === 'MOUNTED' ? WALL_SWITCH / 2 : WALL_SWITCH;
    if (current && current.gap <= reach + WALL_RELEASE && !(best && best.gap < current.gap - margin)) chosen = current.w;
    else if (best && best.gap <= reach) chosen = best.w;
  }

  if (chosen) {
    const r = BACK_TO_WALL[chosen];
    const centre = centreFor(r);
    const axis = alongX(chosen) ? 'x' : 'z';
    let along = centre[axis];
    if (alongWall && backGap(room, config, chosen, centre) < 0) {
      // cursorul e peste perete: piesa urmeaza degetul de-a lungul peretelui, nu proiectia lui pe orizontala
      const g = rotateLocal(grab.x, grab.z, r);
      const inward = chosen === 'N' ? g.z : chosen === 'S' ? -g.z : chosen === 'W' ? g.x : -g.x;
      const on = alongWall(chosen, config.depthM / 2 + inward);
      if (on !== null) along = on - g[axis];
    }
    const spot = atWall(room, config, chosen, grid(along));
    const half = placementHalfExtents(config, r);
    const depthLine = (at: number): SnapGuide => alongX(chosen!)
      ? { from: { x: at, z: spot.z - half.hz }, to: { x: at, z: spot.z + half.hz } }
      : { from: { x: spot.x - half.hx, z: at }, to: { x: spot.x + half.hx, z: at } };
    const centres = [
      { value: 0, guide: depthLine(0) },
      ...openings.filter((o) => o.wall === chosen && o.kind !== 'OUTLET').map((o) => ({ value: o.offset, guide: depthLine(o.offset) })),
    ];
    const snap = snapAxis(axis, spot, half, studioFootprint(config, spot), room, obstacles, centres);
    if (snap) spot[axis] = snap.value;
    return { ...spot, wall: chosen, guides: snap?.guide ? [snap.guide] : [] };
  }

  const inside = studioRoomPosition(room, config, rotation, free) ?? free;
  const spot = { x: inside.x, z: inside.z, rotation };
  const half = placementHalfExtents(config, rotation);
  const self = studioFootprint(config, spot);
  const sx = snapAxis('x', spot, half, self, room, obstacles, []);
  const sz = snapAxis('z', spot, half, self, room, obstacles, []);
  if (sx) spot.x = sx.value;
  if (sz) spot.z = sz.value;
  return { ...spot, wall: null, guides: [sx?.guide, sz?.guide].filter((g): g is SnapGuide => g !== undefined) };
}

// Cel mai apropiat loc liber de-a lungul peretelui, cand tinta e ocupata.
function nearestAtWall(room: StudioRoom, config: SizedConfig, wall: StudioWall, along: number, obstacles: readonly StudioFootprint[]): Spot | null {
  const axis = alongX(wall) ? 'x' : 'z';
  const half = config.widthM / 2;
  const values = [along, ...obstacles.flatMap((o) => {
    const oh = axis === 'x' ? o.hx : o.hz;
    return [o[axis] - oh - half, o[axis] + oh + half];
  })].sort((a, b) => Math.abs(a - along) - Math.abs(b - along));
  for (const value of values) {
    const spot = atWall(room, config, wall, value);
    if (Math.abs(spot[axis] - value) > EPS && value !== along) continue;
    if (!studioPlacementReason(room, config, spot, obstacles)) return spot;
  }
  return null;
}

export interface DragStep extends MagnetTarget {
  reason: StudioCollisionReason | null;
}

// Magnet + coliziuni. Aceeasi rotatie = mutare continua (alunecare pe obstacole, fara treceri prin ele);
// rotatie schimbata de magnet = pozitie noua, acceptata doar daca e libera.
export function resolveDrag(input: MagnetInput & { from: Spot }): DragStep {
  const { room, config, from, obstacles } = input;
  const target = magnetTarget(input);
  if (target.rotation !== from.rotation) {
    if (!studioPlacementReason(room, config, target, obstacles)) return { ...target, reason: null };
    const axis = target.wall && alongX(target.wall) ? 'x' : 'z';
    const near = target.wall ? nearestAtWall(room, config, target.wall, target[axis], obstacles) : null;
    if (near && Math.abs(near[axis] - target[axis]) <= 0.6) return { ...near, wall: target.wall, guides: [], reason: null };
    const straight = magnetTarget({ ...input, rotation: from.rotation, enabled: false });
    const moved = resolveStudioMove(room, config, from.rotation, from, straight, obstacles);
    return { ...moved.position, rotation: from.rotation, wall: wallBehind(room, config, { ...moved.position, rotation: from.rotation }), guides: [], reason: moved.reason };
  }
  const moved = resolveStudioMove(room, config, from.rotation, from, target, obstacles);
  const reached = Math.abs(moved.position.x - target.x) + Math.abs(moved.position.z - target.z) < 1e-4;
  return { ...moved.position, rotation: from.rotation, wall: target.wall, guides: reached ? target.guides : [], reason: moved.reason };
}

// Umbra unei piese noi trase din biblioteca: magnetul, plus cel mai apropiat loc liber de langa vecini.
// Cu `reason` = nu incape acolo (se arata cu rosu si nu se aseaza).
export function ghostTarget(input: MagnetInput): DragStep {
  const { room, config, obstacles } = input;
  const target = magnetTarget(input);
  const reason = studioPlacementReason(room, config, target, obstacles);
  if (!reason || !target.wall) return { ...target, reason };
  const axis = alongX(target.wall) ? 'x' : 'z';
  const near = nearestAtWall(room, config, target.wall, target[axis], obstacles);
  if (near && Math.abs(near[axis] - target[axis]) <= 0.6) return { ...near, wall: target.wall, guides: [], reason: null };
  return { ...target, guides: [], reason };
}

// --- Primul loc pentru o piesa noua ---------------------------------------------------------------

const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.min(a1, b1) - Math.max(a0, b0);

// zona din fata unei usi care trebuie sa ramana libera (nu stim in ce parte se deschide)
export function doorZone(room: StudioRoom, o: StudioOpening, reach = 0.8): PlanRect {
  const { w } = openingSize(o);
  const a = o.offset - w / 2, b = o.offset + w / 2;
  if (o.wall === 'N') return { left: a, right: b, back: -room.depthM / 2, front: -room.depthM / 2 + reach };
  if (o.wall === 'S') return { left: a, right: b, back: room.depthM / 2 - reach, front: room.depthM / 2 };
  if (o.wall === 'W') return { left: -room.widthM / 2, right: -room.widthM / 2 + reach, back: a, front: b };
  return { left: room.widthM / 2 - reach, right: room.widthM / 2, back: a, front: b };
}

export const rectOf = (f: StudioFootprint): PlanRect => ({ left: f.x - f.hx, right: f.x + f.hx, back: f.z - f.hz, front: f.z + f.hz });
export const rectOverlap = (a: PlanRect, b: PlanRect): number => {
  const w = overlap(a.left, a.right, b.left, b.right), d = overlap(a.back, a.front, b.back, b.front);
  return w > 0 && d > 0 ? w * d : 0;
};

// zona din fata unei piese asezate, unde se deschid usile si sertarele ei
export function frontZone(config: SizedConfig, spot: Spot, reach = 0.5): PlanRect {
  const { hx, hz } = placementHalfExtents(config, spot.rotation);
  const { x, z } = spot;
  if (spot.rotation === 0) return { left: x - hx, right: x + hx, back: z + hz, front: z + hz + reach };
  if (spot.rotation === 180) return { left: x - hx, right: x + hx, back: z - hz - reach, front: z - hz };
  if (spot.rotation === 90) return { left: x + hx, right: x + hx + reach, back: z - hz, front: z + hz };
  return { left: x - hx - reach, right: x - hx, back: z - hz, front: z + hz };
}

/** locul copiei: lipita de original, pe acelasi perete, la dreapta sau la stanga lui, unde nu sta in dreptul unei usi. null = niciunul */
export function besideSpot({ room, openings }: { room: StudioRoom; openings: readonly StudioOpening[] }, config: SizedConfig, from: Spot, obstacles: readonly StudioFootprint[]): Spot | null {
  const { hx, hz } = placementHalfExtents(config, from.rotation), turned = from.rotation % 180 !== 0;
  // dreapta celui care priveste fata piesei
  const right = from.rotation === 0 || from.rotation === 270 ? 1 : -1;
  const doors = openings.filter((o) => o.kind === 'DOOR' || o.kind === 'DOOR_DOUBLE').map((o) => doorZone(room, o));
  return [right, -right]
    .map((side): Spot => ({ x: from.x + (turned ? 0 : side * 2 * hx), z: from.z + (turned ? side * 2 * hz : 0), rotation: from.rotation }))
    .find((spot) => !studioPlacementReason(room, config, spot, obstacles) && !doors.some((zone) => rectOverlap(rectOf(studioFootprint(config, spot)), zone) > 1e-4)) ?? null;
}

export function findWallSpot({ room, kind, config, obstacles, openings, keepFree = [] }: {
  room: StudioRoom;
  kind: Piece3dKind;
  config: SizedConfig;
  obstacles: readonly StudioFootprint[];
  openings: readonly StudioOpening[];
  // zonele din fata pieselor deja asezate (usi si sertare care se deschid)
  keepFree?: readonly PlanRect[];
}): Spot | null {
  if (wallHabit(kind, config) === 'FREE') return null;
  const yMin = pieceElevation(config), yMax = yMin + config.heightM;
  let best: Spot | null = null;
  let bestCost = Infinity;
  WALLS.forEach((wall, order) => {
    if (!fitsWall(room, config, wall)) return;
    const axis = alongX(wall) ? 'x' : 'z';
    const half = config.widthM / 2;
    const limit = wallSpan(room, wall) / 2 - half;
    const own = openings.filter((o) => o.wall === wall);
    const values = [0, -limit, limit,
      ...own.flatMap((o) => { const w = openingSize(o).w; return [o.offset, o.offset - w / 2 - half - 0.06, o.offset + w / 2 + half + 0.06]; }),
      ...obstacles.flatMap((o) => { const oh = axis === 'x' ? o.hx : o.hz; return [o[axis] - oh - half, o[axis] + oh + half]; })];
    for (const value of values) {
      if (Math.abs(value) > limit + EPS) continue;
      const spot = atWall(room, config, wall, value);
      if (studioPlacementReason(room, config, spot, obstacles)) continue;
      const footprint = studioFootprint(config, spot);
      const rect = rectOf(footprint);
      let cost = order * 0.55 + Math.abs(value) * 0.3;
      for (const o of openings) {
        const size = openingSize(o);
        if (o.kind === 'DOOR' || o.kind === 'DOOR_DOUBLE') {
          if (yMin < size.h && rectOverlap(rect, doorZone(room, o)) > 1e-4) cost += 40;
        } else if (o.wall === wall) {
          const covered = overlap(value - half, value + half, o.offset - size.w / 2, o.offset + size.w / 2);
          if (covered > 0.03 && yMax > size.sill + 0.02 && yMin < size.sill + size.h) cost += o.kind === 'OUTLET' ? 0.4 : 4 + 4 * covered;
        }
      }
      for (const zone of keepFree) if (rectOverlap(rect, zone) > 1e-3) cost += 2;
      if (cost < bestCost - EPS) { best = spot; bestCost = cost; }
    }
  });
  return best;
}
