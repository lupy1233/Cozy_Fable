import { act, render, screen } from '@testing-library/react';
import type { SceneView } from '@marketplace/pricing';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StillStudio, useSceneStill } from './scene-still';
import { forgetStills } from './stills';

// Scena adevarata (three.js) e inlocuita: aici conteaza randul, momentul fotografiei si ce se intampla cand nu iese.
const state = vi.hoisted(() => ({
  webgl: true as boolean | null,
  drawn: [] as { room: number; nonce: number; name: string }[],
  asked: [] as { versionId: string; enabled: boolean }[],
  views: {} as Record<string, unknown>,
  /** cate un cadru: amprenta lui (0 = perete gol) */
  frame: 1,
  snapshot: true,
  shots: 0,
}));
vi.mock('@/components/production3d/webgl', () => ({ useWebGl: () => state.webgl, useOwnContext: () => true }));
vi.mock('@/hooks/use-quotes', () => ({
  useQuoteScene3d: (_quoteId: string, versionId: string, enabled: boolean) => {
    state.asked.push({ versionId, enabled });
    return { data: enabled ? state.views[versionId] : undefined, isError: enabled && state.views[versionId] === undefined };
  },
}));
interface FakeProps { view: SceneView; roomIndex: number; presetNonce: number; onSnapshot: (f: (draw?: (c: HTMLCanvasElement) => void) => null) => void; onStats: (s: { frames: () => number }) => void }
vi.mock('next/dynamic', () => ({
  default: () => function FakeScene({ view, roomIndex, presetNonce, onSnapshot, onStats }: FakeProps) {
    useEffect(() => {
      state.drawn.push({ room: roomIndex, nonce: presetNonce, name: view.rooms[roomIndex].name });
      let n = 0;
      onStats({ frames: () => ++n });
      if (state.snapshot) onSnapshot((draw) => { draw?.(document.createElement('canvas')); return null; });
    }, [view, roomIndex, presetNonce, onSnapshot, onStats]);
    return <canvas />;
  },
}));

const scene = (...names: string[]) => ({ rooms: names.map((name) => ({ name, panels: name ? [{}] : [], approximate: false })), materials: [] }) as unknown as SceneView;
function Offer({ version, rank, room = 0 }: { version: string; rank: number; room?: number }) {
  const s = useSceneStill({ quoteId: `q-${version}`, versionId: version, rank, room });
  return <p data-testid={version}>{[s.status, s.why, s.src].filter(Boolean).join(' ')}</p>;
}
const text = (id: string) => screen.getByTestId(id).textContent;
// React pune la loc ce s-a schimbat abia la sfarsitul lui act: timpul trece in pasi mici, altfel scena urmatoare ar porni abia la capat
const pass = async (ms: number) => {
  for (let left = ms; left > 0; left -= 50) await act(async () => { await vi.advanceTimersByTimeAsync(Math.min(50, left)); });
};

describe('imaginea ofertei din 3D-ul firmei', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    Object.assign(state, { webgl: true, drawn: [], asked: [], views: { a: scene('Bucătărie A', 'Dormitor A'), c: scene('Bucătărie C') }, frame: 1, snapshot: true, shots: 0 });
    vi.stubGlobal('requestIdleCallback', undefined);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({
      drawImage: () => {},
      // contrast doar cand cadrul are ceva; aceeasi amprenta = scena s-a asezat
      getImageData: () => ({ data: new Uint8ClampedArray([0, 10, 0, 255, 0, state.frame === 0 ? 10 : 100 + state.frame, 0, 255]) }),
    })) as unknown as typeof HTMLCanvasElement.prototype.getContext);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(new Blob(['x'], { type: 'image/jpeg' })));
    Object.assign(URL, { createObjectURL: () => `blob:${++state.shots}`, revokeObjectURL: () => {} });
  });
  afterEach(() => {
    act(() => forgetStills());
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('trei cereri, o singura scena odata: oferta deschisa intai, fiecare cu mobila ei; la sfarsit studioul dispare', async () => {
    render(<><Offer version="c" rank={3} /><Offer version="a" rank={0} /><StillStudio /></>);
    expect(text('a')).toBe('wait');
    await pass(300);
    expect(screen.getAllByTestId('still-studio')).toHaveLength(1);
    await pass(1500);
    expect(text('a')).toMatch(/^ready blob:/);
    expect(text('c')).toMatch(/^ready blob:/);
    expect(text('a')).not.toBe(text('c'));
    expect(state.drawn.map((d) => d.name)).toEqual(['Bucătărie A', 'Bucătărie C']);
    expect(screen.queryByTestId('still-studio')).toBeNull();
  });

  it('nu fotografiaza cat scena se mai schimba sau e goala', async () => {
    render(<><Offer version="a" rank={0} /><StillStudio /></>);
    state.frame = 0;
    await pass(700);
    expect(text('a')).toBe('wait');
    for (let i = 1; i < 6; i++) { state.frame = i; await pass(90); }
    expect(state.shots).toBe(0);
    await pass(400);
    expect(text('a')).toBe('ready blob:1');
  });

  it('o scena care nu se aseaza niciodata nu tine pagina in loc: dupa 10 secunde randul merge mai departe', async () => {
    render(<><Offer version="a" rank={0} /><Offer version="c" rank={1} /><StillStudio /></>);
    state.frame = 0;
    await pass(10_900);
    expect(text('a')).toBe('none failed');
    state.frame = 1;
    await pass(1500);
    expect(text('c')).toMatch(/^ready/);
  });

  it('three.js nu mai vine (retea): schita nu se deseneaza la nesfarsit', async () => {
    state.snapshot = false;
    render(<><Offer version="a" rank={0} /><StillStudio /></>);
    await pass(41_000);
    expect(text('a')).toBe('none failed');
    expect(screen.queryByTestId('still-studio')).toBeNull();
  });

  it('a doua camera are imaginea ei', async () => {
    const { rerender } = render(<><Offer version="a" rank={0} /><StillStudio /></>);
    await pass(1500);
    const first = text('a');
    rerender(<><Offer version="a" rank={0} room={1} /><StillStudio /></>);
    await pass(1500);
    expect(text('a')).toMatch(/^ready/);
    expect(text('a')).not.toBe(first);
    expect(state.drawn.at(-1)).toMatchObject({ room: 1, name: 'Dormitor A' });
    // inapoi la prima: e deja facuta
    rerender(<><Offer version="a" rank={0} room={0} /><StillStudio /></>);
    expect(text('a')).toBe(first);
  });

  it('fara WebGL sau cu economisirea datelor pornita nu cere nici scena, nici three.js', async () => {
    state.webgl = false;
    const { unmount } = render(<><Offer version="a" rank={0} /><StillStudio /></>);
    expect(text('a')).toBe('none webgl');
    unmount();
    state.webgl = true;
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { connection: { saveData: true } }));
    render(<><Offer version="a" rank={0} /><StillStudio /></>);
    expect(text('a')).toBe('none saver');
    await pass(500);
    expect(state.asked.some((q) => q.enabled)).toBe(false);
    expect(screen.queryByTestId('still-studio')).toBeNull();
  });

  it('3D fara nicio piesa sau scena care nu se incarca: „failed”, nu asteptare', async () => {
    state.views = { gol: scene('') };
    render(<><Offer version="gol" rank={0} /><Offer version="lipsa" rank={1} /><StillStudio /></>);
    await pass(500);
    expect(text('gol')).toBe('none failed');
    expect(text('lipsa')).toBe('none failed');
  });
});
