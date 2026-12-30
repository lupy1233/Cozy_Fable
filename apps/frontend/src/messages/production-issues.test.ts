import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { production } from '@marketplace/pricing';
import { RULE_ISSUES } from '@/lib/quoting/production-model';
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
// observatiile foii cu 14 coloane nu sunt avertizari ale corpului (textele lor stau la `files.sheet`), nici felurile de gauri
const OTHER_KEYS: readonly string[] = [...production.SHEET14_NOTES, ...production.HOLE_PURPOSES];
const codes = new Set(sources(ENGINE).flatMap((text) => FORMS.flatMap((form) => [...text.matchAll(form)].map((m) => m[1]))).filter((c) => !OTHER_KEYS.includes(c)));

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

  // dintr-o versiune inghetata, sfatul „schimba regula” nu ajunge la calculul ei: pagina o spune doar la codurile acestea
  it.each([
    ['ro', ro.Quoting.production.issues as Record<string, string>, /(din|în) reguli/i],
    ['en', en.Quoting.production.issues as Record<string, string>, /in (the (production )?)?rules/i],
  ])('%s: codurile care trimit la reguli sunt cele stiute de pagina', (_, texts, sends) => {
    expect(Object.keys(texts).filter((c) => sends.test(texts[c])).sort()).toEqual([...RULE_ISSUES].sort());
  });

  // acelasi cod cu mai multe motive: fiecare motiv are fraza lui, cu aceiasi parametri in ambele limbi
  const REASONS: Record<string, string[]> = { RUNNER_CODE_MISSING: ['HEAVY', 'UNDER_OVEN', 'UNDER_OVEN_NO_BOX'], RUNNER_ARTICLE_MISMATCH: ['HIDDEN', 'SIDE'],
    DRAWER_BLOCKED: ['DEEP'], JOINT_NO_ROOM: ['SEVERAL'], RUNNER_NO_ROOM: ['CAM', 'JOINT', 'HOLE'],
    // limita masinii pusa de noi, nu spusa de firma
    ...Object.fromEntries(['PART_BAND_SMALL', 'PART_DRILL_SMALL', 'PART_DRILL_BIG', 'DRILL_BIT_MISSING', 'EDGE_BIT_MISSING', 'EDGE_HOLE_DEEP'].map((code) => [code, ['ASSUMED']])),
  };
  it('motivele au fraza lor in ambele limbi', () => {
    const at = (m: typeof ro | typeof en) => m.Quoting.production.issueReasons as Record<string, Record<string, string>>;
    const params = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    expect(Object.keys(at(ro)).sort()).toEqual(Object.keys(REASONS).sort());
    for (const [code, reasons] of Object.entries(REASONS)) {
      expect(codes.has(code), code).toBe(true);
      expect(Object.keys(at(ro)[code]).sort(), code).toEqual([...reasons].sort());
      expect(Object.keys(at(en)[code]).sort(), code).toEqual([...reasons].sort());
      for (const r of reasons) expect(params(at(en)[code][r]), r).toEqual(params(at(ro)[code][r]));
    }
    const engine = sources(ENGINE).join('\n');
    for (const r of Object.values(REASONS).flat()) expect(engine.includes(`'${r}'`), r).toBe(true);
  });

  it('romaneste, ca restul paginii: „tu”, nu „dumneavoastră”', () => {
    const formal = /\b(alegeți|tăiați|verificați|luați|scrieți|puneți|schimbați|adăugați|corectați|faceți|măriți|scurtați|ajustați|împărțiți)\b/i;
    expect(Object.entries(ro.Quoting.production.issues as Record<string, string>).filter(([, text]) => formal.test(text)).map(([c]) => c)).toEqual([]);
  });
});
