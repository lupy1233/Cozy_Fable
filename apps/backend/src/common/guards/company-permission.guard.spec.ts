import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { CompanyPermission } from '@marketplace/shared';
import type { CompanyMemberRole } from '@prisma/client';
import type { RequestWithCompany } from '../company-context/company-context';
import { CompanyPermissionGuard } from './company-permission.guard';

// OR-4 2b (D-OR-26): garda de permisiune urmeaza setarea firmei „angajatii obisnuiti vad costurile”.
// Pornita: EMPLOYEE_MANAGED primeste QUOTING_COSTS_VIEW si nimic altceva; oprita: matricea D-OR-7.
function contextFor(role: CompanyMemberRole, managedSeeQuotingCosts: boolean | undefined, permission: CompanyPermission) {
  const req: RequestWithCompany = {
    companyContext: {
      companyId: 'c1',
      memberRole: role,
      status: 'APPROVED',
      ...(managedSeeQuotingCosts === undefined ? {} : { permissionSettings: { managedSeeQuotingCosts } }),
    },
  };
  const reflector = { getAllAndOverride: () => permission } as unknown as Reflector;
  const ctx = { switchToHttp: () => ({ getRequest: () => req }), getHandler: () => null, getClass: () => null } as unknown as ExecutionContext;
  return { guard: new CompanyPermissionGuard(reflector), ctx };
}

describe('CompanyPermissionGuard + setarea D-OR-26', () => {
  it('QUOTING_COSTS_VIEW pentru angajatul obisnuit: pornita → acces; oprita sau lipsa → 403', () => {
    const on = contextFor('EMPLOYEE_MANAGED', true, 'QUOTING_COSTS_VIEW');
    expect(on.guard.canActivate(on.ctx)).toBe(true);
    for (const setting of [false, undefined]) {
      const off = contextFor('EMPLOYEE_MANAGED', setting, 'QUOTING_COSTS_VIEW');
      expect(() => off.guard.canActivate(off.ctx)).toThrow(
        expect.objectContaining({ status: 403, response: expect.objectContaining({ details: { permission: 'QUOTING_COSTS_VIEW' } }) }),
      );
    }
  });

  it('setarea pornita nu da QUOTING_CATALOG_MANAGE angajatului obisnuit', () => {
    const c = contextFor('EMPLOYEE_MANAGED', true, 'QUOTING_CATALOG_MANAGE');
    expect(() => c.guard.canActivate(c.ctx)).toThrow(expect.objectContaining({ status: 403 }));
  });

  it('setarea oprita nu ia costurile celorlalte roluri', () => {
    for (const role of ['OWNER', 'MANAGER', 'EMPLOYEE_TRUSTED'] as const) {
      const c = contextFor(role, false, 'QUOTING_COSTS_VIEW');
      expect(c.guard.canActivate(c.ctx)).toBe(true);
    }
  });
});
