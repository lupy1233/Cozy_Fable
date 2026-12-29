import { Object3D, PerspectiveCamera, Raycaster, Vector2, Vector3, type Intersection } from 'three';
import { describe, expect, it } from 'vitest';
import { poseFor, viewAngles } from './studio-camera';
import { outline, reachGap, reachRaycast } from './touch-reach';

const SCREEN = { width: 377, height: 570 };
// o noptiera intr-o camera de 4 m, privita ca pe telefon
const NIGHTSTAND = { w: 0.4, h: 0.45, d: 0.35, y: 0 };

function piece(size: typeof NIGHTSTAND, camera: PerspectiveCamera, x = 0, z = 0) {
  const object = new Object3D();
  object.position.set(x, 0, z);
  object.updateMatrixWorld();
  object.raycast = reachRaycast(size, () => SCREEN);
  // apasarea in dreptul punctului `at` din camera, mutata cu (dx, dy) pixeli
  return (at: [number, number, number], dx = 0, dy = 0): Intersection[] => {
    const raycaster = new Raycaster(), middle = new Vector3(...at).project(camera), hits: Intersection[] = [];
    raycaster.setFromCamera(new Vector2(middle.x + (2 * dx) / SCREEN.width, middle.y - (2 * dy) / SCREEN.height), camera);
    object.raycast(raycaster, hits);
    return hits;
  };
}
function above(distance = 9) {
  const camera = new PerspectiveCamera(36, SCREEN.width / SCREEN.height, 0.05, 200);
  camera.position.set(0, distance * 0.7, distance * 0.7);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  return camera;
}

describe('zona unei piese pe ecran', () => {
  const small = [{ x: 100, y: 100 }, { x: 110, y: 100 }, { x: 110, y: 130 }, { x: 100, y: 130 }];
  const big = [{ x: 0, y: 0 }, { x: 90, y: 0 }, { x: 90, y: 70 }, { x: 0, y: 70 }];

  it('cea mica are latimea unui deget; cea mare ramane cum e', () => {
    // 10 px lata: inca 17 de fiecare parte, adica 44
    expect(reachGap(small, { x: 105, y: 115 })).toBe(0);
    expect(reachGap(small, { x: 84, y: 115 })).toBeCloseTo(16, 6);
    expect(reachGap(small, { x: 82, y: 115 })).toBeNull();
    expect(reachGap(big, { x: 45, y: 35 })).toBe(0);
    expect(reachGap(big, { x: 92, y: 35 })).toBeNull();
  });

  it('una vazuta in diagonala nu prinde colturile goale din jurul ei', () => {
    const band = [{ x: 0, y: 0 }, { x: 0, y: 50 }, { x: 160, y: 80 }, { x: 160, y: 130 }];
    expect(reachGap(band, { x: 80, y: 65 })).toBe(0);
    expect(reachGap(band, { x: 150, y: 20 })).toBeNull();
    expect(reachGap(band, { x: 10, y: 110 })).toBeNull();
  });

  it('conturul lasa afara punctele dinauntru; o piesa cat un punct are in jurul ei locul unui deget', () => {
    expect(outline([...big, { x: 40, y: 40 }])).toHaveLength(4);
    const dot = Array.from({ length: 8 }, () => ({ x: 5, y: 5 }));
    expect(reachGap(dot, { x: 25, y: 5 })).toBe(20);
    expect(reachGap(dot, { x: 28, y: 5 })).toBeNull();
  });
});

describe('piesa mica sub deget', () => {
  const middle: [number, number, number] = [0, NIGHTSTAND.h / 2, 0];

  it('o apasare la 18 px langa mijloc prinde piesa si privita de departe; mai incolo, nu', () => {
    for (const distance of [9, 18]) {
      const tap = piece(NIGHTSTAND, above(distance));
      expect(tap(middle)).toHaveLength(1);
      expect(tap(middle, 18, 0)).toHaveLength(1);
      expect(tap(middle, 0, -18)).toHaveLength(1);
      expect(tap(middle, 60, 0)).toHaveLength(0);
      expect(tap(middle, 0, 60)).toHaveLength(0);
    }
  });

  it('lovitura de langa piesa vine dupa orice e atins de-a dreptul, iar cea mai apropiata e prima', () => {
    const tap = piece(NIGHTSTAND, above(18));
    expect(tap(middle)[0].distance).toBeGreaterThan(1000);
    expect(tap(middle, 20, 0)[0].distance).toBeGreaterThan(tap(middle, 16, 0)[0].distance);
    // piesa e tinuta de la inaltimea mijlocului ei, nu dintr-un punct de departe
    expect(tap(middle)[0].point.y).toBeCloseTo(NIGHTSTAND.h / 2, 3);
  });

  it('in camera model, podeaua din fata comodei TV roteste camera, nu muta comoda', () => {
    const aspect = SCREEN.width / SCREEN.height;
    const pose = poseFor({ ...SCREEN, bars: { top: 72, bottom: 182 }, widthM: 4.2, depthM: 3.8, heightM: 2.6, fov: 36, cutaway: true, ...viewAngles('corner', Math.PI / 4, 0, aspect) });
    const camera = new PerspectiveCamera(36, aspect, 0.05, 200), sp = Math.sin(pose.polar);
    camera.position.set(pose.distance * sp * Math.sin(pose.azimuth), pose.targetY + pose.distance * Math.cos(pose.polar), pose.distance * sp * Math.cos(pose.azimuth));
    camera.lookAt(0, pose.targetY, 0);
    camera.updateMatrixWorld();
    const tap = piece({ w: 2.04, h: 0.46, d: 0.4, y: 0 }, camera, 0, -1.68);
    expect(tap([0, 0.23, -1.48])).toHaveLength(1);
    expect(tap([0.1, 0, -0.75])).toHaveLength(0);
    expect(tap([-0.9, 0, -0.9])).toHaveLength(0);
  });
});
