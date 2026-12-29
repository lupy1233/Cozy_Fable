import { initialPieceConfig } from '@marketplace/shared';
import { PerspectiveCamera } from 'three';
import { describe, expect, it } from 'vitest';
import { pieceSizeBox, sizeLines } from './size-lines';

// Liniile marimilor stau pe muchiile din fata ale piesei, in afara ei, oriunde s-ar uita omul.
const size = { width: 353, height: 199 };
function look(x: number, y: number, z: number) {
  const camera = new PerspectiveCamera(32, size.width / size.height, 0.05, 60);
  camera.position.set(x, y, z);
  camera.lookAt(0, 1.2, 0);
  camera.updateMatrixWorld();
  return camera;
}

describe('sizeLines', () => {
  const config = initialPieceConfig('WARDROBE');
  const box = pieceSizeBox(config, 'WARDROBE');

  it('cutia masurata e gabaritul din configuratie', () => {
    expect(box.max[0] - box.min[0]).toBeCloseTo(config.widthM);
    expect(box.max[1] - box.min[1]).toBeCloseTo(config.heightM);
    expect(box.max[2] - box.min[2]).toBeCloseTo(config.depthM);
  });

  it.each([[4, 2.5, 7], [-4, 2.5, 7], [4, 2.5, -7], [-4, 2.5, -7]])('din (%d, %d, %d): latimea jos, inaltimea pe marginea cealalta decat adancimea', (x, y, z) => {
    const lines = sizeLines(look(x, y, z), size, box);
    const mid = (l: { x1: number; x2: number }) => (l.x1 + l.x2) / 2;
    // privita din spate, dreapta piesei e in stanga ecranului
    const side = Math.sign(mid(lines.depth) - size.width / 2);
    expect(Math.sign(mid(lines.height) - size.width / 2)).toBe(-side);
    // latimea e sub mijlocul piesei, iar numarul ei iese in jos
    expect((lines.width.y1 + lines.width.y2) / 2).toBeGreaterThan(size.height / 2);
    expect(lines.width.ny).toBeGreaterThan(0);
    expect(Math.sign(lines.height.nx)).toBe(-side);
    for (const line of Object.values(lines)) expect(line.length).toBeGreaterThan(10);
  });
});
