import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { ServiceUnavailableException, type INestApplication } from '@nestjs/common';
import { ERROR_CODES } from '@marketplace/shared';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerModule } from '@nestjs/throttler';
import { sampleKitchenL } from '@marketplace/pricing';
import type { Chat3dResultDto, Chat3dUsageDto } from '@marketplace/shared';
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
import { QuotingProjectsService } from '../quoting-projects.service';
import { QuotingController } from '../quoting.controller';
import { QUOTING_AI_CLIENT, QuotingAiProviderError, type QuotingAiCall, type QuotingAiClient, type QuotingAiResult } from './quoting-ai.client';
import { QuotingAiController } from './quoting-ai.controller';
import { QuotingAiService } from './quoting-ai.service';
import { QuotingChat3dService } from './quoting-chat3d.service';
import { QuotingEngineService } from '../engine/quoting-engine.service';
import { testEngineService } from '../../../test/engine-inline';

// OR-7c pe PostgreSQL real, prin HTTP, cu un client Claude FALS (raspunsuri inregistrate; niciun apel real):
//  - un mesaj = o operatie aplicata pe server; ciorna noua se intoarce, NU se salveaza (interfata o pune ca editare);
//  - operatie invalida → nimic aplicat, motivul; mesajul ramane numarat (raspunsul AI a venit);
//  - limita AI_3D_CHAT pe luna, separata de citirile de schite: la limita 403 fara apel la Claude; esecul furnizorului
//    si raspunsul fara schema se restituie; corect si la apeluri simultane;
//  - la Claude pleaca doar datele proiectului: fara contactele clientului, fara preturi / costuri / linii extra.
jest.setTimeout(300_000);

const url = testDatabaseUrl();
const DAY = 86_400_000;
const SECRET = 'test-secret-or7c-' + 'x'.repeat(32);
const CANARY_PHONE = '0722 123 456';
const CANARY_EMAIL = 'client.proba@example.test';
const CANARY_PRICE = '987654.32';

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
    return reply('Am inteles.', []);
  }
}
type AnyRec = Record<string, unknown>;
const OP = { corpId: '', bucata: 0, deplasareMm: 0, langaCorpId: '', latura: '', pereteId: '', distantaDeLaStangaMm: -1, tip: '', cameraId: '', nume: '', latimeMm: 0, inaltimeMm: 0, adancimeMm: 0, rol: '', materialId: '', coloane: [] };
const opOf = (o: AnyRec) => ({ ...OP, ...o });
const reply = (raspuns: string, operatii: AnyRec[]): Promise<QuotingAiResult> =>
  Promise.resolve({ json: JSON.stringify({ raspuns, operatii: operatii.map(opOf) }), stopReason: 'end_turn', model: 'claude-opus-5-5', inputTokens: 900, outputTokens: 120 });

