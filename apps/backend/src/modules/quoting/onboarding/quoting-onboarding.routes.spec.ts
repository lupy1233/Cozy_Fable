import 'reflect-metadata';
import { RequestMethod } from '@nestjs/common';
import { GUARDS_METADATA, INTERCEPTORS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';
import { can } from '@marketplace/shared';
import { CompanyApprovedGuard } from '../../../common/guards/company-approved.guard';
import { COMPANY_PERMISSION_KEY, CompanyPermissionGuard } from '../../../common/guards/company-permission.guard';
import { NoStoreInterceptor } from '../../../common/http/no-store.interceptor';
import { UserThrottlerGuard } from '../../../common/throttler/client-ip-throttler.guard';
import { QUOTING_ONBOARDING_ROUTES as ROUTES } from '../../../test/quoting-onboarding-routes';
import { routeHandlers } from '../../../test/quoting-routes';
import { AuditInterceptor } from '../../audit/audit.interceptor';
import { ROLES_KEY } from '../../auth/decorators/roles.decorator';
import { QUOTING_ACCESS_KEY, QuotingAccessGuard } from '../quoting-access.guard';
import { QuotingOnboardingController } from './quoting-onboarding.controller';

// OR-4 2d — rutele asistentului de pornire: aceleasi garzi ca restul uneltei, doar cine administreaza catalogul,
// scrierile cer unealta activa (WRITE), niciun raspuns in cache.
const handlerOf = (name: string) => (QuotingOnboardingController.prototype as unknown as Record<string, () => unknown>)[name];

describe('QuotingOnboardingController — lista rutelor (OR-4 2d)', () => {
  const handlers = routeHandlers(QuotingOnboardingController);

  it('fiecare ruta e clasificata in tabel si fiecare rand e o ruta', () => {
    expect([...handlers].sort()).toEqual(Object.keys(ROUTES).sort());
  });

  it('@QuotingAccess si permisiunea efectiva sunt cele din tabel; GET e READ, restul WRITE', () => {
    const reflector = new Reflector();
    for (const name of handlers) {
      const h = handlerOf(name);
      expect([name, Reflect.getMetadata(QUOTING_ACCESS_KEY, h)]).toEqual([name, ROUTES[name].access]);
      expect([name, reflector.getAllAndOverride(COMPANY_PERMISSION_KEY, [h, QuotingOnboardingController])]).toEqual([name, ROUTES[name].permission]);
      const isGet = Reflect.getMetadata(METHOD_METADATA, h) === RequestMethod.GET;
      expect([name, ROUTES[name].access]).toEqual([name, isGet ? 'READ' : 'WRITE']);
    }
  });

  it('angajatul supravegheat si angajatul de incredere nu ajung la nicio ruta', () => {
    for (const name of handlers) {
      expect([name, can('EMPLOYEE_MANAGED', ROUTES[name].permission)]).toEqual([name, false]);
      expect([name, can('EMPLOYEE_TRUSTED', ROUTES[name].permission)]).toEqual([name, false]);
      expect([name, can('OWNER', ROUTES[name].permission), can('MANAGER', ROUTES[name].permission)]).toEqual([name, true, true]);
    }
  });

  it('garzile clasei in ordine, doar COMPANY_USER, fara cache; limita pe membru pe toate rutele in afara stergerii', () => {
    expect(Reflect.getMetadata(PATH_METADATA, QuotingOnboardingController)).toBe('quoting');
    expect(Reflect.getMetadata(GUARDS_METADATA, QuotingOnboardingController)).toEqual([CompanyApprovedGuard, QuotingAccessGuard, CompanyPermissionGuard]);
    expect(Reflect.getMetadata(ROLES_KEY, QuotingOnboardingController)).toEqual([UserRole.COMPANY_USER]);
    expect(Reflect.getMetadata(INTERCEPTORS_METADATA, QuotingOnboardingController)).toEqual([NoStoreInterceptor, AuditInterceptor]);
    for (const name of handlers) {
      expect([name, Reflect.getMetadata(GUARDS_METADATA, handlerOf(name))]).toEqual([name, name === 'removeLogo' ? undefined : [UserThrottlerGuard]]);
    }
  });
});
