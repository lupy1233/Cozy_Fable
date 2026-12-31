import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

// Paza de viteza (2026-12-28). Cadrul din /ro|/en (layout, 404, pagina de eroare, antetul si subsolul public) se descarca
// la FIECARE pagina, inclusiv la prima vizita de pe telefon. Printr-un lant de importuri aducea motorul de pret (259 kB
// comprimat), pachetul comun intreg (138 kB) si socket.io (13 kB), de care vizitatorul nu are nevoie. Testul merge pe
// importurile STATICE pornind din cadru; un `await import(...)` sau un `next/dynamic` nu se numara. Daca pica, mesajul
// arata lantul: importa doar tipuri, muta ce e greu intr-un hook separat sau incarca-l la cerere.
const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOCALE = path.join(SRC, 'app/[locale]');
const EXTENSIONS = ['', '.tsx', '.ts', '/index.tsx', '/index.ts'];

const fileOf = (from: string, spec: string): string | null => {
  const base = spec.startsWith('@/') ? path.join(SRC, spec.slice(2)) : spec.startsWith('.') ? path.resolve(path.dirname(from), spec) : null;
  if (!base) return null;
  return EXTENSIONS.map((e) => base + e).find((f) => fs.existsSync(f) && fs.statSync(f).isFile()) ?? null;
};

const cache = new Map<string, string[]>();
// importurile care raman dupa ce TypeScript scoate tipurile (la fel face si Next)
function staticImports(file: string): string[] {
  const known = cache.get(file);
  if (known) return known;
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, isolatedModules: true },
  }).outputText;
  const out: string[] = [];
  for (const s of ts.createSourceFile(file, js, ts.ScriptTarget.ES2022, false, ts.ScriptKind.JS).statements) {
    if ((ts.isImportDeclaration(s) || ts.isExportDeclaration(s)) && s.moduleSpecifier && ts.isStringLiteral(s.moduleSpecifier)) out.push(s.moduleSpecifier.text);
  }
  cache.set(file, out);
  return out;
}

// pachetele la care se ajunge din fisierele de pornire, fiecare cu lantul cel mai scurt
function packagesFrom(entries: string[]): Map<string, string> {
  const found = new Map<string, string>();
  const seen = new Set(entries);
  const queue = entries.map((file) => ({ file, chain: [path.relative(SRC, file)] }));
  for (let at = queue.shift(); at; at = queue.shift()) {
    for (const spec of staticImports(at.file)) {
      if (/\.(css|json)$/.test(spec)) continue;
      const next = fileOf(at.file, spec);
      if (!next) {
        if (!found.has(spec)) found.set(spec, [...at.chain, spec].join('  >  '));
      } else if (!seen.has(next)) {
        seen.add(next);
        queue.push({ file: next, chain: [...at.chain, path.relative(SRC, next)] });
      }
    }
  }
  return found;
}
const chainsTo = (packages: Map<string, string>, banned: string[]) =>
  [...packages].filter(([spec]) => banned.some((b) => spec === b || spec.startsWith(`${b}/`))).map(([, chain]) => chain);

const FRAME = ['not-found.tsx', 'error.tsx', '_components/cookie-consent.tsx', '_components/legal-acceptance-gate.tsx'].map((f) => path.join(LOCALE, f));

// ce se incarca abia la cerere (`import('...')`): capetele de lant de unde porneste fiecare
const CAMERA = ['components/production3d/ar-button.tsx', 'components/ar/live-button.tsx', 'lib/ar/live/stage.ts', 'lib/ar/ar-file.ts', 'components/configurator/piece3d/configurator3d-step.tsx'].map((f) => path.join(SRC, f));

describe('ce descarca orice pagina publica', () => {
  it('cadrul nu aduce motorul de pret, pachetul comun, socket.io sau 3D', () => {
    const packages = packagesFrom([...FRAME, path.join(SRC, 'lib/providers.tsx')]);
    // testul chiar merge pe importuri (altfel ar trece si cu o cale gresita)
    expect(packages.has('react')).toBe(true);
    expect(packages.has('@tanstack/react-query')).toBe(true);
    expect(chainsTo(packages, ['@marketplace/pricing', '@marketplace/shared', 'zod', 'socket.io-client', 'three', 'framer-motion', '@radix-ui/react-dropdown-menu'])).toEqual([]);
  });

  it('antetul contului (al clientului) nu aduce motorul de pret si nici pachetul comun', () => {
    const packages = packagesFrom([path.join(LOCALE, '_components/app-header.tsx')]);
    expect(packages.has('@radix-ui/react-dropdown-menu')).toBe(true);
    expect(chainsTo(packages, ['@marketplace/pricing', '@marketplace/shared', 'zod', 'three'])).toEqual([]);
  });

  it('Studioul nu aduce motorul de pret, nici cand pregateste „Vezi in camera ta”', () => {
    const packages = packagesFrom([path.join(LOCALE, 'studio/page.tsx'), ...CAMERA]);
    expect(packages.has('three')).toBe(true);
    expect(chainsTo(packages, ['@marketplace/pricing'])).toEqual([]);
  });

  it('antetul clientului se incarca cu React.lazy, nu cu next/dynamic', () => {
    const packages = packagesFrom([path.join(LOCALE, '_components/site-header.tsx')]);
    expect(packages.has('react')).toBe(true);
    expect(chainsTo(packages, ['next/dynamic'])).toEqual([]);
  });

  // partile care ruleaza in browser („use client”) din folderele paginilor de prima vizita
  it.each([['prima pagina', '_components/landing'], ['partenerii', 'partners'], ['ghidul de schita', 'sketch-guide'], ['Caietul de idei', 'inspiration']])(
    '%s: nicio parte din browser nu aduce motorul de pret, pachetul comun sau 3D',
    (_name, folder) => {
      const root = path.join(LOCALE, folder);
      const parts = fs.readdirSync(root, { recursive: true, encoding: 'utf8' })
        .filter((f) => f.endsWith('.tsx') && !f.endsWith('.test.tsx')).map((f) => path.join(root, f))
        .filter((f) => /^['"]use client['"]/.test(fs.readFileSync(f, 'utf8')));
      expect(parts.length).toBeGreaterThan(0);
      expect(chainsTo(packagesFrom(parts), ['@marketplace/pricing', '@marketplace/shared', 'zod', 'three', 'socket.io-client'])).toEqual([]);
    },
  );

  it('paginile cu text legal nu aduc pachetul comun pentru numarul versiunii', () => {
    for (const article of ['legal-article.tsx', 'firm-rules-article.tsx']) {
      const packages = packagesFrom([path.join(LOCALE, '_components', article)]);
      expect(packages.has('next-intl')).toBe(true);
      expect(chainsTo(packages, ['@marketplace/pricing', '@marketplace/shared', 'zod'])).toEqual([]);
    }
  });
});
