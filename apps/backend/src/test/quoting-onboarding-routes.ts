import type { CompanyPermission } from '@marketplace/shared';
import type { QuotingAccessKind } from '../modules/quoting/quoting-access.guard';

// OR-4 2d — lista COMPLETA a rutelor din QuotingOnboardingController, clasificata de mana (ca QUOTING_ROUTES).
// Asistentul scrie catalogul, regulile si antetul: totul cu QUOTING_CATALOG_MANAGE; starea se citeste si in doar citire.
export const QUOTING_ONBOARDING_ROUTES: Record<string, { access: QuotingAccessKind; permission: CompanyPermission }> = {
  onboardingStatus: { access: 'READ', permission: 'QUOTING_CATALOG_MANAGE' },
  useCommonCatalog: { access: 'WRITE', permission: 'QUOTING_CATALOG_MANAGE' },
  presignLogo: { access: 'WRITE', permission: 'QUOTING_CATALOG_MANAGE' },
  confirmLogo: { access: 'WRITE', permission: 'QUOTING_CATALOG_MANAGE' },
  removeLogo: { access: 'WRITE', permission: 'QUOTING_CATALOG_MANAGE' },
};
