import 'reflect-metadata';
import { Reflector } from '@nestjs/core';
import { ThrottlerException, ThrottlerGuard, ThrottlerStorageService } from '@nestjs/throttler';
import { THROTTLER_LIMIT, THROTTLER_TTL } from '@nestjs/throttler/dist/throttler.constants';
import { ClientIpThrottlerGuard, UserThrottlerGuard } from '../../common/throttler/client-ip-throttler.guard';
import { QUOTING_PRICING_LIMIT_PER_CLIENT_IP, QUOTING_PRICING_LIMIT_PER_USER, QUOTING_PRICING_LIMIT_SHARED_IP, QuotingController, quotingPricingLimit } from './quoting.controller';

// OR-3 runde 3–4: calculul si inghetarea au limita lor, separat pe ruta — 20 / min pe membru; pe IP 60 / min doar cu
// antetul de incredere (clientIpSource = 'header'), altfel un plafon comun larg (300 / min, IP-ul proxy-ului e al tuturor)
const handlers = { calculate: QuotingController.prototype.calculate, freeze: QuotingController.prototype.freeze };
const ctxFor = (handler: unknown, req: Record<string, unknown>) =>
  ({
    getHandler: () => handler,
    getClass: () => QuotingController,
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => ({ header: () => undefined }) }),
  }) as never;

describe('QuotingController: limita pe calcul si pe inghetare', () => {
  const storage = new ThrottlerStorageService();
  afterAll(() => storage.onApplicationShutdown());
  const guard = async <T extends ClientIpThrottlerGuard | UserThrottlerGuard>(G: new (...a: never[]) => T) => {
    const g = new (G as unknown as new (o: unknown, s: unknown, r: unknown) => T)([{ ttl: 60_000, limit: 100 }], storage, new Reflector());
    await g.onModuleInit();
    return g;
  };
  const accepted = async (g: ThrottlerGuard, handler: unknown, req: Record<string, unknown>, n: number) => {
    for (let i = 0; i < n; i++) await expect(g.canActivate(ctxFor(handler, req))).resolves.toBe(true);
  };

  it('ambele rute: limita se decide pe cerere, fereastra de un minut, cu garda per membru', () => {
    for (const h of Object.values(handlers)) {
      expect(Reflect.getMetadata(`${THROTTLER_LIMIT}default`, h)).toBe(quotingPricingLimit);
      expect(Reflect.getMetadata(`${THROTTLER_TTL}default`, h)).toBe(60_000);
      expect(Reflect.getMetadata('__guards__', h)).toContain(UserThrottlerGuard);
    }
    expect([QUOTING_PRICING_LIMIT_PER_USER, QUOTING_PRICING_LIMIT_PER_CLIENT_IP, QUOTING_PRICING_LIMIT_SHARED_IP]).toEqual([20, 60, 300]);
  });

  it('quoting-pricing-ip-limit-platform-wide: fara membru, 60 doar cu IP-ul din antet; altfel plafonul comun', () => {
    const limit = (req: Record<string, unknown>) => quotingPricingLimit(ctxFor(handlers.calculate, req));
    expect(limit({ clientIpSource: 'header', clientIp: '203.0.113.7' })).toBe(60);
    expect(limit({ clientIpSource: 'socket', clientIp: '100.64.0.2' })).toBe(300);
    expect(limit({})).toBe(300);
    // membrul are 20 indiferent de sursa IP-ului
    expect(limit({ clientIpSource: 'socket', user: { sub: 'm' } })).toBe(20);
    expect(limit({ clientIpSource: 'header', user: { sub: 'm' } })).toBe(20);
  });

  it('garda per membru (dupa JWT): 20 pe minut pe fiecare ruta, alt membru are bugetul lui', async () => {
    const g = await guard(UserThrottlerGuard);
    for (const h of Object.values(handlers)) {
      const req = { clientIp: '198.51.100.10', user: { sub: `membru-${h.name}` } };
      await accepted(g, h, req, 20);
      await expect(g.canActivate(ctxFor(h, req))).rejects.toBeInstanceOf(ThrottlerException);
      await accepted(g, h, { clientIp: '198.51.100.10', user: { sub: `alt-${h.name}` } }, 1);
    }
  });

  it('garda globala per IP (inaintea JWT, fara req.user): 60 pe minut cu IP-ul din antet', async () => {
    const g = await guard(ClientIpThrottlerGuard);
    const req = { clientIp: '198.51.100.20', clientIpSource: 'header' };
    await accepted(g, handlers.calculate, req, 60);
    await expect(g.canActivate(ctxFor(handlers.calculate, req))).rejects.toBeInstanceOf(ThrottlerException);
    // inghetarea are contorul ei
    await accepted(g, handlers.freeze, req, 1);
  });

  it('garda globala fara antet (IP-ul proxy-ului, comun): 300 pe minut, nu 60', async () => {
    const g = await guard(ClientIpThrottlerGuard);
    const req = { clientIp: '100.64.0.9', clientIpSource: 'socket' };
    await accepted(g, handlers.calculate, req, 300);
    await expect(g.canActivate(ctxFor(handlers.calculate, req))).rejects.toBeInstanceOf(ThrottlerException);
  });
});
