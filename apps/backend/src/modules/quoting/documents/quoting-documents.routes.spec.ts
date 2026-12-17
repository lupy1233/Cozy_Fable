import 'reflect-metadata';
import { RequestMethod } from '@nestjs/common';
import { GUARDS_METADATA, INTERCEPTORS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';
import { CompanyApprovedGuard } from '../../../common/guards/company-approved.guard';
import { COMPANY_PERMISSION_KEY, CompanyPermissionGuard } from '../../../common/guards/company-permission.guard';
import { NoStoreInterceptor } from '../../../common/http/no-store.interceptor';
import { UserThrottlerGuard } from '../../../common/throttler/client-ip-throttler.guard';
import { QUOTING_DOCUMENTS_ROUTES as ROUTES } from '../../../test/quoting-documents-routes';
import { routeHandlers } from '../../../test/quoting-routes';
import { AuditInterceptor } from '../../audit/audit.interceptor';
import { ROLES_KEY } from '../../auth/decorators/roles.decorator';
import { QUOTING_ACCESS_KEY, QuotingAccessGuard } from '../quoting-access.guard';
import { QuotingDocumentsController } from './quoting-documents.controller';

// OR-4 2b — rutele documentelor: aceleasi garzi ca restul uneltei; generarea si descarcarea raman deschise in doar citire
// (D-OR-27), stergerea nu; limita pe membru la generare si la descarcare; niciun raspuns in cache.
const handlerOf = (name: string) => (QuotingDocumentsController.prototype as unknown as Record<string, () => unknown>)[name];

describe('QuotingDocumentsController — lista rutelor (OR-4 2b)', () => {
  const handlers = routeHandlers(QuotingDocumentsController);

  it('fiecare ruta e clasificata in tabel si fiecare rand e o ruta', () => {
    expect([...handlers].sort()).toEqual(Object.keys(ROUTES).sort());
  });

  it('@QuotingAccess si permisiunea efectiva sunt cele din tabel; GET e mereu READ', () => {
    const reflector = new Reflector();
    for (const name of handlers) {
      const h = handlerOf(name);
      expect([name, Reflect.getMetadata(QUOTING_ACCESS_KEY, h)]).toEqual([name, ROUTES[name].access]);
      expect([name, reflector.getAllAndOverride(COMPANY_PERMISSION_KEY, [h, QuotingDocumentsController])]).toEqual([name, ROUTES[name].permission]);
      if (Reflect.getMetadata(METHOD_METADATA, h) === RequestMethod.GET) expect([name, ROUTES[name].access]).toEqual([name, 'READ']);
    }
    // D-OR-27: generarea din versiune merge in doar citire; stergerea nu
    expect(ROUTES.generateDocument.access).toBe('READ');
    expect(ROUTES.removeDocument.access).toBe('WRITE');
  });

  it('garzile clasei in ordine, doar COMPANY_USER, fara cache; limita pe membru la generare si descarcare', () => {
    expect(Reflect.getMetadata(PATH_METADATA, QuotingDocumentsController)).toBe('quoting');
    expect(Reflect.getMetadata(GUARDS_METADATA, QuotingDocumentsController)).toEqual([CompanyApprovedGuard, QuotingAccessGuard, CompanyPermissionGuard]);
    expect(Reflect.getMetadata(ROLES_KEY, QuotingDocumentsController)).toEqual([UserRole.COMPANY_USER]);
    expect(Reflect.getMetadata(INTERCEPTORS_METADATA, QuotingDocumentsController)).toEqual([NoStoreInterceptor, AuditInterceptor]);
    const throttled = new Set(['generateDocument', 'downloadDocument']);
    for (const name of handlers) {
      expect([name, Reflect.getMetadata(GUARDS_METADATA, handlerOf(name))]).toEqual([name, throttled.has(name) ? [UserThrottlerGuard] : undefined]);
    }
  });
});
