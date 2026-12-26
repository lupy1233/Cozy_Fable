import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import zlib from 'node:zlib';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import { MAX_QUOTING_PROJECT_FILES, PLAN_FEATURE_KEYS } from '@marketplace/shared';
import type { CompanyMemberRole } from '@prisma/client';
import type { CompanyContext } from '../../../common/company-context/company-context';
import { AllExceptionsFilter } from '../../../common/filters/all-exceptions.filter';
import { CompanyApprovedGuard } from '../../../common/guards/company-approved.guard';
import { CompanyPermissionGuard } from '../../../common/guards/company-permission.guard';
import { IdempotencyInterceptor } from '../../../common/idempotency/idempotency.interceptor';
import { UserThrottlerGuard } from '../../../common/throttler/client-ip-throttler.guard';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import { StorageService } from '../../../infra/storage/storage.service';
import { testDatabaseUrl } from '../../../test/db-guard';
import { GOLDEN_TODAY, syntheticExports } from '../../../test/quoting-fixtures';
import { AuditInterceptor } from '../../audit/audit.interceptor';
import { AuditService } from '../../audit/audit.service';
import { launchPdfBrowser } from '../../billing/pdf-browser';
import { PLAN_GRID } from '../../billing/plan-grid';
import { SubscriptionsService } from '../../billing/subscriptions.service';
import { EntitlementsService } from '../../entitlements/entitlements.service';
import { OutboxService } from '../../outbox/outbox.service';
import { SupplierCatalogService } from '../../supplier-catalog/supplier-catalog.service';
import { CatalogResolverService } from '../catalog-resolver.service';
import { importOfertareRapida } from '../ofertare-rapida-import';
import { QuotingAccessGuard } from '../quoting-access.guard';
import { QuotingCatalogService } from '../quoting-catalog.service';
import { QuotingOnboardingService } from '../onboarding/quoting-onboarding.service';
import { QuotingProjectsService } from '../quoting-projects.service';
import * as pages from './quoting-documents.html';
import { QuotingDocumentsController } from './quoting-documents.controller';
import { QuotingDocumentsService } from './quoting-documents.service';
import { QuotingEngineService } from '../engine/quoting-engine.service';
import { testEngineService } from '../../../test/engine-inline';

// OR-4 2b — documentele pe PostgreSQL real, prin HTTP (garzile reale; storage-ul e un dublu in memorie, ca octetii fisierelor
// sa poata fi cititi). Dovedeste:
//  - fiecare fel se genereaza dintr-o versiune inghetata si se da prin adresa presemnata; oferta are totalul versiunii;
//  - D-OR-26: necesarul cu preturi doar pentru cine vede costurile (POST 403, lista fara el, descarcare / stergere 404);
//    necesarul fara preturi nu are niciun pret canar in octeti; setarea pornita / oprita schimba vizibilitatea pe loc;
//  - D-OR-28: regenerarea inlocuieste (acelasi loc, obiectul vechi sters); al 51-lea fisier → 409; stergerea elibereaza;
//    doua generari simultane la 49 → exact una trece;
//  - D-OR-27: in doar citire documentele se genereaza din versiuni si se descarca; inghetarea si stergerea se refuza;
//  - PDF-ul are fontul incorporat cu ș, ț, ă, î, â (Chrome real; fara Chrome local partea PDF se sare, cu mesaj).
jest.setTimeout(300_000);

