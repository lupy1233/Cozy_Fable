import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from './en.json';
import ro from './ro.json';

// docs/23: fiecare cod de avertizare al motorului are text pe ecran, in ambele limbi. Codurile se citesc din sursa motorului
// (packages/pricing/src/production): un cod nou fara text cade aici, nu in fata clientului, unde ar iesi doar mesajul romanesc.
const ENGINE = join(__dirname, '../../../../packages/pricing/src/production');

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? sources(join(dir, e.name)) : e.name.endsWith('.ts') ? [readFileSync(join(dir, e.name), 'utf8')] : []));
}
/** cele trei feluri in care motorul scrie un cod: tabelul de texte, un obiect gata facut, un apel issue('…') */
const FORMS = [/^\s+([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+): (?:\(|\{ severity)/gm, /\bcode: '([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)'/g, /\bissue\(\s*'([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)'/g];
const codes = new Set(sources(ENGINE).flatMap((text) => FORMS.flatMap((form) => [...text.matchAll(form)].map((m) => m[1]))));

describe('avertizarile motorului de productie', () => {
  it('cautarea chiar gaseste codurile (din toate cele trei feluri)', () => {
    expect(codes.size).toBeGreaterThanOrEqual(55);
    for (const known of ['DRAWER_BOTTOM_SIZE', 'HINGE_SCREW_TEMPLATE', 'PART_NO_SIZE', 'NICHE_AT_TOP', 'HOLE_OUTSIDE']) expect(codes.has(known), known).toBe(true);
  });

  it.each([
    ['ro', ro.Quoting.production.issues as Record<string, string>],
    ['en', en.Quoting.production.issues as Record<string, string>],
  ])('%s: fiecare cod are text si niciun text nu e al unui cod disparut', (_, texts) => {
    expect([...codes].filter((c) => !texts[c]?.trim()).sort()).toEqual([]);
    expect(Object.keys(texts).filter((c) => !codes.has(c)).sort()).toEqual([]);
  });

  it('romaneste, ca restul paginii: „tu”, nu „dumneavoastră”', () => {
    const formal = /\b(alegeți|tăiați|verificați|luați|scrieți|puneți|schimbați|adăugați|corectați|faceți|măriți|scurtați|ajustați|împărțiți)\b/i;
    expect(Object.entries(ro.Quoting.production.issues as Record<string, string>).filter(([, text]) => formal.test(text)).map(([c]) => c)).toEqual([]);
  });
});
