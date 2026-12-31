import 'reflect-metadata';
import { Reflector } from '@nestjs/core';
import { ThrottlerException, ThrottlerGuard, ThrottlerStorageService } from '@nestjs/throttler';
import { THROTTLER_LIMIT, THROTTLER_TTL } from '@nestjs/throttler/dist/throttler.constants';
import { ClientIpThrottlerGuard, UserThrottlerGuard } from '../../common/throttler/client-ip-throttler.guard';
import { QuotingAiController } from './ai/quoting-ai.controller';
import { QuotingProductionController } from './production/quoting-production.controller';
import { QuotingWorkspaceController } from './quoting-workspace.controller';
import { QuotingController } from './quoting.controller';
import {
  QUOTING_MEMBER_LIMITS,
  QUOTING_OFFICE_IP_MEMBERS,
  QUOTING_SHARED_IP_MEMBERS,
  quotingAccessLimit,
  quotingAiChatLimit,
  quotingAiReadLimit,
  quotingDraftSaveLimit,
  quotingEngineReadLimit,
  quotingPricingLimit,
  quotingProjectReadLimit,
} from './quoting-throttle';

// Limitele spatiului de lucru (OR-4 punctul 1, runda 2, R6): pe membru, separat pe ruta, pe minut; pe IP doar un plafon
// (20 de membri ai unui birou cu IP-ul din antetul de incredere; 100 cand IP-ul e al proxy-ului, comun platformei).
const routes = [
  { name: 'calculate', cls: QuotingController, handler: QuotingController.prototype.calculate, limit: quotingPricingLimit, perMember: 20 },
  { name: 'estimate', cls: QuotingController, handler: QuotingController.prototype.estimate, limit: quotingPricingLimit, perMember: 20 },
  { name: 'freeze', cls: QuotingController, handler: QuotingController.prototype.freeze, limit: quotingPricingLimit, perMember: 20 },
  { name: 'updateProject', cls: QuotingController, handler: QuotingController.prototype.updateProject, limit: quotingDraftSaveLimit, perMember: 60 },
  // docs/23 §11: raspunsurile firmei, contor propriu (o apasare = o cerere)
  { name: 'answerRules', cls: QuotingController, handler: QuotingController.prototype.answerRules, limit: quotingDraftSaveLimit, perMember: 60 },
  { name: 'getProject', cls: QuotingController, handler: QuotingController.prototype.getProject, limit: quotingProjectReadLimit, perMember: 30 },
  { name: 'access', cls: QuotingWorkspaceController, handler: QuotingWorkspaceController.prototype.access, limit: quotingAccessLimit, perMember: 30 },
  { name: 'engine', cls: QuotingWorkspaceController, handler: QuotingWorkspaceController.prototype.engine, limit: quotingEngineReadLimit, perMember: 20 },
  // OR-5: citirile AI (schita + propunerea din cerere), contor comun
  { name: 'readSketch', cls: QuotingAiController, handler: QuotingAiController.prototype.readSketch, limit: quotingAiReadLimit, perMember: 6 },
  { name: 'proposeFromRequest', cls: QuotingAiController, handler: QuotingAiController.prototype.proposeFromRequest, limit: quotingAiReadLimit, perMember: 6 },
  // docs/23: productia ruleaza acelasi motor, deci are limita (si contorul) calculului
  { name: 'draftProduction', cls: QuotingProductionController, handler: QuotingProductionController.prototype.draftProduction, limit: quotingPricingLimit, perMember: 20 },
  { name: 'versionProduction', cls: QuotingProductionController, handler: QuotingProductionController.prototype.versionProduction, limit: quotingPricingLimit, perMember: 20 },
  // OR-7c: chatul AI pe 3D, contor propriu (10 pe minut)
  { name: 'chat3d', cls: QuotingAiController, handler: QuotingAiController.prototype.chat3d, limit: quotingAiChatLimit, perMember: 10 },
] as const;
const ctxFor = (r: { handler: unknown; cls: unknown }, req: Record<string, unknown>) =>
  ({
    getHandler: () => r.handler,
    getClass: () => r.cls,
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => ({ header: () => undefined }) }),
  }) as never;

