import 'reflect-metadata';
import { GUARDS_METADATA, INTERCEPTORS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';
import { can } from '@marketplace/shared';
import { CompanyApprovedGuard } from '../../../common/guards/company-approved.guard';
import { COMPANY_PERMISSION_KEY, CompanyPermissionGuard } from '../../../common/guards/company-permission.guard';
import { NoStoreInterceptor } from '../../../common/http/no-store.interceptor';
import { UserThrottlerGuard } from '../../../common/throttler/client-ip-throttler.guard';
import { QUOTING_ESTIMATE_ROUTES as ROUTES } from '../../../test/quoting-estimate-routes';
import { routeHandlers } from '../../../test/quoting-routes';
import { ROLES_KEY } from '../../auth/decorators/roles.decorator';
import { QUOTING_ACCESS_KEY, QuotingAccessGuard } from '../quoting-access.guard';
import { AdminEstimateReportController } from './admin-estimate-report.controller';
import { QuotingEstimateController } from './quoting-estimate.controller';

// OR-8a — rutele estimarii: garzile uneltei (Silver → 403), orice membru, limita pe membru (acelasi contor ca /calculate),
// fara cache; raportul din Admin doar pentru ADMIN.
const handlerOf = (c: { prototype: object }, name: string) => (c.prototype as unknown as Record<string, () => unknown>)[name];

describe('QuotingEstimateController — lista rutelor (OR-8a)', () => {
  const handlers = routeHandlers(QuotingEstimateController);

  it('fiecare ruta e clasificata in tabel si fiecare rand e o ruta', () => {
    expect([...handlers].sort()).toEqual(Object.keys(ROUTES).sort());
  });

  it('@QuotingAccess si permisiunea efectiva sunt cele din tabel; toate rolurile firmei ajung', () => {
    const reflector = new Reflector();
    for (const name of handlers) {
      const h = handlerOf(QuotingEstimateController, name);
      expect([name, Reflect.getMetadata(QUOTING_ACCESS_KEY, h)]).toEqual([name, ROUTES[name].access]);
      expect([name, reflector.getAllAndOverride(COMPANY_PERMISSION_KEY, [h, QuotingEstimateController])]).toEqual([name, ROUTES[name].permission]);
      for (const role of ['OWNER', 'MANAGER', 'EMPLOYEE_TRUSTED', 'EMPLOYEE_MANAGED'] as const) expect([name, role, can(role, ROUTES[name].permission)]).toEqual([name, role, true]);
    }
  });

  it('garzile clasei in ordine, doar COMPANY_USER, fara cache; limita pe membru', () => {
    expect(Reflect.getMetadata(PATH_METADATA, QuotingEstimateController)).toBe('quoting');
    expect(Reflect.getMetadata(GUARDS_METADATA, QuotingEstimateController)).toEqual([CompanyApprovedGuard, QuotingAccessGuard, CompanyPermissionGuard]);
    expect(Reflect.getMetadata(ROLES_KEY, QuotingEstimateController)).toEqual([UserRole.COMPANY_USER]);
    expect(Reflect.getMetadata(INTERCEPTORS_METADATA, QuotingEstimateController)).toEqual([NoStoreInterceptor]);
    for (const name of handlers) expect([name, Reflect.getMetadata(GUARDS_METADATA, handlerOf(QuotingEstimateController, name))]).toEqual([name, [UserThrottlerGuard]]);
    const h = handlerOf(QuotingEstimateController, 'estimate');
    expect([Reflect.getMetadata(PATH_METADATA, h), Reflect.getMetadata(METHOD_METADATA, h)]).toEqual(['claims/:claimSlotId/estimate', RequestMethod.GET]);
  });

  it('raportul din Admin: GET admin/sizing/estimate-report, doar ADMIN', () => {
    expect(routeHandlers(AdminEstimateReportController)).toEqual(['report']);
    expect(Reflect.getMetadata(PATH_METADATA, AdminEstimateReportController)).toBe('admin/sizing');
    expect(Reflect.getMetadata(ROLES_KEY, AdminEstimateReportController)).toEqual([UserRole.ADMIN]);
    const h = handlerOf(AdminEstimateReportController, 'report');
    expect([Reflect.getMetadata(PATH_METADATA, h), Reflect.getMetadata(METHOD_METADATA, h)]).toEqual(['estimate-report', RequestMethod.GET]);
  });
});
