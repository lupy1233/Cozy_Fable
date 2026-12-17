import type { CompanyMemberRole, CompanyStatus } from '@prisma/client';
import { canInCompany, type CompanyPermission, type CompanyPermissionSettings } from '@marketplace/shared';
import type { CompanyEntitlements, FeatureAccessMode } from '../../modules/entitlements/entitlements.service';

// Context firma rezolvat de CompanyApprovedGuard si atasat pe request,
// reutilizat de SubscriptionActiveGuard si de servicii (evita lookup dublu).
export interface CompanyContext {
  companyId: string;
  memberRole: CompanyMemberRole;
  status: CompanyStatus;
  // setat de SubscriptionActiveGuard
  subscriptionId?: string;
  gatingDelayMinutes?: number;
  // E-admin-platform-58: planul activ + functiile lui (SubscriptionActiveGuard / PlanFeatureGuard)
  entitlements?: CompanyEntitlements;
  // OR-3 (D-OR-12): FULL / READ_ONLY / NONE, setat de QuotingAccessGuard pe rutele /quoting
  quotingAccess?: FeatureAccessMode;
  // OR-4 2b (D-OR-26): setarile firmei care schimba permisiunile (setat de CompanyApprovedGuard din randul firmei).
  // Lipsa (context construit de mana) = regula D-OR-7: canInCompany nu da costurile angajatului obisnuit.
  permissionSettings?: CompanyPermissionSettings;
}

// Singurul loc din backend care hotaraste o permisiune in firma (garda, servicii, /quoting/access, documente).
export function companyCan(ctx: Pick<CompanyContext, 'memberRole' | 'permissionSettings'> | null | undefined, permission: CompanyPermission): boolean {
  return canInCompany(ctx?.memberRole, permission, ctx?.permissionSettings);
}

// Augmentare request Express cu contextul firmei.
export interface RequestWithCompany {
  companyContext?: CompanyContext;
}
