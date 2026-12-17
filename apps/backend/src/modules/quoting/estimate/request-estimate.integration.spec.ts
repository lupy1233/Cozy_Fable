import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import { salesOfferView } from '@marketplace/pricing';
import type { ClaimEstimateDto, ImportPreviewDto, QuotingImportResultDto, QuotingRequestSourcesDto } from '@marketplace/shared';
import type { CompanyMemberRole, RoomType } from '@prisma/client';
import { SettingsService } from '../../../common/settings/settings.service';
import { AllExceptionsFilter } from '../../../common/filters/all-exceptions.filter';
import { CompanyApprovedGuard } from '../../../common/guards/company-approved.guard';
import { CompanyPermissionGuard } from '../../../common/guards/company-permission.guard';
import { IdempotencyInterceptor } from '../../../common/idempotency/idempotency.interceptor';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import { testDatabaseUrl } from '../../../test/db-guard';
import { testEngineService } from '../../../test/engine-inline';
import { GOLDEN_TODAY, syntheticExports } from '../../../test/quoting-fixtures';
import { AuditInterceptor } from '../../audit/audit.interceptor';
import { AuditService } from '../../audit/audit.service';
import { EntitlementsService } from '../../entitlements/entitlements.service';
import { QuotesService } from '../../quotes/quotes.service';
import { CatalogImportService } from '../../supplier-catalog/catalog-import.service';
import { CatalogResolverService } from '../catalog-resolver.service';
import { QuotingEngineService, engineHttpError } from '../engine/quoting-engine.service';
import { importOfertareRapida } from '../ofertare-rapida-import';
import { QuotingAccessGuard } from '../quoting-access.guard';
import { QuotingCatalogService } from '../quoting-catalog.service';
import { QuotingImportController } from '../quoting-import.controller';
import { QuotingImportService } from '../quoting-import.service';
import { QuotingProjectsService } from '../quoting-projects.service';
import { QuotingController } from '../quoting.controller';
import { QuotingEstimateController } from './quoting-estimate.controller';
import { RequestEstimateService } from './request-estimate.service';
import { referenceEngine } from './reference-catalog';
import { ServiceUnavailableException } from '@nestjs/common';
import { PricingInputError } from '@marketplace/pricing';
import { ESTIMATE_MAPPING_VERSION } from './request-to-draft';

// OR-8a pe PostgreSQL real, prin HTTP (garzile reale; membrul vine dintr-un antet de test, ca la importul OR-5a):
//  - „Estimare cu prețurile tale”: intervalul de vanzare, costurile si orele doar pentru cine vede costurile;
//  - angajatul supravegheat fara costuri → nicio cheie de cost; locul altei firme / eliberat → 403; Silver → 403;
//  - D-OR-33: bucataria propusa din raspunsuri intra in importul in doi pasi, cu semnul „propunere”, fara CHANGED fals;
//  - totalul proiectului dupa importul neschimbat cade in intervalul estimarii;
//  - volumul se scrie o data in request_size_estimates (aceeasi versiune → acelasi rand);
//  - raportul din Admin pe cereri de proba: volumul langa scorul de azi, randurile scrise in tabel.
jest.setTimeout(300_000);

const url = testDatabaseUrl();
const DAY = 86_400_000;

const KITCHEN_ANSWERS = (runA: number) => ({
  layout: 'STRAIGHT',
  dimensions: { runA, ceilingHeight: 2.6 },
  appliances: ['OVEN', 'DISHWASHER', 'HOOD'],
  frontMaterialBase: 'PAL',
  openingSystemsBase: ['MANER'],
  material: 'PAL',
});

