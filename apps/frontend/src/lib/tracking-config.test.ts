import { afterEach, describe, expect, it, vi } from 'vitest';
import { PUBLIC_PATHS } from '../app/[locale]/_components/metadata';
import {
  TRACKED_PATHS,
  configuredCategories,
  hasTracking,
  isTrackedPath,
  parseTrackingConfig,
  stripLocale,
  trackingConfigFromEnv,
} from './tracking-config';

// metadata.ts (lista paginilor publice) trage dupa el next-intl de server si rutarea
vi.mock('next-intl/server', () => ({ getTranslations: vi.fn() }));
vi.mock('@/i18n/routing', () => ({ routing: { locales: ['ro', 'en'], defaultLocale: 'ro' } }));

describe('parseTrackingConfig', () => {
  it('accepta doar valori care arata ca ID-uri reale', () => {
    expect(parseTrackingConfig({ ga: ' G-AB12CD34EF ', ads: 'AW-123456789', pixel: '1234567890123456' })).toEqual({
      gaId: 'G-AB12CD34EF',
      adsId: 'AW-123456789',
      pixelId: '1234567890123456',
    });
  });

  it('ignora valorile goale sau stricate (nu ajung in URL-ul unui script sau in CSP)', () => {
    expect(
      parseTrackingConfig({ ga: 'UA-12345-1', ads: 'AW-12"><script>', pixel: 'https://evil.example/x.js' }),
    ).toEqual({ gaId: null, adsId: null, pixelId: null });
    expect(parseTrackingConfig({})).toEqual({ gaId: null, adsId: null, pixelId: null });
  });

  it('categoriile urmeaza uneltele configurate', () => {
    const onlyGa = parseTrackingConfig({ ga: 'G-AB12CD34EF' });
    expect(configuredCategories(onlyGa)).toEqual({ statistics: true, marketing: false });
    expect(configuredCategories(parseTrackingConfig({ pixel: '123456789012' }))).toEqual({
      statistics: false,
      marketing: true,
    });
    expect(hasTracking(onlyGa)).toBe(true);
    expect(hasTracking(parseTrackingConfig({}))).toBe(false);
  });
});

describe('trackingConfigFromEnv', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('fara variabile nu exista nicio unealta', () => {
    vi.stubEnv('NEXT_PUBLIC_GA_MEASUREMENT_ID', '');
    vi.stubEnv('NEXT_PUBLIC_GOOGLE_ADS_ID', '');
    vi.stubEnv('NEXT_PUBLIC_META_PIXEL_ID', '');
    expect(hasTracking(trackingConfigFromEnv())).toBe(false);
  });

  it('citeste cele trei variabile coapte la build', () => {
    vi.stubEnv('NEXT_PUBLIC_GA_MEASUREMENT_ID', 'G-AB12CD34EF');
    vi.stubEnv('NEXT_PUBLIC_GOOGLE_ADS_ID', 'AW-123456789');
    vi.stubEnv('NEXT_PUBLIC_META_PIXEL_ID', '123456789012');
    expect(trackingConfigFromEnv()).toEqual({ gaId: 'G-AB12CD34EF', adsId: 'AW-123456789', pixelId: '123456789012' });
  });
});

describe('paginile pe care pot rula uneltele', () => {
  it('scoate prefixul de limba si bara de la final', () => {
    expect(stripLocale('/ro')).toBe('/');
    expect(stripLocale('/en/')).toBe('/');
    expect(stripLocale('/ro/partners')).toBe('/partners');
    expect(stripLocale('/partners/')).toBe('/partners');
    expect(stripLocale('/romania')).toBe('/romania');
    expect(stripLocale('/')).toBe('/');
  });

  it('paginile publice sunt urmarite, cu sau fara prefix de limba', () => {
    for (const path of ['/', '/ro', '/en/partners', '/inspiration', '/ro/terms/firms', '/cookies', '/en/firm-rules']) {
      expect(isTrackedPath(path)).toBe(true);
    }
  });

  it('contul, formularul de cerere, autentificarea si adresele cu identificatori raman in afara', () => {
    for (const path of [
      '/login',
      '/ro/register',
      '/requests/new',
      '/ro/requests/7b0c9e0e-1111-2222-3333-444455556666',
      '/dashboard',
      '/company/wallet',
      '/admin',
      '/marketplace',
      '/inspiration/boards/abc123',
      '/partners/some-firm',
      '/reset-password',
    ]) {
      expect(isTrackedPath(path)).toBe(false);
    }
  });

  it('fiecare pagina urmarita este o pagina publica indexabila (niciodata una de cont)', () => {
    for (const path of TRACKED_PATHS) expect(PUBLIC_PATHS as readonly string[]).toContain(path);
  });
});
