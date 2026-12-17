import { randomUUID } from 'node:crypto';
import {
  ESTIMATE_SIZING_SETTING_KEYS as K,
  CLIENT_PRICE_RANGE_SETTING_KEY,
  creditsFromValue,
  sizeFromHours,
  type MarketplaceItemDto,
} from '@marketplace/shared';
import { testDatabaseUrl } from '../../../test/db-guard';
import { testEngineService } from '../../../test/engine-inline';
import { cleanupMoney, createTestPrisma, makeClient, makeFirm, makePublishedRequest, sweepLateNotifications, type MoneyCleanup } from '../../../test/money-fixtures';
import { createMoneyServices, ownerCtx } from '../../../test/money-services';
import { GOLDEN_TODAY, syntheticExports } from '../../../test/quoting-fixtures';
import { SLA_DAYS } from '../../claims/claims.constants';
import { MarketplaceBudgetEstimator } from '../../marketplace/marketplace-budget-estimate';
import { MarketplaceService } from '../../marketplace/marketplace.service';
import { ConfiguratorService } from '../../requests/configurator.service';
import { SizingService } from '../../sizing/sizing.service';
import { CatalogResolverService } from '../catalog-resolver.service';
import { importOfertareRapida } from '../ofertare-rapida-import';
import { ClientPriceRangeService } from './client-price-range.service';
import { EstimateSizingService, PUBLISH_ESTIMATE_TIMEOUT_MS, publicationRooms } from './estimate-sizing.service';
import { RequestSizeEstimateProcessor } from './request-size-estimate.processor';
import { RequestEstimateService, estimateRoomsOf, volumeFromRow } from './request-estimate.service';
import { ESTIMATE_MAPPING_VERSION } from './request-to-draft';

/* OR-8b pe PostgreSQL real (docs/20 §OR-8, checklistul 8b):
   - comutatorul oprit: scorul de azi, piscina neatinsa; pornit: marimea / zilele inghetate la publicare = pragurile aplicate pe
     orele randului scris apoi de coada (aceleasi raspunsuri → aceleasi cifre); creditele = valoarea pe catalogul comun / 1.000 lei,
     si cu comutatorul intervalului oprit; fara preturi in catalogul comun → scorul de azi intreg;
   - preluarea foloseste zilele inghetate (sla_working_days), altfel SLA_DAYS;
   - „Cereri disponibile” / detaliul: volumul fara lei, termenul estimat din zilele inghetate;
   - intervalul clientului: nimic cu comutatorul oprit, un interval rotunjit cu catalogul comun complet (preturi inventate). */
jest.setTimeout(300_000);

const url = testDatabaseUrl();
const LAT = 44.4268;
const LNG = 26.1025;
const KITCHEN = (runA: number, material: 'PAL' | 'MDF' = 'PAL') => ({
  layout: 'STRAIGHT',
  dimensions: { runA, ceilingHeight: 2.6 },
  appliances: ['OVEN', 'DISHWASHER', 'HOOD'],
  frontMaterialBase: material,
  openingSystemsBase: ['MANER'],
  material,
});
const READY: Record<string, string> = {
  [K.source]: 'ESTIMATE',
  [K.mediumMinHours]: '20',
  [K.largeMinHours]: '60',
  [K.slaDaysSmall]: '2',
  [K.slaDaysMedium]: '4',
  [K.slaDaysLarge]: '9',
};

