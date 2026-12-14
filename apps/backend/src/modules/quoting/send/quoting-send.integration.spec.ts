import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import type { ImportPreviewDto, PieceConfig3d, QuoteDto, QuotingImportResultDto, QuotingSendOptionsDto } from '@marketplace/shared';
import type { CompanyMemberRole, RoomType } from '@prisma/client';
import { SettingsService } from '../../../common/settings/settings.service';
import { AllExceptionsFilter } from '../../../common/filters/all-exceptions.filter';
import { CompanyApprovedGuard } from '../../../common/guards/company-approved.guard';
import { CompanyPermissionGuard } from '../../../common/guards/company-permission.guard';
import { IdempotencyInterceptor } from '../../../common/idempotency/idempotency.interceptor';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import { StorageService } from '../../../infra/storage/storage.service';
import { testDatabaseUrl } from '../../../test/db-guard';
import { GOLDEN_TODAY, syntheticExports } from '../../../test/quoting-fixtures';
import { AuditInterceptor } from '../../audit/audit.interceptor';
import { AuditService } from '../../audit/audit.service';
import { EntitlementsService } from '../../entitlements/entitlements.service';
import { QuotesService } from '../../quotes/quotes.service';
import { QuoteSceneService } from '../../quotes/quote-scene.controller';
import { QUOTE_DTO_INCLUDE } from '../../quotes/quote-dto.mapper';
import { CatalogImportService } from '../../supplier-catalog/catalog-import.service';
import { UploadsService } from '../../uploads/uploads.service';
import { CatalogResolverService } from '../catalog-resolver.service';
import { QuotingDocumentsService } from '../documents/quoting-documents.service';
import { importOfertareRapida } from '../ofertare-rapida-import';
import { QuotingAccessGuard } from '../quoting-access.guard';
import { QuotingCatalogService } from '../quoting-catalog.service';
import { QuotingImportController } from '../quoting-import.controller';
import { QuotingImportService } from '../quoting-import.service';
import { QuotingProjectsService } from '../quoting-projects.service';
import { QuotingController } from '../quoting.controller';
import { QuotingSendController } from './quoting-send.controller';
import { QuotingSendService } from './quoting-send.service';
import { QuotingEngineService } from '../engine/quoting-engine.service';
import { testEngineService } from '../../../test/engine-inline';

// OR-6 pe PostgreSQL real, prin HTTP (garzile reale; membrul vine dintr-un antet de test, ca in celelalte teste OR-4/5a).
// Firma preia o cerere (date inventate), importa piesele, ingheata si trimite prin QuotesService (real, cu UploadsService
// real si storage fals); Chrome nu porneste sub jest, deci randarea e falsa si pastreaza pagina detaliului pentru verificari.
// Fiecare cale: create → reluare cu aceeasi cheie → aceeasi versiune → „asteapta clientul” → revise ×2 → extra; reoffer pe
// oferta expirata; EMPLOYEE_MANAGED, doar citire si campurile needitabile refuzate, cu motivul.
jest.setTimeout(300_000);

const url = testDatabaseUrl();
const DAY = 86_400_000;
const CANARY_PHONE = '0799 111 222';
const CANARY_EMAIL = 'firma@canary.example.test';

const WARDROBE: PieceConfig3d = {
  widthM: 2.4, heightM: 2.4, depthM: 0.6, finish: 'STEJAR', frontStyle: 'HANDLE',
  columns: [
    { zones: [{ type: 'OPEN', fill: 'HANGING' }, { type: 'DRAWERS', count: 2, heightM: 0.4 }] },
    { zones: [{ type: 'DOOR', fill: 'SHELVES', count: 5 }] },
  ],
} as PieceConfig3d;

