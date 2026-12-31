import { buildPanels, initialPieceConfig, type Panel3d, type PieceConfig3d } from '@marketplace/shared';
import { describe, expect, it } from 'vitest';
import { dressedFront, pivotOf } from './piece-fronts';
import { createShowroomBatches } from './showroom-batches';

// Bugetul de desene al editorului: fronturile inchise stau impreuna, oricat de lat e dulapul.
const FRONTS = new Set<Panel3d['role']>(['DOOR_FRONT', 'DRAWER_FRONT', 'SLIDING_FRONT', 'TILT_FRONT']);
const wide: PieceConfig3d = {
  ...initialPieceConfig('WARDROBE'),
  widthM: 6,
  heightM: 2.6,
  frontStyle: 'HANDLE',
  columns: Array.from({ length: 8 }, () => ({ zones: [{ type: 'DOOR' as const, fill: 'HANGING' as const, count: 1 }, { type: 'DRAWERS' as const, count: 2, heightM: 0.6 }] })),
};
const fronts = buildPanels(wide, 'WARDROBE').filter((p) => FRONTS.has(p.role));
const closed = { withHandles: true, recessed: false, hinges: false };

describe('fronturile unei piese', () => {
  it('cel mai lat dulap, inchis: toate usile, sertarele si manerele in trei desene', () => {
    expect(fronts.length).toBeGreaterThanOrEqual(24);
    const batches = createShowroomBatches(fronts.flatMap((f) => dressedFront(f, closed)));
    // usi (fibra pe verticala), sertare (pe orizontala), alama
    expect(batches).toHaveLength(3);
    expect(batches.reduce((n, b) => n + b.panelIndices.length, 0)).toBe(fronts.length * 4);
    batches.forEach((b) => b.geometry.dispose());
  });

  it('in desenul comun frontul sta exact unde e in piesa', () => {
    for (const front of [fronts.find((f) => f.role === 'DOOR_FRONT')!, fronts.find((f) => f.role === 'DRAWER_FRONT')!]) {
      const [{ geometry }] = createShowroomBatches([dressedFront(front, { ...closed, withHandles: false })[0]]);
      const box = geometry.boundingBox!;
      expect((box.min.x + box.max.x) / 2).toBeCloseTo(front.x, 4);
      expect((box.min.y + box.max.y) / 2).toBeCloseTo(front.y, 4);
      expect((box.min.z + box.max.z) / 2).toBeCloseTo(front.z, 4);
      expect(box.max.x - box.min.x).toBeCloseTo(front.w, 4);
      expect(box.max.y - box.min.y).toBeCloseTo(front.h, 4);
      geometry.dispose();
    }
  });

  it('se misca in jurul balamalei, al muchiei de jos sau din centru', () => {
    const front: Panel3d = { role: 'DOOR_FRONT', x: 1, y: 1, z: 0.3, w: 0.5, h: 2, d: 0.02, hinge: 'L' };
    expect(pivotOf(front)).toEqual([0.75, 1, 0.31]);
    expect(pivotOf({ ...front, hinge: 'R' })).toEqual([1.25, 1, 0.31]);
    expect(pivotOf({ ...front, role: 'TILT_FRONT' })).toEqual([1, 0, 0.31]);
    expect(pivotOf({ ...front, role: 'DRAWER_FRONT' })).toEqual([1, 1, 0.3]);
  });

  it('balamalele se deseneaza doar la usa care se deschide', () => {
    const door = fronts.find((f) => f.role === 'DOOR_FRONT')!;
    expect(dressedFront(door, { ...closed, withHandles: false })).toHaveLength(1);
    expect(dressedFront(door, { withHandles: false, recessed: false, hinges: true }).length).toBeGreaterThan(1);
  });
});
