import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import { salesOfferView } from '@marketplace/pricing';
import {
  defaultPieceConfig, normalizePieceConfig, sourceFingerprint, studioRoomPlan,
  type ImportPreviewDto, type PieceConfig3d, type QuotingFromStudioResultDto, type QuotingImportResultDto, type QuotingRequestSourcesDto, type StudioOpening,
} from '@marketplace/shared';
import type { CompanyMemberRole, RoomType } from '@prisma/client';
import { SettingsService } from '../../common/settings/settings.service';
import { AllExceptionsFilter } from '../../common/filters/all-exceptions.filter';
import { CompanyApprovedGuard } from '../../common/guards/company-approved.guard';
import { CompanyPermissionGuard } from '../../common/guards/company-permission.guard';
import { IdempotencyInterceptor } from '../../common/idempotency/idempotency.interceptor';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { testDatabaseUrl } from '../../test/db-guard';
import { GOLDEN_TODAY, syntheticExports } from '../../test/quoting-fixtures';
import { AuditInterceptor } from '../audit/audit.interceptor';
import { AuditService } from '../audit/audit.service';
import { EntitlementsService } from '../entitlements/entitlements.service';
import { QuotesService } from '../quotes/quotes.service';
import { CatalogImportService } from '../supplier-catalog/catalog-import.service';
import { CatalogResolverService } from './catalog-resolver.service';
import { importOfertareRapida } from './ofertare-rapida-import';
import { QuotingAccessGuard } from './quoting-access.guard';
import { QuotingCatalogService } from './quoting-catalog.service';
import { QuotingImportController } from './quoting-import.controller';
import { QuotingImportService } from './quoting-import.service';
import { QuotingProjectsService } from './quoting-projects.service';
import { QuotingController } from './quoting.controller';
import { QuotingEngineService } from './engine/quoting-engine.service';
import { testEngineService } from '../../test/engine-inline';

// OR-5a pe PostgreSQL real, prin HTTP (garzile reale; membrul vine dintr-un antet de test, ca in celelalte teste OR-4):
//  - cererea de proba (date inventate): un dulap cu coloane diferite, un pat si o masa intra in oferta in doi pasi;
//  - pretul din pasul 1 = pretul proiectului creat (acelasi motor, aceleasi corpuri);
//  - al doilea import nu dubleaza; schimbarea clientului → CHANGED, 409 cu amprenta veche, actualizarea pastreaza id-urile;
//  - anularea lotului; doua importuri simultane → un singur proiect, fara corpuri dublate;
//  - firma fara unealta (Silver) → 403; locul altei firme / eliberat → 403; niciun cost in raspunsuri (D-OR-26).
jest.setTimeout(300_000);

const url = testDatabaseUrl();
const DAY = 86_400_000;

// dulapul din definitia sprintului (acelasi ca in testele de aur din shared)
const MIXED_WARDROBE: PieceConfig3d = {
  widthM: 2.4, heightM: 2.4, depthM: 0.6, finish: 'STEJAR', frontStyle: 'HANDLE',
  columns: [
    { zones: [{ type: 'OPEN', fill: 'HANGING' }, { type: 'DRAWERS', count: 2, heightM: 0.4 }] },
    { zones: [{ type: 'DOOR', fill: 'SHELVES', count: 5 }] },
    { widthM: 0.6, zones: [{ type: 'OPEN', fill: 'SHELVES', count: 3 }, { type: 'DRAWERS', count: 4, heightM: 0.7 }] },
  ],
} as PieceConfig3d;
const BED = defaultPieceConfig('BED');
const TABLE = defaultPieceConfig('TABLE');

