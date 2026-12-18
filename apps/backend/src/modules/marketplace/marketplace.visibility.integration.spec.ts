import { testDatabaseUrl } from '../../test/db-guard';
import {
  cleanupMoney,
  createTestPrisma,
  makeClient,
  makeFirm,
  makePublishedRequest,
  reservesOf,
  sweepLateNotifications,
  type MoneyCleanup,
} from '../../test/money-fixtures';
import { createMoneyServices, ownerCtx } from '../../test/money-services';
import { MarketplaceService } from './marketplace.service';
import { MarketplaceBudgetEstimator } from './marketplace-budget-estimate';
import { ConfiguratorService } from '../requests/configurator.service';
import { SizingService } from '../sizing/sizing.service';

// Vizibilitatea din marketplace pe PostgreSQL real. D-E15-4 (2026-12-11): intarzierea pe plan
// (fostul gating 4.10, fost marketplace.gating.integration.spec.ts) nu mai exista — o cerere
// publicata acum un minut apare imediat in lista / detaliu si se poate prelua imediat.

const LAT = 44.4268;
const LNG = 26.1025;
const COST = 2;

const url = testDatabaseUrl();

function wire(dbUrl: string) {
  const { prisma } = createTestPrisma(dbUrl);
  const services = createMoneyServices(prisma);
  const marketplace = new MarketplaceService(prisma, services.settings, services.uploads, services.calendar, new MarketplaceBudgetEstimator(new ConfiguratorService(), new SizingService(prisma)));
  return { prisma, marketplace, ...services };
}

(url ? describe : describe.skip)('marketplace visibility on PostgreSQL', () => {
  jest.setTimeout(120_000);
  const w = url ? wire(url) : (undefined as unknown as ReturnType<typeof wire>);
  const ids: MoneyCleanup = { requestIds: [], companyIds: [], userIds: [] };
  const allUserIds: string[] = [];

  afterEach(async () => {
    await cleanupMoney(w.prisma, ids);
    ids.requestIds = [];
    ids.companyIds = [];
    allUserIds.push(...ids.userIds);
    ids.userIds = [];
  });
  afterAll(async () => {
    await sweepLateNotifications(w.prisma, allUserIds);
    await w.prisma.$disconnect();
  });

  async function seed(publishedMinutesAgo = 10) {
    const f = await makeFirm(w.prisma, w.credits, { label: 'visibility', lat: LAT, lng: LNG });
    ids.companyIds.push(f.companyId);
    ids.userIds.push(f.ownerId);
    const clientId = await makeClient(w.prisma);
    ids.userIds.push(clientId);
    const requestId = await makePublishedRequest(w.prisma, clientId, {
      cost: COST, lat: LAT, lng: LNG, publishedMinutesAgo,
    });
    ids.requestIds.push(requestId);
    return { f, requestId };
  }

  it('D-E15-4: cerere publicata acum un minut → in lista, in detaliu si preluabila imediat', async () => {
    const { f, requestId } = await seed(1);

    const item = (await w.marketplace.list(f.companyId)).find((r) => r.id === requestId);
    expect(item).toMatchObject({ id: requestId, creditCost: COST, activeClaims: 0, alreadyClaimedByMyCompany: false });
    await expect(w.marketplace.detail(f.companyId, requestId)).resolves.toMatchObject({ id: requestId });

    const slot = await w.claims.create(ownerCtx(f.companyId), f.ownerId, { requestId });
    expect(await reservesOf(w.prisma, slot.id)).toEqual({ count: 1, amount: COST });
  });

  // b11-3: glisorul de buget minim al firmei se aplica in SQL, pe suma din cerere
  it('b11: filtrul de buget minim pastreaza doar cererile cu suma >= minim', async () => {
    const { f, requestId } = await seed();

    // cerere "Prefer sa nu spun" (fixture): vizibila fara filtru, ascunsa cu filtru
    expect((await w.marketplace.list(f.companyId)).map((r) => r.id)).toContain(requestId);
    expect((await w.marketplace.list(f.companyId, { minBudgetRon: 1000 })).map((r) => r.id)).not.toContain(requestId);

    // M2: suma nedeclarata (cerere veche) — firma nu o primeste si nu intra in filtru
    await w.prisma.request.update({
      where: { id: requestId },
      data: { budgetRange: 'OVER_15K', budgetEstimateRon: 20000, budgetDeclared: false },
    });
    expect((await w.marketplace.list(f.companyId)).find((r) => r.id === requestId)).toMatchObject({ budgetEstimateRon: null, budgetDeclared: false });
    expect((await w.marketplace.list(f.companyId, { minBudgetRon: 1000 })).map((r) => r.id)).not.toContain(requestId);
    await expect(w.marketplace.detail(f.companyId, requestId)).resolves.toMatchObject({ budgetEstimateRon: null, budgetEstimateMinRon: null });

    await w.prisma.request.update({
      where: { id: requestId },
      data: { budgetRange: 'OVER_15K', budgetEstimateRon: 20000, budgetDeclared: true },
    });
    const kept = await w.marketplace.list(f.companyId, { minBudgetRon: 20000 });
    expect(kept.find((r) => r.id === requestId)).toMatchObject({ budgetEstimateRon: 20000, budgetDeclared: true });
    expect((await w.marketplace.list(f.companyId, { minBudgetRon: 20500 })).map((r) => r.id)).not.toContain(requestId);
    expect((await w.marketplace.list(f.companyId, { minBudgetRon: 0 })).map((r) => r.id)).toContain(requestId);
  });
});
