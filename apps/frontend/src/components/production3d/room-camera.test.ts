import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { spreadRoom } from './room-boards';
import { followSpread, ROOM_FOV, roomView, type RoomPreset } from './room-camera';
import { fromProduction } from './room-production';
import { PLAIN_LOOK, roomPose, RoomScene } from './room-scene';
import { SAMPLE_VISUALS, sampleModel, sampleScene } from './sample-model';

const model = sampleModel(), { rooms } = sampleScene();
const build = (i: number) => new RoomScene(fromProduction(model, rooms[i], SAMPLE_VISUALS));
/* unde cad colturile corpurilor pe ecran: intre -1 si 1 = in imagine */
const seen = (scene: RoomScene, pose: { position: Vector3; target: Vector3 }, aspect: number, cabinet?: number | null) => {
  const camera = new PerspectiveCamera(ROOM_FOV, aspect, 0.05, 200);
  camera.position.copy(pose.position);
  camera.lookAt(pose.target);
  camera.updateMatrixWorld();
  return scene.points(cabinet).map((p) => p.project(camera));
};
const reach = (list: Vector3[], k: 'x' | 'y') => Math.max(...list.map((p) => Math.abs(p[k])));

describe('incadrarea camerei', () => {
  it('toate corpurile incap in imagine, pe telefon si pe monitor, intregi sau desfacute', () => {
    for (const i of [0, 1]) for (const t of [0, 0.5, 1]) for (const aspect of [0.6, 1, 1.6]) for (const preset of ['corner', 'front', 'top'] as RoomPreset[]) {
      const scene = build(i);
      scene.setPose(roomPose(t));
      const list = seen(scene, roomView(scene, preset, aspect), aspect);
      expect(reach(list, 'x')).toBeLessThanOrEqual(0.93);
      expect(reach(list, 'y')).toBeLessThanOrEqual(0.93);
      /* si nu se pierd intr-un colt: pe o directie ajung aproape de margine */
      expect(Math.max(reach(list, 'x'), reach(list, 'y'))).toBeGreaterThan(0.8);
    }
  });

  it('priveste spre fronturi: din colt se vad amandoua sirurile bucatariei, din fata sirul cel mai lung', () => {
    const scene = build(0), facing = new Set(scene.model.cabinets.map((c) => c.facing)), corner = roomView(scene, 'corner', 1.5), way = corner.position.clone().sub(corner.target);
    expect(facing.size).toBe(2);
    for (const f of facing) expect((f[1] === 'X' ? way.x : way.z) * (f[0] === '+' ? 1 : -1)).toBeGreaterThan(0);
    const front = roomView(scene, 'front', 1.5), ahead = front.position.clone().sub(front.target);
    expect(Math.abs(ahead.z)).toBeGreaterThan(Math.abs(ahead.x) * 10);
  });

  it('un singur corp: se apropie de el, dar nu intra in el', () => {
    const scene = build(1), all = roomView(scene, 'corner', 1.5), pose = roomView(scene, 'corner', 1.5, 3), size = (p: typeof pose) => p.position.distanceTo(p.target);
    scene.setLook({ ...PLAIN_LOOK, selected: 3, isolate: true });
    expect(size(pose)).toBeLessThan(size(all));
    expect(size(pose)).toBeGreaterThanOrEqual(2.4 - 1e-6);
    expect(reach(seen(scene, pose, 1.5, 3), 'x')).toBeLessThan(1);
  });

  it('corpul de sus ramas singur sta la mijlocul imaginii si dupa ce camera se desface', () => {
    const scene = build(0), high = scene.model.cabinets.findIndex((c) => c.box.min[1] > 1200);
    expect(high).toBeGreaterThanOrEqual(0);
    scene.setLook({ ...PLAIN_LOOK, selected: high, isolate: true });
    const pose = roomView(scene, 'corner', 1, high), level = pose.target.y;
    scene.setPose(roomPose(1));
    for (const p of [pose.position, pose.target]) followSpread(rooms[0], p, 0, roomPose(1).apart, level);
    expect(pose.target.y).toBeCloseTo(level, 9);
    const ys = seen(scene, pose, 1, high).map((p) => p.y);
    expect(Math.abs((Math.max(...ys) + Math.min(...ys)) / 2)).toBeLessThan(0.25);
    expect(Math.max(...ys.map(Math.abs))).toBeLessThan(1);
  });

  it('desfacerea nu muta privirea: piciorul fiecarui perete ramane in acelasi loc din imagine', () => {
    const room = rooms[0], scene = build(0), pose = roomView(scene, 'corner', 1.5);
    const feet = (r: typeof room) => {
      const camera = new PerspectiveCamera(ROOM_FOV, 1.5, 0.05, 200);
      camera.position.copy(pose.position);
      camera.lookAt(pose.target);
      camera.updateMatrixWorld();
      return r.walls.flatMap((w) => [[w.x0, w.z0], [w.x1, w.z1]]).map(([x, z]) => new Vector3(x * 0.001, 0, z * 0.001).project(camera));
    };
    const before = feet(room);
    expect(before.length).toBeGreaterThan(0);
    followSpread(room, pose.position, 0, 1);
    followSpread(room, pose.target, 0, 1);
    feet(spreadRoom(room, 1)).forEach((p, i) => { expect(p.x).toBeCloseTo(before[i].x, 6); expect(p.y).toBeCloseTo(before[i].y, 6); });
    /* si inapoi, exact de unde a plecat */
    followSpread(room, pose.position, 1, 0);
    expect(pose.position.distanceTo(roomView(scene, 'corner', 1.5).position)).toBeLessThan(1e-6);
  });
});
