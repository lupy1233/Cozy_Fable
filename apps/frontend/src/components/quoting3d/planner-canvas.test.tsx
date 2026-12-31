import type { SceneView } from '@marketplace/pricing';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Children, type ReactElement, type ReactNode } from 'react';
import { PerspectiveCamera, Vector3 } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/* Tragerea unui corp in planificator, fara placa video: scena ramane goala, dar camera, imaginea si evenimentele sunt cele adevarate. */
const three = vi.hoisted(() => ({ state: null as unknown as Record<string, unknown> }));
vi.mock('@react-three/fiber', () => ({
  /* din scena se monteaza doar puntea catre camera */
  Canvas: ({ children }: { children: ReactNode }) => <>{Children.toArray(children).filter((c) => ((c as ReactElement).type as { name?: string }).name === 'ApiBridge')}</>,
  useFrame: () => {},
  useThree: (pick: (s: unknown) => unknown) => pick(three.state),
}));
vi.mock('@react-three/drei', () => ({ OrbitControls: () => null }));
vi.mock('@/components/configurator/piece3d/showroom-environment', () => ({ ShowroomEnvironment: () => null }));
vi.mock('@/components/production3d/context-watch', () => ({ ContextWatch: () => null }));
vi.mock('./scene-canvas', () => ({
  Bridges: () => null, CameraRig: () => null, RoomMeshes: () => null, RoomShell: () => null, SceneLights: () => null,
  presetPosition: () => [0, 0, 0], roomFrame: () => ({ size: 4 }),
}));
import PlannerCanvas, { type PlannerCanvasProps, type PlannerPick } from './planner-canvas';

const PLACE = { x: 0, y: 0, z: 0, rot: 0 };
const PICK = { index: 0, key: 'k1:0', box: { minX: -300, maxX: 300, minY: 0, maxY: 720, minZ: -300, maxZ: 300 }, movable: true, placement: PLACE } as unknown as PlannerPick;
/* camera incape in cadru; dreptunghiul ei se muta cand vine un raspuns AI sub scena */
let frame = { left: 0, top: 100, width: 400, height: 300 };
const scene = () => ({ rooms: [{ id: 'r', panels: [], fixtures: [], cabinets: [] }], materials: [] }) as unknown as SceneView;
const resolve = () => vi.fn((_key: string, p: { x: number; z: number }) => ({ ...PLACE, x: Math.round(p.x), z: Math.round(p.z) }) as never);
const commit = () => vi.fn((_key: string, _place: unknown) => true);
const props = (over: Partial<PlannerCanvasProps>): PlannerCanvasProps => ({
  view: scene(), roomIndex: 0, preset: 'ISO', presetNonce: 0, quality: 'performance', byCategory: false, picks: [PICK], selectedKey: null, warnKeys: new Set(), editable: true,
  onSelect: () => {}, resolve: resolve(), onCommit: commit(), ...over,
}) as PlannerCanvasProps;

beforeEach(() => {
  frame = { left: 0, top: 100, width: 400, height: 300 };
  const camera = new PerspectiveCamera(40, 400 / 300, 0.05, 80);
  camera.position.set(0, 2.4, 4);
  camera.lookAt(0, 0.36, 0);
  camera.updateMatrixWorld(true);
  const dom = document.createElement('canvas');
  dom.getBoundingClientRect = () => ({ ...frame, right: frame.left + frame.width, bottom: frame.top + frame.height, x: frame.left, y: frame.top, toJSON: () => null }) as DOMRect;
  three.state = { camera, gl: { domElement: dom }, controls: { enabled: true }, invalidate: () => {} };
});
afterEach(cleanup);

const area = () => screen.getByTestId('planner-drag');
const at = (x: number, y: number) => ({ clientX: x, clientY: y, button: 0, pointerId: 1, isPrimary: true });
const second = (x: number, y: number) => ({ ...at(x, y), pointerId: 2, isPrimary: false });
/** mijlocul unui corp, pe ecran */
const onScreen = ({ box: b }: PlannerPick): [number, number] => {
  const v = new Vector3((b.minX + b.maxX) / 2000, (b.minY + b.maxY) / 2000, (b.minZ + b.maxZ) / 2000).project(three.state.camera as PerspectiveCamera);
  return [frame.left + ((v.x + 1) / 2) * frame.width, frame.top + ((1 - v.y) / 2) * frame.height];
};
const [X, Y] = [200, 250];   // mijlocul imaginii, deasupra corpului

