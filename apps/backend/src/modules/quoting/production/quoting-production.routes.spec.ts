import 'reflect-metadata';
import { RequestMethod } from '@nestjs/common';
import { GUARDS_METADATA, INTERCEPTORS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';
import { CompanyApprovedGuard } from '../../../common/guards/company-approved.guard';
import { COMPANY_PERMISSION_KEY, CompanyPermissionGuard } from '../../../common/guards/company-permission.guard';
import { NoStoreInterceptor } from '../../../common/http/no-store.interceptor';
import { UserThrottlerGuard } from '../../../common/throttler/client-ip-throttler.guard';
import { QUOTING_PRODUCTION_ROUTES as ROUTES } from '../../../test/quoting-production-routes';
import { routeHandlers } from '../../../test/quoting-routes';
import { AuditInterceptor } from '../../audit/audit.interceptor';
import { ROLES_KEY } from '../../auth/decorators/roles.decorator';
import { QUOTING_ACCESS_KEY, QuotingAccessGuard } from '../quoting-access.guard';
import { QuotingProductionController } from './quoting-production.controller';

// docs/23 — rutele productiei: aceleasi garzi ca restul uneltei, deschise in doar citire si oricarui membru (fara preturi),
// cu limita pe membru si fara cache.
const handlerOf = (name: string) => (QuotingProductionController.prototype as unknown as Record<string, () => unknown>)[name];

describe('QuotingProductionController — lista rutelor (docs/23)', () => {
  const handlers = routeHandlers(QuotingProductionController);

  it('fiecare ruta e clasificata in tabel si fiecare rand e o ruta', () => {
    expect([...handlers].sort()).toEqual(Object.keys(ROUTES).sort());
  });

  it('drumurile si metodele: ciorna prin POST (corpul poarta ciorna nesalvata), versiunea prin GET', () => {
    const route = (name: string) => [Reflect.getMetadata(METHOD_METADATA, handlerOf(name)), Reflect.getMetadata(PATH_METADATA, handlerOf(name))];
    expect(Reflect.getMetadata(PATH_METADATA, QuotingProductionController)).toBe('quoting');
    expect(route('draftProduction')).toEqual([RequestMethod.POST, 'projects/:id/production']);
    expect(route('versionProduction')).toEqual([RequestMethod.GET, 'projects/:id/versions/:versionNo/production']);
  });

  it('@QuotingAccess si permisiunea efectiva sunt cele din tabel: READ si QUOTING_USE', () => {
    const reflector = new Reflector();
    for (const name of handlers) {
      const h = handlerOf(name);
      expect([name, Reflect.getMetadata(QUOTING_ACCESS_KEY, h)]).toEqual([name, ROUTES[name].access]);
      expect([name, reflector.getAllAndOverride(COMPANY_PERMISSION_KEY, [h, QuotingProductionController])]).toEqual([name, ROUTES[name].permission]);
      expect([name, ROUTES[name]]).toEqual([name, { access: 'READ', permission: 'QUOTING_USE' }]);
    }
  });

  it('garzile clasei in ordine, doar COMPANY_USER, fara cache; fiecare ruta are limita pe membru', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, QuotingProductionController)).toEqual([CompanyApprovedGuard, QuotingAccessGuard, CompanyPermissionGuard]);
    expect(Reflect.getMetadata(ROLES_KEY, QuotingProductionController)).toEqual([UserRole.COMPANY_USER]);
    expect(Reflect.getMetadata(INTERCEPTORS_METADATA, QuotingProductionController)).toEqual([NoStoreInterceptor, AuditInterceptor]);
    for (const name of handlers) expect([name, Reflect.getMetadata(GUARDS_METADATA, handlerOf(name))]).toEqual([name, [UserThrottlerGuard]]);
  });
});
