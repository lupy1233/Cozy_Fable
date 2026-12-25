import { resolvedFromSnapshot, type PriceSnapshot, type production } from '@marketplace/pricing';
import { uniqueCabinetIds, type QuotingDraft } from '@marketplace/shared';
import type { CompanyPricingRules, QuotingProjectVersion } from '@prisma/client';
import { sectionsFromRow } from '../catalog-resolver.service';
import { bucharestToday } from '../quoting.helpers';

/* docs/23 — de unde vin regulile de gaurire ale unui calcul de productie.
   - ciorna: regulile de acum ale firmei;
   - versiunea inghetata: regulile puse in fotografia ei la inghetare, deci un fisier refacut mai tarziu are aceleasi gauri;
   - versiunea de dinainte de docs/23 (fara sectiune): regulile de acum ale firmei.
   Aici se alege doar sectiunea; valorile lipsa si limitele le pune motorul (resolveProductionRules, in worker). */

export type ProductionRulesInput = production.ProductionRulesInput;
export type ProductionRulesSource = production.ProductionDto['rulesSource'];
export interface ChosenProductionRules {
  rules: ProductionRulesInput;
  source: ProductionRulesSource;
}
type CompanyRulesRow = CompanyPricingRules | null;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** regulile din fotografia unei versiuni (la inghetare se scriu toate, completate cu cele implicite); null = versiune veche,
    fara sectiune. O sectiune incompleta se citeste ca regulile firmei: lipsa = valoarea implicita */
export function snapshotProduction(snapshot: unknown): ProductionRulesInput | null {
  const section = isObject(snapshot) ? snapshot.production : undefined;
  return isObject(section) ? (section as ProductionRulesInput) : null;
}

/** regulile de acum ale firmei; nicio regula schimbata (fara rand, {} sau grupe goale) = valorile implicite */
export function companyProductionRules(row: CompanyRulesRow): ChosenProductionRules {
  const rules = sectionsFromRow(row).production;
  const changed = Object.values(rules).some((group) => isObject(group) && Object.keys(group).length > 0);
  return { rules, source: changed ? 'COMPANY' : 'DEFAULT' };
}

/** tot ce intra in calculul unei versiuni: datele ei, fotografia de pret, ziua ei si regulile. Aceeasi intrare pentru pagina
    si pentru PDF-uri, deci aceeasi amprenta pe ecran, pe fise, pe etichete si in fisiere */
export async function versionProductionInput(
  version: Pick<QuotingProjectVersion, 'data' | 'priceSnapshot' | 'createdAt'>,
  companyRow: () => Promise<CompanyRulesRow>,
) {
  const frozen = snapshotProduction(version.priceSnapshot);
  const chosen: ChosenProductionRules = frozen ? { rules: frozen, source: 'VERSION' } : companyProductionRules(await companyRow());
  return {
    draft: uniqueCabinetIds(version.data as unknown as QuotingDraft),
    eng: resolvedFromSnapshot(version.priceSnapshot as unknown as PriceSnapshot),
    // ziua versiunii la Bucuresti, ca la pret si la celelalte documente
    day: bucharestToday(version.createdAt),
    ...chosen,
  };
}
