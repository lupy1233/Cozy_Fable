import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { onPlane, pickBox, rayBox, screenRay, type PickBox } from './room-pick';

const box = (x: number, z: number): PickBox => ({ minX: x, maxX: x + 600, minY: 0, maxY: 720, minZ: z, maxZ: z + 560 });
const rect = { left: 100, top: 50, width: 800, height: 500 };
function camera() {
  const c = new PerspectiveCamera(35, 1.6, 0.05, 80);
  c.position.set(0.3, 1.2, 5);
  c.lookAt(0.3, 0.36, 0.28);
  c.updateMatrixWorld();
  return c;
}

describe('apasarea in camera 3D', () => {
  it('raza contra cutiei: distanta de intrare, zero dinauntru, nimic pe langa sau in spate', () => {
    expect(rayBox([300, 300, 2000], [0, 0, -1], box(0, 0))).toBeCloseTo(1440);
    expect(rayBox([300, 300, 200], [0, 0, -1], box(0, 0))).toBe(0);
    expect(rayBox([300, 300, 2000], [0, 0, 1], box(0, 0))).toBeNull();
    expect(rayBox([900, 300, 2000], [0, 0, -1], box(0, 0))).toBeNull();
  });

  it('dintre doua cutii pe aceeasi raza castiga cea din fata', () => {
    const boxes = [box(0, 0), box(0, 900)];
    expect(pickBox({ o: [300, 300, 4000], d: [0, 0, -1] }, boxes, (b) => b)?.item).toBe(boxes[1]);
    expect(pickBox({ o: [300, 300, 4000], d: [0, 0, 1] }, boxes, (b) => b)).toBeNull();
  });

  it('punctul de pe ecran duce la punctul din camera; un canvas fara marime nu da nimic', () => {
    const c = camera(), at = new Vector3(0.42, 0, 1.1), v = at.clone().project(c);
    const ray = screenRay(c, rect, rect.left + ((v.x + 1) / 2) * rect.width, rect.top + ((1 - v.y) / 2) * rect.height)!, hit = onPlane(ray, 0)!;
    expect(hit.x).toBeCloseTo(420, 1);
    expect(hit.z).toBeCloseTo(1100, 1);
    expect(onPlane({ o: [0, 1000, 0], d: [0, 1, 0] }, 0)).toBeNull();
    expect(screenRay(c, { ...rect, width: 0 }, 0, 0)).toBeNull();
  });
});
