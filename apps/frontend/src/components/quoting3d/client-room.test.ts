import type { SceneViewRoom } from '@marketplace/pricing';
import { studioRoomPlan, type StudioOpening } from '@marketplace/shared';
import { Euler, PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { WALL_T, wallSolids } from '@/components/studio/room-specs';
import { bestSide, clientWalls, fitPosition, isClientRoom } from './client-room';

/* Camera clientului in 3D-ul ofertei: golurile cad exact la cotele lor, pe fata interioara a peretelui, iar camera intreaga incape in cadru. */
const OPENINGS: StudioOpening[] = [
  { id: 'a', wall: 'N', kind: 'WINDOW_WIDE', offset: -0.4 }, { id: 'b', wall: 'E', kind: 'WINDOW', offset: 0.5 },
  { id: 'c', wall: 'S', kind: 'DOOR', offset: 1.1 }, { id: 'd', wall: 'W', kind: 'DOOR_DOUBLE', offset: -0.3 },
];
const plan = studioRoomPlan({ widthM: 4.2, depthM: 3.6, wallHeightM: 2.6, wallColor: 'CREM', floorColor: 'FAG' }, OPENINGS);
const room: Pick<SceneViewRoom, 'walls' | 'openings' | 'bounds'> = {
  walls: plan.pereti.map(({ heightMm, id: _id, ...w }) => ({ ...w, height: heightMm! })),
  openings: plan.goluri!.map((o) => ({ w: plan.pereti.findIndex((p) => p.id === o.perete), kind: o.fel, offset: o.cotaMm, width: o.latimeMm, height: o.inaltimeMm, sill: o.parapetMm })),
  bounds: { min: [0, 0, 0], max: [4200, 2600, 3600] },
};

describe('camera clientului in 3D-ul ofertei', () => {
  it('fata interioara a zidului e chiar linia peretelui, iar golul e la cota lui (4 pereti)', () => {
    const walls = clientWalls(room);
    expect(walls.map((w) => w.openings.map((o) => o.kind))).toEqual([['WINDOW_WIDE'], ['WINDOW'], ['DOOR'], ['DOOR_DOUBLE']]);
    walls.forEach(({ spec, openings }, i) => {
      const w = room.walls[i], o = room.openings![i], len = Math.hypot(w.x1 - w.x0, w.z1 - w.z0);
      const at = (o.offset + o.width / 2) / len;
      const world = new Vector3(spec.sign * openings[0].offset, 0, WALL_T / 2).applyEuler(new Euler(0, spec.rotY, 0)).add(new Vector3(...spec.pos));
      expect(world.x * 1000, `x ${i}`).toBeCloseTo(w.x0 + (w.x1 - w.x0) * at, 6);
      expect(world.z * 1000, `z ${i}`).toBeCloseTo(w.z0 + (w.z1 - w.z0) * at, 6);
      // pozitia din Studio, mutata in coltul camerei: acelasi loc
      const studio = OPENINGS[i];
      const along = studio.wall === 'N' || studio.wall === 'S' ? world.x - 2.1 : world.z - 1.8;
      expect(along, `Studio ${studio.wall}`).toBeCloseTo(studio.offset, 6);
    });
  });

  it('zidul are gol adevarat: nimic in dreptul usii, parapet si buiandrug la fereastra', () => {
    const solids = (i: number) => { const w = clientWalls(room)[i]; return wallSolids(w.spec, w.heightM, w.openings).map((s) => [s.x0, s.x1, s.y0, s.y1].map((v) => Math.round(v * 1000))); };
    const door = room.openings![2], cx = door.offset + door.width / 2 - 2100;
    expect(solids(2)).toEqual([[-2190, cx - door.width / 2, 0, 2600], [cx - door.width / 2, cx + door.width / 2, door.height, 2600], [cx + door.width / 2, 2190, 0, 2600]]);
    const win = room.openings![1], c2 = win.offset + win.width / 2 - 1800;
    expect(solids(1)).toEqual([[-1800, c2 - win.width / 2, 0, 2600], [c2 - win.width / 2, c2 + win.width / 2, win.sill + win.height, 2600], [c2 - win.width / 2, c2 + win.width / 2, 0, win.sill], [c2 + win.width / 2, 1800, 0, 2600]]);
  });

  it('toata camera incape in cadru, pe ecran lat si pe telefon, din orice colt si de sus', () => {
    for (const aspect of [0.55, 1, 1.9]) for (const dir of [[0.62, 0.62, 0.78], [-0.62, 0.62, -0.78], [0, 0.22, 1], [1, 0.22, 0], [0, 1, 0.002]] as const) {
      const target = [2.1, 1.04, 1.8] as const;
      const camera = new PerspectiveCamera(35, aspect, 0.05, 100);
      camera.position.set(...fitPosition(room.bounds, target, dir, aspect));
      camera.lookAt(...target);
      camera.updateMatrixWorld();
      const reach = [0, 0];
      for (const x of [0, 4.2]) for (const y of [0, 2.6]) for (const z of [0, 3.6]) {
        const p = new Vector3(x, y, z).project(camera);
        reach[0] = Math.max(reach[0], Math.abs(p.x));
        reach[1] = Math.max(reach[1], Math.abs(p.y));
      }
      expect(Math.max(...reach), `${aspect} ${dir}`).toBeLessThan(1);
      expect(Math.max(...reach), `${aspect} ${dir}`).toBeGreaterThan(0.8);
    }
  });

  it('privirea porneste din partea fronturilor; fara goluri si culori camera e desenata ca inainte', () => {
    // un corp de 600 × 720 × 560 cu frontul spre +Z, −Z, +X sau −X
    const body = (i: number, front: [number, number, number, number, number, number]) => [
      { i, m: 0, f: false, b: [0, 360, 0, 600, 720, 560] as [number, number, number, number, number, number] }, { i, m: 0, f: true, b: front },
    ];
    const south = body(0, [0, 360, 289, 596, 716, 18]), north = body(1, [0, 360, -289, 596, 716, 18]), west = body(2, [-309, 360, 0, 18, 716, 556]);
    expect(bestSide({ panels: south })).toEqual({ corner: [1, 1], front: [0, 1] });
    expect(bestSide({ panels: [...north, ...west] })).toEqual({ corner: [-1, -1], front: [0, -1] });
    expect(bestSide({ panels: [] })).toEqual({ corner: [1, 1], front: [0, 1] });
    expect([isClientRoom({}), isClientRoom({ openings: [] }), isClientRoom(room), isClientRoom({ colors: { wall: '#ffffff', floor: '#ffffff' } })]).toEqual([false, false, true, true]);
  });
});