(url ? describe : describe.skip)('OR-8b: estimarea in locul scorului + intervalul clientului (PostgreSQL)', () => {
  const { prisma } = url ? createTestPrisma(url) : ({} as ReturnType<typeof createTestPrisma>);
  const services = url ? createMoneyServices(prisma) : (undefined as unknown as ReturnType<typeof createMoneyServices>);
  const engine = testEngineService();
  const resolver = url ? new CatalogResolverService(prisma) : (undefined as never);
  const estimates = url ? new RequestEstimateService(prisma, resolver, {} as never, {} as never, engine) : (undefined as never);
  const priceRange = url ? new ClientPriceRangeService(prisma, resolver, engine) : (undefined as never);
  const sizing = url ? new EstimateSizingService(prisma, estimates, priceRange) : (undefined as never);
  const processor = url ? new RequestSizeEstimateProcessor(prisma, estimates) : (undefined as never);
  const backfill = { addBulk: jest.fn().mockResolvedValue([]) };
  const marketplace = url
    ? new MarketplaceService(prisma, services.settings, services.uploads, services.calendar, new MarketplaceBudgetEstimator(new ConfiguratorService(), new SizingService(prisma)), backfill as never)
    : (undefined as never);
  const ids: MoneyCleanup = { requestIds: [], companyIds: [], userIds: [] };
  const tag = randomUUID().slice(0, 8);
  const supplierName = `OR8B test ${tag}`;
  const saved = new Map<string, string | null>();

  async function setSettings(values: Record<string, string>) {
    for (const [key, value] of Object.entries(values)) {
      if (!saved.has(key)) saved.set(key, (await prisma.systemSetting.findUnique({ where: { key } }))?.value ?? null);
      await prisma.systemSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
    }
  }

  let catalogSeeded = false;
  /** catalogul comun de proba: articolele firmei sintetice (preturi inventate, anonimizate), copiate ca articole comune */
  async function seedCommonCatalog() {
    if (catalogSeeded) return;
    const src = await makeFirm(prisma, services.credits, { label: 'or8b-cat', lat: LAT, lng: LNG });
    ids.companyIds.push(src.companyId);
    ids.userIds.push(src.ownerId);
    await importOfertareRapida(prisma, { companyId: src.companyId, data: syntheticExports().find((e) => e.variant === 'baza')!.data, dryRun: false, today: GOLDEN_TODAY });
    const own = await prisma.companyCatalogItem.findMany({ where: { companyId: src.companyId, isActive: true, listPrice: { gt: 0 } } });
    expect(own.length).toBeGreaterThan(0);
    await prisma.supplierCatalogItem.createMany({
      data: own.map((c) => ({
        roleCode: c.roleCode, group: c.group, supplierName, supplierCode: c.id, nameRo: c.nameRo, unit: c.unit,
        listPrice: c.listPrice!, currency: c.currency, attributes: c.attributes as never, isActive: true,
      })),
    });
    catalogSeeded = true;
  }

  async function kitchenRequest(runA: number) {
    const clientId = await makeClient(prisma);
    ids.userIds.push(clientId);
    const requestId = await makePublishedRequest(prisma, clientId, { cost: 7, lat: LAT, lng: LNG, publishedMinutesAgo: 10, size: 'MEDIUM' });
    ids.requestIds.push(requestId);
    await prisma.requestRoom.create({ data: { requestId, roomType: 'KITCHEN', lengthM: 1, widthM: 1, heightM: 1, answers: KITCHEN(runA), flowVersion: 5 } });
    await prisma.requestVersion.create({ data: { requestId, version: 1, snapshot: {} } });
    return requestId;
  }

  afterAll(async () => {
    for (const [key, value] of saved) {
      if (value === null) await prisma.systemSetting.deleteMany({ where: { key } });
      else await prisma.systemSetting.update({ where: { key }, data: { value } });
    }
    await prisma.supplierCatalogItem.deleteMany({ where: { supplierName } });
    await cleanupMoney(prisma, ids);
    await sweepLateNotifications(prisma, ids.userIds);
    await engine.onModuleDestroy?.();
    await prisma.$disconnect();
  });

  it('comutatorul oprit (SCORE): scorul de azi, fara calcul', async () => {
    await setSettings({ ...READY, [K.source]: 'SCORE' });
    const spy = jest.spyOn(engine, 'price');
    const rooms = publicationRooms([{ roomType: 'KITCHEN', answers: KITCHEN(4.2), flowVersion: 5 }]);
    await expect(sizing.forPublication(rooms, { score: 22, size: 'MEDIUM', creditCost: 18 })).resolves.toEqual({ projectSize: 'MEDIUM', creditCost: 18, sizingSource: 'SCORE', slaWorkingDays: null });
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('pornit, fara preturi in catalogul comun: scorul de azi intreg (totul sau nimic)', async () => {
    await setSettings(READY);
    const fresh = new EstimateSizingService(prisma, estimates, new ClientPriceRangeService(prisma, resolver, engine));
    const hasCommon = (await prisma.supplierCatalogItem.count({ where: { isActive: true, listPrice: { gt: 0 } } })) > 0;
    // baza de proba poate avea deja un catalog comun din seed; atunci cazul nu se poate verifica aici (testul unitar il acopera)
    if (hasCommon) return;
    await expect(fresh.forPublication(publicationRooms([{ roomType: 'KITCHEN', answers: KITCHEN(4.2), flowVersion: 5 }]), { score: 5, size: 'SMALL', creditCost: 4 })).resolves.toEqual({
      projectSize: 'SMALL', creditCost: 4, sizingSource: 'SCORE', slaWorkingDays: null,
    });
  });

  it('pornit: marimea / zilele din orele randului scris de coada, creditele din valoarea pe catalogul comun (intervalul oprit)', async () => {
    await seedCommonCatalog();
    await setSettings({ ...READY, [CLIENT_PRICE_RANGE_SETTING_KEY]: 'false' });
    const { sizing: rules, cost } = await sizing.rules();
    for (const runA of [2.4, 4.2, 12]) {
      const rooms = publicationRooms([{ roomType: 'KITCHEN', answers: KITCHEN(runA), flowVersion: 5 }]);
      const frozen = await new EstimateSizingService(prisma, estimates, new ClientPriceRangeService(prisma, resolver, engine)).forPublication(rooms, { score: 1, size: 'SMALL', creditCost: 1 });
      expect(frozen.sizingSource).toBe('ESTIMATE');
      const requestId = await kitchenRequest(runA);
      await expect(processor.computeFor(requestId)).resolves.toBe('written');
      const row = await prisma.requestSizeEstimate.findUniqueOrThrow({ where: { requestId_requestVersion_mappingVersion: { requestId, requestVersion: 1, mappingVersion: ESTIMATE_MAPPING_VERSION } } });
      const size = sizeFromHours(volumeFromRow(row), rules)!;
      const value = (await priceRange.valueForCredits(rooms, 'test'))!;
      expect(value).toBeGreaterThan(0);
      expect(frozen).toEqual({ projectSize: size, creditCost: creditsFromValue(value, cost), sizingSource: 'ESTIMATE', slaWorkingDays: rules.slaDays[size] });
      // a doua lucrare pe aceeasi versiune nu rescrie nimic
      await processor.computeFor(requestId);
      expect(await prisma.requestSizeEstimate.count({ where: { requestId } })).toBe(1);
    }
  });

  it('pornit: acelasi volum cu front MDF → aceeasi marime si zile, mai multe credite decat PAL', async () => {
    await seedCommonCatalog();
    await setSettings(READY);
    const at = (m: 'PAL' | 'MDF') => sizing.forPublication(publicationRooms([{ roomType: 'KITCHEN', answers: KITCHEN(4.2, m), flowVersion: 5 }]), { score: 1, size: 'SMALL', creditCost: 1 });
    const spy = jest.spyOn(engine, 'price');
    const pal = await at('PAL');
    const mdf = await at('MDF');
    // fiecare calcul al publicarii (volumul + variantele valorii) poarta timpul publicarii in piscina
    expect(spy.mock.calls.length).toBeGreaterThanOrEqual(4);
    for (const c of spy.mock.calls) expect(c[4]).toEqual({ timeoutMs: PUBLISH_ESTIMATE_TIMEOUT_MS });
    spy.mockRestore();
    expect(pal.sizingSource).toBe('ESTIMATE');
    expect(mdf.sizingSource).toBe('ESTIMATE');
    expect(mdf.projectSize).toBe(pal.projectSize);
    expect(mdf.slaWorkingDays).toBe(pal.slaWorkingDays);
    expect(mdf.creditCost).toBeGreaterThan(pal.creditCost);
  });

  it('coada: o cerere stearsa sau nepublicata nu primeste volum', async () => {
    const requestId = await kitchenRequest(3);
    await prisma.request.update({ where: { id: requestId }, data: { deletedAt: new Date() } });
    await expect(processor.computeFor(requestId)).resolves.toBe('skipped');
    expect(await prisma.requestSizeEstimate.count({ where: { requestId } })).toBe(0);
  });

  it('preluarea foloseste zilele inghetate; fara ele, SLA_DAYS (ca azi); piata: volumul fara lei si termenul estimat', async () => {
    const f = await makeFirm(prisma, services.credits, { label: 'or8b', lat: LAT, lng: LNG });
    ids.companyIds.push(f.companyId);
    ids.userIds.push(f.ownerId);
    const frozenReq = await kitchenRequest(4.2);
    const plainReq = await kitchenRequest(3);
    await prisma.request.update({ where: { id: frozenReq }, data: { projectSize: 'LARGE', sizingSource: 'ESTIMATE', slaWorkingDays: 9 } });
    await processor.computeFor(frozenReq);

    backfill.addBulk.mockClear();
    const list = await marketplace.list(f.companyId, 0);
    const item = list.find((r) => r.id === frozenReq) as MarketplaceItemDto;
    const row = await prisma.requestSizeEstimate.findFirstOrThrow({ where: { requestId: frozenReq } });
    expect(item.volume).toEqual({
      status: row.status,
      cabinets: row.cabinets,
      linearM: Math.round((Number(row.linearLowerM) + Number(row.linearUpperM) + Number(row.linearTallM)) * 10) / 10,
      fronts: row.fronts,
    });
    // fara volum scris inca → null; fara chei in lei noi pe card
    expect(list.find((r) => r.id === plainReq)?.volume).toBeNull();
    // volumul lipsa se pune in coada la citire (cererile publicate inainte de OR-8b, lucrarile esuate); cel cu volum nu
    const queued = backfill.addBulk.mock.calls.flatMap((c) => c[0] as { data: { requestId: string } }[]).map((j) => j.data.requestId);
    expect(queued).toContain(plainReq);
    expect(queued).not.toContain(frozenReq);
    expect(JSON.stringify(item)).not.toMatch(/"(sale|range|referenceHours|low|high|net|final)"/);

    const t0 = Date.now();
    const detail = await marketplace.detail(f.companyId, 0, frozenReq);
    const expected = services.calendar.addWorkingDays(new Date(t0), 9).getTime();
    expect(Math.abs(new Date(detail.estimatedSlaDeadlineAt!).getTime() - expected)).toBeLessThan(60_000);

    const a = await services.claims.create(ownerCtx(f.companyId, 0), f.ownerId, { requestId: frozenReq });
    const slotA = await prisma.claimSlot.findUniqueOrThrow({ where: { id: a.id } });
    expect(Math.abs(slotA.slaDeadlineAt!.getTime() - services.calendar.addWorkingDays(slotA.createdAt, 9).getTime())).toBeLessThan(60_000);
    expect(slotA.claimCostCreditsSnapshot).toBe(7);

    const f2 = await makeFirm(prisma, services.credits, { label: 'or8b-2', lat: LAT, lng: LNG });
    ids.companyIds.push(f2.companyId);
    ids.userIds.push(f2.ownerId);
    const b = await services.claims.create(ownerCtx(f2.companyId, 0), f2.ownerId, { requestId: plainReq });
    const slotB = await prisma.claimSlot.findUniqueOrThrow({ where: { id: b.id } });
    expect(Math.abs(slotB.slaDeadlineAt!.getTime() - services.calendar.addWorkingDays(slotB.createdAt, SLA_DAYS.MEDIUM).getTime())).toBeLessThan(60_000);
  });

  it('intervalul clientului: oprit → nimic; pornit cu catalogul comun complet → interval rotunjit; cu TVA', async () => {
    const requestId = await kitchenRequest(4.2);
    const rooms = estimateRoomsOf(await prisma.requestRoom.findMany({ where: { requestId } }));
    await setSettings({ [CLIENT_PRICE_RANGE_SETTING_KEY]: 'false' });
    await expect(new ClientPriceRangeService(prisma, resolver, engine).forRequest(requestId, 1, rooms)).resolves.toEqual({ range: null, partial: false });

    await seedCommonCatalog();
    await setSettings({ [CLIENT_PRICE_RANGE_SETTING_KEY]: 'true' });
    const out = await new ClientPriceRangeService(prisma, resolver, engine).forRequest(requestId, 1, rooms);
    expect(out.range).not.toBeNull();
    expect(out.range!.low % 1000).toBe(0);
    expect(out.range!.high % 1000).toBe(0);
    expect(out.range!.high).toBeGreaterThan(out.range!.low);
    expect(out.range!.low).toBeGreaterThan(0);
    // o camera cu ajutor la proiectare ramane in afara intervalului → semnul „partial”
    const partial = await new ClientPriceRangeService(prisma, resolver, engine).forRequest(requestId, 2, [...rooms, { id: 'x', roomType: 'BEDROOM', answers: null, flowVersion: 4, needsDesignHelp: true }]);
    expect(partial.partial).toBe(true);
  });
});
