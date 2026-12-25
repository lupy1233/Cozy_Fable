import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/* PR-1 (docs/20 §PR-1) — paza: serverul calculeaza o ciorna DOAR prin piscina de workeri (QuotingEngineService /
   EnginePool). Un fisier din apps/backend/src sau prisma/ (in afara testelor si a folderului piscinei) care importa o functie
   de calcul a motorului ar rula calculul in bucla de evenimente — inclusiv estimarea din OR-8a, cand se scrie. */
const BACKEND = join(__dirname, '../../../..');
const ENGINE_FUNCTIONS = [
  'priceCabinet', 'priceRoom', 'priceOffer', 'cutList', 'estimatePerMeter', 'supplyNeeds',
  'priceCabinetV2', 'priceRoomV2', 'priceOfferV2', 'cutListV2', 'supplyNeedsV2', 'estimatePerMeterV2',
  // docs/23, productia: modelul 3D cu gauri, planul de debitare si paginile documentelor (vezi si PRODUCTION_LIGHT)
  'buildProduction', 'productionResult', 'optimizeCutting', 'productionSheetsHtml', 'productionLabelsHtml', 'production',
];
// spatiul de nume `production` aduce tot calculul productiei, deci in afara piscinei se importa doar tipurile lui
// (`import { type production }`). Ca valoare, doar pentru `production.<nume>` din lista de mai jos: ajutoare care citesc
// alegerile unui corp, fara calcul (desenul din spatiul de lucru si cel trimis clientului deschid usile la fel ca productia)
// sau completeaza regulile firmei cu cele implicite (la inghetare)
const PRODUCTION_LIGHT = ['cabinetExtras', 'resolveProductionRules'];
// numararea pieselor (fara nesting, liniara) ramane in scriptul de migrare, ca poarta inaintea calculului
const ALLOWED_DIRS = [join('src', 'modules', 'quoting', 'engine') + sep, join('src', 'test') + sep];

function files(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist') continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...files(p));
    else if (p.endsWith('.ts') && !p.endsWith('.spec.ts')) out.push(p);
  }
  return out;
}

/** valorile importate dintr-o instructiune `import { … } from '@marketplace/pricing…'` (si `export { … } from`); tipurile
    (`import type { … }` sau `{ type X }`) nu aduc nimic la rulare, deci nu apar */
function pricingImports(src: string): { from: string; names: string[] }[] {
  const out: { from: string; names: string[] }[] = [];
  for (const m of src.matchAll(/(?:import|export)\s+(type\s+)?\{([^}]*)\}\s+from\s+'(@marketplace\/pricing[^']*)'/g)) {
    const names = m[1] ? [] : m[2].split(',').map((x) => x.trim()).filter((x) => x && !x.startsWith('type ')).map((x) => x.split(/\s+as\s+/)[0].trim());
    out.push({ from: m[3], names });
  }
  for (const m of src.matchAll(/import\s+\*\s+as\s+\w+\s+from\s+'(@marketplace\/pricing[^']*)'/g)) out.push({ from: m[1], names: ['*'] });
  for (const m of src.matchAll(/(?:require|import)\(\s*'(@marketplace\/pricing[^']*)'\s*\)/g)) out.push({ from: m[1], names: ['*'] });
  return out;
}

/** folosirile interzise ale spatiului `production` importat ca valoare: alt membru decat cele usoare, sau spatiul intreg
    dat mai departe (alias, parametru, destructurare), unde nu se mai vede ce se cheama */
