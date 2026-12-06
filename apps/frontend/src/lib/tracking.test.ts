import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  clearTrackingCookies,
  leavingTrackedArea,
  resetTrackingForTests,
  syncTracking,
  trackersLoaded,
} from './tracking';
import type { TrackingConfig } from './tracking-config';

const ALL: TrackingConfig = { gaId: 'G-AB12CD34EF', adsId: 'AW-123456789', pixelId: '123456789012' };
const NONE: TrackingConfig = { gaId: null, adsId: null, pixelId: null };
const YES = { statistics: true, marketing: true };
const NO = { statistics: false, marketing: false };

const scripts = () => [...document.head.querySelectorAll('script')].map((s) => s.src);
// apelurile gtag ajung in dataLayer ca obiecte `arguments`
const gtagCalls = () => (window.dataLayer ?? []).map((entry) => Array.from(entry as ArrayLike<unknown>));
const fbqCalls = () => (window.fbq?.queue ?? []).map((entry) => Array.from(entry as ArrayLike<unknown>));
const gaDisabled = () => (window as unknown as Record<string, unknown>)['ga-disable-G-AB12CD34EF'];
const cookieNames = () =>
  document.cookie
    .split(';')
    .map((part) => part.split('=')[0].trim())
    .filter(Boolean);

const originalPushState = window.history.pushState;
const originalReplaceState = window.history.replaceState;

function cleanPage() {
  resetTrackingForTests();
  document.head.querySelectorAll('script').forEach((s) => s.remove());
  delete window.dataLayer;
  delete window.gtag;
  delete window.fbq;
  delete window._fbq;
  delete (window as unknown as Record<string, unknown>)['ga-disable-G-AB12CD34EF'];
  for (const name of cookieNames()) document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
  window.history.pushState = originalPushState;
  window.history.replaceState = originalReplaceState;
  window.history.replaceState(null, '', '/ro');
}

