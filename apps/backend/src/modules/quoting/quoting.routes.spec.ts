import 'reflect-metadata';
import { ForbiddenException, RequestMethod, type ExecutionContext } from '@nestjs/common';
import { GUARDS_METADATA, INTERCEPTORS_METADATA, METHOD_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { can } from '@marketplace/shared';
import { CompanyMemberRole, UserRole } from '@prisma/client';
import { CompanyApprovedGuard } from '../../common/guards/company-approved.guard';
import { COMPANY_PERMISSION_KEY, CompanyPermissionGuard } from '../../common/guards/company-permission.guard';
import { IDEMPOTENT_KEY } from '../../common/idempotency/idempotent.decorator';
import { IdempotencyInterceptor } from '../../common/idempotency/idempotency.interceptor';
import { UserThrottlerGuard } from '../../common/throttler/client-ip-throttler.guard';
import { ROLES_KEY } from '../auth/decorators/roles.decorator';
import type { EntitlementsService, FeatureAccessMode } from '../entitlements/entitlements.service';
import { SupplierCatalogController } from '../supplier-catalog/supplier-catalog.controller';
import { QUOTING_ROUTES as ROUTES, routeHandlers } from '../../test/quoting-routes';
import { QUOTING_ACCESS_KEY, QuotingAccessGuard } from './quoting-access.guard';
import { QuotingController } from './quoting.controller';


const handlerOf = (name: string) => (QuotingController.prototype as unknown as Record<string, () => unknown>)[name];
const ctxFor = (handler: () => unknown, companyContext: Record<string, unknown>) =>
  ({
    getHandler: () => handler,
    getClass: () => QuotingController,
    switchToHttp: () => ({ getRequest: () => ({ companyContext }) }),
  }) as unknown as ExecutionContext;

function accessGuard(mode: FeatureAccessMode, readOnlyReason: 'NO_ACTIVE_SUBSCRIPTION' | 'PLAN_WITHOUT_FEATURE' | null = null) {
  const featureAccess = jest.fn().mockResolvedValue({
    mode,
    entitlements: { features: {} },
    lastExpired: mode === 'READ_ONLY' ? { planCode: 'GOLD', expiresAt: '2026-11-30T22:00:00.000Z' } : null,
    readOnlyReason: mode === 'READ_ONLY' ? (readOnlyReason ?? 'NO_ACTIVE_SUBSCRIPTION') : null,
  });
  return { guard: new QuotingAccessGuard(new Reflector(), { featureAccess } as unknown as EntitlementsService), featureAccess };
}
const errorOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return null;
  } catch (e) {
    return e as ForbiddenException;
  }
};

describe('QuotingController — lista rutelor (OR-3)', () => {
  const handlers = routeHandlers(QuotingController);

  it('fiecare ruta din controller e clasificata in tabel si fiecare rand din tabel e o ruta', () => {
    expect([...handlers].sort()).toEqual(Object.keys(ROUTES).sort());
  });

  it('fiecare ruta are @QuotingAccess egal cu tabelul; GET e mereu READ', () => {
    for (const name of handlers) {
      const h = handlerOf(name);
      expect([name, Reflect.getMetadata(QUOTING_ACCESS_KEY, h)]).toEqual([name, ROUTES[name].access]);
      if (Reflect.getMetadata(METHOD_METADATA, h) === RequestMethod.GET) expect([name, ROUTES[name].access]).toEqual([name, 'READ']);
    }
  });

  it('permisiunea efectiva (metoda bate clasa) e cea din tabel', () => {
    const reflector = new Reflector();
    for (const name of handlers) {
      const p = reflector.getAllAndOverride(COMPANY_PERMISSION_KEY, [handlerOf(name), QuotingController]);
      expect([name, p]).toEqual([name, ROUTES[name].permission]);
    }
  });

  it('garzile clasei, in ordine: firma aprobata → abonament (D-OR-12) → permisiune (D-OR-7); doar COMPANY_USER', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, QuotingController)).toEqual([CompanyApprovedGuard, QuotingAccessGuard, CompanyPermissionGuard]);
    expect(Reflect.getMetadata(ROLES_KEY, QuotingController)).toEqual([UserRole.COMPANY_USER]);
    // pe metoda: doar limita per membru, dupa garzile clasei: calculul si inghetarea (OR-3 runda 3), salvarea ciornei si
    // citirea proiectului (OR-4 punctul 1, runda 2), raspunsurile firmei (docs/23 §11)
    const throttled = new Set(['calculate', 'estimate', 'freeze', 'updateProject', 'getProject', 'answerRules']);
    for (const name of handlers) {
      expect([name, Reflect.getMetadata(GUARDS_METADATA, handlerOf(name))]).toEqual([name, throttled.has(name) ? [UserThrottlerGuard] : undefined]);
    }
  });

  it('inghetarea unei versiuni cere Idempotency-Key (tranzactional)', () => {
    expect(Reflect.getMetadata(IDEMPOTENT_KEY, handlerOf('freeze'))).toEqual({ transactional: true });
    expect(Reflect.getMetadata(INTERCEPTORS_METADATA, handlerOf('freeze'))).toContain(IdempotencyInterceptor);
  });
});

