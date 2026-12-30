/* Corpuri facute dupa regulile de constructie ale firmei (docs/23 §11), pentru teste: `section` = raspunsurile firmei, ca in sectiunea
   `production` din baza; lipsa unui raspuns = valoarea de pornire. */
import fs from 'node:fs';
import path from 'node:path';
import { productionResult } from '../src/production/model';
import type { ProductionRulesInput } from '../src/production/rules';
import type { ProductionPart, ProductionResult } from '../src/production/types';
import { resolveLegacyCatalog } from '../src/v2/catalog-v1';
import { ownRecipes } from '../src/v2/catalog-rows';
import { applyConstruction, constructionOfSections, type ConstructionRules } from '../src/v2/construction';
import { AZI, clona } from './harness.mjs';
import { offerOf } from './production-fixtures';

type AnyRec = Record<string, any>;
export const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'catalog.snapshot.json'), 'utf8')) as AnyRec;

/* catalogul rezolvat, cu regulile firmei puse pe el, ca in buildEngineCatalog */
export function ownResolved(section: AnyRec = {}, cat: AnyRec = catalog): AnyRec {
  const resolved = resolveLegacyCatalog(clona(cat) as never, { recipeSet: 'v2' } as never) as AnyRec;
  applyConstruction(resolved.rules, constructionOfSections({ production: section }));
  resolved.recipes = ownRecipes(resolved.recipes, undefined, resolved.rules.construction as ConstructionRules);
  return resolved;
}
/* proiectul dintr-o camera: `room` hotaraste piciorul si plinta */
export function ownProject(corpuri: AnyRec[], section: AnyRec = {}, room = 'bucatarie', cat: AnyRec = catalog): ProductionResult {
  const offer = offerOf(corpuri);
  offer.camere[0].tip = room;
  return productionResult(offer, clona(cat) as AnyRec, { azi: AZI, resolved: ownResolved(section, cat) }, section as ProductionRulesInput);
}
export const edges = (p: ProductionPart): string => (['L1', 'L2', 'W1', 'W2'] as const).map((k) => (p.edges[k] === '2' ? 2 : p.edges[k] ? 1 : 0)).join('');