(url ? describe : describe.skip)('Ofertare Rapida (OR-8a) estimarea marimii, prin HTTP', () => {
  const prisma = new PrismaService(url ? { datasources: { db: { url } } } : undefined);
  let app: INestApplication;
  let estimates: RequestEstimateService;
  let base = '';
  const companies: string[] = [];
  const users: string[] = [];
  const plans: string[] = [];
  const requests: string[] = [];
  const tag = randomUUID().slice(0, 8);
  const baza = syntheticExports().find((e) => e.variant === 'baza')!;
  // aceeasi lista de chei de cost ca la importul OR-5a (D-OR-26)
  const COST_KEY =
    /^(cost.*|costuri|listPrice|priceOverride|variantPriceOverrides|price(?!Status$|Date$).*|pret.*|priceSnapshot|snapshot|labour.*|tarif.*|val|valoare|vanzareBrut|moneda|mat|fer|man|materiale|feronerie|manopera|adaos.*|markup.*|sections|rates|ore|hours|minute.*|rezultate|totaluri)$/;
  const costKeys = (x: unknown, at = '$', out: string[] = []): string[] => {
    if (Array.isArray(x)) x.forEach((v, i) => costKeys(v, `${at}[${i}]`, out));
    else if (x && typeof x === 'object')
      for (const [k, v] of Object.entries(x)) {
        if (COST_KEY.test(k)) out.push(`${at}.${k}`);
        costKeys(v, `${at}.${k}`, out);
      }
    return out;
  };

  async function user(role: 'COMPANY_USER' | 'CLIENT' = 'COMPANY_USER') {
    const u = await prisma.user.create({ data: { email: `${randomUUID()}@example.test`, name: 'Client de probă', role, passwordHash: 'test' } });
    users.push(u.id);
    return u.id;
  }
  async function plan(quotingTool: boolean) {
    const p = await prisma.subscriptionPlan.create({
      data: {
        code: `OR8A_${tag}_${plans.length}`.toUpperCase(), priceRon: 1, includedCredits: 0, marketplaceGatingDelayMin: 0, isActive: false,
        features: { create: [{ featureKey: 'QUOTING_TOOL', enabled: quotingTool, limitValue: null }] },
      },
    });
    plans.push(p.id);
    return p.id;
  }
  async function firm(quotingTool = true, managedSeeCosts = false) {
    const c = await prisma.company.create({
      data: { quotingManagedSeeCosts: managedSeeCosts, name: `Firma de probă OR-8a ${tag}`, cui: randomUUID(), regComNumber: 'test', addressText: 'test', county: 'test', city: 'test', lat: 44.4, lng: 26.1, status: 'APPROVED' },
    });
    companies.push(c.id);
    const ids: Record<CompanyMemberRole, string> = { OWNER: '', MANAGER: '', EMPLOYEE_TRUSTED: '', EMPLOYEE_MANAGED: '' };
    for (const role of Object.keys(ids) as CompanyMemberRole[]) {
      ids[role] = await user();
      await prisma.companyMember.create({ data: { companyId: c.id, userId: ids[role], role } });
    }
    await importOfertareRapida(prisma, { companyId: c.id, data: baza.data, dryRun: false, today: GOLDEN_TODAY });
    await prisma.subscription.create({ data: { companyId: c.id, planId: await plan(quotingTool), status: 'ACTIVE', expiresAt: new Date(Date.now() + DAY) } });
    return { companyId: c.id, users: ids };
  }
  type Firm = Awaited<ReturnType<typeof firm>>;

  type RoomSeed = { roomType: RoomType; answers: Record<string, unknown> | null; flowVersion?: number; needsDesignHelp?: boolean };
  async function request(rooms: RoomSeed[], publishedAt: Date | null = null) {
    const client = await user('CLIENT');
    const r = await prisma.request.create({
      data: { clientUserId: client, status: 'CLAIMED_PARTIAL', title: 'Cerere de probă', includesPaidDesign: false, hasOwnProject: false, publishedAt },
    });
    requests.push(r.id);
    const created = [];
    for (const room of rooms) {
      created.push(
        await prisma.requestRoom.create({
          data: {
            requestId: r.id, roomType: room.roomType, lengthM: 1, widthM: 1, heightM: 1,
            answers: (room.answers ?? undefined) as never, flowVersion: room.flowVersion ?? null, needsDesignHelp: room.needsDesignHelp ?? false,
          },
        }),
      );
    }
    await prisma.requestVersion.create({ data: { requestId: r.id, version: 1, snapshot: {} } });
    return { requestId: r.id, rooms: created };
  }
  async function claimed(f: Firm, rooms: RoomSeed[], status: 'ACTIVE' | 'WITHDRAWN' = 'ACTIVE') {
    const req = await request(rooms);
    const slot = await prisma.claimSlot.create({
      data: {
        requestId: req.requestId, companyId: f.companyId, claimedByUserId: f.users.OWNER, status,
        projectSizeSnapshot: 'SMALL', projectScoreSnapshot: 1, claimCostCreditsSnapshot: 1, slaDeadlineAt: new Date(Date.now() + 5 * DAY),
      },
    });
    return { ...req, slotId: slot.id };
  }
  const kitchen = (runA: number): RoomSeed => ({ roomType: 'KITCHEN', flowVersion: 5, answers: KITCHEN_ANSWERS(runA) });

  const http = async (method: string, path: string, who: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(`${base}/quoting${path}`, {
      method,
      headers: { 'content-type': 'application/json', 'x-test-user': who, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, text, json: text ? (JSON.parse(text) as unknown) : null };
  };
  const estimate = async (slotId: string, who: string) => {
    const r = await http('GET', `/claims/${slotId}/estimate`, who);
    expect([r.status, r.text.slice(0, 300)]).toEqual([200, r.text.slice(0, 300)]);
    return r.json as ClaimEstimateDto;
  };

  beforeAll(async () => {
    const quotes = new QuotesService(
      prisma,
      new SettingsService(prisma),
      { enqueue: jest.fn() } as never,
      { addWorkingDays: (d: Date, n: number) => new Date(d.getTime() + n * DAY) } as never,
      { listForEntity: async () => [], listForEntities: async () => new Map(), relink: async () => [], toAttachmentDtos: async () => [] } as never,
      {} as never,
      ...([0, 1, 2, 3, 4, 5].map(() => ({ add: jest.fn(), remove: jest.fn() })) as never as [never, never, never, never, never, never]),
      { encrypt: (s: string | null) => s, decrypt: (s: string | null) => s } as never,
    );
    const moduleRef = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 10_000 }])],
      controllers: [QuotingController, QuotingImportController, QuotingEstimateController],
      providers: [
        { provide: PrismaService, useValue: prisma },
        { provide: AuditService, useValue: { log: jest.fn(), record: jest.fn() } },
        { provide: QuotesService, useValue: quotes },
        EntitlementsService,
        CatalogResolverService,
        QuotingCatalogService,
        QuotingProjectsService,
        { provide: QuotingEngineService, useFactory: testEngineService },
        QuotingImportService,
        RequestEstimateService,
        CatalogImportService,
        CompanyApprovedGuard,
        QuotingAccessGuard,
        CompanyPermissionGuard,
        IdempotencyInterceptor,
        AuditInterceptor,
      ],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    app.use((req: { headers: Record<string, unknown>; user?: unknown }, _res: unknown, next: () => void) => {
      const who = req.headers['x-test-user'];
      if (typeof who === 'string' && who) req.user = { sub: who };
      next();
    });
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.listen(0, '127.0.0.1');
    base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
    estimates = app.get(RequestEstimateService);
  });

  afterAll(async () => {
    await app?.close();
    await prisma.request.deleteMany({ where: { id: { in: requests } } });
    await prisma.company.deleteMany({ where: { id: { in: companies } } });
    await prisma.idempotencyKey.deleteMany({ where: { userId: { in: users } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.subscriptionPlanFeature.deleteMany({ where: { planId: { in: plans } } });
    await prisma.subscriptionPlan.deleteMany({ where: { id: { in: plans } } });
    await prisma.$disconnect();
  });

  describe('bucataria din raspunsuri, preluata', () => {
    let f: Firm;
    let req: Awaited<ReturnType<typeof claimed>>;
    let owner: ClaimEstimateDto;

    beforeAll(async () => {
      // angajatul supravegheat NU vede costurile (setarea firmei oprita)
      f = await firm(true, false);
      req = await claimed(f, [kitchen(3.6), { roomType: 'BEDROOM', flowVersion: 4, answers: null }]);
    });

    it('proprietarul: interval de vanzare, ore si costuri; volumul scris o data in request_size_estimates', async () => {
      owner = await estimate(req.slotId, f.users.OWNER);
      expect(owner).toMatchObject({ claimSlotId: req.slotId, requestVersion: 1, mappingVersion: ESTIMATE_MAPPING_VERSION });
      expect(owner.volume.status).toBe('PARTIAL');
      expect(owner.volume.rooms.map((r) => [r.roomType, r.covered, r.method ?? r.reason])).toEqual([
        ['KITCHEN', true, 'kitchenAnswers'],
        ['BEDROOM', false, 'NO_ANSWERS'],
      ]);
      expect(owner.sale!.net.low).toBeGreaterThan(0);
      expect(owner.sale!.net.high).toBeGreaterThanOrEqual(owner.sale!.net.low);
      expect(owner.sale!.final.high).toBeGreaterThanOrEqual(owner.sale!.net.high);
      // rotunjirea la 500 lei
      expect(owner.sale!.net.low % 500).toBe(0);
      expect(owner.sale!.net.high % 500).toBe(0);
      expect(owner.costs?.hours).toBeGreaterThan(0);
      expect(owner.costs?.low.cost).toBeGreaterThan(0);
      const rows = await prisma.requestSizeEstimate.findMany({ where: { requestId: req.requestId } });
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ requestVersion: 1, mappingVersion: ESTIMATE_MAPPING_VERSION, status: 'PARTIAL' });
      expect(rows[0].cabinets).toBe(owner.volume.cabinets);
    });

    it('angajatul supravegheat (fara costuri): acelasi interval, nicio cheie de cost (nici orele firmei)', async () => {
      const m = await estimate(req.slotId, f.users.EMPLOYEE_MANAGED);
      expect(m.sale).toEqual(owner.sale);
      expect(m.costs).toBeUndefined();
      expect(costKeys(m)).toEqual([]);
      expect(await prisma.requestSizeEstimate.count({ where: { requestId: req.requestId } })).toBe(1);
    });

    it('D-OR-33: bucataria propusa apare in import cu originea si semnul „propunere”; importul neschimbat cade in interval', async () => {
      const pr = await http('POST', `/claims/${req.slotId}/import-preview`, f.users.OWNER);
      expect(pr.status).toBe(201);
      const p = pr.json as ImportPreviewDto;
      expect(p.pieces.map((x) => [x.kind, x.origin, x.status])).toEqual([['KITCHEN', 'kitchenAnswers', 'NEW']]);
      expect(p.pieces[0].cabinets.every((c) => c.semne.includes('proposal') && !c.semne.includes('kitchenPlan'))).toBe(true);
      expect(p.pieces[0].cabinets.length).toBe(owner.volume.cabinets);

      const r = await http('POST', `/claims/${req.slotId}/import`, f.users.OWNER, { keys: p.pieces.map((x) => x.key), fingerprints: Object.fromEntries(p.pieces.map((x) => [x.key, x.fingerprint])) }, { 'idempotency-key': randomUUID() });
      expect([r.status, r.text.slice(0, 300)]).toEqual([201, r.text.slice(0, 300)]);
      const projectId = (r.json as QuotingImportResultDto).projectId;
      const project = await prisma.quotingProject.findUniqueOrThrow({ where: { id: projectId } });
      expect((project.draft as { camere: { nume?: string }[] }).camere.map((c) => c.nume)).toEqual(['Bucătărie']);

      const calc = await http('POST', `/projects/${projectId}/calculate`, f.users.OWNER, {});
      expect(calc.status).toBe(201);
      const net = salesOfferView((calc.json as { totals: Record<string, unknown> }).totals).totals.net;
      expect(net).toBeGreaterThanOrEqual(owner.sale!.net.low);
      expect(net).toBeLessThanOrEqual(owner.sale!.net.high);

      // starea sursei: adaugata, nu „s-a schimbat in cerere”
      const src = await http('GET', `/projects/${projectId}/request-sources`, f.users.OWNER);
      expect((src.json as QuotingRequestSourcesDto).sources.map((s) => s.status)).toEqual(['ADDED']);
      // clientul schimba latura → propunerea se schimba → CHANGED
      await prisma.requestRoom.update({ where: { id: req.rooms[0].id }, data: { answers: KITCHEN_ANSWERS(4.2) as never } });
      const src2 = await http('GET', `/projects/${projectId}/request-sources`, f.users.OWNER);
      expect((src2.json as QuotingRequestSourcesDto).sources.map((s) => s.status)).toEqual(['CHANGED']);
    });
  });

  it('cererea fara nimic acoperit: volumul FAILED, fara interval, fara eroare', async () => {
    const f = await firm(true, true);
    const req = await claimed(f, [{ roomType: 'KITCHEN', flowVersion: 5, answers: { layout: 'STRAIGHT' } }]);
    const e = await estimate(req.slotId, f.users.OWNER);
    expect(e.volume.status).toBe('FAILED');
    expect(e.volume.rooms).toEqual([expect.objectContaining({ covered: false, reason: 'NO_MEASURES' })]);
    expect(e.sale).toBeNull();
    expect(e.costs).toBeUndefined();
  });

  it('motorul respinge propunerea pe catalogul firmei: 200 cu volumul, fara interval, nememorat', async () => {
    const f = await firm(true, true);
    const req = await claimed(f, [kitchen(3)]);
    const engine = app.get(QuotingEngineService);
    const original = engine.price.bind(engine);
    const spy = jest.spyOn(engine, 'price').mockImplementation((draft, eng, ...rest) =>
      eng === referenceEngine() ? original(draft, eng, ...rest) : Promise.reject(engineHttpError(new PricingInputError('NO_SHEET_MATERIAL', 'fara placa'))),
    );
    try {
      const e = await estimate(req.slotId, f.users.OWNER);
      expect(e).toMatchObject({ sale: null, rangeUnavailable: true });
      expect(e.volume.cabinets).toBeGreaterThan(0);
      expect(e.costs).toBeUndefined();
    } finally {
      spy.mockRestore();
    }
    // nememorat: dupa ce motorul merge, intervalul apare
    const ok = await estimate(req.slotId, f.users.OWNER);
    expect(ok.rangeUnavailable).toBe(false);
    expect(ok.sale!.net.low).toBeGreaterThan(0);
  });

  it('piscina ocupata (503) si erorile de program (500) nu se ascund ca „interval indisponibil”; nimic memorat', async () => {
    const f = await firm(true, true);
    const req = await claimed(f, [kitchen(3)]);
    const engine = app.get(QuotingEngineService);
    const original = engine.price.bind(engine);
    const failWith = (err: Error) =>
      jest.spyOn(engine, 'price').mockImplementation((draft, eng, ...rest) => (eng === referenceEngine() ? original(draft, eng, ...rest) : Promise.reject(err)));
    let spy = failWith(new ServiceUnavailableException({ code: 'QUOTING_ENGINE_BUSY', message: 'busy' }));
    try {
      const r = await http('GET', `/claims/${req.slotId}/estimate`, f.users.OWNER);
      expect(r.status).toBe(503);
      expect(r.json).toMatchObject({ error: { code: 'QUOTING_ENGINE_BUSY' } });
    } finally {
      spy.mockRestore();
    }
    spy = failWith(new TypeError('bug'));
    try {
      expect((await http('GET', `/claims/${req.slotId}/estimate`, f.users.OWNER)).status).toBe(500);
    } finally {
      spy.mockRestore();
    }
    const ok = await estimate(req.slotId, f.users.OWNER);
    expect(ok.rangeUnavailable).toBe(false);
    expect(ok.sale!.net.low).toBeGreaterThan(0);
  });

  it('motorul de referinta: 503 → nimic scris; respingerea propunerii → volumul scris fara ore', async () => {
    const f = await firm(true, true);
    const engine = app.get(QuotingEngineService);
    const original = engine.price.bind(engine);
    const onReference = (err: unknown) =>
      jest.spyOn(engine, 'price').mockImplementation((draft, eng, ...rest) => (eng === referenceEngine() ? Promise.reject(err) : original(draft, eng, ...rest)));
    const busy = await claimed(f, [kitchen(3)]);
    let spy = onReference(new ServiceUnavailableException({ code: 'QUOTING_ENGINE_BUSY', message: 'busy' }));
    try {
      expect((await http('GET', `/claims/${busy.slotId}/estimate`, f.users.OWNER)).status).toBe(503);
      expect(await prisma.requestSizeEstimate.count({ where: { requestId: busy.requestId } })).toBe(0);
    } finally {
      spy.mockRestore();
    }
    const rejected = await claimed(f, [kitchen(3)]);
    spy = onReference(engineHttpError(new PricingInputError('NO_SHEET_MATERIAL', 'fara placa')));
    try {
      const e = await estimate(rejected.slotId, f.users.OWNER);
      expect(e.volume.referenceHours).toBeNull();
      expect(e.volume.cabinets).toBeGreaterThan(0);
      expect(await prisma.requestSizeEstimate.count({ where: { requestId: rejected.requestId } })).toBe(1);
    } finally {
      spy.mockRestore();
    }
  });

  it('firma fara unealta (Silver): 403', async () => {
    const f = await firm(false);
    const req = await claimed(f, [kitchen(3)]);
    expect((await http('GET', `/claims/${req.slotId}/estimate`, f.users.OWNER)).status).toBe(403);
  });

  it('locul altei firme si locul eliberat: 403 QUOTING_REQUEST_NOT_CLAIMED, nimic scris', async () => {
    const a = await firm();
    const b = await firm();
    const other = await claimed(b, [kitchen(3)]);
    const r = await http('GET', `/claims/${other.slotId}/estimate`, a.users.OWNER);
    expect(r.status).toBe(403);
    expect(r.json).toMatchObject({ error: { code: 'QUOTING_REQUEST_NOT_CLAIMED' } });
    const gone = await claimed(a, [kitchen(3)], 'WITHDRAWN');
    const g = await http('GET', `/claims/${gone.slotId}/estimate`, a.users.OWNER);
    expect(g.json).toMatchObject({ error: { code: 'QUOTING_REQUEST_NOT_CLAIMED' } });
    expect(await prisma.requestSizeEstimate.count({ where: { requestId: { in: [other.requestId, gone.requestId] } } })).toBe(0);
  });

  it('raportul din Admin pe cereri de proba: volumul langa scorul de azi, randurile scrise; a doua citire nu recalculeaza', async () => {
    // publicate „in viitor” ca sa fie primele in esantion
    const at = (h: number) => new Date(Date.now() + 365 * DAY + h * 3_600_000);
    const small = await request([kitchen(3)], at(3));
    const mid = await request([kitchen(3.9)], at(2));
    const none = await request([{ roomType: 'KITCHEN', flowVersion: 5, answers: { layout: 'STRAIGHT' } }], at(1));
    const unpublished = await request([kitchen(12)], null);

    const r1 = await estimates.report();
    const ids = [small.requestId, mid.requestId, none.requestId];
    expect(r1.rows.slice(0, 3).map((r) => r.requestId)).toEqual(ids);
    expect(r1.rows.some((r) => r.requestId === unpublished.requestId)).toBe(false);
    const [a, b, c] = r1.rows.slice(0, 3);
    expect(a.volume!.status).toBe('OK');
    expect(b.volume!.cabinets).toBeGreaterThan(a.volume!.cabinets);
    expect(b.volume!.referenceHours!).toBeGreaterThan(a.volume!.referenceHours!);
    expect(c.volume!.status).toBe('FAILED');
    expect(a.roomTypes).toEqual(['KITCHEN']);
    expect(r1.bySize.map((s) => s.size)).toEqual(['SMALL', 'MEDIUM', 'LARGE']);
    expect(await prisma.requestSizeEstimate.count({ where: { requestId: { in: ids } } })).toBe(3);

    const before = await prisma.requestSizeEstimate.findMany({ where: { requestId: { in: ids } }, orderBy: { requestId: 'asc' } });
    const r2 = await estimates.report();
    expect(r2.rows.slice(0, 3).map((r) => r.volume)).toEqual(r1.rows.slice(0, 3).map((r) => r.volume));
    const after = await prisma.requestSizeEstimate.findMany({ where: { requestId: { in: ids } }, orderBy: { requestId: 'asc' } });
    expect(after.map((x) => x.computedAt.getTime())).toEqual(before.map((x) => x.computedAt.getTime()));
  });
});