describe('syncTracking', () => {
  beforeEach(cleanPage);
  afterEach(cleanPage);

  it('fara acord nu se incarca nimic de la terti', () => {
    expect(syncTracking(ALL, null, '/')).toBe('idle');
    expect(syncTracking(ALL, NO, '/partners')).toBe('idle');
    expect(scripts()).toEqual([]);
    expect(window.gtag).toBeUndefined();
    expect(window.fbq).toBeUndefined();
    expect(trackersLoaded()).toBe(false);
  });

  it('fara ID-uri configurate acordul nu incarca nimic', () => {
    expect(syncTracking(NONE, YES, '/')).toBe('idle');
    expect(scripts()).toEqual([]);
  });

  it('cu acord complet, pe o pagina publica, porneste Google (cu starea de consimtamant) si Meta', () => {
    expect(syncTracking(ALL, YES, '/ro/partners')).toBe('active');
    expect(scripts()).toEqual([
      'https://www.googletagmanager.com/gtag/js?id=G-AB12CD34EF',
      'https://connect.facebook.net/en_US/fbevents.js',
    ]);
    const calls = gtagCalls();
    expect(calls[0]).toEqual([
      'consent',
      'default',
      { analytics_storage: 'granted', ad_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'granted' },
    ]);
    expect(calls[1][0]).toBe('js');
    expect(calls.slice(2)).toEqual([
      ['config', 'G-AB12CD34EF'],
      ['config', 'AW-123456789'],
    ]);
    expect(window.fbq?.disablePushState).toBe(true);
    expect(fbqCalls()).toEqual([
      ['set', 'autoConfig', false, '123456789012'],
      ['consent', 'grant'],
      ['init', '123456789012'],
      ['track', 'PageView'],
    ]);
    expect(gaDisabled()).toBe(false);
  });

  it('doar statistici: Google Analytics porneste, publicitatea ramane refuzata si Meta nu se incarca', () => {
    expect(syncTracking(ALL, { statistics: true, marketing: false }, '/')).toBe('active');
    expect(scripts()).toEqual(['https://www.googletagmanager.com/gtag/js?id=G-AB12CD34EF']);
    const calls = gtagCalls();
    expect(calls[0][2]).toEqual({
      analytics_storage: 'granted',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
    });
    expect(calls.filter((c) => c[0] === 'config')).toEqual([['config', 'G-AB12CD34EF']]);
    expect(window.fbq).toBeUndefined();
  });

  it('doar publicitate: Analytics nu primeste config', () => {
    expect(syncTracking(ALL, { statistics: false, marketing: true }, '/')).toBe('active');
    expect(scripts()[0]).toBe('https://www.googletagmanager.com/gtag/js?id=AW-123456789');
    expect(gtagCalls().filter((c) => c[0] === 'config')).toEqual([['config', 'AW-123456789']]);
  });

  it('pe o pagina din afara celor publice nu porneste nimic, chiar cu acord', () => {
    for (const path of ['/ro/login', '/requests/new', '/dashboard', '/company/wallet', '/partners/firma-x']) {
      expect(syncTracking(ALL, YES, path)).toBe('idle');
    }
    expect(scripts()).toEqual([]);
  });

  it('acordul largit pe aceeasi pagina actualizeaza consimtamantul si adauga uneltele noi, o singura data', () => {
    syncTracking(ALL, { statistics: true, marketing: false }, '/');
    expect(syncTracking(ALL, YES, '/')).toBe('active');
    expect(syncTracking(ALL, YES, '/')).toBe('active');
    const calls = gtagCalls();
    expect(calls.filter((c) => c[0] === 'consent' && c[1] === 'update')).toEqual([
      [
        'consent',
        'update',
        { analytics_storage: 'granted', ad_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'granted' },
      ],
    ]);
    expect(calls.filter((c) => c[0] === 'config')).toEqual([
      ['config', 'G-AB12CD34EF'],
      ['config', 'AW-123456789'],
    ]);
    expect(scripts().filter((src) => src.includes('googletagmanager'))).toHaveLength(1);
    expect(scripts().filter((src) => src.includes('facebook'))).toHaveLength(1);
  });

  it('Meta primeste o afisare la fiecare pagina publica noua, nu la aceeasi pagina', () => {
    syncTracking(ALL, YES, '/');
    syncTracking(ALL, YES, '/');
    syncTracking(ALL, YES, '/ro/partners');
    expect(fbqCalls().filter((c) => c[0] === 'track')).toEqual([
      ['track', 'PageView'],
      ['track', 'PageView'],
    ]);
  });

  it('iesirea din paginile publice cu uneltele incarcate cere reincarcarea si opreste Analytics', () => {
    syncTracking(ALL, YES, '/');
    document.cookie = '_ga=GA1.1.1.1; path=/';
    expect(syncTracking(ALL, YES, '/ro/requests/new')).toBe('reload');
    expect(gaDisabled()).toBe(true);
    // acordul e inca valabil: cookie-urile raman
    expect(cookieNames()).toContain('_ga');
  });

  it('garda de istoric opreste Analytics inainte ca tagul sa vada o adresa din afara celor publice', () => {
    syncTracking(ALL, YES, '/');
    expect(gaDisabled()).toBe(false);
    window.history.pushState(null, '', '/ro/requests/new');
    expect(gaDisabled()).toBe(true);
    window.history.pushState(null, '', '/ro/partners');
    expect(gaDisabled()).toBe(false);
    window.history.replaceState(null, '', '/ro/login');
    expect(gaDisabled()).toBe(true);
  });

  it('retragerea acordului sterge cookie-urile noastre, retrage acordul Meta si cere reincarcarea', () => {
    syncTracking(ALL, YES, '/');
    for (const name of ['_ga', '_ga_AB12CD34EF', '_gcl_au', '_fbp', '_fbc', 'NEXT_LOCALE']) {
      document.cookie = `${name}=x; path=/`;
    }
    expect(syncTracking(ALL, NO, '/')).toBe('reload');
    expect(cookieNames()).toEqual(['NEXT_LOCALE']);
    expect(gaDisabled()).toBe(true);
    expect(fbqCalls().at(-1)).toEqual(['consent', 'revoke']);
  });

  it('retragerea unei singure categorii sterge doar cookie-urile ei', () => {
    syncTracking(ALL, YES, '/');
    for (const name of ['_ga', '_gcl_au', '_fbp']) document.cookie = `${name}=x; path=/`;
    expect(syncTracking(ALL, { statistics: true, marketing: false }, '/')).toBe('reload');
    expect(cookieNames()).toEqual(['_ga']);
  });

  it('fara acord valabil, cookie-urile ramase de la o vizita anterioara se sterg la prima pagina', () => {
    document.cookie = '_ga=x; path=/';
    document.cookie = '_fbp=x; path=/';
    expect(syncTracking(ALL, null, '/ro/login')).toBe('idle');
    expect(cookieNames()).toEqual([]);
  });
});

