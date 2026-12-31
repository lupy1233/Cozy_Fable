import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { BadRequestException, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerModule } from '@nestjs/throttler';
import sharp from 'sharp';
import type { QuotingAiProposalDto, QuotingAiUsageDto, QuotingImportResultDto, QuotingRequestSourcesDto } from '@marketplace/shared';
import type { CompanyMemberRole } from '@prisma/client';
import { SettingsService } from '../../../common/settings/settings.service';
import { AllExceptionsFilter } from '../../../common/filters/all-exceptions.filter';
import { CompanyApprovedGuard } from '../../../common/guards/company-approved.guard';
import { CompanyPermissionGuard } from '../../../common/guards/company-permission.guard';
import { IdempotencyInterceptor } from '../../../common/idempotency/idempotency.interceptor';
import { EventBusService } from '../../../infra/event-bus/event-bus.service';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import { StorageService } from '../../../infra/storage/storage.service';
import { testDatabaseUrl } from '../../../test/db-guard';
import { AI_KITCHEN_FIXTURE, aiCabinet, aiMaterial } from '../../../test/quoting-ai-fixtures';
import { GOLDEN_TODAY, syntheticExports } from '../../../test/quoting-fixtures';
import { AuditInterceptor } from '../../audit/audit.interceptor';
import { AuditService } from '../../audit/audit.service';
import { AiMessagesService } from '../../ai-messages/ai-messages.service';
import { EntitlementsService } from '../../entitlements/entitlements.service';
import { QuotesService } from '../../quotes/quotes.service';
import { UploadsService } from '../../uploads/uploads.service';
import { CatalogImportService } from '../../supplier-catalog/catalog-import.service';
import { CatalogResolverService } from '../catalog-resolver.service';
import { importOfertareRapida } from '../ofertare-rapida-import';
import { QuotingAccessGuard } from '../quoting-access.guard';
import { QuotingCatalogService } from '../quoting-catalog.service';
import { QuotingImportController } from '../quoting-import.controller';
import { QuotingImportService } from '../quoting-import.service';
import { QuotingProjectsService } from '../quoting-projects.service';
import { priceDraft, testEngineService } from '../../../test/engine-inline';
import { QuotingController } from '../quoting.controller';
import { QUOTING_AI_CLIENT, QuotingAiProviderError, type QuotingAiCall, type QuotingAiClient, type QuotingAiResult } from './quoting-ai.client';
import { QuotingAiController } from './quoting-ai.controller';
import { QuotingAiService } from './quoting-ai.service';
import { QuotingChat3dService } from './quoting-chat3d.service';
import { QuotingEngineService } from '../engine/quoting-engine.service';

// OR-5 pe PostgreSQL real, prin HTTP, cu un client Claude FALS (raspunsuri inregistrate; niciun apel real):
//  - AUR: „fronturi PAL sus, MDF jos” in mentiuni → proiectul are suspendatele pe PAL si bazele pe MDF, fara corecturi;
//  - limita lunara: la limita 403 PLAN_LIMIT_REACHED fara apel la Claude; esecul furnizorului se restituie; corect si la
//    apeluri simultane;
//  - datele personale: fara contacte in textul trimis; pozele clientului doar cu comutatorul din Admin (D-OR-13); nu se
//    pastreaza raspunsul (nici in idempotency_keys);
//  - „Adauga”: semnatura, al doilea „Adauga” nu dubleaza, anularea lotului.
jest.setTimeout(300_000);

const url = testDatabaseUrl();
const DAY = 86_400_000;
const SECRET = 'test-secret-or5-' + 'x'.repeat(32);

class FakeClaude implements QuotingAiClient {
  calls: QuotingAiCall[] = [];
  key = true;
  next: Array<() => Promise<QuotingAiResult>> = [];
  delayMs = 0;
  configured() {
    return this.key;
  }
  async call(input: QuotingAiCall): Promise<QuotingAiResult> {
    this.calls.push(input);
    if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs));
    const step = this.next.shift();
    if (step) return step();
    return ok(AI_KITCHEN_FIXTURE);
  }
}
const ok = (resp: unknown): Promise<QuotingAiResult> => Promise.resolve({ json: JSON.stringify(resp), stopReason: 'end_turn', model: 'claude-opus-5-5', inputTokens: 1200, outputTokens: 3400 });

