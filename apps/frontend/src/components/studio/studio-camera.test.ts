import { describe, expect, it } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three';
import { FLOOR_T, WALL_T } from './room-specs';
import { fitRoom, nextAngle, poseFor, viewAngles, viewToFrame, type CameraPose } from './studio-camera';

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

  it.each([
    // iPhone cu barele Safari la vedere: 393 x 659, din care camera 3D are 377 x 569
    ['cu butonul de camera si bara vederii', 377, 569, 188, 0.85],
    // la prima vizita, in locul barei vederii sta cartonasul, mai inalt; mobila ramane totusi imaginea paginii
    ['la prima vizita, cu butonul de camera peste cartonas', 377, 569, 245, 0.7],
    ['la prima vizita, pe cel mai mic telefon (320 x 568)', 304, 520, 240, 0.7],
  ])('pe telefon camera model umple locul liber si nu intra sub bare: %s', (_name, width, height, bottom, share) => {
    const bars = { top: 72, bottom }, aspect = width / height, free = height - bars.top - bars.bottom;
    const pose = poseFor({ width, height, bars, widthM: 4.2, depthM: 3.8, heightM: 2.6, fov: 36, cutaway: true, ...viewAngles('corner', Math.PI / 4, 0, aspect) });
    const camera = place(pose, aspect);
    camera.setViewOffset(width, height, 0, (bars.bottom - bars.top) / 2, width, height);
    const xs: number[] = [], ys: number[] = [];
    for (const x of [-2.1, 2.1]) for (const z of [-1.9, 1.9]) for (const y of x > 0 && z > 0 ? [0] : [0, 2.6]) {
      // cei doi pereti dinspre privitor sunt taiati: colturile lor de sus nu se vad
      if (y > 0 && (x > 0 || z > 0) && x * z > 0) continue;
      const p = new Vector3(x, y, z).project(camera);
      xs.push(((p.x + 1) / 2) * width);
      ys.push(((1 - p.y) / 2) * height);
    }
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(bars.top - 1);
    expect(Math.max(...ys)).toBeLessThanOrEqual(height - bars.bottom + 1);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...xs)).toBeLessThanOrEqual(width);
    expect(Math.max((Math.max(...xs) - Math.min(...xs)) / width, (Math.max(...ys) - Math.min(...ys)) / free)).toBeGreaterThanOrEqual(0.92);
    expect((Math.max(...xs) - Math.min(...xs)) / width).toBeGreaterThanOrEqual(share);
  });

  it('pe un telefon inalt, cu bara Safari ascunsa, camera sta la mijlocul locului liber', () => {
    const width = 377, height = 762, bars = { top: 72, bottom: 204 }, aspect = width / height;
    const pose = poseFor({ width, height, bars, widthM: 4.2, depthM: 3.8, heightM: 2.6, fov: 36, cutaway: true, ...viewAngles('corner', Math.PI / 4, 0, aspect) });
    const camera = place(pose, aspect);
    camera.setViewOffset(width, height, 0, (bars.bottom - bars.top) / 2, width, height);
    // coltul din spate, sus, si coltul din fata, jos, pe marginea podelei
    const yOf = (side: number, y: number) => ((1 - new Vector3(side * (2.1 + WALL_T), y, side * (1.9 + WALL_T)).project(camera).y) / 2) * height;
    const above = yOf(-1, 2.6) - bars.top, below = height - bars.bottom - yOf(1, -FLOOR_T);
    expect(above).toBeGreaterThan(20);
    expect(Math.abs(above - below)).toBeLessThan(1);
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
