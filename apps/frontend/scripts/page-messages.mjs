/*
 * Ce grupuri de texte trimite browserului fiecare parte a site-ului.
 *
 * Fara asta, fiecare pagina ar trimite toate textele aplicatiei (peste 180 kB comprimat, inclusiv cele din Admin si din
 * Ofertare). Scriptul porneste de la fiecare layout / pagina care are <PageMessages part="…">, urmeaza importurile si
 * strange numele din useTranslations('…') ale componentelor care ruleaza in browser.
 *
 *   node scripts/page-messages.mjs           rescrie src/i18n/page-messages.generated.ts
 *   node scripts/page-messages.mjs --check   doar compara (iesire 1 daca lista e veche)
 *
 * Testul src/i18n/page-messages.test.ts face aceeasi comparatie, deci o componenta noua cu un grup nou nu poate ajunge
 * pe site fara textele ei.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** Fisierele care isi alcatuiesc cheia la rulare: scriptul nu o poate citi, deci o spunem aici. */
export const RUNTIME_GROUPS = {
  'app/[locale]/requests/[id]/page.tsx': ['Fulfillment.clientSummary'],
  'app/[locale]/requests/[id]/_components/request-hero.tsx': ['Requests', 'Fulfillment.clientSummary'],
  'app/[locale]/_components/legal-article.tsx': ['Legal'],
  'app/[locale]/_components/request-standing.tsx': ['Requests', 'Dashboard.todo', 'Quotes.compare', 'Fulfillment.clientSummary'],
  'components/configurator/info-dialog.tsx': ['Configurator'],
  'components/configurator/playing-card.tsx': ['Configurator'],
};

const CODE = /\.(tsx?|m?js)$/;
const TRY = ['', '.tsx', '.ts', '/index.tsx', '/index.ts', '.js', '.mjs'];
const ENTRY = /^(page|layout|template|loading|error|not-found|default|global-error)\.tsx$/;
const PART = /<PageMessages\s+part=(?:"([^"]+)"|\{'([^']+)'\})/;

const slash = (p) => p.replace(/\\/g, '/');
/** comentariile nu conteaza: un useTranslations('X') pomenit intr-un comentariu nu cere texte */
const bare = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/[^\n]*/g, '$1');

