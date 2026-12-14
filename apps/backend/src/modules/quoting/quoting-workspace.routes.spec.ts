import 'reflect-metadata';
import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { GUARDS_METADATA, INTERCEPTORS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { can } from '@marketplace/shared';
import { CompanyMemberRole, UserRole } from '@prisma/client';
import { CompanyApprovedGuard } from '../../common/guards/company-approved.guard';
import { COMPANY_PERMISSION_KEY, CompanyPermissionGuard } from '../../common/guards/company-permission.guard';
import { CORS_EXPOSED_HEADERS, corsOptions } from '../../common/http/cors-options';
import { NoStoreInterceptor } from '../../common/http/no-store.interceptor';
import { ROLES_KEY } from '../auth/decorators/roles.decorator';
import type { EntitlementsService, FeatureAccessMode } from '../entitlements/entitlements.service';
import { QUOTING_WORKSPACE_ROUTES as ROUTES } from '../../test/quoting-workspace-routes';
import { routeHandlers } from '../../test/quoting-routes';
import { QUOTING_ACCESS_KEY, QuotingAccessGuard } from './quoting-access.guard';
import type { QuotingProjectsService } from './quoting-projects.service';
import { QuotingWorkspaceController } from './quoting-workspace.controller';
import { QuotingController } from './quoting.controller';

// OR-4 — rutele spatiului de lucru: lista completa, garzile pe fiecare ruta, rolurile (D-OR-7) si modul abonamentului (D-OR-12).
const handlerOf = (name: string) => (QuotingWorkspaceController.prototype as unknown as Record<string, () => unknown>)[name];
const ctxFor = (handler: () => unknown, companyContext: Record<string, unknown>) =>
  ({
    getHandler: () => handler,
    getClass: () => QuotingWorkspaceController,
    switchToHttp: () => ({ getRequest: () => ({ companyContext }) }),
  }) as unknown as ExecutionContext;
const guardsOf = (name: string) => (Reflect.getMetadata(GUARDS_METADATA, handlerOf(name)) ?? []) as unknown[];

function accessGuard(mode: FeatureAccessMode) {
  const featureAccess = jest.fn().mockResolvedValue({
    mode,
    entitlements: { features: {} },
    lastExpired: mode === 'READ_ONLY' ? { planCode: 'GOLD', expiresAt: '2026-11-30T22:00:00.000Z' } : null,
    readOnlyReason: mode === 'READ_ONLY' ? 'NO_ACTIVE_SUBSCRIPTION' : null,
  });
  return new QuotingAccessGuard(new Reflector(), { featureAccess } as unknown as EntitlementsService);
}

describe('QuotingWorkspaceController — lista rutelor (OR-4)', () => {
  const handlers = routeHandlers(QuotingWorkspaceController);

  it('fiecare ruta e in tabel si fiecare rand e o ruta', () => {
    expect([...handlers].sort()).toEqual(Object.keys(ROUTES).sort());
  });

  it('doar COMPANY_USER; permisiunea fiecarei rute = tabelul', () => {
    expect(Reflect.getMetadata(ROLES_KEY, QuotingWorkspaceController)).toEqual([UserRole.COMPANY_USER]);
    for (const name of handlers) {
      const own = Reflect.getMetadata(COMPANY_PERMISSION_KEY, handlerOf(name)) ?? Reflect.getMetadata(COMPANY_PERMISSION_KEY, QuotingWorkspaceController);
      expect([name, own]).toEqual([name, ROUTES[name].permission]);
    }
  });

  it('fiecare ruta: firma aprobata si permisiunea; QuotingAccessGuard exact unde tabelul cere', () => {
    for (const name of handlers) {
      const guards = guardsOf(name);
      expect([name, guards.includes(CompanyApprovedGuard), guards.includes(CompanyPermissionGuard)]).toEqual([name, true, true]);
      // ordinea: firma aprobata (contextul) inaintea celorlalte
      expect([name, guards.indexOf(CompanyApprovedGuard)]).toEqual([name, 0]);
      expect([name, guards.includes(QuotingAccessGuard)]).toEqual([name, ROUTES[name].access !== null]);
      expect([name, Reflect.getMetadata(QUOTING_ACCESS_KEY, handlerOf(name)) ?? null]).toEqual([name, ROUTES[name].access]);
    }
  });

  it('datele motorului: doar cine vede costurile (OWNER, MANAGER, TRUSTED), refuzat la EMPLOYEE_MANAGED', () => {
    const guard = new CompanyPermissionGuard(new Reflector());
    for (const role of Object.values(CompanyMemberRole)) {
      const run = () => guard.canActivate(ctxFor(handlerOf('engine'), { companyId: 'c1', memberRole: role }));
      if (can(role, 'QUOTING_COSTS_VIEW')) expect(run()).toBe(true);
      else expect(run).toThrow(ForbiddenException);
    }
    expect(can('EMPLOYEE_MANAGED', ROUTES.engine.permission)).toBe(false);
    expect(can('EMPLOYEE_MANAGED', ROUTES.access.permission)).toBe(true);
  });

  it('datele motorului dupa expirare (doar citire) → 403 readOnly; cu plan activ trec', async () => {
    const ro = accessGuard('READ_ONLY');
    await expect(ro.canActivate(ctxFor(handlerOf('engine'), { companyId: 'c1', memberRole: 'OWNER' }))).rejects.toMatchObject({
      response: { code: 'SUBSCRIPTION_INACTIVE', details: { readOnly: true } },
    });
    await expect(accessGuard('FULL').canActivate(ctxFor(handlerOf('engine'), { companyId: 'c1', memberRole: 'OWNER' }))).resolves.toBe(true);
    await expect(accessGuard('NONE').canActivate(ctxFor(handlerOf('engine'), { companyId: 'c1', memberRole: 'OWNER' }))).rejects.toMatchObject({
      response: { code: 'PLAN_FEATURE_REQUIRED' },
    });
  });

  it('a doua plasa: serviciul refuza datele motorului fara QUOTING_COSTS_VIEW, inainte de orice citire', async () => {
    const { QuotingProjectsService: Svc } = jest.requireActual<{ QuotingProjectsService: typeof QuotingProjectsService }>('./quoting-projects.service');
    const prisma = { quotingProject: { findFirst: jest.fn() } };
    const resolver = { resolve: jest.fn() };
    const svc = new Svc(prisma as never, resolver as never, {} as never);
    await expect(svc.engine({ companyId: 'c1', memberRole: 'EMPLOYEE_MANAGED' } as never, 'p1')).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.quotingProject.findFirst).not.toHaveBeenCalled();
    expect(resolver.resolve).not.toHaveBeenCalled();
  });

  it('modul abonamentului si permisiunile, fara preturi', async () => {
    const featureAccess = jest.fn().mockResolvedValue({ mode: 'READ_ONLY', entitlements: { features: {} }, lastExpired: { planCode: 'GOLD', expiresAt: 'x' }, readOnlyReason: 'PLAN_WITHOUT_FEATURE' });
    const catalogStamp = jest.fn().mockResolvedValue('abc');
    const c = new QuotingWorkspaceController({ catalogStamp } as never, { featureAccess } as unknown as EntitlementsService);
    const out = await c.access({ companyId: 'c1', memberRole: 'EMPLOYEE_MANAGED' } as never);
    expect(out).toMatchObject({ mode: 'READ_ONLY', readOnlyReason: 'PLAN_WITHOUT_FEATURE', permissions: { viewCosts: false, manageCatalog: false }, catalogStamp: 'abc' });
    expect(catalogStamp).toHaveBeenCalledWith('c1');
    expect(out).not.toHaveProperty('entitlements');
    const owner = await c.access({ companyId: 'c1', memberRole: 'OWNER' } as never);
    expect(owner.permissions).toEqual({ viewCosts: true, manageCatalog: true });
  });
});

