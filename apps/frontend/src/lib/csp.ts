// E-admin-platform-56 (SEC2-8): Content-Security-Policy cu nonce per cerere, construita in
// middleware. Next 15 pune nonce-ul pe propriile scripturi doar la randare dinamica si doar cand
// CSP-ul (cu nonce) e pe headerele cererii trimise mai departe. 'strict-dynamic' lasa scripturile
// incarcate de un script de incredere (Google Maps injectat cu createElement) sa ruleze.
// ORICE script/host extern nou (analytics, CDN, embed, Stripe.js) se adauga AICI, altfel e
// blocat DOAR in productie (in dev nu exista CSP).

import { NO_TRACKING, trackingConfigFromEnv, type TrackingConfig } from './tracking-config';

export type CspOptions = {
  nonce: string;
  // originile storage-ului (presigned GET/PUT); goale = img/connect raman largi (https:)
  storageOrigins?: string[];
  extraImgOrigins?: string[];
  analyticsOrigin?: string | null;
  // 2026-12-04: uneltele de statistici si de publicitate (pornesc doar cu acordul vizitatorului)
  tracking?: TrackingConfig;
  dev?: boolean;
};

export const CSP_REPORT_PATH = '/csp-report';
export const CSP_REPORT_GROUP = 'csp';

const MAPS_SCRIPT = 'https://maps.googleapis.com';
const MAPS_IMG = [
  'https://maps.googleapis.com',
  'https://maps.gstatic.com',
  'https://*.googleapis.com',
  'https://*.gstatic.com',
];
// CDN-ul Webflow al partenerului (caietul de idei de pe landing, lib/inspiration.ts)
const INSPIRATION_CDN = 'https://cdn.prod.website-files.com';
const MAPS_CONNECT = ['https://maps.googleapis.com', 'https://places.googleapis.com'];

// Hosturile cerute de Google pentru Analytics si Ads (developers.google.com/tag-platform/security/guides/csp).
// Domeniile Google pe tari se trec unul cate unul; adaugam .ro, de unde vin vizitatorii nostri.
const GOOGLE_TAG_SCRIPT = 'https://www.googletagmanager.com';
const GOOGLE_TAG_IMG = [
  'https://www.googletagmanager.com',
  'https://*.google-analytics.com',
  'https://*.google.com',
  'https://*.google.ro',
  'https://*.g.doubleclick.net',
];
const GOOGLE_TAG_CONNECT = [...GOOGLE_TAG_IMG, 'https://pagead2.googlesyndication.com'];
const GOOGLE_ADS_EXTRA = ['https://www.googleadservices.com', 'https://pagead2.googlesyndication.com'];
const GOOGLE_ADS_CONNECT_EXTRA = [...GOOGLE_ADS_EXTRA, 'https://ad.doubleclick.net'];
const GOOGLE_TAG_FRAME = ['https://www.googletagmanager.com', 'https://td.doubleclick.net'];
// Meta Pixel: scriptul vine de pe connect.facebook.net, evenimentele pleaca spre www.facebook.com/tr
const META_SCRIPT = 'https://connect.facebook.net';
const META_IMG = ['https://www.facebook.com'];
const META_CONNECT = ['https://www.facebook.com', 'https://connect.facebook.net'];

// Lista separata prin virgula → origini https normalizate (new URL().origin); invalidele cad.
export function parseOrigins(raw?: string | null): string[] {
  if (!raw) return [];
  const origins = new Set<string>();
  for (const part of raw.split(',')) {
    const value = part.trim();
    if (!value) continue;
    try {
      const url = new URL(value);
      if (url.protocol === 'https:') origins.add(url.origin);
    } catch {
      // intrare invalida → ignorata
    }
  }
  return [...origins];
}

// Hostul de analytics intra in connect-src doar daca e https valid (acelasi filtru ca lib/analytics.ts).
export function httpsOrigin(raw?: string | null): string | null {
  return parseOrigins(raw)[0] ?? null;
}

export function buildCsp({
  nonce,
  storageOrigins = [],
  extraImgOrigins = [],
  analyticsOrigin = null,
  tracking = NO_TRACKING,
  dev = false,
}: CspOptions): string | null {
  if (dev) return null;
  const narrow = storageOrigins.length > 0;
  const unique = (list: string[]) => [...new Set(list)].join(' ');
  const google = Boolean(tracking.gaId || tracking.adsId);
  const ads = Boolean(tracking.adsId);
  const meta = Boolean(tracking.pixelId);
  const trackerImg = [...(google ? GOOGLE_TAG_IMG : []), ...(ads ? GOOGLE_ADS_EXTRA : []), ...(meta ? META_IMG : [])];
  const trackerConnect = [
    ...(google ? GOOGLE_TAG_CONNECT : []),
    ...(ads ? GOOGLE_ADS_CONNECT_EXTRA : []),
    ...(meta ? META_CONNECT : []),
  ];
  // hosturile de script conteaza doar pentru browserele CSP2; cu 'strict-dynamic' CSP3 le ignora
  const trackerScript = [...(google ? [GOOGLE_TAG_SCRIPT] : []), ...(meta ? [META_SCRIPT] : [])];
  const img = narrow
    ? unique(["'self'", 'data:', 'blob:', ...storageOrigins, ...MAPS_IMG, INSPIRATION_CDN, ...extraImgOrigins, ...trackerImg])
    : "'self' data: blob: https:";
  const connect = narrow
    ? unique(["'self'", 'blob:', ...storageOrigins, ...MAPS_CONNECT, ...(analyticsOrigin ? [analyticsOrigin] : []), ...trackerConnect])
    : "'self' https: wss: blob:";
  return [
    "default-src 'self'",
    // hostul Maps e fallback pentru browserele CSP2; cu 'strict-dynamic' CSP3 il ignora
    `script-src ${unique(["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", MAPS_SCRIPT, ...trackerScript])}`,
    // styled-jsx (offer-builder) si stilurile inline Next cer 'unsafe-inline' pe stiluri
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    `img-src ${img}`,
    "font-src 'self' data: https://fonts.gstatic.com",
    `connect-src ${connect}`,
    "worker-src 'self' blob:",
    // fara unelte Google nu exista frame-src: cadrele raman la default-src 'self', ca inainte
    ...(google ? [`frame-src ${unique(["'self'", ...GOOGLE_TAG_FRAME])}`] : []),
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
    `report-uri ${CSP_REPORT_PATH}`,
    `report-to ${CSP_REPORT_GROUP}`,
  ].join('; ');
}

// Valorile coapte la build (NEXT_PUBLIC_*); NODE_ENV diferit de production = fara CSP (HMR are nevoie de eval).
export function cspFromEnv(nonce: string): string | null {
  return buildCsp({
    nonce,
    storageOrigins: parseOrigins(process.env.NEXT_PUBLIC_STORAGE_ORIGIN),
    extraImgOrigins: parseOrigins(process.env.NEXT_PUBLIC_CSP_IMG_ORIGINS),
    analyticsOrigin: httpsOrigin(process.env.NEXT_PUBLIC_ANALYTICS_HOST),
    tracking: trackingConfigFromEnv(),
    dev: process.env.NODE_ENV !== 'production',
  });
}
