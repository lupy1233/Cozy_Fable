import type { CompanyMemberRole } from './enums';

// E-admin-platform-58 — matricea rol → permisiuni in firma. Copiaza EXACT verificarile existente
// din backend (nicio permisiune schimbata):
// - BILLING_MANAGE: CompanyManagerGuard (cumparari, comenzi, facturi) + billingEmail in CompanyDto
// - MEMBERS_MANAGE: CompaniesService.requireManager la addMember/changeMemberRole/removeMember
//   (regulile suplimentare despre OWNER raman in service)
// - COMPANY_PROFILE_EDIT: CompaniesService.requireManager la profil/locatii/portofoliu
// - CLAIMS_ASSIGN: ClaimsService.assign (reatribuire preluare) + la preluare: alegerea unui coleg
//   sau "Atribui mai tarziu" (a5)
// - CLAIMS_CREATE: ClaimsService.create (preluare); fara CLAIMS_ASSIGN preia doar pentru sine (a5)
// OR-3 (D-OR-7, confirmata de PO 2026-12-10) — unealta de ofertare:
// - QUOTING_USE: proiecte si editor (toate rolurile);
// - QUOTING_CATALOG_MANAGE: catalogul, regulile si retetele firmei (OWNER, MANAGER);
// - QUOTING_COSTS_VIEW: preturi de cost, adaosuri, marja (OWNER, MANAGER, EMPLOYEE_TRUSTED); fara ea,
//   doar calculul facut pe server, fara preturi de cost si fara adaosuri.
export const COMPANY_PERMISSIONS = [
  'BILLING_MANAGE',
  'MEMBERS_MANAGE',
  'COMPANY_PROFILE_EDIT',
  'CLAIMS_ASSIGN',
  'CLAIMS_CREATE',
  'QUOTING_USE',
  'QUOTING_CATALOG_MANAGE',
  'QUOTING_COSTS_VIEW',
] as const;
export type CompanyPermission = (typeof COMPANY_PERMISSIONS)[number];

const LEADERSHIP: readonly CompanyPermission[] = Object.freeze([...COMPANY_PERMISSIONS]);

export const COMPANY_ROLE_PERMISSIONS: Readonly<Record<CompanyMemberRole, readonly CompanyPermission[]>> =
  Object.freeze({
    OWNER: LEADERSHIP,
    MANAGER: LEADERSHIP,
    EMPLOYEE_TRUSTED: Object.freeze(['CLAIMS_CREATE', 'QUOTING_USE', 'QUOTING_COSTS_VIEW'] as const),
    EMPLOYEE_MANAGED: Object.freeze(['QUOTING_USE'] as const),
  });

export function can(role: CompanyMemberRole | null | undefined, permission: CompanyPermission): boolean {
  if (!role) return false;
  return COMPANY_ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

// OR-4 2b (D-OR-26, PO 2026-12-12): setarile firmei care schimba matricea de mai sus.
// - managedSeeQuotingCosts: „angajatii obisnuiti vad costurile” (implicit pornita). Pornita, EMPLOYEE_MANAGED primeste si
//   QUOTING_COSTS_VIEW; oprita sau necunoscuta (context construit fara setari), ramane regula D-OR-7.
// Nicio alta permisiune nu se schimba: catalogul, regulile si procentele raman la OWNER si MANAGER (QUOTING_CATALOG_MANAGE).
export interface CompanyPermissionSettings {
  managedSeeQuotingCosts?: boolean;
}

// Singurul loc care hotaraste o permisiune in firma tinand cont de setarile ei. Garzile, serviciile si /quoting/access
// il folosesc pe acesta, nu `can` direct, pentru QUOTING_COSTS_VIEW.
export function canInCompany(
  role: CompanyMemberRole | null | undefined,
  permission: CompanyPermission,
  settings?: CompanyPermissionSettings | null,
): boolean {
  if (can(role, permission)) return true;
  return permission === 'QUOTING_COSTS_VIEW' && role === 'EMPLOYEE_MANAGED' && settings?.managedSeeQuotingCosts === true;
}
