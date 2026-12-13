import 'reflect-metadata';
import { RequestMethod } from '@nestjs/common';
import { GUARDS_METADATA, INTERCEPTORS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';
import { CompanyApprovedGuard } from '../../../common/guards/company-approved.guard';
import { COMPANY_PERMISSION_KEY, CompanyPermissionGuard } from '../../../common/guards/company-permission.guard';
import { NoStoreInterceptor } from '../../../common/http/no-store.interceptor';
import { UserThrottlerGuard } from '../../../common/throttler/client-ip-throttler.guard';
import { QUOTING_SEND_ROUTES as ROUTES } from '../../../test/quoting-send-routes';
import { routeHandlers } from '../../../test/quoting-routes';
import { AuditInterceptor } from '../../audit/audit.interceptor';
import { ROLES_KEY } from '../../auth/decorators/roles.decorator';
import { QUOTING_ACCESS_KEY, QuotingAccessGuard } from '../quoting-access.guard';
import { QuotingSendController } from './quoting-send.controller';

// OR-6 — rutele trimiterii: aceleasi garzi ca restul uneltei; optiunile sunt READ (motivul se vede si in doar citire),
// trimiterea e WRITE si are cheie de idempotenta; limita pe membru pe amandoua; niciun raspuns in cache.
const handlerOf = (name: string) => (QuotingSendController.prototype as unknown as Record<string, () => unknown>)[name];

describe('QuotingSendController — lista rutelor (OR-6)', () => {
  const handlers = routeHandlers(QuotingSendController);

  it('fiecare ruta e clasificata in tabel si fiecare rand e o ruta', () => {
    expect([...handlers].sort()).toEqual(Object.keys(ROUTES).sort());
  });

  it('@QuotingAccess si permisiunea efectiva sunt cele din tabel; GET e mereu READ', () => {
    const reflector = new Reflector();
    for (const name of handlers) {
      const h = handlerOf(name);
      expect([name, Reflect.getMetadata(QUOTING_ACCESS_KEY, h)]).toEqual([name, ROUTES[name].access]);
      expect([name, reflector.getAllAndOverride(COMPANY_PERMISSION_KEY, [h, QuotingSendController])]).toEqual([name, ROUTES[name].permission]);
      if (Reflect.getMetadata(METHOD_METADATA, h) === RequestMethod.GET) expect([name, ROUTES[name].access]).toEqual([name, 'READ']);
    }
    // D-OR-16 / D-OR-27: in doar citire se vad optiunile (cu motivul), dar nu se trimite
    expect(ROUTES.sendOptions.access).toBe('READ');
    expect(ROUTES.send.access).toBe('WRITE');
  });

  it('garzile clasei in ordine, doar COMPANY_USER, fara cache; limita pe membru pe ambele rute', () => {
    expect(Reflect.getMetadata(PATH_METADATA, QuotingSendController)).toBe('quoting');
    expect(Reflect.getMetadata(GUARDS_METADATA, QuotingSendController)).toEqual([CompanyApprovedGuard, QuotingAccessGuard, CompanyPermissionGuard]);
    expect(Reflect.getMetadata(ROLES_KEY, QuotingSendController)).toEqual([UserRole.COMPANY_USER]);
    expect(Reflect.getMetadata(INTERCEPTORS_METADATA, QuotingSendController)).toEqual([NoStoreInterceptor, AuditInterceptor]);
    const throttled = new Set(['sendOptions', 'send']);
    for (const name of handlers) {
      expect([name, Reflect.getMetadata(GUARDS_METADATA, handlerOf(name))]).toEqual([name, throttled.has(name) ? [UserThrottlerGuard] : undefined]);
    }
  });
});