(url ? describe : describe.skip)('Ofertare Rapida (OR-6) trimiterea la client, prin HTTP', () => {
  const prisma = new PrismaService(url ? { datasources: { db: { url } } } : undefined);
  let app: INestApplication;
  let base = '';
  const companies: string[] = [];
  const users: string[] = [];
  const plans: string[] = [];
  const requests: string[] = [];
  const tag = randomUUID().slice(0, 8);
  const baza = syntheticExports().find((e) => e.variant === 'baza')!;
  const pages: string[] = [];
  const stored = new Map<string, Buffer>();
  const outbox: { event: string; payload: unknown }[] = [];
  let quotes: QuotesService;

  // chei de cost / adaos / manopera / suruburi (pretul de vanzare e permis: el pleaca la client)
  const COST_KEY = /^(cost.*|costuri|listPrice|priceOverride|variantPriceOverrides|priceSnapshot|snapshot|labour.*|tarif.*|vanzareBrut|mat|fer|man|materiale|feronerie|manopera|adaos.*|markup.*|sections|rates|ore|hours|minute.*|rezultate|totaluri|result|data)$/;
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
  async function plan() {
    const p = await prisma.subscriptionPlan.create({
      data: { code: `OR6_${tag}_${plans.length}`.toUpperCase(), priceRon: 1, includedCredits: 0, marketplaceGatingDelayMin: 0, isActive: false, features: { create: [{ featureKey: 'QUOTING_TOOL', enabled: true, limitValue: null }] } },
    });
    plans.push(p.id);
    return p.id;
  }
  async function firm(isVatPayer = false) {
    const c = await prisma.company.create({
      data: { isVatPayer, name: `Firma de probă OR-6 ${tag}`, cui: `RO${randomUUID().slice(0, 8)}`, regComNumber: 'J00/1/2026', addressText: 'Str. Exemplu 1', county: 'Județ', city: 'Oraș', lat: 44.4, lng: 26.1, status: 'APPROVED' },
    });
    companies.push(c.id);
    const ids: Record<CompanyMemberRole, string> = { OWNER: '', MANAGER: '', EMPLOYEE_TRUSTED: '', EMPLOYEE_MANAGED: '' };
    for (const role of Object.keys(ids) as CompanyMemberRole[]) {
      ids[role] = await user();
      await prisma.companyMember.create({ data: { companyId: c.id, userId: ids[role], role } });
    }
    await importOfertareRapida(prisma, { companyId: c.id, data: baza.data, dryRun: false, today: GOLDEN_TODAY });
    // contactele firmei (antetul documentelor, e-mailul de facturare): nu au voie sa ajunga in detaliu sau in descriere
    const rules = await prisma.companyPricingRules.findUniqueOrThrow({ where: { companyId: c.id } });
    const document = { ...(rules.document as Record<string, unknown>), header: { phone: CANARY_PHONE, email: CANARY_EMAIL, address: 'Str. Exemplu 1' } };
    await prisma.companyPricingRules.update({ where: { companyId: c.id }, data: { document: document as never } });
    await prisma.company.update({ where: { id: c.id }, data: { billingEmail: CANARY_EMAIL } });
    const sub = await prisma.subscription.create({ data: { companyId: c.id, planId: await plan(), status: 'ACTIVE', expiresAt: new Date(Date.now() + DAY) } });
    return { companyId: c.id, users: ids, subscriptionId: sub.id };
  }
  type Firm = Awaited<ReturnType<typeof firm>>;

  async function claimedRequest(f: Firm, rooms: { roomType: RoomType; answers: Record<string, unknown> }[]) {
    const client = await user('CLIENT');
    const request = await prisma.request.create({ data: { clientUserId: client, status: 'CLAIMED_PARTIAL', title: 'Cerere de probă', includesPaidDesign: false, hasOwnProject: false } });
    requests.push(request.id);
    const created = [];
    for (const r of rooms) created.push(await prisma.requestRoom.create({ data: { requestId: request.id, roomType: r.roomType, lengthM: 1, widthM: 1, heightM: 1, answers: r.answers as never } }));
    await prisma.requestVersion.create({ data: { requestId: request.id, version: 1, snapshot: {} } });
    const slot = await prisma.claimSlot.create({
      data: { requestId: request.id, companyId: f.companyId, claimedByUserId: f.users.OWNER, status: 'ACTIVE', projectSizeSnapshot: 'SMALL', projectScoreSnapshot: 1, claimCostCreditsSnapshot: 1, slaDeadlineAt: new Date(Date.now() + 5 * DAY) },
    });
    return { requestId: request.id, slotId: slot.id, rooms: created, client };
  }

  const http = async (method: string, path: string, who: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(`${base}/quoting${path}`, { method, headers: { 'content-type': 'application/json', 'x-test-user': who, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, text, json: text ? (JSON.parse(text) as unknown) : null };
  };
  const ok = <T>(r: { status: number; text: string; json: unknown }, status: number) => {
    expect([r.status, r.text.slice(0, 400)]).toEqual([status, r.text.slice(0, 400)]);
    return r.json as T;
  };

  // cererea preluata → proiectul cu piesele importate (legate de camerele cererii) → versiunea 1 inghetata
  async function projectFor(f: Firm, req: Awaited<ReturnType<typeof claimedRequest>>) {
    const p = ok<ImportPreviewDto>(await http('POST', `/claims/${req.slotId}/import-preview`, f.users.OWNER), 201);
    const keys = p.pieces.filter((x) => !x.problem).map((x) => x.key);
    const r = ok<QuotingImportResultDto>(
      await http('POST', `/claims/${req.slotId}/import`, f.users.OWNER, { keys, fingerprints: Object.fromEntries(p.pieces.map((x) => [x.key, x.fingerprint])) }, { 'idempotency-key': randomUUID() }),
      201,
    );
    return r.projectId;
  }
  const freeze = async (f: Firm, projectId: string) => ok<{ versionNo: number }>(await http('POST', `/projects/${projectId}/versions`, f.users.OWNER, {}, { 'idempotency-key': randomUUID() }), 201).versionNo;
  const options = async (f: Firm, projectId: string, v: number, who = f.users.OWNER) => ok<QuotingSendOptionsDto>(await http('GET', `/projects/${projectId}/versions/${v}/send-options`, who), 200);
  const bodyFrom = (o: QuotingSendOptionsDto, over: Record<string, unknown> = {}) => ({
    path: o.path,
    vatMode: o.defaults.vatMode,
    currency: 'RON',
    deliveryTermValue: o.defaults.deliveryTermValue ?? 20,
    deliveryTermUnit: 'WORKING_DAYS',
    warrantyMonths: o.defaults.warrantyMonths ?? 24,
    description: o.defaults.description,
    withRoomPrices: o.roomSplit.available,
    imageIds: o.images.slice(0, 2).map((i) => i.id),
    ...over,
  });
  const send = (f: Firm, projectId: string, v: number, body: unknown, key: string = randomUUID(), who = f.users.OWNER) =>
    http('POST', `/projects/${projectId}/versions/${v}/send`, who, body, { 'idempotency-key': key });

  beforeAll(async () => {
    const storage = {
      putObject: jest.fn(async (key: string, bytes: Buffer) => void stored.set(key, bytes)),
      deleteObject: jest.fn(async (key: string) => void stored.delete(key)),
      getPresignedDownloadUrl: jest.fn(async () => 'http://storage.example.test/obiect'),
      headObject: jest.fn(async () => null),
    };
    const uploads = new UploadsService(prisma, storage as never, { add: jest.fn() } as never);
    quotes = new QuotesService(
      prisma,
      new SettingsService(prisma),
      { record: jest.fn(async (_tx: unknown, _key: string, event: string, payload: unknown) => void outbox.push({ event, payload })) } as never,
      { addWorkingDays: (d: Date, n: number) => new Date(d.getTime() + n * DAY) } as never,
      uploads,
      {} as never,
      ...([0, 1, 2, 3, 4, 5].map(() => ({ add: jest.fn(), remove: jest.fn(), getJob: jest.fn(async () => null) })) as never as [never, never, never, never, never, never]),
      { encrypt: (s: string | null) => s, decrypt: (s: string | null) => s } as never,
    );
    const documents = {
      renderPdf: jest.fn(async (html: string) => {
        pages.push(html);
        return Buffer.from('%PDF-1.4 proba');
      }),
      renderPng: jest.fn(async () => Buffer.from('png de proba')),
    };
    const moduleRef = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 10_000 }])],
      controllers: [QuotingController, QuotingImportController, QuotingSendController],
      providers: [
        { provide: PrismaService, useValue: prisma },
        { provide: AuditService, useValue: { log: jest.fn(), record: jest.fn() } },
        { provide: QuotesService, useValue: quotes },
        { provide: StorageService, useValue: storage },
        { provide: QuotingDocumentsService, useValue: documents },
        { provide: SettingsService, useValue: new SettingsService(prisma) },
        EntitlementsService,
        CatalogResolverService,
        QuotingCatalogService,
        QuotingProjectsService,
        // PR-1: piscina de calcul (configuratia implicita), oprita la app.close()
        { provide: QuotingEngineService, useFactory: testEngineService },
        QuotingImportService,
        QuotingSendService,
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
  });

  afterAll(async () => {
    await app?.close();
    await prisma.quote.deleteMany({ where: { requestId: { in: requests } } });
    await prisma.attachment.deleteMany({ where: { entityType: 'QUOTE_VERSION', storageKey: { in: [...stored.keys()] } } });
    await prisma.request.deleteMany({ where: { id: { in: requests } } });
    await prisma.company.deleteMany({ where: { id: { in: companies } } });
    await prisma.idempotencyKey.deleteMany({ where: { userId: { in: users } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.subscriptionPlanFeature.deleteMany({ where: { planId: { in: plans } } });
    await prisma.subscriptionPlan.deleteMany({ where: { id: { in: plans } } });
    await prisma.$disconnect();
  });

  describe('o oferta de la create la extra', () => {
    let f: Firm;
    let req: Awaited<ReturnType<typeof claimedRequest>>;
    let projectId = '';
    let quoteId = '';
    let firstKey = '';
    let firstBody: Record<string, unknown> = {};

    beforeAll(async () => {
      f = await firm(false);
      req = await claimedRequest(f, [{ roomType: 'PIECE_WARDROBE' as RoomType, answers: { config3d: WARDROBE, material: 'PAL' } }]);
      projectId = await projectFor(f, req);
      // revizie OR-7a: un telefon in numele camerei (titlul cadrului 3D, numele fisierului, scena clientului) trebuie mascat
      const project = await prisma.quotingProject.findUniqueOrThrow({ where: { id: projectId } });
      const draft = project.draft as { camere: { nume?: string }[] };
      draft.camere[0].nume = `${draft.camere[0].nume ?? 'Cameră'} ${CANARY_PHONE}`;
      await prisma.quotingProject.update({ where: { id: projectId }, data: { draft: draft as never } });
    });

    it('send-options: calea create, pretul = netul versiunii (firma neplatitoare), camerele, desenele, fara costuri', async () => {
      const v = await freeze(f, projectId);
      const o = await options(f, projectId, v);
      const version = await prisma.quotingProjectVersion.findUniqueOrThrow({ where: { projectId_versionNo: { projectId, versionNo: v } } });
      expect(o).toMatchObject({ path: 'create', reason: null, quote: null, requiresDesignFee: false, maxImages: 4 });
      expect(o.defaults.vatMode).toBe('NOT_VAT_PAYER');
      const nv = o.prices.find((p) => p.vatMode === 'NOT_VAT_PAYER')!;
      expect(nv).toMatchObject({ allowed: true, priceRon: Number(version.netTotal) });
      expect(o.prices.find((p) => p.vatMode === 'VAT_INCLUDED')).toMatchObject({ allowed: false, reason: 'NOT_VAT_PAYER' });
      expect(o.roomSplit).toMatchObject({ available: true, rooms: [{ requestRoomId: req.rooms[0].id, price: Number(version.netTotal) }] });
      expect(o.images.length).toBeGreaterThan(0);
      expect(o.images[0]).toMatchObject({ kind: 'front_2d', id: expect.stringMatching(/^front_2d:/) });
      expect(o.defaults.description).toMatch(/coloane/);
      expect(o.defaults.description).not.toMatch(/urub/i);
      expect(costKeys(o)).toEqual([]);
    });

    it('angajatul supravegheat: motivul MANAGED_EMPLOYEE; trimiterea refuzata', async () => {
      const o = await options(f, projectId, 1, f.users.EMPLOYEE_MANAGED);
      expect([o.path, o.reason]).toEqual([null, 'MANAGED_EMPLOYEE']);
      const ok0 = await options(f, projectId, 1);
      const r = await send(f, projectId, 1, bodyFrom(ok0), randomUUID(), f.users.EMPLOYEE_MANAGED);
      expect(r.status).toBe(409);
      expect(r.json).toMatchObject({ error: { code: 'QUOTING_SEND_NOT_ALLOWED', details: { reason: 'MANAGED_EMPLOYEE' } } });
      expect(await prisma.quote.count({ where: { requestId: req.requestId } })).toBe(0);
    });

    it('rolul fara dreptul de a completa pretul: FIELDS_NOT_EDITABLE (optiuni si trimitere)', async () => {
      await prisma.companyOfferFieldPermission.create({ data: { companyId: f.companyId, role: 'EMPLOYEE_TRUSTED', fieldKey: 'DESCRIPTION', canEdit: true } });
      try {
        const o = await options(f, projectId, 1, f.users.EMPLOYEE_TRUSTED);
        expect([o.path, o.reason]).toEqual([null, 'FIELDS_NOT_EDITABLE']);
        const r = await send(f, projectId, 1, bodyFrom(await options(f, projectId, 1)), randomUUID(), f.users.EMPLOYEE_TRUSTED);
        expect(r.json).toMatchObject({ error: { code: 'QUOTING_SEND_NOT_ALLOWED', details: { reason: 'FIELDS_NOT_EDITABLE' } } });
      } finally {
        await prisma.companyOfferFieldPermission.deleteMany({ where: { companyId: f.companyId } });
      }
    });

    it('managerul fara termen (matricea firmei): FIELDS_NOT_EDITABLE pe ecran; trimiterea refuzata inainte de randare', async () => {
      for (const fieldKey of ['PRICE', 'DESCRIPTION', 'WARRANTY', 'DELIVERY_DATE'] as const) await prisma.companyOfferFieldPermission.create({ data: { companyId: f.companyId, role: 'MANAGER', fieldKey, canEdit: true } });
      try {
        const o = await options(f, projectId, 1, f.users.MANAGER);
        expect([o.path, o.reason]).toEqual([null, 'FIELDS_NOT_EDITABLE']);
        const before = pages.length;
        const r = await send(f, projectId, 1, bodyFrom(await options(f, projectId, 1)), randomUUID(), f.users.MANAGER);
        expect(r.json).toMatchObject({ error: { code: 'QUOTING_SEND_NOT_ALLOWED', details: { reason: 'FIELDS_NOT_EDITABLE' } } });
        expect(pages.length).toBe(before);
        expect(await prisma.quote.count({ where: { requestId: req.requestId } })).toBe(0);
      } finally {
        await prisma.companyOfferFieldPermission.deleteMany({ where: { companyId: f.companyId } });
      }
    });

    it('QuotesService refuza dupa urcarea fisierelor: randurile si obiectele urcate se sterg', async () => {
      const o = await options(f, projectId, 1);
      const keysBefore = new Set(stored.keys());
      const pagesBefore = pages.length;
      const spy = jest.spyOn(quotes, 'createQuote').mockRejectedValueOnce(new Error('refuz de proba'));
      try {
        const r = await send(f, projectId, 1, bodyFrom(o));
        expect(r.status).toBe(500);
      } finally {
        spy.mockRestore();
      }
      expect(pages.length).toBe(pagesBefore + 1);
      expect(await prisma.attachment.count({ where: { entityType: 'QUOTE_VERSION', entityId: req.slotId } })).toBe(0);
      expect([...stored.keys()].filter((k) => !keysBefore.has(k))).toEqual([]);
      expect(await prisma.quote.count({ where: { requestId: req.requestId } })).toBe(0);
    });

    it('create: oferta pe locul de preluare, pretul versiunii, camerele, PDF-ul + desenele; legatura si proiectul SENT', async () => {
      const o = await options(f, projectId, 1);
      firstKey = randomUUID();
      firstBody = bodyFrom(o);
      const before = pages.length;
      const dto = ok<QuoteDto>(await send(f, projectId, 1, firstBody, firstKey), 201);
      quoteId = dto.id;
      const version = await prisma.quotingProjectVersion.findUniqueOrThrow({ where: { projectId_versionNo: { projectId, versionNo: 1 } } });
      const qv = await prisma.quoteVersion.findFirstOrThrow({ where: { quoteId }, include: { roomPrices: true } });
      expect(Number(qv.price)).toBe(Number(version.netTotal));
      expect(qv.vatMode).toBe('NOT_VAT_PAYER');
      expect(qv.roomPrices.map((r) => Number(r.price)).reduce((a, b) => a + b, 0)).toBeCloseTo(Number(version.netTotal), 2);
      const atts = await prisma.attachment.findMany({ where: { entityType: 'QUOTE_VERSION', entityId: qv.id }, orderBy: { createdAt: 'asc' } });
      expect(atts.map((a) => a.mimeType)).toEqual(['application/pdf', ...(firstBody.imageIds as string[]).map(() => 'image/png')]);
      expect(atts.every((a) => a.status === 'SAFE')).toBe(true);
      expect(await prisma.attachment.count({ where: { entityType: 'QUOTE_VERSION', entityId: req.slotId } })).toBe(0);
      expect(await prisma.quotingProjectSend.findUnique({ where: { projectVersionId: version.id } })).toMatchObject({ quoteId, quoteVersionId: qv.id, sentByUserId: f.users.OWNER });
      expect((await prisma.quotingProject.findUniqueOrThrow({ where: { id: projectId } })).status).toBe('SENT');
      expect((await prisma.claimSlot.findUniqueOrThrow({ where: { id: req.slotId } })).status).toBe('OFFER_SENT');
      expect(outbox.some((e) => e.event === 'quote.created' && (e.payload as { quoteId: string }).quoteId === quoteId)).toBe(true);
      // pagina detaliului: blocul firmei, zonele; fara telefon / e-mail, fara suruburi
      const page = pages.slice(before).join('').split('</style>')[1];
      expect(page).toContain('Detaliu ofertă');
      expect(page).toContain('J00/1/2026');
      expect(page).toMatch(/coloane/);
      expect(page).not.toMatch(/Tel\.|@|urub/i);
      expect(page).not.toContain(CANARY_PHONE);
      expect(page).not.toContain('canary');
      expect(qv.description).not.toContain(CANARY_PHONE);
      expect(qv.description).not.toContain('canary');
    });

    it('OR-7a: inghetarea scrie locurile si aspectul; clientul cererii vede 3D-ul variantei (has3d), altcineva nu', async () => {
      const version = await prisma.quotingProjectVersion.findUniqueOrThrow({ where: { projectId_versionNo: { projectId, versionNo: 1 } } });
      const data = version.data as { corpuri: { amplasare?: unknown[] }[]; camere: { pereti?: unknown[] }[] };
      expect(data.corpuri.length).toBeGreaterThan(0);
      expect(data.corpuri.every((c) => Array.isArray(c.amplasare) && c.amplasare.length > 0)).toBe(true);
      expect((version.priceSnapshot as { visuals?: Record<string, unknown> }).visuals).toEqual(expect.any(Object));
      // ciorna proiectului ramane fara locuri (inghetarea nu scrie in ciorna)
      const project = await prisma.quotingProject.findUniqueOrThrow({ where: { id: projectId } });
      expect(JSON.stringify(project.draft)).not.toContain('amplasare');
      const qv = await prisma.quoteVersion.findFirstOrThrow({ where: { quoteId } });
      const scenes = new QuoteSceneService(prisma as never);
      const dto = await scenes.sceneForClient(req.client, quoteId, qv.id);
      expect(dto.rooms.length).toBeGreaterThan(0);
      expect(dto.rooms[0].panels.length).toBeGreaterThan(10);
      const json = JSON.stringify(dto);
      expect(json).not.toContain(CANARY_PHONE);
      expect(json).not.toMatch(/"(materialId|cost|pret|price|sursa)"/);
      await expect(scenes.sceneForClient(f.users.OWNER, quoteId, qv.id)).rejects.toBeInstanceOf(NotFoundException);
      // cadrul 3D din send-options: eticheta si previzualizarea fara telefon
      const o = await options(f, projectId, 1);
      const view = o.images.find((i) => i.id.startsWith('view_3d:'));
      expect(view).toBeDefined();
      expect(JSON.stringify(view)).not.toContain(CANARY_PHONE);
      const full = await prisma.quote.findUniqueOrThrow({ where: { id: quoteId }, include: QUOTE_DTO_INCLUDE });
      expect(full.versions[0].quotingSend).not.toBeNull();
    });

    it('aceeasi cheie: aceeasi oferta, fara a doua varianta; aceeasi versiune cu alta cheie → VERSION_ALREADY_SENT', async () => {
      const again = ok<QuoteDto>(await send(f, projectId, 1, firstBody, firstKey), 201);
      expect(again.id).toBe(quoteId);
      expect(await prisma.quoteVersion.count({ where: { quoteId } })).toBe(1);
      const o = await options(f, projectId, 1);
      expect([o.path, o.reason]).toEqual([null, 'VERSION_ALREADY_SENT']);
      const r = await send(f, projectId, 1, firstBody);
      expect(r.json).toMatchObject({ error: { code: 'QUOTING_SEND_NOT_ALLOWED', details: { reason: 'VERSION_ALREADY_SENT' } } });
      expect(await prisma.quoteVersion.count({ where: { quoteId } })).toBe(1);
      // refuzul vine inainte de randare: nimic in cos
      expect(await prisma.attachment.count({ where: { entityType: 'QUOTE_VERSION', entityId: req.slotId } })).toBe(0);
    });

    it('oferta trimisa, fara cerere de modificare: WAITING_FOR_CLIENT (si „create” refuzat)', async () => {
      const v = await freeze(f, projectId);
      const o = await options(f, projectId, v);
      expect([o.path, o.reason, o.quote?.versionsUsed]).toEqual([null, 'WAITING_FOR_CLIENT', 1]);
      const r = await send(f, projectId, v, { ...firstBody, path: 'create' });
      expect(r.json).toMatchObject({ error: { code: 'QUOTING_SEND_NOT_ALLOWED', details: { reason: 'WAITING_FOR_CLIENT' } } });
    });

    it('revise: raspunde cererii de modificare (de doua ori), apoi extra dupa 3 versiuni', async () => {
      for (const n of [2, 3]) {
        const latest = await prisma.quoteVersion.findFirstOrThrow({ where: { quoteId }, orderBy: { version: 'desc' } });
        const change = await prisma.quoteChangeRequest.create({ data: { quoteVersionId: latest.id, clientUserId: req.client, requestedText: `Modificarea de probă ${n} sunati la 0711 222 333 sau client-proba@example.test` } });
        const v = n === 2 ? 2 : await freeze(f, projectId);
        const o = await options(f, projectId, v);
        // M2 / PL-2 (revizia PL-2): textul clientului ajunge la firma mascat
        expect([o.path, o.changeRequest?.id]).toEqual(['revise', change.id]);
        expect(o.changeRequest?.text).toContain(`Modificarea de probă ${n}`);
        expect(o.changeRequest?.text).not.toMatch(/0711 222 333|client-proba@example\.test/);
        // reluarea campurilor variantei precedente (garantia) e precompletata
        expect(o.defaults.warrantyMonths).toBe(24);
        ok<QuoteDto>(await send(f, projectId, v, bodyFrom(o)), 201);
        expect((await prisma.quoteChangeRequest.findUniqueOrThrow({ where: { id: change.id } })).status).toBe('FULFILLED');
        expect(await prisma.quoteVersion.count({ where: { quoteId } })).toBe(n);
      }
      const v4 = await freeze(f, projectId);
      const o = await options(f, projectId, v4);
      expect([o.path, o.quote?.versionsUsed]).toEqual(['extra', 3]);
      ok<QuoteDto>(await send(f, projectId, v4, bodyFrom(o)), 201);
      const extra = await prisma.quoteVersion.findFirstOrThrow({ where: { quoteId }, orderBy: { version: 'desc' } });
      expect([extra.version, extra.isExtra]).toEqual([4, true]);
    });

    it('calea vazuta pe ecran s-a schimbat intre timp → PATH_CHANGED, nimic scris', async () => {
      const v = await freeze(f, projectId);
      const o = await options(f, projectId, v);
      expect(o.path).toBe('extra');
      const r = await send(f, projectId, v, bodyFrom(o, { path: 'revise' }));
      expect(r.json).toMatchObject({ error: { code: 'QUOTING_SEND_NOT_ALLOWED', details: { reason: 'PATH_CHANGED', path: 'extra' } } });
      expect(await prisma.quoteVersion.count({ where: { quoteId } })).toBe(4);
    });

    it('regimul de TVA nepermis (VAT_INCLUDED la firma neplatitoare) → VAT_MODE', async () => {
      const v = await freeze(f, projectId);
      const o = await options(f, projectId, v);
      const r = await send(f, projectId, v, bodyFrom(o, { vatMode: 'VAT_INCLUDED' }));
      expect(r.json).toMatchObject({ error: { code: 'QUOTING_SEND_NOT_ALLOWED', details: { reason: 'VAT_MODE' } } });
    });
  });

  describe('reoffer si doar citire', () => {
    let f: Firm;
    let req: Awaited<ReturnType<typeof claimedRequest>>;
    let projectId = '';

    beforeAll(async () => {
      f = await firm(true);
      req = await claimedRequest(f, [{ roomType: 'PIECE_WARDROBE' as RoomType, answers: { config3d: WARDROBE, material: 'PAL' } }]);
      projectId = await projectFor(f, req);
    });

    it('firma platitoare: VAT_INCLUDED = totalul final cand cotele sunt egale (altfel RATE_DIFFERS); in EUR cu cursul versiunii', async () => {
      const v = await freeze(f, projectId);
      const o = await options(f, projectId, v);
      const version = await prisma.quotingProjectVersion.findUniqueOrThrow({ where: { projectId_versionNo: { projectId, versionNo: v } } });
      const inc = o.prices.find((p) => p.vatMode === 'VAT_INCLUDED')!;
      expect(o.prices.find((p) => p.vatMode === 'NOT_VAT_PAYER')).toMatchObject({ allowed: false, reason: 'VAT_PAYER' });
      if (o.vat.rulesRatePercent === o.vat.platformRatePercent) {
        expect(inc).toMatchObject({ allowed: true, priceRon: Number(version.finalTotal), priceEur: Math.round((Number(version.finalTotal) / Number(version.eurRonRate)) * 100) / 100 });
        const dto = ok<QuoteDto>(await send(f, projectId, v, bodyFrom(o, { vatMode: 'VAT_INCLUDED', currency: 'EUR', withRoomPrices: true })), 201);
        const qv = await prisma.quoteVersion.findFirstOrThrow({ where: { quoteId: dto.id }, include: { roomPrices: true } });
        expect([Number(qv.price), qv.currency, qv.vatMode]).toEqual([inc.priceEur, 'EUR', 'VAT_INCLUDED']);
        expect(qv.roomPrices.reduce((s, r) => s + Number(r.price), 0)).toBeCloseTo(inc.priceEur, 2);
      } else {
        expect(inc).toMatchObject({ allowed: false, reason: 'RATE_DIFFERS' });
        ok<QuoteDto>(await send(f, projectId, v, bodyFrom(o, { vatMode: 'VAT_INCLUDED' })), 409);
        // ca reofertarea de mai jos sa aiba o oferta: cota platformei = cota din reguli
        const vatRate = o.vat.rulesRatePercent;
        const before = await prisma.systemSetting.findUnique({ where: { key: 'vat_rate' } });
        await prisma.systemSetting.upsert({ where: { key: 'vat_rate' }, create: { key: 'vat_rate', value: vatRate as never }, update: { value: vatRate as never } });
        try {
          ok<QuoteDto>(await send(f, projectId, v, bodyFrom(await options(f, projectId, v), { vatMode: 'VAT_INCLUDED' })), 201);
        } finally {
          if (before) await prisma.systemSetting.update({ where: { key: 'vat_rate' }, data: { value: before.value as never } });
          else await prisma.systemSetting.delete({ where: { key: 'vat_rate' } });
        }
      }
    });

    it('oferta expirata: reoffer (o versiune noua, consuma un loc)', async () => {
      const quote = await prisma.quote.findFirstOrThrow({ where: { requestId: req.requestId } });
      await prisma.quote.update({ where: { id: quote.id }, data: { status: 'EXPIRED' } });
      const v = await freeze(f, projectId);
      const o = await options(f, projectId, v);
      expect([o.path, o.quote?.status]).toEqual(['reoffer', 'EXPIRED']);
      ok<QuoteDto>(await send(f, projectId, v, bodyFrom(o)), 201);
      const q = await prisma.quote.findUniqueOrThrow({ where: { id: quote.id }, include: { versions: true } });
      expect([q.status, q.versions.length, q.versions.some((x) => x.isExtra)]).toEqual(['SENT', 2, false]);
    });

    it('doar citire (abonament expirat): optiunile spun READ_ONLY_SUBSCRIPTION, trimiterea e refuzata de garda', async () => {
      const v = await freeze(f, projectId);
      const o = await options(f, projectId, v);
      await prisma.subscription.update({ where: { id: f.subscriptionId }, data: { status: 'EXPIRED', expiresAt: new Date(Date.now() - DAY) } });
      const ro = await options(f, projectId, v);
      expect([ro.path, ro.reason]).toEqual([null, 'READ_ONLY_SUBSCRIPTION']);
      const r = await send(f, projectId, v, bodyFrom(o, { path: 'create' }));
      expect(r.status).toBe(403);
      expect(r.json).toMatchObject({ error: { code: 'SUBSCRIPTION_INACTIVE', details: { readOnly: true } } });
    });
  });
});