export function collect(src = path.join(HERE, '../src')) {
  const app = path.join(src, 'app/[locale]');
  const files = new Map();
  const problems = [];

  const resolve = (from, spec) => {
    const base = spec.startsWith('@/') ? path.join(src, spec.slice(2)) : spec.startsWith('.') ? path.join(path.dirname(from), spec) : null;
    if (!base) return null;
    for (const end of TRY) {
      const f = base + end;
      if (fs.existsSync(f) && fs.statSync(f).isFile()) return CODE.test(f) ? path.normalize(f) : null;
    }
    return null;
  };

  const read = (file) => {
    const known = files.get(file);
    if (known) return known;
    const raw = fs.readFileSync(file, 'utf8');
    const code = bare(raw);
    const client = /^\s*['"]use client['"]/.test(code);
    const deps = new Set();
    for (const m of code.matchAll(/(?:^|[;\n}])\s*(?:import|export)\s+(type\s)?(?:[^'"`;]*?\sfrom\s*)?['"]([^'"]+)['"]/g)) {
      if (m[1]) continue;
      const r = resolve(file, m[2]);
      if (r) deps.add(r);
    }
    for (const m of code.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      const r = resolve(file, m[1]);
      if (r) deps.add(r);
    }
    const rel = slash(path.relative(src, file));
    const groups = new Set();
    let runtime = false;
    for (const m of code.matchAll(/\buseTranslations(?:<[^>]*>)?\(\s*([^)]*?)\s*\)/g)) {
      const literal = /^'([^']+)'$|^"([^"]+)"$/.exec(m[1]);
      if (literal) groups.add(literal[1] ?? literal[2]);
      else runtime = true;
    }
    if (runtime) {
      const said = RUNTIME_GROUPS[rel];
      if (said) for (const g of said) groups.add(g);
      else problems.push(`${rel}: useTranslations fara nume fix; spune grupurile in RUNTIME_GROUPS (scripts/page-messages.mjs)`);
    }
    const v = { client, deps, groups, part: (PART.exec(code) ?? []).slice(1).find(Boolean) ?? null };
    files.set(file, v);
    return v;
  };

  /** grupurile cerute in browser de tot ce se incarca pornind de la `entries` */
  const needs = (entries) => {
    const seen = new Map();
    const need = new Set();
    const stack = entries.map((f) => [f, false]);
    while (stack.length) {
      const [file, inClient] = stack.pop();
      const v = read(file);
      const client = inClient || v.client;
      const before = seen.get(file);
      if (before === true || before === client) continue;
      seen.set(file, client);
      if (client) for (const g of v.groups) need.add(g);
      for (const d of v.deps) stack.push([d, client]);
    }
    return need;
  };

  /* partile: fiecare fisier de intrare apartine celei mai apropiate PageMessages de deasupra lui */
  const parts = new Map([['base', []]]);
  const owner = [];
  const visit = (dir, inherited) => {
    const names = fs.readdirSync(dir, { withFileTypes: true });
    const layout = path.join(dir, 'layout.tsx');
    let mine = inherited;
    if (names.some((n) => n.name === 'layout.tsx') && dir !== app) {
      const p = read(path.normalize(layout)).part;
      if (p) mine = p;
    }
    for (const n of names) {
      const full = path.normalize(path.join(dir, n.name));
      if (n.isDirectory()) {
        if (!n.name.startsWith('_')) visit(full, mine);
      } else if (ENTRY.test(n.name)) {
        const own = n.name === 'page.tsx' ? read(full).part : null;
        const part = own ?? mine;
        if (part === 'all') continue;
        if (!parts.has(part)) parts.set(part, []);
        parts.get(part).push(full);
        owner.push([slash(path.relative(app, full)), part]);
      }
    }
  };
  visit(app, 'base');

  const minimal = (set) => [...set].filter((g) => ![...set].some((o) => o !== g && g.startsWith(`${o}.`))).sort();
  const base = needs(parts.get('base'));
  const out = {};
  for (const [part, entries] of parts) out[part] = minimal(part === 'base' ? base : needs(entries));
  return { parts: out, owner, problems };
}

export function render(parts) {
  const names = Object.keys(parts).sort((a, b) => (a === 'base' ? -1 : b === 'base' ? 1 : a.localeCompare(b)));
  const row = (n) => `  ${/^[a-z]\w*$/i.test(n) ? n : `'${n}'`}: [\n${parts[n].map((g) => `    '${g}',\n`).join('')}  ],\n`;
  return `/* Scris de scripts/page-messages.mjs. Nu se modifica de mana: ruleaza scriptul. */\nexport const PAGE_MESSAGES = {\n${names.map(row).join('')}} as const;\n\nexport type MessagePart = keyof typeof PAGE_MESSAGES;\n`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { parts, problems } = collect();
  if (problems.length) {
    console.error(problems.join('\n'));
    process.exit(1);
  }
  const target = path.join(HERE, '../src/i18n/page-messages.generated.ts');
  const next = render(parts);
  const now = fs.existsSync(target) ? fs.readFileSync(target, 'utf8').replace(/\r\n/g, '\n') : '';
  if (process.argv.includes('--check')) {
    if (now !== next) {
      console.error('Lista textelor pe pagini e veche: ruleaza  node scripts/page-messages.mjs  in apps/frontend.');
      process.exit(1);
    }
    console.log('Lista textelor pe pagini e la zi.');
  } else if (now !== next) {
    fs.writeFileSync(target, next);
    console.log(`Scris: ${path.relative(process.cwd(), target)}`);
  } else console.log('Nimic de schimbat.');
}
