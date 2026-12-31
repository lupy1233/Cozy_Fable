import { randomUUID } from 'node:crypto';
import type { MeteredPlanFeatureKey } from '@marketplace/shared';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { aiMessagesFor } from '../../test/ai-messages';
import { testDatabaseUrl } from '../../test/db-guard';
import { CreditsService } from '../billing/credits.service';
import { LedgerCheckService } from '../billing/ledger-check.service';
import { PaymentsService } from '../billing/payments.service';
import { SubscriptionsService } from '../billing/subscriptions.service';
import { OutboxService } from '../outbox/outbox.service';

// D-OR-41 pe PostgreSQL real: soldul de mesaje AI nu coboara sub zero la folosiri simultane, o folosire se restituie cel mult o
// data, o plata confirmata da mesajele o singura data, iar soldul iese mereu din registru (LedgerCheckService).
const url = testDatabaseUrl();
const HOUR = 3_600_000;

(url ? describe : describe.skip)('mesajele AI cumparate, pe PostgreSQL', () => {
  jest.setTimeout(60_000);
  const prisma = new PrismaService(url ? { datasources: { db: { url } } } : undefined);
  const ai = aiMessagesFor(prisma);
  const ledger = new LedgerCheckService(prisma, {} as never);
  const companies: string[] = [];
  const users: string[] = [];
  const plans: string[] = [];

  async function firm(limits: Partial<Record<MeteredPlanFeatureKey, number>> = { AI_3D_CHAT: 0, AI_SKETCH_READS: 0 }) {
    const c = await prisma.company.create({ data: { name: 'Firma de probă mesaje AI', cui: randomUUID(), regComNumber: 'test', addressText: 'test', county: 'test', city: 'test', lat: 0, lng: 0, status: 'APPROVED' } });
    companies.push(c.id);
    const u = await prisma.user.create({ data: { email: `${randomUUID()}@example.test`, name: 'Ana Probă', role: 'COMPANY_USER', passwordHash: 'test' } });
    users.push(u.id);
    await prisma.companyMember.create({ data: { companyId: c.id, userId: u.id, role: 'OWNER' } });
    const plan = await prisma.subscriptionPlan.create({
      data: { code: `AIM_${randomUUID().slice(0, 8)}`.toUpperCase(), priceRon: 1, includedCredits: 0, isActive: false, features: { create: [{ featureKey: 'QUOTING_TOOL', enabled: true }, ...Object.entries(limits).map(([featureKey, limitValue]) => ({ featureKey, enabled: true, limitValue }))] } },
    });
    plans.push(plan.id);
    await prisma.subscription.create({ data: { companyId: c.id, planId: plan.id, status: 'ACTIVE', expiresAt: new Date(Date.now() + 24 * HOUR) } });
    return { companyId: c.id, userId: u.id };
  }
  /** soldul dat printr-o cumparare, ca registrul sa iasa */
  const give = (companyId: string, messages: number) => prisma.$transaction((tx) => ai.grantPurchase({ id: randomUUID(), companyId }, messages, tx));
  const moves = (companyId: string) => prisma.aiMessageTransaction.findMany({ where: { companyId }, orderBy: { createdAt: 'asc' } });
  const count = async (companyId: string, type: 'PURCHASE' | 'USE' | 'REFUND') => prisma.aiMessageTransaction.count({ where: { companyId, type } });
  const mismatch = async (companyId: string) => (await ledger.check()).aiWalletMismatches.find((m) => m.companyId === companyId);

  afterEach(async () => {
    for (const companyId of companies) await prisma.domainEventOutbox.deleteMany({ where: { payload: { path: ['companyId'], equals: companyId } } });
    await prisma.company.deleteMany({ where: { id: { in: companies.splice(0) } } });
    await prisma.user.deleteMany({ where: { id: { in: users.splice(0) } } });
    await prisma.subscriptionPlanFeature.deleteMany({ where: { planId: { in: plans } } });
    await prisma.subscriptionPlan.deleteMany({ where: { id: { in: plans.splice(0) } } });
  });
  afterAll(async () => prisma.$disconnect());

  it('migrarea: trei pachete OPRITE si setarea citirii', async () => {
    const packages = await prisma.aiMessagePackage.findMany({ orderBy: { messages: 'asc' } });
    expect(packages.map((p) => [p.messages, p.priceRon, p.isActive])).toEqual([[50, 100, false], [150, 250, false], [400, 500, false]]);
    expect((await prisma.systemSetting.findUniqueOrThrow({ where: { key: 'ai_sketch_read_messages' } })).value).toBe('3');
  });

  it('intai abonamentul, apoi soldul; douasprezece folosiri deodata nu trec de limita + sold', async () => {
    const f = await firm({ AI_3D_CHAT: 2 });
    await give(f.companyId, 5);
    const all = await Promise.allSettled(Array.from({ length: 12 }, () => ai.reserve(f.companyId, 'AI_3D_CHAT', randomUUID())));
    const taken = all.flatMap((r) => (r.status === 'fulfilled' ? [r.value.source] : []));
    expect(taken.filter((s) => s === 'PLAN')).toHaveLength(2);
    expect(taken.filter((s) => s === 'PACK')).toHaveLength(5);
    for (const r of all) if (r.status === 'rejected') expect(r.reason).toMatchObject({ status: 403, response: { code: 'PLAN_LIMIT_REACHED' } });
    expect(await ai.balance(f.companyId)).toBe(0);
    expect(await count(f.companyId, 'USE')).toBe(5);
    expect(await mismatch(f.companyId)).toBeUndefined();
  });

  it('o citire ia trei mesaje dintr-o data; cu doua ramase nu ia niciunul', async () => {
    const f = await firm();
    await give(f.companyId, 5);
    expect((await ai.reserve(f.companyId, 'AI_SKETCH_READS', randomUUID())).source).toBe('PACK');
    await expect(ai.reserve(f.companyId, 'AI_SKETCH_READS', randomUUID())).rejects.toMatchObject({ response: { details: { packBalance: 2, packPerUse: 3 } } });
    expect(await ai.balance(f.companyId)).toBe(2);
    expect((await ai.reserve(f.companyId, 'AI_3D_CHAT', randomUUID())).source).toBe('PACK');
    expect((await moves(f.companyId)).filter((t) => t.type === 'USE').map((t) => [t.amount, t.featureKey])).toEqual([[3, 'AI_SKETCH_READS'], [1, 'AI_3D_CHAT']]);
  });

  it('restituirea de cinci ori deodata si inca o data mai tarziu da mesajele inapoi o singura data', async () => {
    const f = await firm();
    await give(f.companyId, 3);
    const r = await ai.reserve(f.companyId, 'AI_SKETCH_READS', randomUUID());
    expect(await ai.balance(f.companyId)).toBe(0);
    await Promise.all(Array.from({ length: 5 }, () => ai.refund(r)));
    await ai.refund(r);
    expect(await ai.balance(f.companyId)).toBe(3);
    expect(await count(f.companyId, 'REFUND')).toBe(1);
    // o folosire care n-a existat nu aduce nimic
    await ai.refund({ ...r, usageId: randomUUID() });
    expect(await ai.balance(f.companyId)).toBe(3);
    expect(await mismatch(f.companyId)).toBeUndefined();
  });

  it('folosirile pierdute se dau inapoi: doar cele vechi, fara raspuns si nerestituite', async () => {
    const f = await firm();
    await give(f.companyId, 100);
    const use = async (hoursAgo: number, status?: 'SUCCEEDED' | 'FAILED', refund = false) => {
      const r = await ai.reserve(f.companyId, 'AI_3D_CHAT', randomUUID());
      if (refund) await ai.refund(r);
      await prisma.aiMessageTransaction.updateMany({ where: { usageId: r.usageId, type: 'USE' }, data: { createdAt: new Date(Date.now() - hoursAgo * HOUR) } });
      if (status) await prisma.aiUsageEvent.create({ data: { id: r.usageId, companyId: f.companyId, userId: f.userId, featureKey: 'AI_3D_CHAT', provider: 'claude', model: 'test', status } });
      return r.usageId;
    };
    const lost = await use(3);
    const failed = await use(5, 'FAILED');
    await use(3, 'SUCCEEDED');
    await use(3, 'FAILED', true);
    await use(1);
    await use(8 * 24);
    expect(await ai.balance(f.companyId)).toBe(95);

    // doua rulari deodata (doua servere) dau tot o singura restituire de fiecare
    const given = await Promise.all([ai.refundLost(), ai.refundLost()]);
    expect(given[0] + given[1]).toBeGreaterThanOrEqual(2);
    expect(await ai.balance(f.companyId)).toBe(97);
    const back = (await moves(f.companyId)).filter((t) => t.type === 'REFUND').map((t) => t.usageId);
    expect(back).toHaveLength(3);
    expect(back).toEqual(expect.arrayContaining([lost, failed]));
    await ai.refundLost();
    expect(await ai.balance(f.companyId)).toBe(97);
    expect(await mismatch(f.companyId)).toBeUndefined();
  });

  it('baza refuza un sold negativ si o miscare fara sursa potrivita', async () => {
    const f = await firm();
    await give(f.companyId, 1);
    await expect(prisma.companyAiWallet.update({ where: { companyId: f.companyId }, data: { balance: -1 } })).rejects.toThrow();
    const move = (data: object) => prisma.aiMessageTransaction.create({ data: { companyId: f.companyId, amount: 1, type: 'USE', ...data } as never });
    await expect(move({})).rejects.toThrow();
    await expect(move({ type: 'PURCHASE', usageId: 'u' })).rejects.toThrow();
    await expect(move({ usageId: 'u', amount: 0 })).rejects.toThrow();
    expect(await ai.balance(f.companyId)).toBe(1);
  });

  it('istoricul: doar firma proprie, cele mai noi primele, paginile nu pierd si nu dubleaza', async () => {
    const f = await firm();
    const other = await firm();
    await give(f.companyId, 10);
    await give(other.companyId, 10);
    for (let i = 0; i < 4; i++) {
      const r = await ai.reserve(f.companyId, 'AI_3D_CHAT', randomUUID());
      await prisma.aiUsageEvent.create({ data: { id: r.usageId, companyId: f.companyId, userId: f.userId, featureKey: 'AI_3D_CHAT', provider: 'claude', model: 'test', status: 'SUCCEEDED' } });
    }
    const seen = [];
    let cursor: string | null = null;
    do {
      const page: Awaited<ReturnType<typeof ai.history>> = await ai.history(f.companyId, { cursor, limit: '2', withNames: true });
      seen.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor);
    expect(seen).toHaveLength(5);
    expect(new Set(seen.map((i) => i.id)).size).toBe(5);
    expect(seen.map((i) => [i.type, i.memberName])).toEqual([...Array(4).fill(['USE', 'Ana Probă']), ['PURCHASE', null]]);
    const [foreign] = await moves(other.companyId);
    await expect(ai.history(f.companyId, { cursor: foreign.id, withNames: true })).rejects.toMatchObject({ status: 400 });
  });

  describe('plata', () => {
    const series = `A${randomUUID().slice(0, 8)}`;
    const settings = { getString: async (key: string, fallback: string) => (key === 'invoice_series' ? series : fallback), getNumber: async (_key: string, fallback: number) => fallback };
    const seller = { name: 'Firma Test SRL', cui: 'RO12345674', regCom: 'J40/1/2026', address: 'Str. Test 1', iban: 'RO08TEST0000000000000001' };
    const credits = new CreditsService(prisma);
    const payments = new PaymentsService(
      prisma,
      settings as never,
      credits,
      new SubscriptionsService(prisma, settings as never, credits),
      { isEnabled: () => false, mode: () => null, ensureSessionExpired: jest.fn(), expireSession: jest.fn() } as never,
      { getOrThrow: () => 'https://example.invalid' } as never,
      { log: jest.fn() } as never,
      new OutboxService(prisma, { publish: jest.fn().mockResolvedValue(undefined) } as never),
      { assertReady: async () => seller } as never,
      ai,
    );

    it('cumpararea unui pachet in vanzare; confirmarea de doua ori deodata da mesajele si factura o singura data', async () => {
      const f = await firm({ AI_3D_CHAT: 10 });
      const pack = await prisma.aiMessagePackage.create({ data: { messages: 60, priceRon: 99, isActive: true } });
      try {
        const { order } = await payments.purchaseAiMessages(f.companyId, f.userId, { aiMessagePackageId: pack.id });
        expect(order).toMatchObject({ orderType: 'AI_MESSAGE_PACKAGE', aiMessages: 60, credits: null, totalRon: 119.79 });
        // pretul si marimea raman cele de la comanda, si daca pachetul se schimba intre timp
        await prisma.aiMessagePackage.update({ where: { id: pack.id }, data: { messages: 1, priceRon: 9_999, isActive: false } });
        const all = await Promise.allSettled([payments.confirm(order.id, 'admin'), payments.confirm(order.id, 'admin')]);
        expect(all.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
        expect(await ai.balance(f.companyId)).toBe(60);
        expect(await moves(f.companyId)).toEqual([expect.objectContaining({ type: 'PURCHASE', amount: 60, orderId: order.id, usageId: null })]);
        expect(await prisma.mockBillingOrder.count({ where: { companyId: f.companyId, invoiceSeries: series } })).toBe(1);
        expect(await prisma.creditTransaction.count({ where: { companyId: f.companyId } })).toBe(0);
        expect((await ai.summary(f.companyId)).balance).toBe(60);
        expect(await mismatch(f.companyId)).toBeUndefined();
        await expect(payments.purchaseAiMessages(f.companyId, f.userId, { aiMessagePackageId: pack.id })).rejects.toMatchObject({ response: { code: 'AI_MESSAGE_PACKAGE_INACTIVE' } });
      } finally {
        await prisma.aiMessagePackage.delete({ where: { id: pack.id } });
      }
    });

    it('trei comenzi ale aceleiasi firme confirmate deodata: soldul le aduna pe toate', async () => {
      const f = await firm();
      const orders = await Promise.all(
        [50, 150, 400].map((aiMessages) =>
          prisma.mockBillingOrder.create({ data: { companyId: f.companyId, orderType: 'AI_MESSAGE_PACKAGE', aiMessages, baseAmountRon: 100, vatRate: 21, vatAmountRon: 21, totalRon: 121, testMode: false } }),
        ),
      );
      const all = await Promise.allSettled(orders.map((o) => payments.confirm(o.id, 'admin')));
      expect(all.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled', 'fulfilled']);
      expect(await ai.balance(f.companyId)).toBe(600);
      expect(await mismatch(f.companyId)).toBeUndefined();
    });
  });

  it('verificarea zilnica vede un sold schimbat pe langa registru', async () => {
    const f = await firm();
    await give(f.companyId, 50);
    await prisma.companyAiWallet.update({ where: { companyId: f.companyId }, data: { balance: 70 } });
    expect(await mismatch(f.companyId)).toEqual({ companyId: f.companyId, balance: 70, ledgerBalance: 50 });
    await prisma.companyAiWallet.delete({ where: { companyId: f.companyId } });
    expect(await mismatch(f.companyId)).toEqual({ companyId: f.companyId, balance: 0, ledgerBalance: 50 });
  });
});