(url ? describe : describe.skip)('Ofertare Rapida (OR-7c) chatul AI pe 3D, prin HTTP', () => {
  const prisma = new PrismaService(url ? { datasources: { db: { url } } } : undefined);
  const claude = new FakeClaude();
  let app: INestApplication;
  let base = '';
  const companies: string[] = [];
  const users: string[] = [];
  const plans: string[] = [];
  const tag = randomUUID().slice(0, 8);
  const baza = syntheticExports().find((e) => e.variant === 'baza')!;

  async function user() {
    const u = await prisma.user.create({ data: { email: `${randomUUID()}@example.test`, name: 'Membru de probă', role: 'COMPANY_USER', passwordHash: 'test' } });
    users.push(u.id);
    return u.id;
  }
  async function plan(chatLimit: number | null) {
    const p = await prisma.subscriptionPlan.create({
      data: {
        code: `OR7C_${tag}_${plans.length}`.toUpperCase(), priceRon: 1, includedCredits: 0, isActive: false,
        features: {
          create: [
            { featureKey: 'QUOTING_TOOL', enabled: true, limitValue: null },
            { featureKey: 'AI_SKETCH_READS', enabled: true, limitValue: 50 },
            ...(chatLimit === null ? [] : [{ featureKey: 'AI_3D_CHAT', enabled: true, limitValue: chatLimit }]),
          ],
        },
      },
    });
    plans.push(p.id);
    return p.id;
  }
  async function firm(chatLimit: number | null = 10) {
    const c = await prisma.company.create({
      data: { name: `Firma de probă OR-7c ${tag}`, cui: randomUUID(), regComNumber: 'test', addressText: 'test', county: 'test', city: 'test', lat: 44.4, lng: 26.1, status: 'APPROVED' },
    });
    companies.push(c.id);
    const ids: Record<CompanyMemberRole, string> = { OWNER: '', MANAGER: '', EMPLOYEE_TRUSTED: '', EMPLOYEE_MANAGED: '' };
    for (const role of Object.keys(ids) as CompanyMemberRole[]) {
      ids[role] = await user();
      await prisma.companyMember.create({ data: { companyId: c.id, userId: ids[role], role } });
    }
    await importOfertareRapida(prisma, { companyId: c.id, data: baza.data, dryRun: false, today: GOLDEN_TODAY });
    await prisma.subscription.create({ data: { companyId: c.id, planId: await plan(chatLimit), status: 'ACTIVE', expiresAt: new Date(Date.now() + DAY) } });
    return { companyId: c.id, users: ids };
  }
  type Firm = Awaited<ReturnType<typeof firm>>;

  /** ciorna de test: bucataria in L + santinele (contacte in nume si note, o linie extra cu pret) */
  function kitchenDraft(): AnyRec {
    const d = sampleKitchenL() as unknown as AnyRec;
    const corpuri = d.corpuri as AnyRec[];
    corpuri[1] = { ...corpuri[1], nume: `Chiuvetă ${CANARY_PHONE}`, nota: `sunați la ${CANARY_EMAIL}` };
    return { ...d, note: `Client: ${CANARY_EMAIL}`, extra: [{ nume: 'Transport special', cant: 1, pret: Number(CANARY_PRICE) }] };
  }

  const http = async (method: string, path: string, who: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(`${base}/quoting${path}`, {
      method,
      headers: { 'content-type': 'application/json', 'x-test-user': who, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, text, json: text ? (JSON.parse(text) as AnyRec) : null };
  };
  const code = (r: { json: AnyRec | null }) => ((r.json?.error as AnyRec | undefined)?.code ?? r.json?.code) as string | undefined;
  const send = (projectId: string, who: string, draft: AnyRec, message = 'mută corpul de 50 cm la dreapta cu 10 cm', key = randomUUID()) =>
    http('POST', `/projects/${projectId}/ai/chat3d`, who, { message, draft, roomId: 'bucatarie-l' }, { 'idempotency-key': key });
  const usage = async (who: string) => (await http('GET', '/ai/chat3d/usage', who)).json as unknown as Chat3dUsageDto;
  const events = (companyId: string) => prisma.aiUsageEvent.findMany({ where: { companyId }, orderBy: { createdAt: 'asc' } });
  async function project(f: Firm) {
    const r = await http('POST', '/projects', f.users.OWNER, {
      title: 'Proiect de probă', draft: kitchenDraft(),
    });
    expect([r.status, r.text.slice(0, 300)]).toEqual([201, r.text.slice(0, 300)]);
    const id = String(r.json!.id);
    const got = await http('GET', `/projects/${id}`, f.users.OWNER);
    return { id, draft: got.json!.draft as AnyRec };
  }

  beforeAll(async () => {
    const uploads = { listForEntity: async () => [], listForEntities: async () => new Map(), relink: async () => [], toAttachmentDtos: async () => [], presign: jest.fn(), confirm: jest.fn(), remove: jest.fn() };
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
      controllers: [QuotingController, QuotingAiController],
      providers: [
        { provide: PrismaService, useValue: prisma },
        { provide: AuditService, useValue: { log: jest.fn(), record: jest.fn() } },
        { provide: QuotesService, useValue: quotes },
        { provide: UploadsService, useValue: uploads },
        { provide: StorageService, useValue: {} },
        { provide: EventBusService, useValue: { publish: jest.fn(async () => undefined) } },
        { provide: ConfigService, useValue: { get: (k: string) => (k === 'JWT_ACCESS_SECRET' ? SECRET : undefined), getOrThrow: (k: string) => (k === 'JWT_ACCESS_SECRET' ? SECRET : (() => { throw new Error(k); })()) } },
        { provide: QUOTING_AI_CLIENT, useValue: claude },
        // citirile de schite (OR-5) nu sunt folosite aici
        { provide: QuotingAiService, useValue: {} },
        SettingsService,
        EntitlementsService,
        AiMessagesService,
        CatalogResolverService,
        QuotingCatalogService,
        QuotingProjectsService,
        // PR-1: piscina de calcul (configuratia implicita), oprita la app.close()
        { provide: QuotingEngineService, useFactory: testEngineService },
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
  });

  afterAll(async () => {
    await app?.close();
    await prisma.company.deleteMany({ where: { id: { in: companies } } });
    await prisma.idempotencyKey.deleteMany({ where: { userId: { in: users } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.subscriptionPlanFeature.deleteMany({ where: { planId: { in: plans } } });
    await prisma.subscriptionPlan.deleteMany({ where: { id: { in: plans } } });
    await prisma.$disconnect();
  });

  beforeEach(() => {
    claude.calls = [];
    claude.next = [];
    claude.key = true;
    claude.delayMs = 0;
  });

  describe('un mesaj aplicat, refuzat, numarat', () => {
    let f: Firm;
    let p: Awaited<ReturnType<typeof project>>;
    beforeAll(async () => {
      f = await firm(10);
      p = await project(f);
    });

    it('contorul: AI_3D_CHAT separat de citirile de schite, cheia pusa', async () => {
      expect(await usage(f.users.EMPLOYEE_MANAGED)).toMatchObject({ enabled: true, limit: 10, used: 0, configured: true });
    });

    it('„redimensioneaza corpul de baza la 700”: ciorna noua intoarsa, nesalvata; un apel, un mesaj numarat', async () => {
      claude.next.push(() => reply('Am îngustat corpul la 70 cm.', [{ op: 'REDIMENSIONEAZA', corpId: 'k-b2', latimeMm: 700 }]));
      const r = await send(p.id, f.users.OWNER, p.draft, 'corpul de 90 sa fie de 70');
      expect([r.status, r.text.slice(0, 300)]).toEqual([201, r.text.slice(0, 300)]);
      const out = r.json as unknown as Chat3dResultDto;
      expect(out).toMatchObject({ status: 'APPLIED', refusal: null, reply: 'Am îngustat corpul la 70 cm.', usage: { used: 1, limit: 10 } });
      expect(out.ops).toEqual([{ op: 'REDIMENSIONEAZA', cabinetId: 'k-b2', label: 'Corp bază cu uși' }]);
      expect(((out.draft as unknown as AnyRec).corpuri as AnyRec[]).find((c) => c.id === 'k-b2')).toMatchObject({ latime: 700 });
      expect(claude.calls).toHaveLength(1);
      // nesalvata: proiectul din baza are tot 900
      const stored = await prisma.quotingProject.findUniqueOrThrow({ where: { id: p.id } });
      expect(((stored.draft as AnyRec).corpuri as AnyRec[]).find((c) => c.id === 'k-b2')).toMatchObject({ latime: 900 });
      // citirile de schite nu s-au atins
      expect(await app.get(EntitlementsService).usage(f.companyId, 'AI_SKETCH_READS')).toMatchObject({ enabled: true, limit: 50, used: 0 });
      const ev = await events(f.companyId);
      expect(ev.map((e) => [e.featureKey, e.status])).toEqual([['AI_3D_CHAT', 'SUCCEEDED']]);
      expect(ev[0]).toMatchObject({ id: out.id, projectId: p.id, inputTokens: 900, outputTokens: 120 });
    });

    it('la Claude pleaca doar proiectul: fara contactele clientului, preturi, linii extra, note', async () => {
      await send(p.id, f.users.OWNER, p.draft, `mută frigiderul; sunați-mă la ${CANARY_PHONE}`);
      const sent = claude.calls[0];
      expect(sent.images).toEqual([]);
      for (const leak of ['0722', '123 456', 'client.proba', CANARY_PRICE, '987654', 'Transport special', 'pretUnitar']) {
        expect([leak, sent.text.includes(leak), sent.system.includes(leak)]).toEqual([leak, false, false]);
      }
      // dar proiectul pleaca: corpurile, peretii, materialele firmei
      expect(sent.text).toContain('k-b2');
      expect(sent.text).toContain('frigiderul');
    });

    it('operatie invalida: nimic aplicat, motivul; mesajul ramane numarat', async () => {
      const before = (await usage(f.users.OWNER)).used;
      claude.next.push(() => reply('Mut corpul.', [{ op: 'REDIMENSIONEAZA', corpId: 'k-b2', latimeMm: 700 }, { op: 'MUTA', corpId: 'k-a1', langaCorpId: 'k-b3', latura: 'DREAPTA' }]));
      const r = await send(p.id, f.users.EMPLOYEE_MANAGED, p.draft);
      expect(r.status).toBe(201);
      const out = r.json as unknown as Chat3dResultDto;
      expect(out).toMatchObject({ status: 'REFUSED', draft: null, ops: [], refusal: { index: 1, op: 'MUTA', reason: 'NOT_MOVABLE', cabinetId: 'k-a1' } });
      expect(out.usage.used).toBe(before + 1);
    });

    it('angajatul fara costuri (setarea firmei oprita): trimite ciorna ascunsa, primeste liniile extra fara pret, nimic stocat pierdut', async () => {
      await prisma.company.update({ where: { id: f.companyId }, data: { quotingManagedSeeCosts: false } });
      try {
        // ciorna asa cum o vede angajatul (GET): liniile extra fara `pret`
        const got = await http('GET', `/projects/${p.id}`, f.users.EMPLOYEE_MANAGED);
        expect(got.status).toBe(200);
        expect(got.text).not.toContain(CANARY_PRICE);
        const seen = (got.json as AnyRec).draft as AnyRec;
        expect((seen.extra as AnyRec[]).map((l) => 'pret' in l)).toEqual([false]);
        claude.next.push(() => reply('Gata.', [{ op: 'REDIMENSIONEAZA', corpId: 'k-b3', latimeMm: 450 }]));
        const r = await send(p.id, f.users.EMPLOYEE_MANAGED, seen);
        expect(r.status).toBe(201);
        expect(r.text).not.toContain(CANARY_PRICE);
        const out = r.json as unknown as Chat3dResultDto;
        expect(out.status).toBe('APPLIED');
        const extra = (out.draft as AnyRec).extra as AnyRec[];
        expect(extra.map((l) => [l.nume, 'pret' in l])).toEqual([['Transport special', false]]);
        expect(((out.draft as AnyRec).corpuri as AnyRec[]).find((c) => c.id === 'k-b3')).toMatchObject({ latime: 450 });
        // nimic salvat: linia stocata (cu pret) ramane
        const stored = (await prisma.quotingProject.findUniqueOrThrow({ where: { id: p.id } })).draft as AnyRec;
        expect((stored.extra as AnyRec[])[0]).toMatchObject({ pret: Number(CANARY_PRICE) });
      } finally {
        await prisma.company.update({ where: { id: f.companyId }, data: { quotingManagedSeeCosts: true } });
      }
    });

    it('esecul furnizorului si raspunsul fara schema: 503, mesajul restituit, eveniment FAILED', async () => {
      const before = (await usage(f.users.OWNER)).used;
      claude.next.push(() => Promise.reject(new QuotingAiProviderError('UNAVAILABLE')));
      const down = await send(p.id, f.users.OWNER, p.draft);
      expect([down.status, code(down)]).toEqual([503, 'AI_PROVIDER_UNAVAILABLE']);
      claude.next.push(() => Promise.resolve({ json: '{"raspuns":"x","operatii":[{"op":"ZBOARA"}]}', stopReason: 'end_turn', model: 'claude-opus-5-5', inputTokens: 1, outputTokens: 1 }));
      const bad = await send(p.id, f.users.OWNER, p.draft);
      expect([bad.status, code(bad)]).toEqual([503, 'AI_PROVIDER_UNAVAILABLE']);
      claude.next.push(() => Promise.resolve({ json: '', stopReason: 'refusal', model: 'claude-opus-5-5', inputTokens: 1, outputTokens: 0 }));
      expect((await send(p.id, f.users.OWNER, p.draft)).status).toBe(503);
      claude.next.push(() => Promise.resolve({ json: '{"raspuns":"x","operatii":[]}', stopReason: 'schema_enforcement_failed', model: 'claude-opus-5-6', inputTokens: 1, outputTokens: 1 }));
      expect((await send(p.id, f.users.OWNER, p.draft)).status).toBe(503);
      expect((await usage(f.users.OWNER)).used).toBe(before);
      const failed = (await events(f.companyId)).filter((e) => e.status === 'FAILED');
      expect(failed.length).toBe(4);
    });

    it('fara cheie: 503 fara consum si fara apel', async () => {
      const before = (await usage(f.users.OWNER)).used;
      claude.key = false;
      const r = await send(p.id, f.users.OWNER, p.draft);
      expect([r.status, code(r)]).toEqual([503, 'AI_PROVIDER_UNAVAILABLE']);
      expect(claude.calls).toHaveLength(0);
      claude.key = true;
      expect((await usage(f.users.OWNER)).used).toBe(before);
    });

    it('mesaj gol sau prea lung: 400 fara consum', async () => {
      expect((await send(p.id, f.users.OWNER, p.draft, '   ')).status).toBe(400);
      expect((await send(p.id, f.users.OWNER, p.draft, 'x'.repeat(1001))).status).toBe(400);
      expect(claude.calls).toHaveLength(0);
    });
  });

  /* PR-1 (docs/20 §PR-1 regula 5): piscina de calcul ocupata — inainte de consum nimic numarat; dupa raspunsul AI consumul
     se restituie (si cand restituirea pica de doua ori, raspunsul ramane 503-ul piscinei) */
  describe('PR-1: serverul de calcul ocupat', () => {
    const busy = () => new ServiceUnavailableException({ code: ERROR_CODES.QUOTING_ENGINE_BUSY, message: 'busy', details: { reason: 'QUEUE_FULL', retryAfterSec: 5 } });
    afterEach(() => jest.restoreAllMocks());

    it('ocupat inainte de Claude: 503, fara apel, fara consum', async () => {
      const f = await firm(5);
      const p = await project(f);
      jest.spyOn(app.get(QuotingEngineService), 'geometry').mockRejectedValue(busy());
      const r = await send(p.id, f.users.OWNER, p.draft);
      expect([r.status, (r.json as AnyRec).error]).toEqual([503, expect.objectContaining({ code: ERROR_CODES.QUOTING_ENGINE_BUSY })]);
      expect(claude.calls).toHaveLength(0);
      expect((await usage(f.users.OWNER)).used).toBe(0);
    });

    it('ocupat dupa raspunsul AI: 503, consumul restituit, evenimentul ramane SUCCEEDED; restituirea care pica de doua ori nu schimba raspunsul', async () => {
      const f = await firm(5);
      const p = await project(f);
      const engine = app.get(QuotingEngineService);
      const real = engine.geometry.bind(engine);
      let calls = 0;
      jest.spyOn(engine, 'geometry').mockImplementation((...a: Parameters<typeof real>) => (++calls > 1 ? Promise.reject(busy()) : real(...a)));
      claude.next.push(() => reply('Am îngustat corpul.', [{ op: 'REDIMENSIONEAZA', corpId: 'k-b2', latimeMm: 700 }]));
      const r = await send(p.id, f.users.OWNER, p.draft, 'corpul de 90 sa fie de 70');
      expect([r.status, (r.json as AnyRec).error]).toEqual([503, expect.objectContaining({ code: ERROR_CODES.QUOTING_ENGINE_BUSY })]);
      expect(claude.calls).toHaveLength(1);
      expect((await usage(f.users.OWNER)).used).toBe(0);
      expect((await events(f.companyId)).map((e) => e.status)).toEqual(['SUCCEEDED']);

      calls = 0;
      const ent = app.get(EntitlementsService);
      jest.spyOn(ent, 'refund').mockRejectedValue(new Error('db down'));
      claude.next.push(() => reply('Am îngustat corpul.', [{ op: 'REDIMENSIONEAZA', corpId: 'k-b2', latimeMm: 700 }]));
      const again = await send(p.id, f.users.OWNER, p.draft, 'corpul de 90 sa fie de 70');
      expect([again.status, (again.json as AnyRec).error]).toEqual([503, expect.objectContaining({ code: ERROR_CODES.QUOTING_ENGINE_BUSY })]);
      expect(ent.refund).toHaveBeenCalledTimes(2);
      // D-OR-41: cu restituirea cazuta nu se scrie SUCCEEDED, ca verificarea orara sa poata da inapoi mesajele cumparate
      expect((await events(f.companyId)).map((e) => e.status)).toEqual(['SUCCEEDED']);
    });

    it('D-OR-41: mesajul cumparat se intoarce si cand restituirea pica: din ora in ora, o singura data', async () => {
      const f = await firm(0);
      const p = await project(f);
      await prisma.companyAiWallet.create({ data: { companyId: f.companyId, balance: 4 } });
      const engine = app.get(QuotingEngineService);
      const real = engine.geometry.bind(engine);
      let calls = 0;
      jest.spyOn(engine, 'geometry').mockImplementation((...a: Parameters<typeof real>) => (++calls > 1 ? Promise.reject(busy()) : real(...a)));
      const ai = app.get(AiMessagesService);
      jest.spyOn(ai, 'refund').mockRejectedValue(new Error('db down'));
      claude.next.push(() => reply('Am îngustat corpul.', [{ op: 'REDIMENSIONEAZA', corpId: 'k-b2', latimeMm: 700 }]));
      expect((await send(p.id, f.users.OWNER, p.draft, 'corpul de 90 sa fie de 70')).status).toBe(503);
      expect(ai.refund).toHaveBeenCalledTimes(2);
      expect(await events(f.companyId)).toEqual([]);
      const balance = async () => (await prisma.companyAiWallet.findUniqueOrThrow({ where: { companyId: f.companyId } })).balance;
      expect(await balance()).toBe(3);
      const later = new Date(Date.now() + 3 * 3_600_000);
      await ai.refundLost(later);
      await ai.refundLost(later);
      expect(await balance()).toBe(4);
    });
  });

  describe('limita lunara', () => {
    it('la limita: 403 PLAN_LIMIT_REACHED, fara apel la Claude, eveniment REFUSED_LIMIT', async () => {
      const f = await firm(1);
      const p = await project(f);
      expect((await send(p.id, f.users.OWNER, p.draft)).status).toBe(201);
      claude.calls = [];
      const r = await send(p.id, f.users.OWNER, p.draft);
      expect([r.status, code(r)]).toEqual([403, 'PLAN_LIMIT_REACHED']);
      expect(claude.calls).toHaveLength(0);
      expect((await events(f.companyId)).map((e) => e.status)).toEqual(['SUCCEEDED', 'REFUSED_LIMIT']);
    });

    // D-OR-41: mesajele cumparate se folosesc dupa limita lunii
    describe('mesajele cumparate', () => {
      const wallet = (companyId: string, balance: number) => prisma.companyAiWallet.create({ data: { companyId, balance } });
      const balance = async (companyId: string) => (await prisma.companyAiWallet.findUniqueOrThrow({ where: { companyId } })).balance;
      const moves = async (companyId: string) => (await prisma.aiMessageTransaction.findMany({ where: { companyId }, orderBy: { createdAt: 'asc' } })).map((t) => [t.type, t.amount, t.usageId]);

      it('intai abonamentul, apoi soldul; miscarea poarta id-ul mesajului; la sold zero 403 cu cat lipseste', async () => {
        const f = await firm(1);
        const p = await project(f);
        await wallet(f.companyId, 1);
        const first = await send(p.id, f.users.OWNER, p.draft);
        expect((first.json as unknown as Chat3dResultDto).usage).toMatchObject({ used: 1, limit: 1, pack: { balance: 1, perUse: 1 } });
        const second = await send(p.id, f.users.EMPLOYEE_MANAGED, p.draft);
        const out = second.json as unknown as Chat3dResultDto;
        expect([second.status, out.usage]).toEqual([201, expect.objectContaining({ used: 1, limit: 1, pack: { balance: 0, perUse: 1, canBuy: false } })]);
        expect(await moves(f.companyId)).toEqual([['USE', 1, out.id]]);
        const third = await send(p.id, f.users.OWNER, p.draft);
        expect([third.status, (third.json as AnyRec).error]).toEqual([403, expect.objectContaining({ code: 'PLAN_LIMIT_REACHED', details: expect.objectContaining({ limit: 1, packBalance: 0, packPerUse: 1 }) })]);
        expect(claude.calls).toHaveLength(2);
      });

      it('furnizorul cazut si serverul de calcul ocupat: mesajul se intoarce in sold, o singura data', async () => {
        const f = await firm(0);
        const p = await project(f);
        await wallet(f.companyId, 3);
        claude.next.push(() => Promise.reject(new QuotingAiProviderError('UNAVAILABLE')));
        expect((await send(p.id, f.users.OWNER, p.draft)).status).toBe(503);
        expect(await balance(f.companyId)).toBe(3);

        const engine = app.get(QuotingEngineService);
        const real = engine.geometry.bind(engine);
        let calls = 0;
        const spy = jest.spyOn(engine, 'geometry').mockImplementation((...a: Parameters<typeof real>) =>
          ++calls > 1 ? Promise.reject(new ServiceUnavailableException({ code: ERROR_CODES.QUOTING_ENGINE_BUSY, message: 'busy' })) : real(...a));
        claude.next.push(() => reply('Gata.', [{ op: 'REDIMENSIONEAZA', corpId: 'k-b2', latimeMm: 700 }]));
        expect((await send(p.id, f.users.OWNER, p.draft)).status).toBe(503);
        spy.mockRestore();
        expect(await balance(f.companyId)).toBe(3);
        expect((await moves(f.companyId)).map(([type, amount]) => [type, amount])).toEqual([['USE', 1], ['REFUND', 1], ['USE', 1], ['REFUND', 1]]);
        expect((await usage(f.users.OWNER)).used).toBe(0);
      });

      it('sapte mesaje deodata, limita 2 si sold 3: trec exact cinci, soldul ajunge la zero', async () => {
        const f = await firm(2);
        const p = await project(f);
        await wallet(f.companyId, 3);
        claude.delayMs = 150;
        const who = [f.users.OWNER, f.users.MANAGER, f.users.EMPLOYEE_TRUSTED, f.users.EMPLOYEE_MANAGED, f.users.OWNER, f.users.MANAGER, f.users.EMPLOYEE_TRUSTED];
        const all = await Promise.all(who.map((u) => send(p.id, u, p.draft)));
        expect(all.map((r) => r.status).sort()).toEqual([201, 201, 201, 201, 201, 403, 403]);
        expect(await balance(f.companyId)).toBe(0);
        expect(await moves(f.companyId)).toHaveLength(3);
      });

      it('planul fara chat: 403, iar soldul ramane neatins', async () => {
        const f = await firm(null);
        const p = await project(f);
        await wallet(f.companyId, 5);
        expect((await send(p.id, f.users.OWNER, p.draft)).status).toBe(403);
        expect(await balance(f.companyId)).toBe(5);
      });
    });

    it('planul fara chat (functie lipsa): 403, fara apel', async () => {
      const f = await firm(null);
      const p = await project(f);
      expect((await usage(f.users.OWNER)).enabled).toBe(false);
      const r = await send(p.id, f.users.OWNER, p.draft);
      expect(r.status).toBe(403);
      expect(claude.calls).toHaveLength(0);
    });

    it('apeluri simultane: exact limita trece, restul 403; contorul = limita', async () => {
      const f = await firm(3);
      const p = await project(f);
      claude.delayMs = 150;
      const who = [f.users.OWNER, f.users.MANAGER, f.users.EMPLOYEE_TRUSTED, f.users.EMPLOYEE_MANAGED, f.users.OWNER, f.users.MANAGER, f.users.EMPLOYEE_TRUSTED];
      const all = await Promise.all(who.map((u) => send(p.id, u, p.draft)));
      const statuses = all.map((r) => r.status).sort();
      expect(statuses).toEqual([201, 201, 201, 403, 403, 403, 403]);
      expect(claude.calls).toHaveLength(3);
      expect((await usage(f.users.OWNER)).used).toBe(3);
    });

    it('apeluri simultane cu furnizorul cazut: toate restituite, contorul ramane 0', async () => {
      const f = await firm(2);
      const p = await project(f);
      claude.delayMs = 100;
      for (let i = 0; i < 4; i++) claude.next.push(() => Promise.reject(new QuotingAiProviderError('UNAVAILABLE')));
      const all = await Promise.all([f.users.OWNER, f.users.MANAGER, f.users.EMPLOYEE_TRUSTED, f.users.EMPLOYEE_MANAGED].map((u) => send(p.id, u, p.draft)));
      for (const r of all) expect([503, 403]).toContain(r.status);
      expect((await usage(f.users.OWNER)).used).toBe(0);
    });
  });
});
