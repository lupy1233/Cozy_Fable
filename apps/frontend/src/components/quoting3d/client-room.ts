import type { SceneViewRoom } from '@marketplace/pricing';
import type { StudioOpening } from '@marketplace/shared';
import { FLOOR_T, sunDirection, WALL_T, type WallSpec } from '@/components/studio/room-specs';

/* Camera desenata de client in Studio 3D (are culori sau goluri), asezata pentru desen: peretii cu grosime in afara camerei,
   golurile in coordonatele peretelui lor. Fara React; geometria zidului, tocul si foaia sunt cele din Studio. */

const M = 0.001; // mm → m
type Side = 1 | -1;

export const isClientRoom = (room: Pick<SceneViewRoom, 'openings' | 'colors'>): boolean => Boolean(room.colors || room.openings?.length);

export interface ClientWall { spec: WallSpec; heightM: number; openings: StudioOpening[] }

export function clientWalls(room: Pick<SceneViewRoom, 'walls' | 'openings'>): ClientWall[] {
  const xs = room.walls.flatMap((w) => [w.x0, w.x1]), zs = room.walls.flatMap((w) => [w.z0, w.z1]);
  const midX = (Math.min(...xs) + Math.max(...xs)) / 2, midZ = (Math.min(...zs) + Math.max(...zs)) / 2;
  const meets = (x: number, z: number, own: number) =>
    room.walls.some((w, i) => i !== own && (Math.hypot(w.x0 - x, w.z0 - z) < 2 || Math.hypot(w.x1 - x, w.z1 - z) < 2));
  return room.walls.flatMap((w, index): ClientWall[] => {
    const len = Math.hypot(w.x1 - w.x0, w.z1 - w.z0);
    if (len < 1) return [];
    const ux = (w.x1 - w.x0) / len, uz = (w.z1 - w.z0) / len;
    const mx = (w.x0 + w.x1) / 2, mz = (w.z0 + w.z1) / 2;
    // spre interior; axa locala X merge de la inceputul peretelui spre capat doar cand interiorul e in stanga lui (sign = 1)
    const sign: Side = -uz * (midX - mx) + ux * (midZ - mz) >= 0 ? 1 : -1;
    const inX = -uz * sign, inZ = ux * sign;
    // peretii de-a lungul lui X acopera si colturile
    const corners = Math.abs(ux) > Math.abs(uz) && meets(w.x0, w.z0, index) && meets(w.x1, w.z1, index);
    const own = (room.openings ?? []).filter((o) => o.w === index);
    return [{
      heightM: w.height * M,
      spec: {
        wall: 'N',
        pos: [mx * M - (inX * WALL_T) / 2, 0, mz * M - (inZ * WALL_T) / 2],
        rotY: Math.atan2(inX, inZ),
        renderLen: len * M + (corners ? 2 * WALL_T : 0),
        innerLen: len * M,
        sign, nx: -inX, nz: -inZ,
      },
      openings: own.map((o, i) => ({
        id: `${index}-${i}`, wall: 'N', kind: o.kind,
        offset: (o.offset + o.width / 2 - len / 2) * M, w: o.width * M, h: o.height * M, sill: o.sill * M,
      })),
    }];
  });
}

/** incotro merge lumina ferestrelor desenate de client, exact ca petele de soare din Studio; null = fara ferestre */
export function clientSun(room: Pick<SceneViewRoom, 'walls' | 'openings'>): { x: number; z: number } | null {
  if (!room.openings?.length) return null;
  return sunDirection(clientWalls(room).flatMap(({ spec, openings }) => {
    const wall = Math.abs(spec.nx) > Math.abs(spec.nz) ? (spec.nx > 0 ? 'E' as const : 'W' as const) : spec.nz > 0 ? 'S' as const : 'N' as const;
    return openings.map((o) => ({ ...o, wall }));
  }));
}

/** Locul privitorului pe directia data, atat de aproape cat toata camera incape in cadru (metri; `fov` pe verticala, grade). */
export function fitPosition(bounds: SceneViewRoom['bounds'], target: readonly [number, number, number], direction: readonly [number, number, number], aspect: number, fov = 35): [number, number, number] {
  const n = Math.hypot(...direction) || 1;
  const v = direction.map((c) => c / n);
  // dreapta si susul imaginii (axa verticala a lumii in sus)
  const flat = Math.hypot(v[0], v[2]);
  const right = flat < 1e-6 ? [1, 0, 0] : [v[2] / flat, 0, -v[0] / flat];
  const up = [v[1] * right[2] - v[2] * right[1], v[2] * right[0] - v[0] * right[2], v[0] * right[1] - v[1] * right[0]];
  const ty = Math.tan((fov * Math.PI) / 360) * 0.94, tx = ty * Math.max(0.2, aspect);
  let distance = 0.6;
  // cu grosimea peretilor si a podelei
  const span = (i: 0 | 2) => [bounds.min[i] * M - WALL_T, bounds.max[i] * M + WALL_T];
  for (const x of span(0)) for (const y of [bounds.min[1] * M - FLOOR_T, bounds.max[1] * M]) for (const z of span(2)) {
    const p = [x - target[0], y - target[1], z - target[2]];
    const along = (a: readonly number[]) => p[0] * a[0] + p[1] * a[1] + p[2] * a[2];
    distance = Math.max(distance, along(v) + Math.abs(along(right)) / tx, along(v) + Math.abs(along(up)) / ty);
  }
  return [target[0] + v[0] * distance, target[1] + v[1] * distance, target[2] + v[2] * distance];
}

/** Din ce parte se vad cele mai multe corpuri din fata (dupa fronturile lor); la egalitate, ca de obicei: din fata, din dreapta. */
export function bestSide(room: Pick<SceneViewRoom, 'panels'>): { corner: [Side, Side]; front: [number, number] } {
  const votes = new Map<string, number>();
  const boxes = new Map<number, { x0: number; x1: number; z0: number; z1: number }>();
  for (const p of room.panels) {
    const [x, , z, w, , d] = p.b, b = boxes.get(p.i);
    const own = { x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 };
    boxes.set(p.i, b ? { x0: Math.min(b.x0, own.x0), x1: Math.max(b.x1, own.x1), z0: Math.min(b.z0, own.z0), z1: Math.max(b.z1, own.z1) } : own);
  }
  const seen = new Set<string>();
  for (const p of room.panels) {
    if (!p.f) continue;
    const b = boxes.get(p.i)!, [x, , z, w, , d] = p.b;
    const side = d < w ? `0,${z >= (b.z0 + b.z1) / 2 ? 1 : -1}` : `${x >= (b.x0 + b.x1) / 2 ? 1 : -1},0`;
    // un corp voteaza o data pentru fiecare parte pe care are fronturi
    if (seen.has(`${p.i}|${side}`)) continue;
    seen.add(`${p.i}|${side}`);
    votes.set(side, (votes.get(side) ?? 0) + 1);
  }
  const of = (x: number, z: number) => votes.get(`${x},${z}`) ?? 0;
  const best = <T,>(options: T[], score: (o: T) => number): T => options.reduce((a, b) => (score(b) > score(a) ? b : a));
  return {
    corner: best<[Side, Side]>([[1, 1], [-1, 1], [1, -1], [-1, -1]], ([x, z]) => of(x, 0) + of(0, z)),
    front: best<[number, number]>([[0, 1], [0, -1], [1, 0], [-1, 0]], ([x, z]) => of(x, z)),
  };
}