describe('Cache-Control: no-store pe ambele controllere /quoting (engine-snapshot-http-disk-cache)', () => {
  it('interceptorul e pe clasa, deci pe fiecare ruta a ambelor controllere', () => {
    for (const ctrl of [QuotingController, QuotingWorkspaceController]) {
      expect([ctrl.name, ((Reflect.getMetadata(INTERCEPTORS_METADATA, ctrl) ?? []) as unknown[]).includes(NoStoreInterceptor)]).toEqual([ctrl.name, true]);
    }
  });

  it('antetul se pune inainte de handler (ramane si cand serviciul arunca)', () => {
    const headers: Record<string, string> = {};
    const ctx = { getType: () => 'http', switchToHttp: () => ({ getResponse: () => ({ setHeader: (k: string, v: string) => (headers[k] = v) }) }) } as unknown as ExecutionContext;
    const handle = jest.fn(() => {
      expect(headers['Cache-Control']).toBe('no-store');
      return 'x' as never;
    });
    new NoStoreInterceptor().intercept(ctx, { handle });
    expect(handle).toHaveBeenCalled();
    expect(headers).toEqual({ 'Cache-Control': 'no-store', Pragma: 'no-cache' });
  });

  it('fara plan (NONE): /access nu calculeaza amprenta catalogului', async () => {
    const featureAccess = jest.fn().mockResolvedValue({ mode: 'NONE', entitlements: { features: {} }, lastExpired: null, readOnlyReason: null });
    const catalogStamp = jest.fn();
    const c = new QuotingWorkspaceController({ catalogStamp } as never, { featureAccess } as unknown as EntitlementsService);
    expect(await c.access({ companyId: 'c1', memberRole: 'OWNER' } as never)).toMatchObject({ mode: 'NONE', catalogStamp: null });
    expect(catalogStamp).not.toHaveBeenCalled();
  });
});

describe('CORS: Retry-After citibil din browser (OR-4, asteptarea la 429)', () => {
  it('antetul e expus; originile raman cele permise', () => {
    const opts = corsOptions(new Set(['http://localhost:3000']));
    expect(opts.exposedHeaders).toEqual(CORS_EXPOSED_HEADERS);
    expect(CORS_EXPOSED_HEADERS).toContain('Retry-After');
    expect(opts.credentials).toBe(true);
    const origin = opts.origin as (o: string | undefined, cb: (err: Error | null, ok?: boolean) => void) => void;
    const seen: unknown[] = [];
    origin('http://localhost:3000', (e, ok) => seen.push([e, ok]));
    origin('https://rau.example', (e) => seen.push(e instanceof Error));
    expect(seen).toEqual([[null, true], true]);
  });
});
