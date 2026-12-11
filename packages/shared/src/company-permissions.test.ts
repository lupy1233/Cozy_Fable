import { describe, expect, it } from 'vitest';
import { COMPANY_PERMISSIONS, COMPANY_ROLE_PERMISSIONS, can } from './company-permissions';
import { COMPANY_MEMBER_ROLES } from './enums';

// Matricea e o copie a verificarilor din backend — orice schimbare aici e o schimbare de permisiuni.
describe('company permissions (E-admin-platform-58)', () => {
  it('pins the role → permission matrix', () => {
    const all = ['BILLING_MANAGE', 'MEMBERS_MANAGE', 'COMPANY_PROFILE_EDIT', 'CLAIMS_ASSIGN', 'CLAIMS_CREATE', 'QUOTING_USE', 'QUOTING_CATALOG_MANAGE', 'QUOTING_COSTS_VIEW'];
    expect(COMPANY_ROLE_PERMISSIONS).toEqual({
      OWNER: all,
      MANAGER: all,
      // D-OR-7 (PO 2026-12-10): angajatul de incredere vede si preturile de cost
      EMPLOYEE_TRUSTED: ['CLAIMS_CREATE', 'QUOTING_USE', 'QUOTING_COSTS_VIEW'],
      EMPLOYEE_MANAGED: ['QUOTING_USE'],
    });
  });

  it('covers every company role', () => {
    expect(Object.keys(COMPANY_ROLE_PERMISSIONS).sort()).toEqual([...COMPANY_MEMBER_ROLES].sort());
  });

  it.each(COMPANY_PERMISSIONS.filter((p) => !['CLAIMS_CREATE', 'QUOTING_USE', 'QUOTING_COSTS_VIEW'].includes(p)))('can(%s): only OWNER and MANAGER', (permission) => {
    expect(can('OWNER', permission)).toBe(true);
    expect(can('MANAGER', permission)).toBe(true);
    expect(can('EMPLOYEE_TRUSTED', permission)).toBe(false);
    expect(can('EMPLOYEE_MANAGED', permission)).toBe(false);
  });

  // a5 (PO 2026-11-13): angajatul cu acces complet preia (mereu pentru el), cel cu rol limitat nu
  it('can(CLAIMS_CREATE): everyone except EMPLOYEE_MANAGED', () => {
    expect(can('OWNER', 'CLAIMS_CREATE')).toBe(true);
    expect(can('MANAGER', 'CLAIMS_CREATE')).toBe(true);
    expect(can('EMPLOYEE_TRUSTED', 'CLAIMS_CREATE')).toBe(true);
    expect(can('EMPLOYEE_MANAGED', 'CLAIMS_CREATE')).toBe(false);
  });

  // OR-3 (D-OR-7): toti folosesc unealta; costurile le vad toti in afara de EMPLOYEE_MANAGED
  it('can(QUOTING_USE): every role; can(QUOTING_COSTS_VIEW): everyone except EMPLOYEE_MANAGED', () => {
    for (const role of ['OWNER', 'MANAGER', 'EMPLOYEE_TRUSTED', 'EMPLOYEE_MANAGED'] as const) expect(can(role, 'QUOTING_USE')).toBe(true);
    expect(can('EMPLOYEE_TRUSTED', 'QUOTING_COSTS_VIEW')).toBe(true);
    expect(can('EMPLOYEE_MANAGED', 'QUOTING_COSTS_VIEW')).toBe(false);
    expect(can('EMPLOYEE_TRUSTED', 'QUOTING_CATALOG_MANAGE')).toBe(false);
  });

  it('no role → no permission', () => {
    expect(can(null, 'BILLING_MANAGE')).toBe(false);
    expect(can(undefined, 'CLAIMS_ASSIGN')).toBe(false);
  });
});
