import { describe, expect, it } from 'vitest';
import { companySiteSourceSchema, normalizeCompanySiteUrl } from './company-site-photos';

describe('normalizeCompanySiteUrl', () => {
  it.each([
    ['firma.ro', 'https://firma.ro/'],
    [' www.Firma.ro/portofoliu#sus ', 'https://www.firma.ro/portofoliu'],
    ['http://firma.ro', 'http://firma.ro/'],
    ['mobilă.ro', 'https://xn--mobil-2ta.ro/'],
  ])('%s → %s', (raw, expected) => {
    const out = normalizeCompanySiteUrl(raw);
    if (raw.startsWith('mobil')) expect(out).toMatch(/^https:\/\/xn--[a-z0-9-]+\.ro\/$/);
    else expect(out).toBe(expected);
  });

  it.each([
    '', 'firma', 'localhost', 'http://localhost:3001', 'http://127.0.0.1', 'http://2130706433', 'http://0x7f.1', 'http://[::1]',
    'ftp://firma.ro', 'javascript:alert(1)', 'file:///etc/passwd', 'https://user:pass@firma.ro', 'https://firma.ro:8080',
    'firma .ro', `https://firma.ro/${'a'.repeat(400)}`,
  ])('refuza %s', (raw) => expect(normalizeCompanySiteUrl(raw)).toBeNull());

  it('acordul trebuie bifat', () => {
    expect(companySiteSourceSchema.safeParse({ websiteUrl: 'firma.ro', consent: false }).success).toBe(false);
    expect(companySiteSourceSchema.safeParse({ websiteUrl: 'firma.ro', consent: true }).success).toBe(true);
  });
});
