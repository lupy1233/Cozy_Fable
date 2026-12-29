import { afterEach, describe, expect, it, vi } from 'vitest';
import { arSupported, openQuickLook } from './support';

/* Cine primeste butonul. In jsdom, ca in Chrome, `relList.supports('ar')` e fals: raspunsul Safari se pune de mana. */
const APPLE = 'AppleWebKit/605.1.15 (KHTML, like Gecko)', IPHONE = `Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) ${APPLE}`, MAC = `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${APPLE}`;
const phone = (tail: string) => ({ userAgent: `${IPHONE} ${tail}`, platform: 'iPhone', maxTouchPoints: 5 });
const answers = (yes: boolean) => vi.spyOn(DOMTokenList.prototype, 'supports').mockImplementation((t) => yes && t === 'ar');

describe('cine poate deschide Quick Look', () => {
  it('Safari pe iPhone si pe iPad (care se prezinta ca un Mac), dupa testul browserului', () => {
    const safari = phone('Version/18.5 Mobile/15E148 Safari/604.1'), ipad = { userAgent: `${MAC} Version/18.5 Safari/605.1.15`, platform: 'MacIntel', maxTouchPoints: 5 };
    answers(true);
    expect([arSupported(safari), arSupported(ipad)]).toEqual([true, true]);
    answers(false);
    expect([arSupported(safari), arSupported(ipad)]).toEqual([false, false]);
  });
  it('Chrome, Edge, Firefox, Google si DuckDuckGo de pe iPhone: da, chiar daca testul spune nu', () => {
    answers(false);
    for (const tail of ['CriOS/131.0 Mobile/15E148 Safari/604.1', 'EdgiOS/131.0 Mobile Safari/605', 'FxiOS/133.0 Mobile/15E148', 'GSA/345.0 Mobile/15E148 Safari/604.1', 'Version/18 Mobile/15E148 DuckDuckGo/7', 'Version/18 Mobile/15E148 Safari/604.1 Ddg/18.5']) expect(arSupported(phone(tail)), tail).toBe(true);
  });
  it('paginile deschise in alte aplicatii, calculatoarele si Android: nu, orice ar spune testul', () => {
    answers(true);
    for (const tail of ['Mobile/15E148 [FBAN/FBIOS;FBAV/490.0;FBBV/1]', 'Mobile/15E148 Instagram 360.0.0', 'Mobile/15E148 [LinkedInApp]/9.30', 'Mobile/15E148 musical_ly_38 BytedanceWebview']) expect(arSupported(phone(tail)), tail).toBe(false);
    expect(arSupported({ userAgent: `${MAC} Version/18.5 Safari/605.1.15`, platform: 'MacIntel', maxTouchPoints: 0 })).toBe(false);
    expect(arSupported({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131 Safari/537.36', platform: 'Win32', maxTouchPoints: 10 })).toBe(false);
    expect(arSupported({ userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/131 Mobile Safari/537.36', platform: 'Linux armv8l', maxTouchPoints: 5 })).toBe(false);
  });
  it('un browser fara test nu strica pagina', () => {
    vi.spyOn(DOMTokenList.prototype, 'supports').mockImplementation(() => { throw new TypeError('no'); });
    expect(arSupported(phone('Version/11.0 Mobile/15E148 Safari/604.1'))).toBe(false);
  });
});

describe('deschiderea', () => {
  afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); });
  it('o legatura rel="ar" cu exact o imagine in ea, la marime fixa, apasata o data; apoi pleaca din pagina', () => {
    vi.useFakeTimers();
    const seen: HTMLAnchorElement[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { seen.push(this); expect(this.isConnected).toBe(true); });
    openQuickLook('blob:https://exemplu.ro/1234', 'camera.usdz');
    expect(seen.length).toBe(1);
    const [a] = seen;
    expect([a.getAttribute('rel'), a.getAttribute('href'), a.getAttribute('download')]).toEqual(['ar', 'blob:https://exemplu.ro/1234#allowsContentScaling=0', 'camera.usdz']);
    expect([...a.childNodes].map((n) => n.nodeName)).toEqual(['IMG']);
    expect(a.style.display).toBe('none');
    vi.advanceTimersByTime(60_000);
    expect(document.querySelector('a')).toBeNull();
  });
});
