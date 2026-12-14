import type { CompanyPermission } from '@marketplace/shared';
import type { QuotingAccessKind } from '../modules/quoting/quoting-access.guard';

// OR-8a — lista COMPLETA a rutelor din QuotingEstimateController, clasificata de mana (ca QUOTING_IMPORT_ROUTES).
// Estimarea ruleaza motorul (ca /calculate si previzualizarea importului): WRITE, orice membru (QUOTING_USE);
// costurile si orele firmei ies doar pentru QUOTING_COSTS_VIEW, in serviciu (D-OR-26).
export const QUOTING_ESTIMATE_ROUTES: Record<string, { access: QuotingAccessKind; permission: CompanyPermission }> = {
  estimate: { access: 'WRITE', permission: 'QUOTING_USE' },
};
