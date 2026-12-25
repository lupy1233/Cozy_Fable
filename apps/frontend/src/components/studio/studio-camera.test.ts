import { describe, expect, it } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three';
import { fitRoom, nextAngle, viewAngles, viewToFrame, type CameraPose } from './studio-camera';

const place = (pose: CameraPose, aspect: number) => {
  const camera = new PerspectiveCamera(36, aspect, 0.05, 200);
  const sp = Math.sin(pose.polar);
  camera.position.set(pose.distance * sp * Math.sin(pose.azimuth), pose.targetY + pose.distance * Math.cos(pose.polar), pose.distance * sp * Math.cos(pose.azimuth));
  camera.lookAt(0, pose.targetY, 0);
  camera.updateMatrixWorld();
  return camera;
};

describe('ce vedere se aseaza', () => {
  const top = { view: 'top', nonce: 1 } as const;
  it('camera noua se arata din colt; o vedere ceruta cat se incarca scena nu se pierde', () => {
    expect(viewToFrame({ first: true, mounting: true, resized: null, request: null })).toBe('corner');
    expect(viewToFrame({ first: true, mounting: true, resized: null, request: top })).toBe('top');
    // alta camera deschisa dupa ce omul a privit-o pe prima de sus
    expect(viewToFrame({ first: true, mounting: false, resized: null, request: top })).toBe('corner');
    // „toata camera” nu are inca ce sa pastreze
    expect(viewToFrame({ first: true, mounting: true, resized: null, request: { view: 'fit', nonce: 1 } })).toBe('corner');
  });
  it('fereastra redimensionata pastreaza vederea, o apasare o schimba', () => {
    expect(viewToFrame({ first: false, mounting: false, resized: 'front', request: top })).toBe('front');
    expect(viewToFrame({ first: false, mounting: false, resized: null, request: top })).toBe('top');
  });
});

describe('incadrarea camerei', () => {
  const rooms = [[4.2, 3.4, 2.6], [8, 8, 3.2], [2, 8, 2.2], [8, 2, 3.2]];
  it.each([['ecran lat', 1.8], ['telefon', 0.55]])('toata camera incape in %s, din orice vedere', (_name, aspect) => {
    for (const [widthM, depthM, heightM] of rooms) for (const view of ['corner', 'front', 'top'] as const) for (const cutaway of [false, true]) {
      const angles = viewAngles(view, 0.7, 1, aspect);
      const camera = place(fitRoom({ widthM, depthM, heightM, fov: 36, aspect, cutaway, ...angles }), aspect);
      const heights = cutaway && view === 'corner' ? [0] : [0, heightM];
      for (const x of [-widthM / 2, widthM / 2]) for (const z of [-depthM / 2, depthM / 2]) for (const y of heights) {
        // cu peretele din fata taiat, coltul de sus din fata nu se vede
        if (cutaway && view === 'front' && y > 0 && (x * Math.sin(angles.azimuth) > 1e-6 || z * Math.cos(angles.azimuth) > 1e-6)) continue;
        const p = new Vector3(x, y, z).project(camera);
        expect(Math.abs(p.x)).toBeLessThanOrEqual(1);
        expect(Math.abs(p.y)).toBeLessThanOrEqual(0.8);
      }
    }
  });

  it('peretii taiati nu indeparteaza camera', () => {
    const base = { widthM: 4.2, depthM: 3.4, heightM: 2.6, fov: 36, aspect: 1.8, azimuth: 0.7, polar: 1 };
    expect(fitRoom({ ...base, cutaway: true }).distance).toBeLessThanOrEqual(fitRoom({ ...base, cutaway: false }).distance);
  });

  it('apasarea repetata trece la urmatorul colt, prima merge la cel mai apropiat', () => {
    const list = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
    expect(nextAngle(list, 0.3, true)).toBe(0);
    expect(nextAngle(list, 0.01, true)).toBe(Math.PI / 2);
    expect(nextAngle(list, 0.01, false)).toBe(0);
    expect(nextAngle(list, -Math.PI / 2, true)).toBe(0);
  });
});
