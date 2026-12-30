import { act, render, renderHook } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ContextRest, useViewLife } from './context-rest';

const three = vi.hoisted(() => ({ state: {} as Record<string, unknown> }));
const card = vi.hoisted(() => ({ works: true }));
vi.mock('@/components/production3d/webgl', () => ({ probeWebGl: () => card.works }));
vi.mock('@react-three/fiber', () => ({ useThree: (pick: (s: unknown) => unknown) => pick(three.state) }));

/* o vedere cu contextul ei: ca in browser, unul pierdut nu se mai poate pierde o data */
function view() {
  let lost = false;
  const domElement = document.createElement('canvas');
  const lose = vi.fn(() => { if (lost) throw new Error('INVALID_OPERATION: loseContext: context already lost'); lost = true; });
  const gl = {
    domElement, render: vi.fn(), forceContextLoss: lose as () => void,
    getContext: () => ({ canvas: domElement, isContextLost: () => lost }),
    forceContextRestore: vi.fn(() => { lost = false; domElement.dispatchEvent(new Event('webglcontextrestored')); }),
  };
  const state = { gl, scene: {}, camera: {}, invalidate: vi.fn(), get: () => state };
  three.state = state;
  return { gl, lose };
}
const veil = createRef<HTMLDivElement>(), stuck = vi.fn();
const Rest = ({ resting }: { resting: boolean }) => <ContextRest resting={resting} veil={veil} onStuck={stuck} />;
const pass = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

beforeEach(() => { vi.useFakeTimers(); stuck.mockReset(); });
afterEach(() => { vi.useRealTimers(); });

describe('camera acoperita elibereaza placa video', () => {
  it('dupa o clipa, nu la o trecere scurta, si o cere inapoi cand se vede din nou', () => {
    const { gl, lose } = view(), page = render(<Rest resting={false} />);
    page.rerender(<Rest resting />);
    pass(200);
    page.rerender(<Rest resting={false} />);
    pass(1000);
    expect(lose).not.toHaveBeenCalled();
    page.rerender(<Rest resting />);
    pass(400);
    expect(lose).toHaveBeenCalledTimes(1);
    page.rerender(<Rest resting={false} />);
    expect(gl.forceContextRestore).toHaveBeenCalledTimes(1);
    pass(5000);
    expect(stuck).not.toHaveBeenCalled();
  });

  it('pagina parasita cat vederea se odihneste: contextul pierdut nu se mai inchide o data', () => {
    const { gl, lose } = view(), page = render(<Rest resting />);
    pass(400);
    page.unmount();
    // React Three Fiber, la jumatate de secunda dupa ce scena a iesit din pagina
    gl.forceContextLoss();
    expect(lose).toHaveBeenCalledTimes(1);
  });

  it('pagina parasita cu vederea pornita: contextul viu se inchide', () => {
    const { gl, lose } = view(), page = render(<Rest resting={false} />);
    page.unmount();
    gl.forceContextLoss();
    expect(lose).toHaveBeenCalledTimes(1);
  });
});

describe('browserul ia placa video fara sa-l fi rugat cineva', () => {
  const life = (resting = false) => renderHook((props: { resting: boolean }) => useViewLife(props.resting), { initialProps: { resting } });
  beforeEach(() => { card.works = true; });

  it('vederea pierduta se spune; cand browserul o da inapoi, mesajul pleaca fara vedere noua', () => {
    const { result } = life();
    expect(result.current).toMatchObject({ run: 0, lost: false });
    act(() => result.current.onContext(false));
    expect(result.current).toMatchObject({ run: 0, lost: true });
    act(() => result.current.onContext(true));
    expect(result.current).toMatchObject({ run: 0, lost: false });
  });

  it('deschisa cat browserul refuza orice vedere noua: o spune din prima, nu ramane o fereastra goala', () => {
    card.works = false;
    const { result } = life();
    expect(result.current).toMatchObject({ run: 0, lost: true });
    act(() => result.current.restart());
    expect(result.current).toMatchObject({ run: 1, lost: false });
  });

  it('cat vederea se odihneste, contextul il inchidem noi: nu e nimic de spus', () => {
    const { result, rerender } = life(true);
    act(() => result.current.onContext(false));
    expect(result.current.lost).toBe(false);
    rerender({ resting: false });
    expect(result.current.lost).toBe(false);
  });

  it('nu s-a mai intors: vedere noua daca browserul mai da una, altfel mesajul, cu butonul lui', () => {
    const { result } = life();
    act(() => result.current.onStuck());
    expect(result.current).toMatchObject({ run: 1, lost: false });
    card.works = false;
    act(() => result.current.onStuck());
    expect(result.current).toMatchObject({ run: 1, lost: true });
    act(() => result.current.restart());
    expect(result.current).toMatchObject({ run: 2, lost: false });
  });
});
