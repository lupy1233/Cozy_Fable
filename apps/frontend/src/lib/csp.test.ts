import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildCsp, cspFromEnv, httpsOrigin, parseOrigins } from './csp';

function directive(csp: string, name: string): string {
  return csp.split(';').map((d) => d.trim()).find((d) => d.startsWith(`${name} `)) ?? '';
}

describe('buildCsp (E-admin-platform-56)', () => {
  it('uses the nonce and strict-dynamic, never unsafe-inline for scripts', () => {
    const csp = buildCsp({ nonce: 'abc123' })!;
    const script = directive(csp, 'script-src');
    expect(script).toContain("'nonce-abc123'");
    expect(script).toContain("'strict-dynamic'");
    expect(script).not.toContain("'unsafe-inline'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain('report-uri /csp-report');
    expect(csp).toContain('report-to csp');
  });

  it('narrows img-src and connect-src when storage origins are set', () => {
    const csp = buildCsp({ nonce: 'n', storageOrigins: ['https://bucket.example.eu'], extraImgOrigins: ['https://img.example.org'] })!;
    const img = directive(csp, 'img-src').split(' ');
    const connect = directive(csp, 'connect-src').split(' ');
    expect(img).not.toContain('https:');
    expect(connect).not.toContain('https:');
    expect(connect).not.toContain('wss:');
    expect(img).toContain('https://bucket.example.eu');
    expect(img).toContain('https://img.example.org');
    expect(img).toContain('https://cdn.prod.website-files.com');
    expect(connect).toContain('https://bucket.example.eu');
    expect(connect).toContain('https://places.googleapis.com');
  });

  it('keeps the broad fallback without storage origins', () => {
    const csp = buildCsp({ nonce: 'n' })!;
    expect(directive(csp, 'img-src')).toBe("img-src 'self' data: blob: https:");
    expect(directive(csp, 'connect-src')).toBe("connect-src 'self' https: wss: blob:");
  });

  it('adds the analytics origin only when it is https', () => {
    const withHttps = buildCsp({ nonce: 'n', storageOrigins: ['https://s.example'], analyticsOrigin: httpsOrigin('https://stats.example.com/') })!;
    expect(directive(withHttps, 'connect-src')).toContain('https://stats.example.com');
    const withHttp = buildCsp({ nonce: 'n', storageOrigins: ['https://s.example'], analyticsOrigin: httpsOrigin('http://stats.example.com') })!;
    expect(directive(withHttp, 'connect-src')).not.toContain('stats.example.com');
  });

  // 2026-12-04: uneltele de statistici si de publicitate (pornesc doar cu acordul vizitatorului)
  it('adds no tracker host and no frame-src when no tracker is configured', () => {
    const csp = buildCsp({ nonce: 'n', storageOrigins: ['https://s.example'] })!;
    expect(csp).not.toMatch(/googletagmanager|google-analytics|doubleclick|facebook/);
    expect(directive(csp, 'frame-src')).toBe('');
  });

  it('allows the Google Analytics hosts when only GA is configured', () => {
    const csp = buildCsp({
      nonce: 'n',
      storageOrigins: ['https://s.example'],
      tracking: { gaId: 'G-AB12CD34EF', adsId: null, pixelId: null },
    })!;
    const connect = directive(csp, 'connect-src').split(' ');
    const img = directive(csp, 'img-src').split(' ');
    expect(connect).toEqual(expect.arrayContaining(['https://www.googletagmanager.com', 'https://*.google-analytics.com']));
    expect(img).toContain('https://*.google-analytics.com');
    expect(directive(csp, 'frame-src')).toBe("frame-src 'self' https://www.googletagmanager.com https://td.doubleclick.net");
    expect(directive(csp, 'script-src')).toContain('https://www.googletagmanager.com');
    expect(directive(csp, 'script-src')).toContain("'strict-dynamic'");
    expect(csp).not.toMatch(/facebook|googleadservices/);
  });

  it('allows the Google Ads and Meta Pixel hosts when they are configured', () => {
    const csp = buildCsp({
      nonce: 'n',
      storageOrigins: ['https://s.example'],
      tracking: { gaId: null, adsId: 'AW-123456789', pixelId: '123456789012' },
    })!;
    const connect = directive(csp, 'connect-src').split(' ');
    const img = directive(csp, 'img-src').split(' ');
    expect(connect).toEqual(
      expect.arrayContaining(['https://www.googleadservices.com', 'https://ad.doubleclick.net', 'https://www.facebook.com']),
    );
    expect(img).toEqual(expect.arrayContaining(['https://www.googleadservices.com', 'https://www.facebook.com']));
    expect(directive(csp, 'script-src')).toContain('https://connect.facebook.net');
  });

  it('keeps the broad fallback untouched and still adds frame-src for Google', () => {
    const csp = buildCsp({ nonce: 'n', tracking: { gaId: 'G-AB12CD34EF', adsId: null, pixelId: null } })!;
    expect(directive(csp, 'img-src')).toBe("img-src 'self' data: blob: https:");
    expect(directive(csp, 'connect-src')).toBe("connect-src 'self' https: wss: blob:");
    expect(directive(csp, 'frame-src')).toContain('https://www.googletagmanager.com');
  });

  // In dev nu exista CSP, deci browserul nu il poate proba. Lista de mai jos sunt cererile facute cu
  // adevarat de cele trei unelte (gtag.js cu GA4 + Ads, fbevents.js), notate din browser pe
  // 2026-12-04; fiecare trebuie sa treaca de lista ingusta. Scripturile incarcate de unelte
  // (googleads.g.doubleclick.net, connect.facebook.net/signals) trec prin 'strict-dynamic'.
  it('lets through the requests the three tools were seen making in a browser', () => {
    const csp = buildCsp({
      nonce: 'n',
      storageOrigins: ['https://s.example'],
      tracking: { gaId: 'G-AB12CD34EF', adsId: 'AW-123456789', pixelId: '123456789012' },
    })!;
    const allows = (name: string, url: string) => {
      const { protocol, hostname } = new URL(url);
      return directive(csp, name)
        .split(' ')
        .slice(1)
        .some((source) => {
          const match = /^https:\/\/(\*\.)?([a-z0-9.-]+)$/.exec(source);
          if (!match || protocol !== 'https:') return false;
          return match[1] ? hostname.endsWith(`.${match[2]}`) : hostname === match[2];
        });
    };
    const seen: Array<[string, string]> = [
      ['connect-src', 'https://region1.google-analytics.com/g/collect'],
      ['connect-src', 'https://www.google.com/rmkt/collect/123456789/'],
      ['connect-src', 'https://www.google.com/ccm/collect'],
      ['img-src', 'https://www.google.com/pagead/1p-user-list/123456789/'],
      ['img-src', 'https://www.google.ro/pagead/1p-user-list/123456789/'],
      ['img-src', 'https://www.facebook.com/tr/'],
    ];
    for (const [name, url] of seen) expect(allows(name, url), `${name} ${url}`).toBe(true);
    // un host oarecare ramane blocat (proba ca verificarea de mai sus nu trece orice)
    expect(allows('connect-src', 'https://collect.example.com/g/collect')).toBe(false);
    expect(allows('img-src', 'https://google.com.example.org/tr/')).toBe(false);
  });

  it('returns null in dev', () => {
    expect(buildCsp({ nonce: 'n', dev: true })).toBeNull();
  });
});

describe('parseOrigins', () => {
  it('normalizes https origins and drops invalid or non-https entries', () => {
    expect(parseOrigins(' https://a.example.com/path , http://b.example.com, nope, https://a.example.com ,')).toEqual([
      'https://a.example.com',
    ]);
    expect(parseOrigins(undefined)).toEqual([]);
  });
});

describe('cspFromEnv', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('is null outside production and reads the build-time origins in production', () => {
    vi.stubEnv('NODE_ENV', 'development');
    expect(cspFromEnv('n')).toBeNull();
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_STORAGE_ORIGIN', 'https://bucket.example.eu/uploads');
    vi.stubEnv('NEXT_PUBLIC_CSP_IMG_ORIGINS', 'https://img.example.org');
    const csp = cspFromEnv('n')!;
    expect(directive(csp, 'img-src')).toContain('https://bucket.example.eu');
    expect(directive(csp, 'img-src')).toContain('https://img.example.org');
  });

  it('reads the tracker ids baked at build time and ignores malformed ones', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_STORAGE_ORIGIN', 'https://bucket.example.eu');
    vi.stubEnv('NEXT_PUBLIC_GA_MEASUREMENT_ID', 'G-AB12CD34EF');
    vi.stubEnv('NEXT_PUBLIC_META_PIXEL_ID', 'not-a-pixel; script-src *');
    const csp = cspFromEnv('n')!;
    expect(directive(csp, 'connect-src')).toContain('https://*.google-analytics.com');
    expect(csp).not.toContain('facebook');
    expect(csp).not.toContain('not-a-pixel');
  });
});
