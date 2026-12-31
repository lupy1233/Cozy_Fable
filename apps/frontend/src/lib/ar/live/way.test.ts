import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mayOpenLive } from './way';

/* Cine e intrebat daca poate deschide camera din pagina si cand apare raspunsul. */
const TAIL = 'AppleWebKit/537.36 (KHTML, like Gecko)', PIXEL = `Mozilla/5.0 (Linux; Android 15; Pixel 9) ${TAIL} Chrome/149.0.0.0 Mobile Safari/537.36`;
const xr = { isSessionSupported: async () => true } as unknown as XRSystem;
const nav = (userAgent: string, more: { xr?: XRSystem; maxTouchPoints?: number } = {}) => ({ userAgent, maxTouchPoints: 5, xr, ...more });

describe('cine e intrebat', () => {
  it('Chrome si Samsung Internet pe telefon, si o tableta care cere paginile de calculator', () => {
    for (const agent of [PIXEL, `Mozilla/5.0 (Linux; Android 15; SAMSUNG SM-S921B) ${TAIL} SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36`, `Mozilla/5.0 (X11; Linux x86_64) ${TAIL} Chrome/149.0.0.0 Safari/537.36`]) expect(mayOpenLive(nav(agent)), agent).toBe(true);
  });
  it('nu: fara WebXR, calculatoare (si cele cu ecran tactil), iPhone si iPad, castile, paginile din alte aplicatii', () => {
    expect(mayOpenLive(nav(PIXEL, { xr: undefined }))).toBe(false);
    expect(mayOpenLive(nav(`Mozilla/5.0 (X11; Linux x86_64) ${TAIL} Chrome/149.0.0.0 Safari/537.36`, { maxTouchPoints: 0 }))).toBe(false);
    for (const agent of [
      `Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${TAIL} Chrome/149.0.0.0 Safari/537.36`, `Mozilla/5.0 (X11; CrOS x86_64 16000.0.0) ${TAIL} Chrome/149.0.0.0 Safari/537.36`,
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/26.0 Safari/605.1.15', 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Mobile/15E148 Safari/604.1',
      `Mozilla/5.0 (Linux; Android 14; Quest 3) ${TAIL} OculusBrowser/40.0 Chrome/140.0.0.0 VR Safari/537.36`,
      `${PIXEL} [FB_IAB/FB4A;FBAV/490.0;]`, `${PIXEL} Instagram 360.0.0`, `Mozilla/5.0 (Linux; Android 15; Pixel 9; wv) ${TAIL} Version/4.0 Chrome/149.0.0.0 Mobile Safari/537.36`,
    ]) expect(mayOpenLive(nav(agent)), agent).toBe(false);
  });
});

describe('raspunsul', () => {
  const phone = (asked: (mode: string) => Promise<boolean>) => {
    vi.stubGlobal('navigator', { userAgent: PIXEL, maxTouchPoints: 5, xr: { isSessionSupported: asked } });
  };
  beforeEach(() => { vi.resetModules(); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('vine mai tarziu: pana atunci fals, apoi adevarat pentru toate butoanele, dintr-o singura intrebare', async () => {
    let say = (_: boolean) => {};
    const asked = vi.fn((_: string) => new Promise<boolean>((done) => { say = done; }));
    phone(asked);
    const { useLiveAr } = await import('./way');
    const one = renderHook(() => useLiveAr()), two = renderHook(() => useLiveAr());
    expect([one.result.current, two.result.current]).toEqual([false, false]);
    await act(async () => { say(true); });
    expect([one.result.current, two.result.current]).toEqual([true, true]);
    expect(renderHook(() => useLiveAr()).result.current).toBe(true);
    expect(asked.mock.calls).toEqual([['immersive-ar']]);
  });
  it('nu sau eroare: ramane fara buton', async () => {
    for (const reply of [async () => false, async () => { throw new DOMException('policy', 'SecurityError'); }]) {
      vi.resetModules();
      phone(reply);
      const { useLiveAr } = await import('./way'), { result } = renderHook(() => useLiveAr());
      await act(async () => {});
      expect(result.current).toBe(false);
    }
  });
  it('pe calculator browserul nici nu e intrebat', async () => {
    const asked = vi.fn(async () => true);
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/149.0.0.0 Safari/537.36', maxTouchPoints: 10, xr: { isSessionSupported: asked } });
    const { useLiveAr } = await import('./way');
    renderHook(() => useLiveAr());
    await act(async () => {});
    expect(asked).not.toHaveBeenCalled();
  });
});