(url ? describe : describe.skip)('Ofertare Rapida (OR-5) citirea schitei si propunerea din cerere, prin HTTP', () => {
  const prisma = new PrismaService(url ? { datasources: { db: { url } } } : undefined);
  const claude = new FakeClaude();
  const publish = jest.fn(async () => undefined);
  let app: INestApplication;
  let base = '';
  const companies: string[] = [];
  const users: string[] = [];
  const plans: string[] = [];
  const requests: string[] = [];
  const tag = randomUUID().slice(0, 8);
  const baza = syntheticExports().find((e) => e.variant === 'baza')!;
  let png: Buffer;

  async function user(role: 'COMPANY_USER' | 'CLIENT' = 'COMPANY_USER') {
    const u = await prisma.user.create({ data: { email: `${randomUUID()}@example.test`, name: 'Client de probă', role, passwordHash: 'test' } });
    users.push(u.id);
    return u.id;
  }
  async function plan(aiLimit: number | null) {
    const p = await prisma.subscriptionPlan.create({
      data: {
        code: `OR5_${tag}_${plans.length}`.toUpperCase(), priceRon: 1, includedCredits: 0, isActive: false,
        features: {
          create: [
            { featureKey: 'QUOTING_TOOL', enabled: true, limitValue: null },
            ...(aiLimit === null ? [] : [{ featureKey: 'AI_SKETCH_READS', enabled: true, limitValue: aiLimit }]),
          ],
        },
      },
    });
    plans.push(p.id);
    return p.id;
  }
  async function firm(aiLimit: number | null = 10) {
    const c = await prisma.company.create({
      data: { name: `Firma de probă OR-5 ${tag}`, cui: randomUUID(), regComNumber: 'test', addressText: 'test', county: 'test', city: 'test', lat: 44.4, lng: 26.1, status: 'APPROVED' },
    });
    companies.push(c.id);
    const ids: Record<CompanyMemberRole, string> = { OWNER: '', MANAGER: '', EMPLOYEE_TRUSTED: '', EMPLOYEE_MANAGED: '' };
    for (const role of Object.keys(ids) as CompanyMemberRole[]) {
      ids[role] = await user();
      await prisma.companyMember.create({ data: { companyId: c.id, userId: ids[role], role } });
    }
    await importOfertareRapida(prisma, { companyId: c.id, data: baza.data, dryRun: false, today: GOLDEN_TODAY });
    await prisma.subscription.create({ data: { companyId: c.id, planId: await plan(aiLimit), status: 'ACTIVE', expiresAt: new Date(Date.now() + DAY) } });
    return { companyId: c.id, users: ids };
  }
  type Firm = Awaited<ReturnType<typeof firm>>;

  // o cerere cu bucatarie (fara 3D) si contacte scrise peste tot unde clientul poate scrie
  async function kitchenRequest(f: Firm) {
    const client = await user('CLIENT');
    const request = await prisma.request.create({
      data: {
        clientUserId: client, status: 'CLAIMED_PARTIAL', title: 'Bucătărie, sunați la 0722 123 456', includesPaidDesign: false, hasOwnProject: false,
        description: 'Bucătărie în L. Scrieți-mi la client.proba@example.test sau 0722123456.', addressText: 'Strada Inventată 1', city: 'Oraș de probă',
      },
    });
    requests.push(request.id);
    // o poza a clientului, pusa la camera (pleaca la AI doar cu comutatorul din Admin) si una a altei camere (nu pleaca)
    const photo = await prisma.attachment.create({
      data: { entityType: 'REQUEST', entityId: request.id, filename: 'poza.png', mimeType: 'image/png', sizeBytes: png.length, storageKey: `request/${request.id}/poza.png`, status: 'SAFE' },
    });
    const other = await prisma.attachment.create({
      data: { entityType: 'REQUEST', entityId: request.id, filename: 'alta.png', mimeType: 'image/png', sizeBytes: png.length, storageKey: `request/${request.id}/alta.png`, status: 'SAFE' },
    });
    await prisma.requestRoom.create({ data: { requestId: request.id, roomType: 'LIVING', lengthM: 4, widthM: 4, heightM: 2.6, answers: { photos: [other.id] } as never } });
    const room = await prisma.requestRoom.create({
      data: {
        requestId: request.id, roomType: 'KITCHEN', lengthM: 3, widthM: 1.8, heightM: 2.6,
        answers: { frontMaterialBase: 'MDF', frontMaterialWall: 'PAL', ventilation: 'HOOD_OUTSIDE', telefon: '0722 123 456', clientName: 'Nume Inventat', observatii: 'sunați la 0722123456 după ora 18', photos: [photo.id] } as never,
      },
    });
    await prisma.requestVersion.create({ data: { requestId: request.id, version: 1, snapshot: {} } });
    const slot = await prisma.claimSlot.create({
      data: {
        requestId: request.id, companyId: f.companyId, claimedByUserId: f.users.OWNER, status: 'ACTIVE',
        projectSizeSnapshot: 'SMALL', projectScoreSnapshot: 1, claimCostCreditsSnapshot: 1, slaDeadlineAt: new Date(Date.now() + 5 * DAY),
      },
    });
    return { requestId: request.id, slotId: slot.id, roomId: room.id, photoId: photo.id };
  }

  const http = async (method: string, path: string, who: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(`${base}/quoting${path}`, {
      method,
      headers: { 'content-type': 'application/json', 'x-test-user': who, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, text, json: text ? (JSON.parse(text) as Record<string, unknown>) : null };
  };
  const code = (r: { json: Record<string, unknown> | null }) => ((r.json?.error as Record<string, unknown> | undefined)?.code ?? r.json?.code) as string | undefined;
  const propose = (slotId: string, roomId: string, who: string, note = 'Fronturi PAL sus, MDF jos.', key = randomUUID()) =>
    http('POST', '/ai/request-proposals', who, { claimSlotId: slotId, roomIds: [roomId], note }, { 'idempotency-key': key });
  const allKeys = (p: QuotingAiProposalDto) => p.rooms.flatMap((r) => r.cabinets.map((c) => c.key));
  const importAll = (p: QuotingAiProposalDto, target: { claimSlotId?: string; projectId?: string }, who: string, keys = allKeys(p), key = randomUUID()) =>
    http('POST', '/ai/imports', who, { readId: p.readId, token: p.token, issuedAt: p.issuedAt, response: p.response, hints: p.hints, keys, ...target }, { 'idempotency-key': key });
  const usage = async (who: string) => (await http('GET', '/ai/usage', who)).json as unknown as QuotingAiUsageDto;
  const groupOf = async (companyId: string, engineId: unknown) => {
    const eng = await app.get(CatalogResolverService).resolve(companyId, 'v2');
    return eng.items.find((it) => it.engineId === engineId)?.row.group;
  };

  beforeAll(async () => {
    png = await sharp({ create: { width: 40, height: 30, channels: 3, background: { r: 200, g: 200, b: 200 } } }).png().toBuffer();
    const uploads = {
      listForEntity: async (entityType: string, entityId: string) => {
        const rows = await prisma.attachment.findMany({ where: { entityType, entityId }, orderBy: { createdAt: 'asc' } });
        return rows.map((r) => ({ id: r.id, filename: r.filename, mimeType: r.mimeType, sizeBytes: r.sizeBytes, status: r.status, downloadUrl: null, createdAt: r.createdAt.toISOString() }));
      },
      listForEntities: async () => new Map(),
      relink: async () => [],
      toAttachmentDtos: async (rows: { id: string; filename: string; mimeType: string; sizeBytes: number; status: string; createdAt: Date }[]) =>
        rows.map((r) => ({ id: r.id, filename: r.filename, mimeType: r.mimeType, sizeBytes: r.sizeBytes, status: r.status, downloadUrl: null, createdAt: r.createdAt.toISOString() })),
      presign: jest.fn(),
      confirm: jest.fn(),
      remove: jest.fn(),
    };
    const quotes = new QuotesService(
      prisma,
      new SettingsService(prisma),
      { enqueue: jest.fn() } as never,
      { addWorkingDays: (d: Date, n: number) => new Date(d.getTime() + n * DAY) } as never,
      uploads as never,
      {} as never,
      ...([0, 1, 2, 3, 4, 5].map(() => ({ add: jest.fn(), remove: jest.fn() })) as never as [never, never, never, never, never, never]),
      { encrypt: (s: string | null) => s, decrypt: (s: string | null) => s } as never,
    );
    const moduleRef = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 10_000 }])],
      controllers: [QuotingController, QuotingImportController, QuotingAiController],
      providers: [
        { provide: PrismaService, useValue: prisma },
        { provide: AuditService, useValue: { log: jest.fn(), record: jest.fn() } },
        { provide: QuotesService, useValue: quotes },
        { provide: UploadsService, useValue: uploads },
        { provide: StorageService, useValue: { getObjectBytes: async () => png } },
        { provide: EventBusService, useValue: { publish } },
        { provide: ConfigService, useValue: { get: (k: string) => (k === 'JWT_ACCESS_SECRET' ? SECRET : undefined), getOrThrow: (k: string) => (k === 'JWT_ACCESS_SECRET' ? SECRET : (() => { throw new Error(k); })()) } },
        { provide: QUOTING_AI_CLIENT, useValue: claude },
        SettingsService,
        EntitlementsService,
        AiMessagesService,
        CatalogResolverService,
        QuotingCatalogService,
        QuotingProjectsService,
        // PR-1: piscina de calcul (configuratia implicita), oprita la app.close()
        { provide: QuotingEngineService, useFactory: testEngineService },
        QuotingImportService,
        QuotingAiService,
        QuotingChat3dService,
        CatalogImportService,
        CompanyApprovedGuard,
        QuotingAccessGuard,
        CompanyPermissionGuard,
        IdempotencyInterceptor,
        AuditInterceptor,
      ],
    }).compile();
    const nest = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
    // aceeasi limita a corpului JSON ca in main.ts (raspunsul semnat revine la „Adauga”)
    nest.useBodyParser('json', { limit: '1mb' });
    app = nest;
    app.use((req: { headers: Record<string, unknown>; user?: unknown }, _res: unknown, next: () => void) => {
      const who = req.headers['x-test-user'];
      if (typeof who === 'string' && who) req.user = { sub: who };
      next();
    });
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.listen(0, '127.0.0.1');
    base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
    await prisma.systemSetting.upsert({ where: { key: 'quoting_ai_client_photos_enabled' }, create: { key: 'quoting_ai_client_photos_enabled', value: 'false' }, update: { value: 'false' } });
  });

  afterAll(async () => {
    await app?.close();
    await prisma.attachment.deleteMany({ where: { entityId: { in: requests } } });
    await prisma.request.deleteMany({ where: { id: { in: requests } } });
    await prisma.company.deleteMany({ where: { id: { in: companies } } });
    await prisma.idempotencyKey.deleteMany({ where: { userId: { in: users } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.subscriptionPlanFeature.deleteMany({ where: { planId: { in: plans } } });
    await prisma.subscriptionPlan.deleteMany({ where: { id: { in: plans } } });
    await prisma.systemSetting.update({ where: { key: 'quoting_ai_client_photos_enabled' }, data: { value: 'false' } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  beforeEach(() => {
    claude.calls = [];
    claude.next = [];
    claude.key = true;
    claude.delayMs = 0;
  });

  describe('AUR: propunerea din cerere cu „fronturi PAL sus, MDF jos”', () => {
    let f: Firm;
    let req: Awaited<ReturnType<typeof kitchenRequest>>;
    let proposal: QuotingAiProposalDto;
    let projectId = '';
    let batchId = '';

    beforeAll(async () => {
      f = await firm(10);
      req = await kitchenRequest(f);
    });

    it('modelul NU a pus materialele (zone goale): mentiunea firmei le pune singura; un apel, fara contacte, fara poze', async () => {
      const blank = structuredClone(AI_KITCHEN_FIXTURE);
      blank.camere[0].frontJos = aiMaterial('', '');
      blank.camere[0].frontSus = aiMaterial('', '');
      claude.next.push(() => ok(blank));
      const r = await propose(req.slotId, req.roomId, f.users.EMPLOYEE_MANAGED);
      expect([r.status, r.text.slice(0, 300)]).toEqual([201, r.text.slice(0, 300)]);
      proposal = r.json as unknown as QuotingAiProposalDto;
      expect(claude.calls).toHaveLength(1);
      const sent = claude.calls[0];
      // D-OR-13: comutatorul e oprit → nicio poza; fara telefon / email / adresa in text
      expect(sent.images).toEqual([]);
      expect(proposal.clientPhotosSent).toBe(false);
      for (const leak of ['0722', '123 456', 'client.proba', 'example.test', 'Strada Inventată', 'Oraș de probă', 'Nume Inventat', req.photoId]) expect([leak, sent.text.includes(leak)]).toEqual([leak, false]);
      expect(sent.text).toContain('MDF'); // raspunsurile clientului (categoriile) pleaca
      expect(sent.text).toContain('HOOD_OUTSIDE'); // cheile utile nu cad din cauza unui subsir („ventilation” contine „lat”)
      expect(sent.model).toBe('claude-opus-5-5');
      expect(proposal.hints).toEqual({ frontUpper: 'PAL', frontLower: 'MDF' });
      const mats = proposal.rooms[0].materials;
      expect(mats.frontUpper).toMatchObject({ category: 'PAL', fromNote: true });
      expect(mats.frontLower).toMatchObject({ category: 'MDF', fromNote: true });
      expect(proposal.usage).toMatchObject({ used: 1, limit: 10 });
      expect(proposal.totalSale).toBeGreaterThan(0);
      expect(publish).toHaveBeenCalledWith('quoting.ai_read.completed', expect.objectContaining({ readId: proposal.readId }), [f.users.EMPLOYEE_MANAGED]);
    });

    it('„Adauga”: proiectul preluarii are suspendatele pe PAL si bazele pe MDF, fara corecturi; doar id-uri in eveniment', async () => {
      const r = await importAll(proposal, { claimSlotId: req.slotId }, f.users.EMPLOYEE_MANAGED);
      expect([r.status, r.text.slice(0, 300)]).toEqual([201, r.text.slice(0, 300)]);
      const out = r.json as unknown as QuotingImportResultDto;
      projectId = out.projectId;
      batchId = out.batchId!;
      expect(out.added).toBe(5);
      const project = await prisma.quotingProject.findUniqueOrThrow({ where: { id: projectId } });
      const draft = project.draft as { camere: Record<string, unknown>[]; corpuri: Record<string, unknown>[] };
      const room = draft.camere.find((c) => String(c.id).startsWith('ai-'))!;
      const zm = room.zoneMaterials as Record<string, string>;
      expect(await groupOf(f.companyId, zm.frontUpper)).toBe('SHEET');
      expect(await groupOf(f.companyId, zm.frontLower)).toBe('MDF_FINISHED');
      // nota proiectului: descrierea, ipotezele si intrebarile citirii (o data); pe corp: increderea AI
      expect(String((project.draft as { note?: string }).note)).toContain(`[AI ${proposal.readId.slice(0, 8)}]`);
      expect(String((project.draft as { note?: string }).note)).toContain('Ce culoare doriti la blat?');
      expect(draft.corpuri.every((c) => (c.sursa as Record<string, unknown>).incredere === 'mare')).toBe(true);
      // pretul proiectului (motorul): fiecare corp are fronturile pe materialul zonei lui — suspendatele PAL, bazele MDF
      const calc = await http('POST', `/projects/${projectId}/calculate`, f.users.OWNER, {});
      expect(calc.status).toBe(201);
      const eng = await app.get(CatalogResolverService).resolve(f.companyId, 'v2');
      const priced = priceDraft(app.get(QuotingProjectsService).storedDraft(project), eng, GOLDEN_TODAY) as unknown as { rezultate: { corp: { id: string; tip: string }; r: { frontPeMaterial: Record<string, unknown> } }[] };
      const byType = priced.rezultate.map((x) => [x.corp.tip, [...new Set(Object.keys(x.r.frontPeMaterial ?? {}).map((id) => eng.items.find((it) => it.engineId === id)?.row.group))]]);
      expect(byType).toEqual([
        ['buc_baza', ['MDF_FINISHED']],
        ['buc_sertare', ['MDF_FINISHED']],
        ['buc_suspendat', ['SHEET']],
        ['buc_suspendat', ['SHEET']],
        // coloana (frontTall) nu e numita in mentiuni si modelul n-a pus nimic: frontul implicit al firmei (PAL aici)
        ['buc_coloana', ['SHEET']],
      ]);
      const ev = await prisma.aiUsageEvent.findUniqueOrThrow({ where: { id: proposal.readId } });
      expect(ev).toMatchObject({ status: 'SUCCEEDED', requestId: req.requestId, inputTokens: 1200, outputTokens: 3400, attachmentIds: [] });
      expect(Object.keys(ev).sort()).toEqual(['attachmentIds', 'companyId', 'createdAt', 'durationMs', 'featureKey', 'id', 'inputTokens', 'model', 'outputTokens', 'projectId', 'provider', 'requestId', 'status', 'userId']);
    });

    it('raspunsul AI nu se pastreaza in idempotency_keys; reluarea cu aceeasi cheie = 409 fara alt apel', async () => {
      const key = randomUUID();
      const a = await propose(req.slotId, req.roomId, f.users.OWNER, 'fronturi MDF', key);
      expect(a.status).toBe(201);
      const row = await prisma.idempotencyKey.findFirstOrThrow({ where: { key } });
      expect(row.responseBody).toBeNull();
      const b = await propose(req.slotId, req.roomId, f.users.OWNER, 'fronturi MDF', key);
      expect([b.status, code(b)]).toEqual([409, 'IDEMPOTENCY_CONFLICT']);
      expect(claude.calls).toHaveLength(1);
    });

    it('al doilea „Adauga” nu dubleaza; semnatura schimbata / alta firma → 400', async () => {
      const again = await importAll(proposal, { claimSlotId: req.slotId }, f.users.OWNER);
      expect((again.json as unknown as QuotingImportResultDto).added).toBe(0);
      const tampered = structuredClone(proposal);
      tampered.response.camere[0].pereti[0].corpuri[0].latimeMm = 9999;
      const bad = await importAll(tampered, { claimSlotId: req.slotId }, f.users.OWNER);
      expect([bad.status, code(bad)]).toEqual([400, 'QUOTING_AI_PROPOSAL_INVALID']);
      const other = await firm(10);
      const foreign = await importAll(proposal, { claimSlotId: req.slotId }, other.users.OWNER);
      expect(foreign.status).toBeGreaterThanOrEqual(400);
    });

    it('anularea lotului scoate corpurile si camera AI; starea surselor nu le arata „disparute”', async () => {
      const src = (await http('GET', `/projects/${projectId}/request-sources`, f.users.OWNER)).json as unknown as QuotingRequestSourcesDto;
      expect(src.sources.filter((s) => s.key.startsWith('ai:')).map((s) => s.status)).toEqual(Array(5).fill('ADDED'));
      const u = await http('POST', `/projects/${projectId}/import/${batchId}/undo`, f.users.OWNER, {});
      expect(u.status).toBe(201);
      const project = await prisma.quotingProject.findUniqueOrThrow({ where: { id: projectId } });
      const draft = project.draft as { camere: Record<string, unknown>[]; corpuri: Record<string, unknown>[] };
      expect(draft.corpuri).toHaveLength(0);
      expect(draft.camere.filter((c) => String(c.id).startsWith('ai-'))).toHaveLength(0);

      // adaugata din nou si redenumita de firma: anularea scoate corpurile, dar camera ramane a firmei
      const again = (await importAll(proposal, { claimSlotId: req.slotId }, f.users.OWNER)).json as unknown as QuotingImportResultDto;
      expect(again.added).toBe(5);
      const row = await prisma.quotingProject.findUniqueOrThrow({ where: { id: projectId } });
      const mine = row.draft as typeof draft;
      const renamed = { ...mine, camere: mine.camere.map((c) => (String(c.id).startsWith('ai-') ? { ...c, nume: 'Bucătăria mare' } : c)) };
      expect((await http('PUT', `/projects/${projectId}`, f.users.OWNER, { draft: renamed }, { 'if-match': `"${row.draftRevision}"` })).status).toBe(200);
      expect((await http('POST', `/projects/${projectId}/import/${again.batchId}/undo`, f.users.OWNER, {})).status).toBe(201);
      const left = (await prisma.quotingProject.findUniqueOrThrow({ where: { id: projectId } })).draft as typeof draft;
      expect([left.corpuri.length, left.camere.filter((c) => String(c.id).startsWith('ai-')).map((c) => c.nume)]).toEqual([0, ['Bucătăria mare']]);
    });

    it('D-OR-13: cu comutatorul din Admin pornit pleaca si poza clientului', async () => {
      await prisma.systemSetting.update({ where: { key: 'quoting_ai_client_photos_enabled' }, data: { value: 'true' } });
      try {
        const r = await propose(req.slotId, req.roomId, f.users.OWNER);
        expect(r.status).toBe(201);
        expect(claude.calls[0].images).toHaveLength(1);
        expect((r.json as unknown as QuotingAiProposalDto).clientPhotosSent).toBe(true);
        const ev = await prisma.aiUsageEvent.findUniqueOrThrow({ where: { id: (r.json as unknown as QuotingAiProposalDto).readId } });
        expect(ev.attachmentIds).toEqual([req.photoId]);
      } finally {
        await prisma.systemSetting.update({ where: { key: 'quoting_ai_client_photos_enabled' }, data: { value: 'false' } });
      }
    });
  });

  describe('limita lunara si restituirea', () => {
    it('la limita: 403 PLAN_LIMIT_REACHED, fara apel la Claude, eveniment REFUSED_LIMIT', async () => {
      const f = await firm(1);
      const req = await kitchenRequest(f);
      expect((await propose(req.slotId, req.roomId, f.users.OWNER)).status).toBe(201);
      claude.calls = [];
      const r = await propose(req.slotId, req.roomId, f.users.OWNER);
      expect([r.status, code(r)]).toEqual([403, 'PLAN_LIMIT_REACHED']);
      expect(claude.calls).toHaveLength(0);
      expect(await prisma.aiUsageEvent.count({ where: { companyId: f.companyId, status: 'REFUSED_LIMIT' } })).toBe(1);
      expect(await usage(f.users.OWNER)).toMatchObject({ used: 1, limit: 1, enabled: true, configured: true });
    });

    it('planul fara citiri AI (Silver): 403 PLAN_FEATURE_REQUIRED, fara apel', async () => {
      const f = await firm(null);
      const req = await kitchenRequest(f);
      const r = await propose(req.slotId, req.roomId, f.users.OWNER);
      expect([r.status, code(r)]).toEqual([403, 'PLAN_FEATURE_REQUIRED']);
      expect(claude.calls).toHaveLength(0);
    });

    it.each([
      ['furnizorul cade', () => Promise.reject(new QuotingAiProviderError('UNAVAILABLE', 529)), 'UNAVAILABLE'],
      ['refuzul modelului', () => Promise.resolve({ json: null, stopReason: 'refusal', model: 'claude-opus-5-5', inputTokens: 10, outputTokens: 0 }), 'REFUSED'],
      ['raspuns taiat', () => Promise.resolve({ json: '{"descriere', stopReason: 'max_tokens', model: 'claude-opus-5-5', inputTokens: 10, outputTokens: 64000 }), 'TRUNCATED'],
      // modelele 5.6: HTTP 200, dar raspunsul nu respecta schema si se arunca
      ['schema nerespectata (5.6)', () => Promise.resolve({ json: '{"camere":[]}', stopReason: 'schema_enforcement_failed', model: 'claude-opus-5-6', inputTokens: 10, outputTokens: 5 }), 'INVALID_RESPONSE'],
      ['raspuns in afara schemei', () => ok({ camere: 'nu' }), 'INVALID_RESPONSE'],
    ] as const)('%s: 503 AI_PROVIDER_UNAVAILABLE, citirea se restituie, eveniment FAILED', async (_n, step, reason) => {
      const f = await firm(2);
      const req = await kitchenRequest(f);
      claude.next.push(step as () => Promise<QuotingAiResult>);
      const r = await propose(req.slotId, req.roomId, f.users.OWNER);
      expect([r.status, code(r)]).toEqual([503, 'AI_PROVIDER_UNAVAILABLE']);
      expect(((r.json?.error as Record<string, unknown>)?.details as Record<string, unknown>)?.reason).toBe(reason);
      expect((await usage(f.users.OWNER)).used).toBe(0);
      expect(await prisma.aiUsageEvent.count({ where: { companyId: f.companyId, status: 'FAILED' } })).toBe(1);
    });

    // D-OR-41: dupa limita lunii o citire ia trei mesaje cumparate (setarea din Admin), iar la esec le pune inapoi
    it('mesajele cumparate: citirea ia trei, esecul le da inapoi, cu doua ramase nu mai porneste', async () => {
      const f = await firm(0);
      const req = await kitchenRequest(f);
      await prisma.companyAiWallet.create({ data: { companyId: f.companyId, balance: 5 } });
      claude.next.push(() => Promise.reject(new QuotingAiProviderError('UNAVAILABLE', 529)));
      expect((await propose(req.slotId, req.roomId, f.users.OWNER)).status).toBe(503);
      expect((await usage(f.users.OWNER)).pack).toEqual({ balance: 5, perUse: 3, canBuy: false });
      const good = await propose(req.slotId, req.roomId, f.users.OWNER);
      const p = good.json as unknown as QuotingAiProposalDto;
      expect([good.status, p.usage]).toEqual([201, expect.objectContaining({ enabled: true, limit: 0, used: 0, pack: { balance: 2, perUse: 3, canBuy: false } })]);
      const moves = await prisma.aiMessageTransaction.findMany({ where: { companyId: f.companyId }, orderBy: { createdAt: 'asc' } });
      expect(moves.map((t) => [t.type, t.amount])).toEqual([['USE', 3], ['REFUND', 3], ['USE', 3]]);
      expect(moves[2].usageId).toBe(p.readId);
      const calls = claude.calls.length;
      const refused = await propose(req.slotId, req.roomId, f.users.OWNER);
      expect([refused.status, (refused.json?.error as Record<string, unknown>)?.details]).toEqual([403, expect.objectContaining({ packBalance: 2, packPerUse: 3 })]);
      expect(claude.calls.length).toBe(calls);
    });

    it('propunerea care nu ar fi o ciorna valida: 503 INVALID_RESPONSE, citirea restituita (nu se numara o citire nefolosibila)', async () => {
      const f = await firm(2);
      const req = await kitchenRequest(f);
      const spy = jest.spyOn(app.get(QuotingProjectsService), 'validateDraft').mockImplementationOnce(() => {
        throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'x' });
      });
      try {
        const r = await propose(req.slotId, req.roomId, f.users.OWNER);
        expect([r.status, ((r.json?.error as Record<string, unknown>)?.details as Record<string, unknown>)?.reason]).toEqual([503, 'INVALID_RESPONSE']);
        expect((await usage(f.users.OWNER)).used).toBe(0);
      } finally {
        spy.mockRestore();
      }
    });

    it('restituirea pica o data: se reia; „nu s-a numarat” doar cu contorul inapoi; un singur eveniment FAILED', async () => {
      const f = await firm(2);
      const req = await kitchenRequest(f);
      claude.next.push(() => Promise.reject(new QuotingAiProviderError('UNAVAILABLE', 529)));
      const spy = jest.spyOn(app.get(EntitlementsService), 'refund').mockRejectedValueOnce(new Error('db blip'));
      try {
        const r = await propose(req.slotId, req.roomId, f.users.OWNER);
        expect([r.status, code(r)]).toEqual([503, 'AI_PROVIDER_UNAVAILABLE']);
        expect((await usage(f.users.OWNER)).used).toBe(0);
        expect(await prisma.aiUsageEvent.count({ where: { companyId: f.companyId, status: 'FAILED' } })).toBe(1);
      } finally {
        spy.mockRestore();
      }
    });

    it('fallback-ul de pe server: evenimentul si propunerea poarta modelul care a raspuns', async () => {
      const f = await firm(2);
      const req = await kitchenRequest(f);
      claude.next.push(() => Promise.resolve({ json: JSON.stringify(AI_KITCHEN_FIXTURE), stopReason: 'end_turn', model: 'claude-opus-4-8', inputTokens: 2100, outputTokens: 60 }));
      const r = await propose(req.slotId, req.roomId, f.users.OWNER);
      const p = r.json as unknown as QuotingAiProposalDto;
      expect([r.status, p.model]).toEqual([201, 'claude-opus-4-8']);
      const ev = await prisma.aiUsageEvent.findUniqueOrThrow({ where: { id: p.readId } });
      expect([ev.model, ev.inputTokens, ev.outputTokens]).toEqual(['claude-opus-4-8', 2100, 60]);
    });

    it('locul eliberat / locul altei firme: 403 QUOTING_REQUEST_NOT_CLAIMED, fara consum si fara apel; si la „Adauga”', async () => {
      const f = await firm(3);
      const req = await kitchenRequest(f);
      const good = await propose(req.slotId, req.roomId, f.users.OWNER);
      expect(good.status).toBe(201);
      const calls = claude.calls.length;
      const other = await firm(3);
      const foreign = await propose(req.slotId, req.roomId, other.users.OWNER);
      expect([foreign.status, code(foreign)]).toEqual([403, 'QUOTING_REQUEST_NOT_CLAIMED']);
      expect((await usage(other.users.OWNER)).used).toBe(0);
      const foreignImport = await importAll(good.json as unknown as QuotingAiProposalDto, { claimSlotId: req.slotId }, other.users.OWNER);
      expect(foreignImport.status).toBe(400); // semnatura e a altei firme: refuzata inainte de loc
      await prisma.claimSlot.update({ where: { id: req.slotId }, data: { status: 'WITHDRAWN_VOLUNTARY' } });
      const released = await propose(req.slotId, req.roomId, f.users.OWNER);
      expect([released.status, code(released)]).toEqual([403, 'QUOTING_REQUEST_NOT_CLAIMED']);
      expect((await usage(f.users.OWNER)).used).toBe(1);
      const lateImport = await importAll(good.json as unknown as QuotingAiProposalDto, { claimSlotId: req.slotId }, f.users.OWNER);
      expect([lateImport.status, code(lateImport)]).toEqual([403, 'QUOTING_REQUEST_NOT_CLAIMED']);
      expect(claude.calls.length).toBe(calls);
    });

    it('raspunsul la extremele schemei (200 de corpuri, cote 20 m, 50 de usi / sertare) trece si se poate adauga', async () => {
      const f = await firm(2);
      const req = await kitchenRequest(f);
      const big = structuredClone(AI_KITCHEN_FIXTURE);
      big.camere[0].pereti = Array.from({ length: 5 }, (_, w) => ({
        eticheta: `P${w + 1}`, lungimeMm: 20_000, legatDreapta: -1,
        corpuri: Array.from({ length: 40 }, () => aiCabinet({ tip: 'buc_baza', latimeMm: 20_000, inaltimeMm: 20_000, adancimeMm: 20_000, cantitate: 100, usi: 50, sertare: 50, polite: 50 })),
      }));
      claude.next.push(() => ok(big));
      const r = await propose(req.slotId, req.roomId, f.users.OWNER);
      expect([r.status, r.text.slice(0, 200)]).toEqual([201, r.text.slice(0, 200)]);
      const p = r.json as unknown as QuotingAiProposalDto;
      expect(allKeys(p)).toHaveLength(200);
      const imp = await importAll(p, { claimSlotId: req.slotId }, f.users.OWNER);
      expect([imp.status, (imp.json as unknown as QuotingImportResultDto).added]).toEqual([201, 200]);
    });

    it('modelul din Admin: cel ales pleaca; o valoare din afara listei (scrisa direct in baza) cade pe implicit', async () => {
      const f = await firm(3);
      const req = await kitchenRequest(f);
      const set = (value: string) => prisma.systemSetting.upsert({ where: { key: 'quoting_ai_model' }, create: { key: 'quoting_ai_model', value }, update: { value } });
      try {
        await set('claude-sonnet-5-5');
        expect((await propose(req.slotId, req.roomId, f.users.OWNER)).status).toBe(201);
        await set('model-inventat');
        expect((await propose(req.slotId, req.roomId, f.users.OWNER)).status).toBe(201);
        expect(claude.calls.map((c) => c.model)).toEqual(['claude-sonnet-5-5', 'claude-opus-5-5']);
      } finally {
        await set('claude-opus-5-5');
      }
    });

    it('fara cheia platformei: 503 NOT_CONFIGURED, nimic consumat, niciun apel', async () => {
      const f = await firm(2);
      const req = await kitchenRequest(f);
      claude.key = false;
      const r = await propose(req.slotId, req.roomId, f.users.OWNER);
      expect([r.status, code(r)]).toEqual([503, 'AI_PROVIDER_UNAVAILABLE']);
      expect(claude.calls).toHaveLength(0);
      expect((await usage(f.users.OWNER)).used).toBe(0);
    });

    it('apeluri simultane: limita 2, cinci cereri deodata → exact doua apeluri la Claude, contorul 2', async () => {
      const f = await firm(2);
      const req = await kitchenRequest(f);
      claude.delayMs = 300;
      const all = await Promise.all([0, 1, 2, 3, 4].map(() => propose(req.slotId, req.roomId, f.users.OWNER)));
      expect(all.map((r) => r.status).sort()).toEqual([201, 201, 403, 403, 403]);
      expect(claude.calls).toHaveLength(2);
      expect((await usage(f.users.OWNER)).used).toBe(2);
    });
  });

  describe('schita firmei, in proiect', () => {
    it('citirea unei schite SAFE a proiectului; o schita a altui proiect / nescanata → 400 fara consum', async () => {
      const f = await firm(5);
      const req = await kitchenRequest(f);
      // proiectul preluarii, creat de un prim „Adauga”
      const p = (await propose(req.slotId, req.roomId, f.users.OWNER)).json as unknown as QuotingAiProposalDto;
      const projectId = ((await importAll(p, { claimSlotId: req.slotId }, f.users.OWNER)).json as unknown as QuotingImportResultDto).projectId;
      const sketch = await prisma.attachment.create({ data: { entityType: 'QUOTING_PROJECT', entityId: projectId, filename: 'schita.png', mimeType: 'image/png', sizeBytes: png.length, storageKey: `quoting_project/${projectId}/s.png`, status: 'SAFE' } });
      const pending = await prisma.attachment.create({ data: { entityType: 'QUOTING_PROJECT', entityId: projectId, filename: 'schita2.png', mimeType: 'image/png', sizeBytes: png.length, storageKey: `quoting_project/${projectId}/s2.png`, status: 'PENDING_SCAN' } });
      const before = (await usage(f.users.OWNER)).used;
      const bad = await http('POST', '/ai/sketch-reads', f.users.OWNER, { projectId, attachmentIds: [pending.id], note: '' }, { 'idempotency-key': randomUUID() });
      expect([bad.status, code(bad)]).toEqual([400, 'QUOTING_SKETCH_INVALID']);
      expect((await usage(f.users.OWNER)).used).toBe(before);
      claude.calls = [];
      const r = await http('POST', '/ai/sketch-reads', f.users.EMPLOYEE_MANAGED, { projectId, attachmentIds: [sketch.id], note: 'Fronturi PAL sus, MDF jos' }, { 'idempotency-key': randomUUID() });
      expect([r.status, r.text.slice(0, 200)]).toEqual([201, r.text.slice(0, 200)]);
      expect(claude.calls[0].images).toHaveLength(1);
      const read = r.json as unknown as QuotingAiProposalDto;
      const imp = await importAll(read, { projectId }, f.users.EMPLOYEE_MANAGED);
      expect((imp.json as unknown as QuotingImportResultDto).added).toBe(5);
      // propunerea unui proiect nu intra in altul
      const wrong = await importAll(read, { claimSlotId: req.slotId }, f.users.OWNER);
      expect([wrong.status, code(wrong)]).toEqual([400, 'QUOTING_AI_PROPOSAL_INVALID']);
      const list = await http('GET', `/projects/${projectId}/sketches`, f.users.OWNER);
      expect((list.json as { items: { id: string }[] }).items.map((i) => i.id).sort()).toEqual([sketch.id, pending.id].sort());
      await prisma.attachment.deleteMany({ where: { entityId: projectId } });
    });
  });
});
