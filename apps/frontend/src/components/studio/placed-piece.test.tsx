import { initialPieceConfig, type StudioPiece } from '@marketplace/shared';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RoomPiece } from './placed-piece';
import { refreshShadows, shadowClock } from './studio-view';

const three = vi.hoisted(() => {
  const program = { ready: false, isReady: (): boolean => program.ready };
  return { program, state: { gl: { compile: vi.fn(), info: { programs: [program] } }, scene: {}, camera: {}, invalidate: vi.fn() } };
});
vi.mock('@react-three/fiber', () => ({ useThree: (pick: (s: typeof three.state) => unknown) => pick(three.state) }));
vi.mock('./piece-mesh', () => ({ ClosedPiece: () => <i data-testid="closed" /> }));
vi.mock('../configurator/piece3d/piece-canvas', () => ({
  PieceScene: ({ openZones, furnitureOpen }: { openZones: ReadonlySet<string>; furnitureOpen: ReadonlySet<string> }) =>
    <i data-testid="moving" data-open={openZones.size + furnitureOpen.size} />,
  slideKey: (col: number) => `s${col}`,
  zoneKey: (col: number, zone: number) => `${col}:${zone}`,
}));

const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const closed = () => screen.queryByTestId('closed') !== null;
const moving = () => screen.queryByTestId('moving');
const openParts = () => Number(moving()?.dataset.open);

function mount(kind: StudioPiece['kind']) {
  const config = initialPieceConfig(kind);
  const view = render(<RoomPiece kind={kind} config={config} open={false} />);
  return { setOpen: (open: boolean) => view.rerender(<RoomPiece kind={kind} config={config} open={open} />) };
}

describe('RoomPiece: usile deschise in camera', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // `<group>` nu e un element HTML: avertizarea jsdom nu spune nimic despre test
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    three.program.ready = false;
    three.state.gl.compile.mockClear();
    shadowClock.left = 0;
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it('tine piesa inchisa pe ecran pana cand materialele fronturilor sunt compilate', () => {
    const piece = mount('WARDROBE');
    expect([closed(), moving(), three.state.gl.compile.mock.calls.length]).toEqual([true, null, 0]);
    piece.setOpen(true);
    wait(200);
    expect(three.state.gl.compile).toHaveBeenCalledTimes(1);
    expect([closed(), openParts()]).toEqual([true, 0]);
    three.program.ready = true;
    wait(40);
    // intai un cadru cu fronturile inchise, ca deschiderea sa se vada
    expect([closed(), openParts()]).toEqual([false, 0]);
    wait(20);
    expect(openParts()).toBeGreaterThan(0);
    expect(shadowClock.left).toBeGreaterThan(1);
  });

  it('nu asteapta la nesfarsit un program care nu raspunde', () => {
    const piece = mount('WARDROBE');
    piece.setOpen(true);
    wait(4100);
    expect(closed()).toBe(false);
  });

  it('dupa inchidere revine la plasa unica si ramane asa; redeschiderea e imediata', () => {
    three.program.ready = true;
    const piece = mount('WARDROBE');
    piece.setOpen(true);
    wait(100);
    piece.setOpen(false);
    expect([closed(), openParts()]).toEqual([false, 0]);
    wait(1000);
    expect(closed()).toBe(true);
    wait(5000);
    expect([closed(), moving() !== null]).toEqual([true, true]);
    piece.setOpen(true);
    wait(60);
    expect(closed()).toBe(false);
    piece.setOpen(false);
    wait(61_000);
    expect([closed(), moving()]).toEqual([true, null]);
  });

  it('o piesa fara usi sau sertare ramane o singura plasa', () => {
    const piece = mount('TABLE');
    piece.setOpen(true);
    wait(500);
    expect([closed(), moving(), three.state.gl.compile.mock.calls.length]).toEqual([true, null, 0]);
  });

  it('o cerere scurta de umbre nu scurteaza una lunga', () => {
    refreshShadows(1.1);
    refreshShadows(0.2);
    expect(shadowClock.left).toBe(1.1);
  });
});