describe('QuotingAccessGuard pe toate rutele (D-OR-12)', () => {
  const handlers = routeHandlers(QuotingController);

  it('plan activ cu QUOTING_TOOL → toate rutele trec si contextul primeste modul', async () => {
    const { guard } = accessGuard('FULL');
    for (const name of handlers) {
      const ctx: Record<string, unknown> = { companyId: 'c1', memberRole: 'OWNER' };
      await expect(guard.canActivate(ctxFor(handlerOf(name), ctx))).resolves.toBe(true);
      expect(ctx.quotingAccess).toBe('FULL');
    }
  });

  it('abonament expirat → doar citire si export: READ trece, WRITE → 403 SUBSCRIPTION_INACTIVE readOnly', async () => {
    const { guard } = accessGuard('READ_ONLY');
    for (const name of handlers) {
      const err = await errorOf(guard.canActivate(ctxFor(handlerOf(name), { companyId: 'c1', memberRole: 'OWNER' })));
      if (ROUTES[name].access === 'READ') expect([name, err]).toEqual([name, null]);
      else {
        expect([name, err]).toEqual([name, expect.any(ForbiddenException)]);
        expect(err!.getResponse()).toMatchObject({ code: 'SUBSCRIPTION_INACTIVE', details: { readOnly: true, reason: 'NO_ACTIVE_SUBSCRIPTION', lastExpired: { planCode: 'GOLD' } } });
      }
    }
    // exportul si versiunile raman deschise (cerinta explicita D-OR-12)
    for (const name of ['exportProject', 'getVersion', 'listVersions', 'getProject', 'listProjects']) expect(ROUTES[name].access).toBe('READ');
    // estimarea pe metru e un calcul nou (runda 1 2a): dupa expirare se refuza, ca salvarea
    for (const name of ['updateProject', 'freeze', 'createProject', 'estimate']) expect(ROUTES[name].access).toBe('WRITE');
  });

  it('PO 2026-12-10: plan activ fara QUOTING_TOOL, firma cu proiecte → doar citire; WRITE → 403 PLAN_FEATURE_REQUIRED readOnly', async () => {
    const { guard } = accessGuard('READ_ONLY', 'PLAN_WITHOUT_FEATURE');
    for (const name of handlers) {
      const ctx: Record<string, unknown> = { companyId: 'c1', memberRole: 'OWNER' };
      const err = await errorOf(guard.canActivate(ctxFor(handlerOf(name), ctx)));
      if (ROUTES[name].access === 'READ') {
        expect([name, err]).toEqual([name, null]);
        expect(ctx.quotingAccess).toBe('READ_ONLY');
      } else {
        expect(err!.getResponse()).toMatchObject({ code: 'PLAN_FEATURE_REQUIRED', details: { feature: 'QUOTING_TOOL', readOnly: true, reason: 'PLAN_WITHOUT_FEATURE' } });
      }
    }
  });

  it('fara QUOTING_TOOL (nici activ, nici expirat) → 403 PLAN_FEATURE_REQUIRED pe orice ruta', async () => {
    const { guard } = accessGuard('NONE');
    for (const name of handlers) {
      const err = await errorOf(guard.canActivate(ctxFor(handlerOf(name), { companyId: 'c1', memberRole: 'OWNER' })));
      expect(err?.getResponse()).toMatchObject({ code: 'PLAN_FEATURE_REQUIRED', details: { feature: 'QUOTING_TOOL' } });
    }
  });

  it('o ruta fara clasificare e tratata ca WRITE (varianta sigura)', async () => {
    const { guard } = accessGuard('READ_ONLY');
    const bare = function bare() {};
    const ctx = { getHandler: () => bare, getClass: () => class Bare {}, switchToHttp: () => ({ getRequest: () => ({ companyContext: { companyId: 'c1' } }) }) } as unknown as ExecutionContext;
    expect((await errorOf(guard.canActivate(ctx)))?.getResponse()).toMatchObject({ code: 'SUBSCRIPTION_INACTIVE' });
  });

  it('fara context de firma → 403 (garda ruleaza dupa CompanyApprovedGuard)', async () => {
    const { guard, featureAccess } = accessGuard('FULL');
    const ctx = { getHandler: () => handlerOf('listProjects'), getClass: () => QuotingController, switchToHttp: () => ({ getRequest: () => ({}) }) } as unknown as ExecutionContext;
    await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(ForbiddenException);
    expect(featureAccess).not.toHaveBeenCalled();
  });
});

