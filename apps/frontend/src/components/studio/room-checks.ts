import {
  buildDrawerAssembly,
  buildPanels,
  openingSize,
  pieceElevation,
  studioFootprint,
  type Panel3d,
  type StudioFootprint,
  type StudioOpening,
  type StudioPiece,
  type StudioPlacement,
  type StudioRoom,
  type StudioScene,
} from '@marketplace/shared';
import { rotateLocal } from './drag-plane';
import { doorZone, frontZone, rectOf, rectOverlap, wallHabit, type PlanRect } from './placement-magnet';

// Verificarile camerei: sfaturi, niciodata blocaje. Functii pure, calculate dupa ce s-a terminat o mutare.

export type RoomCheckKind = 'DOOR_BLOCKED' | 'WINDOW_COVERED' | 'OUTLET_COVERED' | 'LEAF_BLOCKED' | 'DRAWER_BLOCKED' | 'NARROW_PASSAGE';
export interface RoomCheck {
  id: string;
  kind: RoomCheckKind;
  // piesa la care se refera (marcaj + selectie din lista)
  placementId?: string;
  // cu ce se loveste usa sau sertarul; lipsa = peretele
  otherId?: string;
  // unde se pune semnul, in camera
  at: { x: number; y: number; z: number };
  // latimea trecerii, in cm
  cm?: number;
}

const PASSAGE_M = 0.6;
const DOOR_CLEAR_M = 0.7;
// usa unui corp se considera ca „se deschide” daca ajunge macar aici
const LEAF_MIN_DEG = 75;

interface Item { placement: StudioPlacement; piece: StudioPiece; footprint: StudioFootprint; rect: PlanRect; top: number }

const overlap1 = (a0: number, a1: number, b0: number, b1: number) => Math.min(a1, b1) - Math.max(a0, b0);

function openingChecks(room: StudioRoom, items: readonly Item[], openings: readonly StudioOpening[]): RoomCheck[] {
  const checks: RoomCheck[] = [];
  for (const o of openings) {
    const { w, h, sill } = openingSize(o);
    const horizontal = o.wall === 'N' || o.wall === 'S';
    for (const { placement, piece, rect, footprint, top } of items) {
      const yMin = footprint.yMin ?? 0;
      const at = { x: placement.x, y: top + 0.12, z: placement.z };
      if (o.kind === 'DOOR' || o.kind === 'DOOR_DOUBLE') {
        // corpul de deasupra usii nu incurca
        if (yMin < h - 0.05 && rectOverlap(rect, doorZone(room, o, DOOR_CLEAR_M)) > 0.01) checks.push({ id: `door:${o.id}:${placement.id}`, kind: 'DOOR_BLOCKED', placementId: placement.id, at });
        continue;
      }
      const gap = o.wall === 'N' ? rect.back + room.depthM / 2 : o.wall === 'S' ? room.depthM / 2 - rect.front : o.wall === 'W' ? rect.left + room.widthM / 2 : room.widthM / 2 - rect.right;
      const from = horizontal ? rect.left : rect.back, to = horizontal ? rect.right : rect.front;
      if (o.kind === 'OUTLET') {
        const middle = sill + h / 2;
        if (gap < 0.12 && from < o.offset && to > o.offset && yMin < middle && top > middle && wallHabit(piece.kind, piece.config) !== 'FREE')
          checks.push({ id: `outlet:${o.id}:${placement.id}`, kind: 'OUTLET_COVERED', placementId: placement.id, at });
      } else if (gap < 0.4 && overlap1(from, to, o.offset - w / 2, o.offset + w / 2) > 0.12 && overlap1(yMin, top, sill, sill + h) > 0.12
        && !checks.some((c) => c.kind === 'WINDOW_COVERED' && c.placementId === placement.id)) {
        checks.push({ id: `window:${o.id}:${placement.id}`, kind: 'WINDOW_COVERED', placementId: placement.id, at });
      }
    }
  }
  return checks;
}

// Ce se afla in punctul dat, intre doua inaltimi: null = liber, 'WALL' = in afara camerei, altfel piesa.
function hitAt(room: StudioRoom, items: readonly Item[], self: string, x: number, z: number, y0: number, y1: number): Item | 'WALL' | null {
  if (Math.abs(x) > room.widthM / 2 + 1e-6 || Math.abs(z) > room.depthM / 2 + 1e-6) return 'WALL';
  for (const item of items) {
    if (item.placement.id === self) continue;
    const { rect, footprint: f, top } = item;
    if (x > rect.left + 0.005 && x < rect.right - 0.005 && z > rect.back + 0.005 && z < rect.front - 0.005 && overlap1(y0, y1, f.yMin ?? 0, top) > 0.02) return item;
  }
  return null;
}

