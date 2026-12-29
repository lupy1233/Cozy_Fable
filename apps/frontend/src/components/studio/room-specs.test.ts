import { describe, expect, it } from 'vitest';
import type { StudioOpening, StudioRoom } from '@marketplace/shared';
import { STUB_H, sunDirection, sunPatchGeometry, wallGeometry, wallSolids, wallSpecs, wallStubGeometry } from './room-specs';

const room: StudioRoom = { widthM: 4, depthM: 3, wallHeightM: 2.6, wallColor: 'VAR', floorColor: 'STEJAR' };
const [north, south, east] = wallSpecs(room);
const area = (list: { x0: number; x1: number; y0: number; y1: number }[]) => list.reduce((n, s) => n + (s.x1 - s.x0) * (s.y1 - s.y0), 0);
const door: StudioOpening = { id: 'd', wall: 'N', kind: 'DOOR', offset: 0.5 };
const window: StudioOpening = { id: 'w', wall: 'N', kind: 'WINDOW', offset: -1, w: 1, h: 1.2, sill: 0.9 };
const outlet: StudioOpening = { id: 'o', wall: 'N', kind: 'OUTLET', offset: 1.5 };

describe('peretii camerei', () => {
  it('zidul plin = peretele minus goluri; priza nu taie nimic', () => {
    expect(area(wallSolids(north, 2.6, []))).toBeCloseTo(4.18 * 2.6, 9);
    const solids = wallSolids(north, 2.6, [door, window, outlet]);
    expect(area(solids)).toBeCloseTo(4.18 * 2.6 - 0.9 * 2.05 - 1 * 1.2, 2);
    for (const s of solids) expect(s.x1 > s.x0 && s.y1 > s.y0).toBe(true);
  });

  it('pe peretii oglinditi golul cade pe partea corecta', () => {
    const solids = wallSolids(south, 2.6, [{ ...door, wall: 'S' }]);
    const lintel = solids.find((s) => s.y0 > 0)!;
    expect((lintel.x0 + lintel.x1) / 2).toBeCloseTo(-0.5, 9);
    expect(wallSolids(east, 2.6, [{ ...door, wall: 'E' }]).find((s) => s.y0 > 0)!.x0).toBeGreaterThan(0);
  });

  it('peretele taiat pastreaza conturul, cu gol doar in dreptul usii', () => {
    const stub = wallStubGeometry(north, [door, window], '#ffffff');
    stub.computeBoundingBox();
    expect(stub.boundingBox!.max.y).toBeCloseTo(STUB_H, 6);
    // doua bucati (stanga si dreapta usii) x 6 fete x 2 triunghiuri
    expect(stub.getAttribute('position').count).toBe(2 * 36);
  });

  it('geometria are culoare pe fiecare varf si nu iese din perete decat cu plinta', () => {
    const g = wallGeometry(north, 2.6, [door, window], '#ffffff');
    expect(g.getAttribute('color').count).toBe(g.getAttribute('position').count);
    g.computeBoundingBox();
    expect(g.boundingBox!.max.y).toBeCloseTo(2.6, 6);
    expect(g.boundingBox!.max.z).toBeCloseTo(0.045 + 0.014, 6);
  });
});

describe('soarele prin ferestre', () => {
  it('fara ferestre nu exista pete de lumina', () => {
    expect(sunDirection([door, outlet])).toBeNull();
    expect(sunPatchGeometry(room, [door])).toBeNull();
  });
  it('lumina intra dinspre fereastra spre interior si ramane pe podea', () => {
    expect(sunDirection([window])!.z).toBeGreaterThan(0.9);
    const g = sunPatchGeometry(room, [window])!;
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      expect(Math.abs(p.getX(i))).toBeLessThanOrEqual(2 + 1e-6);
      expect(Math.abs(p.getZ(i))).toBeLessThanOrEqual(1.5 + 1e-6);
      expect(p.getY(i)).toBe(0);
    }
    expect(p.count).toBeGreaterThanOrEqual(6);
  });
  it('dimineata soarele e mai jos si pata ajunge mai departe; fara alt cuvant, e cel de la pranz', () => {
    const reach = (elevation?: number) => {
      const p = sunPatchGeometry(room, [window], elevation)!.getAttribute('position');
      return Math.max(...Array.from({ length: p.count }, (_, i) => p.getZ(i)));
    };
    expect(reach()).toBe(reach(37));
    expect(reach(20)).toBeGreaterThan(reach(37));
  });
});