describe('CompanyPermissionGuard pe toate rutele × toate rolurile (D-OR-7)', () => {
  const guard = new CompanyPermissionGuard(new Reflector());
  const handlers = routeHandlers(QuotingController);
  const roles = Object.values(CompanyMemberRole);

  it('rezultatul gardei = can(rol, permisiunea rutei), pentru fiecare pereche', () => {
    for (const name of handlers) {
      for (const role of roles) {
        const allowed = can(role, ROUTES[name].permission);
        const run = () => guard.canActivate(ctxFor(handlerOf(name), { companyId: 'c1', memberRole: role }));
        if (allowed) expect(run()).toBe(true);
        else expect(run).toThrow(ForbiddenException);
      }
    }
  });

  it('angajatul supravegheat nu vede regulile (adaosuri, manopera) si nu administreaza catalogul', () => {
    const managed = (name: string) => can('EMPLOYEE_MANAGED', ROUTES[name].permission);
    expect(managed('rules')).toBe(false);
    expect(managed('searchSupplier')).toBe(false);
    expect(managed('exportCatalog')).toBe(false);
    expect(managed('updateRules')).toBe(false);
    expect(managed('answerRules')).toBe(false);
    expect(managed('listProjects') && managed('calculate') && managed('freeze') && managed('resolvedCatalog')).toBe(true);
  });

  it('angajatul de incredere vede costurile si regulile, dar nu schimba catalogul sau regulile', () => {
    const trusted = (name: string) => can('EMPLOYEE_TRUSTED', ROUTES[name].permission);
    expect(trusted('rules')).toBe(true);
    expect(trusted('updateRules')).toBe(false);
    expect(trusted('answerRules')).toBe(false);
    expect(trusted('upsertSelection')).toBe(false);
  });

  it('fara rol in firma → refuzat', () => {
    expect(() => guard.canActivate(ctxFor(handlerOf('listProjects'), { companyId: 'c1' }))).toThrow(ForbiddenException);
  });
});

describe('SupplierCatalogController (catalogul comun, Admin)', () => {
  it('doar ADMIN', () => {
    expect(Reflect.getMetadata(ROLES_KEY, SupplierCatalogController)).toEqual([UserRole.ADMIN]);
    for (const name of routeHandlers(SupplierCatalogController)) {
      expect([name, Reflect.getMetadata(ROLES_KEY, (SupplierCatalogController.prototype as unknown as Record<string, object>)[name])]).toEqual([name, undefined]);
    }
  });
});