function frontChecks(room: StudioRoom, items: readonly Item[]): RoomCheck[] {
  const checks: RoomCheck[] = [];
  for (const { placement, piece } of items) {
    const base = pieceElevation(piece.config);
    const fronts: Panel3d[] = buildPanels(piece.config, piece.kind).filter((p) => p.role === 'DOOR_FRONT' || p.role === 'DRAWER_FRONT');
    const world = (x: number, z: number) => {
      const p = rotateLocal(x, z, placement.rotation);
      return { x: placement.x + p.x, z: placement.z + p.z };
    };
    // o singura avertizare pe fel, la primul front care se loveste
    const seen = new Set<RoomCheckKind>();
    for (const f of fronts) {
      const kind: RoomCheckKind = f.role === 'DOOR_FRONT' ? 'LEAF_BLOCKED' : 'DRAWER_BLOCKED';
      if (seen.has(kind)) continue;
      const y0 = base + f.y - f.h / 2, y1 = base + f.y + f.h / 2, face = f.z + f.d / 2;
      let hit: Item | 'WALL' | null = null;
      if (f.role === 'DOOR_FRONT') {
        const sign = f.hinge === 'R' ? 1 : -1, pivot = f.x + (sign * f.w) / 2;
        for (let deg = 15; deg <= LEAF_MIN_DEG && !hit; deg += 10) for (const r of [0.55, 0.8, 1]) {
          const a = (deg * Math.PI) / 180;
          const p = world(pivot - sign * f.w * r * Math.cos(a), face + f.w * r * Math.sin(a));
          hit = hitAt(room, items, placement.id, p.x, p.z, y0, y1);
          if (hit) break;
        }
      } else {
        // sertarul e folositor daca iese macar trei sferturi din cursa
        const travel = buildDrawerAssembly(f, piece.config.depthM).travel * 0.75;
        for (const share of [0.35, 0.7, 1]) for (const side of [-0.48, 0, 0.48]) {
          if (hit) break;
          const p = world(f.x + f.w * side, face + travel * share);
          hit = hitAt(room, items, placement.id, p.x, p.z, y0, y1);
        }
      }
      if (!hit) continue;
      seen.add(kind);
      const at = world(f.x, face + 0.1);
      checks.push({ id: `${kind}:${placement.id}`, kind, placementId: placement.id, ...(hit === 'WALL' ? {} : { otherId: hit.placement.id }), at: { ...at, y: Math.min(base + piece.config.heightM, y1) + 0.12 } });
    }
  }
  return checks;
}

const CELL = 0.05;

