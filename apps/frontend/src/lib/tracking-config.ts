// Cookie-uri de statistici si de publicitate (hotarare PO 2026-12-04): Google Analytics 4,
// Google Ads si Meta Pixel. ID-urile sunt valori publice, coapte la build (NEXT_PUBLIC_*).
// Fara niciun ID: nu se incarca nimic de la terti si bannerul de consimtamant nu apare.
// Modul pur (fara window, fara next): il folosesc middleware-ul (CSP), componentele si testele.

export type TrackingConfig = {
  // Google Analytics 4 — categoria „statistici”
  gaId: string | null;
  // Google Ads si Meta Pixel — categoria „publicitate”
  adsId: string | null;
  pixelId: string | null;
};

export type ConsentCategory = 'statistics' | 'marketing';

const GA_ID = /^G-[A-Z0-9]{4,20}$/;
const ADS_ID = /^AW-\d{6,20}$/;
const PIXEL_ID = /^\d{6,20}$/;

// O valoare care nu arata ca un ID real e ignorata (nu ajunge intr-un URL de script sau in CSP).
const clean = (raw: string | undefined | null, pattern: RegExp): string | null => {
  const value = raw?.trim() ?? '';
  return pattern.test(value) ? value : null;
};

export function parseTrackingConfig(env: {
  ga?: string | null;
  ads?: string | null;
  pixel?: string | null;
}): TrackingConfig {
  return { gaId: clean(env.ga, GA_ID), adsId: clean(env.ads, ADS_ID), pixelId: clean(env.pixel, PIXEL_ID) };
}

// Next inlocuieste la build doar referintele LITERALE process.env.NEXT_PUBLIC_*.
export function trackingConfigFromEnv(): TrackingConfig {
  return parseTrackingConfig({
    ga: process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID,
    ads: process.env.NEXT_PUBLIC_GOOGLE_ADS_ID,
    pixel: process.env.NEXT_PUBLIC_META_PIXEL_ID,
  });
}

export const NO_TRACKING: TrackingConfig = { gaId: null, adsId: null, pixelId: null };

// Ce categorii au macar o unealta configurata (restul apar ca „nefolosite” in setari si in politica).
export function configuredCategories(config: TrackingConfig): Record<ConsentCategory, boolean> {
  return { statistics: Boolean(config.gaId), marketing: Boolean(config.adsId || config.pixelId) };
}

export function hasTracking(config: TrackingConfig): boolean {
  const { statistics, marketing } = configuredCategories(config);
  return statistics || marketing;
}

// Paginile publice pe care pot rula uneltele. Potrivire EXACTA, fara prefixe: adresele care contin
// identificatori (o cerere, o colectie, o firma) nu ajung niciodata la terti. Zona de cont,
// formularul de cerere, autentificarea si inregistrarea raman in afara listei.
export const TRACKED_PATHS = [
  '/',
  '/partners',
  '/sketch-guide',
  '/inspiration',
  '/studio',
  '/terms',
  '/terms/firms',
  '/privacy',
  '/cookies',
  '/firm-rules',
] as const;

const LOCALE_PREFIX = /^\/(ro|en)(?=\/|$)/;

// '/ro/partners' → '/partners', '/en' → '/', '/partners/' → '/partners'
export function stripLocale(pathname: string): string {
  const rest = pathname.replace(LOCALE_PREFIX, '').replace(/\/+$/, '');
  return rest === '' ? '/' : rest;
}

// Primeste calea cu sau fara prefixul de limba (window.location.pathname sau usePathname din next-intl).
export function isTrackedPath(pathname: string): boolean {
  return (TRACKED_PATHS as readonly string[]).includes(stripLocale(pathname));
}