const url = testDatabaseUrl();
(url ? describe : describe.skip)('Ofertare Rapida (OR-4 2b) documentele, prin HTTP', () => {
  const prisma = new PrismaService(url ? { datasources: { db: { url } } } : undefined);
  const supplierAdmin = new SupplierCatalogService(prisma);
  const objects = new Map<string, { bytes: Buffer; type: string }>();
  const storage = {
    putObject: jest.fn(async (key: string, bytes: Buffer, type: string) => {
      objects.set(key, { bytes, type });
    }),
    getPresignedDownloadUrl: jest.fn(async (key: string, opts?: { downloadName?: string }) => `https://storage.example.test/${key}?dl=${encodeURIComponent(opts?.downloadName ?? '')}`),
    deleteObject: jest.fn(async (key: string) => {
      objects.delete(key);
    }),
  };
  let app: INestApplication;
  let base = '';
  let projects: QuotingProjectsService;
  let catalog: QuotingCatalogService;
  let chrome = false;
  const companies: string[] = [];
  const users: string[] = [];
  const plans: string[] = [];
  const supplierCodes: string[] = [];
  const tag = randomUUID().slice(0, 8);
  const baza = syntheticExports().find((e) => e.variant === 'baza')!;
  const CANARIES = ['987.6543', '987.65', '987,65', '456.7891', '456.79', '456,79'];

  async function user() {
    const u = await prisma.user.create({ data: { email: `${randomUUID()}@example.invalid`, name: 'OR-4 2b test', role: 'COMPANY_USER', passwordHash: 'test' } });
    users.push(u.id);
    return u.id;
  }
  async function firm() {
    const c = await prisma.company.create({
      data: { name: `Atelier de probă ${tag}`, cui: randomUUID(), regComNumber: 'test', addressText: 'test', county: 'test', city: 'test', lat: 44.4, lng: 26.1, status: 'APPROVED', quotingManagedSeeCosts: false },
    });
    companies.push(c.id);
    const ids: Record<CompanyMemberRole, string> = { OWNER: '', MANAGER: '', EMPLOYEE_TRUSTED: '', EMPLOYEE_MANAGED: '' };
    for (const role of Object.keys(ids) as CompanyMemberRole[]) {
      ids[role] = await user();
      await prisma.companyMember.create({ data: { companyId: c.id, userId: ids[role], role } });
    }
    return { companyId: c.id, users: ids };
  }
  type Firm = Awaited<ReturnType<typeof firm>>;
  const ctx = (f: Firm, role: CompanyMemberRole): CompanyContext => ({ companyId: f.companyId, memberRole: role, status: 'APPROVED' }) as CompanyContext;
  async function subscribe(companyId: string, expired = false) {
    const p = await prisma.subscriptionPlan.create({
      data: {
        code: `OR42B_${tag}_${plans.length}`.toUpperCase(), priceRon: 1, includedCredits: 0, isActive: false,
        features: { create: [{ featureKey: 'QUOTING_TOOL', enabled: true, limitValue: null }] },
      },
    });
    plans.push(p.id);
    await prisma.subscription.create({ data: { companyId, planId: p.id, status: expired ? 'EXPIRED' : 'ACTIVE', expiresAt: new Date(Date.now() + (expired ? -1 : 1) * 86_400_000) } });
  }
  // firma migrata, cu balamaua canar ca articol implicit, un proiect cu usi, titlul si clientul cu diacritice, versiunea 1
  async function setup() {
    const f = await firm();
    await subscribe(f.companyId);
    await importOfertareRapida(prisma, { companyId: f.companyId, data: baza.data, dryRun: false, today: GOLDEN_TODAY });
    const list = await prisma.quotingProject.findMany({ where: { companyId: f.companyId }, orderBy: { number: 'asc' } });
    const p = list.find((x) => JSON.stringify(x.draft).includes('"usi":2')) ?? list[0];
    const code = `OR42B-${tag}-${supplierCodes.length}`;
    supplierCodes.push(code);
    const admin = await prisma.user.create({ data: { email: `${randomUUID()}@example.invalid`, name: 'admin', role: 'ADMIN', passwordHash: 'test' } });
    users.push(admin.id);
    const s = await supplierAdmin.create(admin.id, { roleCode: 'HINGE', group: 'HARDWARE', supplierName: `Furnizor de proba ${tag}`, supplierCode: code, nameRo: 'Balama canar', unit: 'PIECE', listPrice: 456.7891, currency: 'RON' });
    await catalog.upsertSelection(ctx(f, 'OWNER'), s.id, { priceOverride: 987.6543 });
    await catalog.setRoleDefault(ctx(f, 'OWNER'), 'HINGE', { supplierItemId: s.id });
    await prisma.quotingProject.update({ where: { id: p.id }, data: { title: 'Bucătărie Ștefan Țepeș, înaltă și îngustă' } });
    const v = (await projects.freeze(ctx(f, 'OWNER'), f.users.OWNER, p.id)) as { versionNo: number; totals: { final: number } };
    return { f, projectId: p.id, versionNo: v.versionNo, final: v.totals.final };
  }

  const http = async (method: string, path: string, who: string, body?: unknown) => {
    const res = await fetch(`${base}/quoting${path}`, {
      method,
      headers: { 'content-type': 'application/json', 'x-test-user': who },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, text, json: text ? (JSON.parse(text) as Record<string, unknown>) : null };
  };
  const keyOf = (signed: string) => decodeURIComponent(new URL(signed).pathname.slice(1));
  const bytesOf = (signed: string) => objects.get(keyOf(signed))!.bytes;
  const gen = (s: { projectId: string; versionNo: number }, who: string, kind: string) => http('POST', `/projects/${s.projectId}/versions/${s.versionNo}/documents`, who, { kind });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 10_000 }])],
      controllers: [QuotingDocumentsController],
      providers: [
        { provide: PrismaService, useValue: prisma },
        { provide: StorageService, useValue: storage },
        { provide: AuditService, useValue: { log: jest.fn(), record: jest.fn() } },
        { provide: OutboxService, useValue: { record: jest.fn() } },
        EntitlementsService,
        CatalogResolverService,
        QuotingCatalogService,
        QuotingProjectsService,
        // PR-1: piscina de calcul (configuratia implicita), oprita la app.close()
        { provide: QuotingEngineService, useFactory: testEngineService },
        QuotingDocumentsService,
        // OR-4 2d: logo-ul firmei (adresa presemnata in antet; in PDF incorporat) — aici fals, fara storage real
        { provide: QuotingOnboardingService, useValue: { logoUrl: async () => 'https://storage.example.test/logo.png?sig=x', logoDataUri: async () => null } },
        CompanyApprovedGuard,
        QuotingAccessGuard,
        CompanyPermissionGuard,
        IdempotencyInterceptor,
        AuditInterceptor,
      ],
    })
      // limita pe membru (10 generari / min) e verificata pe metadate (routes.spec); aici testele genereaza mult mai des
      .overrideGuard(UserThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    app.use((req: { headers: Record<string, unknown>; user?: unknown }, _res: unknown, next: () => void) => {
      const who = req.headers['x-test-user'];
      if (typeof who === 'string' && who) req.user = { sub: who };
      next();
    });
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.listen(0, '127.0.0.1');
    base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
    projects = moduleRef.get(QuotingProjectsService);
    catalog = moduleRef.get(QuotingCatalogService);
    try {
      const b = await launchPdfBrowser();
      await b.close();
      chrome = true;
    } catch {
      console.warn('OR-4 2b: Chrome / Edge lipseste pe aceasta masina — documentele PDF nu se verifica in acest spec');
    }
  });

  afterAll(async () => {
    await app?.close();
    const ps = await prisma.quotingProject.findMany({ where: { companyId: { in: companies } }, select: { id: true } });
    await prisma.attachment.deleteMany({ where: { entityType: 'QUOTING_PROJECT', entityId: { in: ps.map((p) => p.id) } } });
    await prisma.company.deleteMany({ where: { id: { in: companies } } });
    await prisma.supplierCatalogItem.deleteMany({ where: { supplierCode: { in: supplierCodes } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.subscriptionPlanFeature.deleteMany({ where: { planId: { in: plans } } });
    await prisma.subscriptionPlan.deleteMany({ where: { id: { in: plans } } });
    await prisma.$disconnect();
  });

  it('proprietarul: fiecare fel din versiunea inghetata, prin adresa presemnata; oferta are exact totalul versiunii', async () => {
    const s = await setup();
    const spy = jest.spyOn(pages, 'offerHtml');
    // docs/23: fisele de productie si etichetele pieselor au aceeasi cale (coala din @page-ul lor, fara preturi)
    const kinds = ['cut_list_csv', 'supplier_needs_csv', 'supplier_needs_priced_csv', ...(chrome ? ['offer_pdf', 'cutting_plan_pdf', 'labels_pdf', 'production_sheets_pdf', 'production_labels_pdf'] : [])];
    for (const kind of kinds) {
      const r = await gen(s, s.f.users.OWNER, kind);
      expect([kind, r.status]).toEqual([kind, 201]);
      const doc = r.json as { url: string; kind: string; filename: string; mimeType: string; versionNo: number; replaced: boolean };
      expect(doc).toMatchObject({ kind, versionNo: s.versionNo, replaced: false });
      expect(doc.url.startsWith('https://storage.example.test/quoting_project/')).toBe(true);
      expect(doc.filename).toMatch(new RegExp(`-v${s.versionNo}-`));
      const bytes = bytesOf(doc.url);
      if (kind.endsWith('_pdf')) expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
      else expect(bytes.subarray(0, 3)).toEqual(Buffer.from([0xef, 0xbb, 0xbf]));
    }
    // necesarul cu preturi: pretul firmei la balamaua canar; cel fara preturi: niciun canar, aceleasi articole
    const list = (await http('GET', `/projects/${s.projectId}/documents`, s.f.users.OWNER)).json as { items: { id: string; kind: string }[]; used: number; limit: number };
    expect(list.used).toBe(kinds.length);
    expect(list.limit).toBe(MAX_QUOTING_PROJECT_FILES);
    const dl = async (kind: string) => bytesOf(((await http('GET', `/projects/${s.projectId}/documents/${list.items.find((d) => d.kind === kind)!.id}/download`, s.f.users.OWNER)).json as { url: string }).url).toString('utf8');
    const priced = await dl('supplier_needs_priced_csv');
    const plain = await dl('supplier_needs_csv');
    expect(priced).toContain('Balama canar');
    expect(priced).toContain('987,65');
    expect(plain).toContain('Balama canar');
    for (const c of CANARIES) expect([c, plain.includes(c)]).toEqual([c, false]);
    expect(await dl('cut_list_csv')).toContain('ID reper;ID corp');
    if (chrome) {
      expect(spy).toHaveBeenCalledTimes(1);
      const html = spy.mock.results[0].value as string;
      expect(html).toContain(`data-total="${s.final.toFixed(2)}"`);
      for (const c of CANARIES) expect([c, html.includes(c)]).toEqual([c, false]);
    }
    spy.mockRestore();
  });

  it('angajatul obisnuit, setarea oprita: necesarul cu preturi nu exista pentru el (POST 403, lista, descarcare si stergere 404); pornita → il vede', async () => {
    const s = await setup();
    const M = s.f.users.EMPLOYEE_MANAGED;
    const pricedDoc = (await gen(s, s.f.users.OWNER, 'supplier_needs_priced_csv')).json as { id: string };
    const denied = await gen(s, M, 'supplier_needs_priced_csv');
    expect(denied.status).toBe(403);
    expect(denied.json).toMatchObject({ error: { code: 'FORBIDDEN', details: { permission: 'QUOTING_COSTS_VIEW' } } });
    const own = await gen(s, M, 'supplier_needs_csv');
    expect(own.status).toBe(201);
    const ownBytes = bytesOf((own.json as { url: string }).url).toString('utf8');
    for (const c of CANARIES) expect([c, ownBytes.includes(c) || own.text.includes(c)]).toEqual([c, false]);
    const list = await http('GET', `/projects/${s.projectId}/documents`, M);
    expect((list.json as { items: { kind: string }[] }).items.map((d) => d.kind)).toEqual(['supplier_needs_csv']);
    // locurile ocupate se numara toate (si cel pe care nu-l vede)
    expect((list.json as { used: number }).used).toBe(2);
    expect((await http('GET', `/projects/${s.projectId}/documents/${pricedDoc.id}/download`, M)).status).toBe(404);
    expect((await http('DELETE', `/projects/${s.projectId}/documents/${pricedDoc.id}`, M)).status).toBe(404);
    // setarea pornita: il vede si il descarca; oprita din nou: dispare
    await prisma.company.update({ where: { id: s.f.companyId }, data: { quotingManagedSeeCosts: true } });
    expect(((await http('GET', `/projects/${s.projectId}/documents`, M)).json as { items: unknown[] }).items.length).toBe(2);
    expect((await http('GET', `/projects/${s.projectId}/documents/${pricedDoc.id}/download`, M)).status).toBe(200);
    await prisma.company.update({ where: { id: s.f.companyId }, data: { quotingManagedSeeCosts: false } });
    expect((await http('GET', `/projects/${s.projectId}/documents/${pricedDoc.id}/download`, M)).status).toBe(404);
    // angajatul de incredere vede costurile (D-OR-7)
    expect((await http('GET', `/projects/${s.projectId}/documents/${pricedDoc.id}/download`, s.f.users.EMPLOYEE_TRUSTED)).status).toBe(200);
  });

  it('D-OR-28: regenerarea inlocuieste (acelasi loc, obiectul vechi sters); la 50 un fel nou → 409, regenerarea merge; stergerea elibereaza', async () => {
    const s = await setup();
    const O = s.f.users.OWNER;
    const first = (await gen(s, O, 'cut_list_csv')).json as { id: string; url: string };
    const again = await gen(s, O, 'cut_list_csv');
    expect(again.status).toBe(201);
    expect(again.json).toMatchObject({ replaced: true });
    expect(objects.has(keyOf(first.url))).toBe(false);
    expect(objects.has(keyOf((again.json as { url: string }).url))).toBe(true);
    expect(((await http('GET', `/projects/${s.projectId}/documents`, O)).json as { used: number }).used).toBe(1);
    // schitele / pozele (alte atasamente ale proiectului) ocupa restul locurilor
    await prisma.attachment.createMany({
      data: Array.from({ length: MAX_QUOTING_PROJECT_FILES - 1 }, (_, i) => ({ entityType: 'QUOTING_PROJECT', entityId: s.projectId, filename: `schita-${i}.jpg`, mimeType: 'image/jpeg', sizeBytes: 1, storageKey: `test/${tag}/${i}`, status: 'SAFE' as const })),
    });
    const full = await gen(s, O, 'supplier_needs_csv');
    expect(full.status).toBe(409);
    expect(full.json).toMatchObject({ error: { code: 'QUOTING_PROJECT_FILES_LIMIT', details: { limit: MAX_QUOTING_PROJECT_FILES } } });
    expect((await gen(s, O, 'cut_list_csv')).status).toBe(201);
    const current = ((await http('GET', `/projects/${s.projectId}/documents`, O)).json as { items: { id: string }[] }).items[0];
    expect((await http('DELETE', `/projects/${s.projectId}/documents/${current.id}`, O)).status).toBe(200);
    expect(((await http('GET', `/projects/${s.projectId}/documents`, O)).json as { used: number }).used).toBe(MAX_QUOTING_PROJECT_FILES - 1);
    expect((await gen(s, O, 'supplier_needs_csv')).status).toBe(201);
  });

  it('D-OR-28 sub concurenta: la 49 de fisiere, doua generari simultane de feluri diferite → exact una trece', async () => {
    const s = await setup();
    await prisma.attachment.createMany({
      data: Array.from({ length: MAX_QUOTING_PROJECT_FILES - 1 }, (_, i) => ({ entityType: 'QUOTING_PROJECT', entityId: s.projectId, filename: `poza-${i}.jpg`, mimeType: 'image/jpeg', sizeBytes: 1, storageKey: `test/${tag}/c${i}`, status: 'SAFE' as const })),
    });
    const before = objects.size;
    const [a, b] = await Promise.all([gen(s, s.f.users.OWNER, 'cut_list_csv'), gen(s, s.f.users.MANAGER, 'supplier_needs_csv')]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    expect(await prisma.attachment.count({ where: { entityType: 'QUOTING_PROJECT', entityId: s.projectId } })).toBe(MAX_QUOTING_PROJECT_FILES);
    // fisierul celui refuzat nu ramane in storage
    expect(objects.size).toBe(before + 1);
  });

  it('D-OR-27, doar citire (abonament expirat): documente noi din versiuni si descarcari merg; inghetarea si stergerea se refuza', async () => {
    const s = await setup();
    const doc = (await gen(s, s.f.users.OWNER, 'cut_list_csv')).json as { id: string };
    await prisma.subscription.updateMany({ where: { companyId: s.f.companyId }, data: { status: 'EXPIRED', expiresAt: new Date(Date.now() - 86_400_000) } });
    const O = s.f.users.OWNER;
    expect((await gen(s, O, 'supplier_needs_csv')).status).toBe(201);
    expect((await http('GET', `/projects/${s.projectId}/documents`, O)).status).toBe(200);
    expect((await http('GET', `/projects/${s.projectId}/documents/${doc.id}/download`, O)).status).toBe(200);
    expect((await http('GET', '/document-header', O)).status).toBe(200);
    const del = await http('DELETE', `/projects/${s.projectId}/documents/${doc.id}`, O);
    expect(del.status).toBe(403);
    expect(del.json).toMatchObject({ error: { code: 'SUBSCRIPTION_INACTIVE', details: { readOnly: true } } });
  });

  // PL-1 (D-OR-16 + D-OR-27, „la fel ca la expirare”): trecerea pe un plan activ fara ofertare (Silver din grila) rescrie
  // acelasi abonament; documentele noi se fac din versiunile inghetate, iar inghetarea si stergerea se refuza cu motivul planului.
  it('PL-1, Gold → Silver (plan activ fara unealta): documente din versiuni si descarcari merg; stergerea se refuza cu motivul planului', async () => {
    const s = await setup();
    const doc = (await gen(s, s.f.users.OWNER, 'cut_list_csv')).json as { id: string };
    const silver = await prisma.subscriptionPlan.create({
      data: {
        code: `OR42B_${tag}_${plans.length}_S`.toUpperCase(), priceRon: 899, includedCredits: 15, isActive: false,
        features: { create: PLAN_FEATURE_KEYS.map((key) => ({ featureKey: key, enabled: PLAN_GRID[0].features[key].enabled, limitValue: PLAN_GRID[0].features[key].limit })) },
      },
    });
    plans.push(silver.id);
    await prisma.$transaction((tx) => new SubscriptionsService(prisma, {} as never, {} as never).grantOrExtend(s.f.companyId, silver.id, 30, tx));
    const O = s.f.users.OWNER;
    expect((await gen(s, O, 'supplier_needs_csv')).status).toBe(201);
    expect((await http('GET', `/projects/${s.projectId}/documents/${doc.id}/download`, O)).status).toBe(200);
    const del = await http('DELETE', `/projects/${s.projectId}/documents/${doc.id}`, O);
    expect(del.status).toBe(403);
    expect(del.json).toMatchObject({ error: { code: 'PLAN_FEATURE_REQUIRED', details: { readOnly: true, reason: 'PLAN_WITHOUT_FEATURE' } } });
  });

  it('versiune inexistenta → 404; proiectul altei firme → 404; fel necunoscut → 400', async () => {
    const s = await setup();
    const other = await firm();
    await subscribe(other.companyId);
    expect((await http('POST', `/projects/${s.projectId}/versions/99/documents`, s.f.users.OWNER, { kind: 'cut_list_csv' })).status).toBe(404);
    expect((await gen(s, other.users.OWNER, 'cut_list_csv')).status).toBe(404);
    expect((await http('GET', `/projects/${s.projectId}/documents`, other.users.OWNER)).status).toBe(404);
    expect((await gen(s, s.f.users.OWNER, 'invoice')).status).toBe(400);
  });

  it('OR-P: un produs cumparat fara pret (rolul PRODUCT_SOFA din migrare) → versiunea are „pret de completat”, oferta PDF 409, documentele interne merg', async () => {
    const s = await setup();
    const admin = await prisma.user.create({ data: { email: `${randomUUID()}@example.invalid`, name: 'admin', role: 'ADMIN', passwordHash: 'test' } });
    users.push(admin.id);
    const code = `ORP-${tag}-${supplierCodes.length}`;
    supplierCodes.push(code);
    // grupa PRODUCT si rolul PRODUCT_SOFA vin din migrarile OR-P; pretul 0 = „pret de completat”
    const sofa = await supplierAdmin.create(admin.id, { roleCode: 'PRODUCT_SOFA', group: 'PRODUCT', supplierName: `Furnizor de proba ${tag}`, supplierCode: code, nameRo: 'Canapea de probă', unit: 'PIECE', listPrice: 0, currency: 'RON' });
    await catalog.upsertSelection(ctx(s.f, 'OWNER'), sofa.id, {});
    const p = await prisma.quotingProject.findUniqueOrThrow({ where: { id: s.projectId } });
    const draft = p.draft as { camere: { id: string }[]; corpuri: Record<string, unknown>[] };
    const sofaCab = { id: 'orp-sofa', tip: 'prod_canapea', cameraId: draft.camere[0]?.id, latime: 2200, inaltime: 850, adancime: 950, cantitate: 1, usi: 0, sertare: 0, polite: 0, optiuni: {}, montaj: true };
    await prisma.quotingProject.update({ where: { id: s.projectId }, data: { draft: { ...draft, corpuri: [...draft.corpuri, sofaCab] } as never } });
    const v = (await projects.freeze(ctx(s.f, 'OWNER'), s.f.users.OWNER, s.projectId)) as { versionNo: number };
    const s2 = { projectId: s.projectId, versionNo: v.versionNo };
    const row = await prisma.quotingProjectVersion.findUniqueOrThrow({ where: { projectId_versionNo: { projectId: s.projectId, versionNo: v.versionNo } } });
    expect((row.result as { deCompletat: unknown[] }).deCompletat).toEqual([{ corpId: 'orp-sofa', nume: 'Canapea' }]);
    const refused = await gen(s2, s.f.users.OWNER, 'offer_pdf');
    expect(refused.status).toBe(409);
    expect((refused.json as { error: { code: string; details: unknown } }).error).toMatchObject({ code: 'QUOTING_PRICE_TO_COMPLETE', details: { items: [{ corpId: 'orp-sofa', nume: 'Canapea' }] } });
    expect([...objects.keys()].some((k) => k.includes(`-v${v.versionNo}-`) && k.endsWith('oferta.pdf'))).toBe(false);
    const needs = await gen(s2, s.f.users.OWNER, 'supplier_needs_csv');
    expect(needs.status).toBe(201);
    expect(bytesOf((needs.json as { url: string }).url).toString('utf8')).toContain('Canapea de probă');
    expect((await gen(s2, s.f.users.OWNER, 'cut_list_csv')).status).toBe(201);
    // versiunea fara produs (v1) ramane buna pentru oferta
    if (chrome) expect((await gen(s, s.f.users.OWNER, 'offer_pdf')).status).toBe(201);
  });

  it('antetul firmei (pentru documente si prezentare): numele firmei si regulile documentului, pentru orice membru', async () => {
    const s = await setup();
    const rules = await prisma.companyPricingRules.findUnique({ where: { companyId: s.f.companyId } });
    expect(rules).not.toBeNull();
    await prisma.companyPricingRules.update({
      where: { companyId: s.f.companyId },
      data: { document: { ...(rules!.document as object), validityDays: 21, header: { slogan: 'Mobilă pe măsură', phone: '0700 000 000', email: 'contact@example.test', address: 'Str. Exemplu 1' } } },
    });
    const h = await http('GET', '/document-header', s.f.users.EMPLOYEE_MANAGED);
    expect(h.json).toEqual({ companyName: `Atelier de probă ${tag}`, slogan: 'Mobilă pe măsură', phone: '0700 000 000', email: 'contact@example.test', address: 'Str. Exemplu 1', validityDays: 21, logoUrl: 'https://storage.example.test/logo.png?sig=x' });
  });

  it('PDF: fontul incorporat (Inter) acopera ș, ț, ă, î, â; niciun alt font in fisier', async () => {
    if (!chrome) return;
    const s = await setup();
    for (const kind of ['offer_pdf', 'cutting_plan_pdf', 'labels_pdf', 'production_sheets_pdf', 'production_labels_pdf']) {
      const r = await gen(s, s.f.users.OWNER, kind);
      expect([kind, r.status]).toEqual([kind, 201]);
      const pdf = bytesOf((r.json as { url: string }).url);
      const text = pdf.toString('latin1');
      const fonts = [...new Set([...text.matchAll(/\/BaseFont\s*\/([^\s/<>[\]]+)/g)].map((m) => m[1]))];
      expect(fonts.length).toBeGreaterThan(0);
      expect([kind, fonts.filter((f) => !/^[A-Z]{6}\+Inter-/.test(f))]).toEqual([kind, []]);
      expect(text).toMatch(/\/FontFile2\b/);
      if (kind === 'offer_pdf') {
        const codes = toUnicodeCodes(pdf);
        for (const c of ['0219', '021B', '0103', '00EE', '00E2', '0218', '021A']) expect([c, codes.has(c)]).toEqual([c, true]);
      }
    }
  });
});

// codurile Unicode din hartile ToUnicode ale fonturilor (bfchar si bfrange), din fluxurile comprimate ale PDF-ului
function toUnicodeCodes(pdf: Buffer): Set<string> {
  const s = pdf.toString('latin1');
  const out = new Set<string>();
  const hex = (n: number) => n.toString(16).toUpperCase().padStart(4, '0');
  for (const m of s.matchAll(/stream\r?\n/g)) {
    const start = (m.index ?? 0) + m[0].length;
    const end = s.indexOf('endstream', start);
    let txt = '';
    try {
      txt = zlib.inflateSync(pdf.subarray(start, end)).toString('latin1');
    } catch {
      continue;
    }
    for (const block of txt.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
      for (const p of block[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) out.add(p[2].toUpperCase().slice(0, 4));
    }
    for (const block of txt.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
      for (const p of block[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
        const lo = parseInt(p[1], 16);
        const hi = parseInt(p[2], 16);
        const d = parseInt(p[3], 16);
        for (let i = 0; i <= hi - lo && i < 4096; i++) out.add(hex(d + i));
      }
    }
  }
  return out;
}