(url ? describe : describe.skip)('Ofertare Rapida (OR-5a) importul pieselor din cerere, prin HTTP', () => {
  const prisma = new PrismaService(url ? { datasources: { db: { url } } } : undefined);
  let app: INestApplication;
  let base = '';
  const companies: string[] = [];
  const users: string[] = [];
  const plans: string[] = [];
  const requests: string[] = [];
  const tag = randomUUID().slice(0, 8);
  const baza = syntheticExports().find((e) => e.variant === 'baza')!;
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
        code: `OR5A_${tag}_${plans.length}`.toUpperCase(), priceRon: 1, includedCredits: 0, isActive: false,
        features: { create: [{ featureKey: 'QUOTING_TOOL', enabled: quotingTool, limitValue: null }] },
      },
    });
    plans.push(p.id);
    return p.id;
  }
  async function firm(quotingTool = true, managedSeeCosts = true) {
    const c = await prisma.company.create({
      data: { quotingManagedSeeCosts: managedSeeCosts, name: `Firma de probă OR-5a ${tag}`, cui: randomUUID(), regComNumber: 'test', addressText: 'test', county: 'test', city: 'test', lat: 44.4, lng: 26.1, status: 'APPROVED' },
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

  type RoomSeed = { roomType: RoomType; answers: Record<string, unknown> };
  async function claimedRequest(f: Firm, rooms: RoomSeed[], opts: { status?: 'ACTIVE' | 'WITHDRAWN'; withScene?: boolean; title?: string; sceneName?: string; studio?: (roomIds: string[]) => { scene: { name: string } } } = {}) {
    const client = await user('CLIENT');
    const request = await prisma.request.create({ data: { clientUserId: client, status: 'CLAIMED_PARTIAL', title: opts.title ?? 'Cerere de probă', includesPaidDesign: false, hasOwnProject: false } });
    requests.push(request.id);
    const created = [];
    for (const r of rooms) created.push(await prisma.requestRoom.create({ data: { requestId: request.id, roomType: r.roomType, lengthM: 1, widthM: 1, heightM: 1, answers: r.answers as never } }));
    await prisma.requestVersion.create({ data: { requestId: request.id, version: 1, snapshot: {} } });
    if (opts.withScene) {
      const scene = { id: 'scena-dormitor', name: opts.sceneName ?? 'Dormitor', room: { widthM: 4, depthM: 4, wallHeightM: 2.6, wallColor: 'VAR', floorColor: 'STEJAR' }, placements: [], openings: [] };
      await prisma.requestStudioScene.create({
        data: { requestId: request.id, name: opts.sceneName ?? 'Dormitor', data: { scene, pieces: {}, requestEntryIds: { p1: created[0].id, p2: created[1].id }, requestEntryIdKind: 'PERSISTED' } as never },
      });
    }
    if (opts.studio) {
      const data = opts.studio(created.map((r) => r.id));
      await prisma.requestStudioScene.create({ data: { requestId: request.id, name: data.scene.name, data: data as never } });
    }
    const slot = await prisma.claimSlot.create({
      data: {
        requestId: request.id, companyId: f.companyId, claimedByUserId: f.users.OWNER, status: opts.status ?? 'ACTIVE',
        projectSizeSnapshot: 'SMALL', projectScoreSnapshot: 1, claimCostCreditsSnapshot: 1, slaDeadlineAt: new Date(Date.now() + 5 * DAY),
      },
    });
    return { requestId: request.id, slotId: slot.id, rooms: created };
  }
  const piece = (roomType: RoomType, config3d: PieceConfig3d): RoomSeed => ({ roomType, answers: { config3d, material: 'PAL' } });
  const standardRooms = () => [piece('PIECE_WARDROBE', MIXED_WARDROBE), piece('PIECE_BED', BED), piece('PIECE_TABLE', TABLE)];

  const http = async (method: string, path: string, who: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(`${base}/quoting${path}`, {
      method,
      headers: { 'content-type': 'application/json', 'x-test-user': who, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, text, json: text ? (JSON.parse(text) as unknown) : null };
  };
  const preview = async (slotId: string, who: string) => {
    const r = await http('POST', `/claims/${slotId}/import-preview`, who);
    expect([r.status, r.text.slice(0, 300)]).toEqual([201, r.text.slice(0, 300)]);
    return r.json as ImportPreviewDto;
  };
  const doImport = (slotId: string, who: string, p: ImportPreviewDto, keys = p.pieces.filter((x) => !x.problem).map((x) => x.key), key = randomUUID()) =>
    http('POST', `/claims/${slotId}/import`, who, { keys, fingerprints: Object.fromEntries(p.pieces.map((x) => [x.key, x.fingerprint])) }, { 'idempotency-key': key });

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
      controllers: [QuotingController, QuotingImportController],
      providers: [
        { provide: PrismaService, useValue: prisma },
        { provide: AuditService, useValue: { log: jest.fn(), record: jest.fn() } },
        { provide: QuotesService, useValue: quotes },
        EntitlementsService,
        CatalogResolverService,
        QuotingCatalogService,
        QuotingProjectsService,
        // PR-1: piscina de calcul (configuratia implicita), oprita la app.close()
        { provide: QuotingEngineService, useFactory: testEngineService },
        QuotingImportService,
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
    await prisma.request.deleteMany({ where: { id: { in: requests } } });
    await prisma.company.deleteMany({ where: { id: { in: companies } } });
    await prisma.idempotencyKey.deleteMany({ where: { userId: { in: users } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.subscriptionPlanFeature.deleteMany({ where: { planId: { in: plans } } });
    await prisma.subscriptionPlan.deleteMany({ where: { id: { in: plans } } });
    await prisma.$disconnect();
  });

  describe('dulapul cu coloane diferite, patul si masa', () => {
    let f: Firm;
    let req: Awaited<ReturnType<typeof claimedRequest>>;
    let p1: ImportPreviewDto;
    let projectId = '';
    let batch1 = '';
    let batch2 = '';

    beforeAll(async () => {
      // angajatul supravegheat NU vede costurile (D-OR-26 oprita): lista lui trebuie sa fie aceeasi, fara costuri
      f = await firm(true, false);
      req = await claimedRequest(f, standardRooms(), { withScene: true });
    });

    it('pasul 1: trei piese noi, cu pret de vanzare si semne, fara nicio cheie de cost', async () => {
      p1 = await preview(req.slotId, f.users.OWNER);
      expect(p1.projectId).toBeNull();
      expect(p1.requestVersion).toBe(1);
      expect(p1.pieces.map((p) => [p.kind, p.status, p.problem])).toEqual([
        ['WARDROBE', 'NEW', null],
        ['BED', 'NEW', null],
        ['TABLE', 'NEW', null],
      ]);
      expect(p1.pieces.map((p) => p.sceneName)).toEqual(['Dormitor', 'Dormitor', null]);
      const wardrobe = p1.pieces[0].cabinets[0];
      expect(wardrobe).toMatchObject({ tip: 'dor_dulap', latime: 2400, adancime: 600, zonesSummary: { columns: 3, drawers: 6, rails: 1, doors: expect.any(Number) } });
      for (const p of p1.pieces) expect([p.kind, p.sale! > 0]).toEqual([p.kind, true]);
      expect(p1.totalSale).toBeCloseTo(p1.pieces.reduce((s, p) => s + (p.sale ?? 0), 0), 2);
      expect(costKeys(p1)).toEqual([]);
    });

    it('angajatul supravegheat fara costuri (setarea oprita) vede aceeasi lista, fara costuri', async () => {
      const m = await preview(req.slotId, f.users.EMPLOYEE_MANAGED);
      expect(m.pieces.map((p) => [p.key, p.sale])).toEqual(p1.pieces.map((p) => [p.key, p.sale]));
      expect(costKeys(m)).toEqual([]);
    });

    it('pasul 2: piesele intra in proiectul preluarii; pretul proiectului = pretul din pasul 1', async () => {
      const r = await doImport(req.slotId, f.users.OWNER, p1);
      expect([r.status, r.text.slice(0, 300)]).toEqual([201, r.text.slice(0, 300)]);
      const out = r.json as QuotingImportResultDto;
      expect(out).toMatchObject({ added: 3, updated: 0 });
      expect(costKeys(out)).toEqual([]);
      projectId = out.projectId;
      batch1 = out.batchId!;
      expect(out.id).toBe(projectId);
      const project = await prisma.quotingProject.findUniqueOrThrow({ where: { id: projectId } });
      expect(project).toMatchObject({ claimSlotId: req.slotId, requestId: req.requestId, sourceRequestVersion: 1, title: 'Cerere de probă' });
      const draft = project.draft as { camere: { id: string; nume?: string }[]; corpuri: { id: string; cameraId: string; sursa?: { cheie: string } }[] };
      expect(draft.corpuri.length).toBe(out.cabinets);
      expect(draft.camere.map((c) => c.nume)).toEqual(['Dormitor', 'Piese din cerere']);
      expect(draft.corpuri.every((c) => c.sursa?.cheie.startsWith('room:'))).toBe(true);

      // calculul ciornei salvate; vederea de vanzare a totalurilor (aceeasi functie ca pasul 1)
      const calc = await http('POST', `/projects/${projectId}/calculate`, f.users.OWNER, {});
      expect(calc.status).toBe(201);
      const sales = salesOfferView((calc.json as { totals: Record<string, unknown> }).totals).cabinets;
      const byId = new Map(sales.map((c) => [c.cabinetId, Math.round(c.sale * c.quantity * 100) / 100]));
      for (const p of p1.pieces) {
        const ids = draft.corpuri.filter((c) => c.sursa?.cheie === p.key).map((c) => c.id);
        const projectSale = Math.round(ids.reduce((s, id) => s + (byId.get(id) ?? NaN), 0) * 100) / 100;
        expect([p.kind, projectSale]).toEqual([p.kind, p.sale]);
      }
    });

    it('al doilea import nu dubleaza corpurile; pasul 1 arata piesele ca adaugate', async () => {
      const before = await prisma.quotingProject.findUniqueOrThrow({ where: { id: projectId } });
      const p2 = await preview(req.slotId, f.users.OWNER);
      expect(p2.projectId).toBe(projectId);
      expect(p2.pieces.map((p) => p.status)).toEqual(['ADDED', 'ADDED', 'ADDED']);
      expect(p2.totalSale).toBe(0);
      const r = await doImport(req.slotId, f.users.OWNER, p2);
      expect(r.json).toMatchObject({ added: 0, updated: 0, cabinets: 0, batchId: null });
      const after = await prisma.quotingProject.findUniqueOrThrow({ where: { id: projectId } });
      expect(after.draftRevision).toBe(before.draftRevision);
      expect((after.draft as { corpuri: unknown[] }).corpuri.length).toBe((before.draft as { corpuri: unknown[] }).corpuri.length);
      expect(await prisma.quotingProject.count({ where: { claimSlotId: req.slotId } })).toBe(1);
      const src = await http('GET', `/projects/${projectId}/request-sources`, f.users.EMPLOYEE_MANAGED);
      expect((src.json as QuotingRequestSourcesDto).sources.map((s) => s.status)).toEqual(['ADDED', 'ADDED', 'ADDED']);
      expect(costKeys(src.json)).toEqual([]);
    });

    it('clientul schimba dulapul: semnul CHANGED, 409 cu lista veche, actualizarea pastreaza id-ul si alegerile firmei', async () => {
      const proj = await prisma.quotingProject.findUniqueOrThrow({ where: { id: projectId } });
      const draft = proj.draft as { corpuri: Record<string, unknown>[] };
      const wardrobeKey = `room:${req.rooms[0].id}`;
      const w = draft.corpuri.find((c) => (c.sursa as { cheie: string }).cheie === wardrobeKey)!;
      // firma alege alt nume pe corp; ramane dupa actualizare
      w.nume = 'Dulap ales de firmă';
      await prisma.quotingProject.update({ where: { id: projectId }, data: { draft: draft as never, draftRevision: { increment: 1 } } });

      const changed = { ...MIXED_WARDROBE, widthM: 2.2 };
      await prisma.requestRoom.update({ where: { id: req.rooms[0].id }, data: { answers: { config3d: changed, material: 'PAL' } as never } });
      const src = await http('GET', `/projects/${projectId}/request-sources`, f.users.OWNER);
      expect((src.json as QuotingRequestSourcesDto).sources.find((s) => s.key === wardrobeKey)?.status).toBe('CHANGED');

      const stale = await doImport(req.slotId, f.users.OWNER, p1, [wardrobeKey]);
      expect(stale.status).toBe(409);
      expect(stale.json).toMatchObject({ error: { code: 'QUOTING_IMPORT_SOURCE_CHANGED', details: { keys: [wardrobeKey] } } });

      const p3 = await preview(req.slotId, f.users.OWNER);
      expect(p3.pieces[0].status).toBe('CHANGED');
      const r = await doImport(req.slotId, f.users.OWNER, p3, [wardrobeKey]);
      expect(r.json).toMatchObject({ added: 0, updated: 1 });
      batch2 = (r.json as QuotingImportResultDto).batchId!;
      // revizie: ultimul lot din spatiul de lucru e cel al actualizarii (randul dulapului e cel mai vechi, dar scris ultimul)
      const src2 = await http('GET', `/projects/${projectId}/request-sources`, f.users.EMPLOYEE_MANAGED);
      expect((src2.json as QuotingRequestSourcesDto).batches.at(-1)?.batchId).toBe(batch2);
      const after = (await prisma.quotingProject.findUniqueOrThrow({ where: { id: projectId } })).draft as { corpuri: Record<string, unknown>[] };
      const w2 = after.corpuri.filter((c) => (c.sursa as { cheie: string }).cheie === wardrobeKey);
      expect(w2.map((c) => [c.id, c.latime, c.nume])).toEqual([[w.id, 2200, 'Dulap ales de firmă']]);
      expect(after.corpuri.length).toBe(draft.corpuri.length);
    });

    it('anularea primului import: pleaca doar corpurile care poarta inca lotul lui', async () => {
      const r = await http('POST', `/projects/${projectId}/import/${batch1}/undo`, f.users.OWNER);
      expect(r.status).toBe(201);
      const after = (await prisma.quotingProject.findUniqueOrThrow({ where: { id: projectId } })).draft as { camere: { nume?: string }[]; corpuri: { sursa: { cheie: string } }[] };
      // dulapul a fost actualizat de un import mai nou: ramane; patul si masa pleaca, camera „Piese din cerere” ramasa goala la fel
      expect(after.corpuri.map((c) => c.sursa.cheie)).toEqual([`room:${req.rooms[0].id}`]);
      expect(after.camere.map((c) => c.nume)).toEqual(['Dormitor']);
      const p = await preview(req.slotId, f.users.OWNER);
      expect(p.pieces.map((x) => x.status)).toEqual(['ADDED', 'UNDONE', 'UNDONE']);
      expect(costKeys(r.json)).toEqual([]);
    });

    it('revizie: anularea actualizarii reface dulapul de dinainte, cu alegerile firmei, nu il sterge', async () => {
      const r = await http('POST', `/projects/${projectId}/import/${batch2}/undo`, f.users.OWNER);
      expect(r.status).toBe(201);
      expect(r.json).toMatchObject({ removed: 1, restored: 1 });
      expect(costKeys(r.json)).toEqual([]);
      const after = (await prisma.quotingProject.findUniqueOrThrow({ where: { id: projectId } })).draft as { corpuri: Record<string, unknown>[] };
      expect(after.corpuri.map((c) => [c.latime, c.nume, (c.sursa as { lot: string }).lot])).toEqual([[2400, 'Dulap ales de firmă', batch1]]);
      // randul sursei revine la lotul si amprenta vechi: clientul are acum alt dulap → CHANGED
      const p = await preview(req.slotId, f.users.OWNER);
      expect(p.pieces.map((x) => x.status)).toEqual(['CHANGED', 'UNDONE', 'UNDONE']);
      const row = await prisma.quotingImportSource.findFirstOrThrow({ where: { projectId, sourceKey: `room:${req.rooms[0].id}` } });
      expect([row.batchId, row.status]).toEqual([batch1, 'ADDED']);
      // nicio stare de dinainte: ramane doar insemnarea primului import (camera facuta de el)
      expect(row.previousState).toEqual({ given: expect.objectContaining({ id: 'cerere-scena-dormitor' }) });
    });
  });

  it('revizie: acelasi Idempotency-Key la primul import → un singur lot, raspunsul reluat', async () => {
    const f = await firm();
    const req = await claimedRequest(f, standardRooms());
    const p = await preview(req.slotId, f.users.OWNER);
    const key = randomUUID();
    const a = await doImport(req.slotId, f.users.OWNER, p, p.pieces.map((x) => x.key), key);
    const b = await doImport(req.slotId, f.users.OWNER, p, p.pieces.map((x) => x.key), key);
    expect((a.json as QuotingImportResultDto).added).toBe(3);
    expect(b.json).toEqual(a.json);
    const project = await prisma.quotingProject.findFirstOrThrow({ where: { claimSlotId: req.slotId } });
    expect(project.draftRevision).toBe((a.json as QuotingImportResultDto).draftRevision);
    expect(new Set((await prisma.quotingImportSource.findMany({ where: { projectId: project.id } })).map((r) => r.batchId)).size).toBe(1);
  });

  it('revizie: o parte stearsa de firma nu revine cand piesa se actualizeaza din cerere', async () => {
    const f = await firm();
    const entry = defaultPieceConfig('ENTRYWAY');
    const req = await claimedRequest(f, [piece('PIECE_ENTRYWAY', entry)]);
    const p = await preview(req.slotId, f.users.OWNER);
    expect(p.pieces[0].cabinets.map((c) => c.parte)).toEqual(['banca', 'cuier', 'oglinda']);
    const out = (await doImport(req.slotId, f.users.OWNER, p)).json as QuotingImportResultDto;
    const proj = await prisma.quotingProject.findUniqueOrThrow({ where: { id: out.projectId } });
    const draft = proj.draft as { corpuri: { sursa: { parte: string } }[] };
    draft.corpuri = draft.corpuri.filter((c) => c.sursa.parte !== 'oglinda');
    await prisma.quotingProject.update({ where: { id: out.projectId }, data: { draft: draft as never, draftRevision: { increment: 1 } } });
    await prisma.requestRoom.update({ where: { id: req.rooms[0].id }, data: { answers: { config3d: { ...entry, widthM: entry.widthM + 0.2 }, material: 'PAL' } as never } });
    const p2 = await preview(req.slotId, f.users.OWNER);
    expect(p2.pieces[0].status).toBe('CHANGED');
    // corpurile scrise efectiv: banca si cuierul (oglinda stearsa nu revine si nu se numara)
    expect((await doImport(req.slotId, f.users.OWNER, p2)).json).toMatchObject({ updated: 1, cabinets: 2 });
    const after = (await prisma.quotingProject.findUniqueOrThrow({ where: { id: out.projectId } })).draft as { corpuri: { sursa: { parte: string } }[] };
    expect(after.corpuri.map((c) => c.sursa.parte).sort()).toEqual(['banca', 'cuier']);
  });

  it('revizie: doua actualizari, doua anulari → piesa revine pas cu pas, cu alegerile firmei de atunci', async () => {
    const f = await firm();
    const req = await claimedRequest(f, [piece('PIECE_WARDROBE', MIXED_WARDROBE)]);
    const key = `room:${req.rooms[0].id}`;
    const rename = async (projectId: string, nume: string) => {
      const proj = await prisma.quotingProject.findUniqueOrThrow({ where: { id: projectId } });
      const d = proj.draft as { corpuri: Record<string, unknown>[] };
      d.corpuri[0].nume = nume;
      await prisma.quotingProject.update({ where: { id: projectId }, data: { draft: d as never, draftRevision: { increment: 1 } } });
    };
    const widen = (widthM: number) => prisma.requestRoom.update({ where: { id: req.rooms[0].id }, data: { answers: { config3d: { ...MIXED_WARDROBE, widthM }, material: 'PAL' } as never } });
    const b1 = (await doImport(req.slotId, f.users.OWNER, await preview(req.slotId, f.users.OWNER))).json as QuotingImportResultDto;
    await rename(b1.projectId, 'Varianta A');
    await widen(2.2);
    const b2 = (await doImport(req.slotId, f.users.OWNER, await preview(req.slotId, f.users.OWNER))).json as QuotingImportResultDto;
    await rename(b1.projectId, 'Varianta B');
    await widen(2.0);
    const b3 = (await doImport(req.slotId, f.users.OWNER, await preview(req.slotId, f.users.OWNER))).json as QuotingImportResultDto;
    const state = async () => {
      const d = (await prisma.quotingProject.findUniqueOrThrow({ where: { id: b1.projectId } })).draft as { corpuri: Record<string, unknown>[] };
      return d.corpuri.map((c) => [c.latime, c.nume]);
    };
    expect(await state()).toEqual([[2000, 'Varianta B']]);
    expect((await http('POST', `/projects/${b1.projectId}/import/${b3.batchId}/undo`, f.users.OWNER)).json).toMatchObject({ removed: 1, restored: 1 });
    expect(await state()).toEqual([[2200, 'Varianta B']]);
    const src = (await http('GET', `/projects/${b1.projectId}/request-sources`, f.users.OWNER)).json as QuotingRequestSourcesDto;
    expect(src.batches.at(-1)?.batchId).toBe(b2.batchId);
    expect((await http('POST', `/projects/${b1.projectId}/import/${b2.batchId}/undo`, f.users.OWNER)).json).toMatchObject({ removed: 1, restored: 1 });
    expect(await state()).toEqual([[2400, 'Varianta A']]);
    const row = await prisma.quotingImportSource.findFirstOrThrow({ where: { projectId: b1.projectId, sourceKey: key } });
    expect([row.batchId, row.status]).toEqual([b1.batchId, 'ADDED']);
    expect(row.previousState).toEqual({ given: expect.objectContaining({ id: 'cerere-piese' }) });
  });

  it('revizie: titlul cererii si numele scenei intra mascate in proiect', async () => {
    const f = await firm();
    const req = await claimedRequest(f, standardRooms(), { withScene: true, title: 'Cerere de probă test@example.test', sceneName: 'Dormitor test@example.test' });
    const out = (await doImport(req.slotId, f.users.OWNER, await preview(req.slotId, f.users.OWNER))).json as QuotingImportResultDto;
    const proj = await prisma.quotingProject.findUniqueOrThrow({ where: { id: out.projectId } });
    expect(proj.title).not.toContain('test@example.test');
    expect(JSON.stringify(proj.draft)).not.toContain('test@example.test');
  });

  it('revizie: zonele care nu mai incap dupa soclul firmei primesc semnul „zonesDontFit”', async () => {
    const f = await firm();
    const low = { ...defaultPieceConfig('TV_UNIT'), heightM: 0.25, columns: [{ zones: [{ type: 'OPEN' }, { type: 'OPEN' }, { type: 'OPEN' }] }] } as PieceConfig3d;
    const req = await claimedRequest(f, [piece('PIECE_TV_UNIT', low), piece('PIECE_WARDROBE', MIXED_WARDROBE)]);
    const p = await preview(req.slotId, f.users.OWNER);
    const of = (k: string) => p.pieces.find((x) => x.kind === k)!.cabinets[0].semne;
    expect(of('TV_UNIT')).toContain('zonesDontFit');
    expect(of('WARDROBE')).not.toContain('zonesDontFit');
  });

  it('doua importuri simultane pe aceeasi preluare: un singur proiect, fara corpuri dublate', async () => {
    const f = await firm();
    const req = await claimedRequest(f, standardRooms());
    const p = await preview(req.slotId, f.users.OWNER);
    const [a, b] = await Promise.all([doImport(req.slotId, f.users.OWNER, p), doImport(req.slotId, f.users.MANAGER, p)]);
    expect([a.status, b.status]).toEqual([201, 201]);
    const projects = await prisma.quotingProject.findMany({ where: { claimSlotId: req.slotId } });
    expect(projects).toHaveLength(1);
    const ids = (projects[0].draft as { corpuri: { id: string }[] }).corpuri.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBe(p.pieces.reduce((s, x) => s + x.cabinets.length, 0));
    expect([(a.json as QuotingImportResultDto).added + (b.json as QuotingImportResultDto).added]).toEqual([3]);
  });

  it('firma fara unealta (Silver): 403 la ambii pasi', async () => {
    const f = await firm(false);
    const req = await claimedRequest(f, standardRooms());
    const r = await http('POST', `/claims/${req.slotId}/import-preview`, f.users.OWNER);
    expect(r.status).toBe(403);
    const i = await http('POST', `/claims/${req.slotId}/import`, f.users.OWNER, { keys: [], fingerprints: {} }, { 'idempotency-key': randomUUID() });
    expect(i.status).toBe(403);
  });

  it('locul altei firme si locul eliberat: 403 QUOTING_REQUEST_NOT_CLAIMED, nimic scris', async () => {
    const a = await firm();
    const b = await firm();
    const other = await claimedRequest(b, standardRooms());
    const r = await http('POST', `/claims/${other.slotId}/import-preview`, a.users.OWNER);
    expect(r.status).toBe(403);
    expect(r.json).toMatchObject({ error: { code: 'QUOTING_REQUEST_NOT_CLAIMED' } });
    const gone = await claimedRequest(a, standardRooms(), { status: 'WITHDRAWN' });
    const g = await http('POST', `/claims/${gone.slotId}/import-preview`, a.users.OWNER);
    expect(g.json).toMatchObject({ error: { code: 'QUOTING_REQUEST_NOT_CLAIMED' } });
    expect(await prisma.quotingProject.count({ where: { claimSlotId: { in: [other.slotId, gone.slotId] } } })).toBe(0);
  });

  it('bucataria desenata in 3D (D-OR-33) intra ca o camera „Bucătărie” cu pozitia pe perete', async () => {
    const f = await firm();
    const kitchen3d = {
      version: 1,
      walls: [{ id: 'A', lengthMm: 2400 }],
      units: [
        { id: 'k1', wall: 'A', level: 'BASE', kind: 'SINK', offsetMm: 0, widthMm: 800 },
        { id: 'k2', wall: 'A', level: 'BASE', kind: 'DRAWERS', offsetMm: 800, widthMm: 600, drawers: 3 },
        { id: 'k3', wall: 'A', level: 'WALL', kind: 'DOORS', offsetMm: 0, widthMm: 800, mountingHeightMm: 1450 },
      ],
    };
    const req = await claimedRequest(f, [{ roomType: 'KITCHEN', answers: { kitchen3d } }]);
    const p = await preview(req.slotId, f.users.OWNER);
    expect(p.pieces.map((x) => [x.kind, x.status, x.cabinets.length])).toEqual([['KITCHEN', 'NEW', 3]]);
    const r = await doImport(req.slotId, f.users.OWNER, p);
    const project = await prisma.quotingProject.findUniqueOrThrow({ where: { id: (r.json as QuotingImportResultDto).projectId } });
    const d = project.draft as { camere: { nume?: string; tip: string }[]; corpuri: { sursa: { pozitie?: { perete: string } } }[] };
    expect(d.camere).toEqual([expect.objectContaining({ nume: 'Bucătărie', tip: 'bucatarie' })]);
    expect(d.corpuri.every((c) => c.sursa.pozitie?.perete === 'A')).toBe(true);
    // amprenta din pasul 1 e cea calculata din randul cererii
    expect(p.pieces[0].fingerprint).toBe(sourceFingerprint({ id: req.rooms[0].id, roomType: 'KITCHEN', answers: { kitchen3d } }));
  });

  describe('camera desenata in Studio 3D', () => {
    const ROOM = { widthM: 4.2, depthM: 3.4, wallHeightM: 2.6, wallColor: 'SALVIE', floorColor: 'NUC:PARCHET' };
    const OPENINGS: StudioOpening[] = [{ id: 'usa', wall: 'S', kind: 'DOOR', offset: 0.5 }, { id: 'geam', wall: 'E', kind: 'WINDOW', offset: 0 }];
    const WARDROBE = normalizePieceConfig('WARDROBE', { ...defaultPieceConfig('WARDROBE'), widthM: 2, heightM: 2.4, depthM: 0.6 });
    const DESK = normalizePieceConfig('DESK', { ...defaultPieceConfig('DESK'), widthM: 1.4, depthM: 0.6 });
    const pieces = {
      kd: { id: 'kd', name: 'Dulap', kind: 'WARDROBE' as const, config: WARDROBE, updatedAt: 1 },
      kb: { id: 'kb', name: 'Birou', kind: 'DESK' as const, config: DESK, updatedAt: 1 },
    };
    const scene = {
      id: 'dorm', name: 'Dormitor', room: ROOM, openings: OPENINGS,
      placements: [{ id: 'a', pieceId: 'kd', x: -1.1, z: -1.4, rotation: 0 as const }, { id: 'b', pieceId: 'kb', x: 1.8, z: 0.2, rotation: 270 as const }],
    };
    type Draft = { camere: Record<string, unknown>[]; corpuri: Record<string, unknown>[] };
    const draftOf = async (id: string) => (await prisma.quotingProject.findUniqueOrThrow({ where: { id } })).draft as unknown as Draft;
    const PLACES = [[{ x: 1000, y: 0, z: 300, rot: 0 }], [{ x: 3900, y: 0, z: 1900, rot: 270 }], [{ x: 3900, y: 20, z: 1428, rot: 270 }]];

    it('importul din cerere: peretii, golurile, culorile si locurile; a doua oara nimic; anularea scoate si camera', async () => {
      const f = await firm();
      const req = await claimedRequest(f, [piece('PIECE_WARDROBE', WARDROBE), piece('PIECE_DESK', DESK)], {
        studio: ([a, b]) => ({ scene, pieces, requestEntryIds: { a, b }, requestEntryIdKind: 'PERSISTED' }),
      });
      const p = await preview(req.slotId, f.users.OWNER);
      expect(costKeys(p)).toEqual([]);
      const first = (await doImport(req.slotId, f.users.OWNER, p)).json as QuotingImportResultDto;
      expect(first).toMatchObject({ added: 2, updated: 0, cabinets: 3 });
      const d = await draftOf(first.projectId);
      expect(d.camere).toEqual([{ id: 'cerere-dorm', tip: 'dormitor', nume: 'Dormitor', ...studioRoomPlan(ROOM, OPENINGS) }]);
      expect(d.corpuri.map((c) => c.amplasare)).toEqual(PLACES);
      const again = (await doImport(req.slotId, f.users.OWNER, await preview(req.slotId, f.users.OWNER))).json as QuotingImportResultDto;
      expect(again).toMatchObject({ added: 0, updated: 0, cabinets: 0, draftRevision: first.draftRevision });
      expect(await draftOf(first.projectId)).toEqual(d);
      expect((await http('POST', `/projects/${first.projectId}/import/${first.batchId}/undo`, f.users.OWNER)).status).toBe(201);
      expect(await draftOf(first.projectId)).toMatchObject({ camere: [], corpuri: [] });
    });

    it('clientul schimba camera dupa import: actualizarea o aduce cat timp firma nu a atins-o; altfel ramane a firmei si raspunsurile o spun', async () => {
      const f = await firm(true, false);
      const req = await claimedRequest(f, [piece('PIECE_WARDROBE', WARDROBE), piece('PIECE_DESK', DESK)], {
        studio: ([a, b]) => ({ scene, pieces, requestEntryIds: { a, b }, requestEntryIdKind: 'PERSISTED' }),
      });
      const who = f.users.OWNER;
      const state = async (projectId: string) => {
        const p = await preview(req.slotId, who);
        const src = (await http('GET', `/projects/${projectId}/request-sources`, f.users.EMPLOYEE_MANAGED)).json as QuotingRequestSourcesDto;
        return { p, list: p.pieces.map((x) => x.status), sources: src.sources.map((x) => x.status), kept: [p.roomChanged, src.roomChanged] };
      };
      // clientul editeaza cererea: scena din Studio (cu camera ei) se rescrie, versiunea creste
      const clientEdits = async (room: typeof ROOM, version: number, x: number) => {
        const [a, b] = req.rooms.map((r) => r.id);
        const next = { ...scene, room, openings: [{ id: 'usa', wall: 'W', kind: 'DOOR', offset: 0.9 }], placements: [{ ...scene.placements[0], x }, scene.placements[1]] };
        await prisma.requestStudioScene.updateMany({ where: { requestId: req.requestId }, data: { data: { scene: next, pieces, requestEntryIds: { a, b }, requestEntryIdKind: 'PERSISTED' } as never } });
        await prisma.requestVersion.create({ data: { requestId: req.requestId, version, snapshot: {} } });
        return studioRoomPlan(next.room, next.openings as StudioOpening[]);
      };
      const first = (await doImport(req.slotId, who, await preview(req.slotId, who))).json as QuotingImportResultDto;
      const before = await draftOf(first.projectId);
      expect(await state(first.projectId)).toMatchObject({ list: ['ADDED', 'ADDED'], sources: ['ADDED', 'ADDED'], kept: [undefined, undefined] });

      // doar camera s-a schimbat, nicio piesa: actualizarea se ofera, iar firma nu a atins nimic
      const wide = await clientEdits({ ...ROOM, widthM: 6 }, 2, 1.5);
      const offered = await state(first.projectId);
      expect(offered).toMatchObject({ list: ['CHANGED', 'CHANGED'], sources: ['CHANGED', 'CHANGED'], kept: [undefined, undefined] });
      expect(costKeys(offered.p)).toEqual([]);
      const up = (await doImport(req.slotId, who, offered.p)).json as QuotingImportResultDto;
      expect(up).toMatchObject({ added: 0, updated: 2 });
      expect(up).not.toHaveProperty('roomChanged');
      const after = await draftOf(first.projectId);
      expect(after.camere).toEqual([{ id: 'cerere-dorm', tip: 'dormitor', nume: 'Dormitor', ...wide }]);
      expect(after.corpuri.map((c) => c.amplasare)).toEqual([[{ x: 4500, y: 0, z: 300, rot: 0 }], [{ x: 4800, y: 0, z: 1900, rot: 270 }], [{ x: 4800, y: 20, z: 1428, rot: 270 }]]);
      expect(await state(first.projectId)).toMatchObject({ list: ['ADDED', 'ADDED'], sources: ['ADDED', 'ADDED'] });

      // anularea readuce camera si locurile de dinainte; apoi firma isi redeseneaza camera, iar clientul o schimba din nou
      expect((await http('POST', `/projects/${first.projectId}/import/${up.batchId}/undo`, who)).status).toBe(201);
      const back = await draftOf(first.projectId);
      expect(back.camere).toEqual(before.camere);
      const placeOf = (d: typeof back) => Object.fromEntries(d.corpuri.map((c) => [c.id, c.amplasare]));
      expect(placeOf(back)).toEqual(placeOf(before));
      const mine = { ...back.camere[0], nume: 'Dormitor mare', pereti: (back.camere[0].pereti as { heightMm: number }[]).map((w) => ({ ...w, heightMm: 2700 })) };
      const row = await prisma.quotingProject.findUniqueOrThrow({ where: { id: first.projectId } });
      expect((await http('PUT', `/projects/${first.projectId}`, who, { draft: { ...back, camere: [mine] } }, { 'if-match': `"${row.draftRevision}"` })).status).toBe(200);
      expect(await state(first.projectId)).toMatchObject({ list: ['ADDED', 'ADDED'], sources: ['ADDED', 'ADDED'], kept: [['Dormitor mare'], ['Dormitor mare']] });
      expect((await draftOf(first.projectId)).camere).toEqual([mine]);
      // anularea primului import lasa camera schimbata de firma, goala
      expect((await http('POST', `/projects/${first.projectId}/import/${first.batchId}/undo`, who)).status).toBe(201);
      expect(await draftOf(first.projectId)).toMatchObject({ camere: [mine], corpuri: [] });
    });

    it('„Trimite în Ofertare”: proiect nou din Studio; aceeasi cheie = acelasi proiect; fara costuri in raspuns', async () => {
      const f = await firm(true, false);
      // firma de proba are deja proiectele aduse din aplicatia veche
      const projects = () => prisma.quotingProject.count({ where: { companyId: f.companyId } });
      const before = await projects();
      const body = { version: 3, pieces, scenes: [scene], activeSceneId: 'dorm' };
      const key = randomUUID();
      const send = (who: string, data: unknown, k = randomUUID()) => http('POST', '/projects/from-studio', who, data, { 'idempotency-key': k });
      const a = await send(f.users.OWNER, body, key);
      expect([a.status, a.json]).toEqual([201, expect.objectContaining({ title: 'Dormitor', rooms: 1, cabinets: 3, skipped: 0 })]);
      expect(costKeys(a.json)).toEqual([]);
      const b = await send(f.users.OWNER, body, key);
      expect(b.json).toEqual(a.json);
      const { id } = a.json as QuotingFromStudioResultDto;
      expect(await projects()).toBe(before + 1);
      const project = await prisma.quotingProject.findUniqueOrThrow({ where: { id } });
      expect([project.requestId, project.claimSlotId, project.recipeSet, project.createdByUserId]).toEqual([null, null, 'v2', f.users.OWNER]);
      const d = await draftOf(id);
      expect(d.camere).toEqual([{ id: 'studio-1', tip: 'dormitor', nume: 'Dormitor', ...studioRoomPlan(ROOM, OPENINGS) }]);
      expect(d.corpuri.map((c) => ['sursa' in c, c.amplasare])).toEqual(PLACES.map((at) => [false, at]));
      // proiectul se deschide si se calculeaza ca oricare altul
      expect((await http('GET', `/projects/${id}`, f.users.OWNER)).status).toBe(200);

      const code = (r: { json: unknown }) => (r.json as { error?: { code?: string } }).error?.code;
      const bad = await send(f.users.OWNER, { ...body, activeSceneId: 'alta', extra: true });
      expect([bad.status, code(bad)]).toEqual([400, 'STUDIO_DRAFT_INVALID']);
      const empty = await send(f.users.OWNER, { ...body, pieces: {}, scenes: [{ ...scene, placements: [] }] });
      expect([empty.status, code(empty)]).toEqual([400, 'VALIDATION_ERROR']);
      expect(await projects()).toBe(before + 1);
    });

    it('„Trimite în Ofertare” pentru firma fara unealta: 403, nimic scris', async () => {
      const f = await firm(false);
      const before = await prisma.quotingProject.count({ where: { companyId: f.companyId } });
      const r = await http('POST', '/projects/from-studio', f.users.OWNER, { version: 3, pieces, scenes: [scene], activeSceneId: 'dorm' }, { 'idempotency-key': randomUUID() });
      expect(r.status).toBe(403);
      expect(await prisma.quotingProject.count({ where: { companyId: f.companyId } })).toBe(before);
    });
  });
});
