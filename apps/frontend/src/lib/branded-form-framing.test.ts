import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import nextConfig from '../../next.config.mjs';

// PL-3 (D-OR-36, punctul 10 al PO): formularul firmei e DOAR link — /f/<slug> nu se poate incadra pe alt site.
// Cele doua aparari de azi trebuie sa acopere si calea noua: X-Frame-Options DENY din next.config (toate caile)
// si CSP-ul din middleware (frame-ancestors 'none'), al carui matcher trebuie sa prinda /f/<slug>.

// middleware.ts nu se poate importa sub vitest (next/server): matcher-ul se citeste din sursa
const middlewareSource = readFileSync(join(process.cwd(), 'src/middleware.ts'), 'utf8');
const MATCHER_RE = /matcher: \['([^']*)'\]/;
// in sursa TS „\\.” inseamna „\.” in sirul real
const matcherSource = (MATCHER_RE.exec(middlewareSource)?.[1] ?? '').replace(/\\\\/g, '\\');

type HeaderRule = { source: string; headers: { key: string; value: string }[]; missing?: unknown };

describe('formularul cu brandul firmei nu se poate incadra', () => {
  it('next.config: X-Frame-Options DENY pe sursa care acopera /ro/f/<slug>', async () => {
    const rules = await (nextConfig as unknown as { headers: () => Promise<HeaderRule[]> }).headers();
    const all = rules.find((r) => r.source === '/:path*' && !r.missing);
    expect(all?.headers).toContainEqual({ key: 'X-Frame-Options', value: 'DENY' });
  });

  it.each(['/ro/f/mobila-proba', '/en/f/mobila-proba', '/f/mobila-proba'])('middleware (CSP frame-ancestors) ruleaza pe %s', (path) => {
    expect(matcherSource).not.toBe('');
    expect(new RegExp(`^${matcherSource}$`).test(path)).toBe(true);
  });

  it('controlul: matcher-ul sare peste fisierele statice', () => {
    expect(new RegExp(`^${matcherSource}$`).test('/_next/static/a.js')).toBe(false);
  });
});
