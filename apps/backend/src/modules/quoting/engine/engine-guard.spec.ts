import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/* PR-1 (docs/20 §PR-1) — paza: serverul calculeaza o ciorna DOAR prin piscina de workeri (QuotingEngineService /
   EnginePool). Un fisier din apps/backend/src sau prisma/ (in afara testelor si a folderului piscinei) care importa o functie
   de calcul a motorului ar rula calculul in bucla de evenimente — inclusiv estimarea din OR-8a, cand se scrie. */
const BACKEND = join(__dirname, '../../../..');
const ENGINE_FUNCTIONS = [
  'priceCabinet', 'priceRoom', 'priceOffer', 'cutList', 'estimatePerMeter', 'supplyNeeds',
  'priceCabinetV2', 'priceRoomV2', 'priceOfferV2', 'cutListV2', 'supplyNeedsV2', 'estimatePerMeterV2',
];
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

/** numele importate dintr-o instructiune `import { … } from '@marketplace/pricing…'` (si `export { … } from`) */
function pricingImports(src: string): { from: string; names: string[] }[] {
  const out: { from: string; names: string[] }[] = [];
  for (const m of src.matchAll(/(?:import|export)\s+(?:type\s+)?\{([^}]*)\}\s+from\s+'(@marketplace\/pricing[^']*)'/g)) {
    const names = m[1].split(',').map((x) => x.trim()).filter((x) => x && !x.startsWith('type ')).map((x) => x.split(/\s+as\s+/)[0].trim());
    out.push({ from: m[2], names });
  }
  for (const m of src.matchAll(/import\s+\*\s+as\s+\w+\s+from\s+'(@marketplace\/pricing[^']*)'/g)) out.push({ from: m[1], names: ['*'] });
  for (const m of src.matchAll(/require\(\s*'(@marketplace\/pricing[^']*)'\s*\)/g)) out.push({ from: m[1], names: ['*'] });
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
      for (const { from, names } of pricingImports(readFileSync(file, 'utf8'))) {
        if (from.includes('/dist/compute/') && !names.every((n) => n === '*' ? false : /^[A-Z]/.test(n))) offenders.push(`${rel}: ${from}`);
        else if (names.includes('*')) offenders.push(`${rel}: * din ${from}`);
        else for (const n of names) if (ENGINE_FUNCTIONS.includes(n)) offenders.push(`${rel}: ${n}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('paza prinde un import interzis (verificarea verificarii)', () => {
    expect(pricingImports(`import {\n  ENGINE_VERSION,\n  cutListV2 as cl,\n  type CutListV2,\n} from '@marketplace/pricing';`)).toEqual([{ from: '@marketplace/pricing', names: ['ENGINE_VERSION', 'cutListV2'] }]);
    expect(pricingImports(`import { priceDraft } from '@marketplace/pricing/dist/compute/draft-compute';`)).toEqual([{ from: '@marketplace/pricing/dist/compute/draft-compute', names: ['priceDraft'] }]);
  });
});