describe('Ofertare: limitele pe membru si plafonul pe IP', () => {
  const storage = new ThrottlerStorageService();
  afterAll(() => storage.onApplicationShutdown());
  const guard = async <T extends ClientIpThrottlerGuard | UserThrottlerGuard>(G: new (...a: never[]) => T) => {
    const g = new (G as unknown as new (o: unknown, s: unknown, r: unknown) => T)([{ ttl: 60_000, limit: 100 }], storage, new Reflector());
    await g.onModuleInit();
    return g;
  };
  const accepted = async (g: ThrottlerGuard, r: (typeof routes)[number], req: Record<string, unknown>, n: number) => {
    for (let i = 0; i < n; i++) await expect(g.canActivate(ctxFor(r, req))).resolves.toBe(true);
  };

  it('fiecare ruta: limita decisa pe cerere, fereastra de un minut, garda per membru dupa garzile rutei', () => {
    expect(QUOTING_MEMBER_LIMITS).toEqual({ pricing: 20, draftSave: 60, access: 30, projectRead: 30, engineRead: 20, documents: 10, aiRead: 6, aiChat: 10 });
    expect([QUOTING_OFFICE_IP_MEMBERS, QUOTING_SHARED_IP_MEMBERS]).toEqual([20, 100]);
    for (const r of routes) {
      expect([r.name, Reflect.getMetadata(`${THROTTLER_LIMIT}default`, r.handler)]).toEqual([r.name, r.limit]);
      expect([r.name, Reflect.getMetadata(`${THROTTLER_TTL}default`, r.handler)]).toEqual([r.name, 60_000]);
      const guards = Reflect.getMetadata('__guards__', r.handler) as unknown[];
      expect([r.name, guards.at(-1)]).toEqual([r.name, UserThrottlerGuard]);
    }
  });

  it('limita: membrul are limita lui; fara membru, plafonul pe IP (20 de membri cu antet, 100 fara)', () => {
    for (const r of routes) {
      const limit = (req: Record<string, unknown>) => r.limit(ctxFor(r, req));
      expect([r.name, limit({ clientIpSource: 'header', user: { sub: 'm' } }), limit({ clientIpSource: 'socket', user: { sub: 'm' } })]).toEqual([r.name, r.perMember, r.perMember]);
      expect([r.name, limit({ clientIpSource: 'header', clientIp: '203.0.113.7' })]).toEqual([r.name, r.perMember * 20]);
      expect([r.name, limit({ clientIpSource: 'socket', clientIp: '100.64.0.2' }), limit({})]).toEqual([r.name, r.perMember * 100, r.perMember * 100]);
    }
  });

  it('garda per membru (dupa JWT): limita pe ruta, alt membru (acelasi IP) are bugetul lui', async () => {
    const g = await guard(UserThrottlerGuard);
    for (const r of routes) {
      const req = { clientIp: '198.51.100.10', user: { sub: `membru-${r.name}` } };
      await accepted(g, r, req, r.perMember);
      await expect(g.canActivate(ctxFor(r, req))).rejects.toBeInstanceOf(ThrottlerException);
      await accepted(g, r, { clientIp: '198.51.100.10', user: { sub: `alt-${r.name}` } }, 1);
    }
  });

  it('garda globala (inaintea JWT, fara req.user), IP din antet: plafonul de birou (20 × limita membrului), apoi 429', async () => {
    const g = await guard(ClientIpThrottlerGuard);
    const calc = routes[0];
    const req = { clientIp: '198.51.100.20', clientIpSource: 'header' };
    await accepted(g, calc, req, 400);
    await expect(g.canActivate(ctxFor(calc, req))).rejects.toBeInstanceOf(ThrottlerException);
    // fiecare ruta are contorul ei
    await accepted(g, routes.find((r) => r.name === 'updateProject')!, req, 1);
  });

  it('runda 1 2a: estimarea si calculul impart contorul membrului (20 pe minut impreuna); inghetarea are contorul ei', async () => {
    const g = await guard(UserThrottlerGuard);
    const [calc, estimate, freeze] = ['calculate', 'estimate', 'freeze'].map((n) => routes.find((r) => r.name === n)!);
    const req = { clientIp: '198.51.100.30', user: { sub: 'membru-comun' } };
    await accepted(g, calc, req, 15);
    await accepted(g, estimate, req, 5);
    await expect(g.canActivate(ctxFor(estimate, req))).rejects.toBeInstanceOf(ThrottlerException);
    await expect(g.canActivate(ctxFor(calc, req))).rejects.toBeInstanceOf(ThrottlerException);
    await accepted(g, freeze, req, 1);
  });

  it('docs/23: productia ciornei si a versiunii numara in acelasi contor ca pretul (20 pe minut impreuna)', async () => {
    const g = await guard(UserThrottlerGuard);
    const [calc, draft, version] = ['calculate', 'draftProduction', 'versionProduction'].map((n) => routes.find((r) => r.name === n)!);
    const req = { clientIp: '198.51.100.32', user: { sub: 'membru-productie' } };
    await accepted(g, calc, req, 10);
    await accepted(g, draft, req, 6);
    await accepted(g, version, req, 4);
    for (const r of [calc, draft, version]) await expect(g.canActivate(ctxFor(r, req))).rejects.toBeInstanceOf(ThrottlerException);
  });

  it('OR-5: citirea schitei si propunerea din cerere impart contorul membrului (6 pe minut impreuna)', async () => {
    const g = await guard(UserThrottlerGuard);
    const [sketch, request] = ['readSketch', 'proposeFromRequest'].map((n) => routes.find((r) => r.name === n)!);
    const req = { clientIp: '198.51.100.31', user: { sub: 'membru-ai' } };
    await accepted(g, sketch, req, 4);
    await accepted(g, request, req, 2);
    await expect(g.canActivate(ctxFor(request, req))).rejects.toBeInstanceOf(ThrottlerException);
    await expect(g.canActivate(ctxFor(sketch, req))).rejects.toBeInstanceOf(ThrottlerException);
  });

  it('garda globala fara antet (IP-ul proxy-ului, comun): plafonul e de 100 × limita membrului', async () => {
    const g = await guard(ClientIpThrottlerGuard);
    const access = routes.find((r) => r.name === 'access')!;
    const req = { clientIp: '100.64.0.9', clientIpSource: 'socket' };
    await accepted(g, access, req, 3_000);
    await expect(g.canActivate(ctxFor(access, req))).rejects.toBeInstanceOf(ThrottlerException);
  });
});