// Trecerile sub 60 cm care despart locuri unde omul chiar trebuie sa ajunga (usi si fetele mobilei).
// Harta de distante pe o grila de 5 cm; zonele largi se unesc in ordinea descrescatoare a spatiului liber,
// iar locul unde se unesc doua zone e gatul dintre ele. Latimea se masoara exact, nu pe grila.
function passageChecks(room: StudioRoom, items: readonly Item[], openings: readonly StudioOpening[]): RoomCheck[] {
  const solid = items.filter((i) => (i.footprint.yMin ?? 0) < 1.9).map((i) => ({ rect: i.rect, id: i.placement.id }));
  if (!solid.length) return [];
  const hw = room.widthM / 2, hd = room.depthM / 2;
  const nx = Math.floor(room.widthM / CELL), nz = Math.floor(room.depthM / CELL);
  const ox = -hw + (room.widthM - (nx - 1) * CELL) / 2, oz = -hd + (room.depthM - (nz - 1) * CELL) / 2;
  const cx = (i: number) => ox + (i % nx) * CELL, cz = (i: number) => oz + Math.floor(i / nx) * CELL;
  const toRect = (r: PlanRect, x: number, z: number) => ({ dx: Math.max(r.left - x, 0, x - r.right), dz: Math.max(r.back - z, 0, z - r.front) });
  const total = nx * nz;
  const clear = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    const x = cx(i), z = cz(i);
    let d = Math.min(hw - Math.abs(x), hd - Math.abs(z));
    for (const { rect } of solid) {
      const { dx, dz } = toRect(rect, x, z);
      d = Math.min(d, dx === 0 && dz === 0 ? 0 : Math.hypot(dx, dz));
    }
    clear[i] = d;
  }
  // locurile importante: in fata usilor si in fata pieselor (nu in fata corpurilor suspendate)
  const wanted: PlanRect[] = [
    ...openings.filter((o) => o.kind === 'DOOR' || o.kind === 'DOOR_DOUBLE').map((o) => doorZone(room, o, 0.6)),
    ...items.filter((i) => wallHabit(i.piece.kind, i.piece.config) === 'BACKED').map((i) => frontZone(i.piece.config, i.placement)),
  ];
  const order = Array.from({ length: total }, (_, i) => i).filter((i) => clear[i] > 0.1).sort((a, b) => clear[b] - clear[a]);
  const parent = new Int32Array(total).fill(-1);
  const useful = new Uint8Array(total);
  const find = (i: number): number => { let r = i; while (parent[r] !== r) r = parent[r]; while (parent[i] !== r) { const next = parent[i]; parent[i] = r; i = next; } return r; };
  // latimea exacta a trecerii = distanta dintre cele doua obstacole care o strang (nu distanta masurata pe grila)
  type Side = { d: number; dx: number; dz: number; rect: PlanRect };
  const FAR = 100;
  const walls: PlanRect[] = [
    { left: -hw - 1, right: -hw, back: -FAR, front: FAR }, { left: hw, right: hw + 1, back: -FAR, front: FAR },
    { left: -FAR, right: FAR, back: -hd - 1, front: -hd }, { left: -FAR, right: FAR, back: hd, front: hd + 1 },
  ];
  const shapes = [...walls, ...solid.map((s) => s.rect)];
  const neck = (i: number) => {
    const x = cx(i), z = cz(i);
    const sides: Side[] = shapes.map((rect) => {
      const dx = Math.min(Math.max(x, rect.left), rect.right) - x, dz = Math.min(Math.max(z, rect.back), rect.front) - z;
      return { rect, dx, dz, d: Math.hypot(dx, dz) };
    }).filter((s) => s.d > 1e-6).sort((a, b) => a.d - b.d);
    const near = sides[0];
    const far = sides.find((s) => (s.dx * near.dx + s.dz * near.dz) / (s.d * near.d) < -0.5);
    if (!far) return Infinity;
    const a = near.rect, b = far.rect;
    return Math.hypot(Math.max(a.left - b.right, b.left - a.right, 0), Math.max(a.back - b.front, b.back - a.front, 0));
  };
  const checks: RoomCheck[] = [];
  for (const i of order) {
    parent[i] = i;
    const x = cx(i), z = cz(i);
    const inside = clear[i] >= PASSAGE_M / 2 - CELL / 2 && wanted.some((r) => x >= r.left && x <= r.right && z >= r.back && z <= r.front);
    if (inside) useful[i] = 1;
    const col = i % nx;
    for (const j of [col > 0 ? i - 1 : -1, col < nx - 1 ? i + 1 : -1, i - nx, i + nx]) {
      if (j < 0 || j >= total || parent[j] < 0) continue;
      const a = find(i), b = find(j);
      if (a === b) continue;
      if (useful[a] && useful[b]) {
        const w = neck(i);
        if (w > 0.05 && w < PASSAGE_M - 0.005 && !checks.some((c) => Math.hypot(c.at.x - x, c.at.z - z) < 0.6))
          checks.push({ id: `passage:${Math.round(x * 10)}:${Math.round(z * 10)}`, kind: 'NARROW_PASSAGE', at: { x, y: 0.12, z }, cm: Math.round(w * 100) });
      }
      parent[b] = a;
      if (useful[b]) useful[a] = 1;
    }
  }
  return checks;
}

export function roomChecks(scene: Pick<StudioScene, 'room' | 'placements' | 'openings'>, pieces: Record<string, StudioPiece>): RoomCheck[] {
  const items: Item[] = scene.placements.flatMap((placement) => {
    const piece = pieces[placement.pieceId];
    if (!piece) return [];
    const footprint = studioFootprint(piece.config, placement);
    return [{ placement, piece, footprint, rect: rectOf(footprint), top: pieceElevation(piece.config) + piece.config.heightM }];
  });
  return [...openingChecks(scene.room, items, scene.openings), ...frontChecks(scene.room, items), ...passageChecks(scene.room, items, scene.openings)];
}

