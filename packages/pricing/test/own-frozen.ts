/* corpurile unei versiuni inghetate, cu regulile ei scrise intregi (docs/23 §11.1): folosite de own-frozen.test.ts */
import { createHash } from 'node:crypto';
import { productionResult } from '../src/production/model';
import type { ProductionRulesInput } from '../src/production/rules';
import type { ProductionResult } from '../src/production/types';
import { resolveLegacyCatalog } from '../src/v2/catalog-v1';
import { ownRecipes } from '../src/v2/catalog-rows';
import { applyConstruction, type ConstructionRules } from '../src/v2/construction';
import { AZI, clona } from './harness.mjs';
import { catalog, edges } from './own-construction';
import { offerOf } from './production-fixtures';

type AnyRec = Record<string, any>;
export interface FrozenRules { construction: ConstructionRules; production: ProductionRulesInput }

/* cate un rand pe piesa: cota finita, cota de taiere, cantul si amprenta gaurilor ei; la sfarsit, feroneria corpului */
export function made(r: ProductionResult): string[] {
  const n = (x: number): number => Math.round(x * 100) / 100, count = new Map<string, number>();
  for (const h of r.model.cabinets.flatMap((c) => c.hardware)) count.set(h.kind, (count.get(h.kind) ?? 0) + 1);
  return [
    ...r.model.parts.map((p) => {
      const holes = p.ops.map((o) => (o.kind === 'HOLE' ? [o.purpose, o.face, n(o.p), n(o.q), o.d, o.through ? 'T' : n(o.depth)] : [o.kind])).map((x) => x.join(' ')).sort();
      return `${p.codeKey ?? p.kind} x${p.quantity} ${n(p.length)}x${n(p.width)}x${p.thickness} taiat ${n(p.cutLength)}x${n(p.cutWidth)} cant ${edges(p)} gauri ${holes.length} ${createHash('sha1').update(holes.join('|')).digest('hex').slice(0, 10)}`;
    }),
    `feronerie ${[...count].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k} ${v}`).join(', ')}`,
  ];
}
export function frozenProject(cabinet: AnyRec, room: string, rules: FrozenRules): ProductionResult {
  const resolved = resolveLegacyCatalog(clona(catalog) as never, { recipeSet: 'v2' } as never) as AnyRec, k = clona(rules.construction) as ConstructionRules;
  applyConstruction(resolved.rules, k);
  resolved.recipes = ownRecipes(resolved.recipes, undefined, k);
  const offer = offerOf([clona(cabinet) as AnyRec]);
  offer.camere[0].tip = room;
  return productionResult(offer, clona(catalog) as AnyRec, { azi: AZI, resolved }, clona(rules.production) as ProductionRulesInput);
}