describe('tragerea unui corp', () => {
  it('se socoteste pana la capat in imaginea de la apasare, si cand scena se muta sub deget', () => {
    const place = (shift: boolean) => {
      const onCommit = commit();
      frame = { ...frame, top: 100, height: 300 };
      render(<PlannerCanvas {...props({ onCommit })} />);
      fireEvent.pointerDown(area(), at(X, Y));
      fireEvent.pointerMove(window, at(X + 20, Y));
      if (shift) frame = { ...frame, top: 40, height: 260 };        // raspunsul AI: chatul creste, scena urca si se scurteaza
      fireEvent.pointerMove(window, at(X + 40, Y));
      fireEvent.pointerUp(window, at(X + 40, Y));
      cleanup();
      return onCommit.mock.calls;
    };
    const still = place(false);
    expect(still).toHaveLength(1);
    expect((still[0][1] as { x: number }).x).toBeGreaterThan(100);
    expect(place(true)).toEqual(still);
  });

  it('dupa o editare venita in timpul tragerii, locul se afla si se scrie pe scena de acum, si daca degetul nu s-a mai miscat', () => {
    const before = { resolve: resolve(), onCommit: commit() }, after = { resolve: resolve(), onCommit: commit() };
    const { rerender } = render(<PlannerCanvas {...props(before)} />);
    fireEvent.pointerDown(area(), at(X, Y));
    fireEvent.pointerMove(window, at(X + 40, Y));
    const [, want] = before.resolve.mock.calls.at(-1)!;
    rerender(<PlannerCanvas {...props(after)} />);                  // alta scena, alte functii
    fireEvent.pointerUp(window, at(X + 40, Y));
    expect(before.onCommit).not.toHaveBeenCalled();
    expect(after.resolve.mock.calls).toEqual([['k1:0', want]]);
    expect(after.onCommit).toHaveBeenCalledTimes(1);
    expect(after.onCommit.mock.calls[0]).toEqual(['k1:0', { ...PLACE, x: Math.round(want.x), z: Math.round(want.z) }]);
  });

  it('al doilea deget nu trage alt corp si nu hotaraste locul celui tras', () => {
    const other = { ...PICK, index: 1, key: 'k2:0', box: { ...PICK.box, minX: 500, maxX: 1100 } } as PlannerPick;
    const place = (fingers: 1 | 2) => {
      const onCommit = commit(), onSelect = vi.fn();
      render(<PlannerCanvas {...props({ onCommit, onSelect, picks: [PICK, other] })} />);
      const [x2, y2] = onScreen(other);
      fireEvent.pointerDown(area(), at(X, Y));
      if (fingers === 2) fireEvent.pointerDown(area(), second(x2, y2));
      fireEvent.pointerMove(window, at(X + 40, Y));
      if (fingers === 2) {
        fireEvent.pointerMove(window, second(x2 + 60, y2));
        fireEvent.pointerUp(window, second(x2 + 60, y2));
        expect(onCommit).not.toHaveBeenCalled();                    // primul deget inca trage
      }
      fireEvent.pointerUp(window, at(X + 40, Y));
      cleanup();
      return [onCommit.mock.calls, onSelect.mock.calls];
    };
    const one = place(1);
    expect(one[0]).toHaveLength(1);
    expect(place(2)).toEqual(one);
  });

  it('vederea inchisa in timpul tragerii: se scrie ultimul loc vazut, nu cel de sub degetul de peste lista', () => {
    const onCommit = commit(), place = resolve();
    const { unmount } = render(<PlannerCanvas {...props({ onCommit, resolve: place })} />);
    fireEvent.pointerDown(area(), at(X, Y));
    fireEvent.pointerMove(window, at(X + 20, Y));
    const seen = place.mock.results.at(-1)!.value;
    unmount();
    fireEvent.pointerMove(window, at(X + 120, Y));
    fireEvent.pointerUp(window, at(X + 120, Y));
    expect(onCommit.mock.calls).toEqual([['k1:0', seen]]);
  });

  it('o apasare fara miscare doar alege corpul; una intrerupta nu scrie nimic', () => {
    const onSelect = vi.fn(), onCommit = commit();
    render(<PlannerCanvas {...props({ onSelect, onCommit })} />);
    fireEvent.pointerDown(area(), at(X, Y));
    fireEvent.pointerUp(window, at(X + 1, Y));
    expect(onSelect.mock.calls).toEqual([['k1:0']]);
    fireEvent.pointerDown(area(), at(X, Y));
    fireEvent.pointerMove(window, at(X + 40, Y));
    fireEvent.pointerCancel(window, at(X + 40, Y));
    expect(onCommit).not.toHaveBeenCalled();
    expect((three.state.controls as { enabled: boolean }).enabled).toBe(true);
  });
});
