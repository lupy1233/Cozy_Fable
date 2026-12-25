import 'reflect-metadata';
import { RequestMethod } from '@nestjs/common';
import { GUARDS_METADATA, INTERCEPTORS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';
import { can } from '@marketplace/shared';
import { CompanyApprovedGuard } from '../../common/guards/company-approved.guard';
import { COMPANY_PERMISSION_KEY, CompanyPermissionGuard } from '../../common/guards/company-permission.guard';
import { NoStoreInterceptor } from '../../common/http/no-store.interceptor';
import { IDEMPOTENT_KEY } from '../../common/idempotency/idempotent.decorator';
import { IdempotencyInterceptor } from '../../common/idempotency/idempotency.interceptor';
import { UserThrottlerGuard } from '../../common/throttler/client-ip-throttler.guard';
import { QUOTING_IMPORT_ROUTES as ROUTES } from '../../test/quoting-import-routes';
import { routeHandlers } from '../../test/quoting-routes';
import { AUDIT_ACTION_KEY } from '../audit/audit.decorator';
import { AuditInterceptor } from '../audit/audit.interceptor';
import { ROLES_KEY } from '../auth/decorators/roles.decorator';
import { QUOTING_ACCESS_KEY, QuotingAccessGuard } from './quoting-access.guard';
import { QuotingImportController } from './quoting-import.controller';

// OR-5a — rutele importului din cerere: aceleasi garzi ca restul uneltei (Silver → 403 prin QuotingAccessGuard),
// orice membru (QUOTING_USE), limita pe membru pe fiecare ruta, importul idempotent si in jurnalul de audit.
const handlerOf = (name: string) => (QuotingImportController.prototype as unknown as Record<string, () => unknown>)[name];

describe('QuotingImportController — lista rutelor (OR-5a)', () => {
  const handlers = routeHandlers(QuotingImportController);

  it('fiecare ruta e clasificata in tabel si fiecare rand e o ruta', () => {
    expect([...handlers].sort()).toEqual(Object.keys(ROUTES).sort());
  });

  it('@QuotingAccess si permisiunea efectiva sunt cele din tabel', () => {
    const reflector = new Reflector();
    for (const name of handlers) {
      const h = handlerOf(name);
      expect([name, Reflect.getMetadata(QUOTING_ACCESS_KEY, h)]).toEqual([name, ROUTES[name].access]);
      expect([name, reflector.getAllAndOverride(COMPANY_PERMISSION_KEY, [h, QuotingImportController])]).toEqual([name, ROUTES[name].permission]);
    }
  });

  it('toate rolurile firmei ajung la import (angajatul supravegheat inclus)', () => {
    for (const name of handlers) {
      for (const role of ['OWNER', 'MANAGER', 'EMPLOYEE_TRUSTED', 'EMPLOYEE_MANAGED'] as const) {
        expect([name, role, can(role, ROUTES[name].permission)]).toEqual([name, role, true]);
      }
    }
  });

  it('garzile clasei in ordine, doar COMPANY_USER, fara cache, audit; limita pe membru pe toate rutele', () => {
    expect(Reflect.getMetadata(PATH_METADATA, QuotingImportController)).toBe('quoting');
    expect(Reflect.getMetadata(GUARDS_METADATA, QuotingImportController)).toEqual([CompanyApprovedGuard, QuotingAccessGuard, CompanyPermissionGuard]);
    expect(Reflect.getMetadata(ROLES_KEY, QuotingImportController)).toEqual([UserRole.COMPANY_USER]);
    expect(Reflect.getMetadata(INTERCEPTORS_METADATA, QuotingImportController)).toEqual([NoStoreInterceptor, AuditInterceptor]);
    for (const name of handlers) {
      expect([name, Reflect.getMetadata(GUARDS_METADATA, handlerOf(name))]).toEqual([name, [UserThrottlerGuard]]);
    }
  });

  it('importul cere Idempotency-Key in tranzactie; importul si anularea intra in jurnal', () => {
    expect(Reflect.getMetadata(IDEMPOTENT_KEY, handlerOf('importPieces'))).toEqual({ transactional: true });
    expect(Reflect.getMetadata(INTERCEPTORS_METADATA, handlerOf('importPieces'))).toEqual([IdempotencyInterceptor]);
    expect(Reflect.getMetadata(AUDIT_ACTION_KEY, handlerOf('importPieces'))).toEqual({ action: 'QUOTING_REQUEST_IMPORTED', entityType: 'quoting_project' });
    expect(Reflect.getMetadata(AUDIT_ACTION_KEY, handlerOf('undoImport'))).toEqual({ action: 'QUOTING_IMPORT_UNDONE', entityType: 'quoting_project' });
    expect(Reflect.getMetadata(AUDIT_ACTION_KEY, handlerOf('importPreview'))).toBeUndefined();
  });

  it('proiectul din Studio: POST projects/from-studio, idempotent in tranzactie, in jurnal ca orice proiect creat', () => {
    const h = handlerOf('createFromStudio');
    expect([Reflect.getMetadata(PATH_METADATA, h), Reflect.getMetadata(METHOD_METADATA, h)]).toEqual(['projects/from-studio', RequestMethod.POST]);
    expect(Reflect.getMetadata(IDEMPOTENT_KEY, h)).toEqual({ transactional: true });
    expect(Reflect.getMetadata(INTERCEPTORS_METADATA, h)).toEqual([IdempotencyInterceptor]);
    expect(Reflect.getMetadata(AUDIT_ACTION_KEY, h)).toEqual({ action: 'QUOTING_PROJECT_CREATED', entityType: 'quoting_project' });
  });
});
