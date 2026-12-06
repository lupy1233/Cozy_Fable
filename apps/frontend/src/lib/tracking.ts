import type { ConsentChoice } from './consent';
import { isTrackedPath, stripLocale, type TrackingConfig } from './tracking-config';

// Incarcarea uneltelor de statistici si de publicitate (hotarare PO 2026-12-04).
// Reguli, in ordinea in care conteaza:
//  1. Nimic nu se incarca fara acordul vizitatorului pentru categoria respectiva (lib/consent.ts).
//  2. Uneltele pornesc doar pe paginile publice din TRACKED_PATHS. La iesirea din ele pagina se
//     incarca din nou, complet, fara unelte: in cont nu ruleaza niciun cod de publicitate.
//  3. La retragerea acordului se sterg cookie-urile puse de site-ul nostru si pagina se reincarca.
// Scripturile se adauga cu createElement dintr-un script cu nonce → trec de CSP prin 'strict-dynamic';
// hosturile pentru connect/img/frame sunt in lib/csp.ts.

type Gtag = (...args: unknown[]) => void;
type Fbq = ((...args: unknown[]) => void) & {
  callMethod?: (...args: unknown[]) => void;
  queue: unknown[];
  push: unknown;
  loaded: boolean;
  version: string;
  disablePushState?: boolean;
};

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: Gtag;
    fbq?: Fbq;
    _fbq?: Fbq;
  }
}

const GTAG_SRC = 'https://www.googletagmanager.com/gtag/js?id=';
const FBEVENTS_SRC = 'https://connect.facebook.net/en_US/fbevents.js';

type State = {
  google: boolean;
  gaConfigured: boolean;
  adsConfigured: boolean;
  meta: boolean;
  granted: ConsentChoice;
  historyGuarded: boolean;
  lastPath: string | null;
};

const initialState = (): State => ({
  google: false,
  gaConfigured: false,
  adsConfigured: false,
  meta: false,
  granted: { statistics: false, marketing: false },
  historyGuarded: false,
  lastPath: null,
});

let state = initialState();

// doar pentru teste: starea modulului nu supravietuieste intre cazuri
export function resetTrackingForTests(): void {
  state = initialState();
}

export function trackersLoaded(): boolean {
  return state.google || state.meta;
}

function injectScript(src: string): void {
  const el = document.createElement('script');
  el.async = true;
  el.src = src;
  document.head.appendChild(el);
}

// Documentat de Google: cu window['ga-disable-<ID>'] = true, tagul nu mai pune cookie-uri si nu mai trimite date.
function setGoogleAnalyticsDisabled(config: TrackingConfig, disabled: boolean): void {
  if (!config.gaId) return;
  (window as unknown as Record<string, unknown>)[`ga-disable-${config.gaId}`] = disabled;
}

// Google Analytics trimite singur o afisare la fiecare schimbare de adresa (pushState). Garda pune
// indicatorul de oprire INAINTE ca tagul sa reactioneze, cand noua adresa nu e o pagina publica.
// Se instaleaza inaintea scriptului Google, deci ramane dedesubtul invelisului pus de el.
function guardHistory(config: TrackingConfig): void {
  if (state.historyGuarded || !config.gaId) return;
  state.historyGuarded = true;
  const apply = () => setGoogleAnalyticsDisabled(config, !isTrackedPath(window.location.pathname));
  for (const method of ['pushState', 'replaceState'] as const) {
    const original = window.history[method];
    window.history[method] = function (this: History, ...args: Parameters<History['pushState']>) {
      const result = original.apply(this, args);
      apply();
      return result;
    };
  }
  window.addEventListener('popstate', apply);
}

const consentState = (want: ConsentChoice) => ({
  analytics_storage: want.statistics ? 'granted' : 'denied',
  ad_storage: want.marketing ? 'granted' : 'denied',
  ad_user_data: want.marketing ? 'granted' : 'denied',
  ad_personalization: want.marketing ? 'granted' : 'denied',
});

function startGoogle(firstId: string, want: ConsentChoice): void {
  const dataLayer = (window.dataLayer = window.dataLayer ?? []);
  window.gtag = function gtag() {
    // gtag.js asteapta obiectul `arguments`, nu un array
    // eslint-disable-next-line prefer-rest-params
    dataLayer.push(arguments);
  };
  window.gtag('consent', 'default', consentState(want));
  window.gtag('js', new Date());
  injectScript(`${GTAG_SRC}${encodeURIComponent(firstId)}`);
  state.google = true;
}

function startMeta(pixelId: string): void {
  if (!window.fbq) {
    // ciotul standard Meta: aduna apelurile pana se incarca fbevents.js
    const fbq = function () {
      // eslint-disable-next-line prefer-rest-params
      const args = arguments as unknown as unknown[];
      if (fbq.callMethod) fbq.callMethod.apply(fbq, args);
      else fbq.queue.push(args);
    } as unknown as Fbq;
    fbq.push = fbq;
    fbq.loaded = true;
    fbq.version = '2.0';
    fbq.queue = [];
    window.fbq = fbq;
    if (!window._fbq) window._fbq = fbq;
  }
  const fbq = window.fbq;
  // fara afisari automate la schimbarea adresei si fara evenimente culese automat din pagina:
  // trimitem doar afisarile paginilor publice, explicit (trackMetaPageView)
  fbq.disablePushState = true;
  fbq('set', 'autoConfig', false, pixelId);
  fbq('consent', 'grant');
  fbq('init', pixelId);
  fbq('track', 'PageView');
  injectScript(FBEVENTS_SRC);
  state.meta = true;
}

