import { randomUUID } from 'node:crypto';
import { ForbiddenException } from '@nestjs/common';
import { ERROR_CODES, cheapestPlanWithFeature, resolvePlanFeatures } from '@marketplace/shared';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { testDatabaseUrl } from '../../test/db-guard';
import { AdminService } from '../admin/admin.service';
import { EntitlementsService } from '../entitlements/entitlements.service';
import { PLAN_GRID, alignPlanGridFeatures, seedPlanGrid, type PlanGridEntry } from './plan-grid';
import { SubscriptionsService } from './subscriptions.service';

// PL-1 (D-OR-30, D-OR-8, D-OR-16) pe PostgreSQL real. Grila e aceeasi cu a seed-ului, cu coduri unice pe rulare (baza de
// test poate avea deja SILVER / GOLD / PLATINUM). Dovedeste:
//  - Gold: Ofertarea (FULL) si 10 citiri AI (a 11-a refuzata), 30 de raspunsuri in chatul 3D;
//  - Platinum: toate cheile, 50 de citiri;
//  - Silver: fara Ofertare (NONE), iar planul care o deblocheaza e Gold;
//  - o limita schimbata din Admin se aplica la urmatoarea cerere (fara cache);
//  - Gold → Silver pe acelasi abonament (acordare / cumparare): cu proiecte → doar citire (PLAN_WITHOUT_FEATURE);
//  - seed-ul nu rescrie ce s-a schimbat din Admin; scriptul de productie e idempotent si nu atinge preturile.
jest.setTimeout(120_000);

