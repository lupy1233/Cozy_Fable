/* Redari: legatura cu motorul nostru. Catalog inventat (fara firme, furnizori sau preturi reale) pe datele anonimizate ale
   testelor, corpuri facute cu aceleasi valori implicite ca in aplicatie, productia (placile exacte) si scena camerei. */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const require = createRequire(import.meta.url);
const PRICING = path.join(ROOT, 'packages/pricing');
export const P = require(path.join(PRICING, 'dist/index.js'));
const compute = require(path.join(PRICING, 'dist/compute/draft-compute.js'));

/* ziua e fixa: motorul nu citeste ceasul, iar redarea trebuie sa iasa la fel oricand */
const TODAY = '2026-12-28';
const clone = (x) => JSON.parse(JSON.stringify(x));

/* materialele inventate ale redarilor: id-ul e si rolul de aspect din Blender (kit/materials.py) */
export const SHEETS = {
  stejar: { nume: 'PAL stejar deschis 18 mm', fibra: true },
  nuc: { nume: 'PAL nuc 18 mm', fibra: true },
  'stejar-inchis': { nume: 'PAL stejar fumuriu 18 mm', fibra: true },
  ivoriu: { nume: 'PAL ivoriu 18 mm', fibra: false },
};
export const LACQUERS = {
  'lac-ivoriu': { nume: 'MDF vopsit mat ivoriu 18 mm' },
  'lac-salvie': { nume: 'MDF vopsit mat salvie 18 mm' },
  'lac-salvie-verde': { nume: 'MDF vopsit mat salvie verde 18 mm' },
  'lac-espresso': { nume: 'MDF vopsit mat espresso 18 mm' },
  'lac-lut': { nume: 'MDF vopsit mat lut 18 mm' },
};
export const WORKTOPS = { piatra: { nume: 'Blat aspect piatră 38 mm' }, 'blat-nuc': { nume: 'Blat nuc 38 mm' }, 'blat-stejar': { nume: 'Blat stejar 38 mm' } };

export function engineCatalog() {
  const cat = JSON.parse(fs.readFileSync(path.join(PRICING, 'test/fixtures/catalog.snapshot.json'), 'utf8'));
  const base = (row, id, over) => ({ ...clone(row), id, brand: '', cod: '', ...over });
  cat.pal = Object.entries(SHEETS).map(([id, o]) => base(cat.pal[0], id, { grosime: 18, ...o }));
  cat.mdf = Object.entries(LACQUERS).map(([id, o]) => base(cat.mdf[0], id, { grosime: 18, ...o }));
  cat.blaturi = Object.entries(WORKTOPS).map(([id, o]) => base(cat.blaturi[0], id, o));
  const rows = P.catalogRowsFromLegacy(clone(cat), { newId: (id) => `it-${id}` });
  return P.buildEngineCatalog({
    supplierItems: [], selections: [], companyItems: rows.companyItems, roleDefaults: rows.roleDefaults,
    sections: { ...P.newFirmSections(), ...rows.sections, production: {} }, rates: { eurRate: 5, eurRateUpdatedAt: TODAY }, recipeSet: 'v2',
  });
}

/* un corp nou, cu valorile implicite ale tipului (ca in spatiul de lucru), apoi alegerile scenei */
export function cabinet(id, tip, { optiuni, at, ...over } = {}) {
  const def = P.CABINET_TYPES[tip];
  if (!def) throw new Error(`tip necunoscut: ${tip}`);
  const imp = def.implicite ?? {}, all = {};
  for (const k of Object.keys(P.DEFAULT_CABINET_OPTIONS)) all[k] = k in imp ? imp[k] : P.DEFAULT_CABINET_OPTIONS[k];
  const [x, y, z, rot = 0] = at ?? [];
  return {
    id, tip, cameraId: 'camera', nume: def.nume, latime: def.dims.latime, latime2: def.dims.latime2 || 0, inaltime: def.dims.inaltime, adancime: def.dims.adancime,
    polite: imp.polite || 0, usi: imp.usi || 0, sertare: imp.sertare || 0, bara: !!imp.bara, inaltimeUsi: imp.inaltimeUsi || 0,
    optiuni: { ...all, ...(optiuni ?? {}) }, palId: 'stejar', palFrontId: 'lac-ivoriu', blatId: 'piatra', cantitate: 1,
    ...(imp.piesa ? { piesa: clone(imp.piesa) } : {}), ...(at ? { amplasare: [{ x, y, z, rot }] } : {}), ...over,
  };
}

/* productia (placile, gaurile, feroneria) si scena (locul corpurilor, blaturile, picioarele), din acelasi calcul */
export function solve(draft, rules) {
  const eng = engineCatalog();
  const production = compute.computeDraft({ kind: 'production', draft: clone(draft), eng, today: TODAY, rules });
  const priced = compute.computeDraft({ kind: 'geometry', draft: clone(draft), eng, today: TODAY });
  const input = P.sceneInputFromPriced({ camere: draft.camere, corpuri: draft.corpuri }, priced, (c) => c.nume);
  const [room] = P.buildScene(input.rooms, input.cabinets);
  return { production, priced, room };
}
