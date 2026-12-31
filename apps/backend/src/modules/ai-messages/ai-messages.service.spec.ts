import { ForbiddenException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { MeteredPlanFeatureKey } from '@marketplace/shared';
import type { SettingsService } from '../../common/settings/settings.service';
import type { PrismaService } from '../../infra/prisma/prisma.service';
import { EntitlementsService } from '../entitlements/entitlements.service';
import { AiMessagesService } from './ai-messages.service';

// D-OR-41 — regulile pachetelor de mesaje AI, fara baza de date (SQL-ul insusi: ai-messages.integration.spec.ts).

/* eslint-disable @typescript-eslint/no-explicit-any */

const USAGE = '11111111-1111-4111-8111-111111111111';

function build(over: { features?: Partial<Record<MeteredPlanFeatureKey | 'QUOTING_TOOL', { enabled: boolean; limit: number | null }>>; noPlan?: boolean; monthFull?: boolean; balance?: number; debited?: boolean; aiKey?: boolean; perRead?: number; packages?: any[] } = {}) {
  const features = { QUOTING_TOOL: { enabled: true, limit: null }, AI_SKETCH_READS: { enabled: true, limit: 30 }, AI_3D_CHAT: { enabled: true, limit: 150 }, ...over.features };
  const prisma: any = {
    $queryRaw: jest.fn(async () => (over.debited === false ? [] : [{ balance: over.balance ?? 7 }])),
    $executeRaw: jest.fn().mockResolvedValue(1),
    subscription: {
      findFirst: jest.fn(async () =>
        over.noPlan
          ? null
          : { id: 'sub1', expiresAt: new Date(Date.now() + 86_400_000), isTrial: false, plan: { id: 'p1', code: 'GOLD', nameRo: 'Gold', nameEn: 'Gold', priceRon: 299, features: Object.entries(features).map(([featureKey, f]) => ({ featureKey, enabled: f.enabled, limitValue: f.limit })) } },
      ),
    },
    companyAiWallet: { findUnique: jest.fn(async () => (over.balance === undefined ? null : { balance: over.balance })), upsert: jest.fn().mockResolvedValue({}) },
    aiMessagePackage: { count: jest.fn(async () => (over.packages ?? []).length), findMany: jest.fn(async () => over.packages ?? []) },
    aiMessageTransaction: { create: jest.fn().mockResolvedValue({}), findFirst: jest.fn(async () => null), findMany: jest.fn(async () => []) },
    aiUsageEvent: { findMany: jest.fn(async () => []) },
    user: { findMany: jest.fn(async () => []) },
  };
  const entitlements = new EntitlementsService(prisma as PrismaService);
  const consume = jest.spyOn(entitlements, 'consume');
  if (over.monthFull) {
    consume.mockImplementation(async (_c, feature) => {
      throw new ForbiddenException({ code: 'PLAN_LIMIT_REACHED', message: 'Monthly limit reached', details: { feature, limit: 30, periodStart: '2026-12-01' } });
    });
  }
  const settings = { getNumber: jest.fn(async (key: string, fallback: number) => (key === 'ai_sketch_read_messages' ? (over.perRead ?? fallback) : fallback)) } as unknown as SettingsService;
  const config = { get: () => (over.aiKey === false ? undefined : 'cheie') } as unknown as ConfigService;
  return { service: new AiMessagesService(prisma as PrismaService, settings, entitlements, config), prisma, entitlements, consume };
}

/** valorile trimise la un $queryRaw / $executeRaw (al n-lea apel) */
const sent = (mock: jest.Mock, n = 0) => mock.mock.calls[n].slice(1);

describe('AiMessagesService.reserve', () => {
  it('cat timp abonamentul mai are, soldul cumparat nu se atinge', async () => {
    const { service, prisma } = build({ balance: 40 });
    const r = await service.reserve('c1', 'AI_3D_CHAT', USAGE);
    expect(r).toMatchObject({ source: 'PLAN', companyId: 'c1', feature: 'AI_3D_CHAT', usageId: USAGE });
    // un singur SQL: contorul lunii
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    expect(sent(prisma.$queryRaw)).toEqual(['c1', 'AI_3D_CHAT', r.periodStart, 150]);
  });

  it('la limita lunii: un mesaj in chat ia 1, o citire ia cat scrie in Admin', async () => {
    for (const [feature, perRead, amount] of [['AI_3D_CHAT', 4, 1], ['AI_SKETCH_READS', 4, 4], ['AI_SKETCH_READS', undefined, 3]] as const) {
      const { service, prisma } = build({ monthFull: true, balance: 40, perRead });
      expect(await service.reserve('c1', feature, USAGE)).toEqual({ source: 'PACK', companyId: 'c1', feature, usageId: USAGE, periodStart: '2026-12-01' });
      expect(sent(prisma.$queryRaw)).toEqual([amount, 'c1', amount, expect.any(String), amount, feature, USAGE]);
    }
  });

  it('nici soldul nu ajunge → 403 PLAN_LIMIT_REACHED cu soldul si cat ia o folosire', async () => {
    const { service } = build({ monthFull: true, balance: 2, debited: false });
    await expect(service.reserve('c1', 'AI_SKETCH_READS', USAGE)).rejects.toMatchObject({
      status: 403,
      response: { code: 'PLAN_LIMIT_REACHED', details: { feature: 'AI_SKETCH_READS', limit: 30, periodStart: '2026-12-01', packBalance: 2, packPerUse: 3 } },
    });
  });

  it('limita 0 in plan, dar functia pornita: merge doar pe mesaje cumparate', async () => {
    const { service, prisma } = build({ features: { AI_3D_CHAT: { enabled: true, limit: 0 } }, balance: 5 });
    expect((await service.reserve('c1', 'AI_3D_CHAT', USAGE)).source).toBe('PACK');
    expect(sent(prisma.$queryRaw)).toEqual([1, 'c1', 1, expect.any(String), 1, 'AI_3D_CHAT', USAGE]);
  });

  it('fara abonament sau cu un plan fara functie: 403 PLAN_FEATURE_REQUIRED, oricat sold are firma', async () => {
    for (const over of [{ noPlan: true }, { features: { AI_3D_CHAT: { enabled: false, limit: 0 } } }]) {
      const { service, prisma } = build({ ...over, balance: 500 });
      await expect(service.reserve('c1', 'AI_3D_CHAT', USAGE)).rejects.toMatchObject({ response: { code: 'PLAN_FEATURE_REQUIRED' } });
      expect(prisma.$queryRaw).not.toHaveBeenCalled();
    }
  });

  it('o eroare a bazei nu se confunda cu limita: soldul nu se atinge', async () => {
    const { service, prisma, consume } = build({ balance: 5 });
    consume.mockRejectedValue(new Error('db down'));
    await expect(service.reserve('c1', 'AI_3D_CHAT', USAGE)).rejects.toThrow('db down');
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });
});

describe('AiMessagesService.refund', () => {
  it('se da inapoi de unde s-a luat: luna abonamentului sau miscarea din sold', async () => {
    const { service, prisma, entitlements } = build();
    const plan = jest.spyOn(entitlements, 'refund').mockResolvedValue(undefined);
    await service.refund({ companyId: 'c1', feature: 'AI_3D_CHAT', usageId: USAGE, source: 'PLAN', periodStart: '2026-11-01' });
    expect(plan).toHaveBeenCalledWith('c1', 'AI_3D_CHAT', '2026-11-01');
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
    await service.refund({ companyId: 'c1', feature: 'AI_3D_CHAT', usageId: USAGE, source: 'PACK', periodStart: '2026-12-01' });
    expect(plan).toHaveBeenCalledTimes(1);
    expect(sent(prisma.$executeRaw)).toEqual([expect.any(String), 'c1', USAGE, 'c1']);
  });
});

describe('AiMessagesService.assertCanBuy', () => {
  it.each([
    ['NO_ACTIVE_SUBSCRIPTION', { noPlan: true }],
    ['PLAN_WITHOUT_AI', { features: { AI_SKETCH_READS: { enabled: false, limit: 0 }, AI_3D_CHAT: { enabled: false, limit: 0 } } }],
    // AI-ul sta in Ofertare: fara ea, mesajele n-ar avea unde sa fie folosite
    ['PLAN_WITHOUT_AI', { features: { QUOTING_TOOL: { enabled: false, limit: null } } }],
    ['AI_NOT_CONFIGURED', { aiKey: false }],
  ] as const)('%s → 409, nu primim bani', async (reason, over) => {
    await expect(build(over as any).service.assertCanBuy('c1')).rejects.toMatchObject({ status: 409, response: { code: 'AI_MESSAGES_NOT_AVAILABLE', details: { reason } } });
  });

  it('ajunge o singura functie AI in plan', async () => {
    await expect(build({ features: { AI_SKETCH_READS: { enabled: false, limit: 0 } } }).service.assertCanBuy('c1')).resolves.toBeUndefined();
  });
});

describe('AiMessagesService — ce vede firma', () => {
  const packages = [{ id: 'a', messages: 50, priceRon: 99, isActive: true }];

  it('contorul: abonamentul si soldul; se poate cumpara doar cu un pachet in vanzare si cu AI-ul pornit', async () => {
    const usage = await build({ balance: 12, packages }).service.usage('c1', 'AI_SKETCH_READS');
    expect(usage).toMatchObject({ enabled: true, limit: 30, pack: { balance: 12, perUse: 3, canBuy: true } });
    expect((await build({ balance: 12 }).service.usage('c1', 'AI_3D_CHAT')).pack).toEqual({ balance: 12, perUse: 1, canBuy: false });
    expect((await build({ packages, aiKey: false }).service.usage('c1', 'AI_3D_CHAT')).pack).toEqual({ balance: 0, perUse: 1, canBuy: false });
    expect((await build({ packages, noPlan: true }).service.usage('c1', 'AI_3D_CHAT')).pack.canBuy).toBe(false);
  });

  it('sumarul: ambele functii, TVA half-up pe pachete, motivul pentru care nu se poate cumpara', async () => {
    const s = await build({ balance: 8, packages, noPlan: true, perRead: 5 }).service.summary('c1');
    expect(s).toMatchObject({
      balance: 8,
      perUse: { AI_SKETCH_READS: 5, AI_3D_CHAT: 1 },
      blocked: 'NO_ACTIVE_SUBSCRIPTION',
      packages: [{ id: 'a', messages: 50, priceRon: 99, vatRate: 21, vatRon: 20.79, totalRon: 119.79 }],
    });
    expect(s.plan.map((p) => [p.feature, p.enabled, p.limit])).toEqual([['AI_SKETCH_READS', false, 0], ['AI_3D_CHAT', false, 0]]);
    expect(s.packages[0]).not.toHaveProperty('isActive');
  });

  it('o setare stricata a citirii nu face citirea gratuita', async () => {
    for (const perRead of [0, -2, 2.5, 999, Number.NaN]) expect(await build({ perRead }).service.perUse()).toEqual({ AI_SKETCH_READS: 3, AI_3D_CHAT: 1 });
  });

  it('istoricul: numele doar cui are voie, cursorul doar al firmei, pagina plafonata', async () => {
    const row = (id: string) => ({ id, companyId: 'c1', type: 'USE', amount: 3, featureKey: 'AI_SKETCH_READS', orderId: null, usageId: USAGE, createdAt: new Date('2026-12-30T10:00:00Z') });
    const h = build();
    h.prisma.aiMessageTransaction.findMany.mockResolvedValue([row('t1'), row('t2')]);
    h.prisma.aiUsageEvent.findMany.mockResolvedValue([{ id: USAGE, userId: 'u1' }]);
    h.prisma.user.findMany.mockResolvedValue([{ id: 'u1', name: 'Ana' }]);
    const page = await h.service.history('c1', { limit: '1', withNames: true });
    expect(page).toEqual({ items: [{ id: 't1', createdAt: '2026-12-30T10:00:00.000Z', type: 'USE', amount: 3, feature: 'AI_SKETCH_READS', memberName: 'Ana' }], nextCursor: 't1' });
    expect(h.prisma.aiUsageEvent.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: { in: [USAGE] }, companyId: 'c1' } }));

    h.prisma.aiUsageEvent.findMany.mockClear();
    expect((await h.service.history('c1', { withNames: false })).items.map((i) => i.memberName)).toEqual([null, null]);
    expect(h.prisma.aiUsageEvent.findMany).not.toHaveBeenCalled();

    await h.service.history('c1', { limit: '9999', withNames: false });
    expect(h.prisma.aiMessageTransaction.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: { companyId: 'c1' }, take: 51 }));

    await expect(h.service.history('c1', { cursor: 'nu-e-uuid', withNames: false })).rejects.toMatchObject({ status: 400 });
    await expect(h.service.history('c1', { cursor: USAGE, withNames: false })).rejects.toMatchObject({ status: 400 });
    expect(h.prisma.aiMessageTransaction.findFirst).toHaveBeenCalledWith({ where: { id: USAGE, companyId: 'c1' }, select: { id: true } });
  });
});

describe('AiMessagesService.grantPurchase', () => {
  it('registrul si soldul, in tranzactia primita', async () => {
    const { service, prisma } = build();
    const tx: any = { aiMessageTransaction: { create: jest.fn() }, companyAiWallet: { upsert: jest.fn() } };
    await service.grantPurchase({ id: 'o1', companyId: 'c1' }, 150, tx);
    expect(tx.aiMessageTransaction.create).toHaveBeenCalledWith({ data: { companyId: 'c1', type: 'PURCHASE', amount: 150, orderId: 'o1' } });
    expect(tx.companyAiWallet.upsert).toHaveBeenCalledWith({ where: { companyId: 'c1' }, update: { balance: { increment: 150 } }, create: { companyId: 'c1', balance: 150 } });
    expect(prisma.companyAiWallet.upsert).not.toHaveBeenCalled();
  });
});