const url = testDatabaseUrl();
(url ? describe : describe.skip)('PL-1 — grila Silver / Gold / Platinum pe baza reala', () => {
  const prisma = new PrismaService(url ? { datasources: { db: { url } } } : undefined);
  const entitlements = new EntitlementsService(prisma);
  const subscriptions = new SubscriptionsService(prisma, {} as never, {} as never);
  const queue = {} as never;
  const admin = new AdminService(
    prisma,
    {} as never,
    {} as never,
    {} as never,
    queue, queue, queue, queue, queue, queue, queue, queue, queue, queue, queue, queue, queue, queue, queue, queue,
  );
  const tag = randomUUID().slice(0, 6).toUpperCase();
  const grid: PlanGridEntry[] = PLAN_GRID.map((p) => ({ ...p, code: `PL1_${tag}_${p.code}` as PlanGridEntry['code'] }));
  const code = (base: 'SILVER' | 'GOLD' | 'PLATINUM') => `PL1_${tag}_${base}`;
  const companies: string[] = [];
  const users: string[] = [];
  const ids: Record<string, string> = {};

  async function firmOn(base: 'SILVER' | 'GOLD' | 'PLATINUM') {
    const c = await prisma.company.create({
      data: { name: `Firma de probă ${tag}`, cui: randomUUID(), regComNumber: 'test', addressText: 'test', county: 'test', city: 'test', lat: 44.4, lng: 26.1, status: 'APPROVED' },
    });
    companies.push(c.id);
    await prisma.$transaction((tx) => subscriptions.grantOrExtend(c.id, ids[base], 30, tx));
    return c.id;
  }
  const refusedCode = async (p: Promise<unknown>) => {
    try {
      await p;
      return null;
    } catch (e) {
      expect(e).toBeInstanceOf(ForbiddenException);
      return ((e as ForbiddenException).getResponse() as { code: string }).code;
    }
  };

  beforeAll(async () => {
    await seedPlanGrid(prisma, grid);
    for (const base of ['SILVER', 'GOLD', 'PLATINUM'] as const) {
      ids[base] = (await prisma.subscriptionPlan.findUniqueOrThrow({ where: { code: code(base) } })).id;
    }
  });

  afterAll(async () => {
    await prisma.company.deleteMany({ where: { id: { in: companies } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.subscriptionPlan.deleteMany({ where: { id: { in: Object.values(ids) } } });
    await prisma.$disconnect();
  });

  it('seed: preturile, creditele, numele si toate cheile din grila', async () => {
    const plans = await prisma.subscriptionPlan.findMany({ where: { id: { in: Object.values(ids) } }, include: { features: true }, orderBy: { priceRon: 'asc' } });
    expect(plans.map((p) => [p.nameRo, p.nameEn, p.priceRon, p.includedCredits])).toEqual([
      ['Silver', 'Silver', 899, 15],
      ['Gold', 'Gold', 1499, 50],
      ['Platinum', 'Platinum', 2999, 120],
    ]);
    const [silver, gold, platinum] = plans.map((p) => resolvePlanFeatures(p.features));
    expect(silver).toEqual(PLAN_GRID[0].features);
    expect(gold).toEqual(PLAN_GRID[1].features);
    expect(platinum).toEqual(PLAN_GRID[2].features);
    expect(gold.AI_SKETCH_READS).toEqual({ enabled: true, limit: 10 });
    expect(platinum.AI_SKETCH_READS).toEqual({ enabled: true, limit: 50 });
  });

  it('Gold: Ofertarea si 10 citiri AI pe luna (a 11-a refuzata); chatul 3D are limita lui (30)', async () => {
    const companyId = await firmOn('GOLD');
    expect((await entitlements.featureAccess(companyId, 'QUOTING_TOOL')).mode).toBe('FULL');
    for (let i = 1; i <= 10; i++) expect((await entitlements.consume(companyId, 'AI_SKETCH_READS')).used).toBe(i);
    expect(await refusedCode(entitlements.consume(companyId, 'AI_SKETCH_READS'))).toBe(ERROR_CODES.PLAN_LIMIT_REACHED);
    // limita separata (D-OR-8 punctul 3): citirile epuizate nu ating chatul
    const chat = await entitlements.consume(companyId, 'AI_3D_CHAT');
    expect([chat.used, chat.limit]).toEqual([1, 30]);
    const e = await entitlements.forCompany(companyId);
    expect([e.features.PORTFOLIO_INSPIRATION.enabled, e.features.BRANDED_REQUEST_FORM.enabled]).toEqual([false, false]);
  });

  it('Platinum: toate cheile, 50 de citiri si 150 in chatul 3D', async () => {
    const companyId = await firmOn('PLATINUM');
    expect((await entitlements.featureAccess(companyId, 'QUOTING_TOOL')).mode).toBe('FULL');
    const e = await entitlements.forCompany(companyId);
    for (const key of ['MARKETPLACE_ACCESS', 'QUOTING_TOOL', 'PORTFOLIO_INSPIRATION', 'BRANDED_REQUEST_FORM'] as const) expect([key, entitlements.has(e, key)]).toEqual([key, true]);
    expect((await entitlements.usage(companyId, 'AI_SKETCH_READS')).limit).toBe(50);
    expect((await entitlements.usage(companyId, 'AI_3D_CHAT')).limit).toBe(150);
  });

  it('Silver: fara Ofertare (NONE, fara citiri) si planul care o deblocheaza e Gold', async () => {
    const companyId = await firmOn('SILVER');
    expect((await entitlements.featureAccess(companyId, 'QUOTING_TOOL')).mode).toBe('NONE');
    expect(await refusedCode(entitlements.consume(companyId, 'AI_SKETCH_READS'))).toBe(ERROR_CODES.PLAN_FEATURE_REQUIRED);
    // aceeasi forma ca GET /billing/plans (listPlans), pe planurile grilei
    const rows = await prisma.subscriptionPlan.findMany({ where: { id: { in: Object.values(ids) } }, include: { features: true } });
    const dto = rows.map((p) => ({ tier: p.code, nameRo: p.nameRo, priceRon: p.priceRon, isActive: p.isActive, features: resolvePlanFeatures(p.features) }));
    expect(cheapestPlanWithFeature(dto, 'QUOTING_TOOL')).toMatchObject({ tier: code('GOLD'), nameRo: 'Gold' });
    expect(cheapestPlanWithFeature(dto, 'PORTFOLIO_INSPIRATION')).toMatchObject({ tier: code('PLATINUM') });
  });

  it('o limita schimbata din Admin se aplica la urmatoarea cerere (Gold 10 → 2)', async () => {
    const companyId = await firmOn('GOLD');
    await entitlements.consume(companyId, 'AI_SKETCH_READS');
    await entitlements.consume(companyId, 'AI_SKETCH_READS');
    await admin.updatePlan(ids.GOLD, { features: { AI_SKETCH_READS: { enabled: true, limit: 2 } } });
    try {
      expect(await refusedCode(entitlements.consume(companyId, 'AI_SKETCH_READS'))).toBe(ERROR_CODES.PLAN_LIMIT_REACHED);
      await admin.updatePlan(ids.GOLD, { features: { AI_SKETCH_READS: { enabled: true, limit: 3 } } });
      expect((await entitlements.consume(companyId, 'AI_SKETCH_READS')).used).toBe(3);
    } finally {
      await admin.updatePlan(ids.GOLD, { features: { AI_SKETCH_READS: { enabled: true, limit: 10 } } });
    }
  });

  it('D-OR-16: Gold → Silver pe acelasi abonament — cu proiecte: doar citire (PLAN_WITHOUT_FEATURE); fara proiecte: NONE', async () => {
    const withProject = await firmOn('GOLD');
    const u = await prisma.user.create({ data: { email: `${randomUUID()}@example.invalid`, name: 'PL-1 test', role: 'COMPANY_USER', passwordHash: 'test' } });
    users.push(u.id);
    await prisma.quotingProject.create({ data: { companyId: withProject, number: 'PL1-1', title: 'Proiect de probă', draft: {}, createdByUserId: u.id } });
    const empty = await firmOn('GOLD');
    for (const companyId of [withProject, empty]) {
      await prisma.$transaction((tx) => subscriptions.grantOrExtend(companyId, ids.SILVER, 30, tx));
      expect(await prisma.subscription.count({ where: { companyId } })).toBe(1); // acelasi rand, rescris
    }
    const ro = await entitlements.featureAccess(withProject, 'QUOTING_TOOL');
    expect([ro.mode, ro.readOnlyReason, ro.entitlements.planCode]).toEqual(['READ_ONLY', 'PLAN_WITHOUT_FEATURE', code('SILVER')]);
    expect((await entitlements.featureAccess(empty, 'QUOTING_TOOL')).mode).toBe('NONE');
  });

  // revizia PL-1: un plan existent (ca pe productie: Gold vechi, 399 lei, doar MARKETPLACE_ACCESS) nu primeste functiile
  // grilei la un seed repetat — altfel Ofertarea si citirile AI ar porni pe pretul vechi, fara audit
  it('seed pe o baza existenta: planul vechi fara randurile noi ramane exact cum era', async () => {
    const oldCode = `PL1_${tag}_OLD`;
    const old = await prisma.subscriptionPlan.create({
      data: { code: oldCode, priceRon: 399, includedCredits: 50, marketplaceGatingDelayMin: 0, features: { create: [{ featureKey: 'MARKETPLACE_ACCESS', enabled: true }] } },
    });
    ids.OLD = old.id;
    await seedPlanGrid(prisma, [{ ...PLAN_GRID[1], code: oldCode as PlanGridEntry['code'] }]);
    const after = await prisma.subscriptionPlan.findUniqueOrThrow({ where: { id: old.id }, include: { features: true } });
    expect([after.priceRon, after.nameRo, after.features.map((f) => f.featureKey)]).toEqual([399, null, ['MARKETPLACE_ACCESS']]);
  });

  it('seed-ul rulat din nou nu rescrie ce s-a schimbat din Admin; scriptul de productie: idempotent, fara preturi', async () => {
    await admin.updatePlan(ids.SILVER, { priceRon: 950, nameRo: 'Argint', features: { QUOTING_TOOL: { enabled: true } } });
    await seedPlanGrid(prisma, grid);
    const silver = await prisma.subscriptionPlan.findUniqueOrThrow({ where: { id: ids.SILVER }, include: { features: true } });
    expect([silver.priceRon, silver.nameRo, resolvePlanFeatures(silver.features).QUOTING_TOOL.enabled]).toEqual([950, 'Argint', true]);

    // scriptul: lista fara --apply nu scrie nimic; cu --apply aduce functiile la grila, pastreaza pretul si numele date
    await prisma.subscriptionPlanFeature.deleteMany({ where: { planId: ids.GOLD, featureKey: 'AI_3D_CHAT' } });
    const dry = await alignPlanGridFeatures(prisma, { apply: false }, grid);
    expect(dry.changes).toEqual(
      expect.arrayContaining([
        { code: code('SILVER'), field: 'QUOTING_TOOL', from: { enabled: true, limit: null }, to: { enabled: false, limit: null } },
        { code: code('GOLD'), field: 'AI_3D_CHAT', from: null, to: { enabled: true, limit: 30 } },
      ]),
    );
    expect(dry.changes).toHaveLength(2);
    expect(resolvePlanFeatures((await prisma.subscriptionPlanFeature.findMany({ where: { planId: ids.GOLD } }))).AI_3D_CHAT.enabled).toBe(false);
    expect((await alignPlanGridFeatures(prisma, { apply: true }, grid)).changes).toHaveLength(2);
    expect((await alignPlanGridFeatures(prisma, { apply: true }, grid)).changes).toEqual([]);
    const after = await prisma.subscriptionPlan.findUniqueOrThrow({ where: { id: ids.SILVER }, include: { features: true } });
    expect([after.priceRon, after.nameRo]).toEqual([950, 'Argint']);
    expect(resolvePlanFeatures(after.features)).toEqual(PLAN_GRID[0].features);
  });
});
