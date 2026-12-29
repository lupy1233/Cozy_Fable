import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { fitView } from './camera';
import { FULL_FRAME, headroom } from './room-headroom';

/* Productie — mobila nu sta sub butoanele de peste imagine: se verifica exact ca in scena, cu zoom si cu deplasarea imaginii. */

const box = (w: number, h: number, d: number) => [0, w].flatMap((x) => [0, h].flatMap((y) => [0, d].map((z) => new Vector3(x, y, z))));
const FOV = 35;
function seen(points: Vector3[], direction: Vector3, width: number, height: number, clear?: { top: number; bottom: number }) {
  const pose = fitView(points, direction, width / height, 0.88, FOV), room = headroom(points, pose, FOV, width, height, clear);
  const camera = new PerspectiveCamera(FOV, width / height, 0.05, 200);
  camera.position.copy(pose.position);
  camera.lookAt(pose.target);
  camera.zoom = room.zoom;
  camera.setViewOffset(width, height, 0, -room.down, width, height);
  camera.updateMatrixWorld();
  const ys = points.map((p) => ((1 - p.clone().project(camera).y) / 2) * height), xs = points.map((p) => ((p.clone().project(camera).x + 1) / 2) * width);
  return { room, top: Math.min(...ys), bottom: Math.max(...ys), left: Math.min(...xs), right: Math.max(...xs) };
}

describe('locul butoanelor de peste imagine', () => {
  const front = new Vector3(0, 0.14, 1), top = new Vector3(0, 1, 0.012);

  it('mobila care nu ajunge sub butoane ramane neatinsa', () => {
    expect(seen(box(9, 2.2, 0.6), front, 393, 460, { top: 58, bottom: 34 }).room).toBe(FULL_FRAME);
    expect(seen(box(3, 2.4, 0.6), front, 393, 340).room).toBe(FULL_FRAME);
  });

  it('din fata si de sus, camera inalta intra intre butoane si nota, fara sa fie deformata', () => {
    for (const [points, direction] of [[box(3, 2.4, 0.6), front], [box(3, 2.2, 3), top]] as const) {
      const clear = { top: 58, bottom: 34 }, free = seen(points, direction, 393, 340), fit = seen(points, direction, 393, 340, clear);
      expect(free.top).toBeLessThan(clear.top);
      expect(fit.top).toBeGreaterThanOrEqual(clear.top - 0.01);
      expect(fit.bottom).toBeLessThanOrEqual(340 - clear.bottom + 0.01);
      expect((fit.right - fit.left) / (fit.bottom - fit.top)).toBeCloseTo((free.right - free.left) / (free.bottom - free.top), 5);
    }
  });

  it('intr-o imagine foarte scunda nu se micsoreaza oricat: sus ramane loc pentru butoane', () => {
    const fit = seen(box(3, 2.4, 0.6), front, 393, 200, { top: 58, bottom: 34 });
    expect(fit.room.zoom).toBe(0.74);
    expect(fit.top).toBeCloseTo(58, 5);
  });
});
