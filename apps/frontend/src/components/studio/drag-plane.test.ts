import { describe, expect, it } from 'vitest';
import { dragPlaneAt, passedDragThreshold, pointOnDragPlane, rotateLocal, toLocal, type PointerRay, type Vec3 } from './drag-plane';

const towards = (origin: Vec3, target: Vec3): PointerRay => {
  const d = { x: target.x - origin.x, y: target.y - origin.y, z: target.z - origin.z };
  const l = Math.hypot(d.x, d.y, d.z);
  return { origin, direction: { x: d.x / l, y: d.y / l, z: d.z / l } };
};
// camera implicita a Studioului pentru o camera de 4,2 x 3,4 m
const camera: Vec3 = { x: 4.65, y: 4.36, z: 5.81 };

describe('planul de tragere', () => {
  it.each([0.2, 0.6, 1.2, 2.35])('o piesa apucata la %s m nu sare la apasare', (y) => {
    const hit = { x: 0.4, y, z: -0.6 };
    const ray = towards(camera, hit);
    const p = pointOnDragPlane(ray, dragPlaneAt(ray, hit));
    expect(p.x).toBeCloseTo(hit.x, 9);
    expect(p.z).toBeCloseTo(hit.z, 9);
  });

  it('punctul apucat ramane sub deget cat timp piesa se muta la aceeasi inaltime', () => {
    const hit = { x: 0.4, y: 1.9, z: -0.6 };
    const plane = dragPlaneAt(towards(camera, hit), hit);
    const next = { x: -0.7, y: 1.9, z: 0.35 };
    const p = pointOnDragPlane(towards(camera, next), plane);
    expect(p.x).toBeCloseTo(next.x, 9);
    expect(p.z).toBeCloseTo(next.z, 9);
  });

  it('8 px misca un dulap prins de sus sub 15 cm (inainte sarea cu metri)', () => {
    const hit = { x: -1.6, y: 2.2, z: 0.2 };
    const start = towards(camera, hit);
    const plane = dragPlaneAt(start, hit);
    // 8 px la fov 36 si 768 px inaltime = ~0,0068 rad
    const turned = { ...start, direction: { ...start.direction, x: start.direction.x + 0.0068 } };
    const a = pointOnDragPlane(start, plane), b = pointOnDragPlane(turned, plane);
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(0.15);
  });

  it('merge si cand punctul apucat e mai sus decat camera sau la nivelul ei', () => {
    const low: Vec3 = { x: 0, y: 1, z: 5 };
    for (const y of [1, 2.3]) {
      const hit = { x: 0.5, y, z: -1 };
      const start = towards(low, hit), plane = dragPlaneAt(start, hit);
      const at = pointOnDragPlane(start, plane);
      expect(at.x).toBeCloseTo(0.5, 9);
      expect(at.z).toBeCloseTo(-1, 9);
      // degetul in jos = piesa vine spre privitor, degetul in sus = se departeaza, mereu finit
      const down = pointOnDragPlane({ ...start, direction: { ...start.direction, y: start.direction.y - 0.1 } }, plane);
      const up = pointOnDragPlane({ ...start, direction: { ...start.direction, y: start.direction.y + 0.6 } }, plane);
      expect(down.z).toBeGreaterThan(at.z);
      expect(up.z).toBeLessThan(at.z);
      expect(Number.isFinite(up.z)).toBe(true);
      expect(Math.abs(up.z)).toBeLessThan(40);
    }
  });

  it('merge in vederea de sus, chiar sub camera', () => {
    const top: Vec3 = { x: 0, y: 8, z: 0 };
    const under: PointerRay = { origin: top, direction: { x: 0, y: -1, z: 0 } };
    const plane = dragPlaneAt(under, { x: 0, y: 0.9, z: 0 });
    expect(plane).toEqual({ y: 0.9, bias: 0 });
    expect(pointOnDragPlane(under, plane)).toEqual({ x: 0, z: 0 });
    const side = pointOnDragPlane(towards(top, { x: 1, y: 0.9, z: -0.5 }), plane);
    expect(side.x).toBeCloseTo(1, 9);
    expect(side.z).toBeCloseTo(-0.5, 9);
  });

  it('pragul de 6 px desparte apasarea de tragere', () => {
    expect(passedDragThreshold({ x: 10, y: 10 }, { x: 14, y: 13 })).toBe(false);
    expect(passedDragThreshold({ x: 10, y: 10 }, { x: 10, y: 16 })).toBe(true);
  });

  it('rotatia locala si inversa ei se anuleaza; fata piesei la 90 grade priveste spre +X', () => {
    expect(rotateLocal(0, 1, 90)).toEqual({ x: 1, z: -0 });
    for (const r of [0, 90, 180, 270]) {
      const p = rotateLocal(0.3, -1.1, r);
      const back = toLocal(p.x, p.z, r);
      expect(back.x).toBeCloseTo(0.3, 12);
      expect(back.z).toBeCloseTo(-1.1, 12);
    }
  });
});
