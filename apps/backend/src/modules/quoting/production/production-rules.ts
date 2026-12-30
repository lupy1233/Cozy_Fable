import { production, resolvedFromSnapshot, type PriceSnapshot, type PricingRules } from '@marketplace/pricing';
import { uniqueCabinetIds, type QuotingDraft } from '@marketplace/shared';
import type { CompanyPricingRules, QuotingProjectVersion } from '@prisma/client';
import { sectionsFromRow } from '../catalog-resolver.service';
import { bucharestToday } from '../quoting.helpers';

/* docs/23 — de unde vin regulile de gaurire ale unui calcul de productie.
   - ciorna: regulile de acum ale firmei;
   - versiunea inghetata: regulile puse in fotografia ei la inghetare, deci un fisier refacut mai tarziu are aceleasi gauri;
   - versiunea de dinainte de docs/23 (fara sectiune): regulile de acum ale firmei.
   Aici se alege doar sectiunea; valorile lipsa si limitele le pune motorul (resolveProductionRules, in worker).
   Regulile de constructie (docs/23 §11) nu se aleg aici: vin odata cu datele motorului (`resolved.rules.construction`), la o versiune
   din fotografia ei de pret. Fara ele calculul e cel dinainte, deci nici grupele care tin de ele nu intra in el. */

export type ProductionRulesInput = production.ProductionRulesInput;
export type ProductionRulesSource = production.ProductionDto['rulesSource'];
export interface ChosenProductionRules {
  rules: ProductionRulesInput;
  source: ProductionRulesSource;
}
type CompanyRulesRow = CompanyPricingRules | null;
type Construction = PricingRules['construction'];

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/** un raspuns adevarat, nu doar grupe goale; null = „nu facem”, deci raspuns */
const isAnswered = (v: unknown): boolean => (isObject(v) ? Object.values(v).some(isAnswered) : v !== undefined);
const CONSTRUCTION_GROUPS: readonly string[] = ['construction', 'lists', 'machine'];

/** regulile din fotografia unei versiuni (la inghetare se scriu toate, completate cu cele implicite); null = versiune veche,
    fara sectiune. O sectiune incompleta se citeste ca regulile firmei: lipsa = valoarea implicita */
export function snapshotProduction(snapshot: unknown): ProductionRulesInput | null {
  const section = isObject(snapshot) ? snapshot.production : undefined;
  return isObject(section) ? (section as ProductionRulesInput) : null;
}

/** datele unei versiuni, gata de desenat si de gaurit. Versiunile inghetate inainte de docs/23 (fotografia fara `arrangement`)
    se deseneaza cum au fost trimise: corpurile lor primesc aici semnul asezarii vechi, doar la citire (versiunea ramane
    neatinsa). De folosit peste tot unde dintr-o versiune iese un desen, o scena 3D sau un program de gaurire */
export function versionDraft(version: { data: unknown; priceSnapshot: unknown }): QuotingDraft {
  const draft = version.data as QuotingDraft;
  const at = isObject(version.priceSnapshot) ? Number(version.priceSnapshot.arrangement) : NaN;
  if (at >= production.ARRANGEMENT_VERSION || !Array.isArray(draft?.corpuri)) return draft;
  return { ...draft, corpuri: draft.corpuri.map((c) => ({ ...c, asezareVeche: true })) };
}

/** regulile de acum ale firmei; nicio regula schimbata (fara rand, {} sau grupe goale) = valorile implicite. `construction` = regulile de
    constructie ale aceluiasi calcul (lipsa = geometria dinainte). Lista intrebarilor sarite (`later`) nu iese din rutele de reguli */
export function companyProductionRules(row: CompanyRulesRow, construction?: Construction): ChosenProductionRules {
  const groups = Object.entries(sectionsFromRow(row).production).filter(([g]) => g !== 'later' && (construction || !CONSTRUCTION_GROUPS.includes(g)));
  return { rules: Object.fromEntries(groups) as ProductionRulesInput, source: groups.some(([, group]) => isAnswered(group)) ? 'COMPANY' : 'DEFAULT' };
}

/** sectiunea `production` a fotografiei, la inghetare: regulile din acest moment, TOATE (si cele de pornire). Cu regulile de constructie
    poarta si semnul `frozen`: la citire motorul nu mai completeaza ce lipseste cu valori aparute dupa inghetare */
export function frozenProductionRules(row: CompanyRulesRow, construction: Construction) {
  const rules = production.resolveProductionRules(sectionsFromRow(row).production, { construction });
  return construction ? { ...rules, frozen: true as const } : rules;
}

/** tot ce intra in calculul unei versiuni: datele ei, fotografia de pret, ziua ei si regulile. Aceeasi intrare pentru pagina
    si pentru PDF-uri, deci aceeasi amprenta pe ecran, pe fise, pe etichete si in fisiere */
export async function versionProductionInput(
  version: Pick<QuotingProjectVersion, 'data' | 'priceSnapshot' | 'createdAt'>,
  companyRow: () => Promise<CompanyRulesRow>,
) {
  const frozen = snapshotProduction(version.priceSnapshot);
  const eng = resolvedFromSnapshot(version.priceSnapshot as unknown as PriceSnapshot);
  const chosen: ChosenProductionRules = frozen ? { rules: frozen, source: 'VERSION' } : companyProductionRules(await companyRow(), eng.resolved.rules?.construction);
  return {
    draft: uniqueCabinetIds(versionDraft(version)),
    eng,
    // ziua versiunii la Bucuresti, ca la pret si la celelalte documente
    day: bucharestToday(version.createdAt),
    ...chosen,
  };
}
