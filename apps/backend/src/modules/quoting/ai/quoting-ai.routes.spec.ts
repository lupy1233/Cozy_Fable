import 'reflect-metadata';
import { GUARDS_METADATA, INTERCEPTORS_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';
import { can } from '@marketplace/shared';
import { CompanyApprovedGuard } from '../../../common/guards/company-approved.guard';
import { COMPANY_PERMISSION_KEY, CompanyPermissionGuard } from '../../../common/guards/company-permission.guard';
import { NoStoreInterceptor } from '../../../common/http/no-store.interceptor';
import { IDEMPOTENT_KEY } from '../../../common/idempotency/idempotent.decorator';
import { IdempotencyInterceptor } from '../../../common/idempotency/idempotency.interceptor';
import { UserThrottlerGuard } from '../../../common/throttler/client-ip-throttler.guard';
import { QUOTING_AI_ROUTES as ROUTES } from '../../../test/quoting-ai-routes';
import { routeHandlers } from '../../../test/quoting-routes';
import { AUDIT_ACTION_KEY } from '../../audit/audit.decorator';
import { AuditInterceptor } from '../../audit/audit.interceptor';
import { ROLES_KEY } from '../../auth/decorators/roles.decorator';
import { QUOTING_ACCESS_KEY, QuotingAccessGuard } from '../quoting-access.guard';
import { QuotingAiController } from './quoting-ai.controller';

// OR-5 — rutele AI: aceleasi garzi ca restul uneltei, orice membru (QUOTING_USE), limita pe membru pe fiecare ruta;
// citirile idempotente FARA raspuns pastrat (keepResponse: false — raspunsul AI nu ramane in idempotency_keys).
const handlerOf = (name: string) => (QuotingAiController.prototype as unknown as Record<string, () => unknown>)[name];

describe('QuotingAiController — lista rutelor (OR-5)', () => {
  const handlers = routeHandlers(QuotingAiController);

  it('fiecare ruta e clasificata in tabel si fiecare rand e o ruta', () => {
    expect([...handlers].sort()).toEqual(Object.keys(ROUTES).sort());
  });

  it('@QuotingAccess si permisiunea efectiva sunt cele din tabel; toate rolurile firmei ajung', () => {
    const reflector = new Reflector();
    for (const name of handlers) {
      const h = handlerOf(name);
      expect([name, Reflect.getMetadata(QUOTING_ACCESS_KEY, h)]).toEqual([name, ROUTES[name].access]);
      expect([name, reflector.getAllAndOverride(COMPANY_PERMISSION_KEY, [h, QuotingAiController])]).toEqual([name, ROUTES[name].permission]);
      for (const role of ['OWNER', 'MANAGER', 'EMPLOYEE_TRUSTED', 'EMPLOYEE_MANAGED'] as const) {
        expect([name, role, can(role, ROUTES[name].permission)]).toEqual([name, role, true]);
      }
    }
  });

  it('garzile clasei in ordine, doar COMPANY_USER, fara cache, audit; limita pe membru pe toate rutele', () => {
    expect(Reflect.getMetadata(PATH_METADATA, QuotingAiController)).toBe('quoting');
    expect(Reflect.getMetadata(GUARDS_METADATA, QuotingAiController)).toEqual([CompanyApprovedGuard, QuotingAccessGuard, CompanyPermissionGuard]);
    expect(Reflect.getMetadata(ROLES_KEY, QuotingAiController)).toEqual([UserRole.COMPANY_USER]);
    expect(Reflect.getMetadata(INTERCEPTORS_METADATA, QuotingAiController)).toEqual([NoStoreInterceptor, AuditInterceptor]);
    for (const name of handlers) {
      expect([name, Reflect.getMetadata(GUARDS_METADATA, handlerOf(name))]).toEqual([name, [UserThrottlerGuard]]);
    }
  });

  it('citirile: Idempotency-Key fara raspuns pastrat; „Adauga” in tranzactie; toate trei in jurnal', () => {
    for (const name of ['readSketch', 'proposeFromRequest', 'chat3d']) {
      expect([name, Reflect.getMetadata(IDEMPOTENT_KEY, handlerOf(name))]).toEqual([name, { keepResponse: false }]);
      expect([name, Reflect.getMetadata(INTERCEPTORS_METADATA, handlerOf(name))]).toEqual([name, [IdempotencyInterceptor]]);
    }
    expect(Reflect.getMetadata(IDEMPOTENT_KEY, handlerOf('importProposal'))).toEqual({ transactional: true });
    expect(Reflect.getMetadata(AUDIT_ACTION_KEY, handlerOf('readSketch'))).toEqual({ action: 'QUOTING_AI_SKETCH_READ', entityType: 'ai_usage_event' });
    expect(Reflect.getMetadata(AUDIT_ACTION_KEY, handlerOf('proposeFromRequest'))).toEqual({ action: 'QUOTING_AI_REQUEST_PROPOSAL', entityType: 'ai_usage_event' });
    expect(Reflect.getMetadata(AUDIT_ACTION_KEY, handlerOf('importProposal'))).toEqual({ action: 'QUOTING_AI_PROPOSAL_IMPORTED', entityType: 'quoting_project' });
    expect(Reflect.getMetadata(AUDIT_ACTION_KEY, handlerOf('chat3d'))).toEqual({ action: 'QUOTING_AI_CHAT3D_MESSAGE', entityType: 'ai_usage_event' });
  });
});
