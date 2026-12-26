import type { CompanyPermission } from '@marketplace/shared';
import type { QuotingAccessKind } from '../modules/quoting/quoting-access.guard';

// docs/23 — lista COMPLETA a rutelor din QuotingProductionController, clasificata de mana (ca QUOTING_ROUTES).
// Amandoua sunt READ (nu scriu nimic; in doar citire se calculeaza ciorna salvata) si pentru orice membru (fara preturi).
export const QUOTING_PRODUCTION_ROUTES: Record<string, { access: QuotingAccessKind; permission: CompanyPermission }> = {
  draftProduction: { access: 'READ', permission: 'QUOTING_USE' },
  versionProduction: { access: 'READ', permission: 'QUOTING_USE' },
};