function productionMisuse(src: string): string[] {
  if (/\bproduction\s+as\s+\w/.test(src)) return ['production'];
  const code = src.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '').replace(/^import\b[\s\S]*?\bfrom\s+'[^']*';?/gm, '');
  const out: string[] = [];
  for (const m of code.matchAll(/(?<![\w$.'"])production\b(?!\s*:)(?:\s*\.\s*(\w+))?/g)) {
    if (!m[1]) out.push('production');
    // tipurile (ProductionDto) si constantele (DEFAULT_PRODUCTION_RULES) nu calculeaza nimic
    else if (!PRODUCTION_LIGHT.includes(m[1]) && !/^[A-Z]/.test(m[1])) out.push(`production.${m[1]}`);
  }
  return out;
}

/** importurile interzise ale unui fisier din afara piscinei */
function forbiddenImports(src: string): string[] {
  const out: string[] = [];
  for (const { from, names } of pricingImports(src)) {
    // din interiorul pachetului (dist/compute, dist/production) se importa doar tipuri
    if (from.includes('/dist/') && !names.every((n) => (n === '*' ? false : /^[A-Z]/.test(n)))) out.push(from);
    else if (names.includes('*')) out.push(`* din ${from}`);
    else for (const n of names) if (n === 'production') out.push(...productionMisuse(src)); else if (ENGINE_FUNCTIONS.includes(n)) out.push(n);
  }
  return out;
}

describe('paza PR-1: niciun calcul al motorului in afara piscinei', () => {
  const sources = [...files(join(BACKEND, 'src')), ...files(join(BACKEND, 'prisma'))];

  it('sursele se citesc (testul vede fisierele)', () => {
    expect(sources.some((f) => f.endsWith('quoting-projects.service.ts'))).toBe(true);
    expect(sources.some((f) => f.endsWith('import-ofertare-rapida.ts'))).toBe(true);
  });

  it('nicio functie de calcul importata din @marketplace/pricing (si nici compozitia din dist/compute) in afara piscinei', () => {
    const offenders: string[] = [];
    for (const file of sources) {
      const rel = relative(BACKEND, file);
      if (ALLOWED_DIRS.some((d) => rel.startsWith(d))) continue;
      offenders.push(...forbiddenImports(readFileSync(file, 'utf8')).map((x) => `${rel}: ${x}`));
    }
    expect(offenders).toEqual([]);
  });

  it('paza prinde un import interzis (verificarea verificarii)', () => {
    expect(pricingImports(`import {\n  ENGINE_VERSION,\n  cutListV2 as cl,\n  type CutListV2,\n} from '@marketplace/pricing';`)).toEqual([{ from: '@marketplace/pricing', names: ['ENGINE_VERSION', 'cutListV2'] }]);
    expect(pricingImports(`import { priceDraft } from '@marketplace/pricing/dist/compute/draft-compute';`)).toEqual([{ from: '@marketplace/pricing/dist/compute/draft-compute', names: ['priceDraft'] }]);
  });

  it('docs/23: din spatiul de nume `production` trec doar tipurile si ajutoarele usoare; calculul si caile din dist sunt prinse', () => {
    expect(forbiddenImports(`import { type production, type EngineCatalog } from '@marketplace/pricing';`)).toEqual([]);
    expect(forbiddenImports(`import type { production } from '@marketplace/pricing';`)).toEqual([]);
    expect(forbiddenImports(`import type { DraftJob } from '@marketplace/pricing/dist/compute/draft-compute';`)).toEqual([]);
    const uses = (code: string) => forbiddenImports(`import { ENGINE_VERSION, production } from '@marketplace/pricing';\n${code}`);
    expect(uses('const x = layoutFromResult(r, production.cabinetExtras(corp));')).toEqual([]);
    expect(uses('let d: production.ProductionDto; const v = production.DEFAULT_PRODUCTION_RULES; // production.buildProduction')).toEqual([]);
    expect(uses('const r = production.productionResult(o, c, {}, {}); production\n  .optimizeCutting(m);')).toEqual(['production.productionResult', 'production.optimizeCutting']);
    expect(uses('const { buildProduction } = production; run(production);')).toEqual(['production', 'production']);
    expect(uses('const s = { production: 1 }; s.production;')).toEqual([]);
    expect(forbiddenImports(`import { ENGINE_VERSION, production as p } from '@marketplace/pricing';`)).toEqual(['production']);
    expect(forbiddenImports(`import { productionResult } from '@marketplace/pricing/dist/production/model';`)).toEqual(['@marketplace/pricing/dist/production/model']);
    expect(forbiddenImports(`const m = await import('@marketplace/pricing');`)).toEqual(['* din @marketplace/pricing']);
  });
});
