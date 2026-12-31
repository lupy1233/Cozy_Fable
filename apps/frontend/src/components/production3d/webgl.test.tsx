import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import { useRef } from 'react';
import { WebGLExtensions } from 'three/src/renderers/webgl/WebGLExtensions.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { probeWebGl, useOwnContext, useWebGl } from './webgl';

/* Productie — corpul si camera isi schimba locul in pagina: a doua scena porneste abia dupa ce prima si-a inchis contextul grafic. */

const lose = vi.fn();
function Scene({ id, started = true }: { id: string; started?: boolean }) {
  const box = useRef<HTMLDivElement>(null), free = useOwnContext(box);
  /* three pune semnul lui pe canvasul caruia i-a facut un context */
  return <div ref={box}>{free ? <canvas data-testid={id} data-engine={started ? 'three.js' : undefined} /> : <span>{`${id} asteapta`}</span>}</div>;
}
const leave = (canvas: HTMLElement) => act(() => { canvas.dispatchEvent(new Event('webglcontextlost')); });

beforeEach(() => { vi.useFakeTimers(); lose.mockReset(); HTMLCanvasElement.prototype.getContext = vi.fn(() => ({ getExtension: () => ({ loseContext: lose }) })) as never; });
afterEach(() => { cleanup(); act(() => { vi.runAllTimers(); }); vi.useRealTimers(); });

describe('are browserul placa video?', () => {
  it('doar cu WebGL2 (three nu mai porneste cu cel vechi), iar contextul de proba se inchide', () => {
    const asked: string[] = [], only = (kind: string | null) => { HTMLCanvasElement.prototype.getContext = vi.fn((k: string) => { asked.push(k); return k === kind ? { getExtension: () => ({ loseContext: lose }) } : null; }) as never; };
    only('webgl');
    expect(probeWebGl()).toBe(false);
    only(null);
    expect(probeWebGl()).toBe(false);
    expect(lose).not.toHaveBeenCalled();
    only('webgl2');
    expect(probeWebGl()).toBe(true);
    expect(lose).toHaveBeenCalledTimes(1);
    expect(new Set(asked)).toEqual(new Set(['webgl2']));
    HTMLCanvasElement.prototype.getContext = vi.fn(() => { throw new Error('oprit'); }) as never;
    expect(probeWebGl()).toBe(false);
  });
});

describe('browserul e intrebat la fiecare vedere noua', () => {
  it('dupa ce placa video a cazut de mai multe ori, vederea deschisa atunci afla ca nu se poate, iar cea deschisa mai tarziu ca se poate din nou', () => {
    let works = true;
    const ask = vi.fn(() => (works ? { getExtension: () => ({ loseContext: lose }) } : null));
    HTMLCanvasElement.prototype.getContext = ask as never;
    vi.setSystemTime(0); vi.advanceTimersByTime(5000);
    const first = renderHook(() => useWebGl()), together = renderHook(() => useWebGl());
    /* doua vederi aparute deodata: o singura proba */
    expect([first.result.current, together.result.current, ask.mock.calls.length]).toEqual([true, true, 1]);
    works = false;
    act(() => { vi.advanceTimersByTime(2000); });
    const during = renderHook(() => useWebGl());
    expect(during.result.current).toBe(false);
    /* raspunsul unei vederi deja in pagina nu se schimba sub ea: caderea o spune vederea insasi */
    first.rerender();
    expect(first.result.current).toBe(true);
    works = true;
    act(() => { vi.advanceTimersByTime(120_000); });
    expect(renderHook(() => useWebGl()).result.current).toBe(true);
  });
});

describe('un singur context grafic viu', () => {
  it('cine pleaca isi inchide contextul pe loc; cine vine asteapta sa fie inchis', () => {
    const view = render(<Scene key="a" id="corp" />);
    const first = screen.getByTestId('corp');
    view.rerender(<Scene key="b" id="camera" />);
    expect(screen.getByText('camera asteapta')).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(0); });
    expect(lose).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('camera')).toBeNull();
    leave(first);
    expect(screen.getByTestId('camera')).toBeInTheDocument();
  });

  it('daca browserul nu mai spune ca l-a inchis, asteptarea are un capat', () => {
    const view = render(<Scene key="a" id="corp" />);
    view.rerender(<Scene key="b" id="camera" />);
    act(() => { vi.advanceTimersByTime(800); });
    expect(screen.queryByTestId('camera')).toBeNull();
    act(() => { vi.advanceTimersByTime(200); });
    expect(screen.getByTestId('camera')).toBeInTheDocument();
  });

  it('o scena care nu a pornit niciodata (fila ascunsa) nu tine pe nimeni in loc si nu primeste un context doar ca sa il piarda', () => {
    const view = render(<Scene key="a" id="corp" started={false} />);
    view.rerender(<Scene key="b" id="camera" />);
    expect(screen.getByTestId('camera')).toBeInTheDocument();
    expect(HTMLCanvasElement.prototype.getContext).not.toHaveBeenCalled();
  });

  it('three mai inchide o data contextul, dupa jumatate de secunda: gaseste extensia si nu scrie in consola ca browserul nu o are', () => {
    /* ca in browser: un canvas are un singur context, iar unul pierdut raspunde null la orice extensie */
    let lost = false;
    const ask = vi.fn((name: string) => (lost ? null : name === 'WEBGL_lose_context' ? { loseContext: () => { lost = true; lose(); } } : {}));
    const gl = { getExtension: ask };
    HTMLCanvasElement.prototype.getContext = vi.fn(() => gl) as never;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(<Scene id="editor" />).unmount();
    act(() => { vi.advanceTimersByTime(500); });
    /* WebGLRenderer.forceContextLoss, chemat de React Three Fiber cand scena a iesit din pagina */
    new WebGLExtensions(gl as never).get('WEBGL_lose_context').loseContext();
    expect(warn).not.toHaveBeenCalled();
    expect(lose).toHaveBeenCalledTimes(1);
    /* despre celelalte extensii raspunde tot browserul */
    expect(gl.getExtension('EXT_texture_filter_anisotropic')).toBeNull();
    expect(ask).toHaveBeenLastCalledWith('EXT_texture_filter_anisotropic');
    warn.mockRestore();
  });
});