describe('clearTrackingCookies', () => {
  beforeEach(cleanPage);

  it('nu atinge cookie-urile necesare', () => {
    for (const name of ['NEXT_LOCALE', 'mm_session', '_gat_x', '_gac_1', '_gab']) document.cookie = `${name}=x; path=/`;
    clearTrackingCookies({ statistics: true, marketing: true });
    expect(cookieNames().sort()).toEqual(['NEXT_LOCALE', '_gab', 'mm_session']);
  });
});

describe('leavingTrackedArea', () => {
  const ORIGIN = window.location.origin;

  // Raspunsul se calculeaza in faza de captura, ca in aplicatie; apoi oprim actiunea implicita
  // (jsdom nu stie sa navigheze).
  function click(html: string, init: MouseEventInit = {}): string | null {
    document.body.innerHTML = html;
    const target = document.body.querySelector('[data-target]')!;
    let result: string | null = null;
    const capture = (event: MouseEvent) => {
      result = leavingTrackedArea(event, ORIGIN);
      event.preventDefault();
    };
    document.addEventListener('click', capture, true);
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init }));
    document.removeEventListener('click', capture, true);
    return result;
  }

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('un link intern spre o pagina din afara celor publice cere navigare completa', () => {
    expect(click('<a href="/ro/requests/new"><span data-target>Cere oferte</span></a>')).toBe(
      `${ORIGIN}/ro/requests/new`,
    );
    expect(click('<a data-target href="/ro/login?redirect=%2Fdashboard">Login</a>')).toBe(
      `${ORIGIN}/ro/login?redirect=%2Fdashboard`,
    );
  });

  it('linkurile intre pagini publice si ancorele raman navigari obisnuite', () => {
    expect(click('<a data-target href="/ro/partners">Firme</a>')).toBeNull();
    expect(click('<a data-target href="/ro/terms#law">Sectiune</a>')).toBeNull();
    expect(click('<a data-target href="/en">English</a>')).toBeNull();
  });

  it('linkurile externe, in tab nou, de descarcare si clickurile cu taste raman neatinse', () => {
    expect(click('<a data-target href="https://example.com/x">Extern</a>')).toBeNull();
    expect(click('<a data-target href="mailto:contact@example.com">Mail</a>')).toBeNull();
    expect(click('<a data-target target="_blank" href="/ro/login">Tab nou</a>')).toBeNull();
    expect(click('<a data-target download href="/ro/login">Fisier</a>')).toBeNull();
    expect(click('<a data-target href="/ro/login">Ctrl</a>', { ctrlKey: true })).toBeNull();
    expect(click('<a data-target href="/ro/login">Mijloc</a>', { button: 1 })).toBeNull();
    expect(click('<button data-target>Buton</button>')).toBeNull();
  });

  it('un click deja tratat de altcineva ramane neatins', () => {
    document.body.innerHTML = '<a data-target href="/ro/login">Login</a>';
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    event.preventDefault();
    document.body.querySelector('[data-target]')!.dispatchEvent(event);
    expect(leavingTrackedArea(event, ORIGIN)).toBeNull();
  });
});
