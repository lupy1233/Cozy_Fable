import { act, cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { PerspectiveCamera, Vector3 } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { presetView } from '@/components/quoting3d/room-view';
import { followSpread, roomView } from './room-camera';
import { FLIGHT_MS, RoomFlights, type RoomFlightsProps } from './room-flights';
import { fromProduction } from './room-production';
import { RoomScene } from './room-scene';
import { SAMPLE_VISUALS, sampleModel, sampleScene } from './sample-model';

/* Drumurile privirii, fara WebGL: `useThree` da camera si comenzile de mai jos, iar `useFrame` e chemat de mana. CameraRig lipseste,
   deci privirea dintr-o vedere o asaza testul. */
const fiber = vi.hoisted(() => ({ state: {} as Record<string, unknown>, frame: () => undefined as void }));
vi.mock('@react-three/fiber', () => ({ useThree: (pick: (s: unknown) => unknown) => pick(fiber.state), useFrame: (f: () => void) => { fiber.frame = f; } }));

const { rooms: [made], view: { rooms: [room] } } = sampleScene(), scene = new RoomScene(fromProduction(sampleModel(), made, SAMPLE_VISUALS)), high = scene.model.cabinets.findIndex((c) => c.box.min[1] > 1200);
const camera = new PerspectiveCamera(), controls = { target: new Vector3(), update: () => undefined, addEventListener: () => undefined, removeEventListener: () => undefined };
type Pose = { position: Vector3; target: Vector3 };
const view = (preset: 'corner' | 'front', aspect: number): Pose => { const p = presetView(room, preset, aspect); return { position: new Vector3(...p.position), target: new Vector3(...p.target) }; };
const put = (p: Pose) => { camera.position.copy(p.position); controls.target.copy(p.target); };
const at = (p: Pose) => { expect(camera.position.distanceTo(p.position)).toBeLessThan(0.01); expect(controls.target.distanceTo(p.target)).toBeLessThan(0.01); };
const wait = (ms: number) => { for (let t = 0; t < ms; t += 20) { vi.advanceTimersByTime(20); fiber.frame(); } };
const size = (width: number, height: number) => { fiber.state = { ...fiber.state, size: { width, height } }; };
function open(first: Partial<RoomFlightsProps> = {}) {
  let props: RoomFlightsProps = { scene, plan: room, preset: 'corner', nonce: 0, apart: 0, cabinet: null, ...first };
  const shown = render(createElement(RoomFlights, props));
  return (next: Partial<RoomFlightsProps>) => { props = { ...props, ...next }; act(() => shown.rerender(createElement(RoomFlights, props))); };
}

describe('drumurile privirii spre un corp si inapoi', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['performance'] }); fiber.state = { camera, controls, invalidate: () => undefined }; size(1000, 1000); put(view('corner', 1)); });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it('corpul ramas singur e adus aproape, apoi privirea revine unde era omul', () => {
    const set = open();
    wait(FLIGHT_MS);
    const mine = { position: new Vector3(3, 2, 5), target: new Vector3(1, 1, 0) };
    put(mine);
    set({ cabinet: high }); wait(FLIGHT_MS + 40); at(roomView(scene, 'corner', 1, high));
    set({ cabinet: null }); wait(FLIGHT_MS + 40); at(mine);
  });
  it('imaginea pornita din nou cu un corp singur: inapoi se vede camera din vederea aleasa', () => {
    /* imaginea noua: camera e la locul ei, dar comenzile privesc inca spre zero */
    put({ position: view('corner', 1).position, target: new Vector3() });
    const set = open({ cabinet: high });
    wait(2 * FLIGHT_MS); at(roomView(scene, 'corner', 1, high));
    set({ cabinet: null }); wait(FLIGHT_MS + 40); at(view('corner', 1));
  });
  it('ecranul intors cat corpul e singur: camera revine incadrata pentru noua forma', () => {
    const set = open();
    wait(FLIGHT_MS); set({ cabinet: high }); wait(FLIGHT_MS + 40);
    size(500, 1000); set({}); wait(FLIGHT_MS + 40); at(roomView(scene, 'corner', 0.5, high));
    set({ cabinet: null }); wait(FLIGHT_MS + 40); at(view('corner', 0.5));
  });
  it('o vedere ceruta chiar inainte: inapoi se merge la ea, nu undeva pe drum', () => {
    const set = open();
    wait(FLIGHT_MS); set({ preset: 'front', nonce: 1 }); wait(100);
    set({ cabinet: high }); wait(FLIGHT_MS + 40); set({ cabinet: null }); wait(FLIGHT_MS + 40);
    at(view('front', 1));
  });
  it('glisorul tras in timpul drumului nu lasa corpul departe', () => {
    const set = open();
    wait(FLIGHT_MS); set({ cabinet: high }); wait(200); set({ apart: 0.4 }); wait(FLIGHT_MS + 40);
    const near = roomView(scene, 'corner', 1, high), level = near.target.y;
    for (const p of [near.position, near.target]) followSpread(room, p, 0, 0.4, level);
    at(near);
  });
});