const STATISTICS_COOKIES = [/^_ga($|_)/, /^_gid$/, /^_gat($|_)/];
const MARKETING_COOKIES = [/^_gcl_/, /^_gac_/, /^_fbp$/, /^_fbc$/];

// Google si Meta isi pun cookie-urile pe domeniul cel mai larg posibil (ex. .cozyhome.ro):
// stergerea trebuie incercata pe fiecare varianta de domeniu.
function cookieDomains(host: string): string[] {
  const domains = [''];
  const parts = host.split('.');
  if (parts.length < 2 || /^[\d.]+$/.test(host)) return domains;
  for (let i = 0; i <= parts.length - 2; i++) {
    const domain = parts.slice(i).join('.');
    domains.push(domain, `.${domain}`);
  }
  return domains;
}

// Sterge cookie-urile categoriilor date, puse de site-ul nostru (cele de pe domeniile Google/Meta
// nu pot fi atinse de aici; se sterg din setarile browserului — Politica de cookie-uri, sectiunea 7).
export function clearTrackingCookies(which: ConsentChoice): void {
  if (typeof document === 'undefined') return;
  const patterns = [...(which.statistics ? STATISTICS_COOKIES : []), ...(which.marketing ? MARKETING_COOKIES : [])];
  if (patterns.length === 0) return;
  const names = document.cookie
    .split(';')
    .map((part) => part.split('=')[0]?.trim() ?? '')
    .filter((name) => name && patterns.some((pattern) => pattern.test(name)));
  if (names.length === 0) return;
  const domains = cookieDomains(window.location.hostname);
  for (const name of names) {
    for (const domain of domains) {
      document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/${domain ? `; domain=${domain}` : ''}`;
    }
  }
}

export type SyncResult =
  // nimic de incarcat (fara acord, fara ID-uri sau pagina din afara listei)
  | 'idle'
  // uneltele permise ruleaza pe aceasta pagina
  | 'active'
  // unelte deja incarcate care nu mai au voie sa ruleze → apelantul reincarca pagina
  | 'reload';

// Aduce pagina in starea ceruta de alegerea vizitatorului. `consent` null = fara alegere valabila.
// `pathname` poate avea sau nu prefixul de limba.
export function syncTracking(config: TrackingConfig, consent: ConsentChoice | null, pathname: string): SyncResult {
  if (typeof window === 'undefined') return 'idle';

  const want: ConsentChoice = {
    statistics: Boolean(consent?.statistics && config.gaId),
    marketing: Boolean(consent?.marketing && (config.adsId || config.pixelId)),
  };
  const tracked = isTrackedPath(pathname);
  const withdrawn =
    (state.granted.statistics && !want.statistics) || (state.granted.marketing && !want.marketing);

  if (trackersLoaded() && (withdrawn || !tracked)) {
    // un script incarcat nu poate fi scos din pagina: il oprim si pagina se reincarca fara el
    setGoogleAnalyticsDisabled(config, true);
    if (state.meta && !want.marketing) window.fbq?.('consent', 'revoke');
    clearTrackingCookies({ statistics: !want.statistics, marketing: !want.marketing });
    return 'reload';
  }

  // fara acord pentru o categorie nu raman cookie-urile ei (acord retras sau expirat)
  clearTrackingCookies({ statistics: !want.statistics, marketing: !want.marketing });
  if (!tracked || (!want.statistics && !want.marketing)) return 'idle';

  guardHistory(config);
  setGoogleAnalyticsDisabled(config, false);

  const googleIds = [want.statistics ? config.gaId : null, want.marketing ? config.adsId : null].filter(
    (id): id is string => Boolean(id),
  );
  if (googleIds.length > 0) {
    if (!state.google) {
      startGoogle(googleIds[0], want);
    } else if (state.granted.statistics !== want.statistics || state.granted.marketing !== want.marketing) {
      window.gtag?.('consent', 'update', consentState(want));
    }
    // un tag primeste `config` doar cand categoria lui are acord: fara acord nu trimite nimic
    if (want.statistics && config.gaId && !state.gaConfigured) {
      window.gtag?.('config', config.gaId);
      state.gaConfigured = true;
    }
    if (want.marketing && config.adsId && !state.adsConfigured) {
      window.gtag?.('config', config.adsId);
      state.adsConfigured = true;
    }
  }

  const path = stripLocale(pathname);
  if (want.marketing && config.pixelId) {
    if (!state.meta) startMeta(config.pixelId);
    else if (state.lastPath !== path) window.fbq?.('track', 'PageView');
  }

  state.granted = want;
  state.lastPath = path;
  return 'active';
}

// Click pe un link intern care duce in afara paginilor publice, cand uneltele sunt incarcate:
// intoarce adresa pentru o navigare completa (pagina noua porneste fara scripturile tertilor).
// null = clickul isi urmeaza cursul obisnuit.
export function leavingTrackedArea(event: MouseEvent, origin: string = window.location.origin): string | null {
  if (event.defaultPrevented || event.button !== 0) return null;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const target = event.target;
  if (!(target instanceof Element)) return null;
  const anchor = target.closest('a[href]');
  if (!(anchor instanceof HTMLAnchorElement)) return null;
  if ((anchor.target && anchor.target !== '_self') || anchor.hasAttribute('download')) return null;
  let url: URL;
  try {
    url = new URL(anchor.href);
  } catch {
    return null;
  }
  if (url.origin !== origin || isTrackedPath(url.pathname)) return null;
  return url.href;
}
