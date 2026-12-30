import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import { constructionOfSections, production } from '@marketplace/pricing';
import type { CompanyMemberRole, Prisma } from '@prisma/client';
import type { CompanyContext } from '../../../common/company-context/company-context';
import { AllExceptionsFilter } from '../../../common/filters/all-exceptions.filter';
import { CompanyApprovedGuard } from '../../../common/guards/company-approved.guard';
import { CompanyPermissionGuard } from '../../../common/guards/company-permission.guard';
import { IdempotencyInterceptor } from '../../../common/idempotency/idempotency.interceptor';
import { UserThrottlerGuard } from '../../../common/throttler/client-ip-throttler.guard';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import { costKeys } from '../../../test/cost-sweep';
import { testDatabaseUrl } from '../../../test/db-guard';
import { testEngineService } from '../../../test/engine-inline';
import { GOLDEN_TODAY, syntheticExports } from '../../../test/quoting-fixtures';
import { AuditInterceptor } from '../../audit/audit.interceptor';
import { AuditService } from '../../audit/audit.service';
import { EntitlementsService } from '../../entitlements/entitlements.service';
import { CatalogImportService } from '../../supplier-catalog/catalog-import.service';
import { SupplierCatalogService } from '../../supplier-catalog/supplier-catalog.service';
import { CatalogResolverService } from '../catalog-resolver.service';
import { QuotingEngineService } from '../engine/quoting-engine.service';
import { importOfertareRapida } from '../ofertare-rapida-import';
import { QuotingAccessGuard } from '../quoting-access.guard';
import { QuotingCatalogService } from '../quoting-catalog.service';
import { QuotingProjectsService } from '../quoting-projects.service';
import { QuotingController } from '../quoting.controller';
import { QuotingProductionController } from './quoting-production.controller';
import { QuotingProductionService } from './quoting-production.service';

// docs/23 — productia pe PostgreSQL real, prin HTTP (garzile reale, piscina de calcul reala). Dovedeste:
//  - ciorna trimisa se calculeaza fara sa se scrie nimic; angajatul fara costuri primeste exact raspunsul proprietarului,
//    fara chei de cost si fara preturile canar; Cache-Control: no-store; in doar citire se calculeaza ciorna salvata;
//  - regulile de gaurire se ingheata in versiune: PUT /rules dupa inghetare schimba doar ciorna si versiunile urmatoare;
//  - §11: regulile de constructie ale firmei intra in proiectele noi ('v2') si se ingheata cu ele; proiectul adus din aplicatia
//    veche ('v1') raspunde la fel ca inainte;
//  - versiunea de dinainte de docs/23 (fara sectiune) ia regulile de acum ale firmei, altfel pe cele implicite;
//  - migrarea: randul vechi de reguli primeste {} si accepta un PUT pe alta sectiune; felurile noi de documente trec de
//    CHECK, un fel necunoscut sau un document de productie „cu costuri” nu;
//  - alta firma si versiunea inexistenta → acelasi 404. (PDF-urile: quoting-documents.integration.spec.ts.)
jest.setTimeout(300_000);

type Dto = production.ProductionDto & { usedSavedDraft?: boolean };
type Rec = Record<string, unknown>;
const url = testDatabaseUrl();
(url ? describe : describe.skip)('Ofertare Rapida (docs/23) productia, prin HTTP', () => {
  const prisma = new PrismaService(url ? { datasources: { db: { url } } } : undefined);
  const supplierAdmin = new SupplierCatalogService(prisma);
  let app: INestApplication;
  let base = '';
  let projects: QuotingProjectsService;
  let catalog: QuotingCatalogService;
  const companies: string[] = [];
  const users: string[] = [];
  const plans: string[] = [];
  const supplierCodes: string[] = [];
  const tag = randomUUID().slice(0, 8);
  const baza = syntheticExports().find((e) => e.variant === 'baza')!;
  const CANARIES = ['987.6543', '987.65', '456.7891', '456.79', '123.4567', '123.46'];

  async function user(role: 'COMPANY_USER' | 'ADMIN' = 'COMPANY_USER') {
    const u = await prisma.user.create({ data: { email: `${randomUUID()}@example.invalid`, name: 'docs/23 test', role, passwordHash: 'test' } });
    users.push(u.id);
    return u.id;
  }
  async function firm() {
    const c = await prisma.company.create({
      data: { name: `Firmă de probă ${tag}`, cui: randomUUID(), regComNumber: 'test', addressText: 'test', county: 'test', city: 'test', lat: 44.4, lng: 26.1, status: 'APPROVED', quotingManagedSeeCosts: false },
    });
    companies.push(c.id);
    const ids: Record<CompanyMemberRole, string> = { OWNER: '', MANAGER: '', EMPLOYEE_TRUSTED: '', EMPLOYEE_MANAGED: '' };
    for (const role of Object.keys(ids) as CompanyMemberRole[]) {
      ids[role] = await user();
      await prisma.companyMember.create({ data: { companyId: c.id, userId: ids[role], role } });
    }
    const p = await prisma.subscriptionPlan.create({
      data: { code: `D23_${tag}_${plans.length}`.toUpperCase(), priceRon: 1, includedCredits: 0, isActive: false, features: { create: [{ featureKey: 'QUOTING_TOOL', enabled: true, limitValue: null }] } },
    });
    plans.push(p.id);
    await prisma.subscription.create({ data: { companyId: c.id, planId: p.id, status: 'ACTIVE', expiresAt: new Date(Date.now() + 86_400_000) } });
    return { companyId: c.id, users: ids };
  }
  type Firm = Awaited<ReturnType<typeof firm>>;
  const ctx = (f: Firm, role: CompanyMemberRole = 'OWNER'): CompanyContext => ({ companyId: f.companyId, memberRole: role, status: 'APPROVED' }) as CompanyContext;
  // firma migrata, cu balamaua canar ca articol implicit si o linie extra cu pretul canar
  async function setup() {
    const f = await firm();
    await importOfertareRapida(prisma, { companyId: f.companyId, data: baza.data, dryRun: false, today: GOLDEN_TODAY });
    const list = await prisma.quotingProject.findMany({ where: { companyId: f.companyId }, orderBy: { number: 'asc' } });
    const p = list.find((x) => JSON.stringify(x.draft).includes('"usi":2')) ?? list[0];
    const code = `D23-${tag}-${supplierCodes.length}`;
    supplierCodes.push(code);
    const s = await supplierAdmin.create(await user('ADMIN'), { roleCode: 'HINGE', group: 'HARDWARE', supplierName: `Furnizor de proba ${tag}`, supplierCode: code, nameRo: 'Balama canar', unit: 'PIECE', listPrice: 456.7891, currency: 'RON' });
    await catalog.upsertSelection(ctx(f), s.id, { priceOverride: 987.6543 });
    await catalog.setRoleDefault(ctx(f), 'HINGE', { supplierItemId: s.id });
    await projects.update(ctx(f), p.id, `"${p.draftRevision}"`, { draft: { ...(p.draft as object), extra: [{ nume: 'Linie extra', cant: 2, pret: 123.4567 }] } as never });
    return { f, projectId: p.id };
  }
  const freeze = async (f: Firm, projectId: string) => ((await projects.freeze(ctx(f), f.users.OWNER, projectId)) as { versionNo: number }).versionNo;

  const http = async (method: string, path: string, who: string, body?: unknown, ifMatch?: string) => {
    const res = await fetch(`${base}/quoting${path}`, {
      method,
      headers: { 'content-type': 'application/json', 'x-test-user': who, ...(ifMatch === undefined ? {} : { 'if-match': ifMatch }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, headers: res.headers, text, json: (text ? JSON.parse(text) : null) as unknown };
  };
  const made = async (r: ReturnType<typeof http>, status: number): Promise<Dto> => {
    const res = await r;
    expect([res.status, res.status === status ? '' : res.text.slice(0, 300)]).toEqual([status, '']);
    return res.json as Dto;
  };
  /** ca paginile de azi: salvarea spune din ce versiune a regulilor a plecat */
  const putRules = async (f: Firm, body: Rec) => {
    const { updatedAt } = (await http('GET', '/rules', f.users.OWNER)).json as { updatedAt: string | null };
    return http('PUT', '/rules', f.users.OWNER, body, updatedAt ?? 'none');
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 10_000 }])],
      controllers: [QuotingController, QuotingProductionController],
      providers: [
        { provide: PrismaService, useValue: prisma },
        { provide: AuditService, useValue: { log: jest.fn(), record: jest.fn() } },
        EntitlementsService,
        CatalogResolverService,
        QuotingCatalogService,
        QuotingProjectsService,
        // piscina de calcul adevarata (configuratia implicita), oprita la app.close()
        { provide: QuotingEngineService, useFactory: testEngineService },
        QuotingProductionService,
        CatalogImportService,
        CompanyApprovedGuard,
        QuotingAccessGuard,
        CompanyPermissionGuard,
        IdempotencyInterceptor,
        AuditInterceptor,
      ],
    })
      // limita pe membru e verificata in quoting.controller.throttle.spec.ts; aici testele cheama mult mai des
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

  it('ciorna: raspunsul are corpurile ciornei trimise si nu scrie nimic; angajatul fara costuri primeste exact acelasi raspuns', async () => {
    const { f, projectId } = await setup();
    const before = await prisma.quotingProject.findUniqueOrThrow({ where: { id: projectId } });
    const stored = before.draft as unknown as { corpuri: { id: string }[] };
    const sent = { ...stored, corpuri: stored.corpuri.slice(0, 1) };
    const owner = await http('POST', `/projects/${projectId}/production`, f.users.OWNER, { draft: sent });
    expect(owner.status).toBe(201);
    expect(owner.headers.get('cache-control')).toBe('no-store');
    const dto = owner.json as Dto;
    expect(dto).toMatchObject({ source: 'DRAFT', versionNo: null, rulesSource: 'DEFAULT', projectNumber: before.number, projectTitle: before.title });
    expect(dto).not.toHaveProperty('usedSavedDraft');
    expect(dto.model.cabinets.map((c) => c.id)).toEqual([stored.corpuri[0].id]);
    expect(dto.model.parts.length).toBeGreaterThan(0);
    // fara `draft` = ciorna salvata, cu toate corpurile
    const saved = await http('POST', `/projects/${projectId}/production`, f.users.OWNER, {});
    expect((saved.json as Dto).model.cabinets.length).toBe(stored.corpuri.length);
    // angajatul fara costuri: textul raspunsului e identic, fara chei de cost si fara preturile canar
    const employee = await http('POST', `/projects/${projectId}/production`, f.users.EMPLOYEE_MANAGED, {});
    expect([employee.status, employee.text === saved.text]).toEqual([201, true]);
    expect(costKeys(employee.json)).toEqual([]);
    for (const c of CANARIES) expect([c, employee.text.includes(c)]).toEqual([c, false]);
    // control: proprietarul vede preturile canar in calculul aceleiasi ciorne
    const priced = await http('POST', `/projects/${projectId}/calculate`, f.users.OWNER, {});
    expect(priced.text).toContain('987.6543');
    expect(costKeys(priced.json).length).toBeGreaterThan(0);
    const after = await prisma.quotingProject.findUniqueOrThrow({ where: { id: projectId } });
    expect([after.draftRevision, JSON.stringify(after.draft)]).toEqual([before.draftRevision, JSON.stringify(before.draft)]);
  });

  it('doar citire (abonament expirat): ciorna salvata, cu usedSavedDraft; versiunile raman deschise; regulile nu se mai schimba', async () => {
    const { f, projectId } = await setup();
    const versionNo = await freeze(f, projectId);
    await prisma.subscription.updateMany({ where: { companyId: f.companyId }, data: { status: 'EXPIRED', expiresAt: new Date(Date.now() - 86_400_000) } });
    const stored = (await prisma.quotingProject.findUniqueOrThrow({ where: { id: projectId } })).draft as unknown as { corpuri: unknown[] };
    const out = await made(http('POST', `/projects/${projectId}/production`, f.users.OWNER, { draft: { ...stored, corpuri: stored.corpuri.slice(0, 1) } }), 201);
    expect([out.usedSavedDraft, out.model.cabinets.length]).toEqual([true, stored.corpuri.length]);
    expect(await made(http('GET', `/projects/${projectId}/versions/${versionNo}/production`, f.users.EMPLOYEE_MANAGED), 200)).toMatchObject({ source: 'VERSION', versionNo });
    expect((await putRules(f, { production: { joinery: { frontMm: 50 } } })).status).toBe(403);
    expect((await http('PATCH', '/rules/answers', f.users.OWNER, { production: { joinery: { frontMm: 50 } } })).status).toBe(403);
  });

  it('regulile inghetate raman dupa ce firma le schimba; ciorna si versiunea urmatoare le iau pe cele noi', async () => {
    const { f, projectId } = await setup();
    expect((await putRules(f, { production: { joinery: { frontMm: 45 } } })).status).toBe(200);
    const v1 = await freeze(f, projectId);
    // fotografia tine toate regulile, nu doar ce a schimbat firma: o valoare implicita schimbata mai tarziu in cod n-o atinge
    const stored = (await prisma.quotingProjectVersion.findUniqueOrThrow({ where: { projectId_versionNo: { projectId, versionNo: v1 } } })).priceSnapshot as Rec;
    expect(stored.production).toEqual(production.resolveProductionRules({ joinery: { frontMm: 45 } }));
    const path = (no: number) => `/projects/${projectId}/versions/${no}/production`;
    const first = await http('GET', path(v1), f.users.OWNER);
    expect(first.status).toBe(200);
    expect(first.headers.get('cache-control')).toBe('no-store');
    expect(first.json).toMatchObject({ source: 'VERSION', versionNo: v1, rulesSource: 'VERSION', rules: { joinery: { frontMm: 45 } } });
    expect((await putRules(f, { production: { joinery: { frontMm: 100 }, hinges: { endMm: 200 } } })).status).toBe(200);
    // versiunea veche: acelasi raspuns, litera cu litera, pentru orice membru
    expect((await http('GET', path(v1), f.users.OWNER)).text).toBe(first.text);
    expect((await http('GET', path(v1), f.users.EMPLOYEE_MANAGED)).text).toBe(first.text);
    expect(costKeys(first.json)).toEqual([]);
    for (const c of CANARIES) expect([c, first.text.includes(c)]).toEqual([c, false]);
    const draft = await made(http('POST', `/projects/${projectId}/production`, f.users.OWNER, {}), 201);
    expect(draft).toMatchObject({ rulesSource: 'COMPANY', rules: { joinery: { frontMm: 100 }, hinges: { endMm: 200 } } });
    const v2 = await freeze(f, projectId);
    const second = await made(http('GET', path(v2), f.users.OWNER), 200);
    expect(second).toMatchObject({ rulesSource: 'VERSION', rules: { joinery: { frontMm: 100 } } });
    expect(second.fingerprint).not.toBe((first.json as Dto).fingerprint);
  });

  it('§11: proiectul nou se calculeaza si se ingheata cu regulile de constructie ale firmei; cel din aplicatia veche nu se misca', async () => {
    const { f, projectId: old } = await setup();
    const { draft } = await prisma.quotingProject.findUniqueOrThrow({ where: { id: old } });
    const created = await http('POST', '/projects', f.users.OWNER, { title: 'Proiect nou', draft });
    expect([created.status, created.text.slice(0, 300)]).toEqual([201, created.text.slice(0, 300)]);
    const { id } = created.json as { id: string };
    const answer = (section: Rec, more: Rec = {}, who = f.users.OWNER) => http('PATCH', '/rules/answers', who, { production: section, ...more });
    const live = (projectId: string) => http('POST', `/projects/${projectId}/production`, f.users.OWNER, {});
    const starts = async (projectId: string, who: string) => (await made(http('GET', `/projects/${projectId}`, who), 200)) as unknown as { construction: unknown };
    const before = await live(old);

    const own = { construction: { fronts: { gapMm: 2.5 }, drawers: { box: 'METAL' } }, lists: { bandThin: 'CANT_04' } };
    const saved = await answer(own, { later: ['band-thick'] });
    expect([saved.status, (saved.json as { sections: Rec }).sections.production]).toEqual([200, { ...own, later: ['band-thick'] }]);
    // cu ce porneste un corp nou: orice membru, doar la proiectul nou
    const construction = constructionOfSections((saved.json as { sections: Rec }).sections);
    expect((await starts(id, f.users.EMPLOYEE_MANAGED)).construction).toEqual(construction);
    expect((await starts(old, f.users.OWNER)).construction).toBeNull();
    // proiectul din aplicatia veche: acelasi raspuns, litera cu litera
    expect((await live(old)).text).toBe(before.text);

    const versionNo = await freeze(f, id);
    const stored = (await prisma.quotingProjectVersion.findUniqueOrThrow({ where: { projectId_versionNo: { projectId: id, versionNo } } })).priceSnapshot as { rules: Rec; production: Rec };
    expect(stored.rules.construction).toEqual(construction);
    expect(stored.production).toEqual({ ...production.resolveProductionRules(own as never, { construction }), frozen: true });
    const version = (who: string) => http('GET', `/projects/${id}/versions/${versionNo}/production`, who);
    const first = await version(f.users.OWNER);
    expect(first.json).toMatchObject({ rulesSource: 'VERSION', rules: { construction: { fronts: { gapMm: 2.5 } }, lists: { bandThin: 'CANT_04' } } });
    expect([costKeys(first.json), Object.keys((first.json as Dto).rules).filter((k) => ['later', 'frozen'].includes(k))]).toEqual([[], []]);

    // regula schimbata dupa: doar ciorna; versiunea ramane litera cu litera, pentru orice membru
    expect((await answer({ construction: { fronts: { gapMm: 4 } } })).status).toBe(200);
    for (const who of [f.users.OWNER, f.users.EMPLOYEE_MANAGED]) expect((await version(who)).text).toBe(first.text);
    expect((await live(id)).json).toMatchObject({ rulesSource: 'COMPANY', rules: { construction: { fronts: { gapMm: 4 }, drawers: { box: 'METAL' } } } });

    // cine schimba si ce se refuza
    const kept = (await prisma.companyPricingRules.findUniqueOrThrow({ where: { companyId: f.companyId } })).production;
    for (const who of [f.users.EMPLOYEE_TRUSTED, f.users.EMPLOYEE_MANAGED]) expect((await answer({ construction: { fronts: { gapMm: 3 } } }, {}, who)).status).toBe(403);
    for (const bad of [{ construction: { fronts: { gapMm: 99 } } }, { construction: { altceva: {} } }]) {
      const r = await answer(bad);
      expect([r.status, r.json]).toMatchObject([400, { error: { code: 'QUOTING_RULES_INVALID' } }]);
    }
    expect((await prisma.companyPricingRules.findUniqueOrThrow({ where: { companyId: f.companyId } })).production).toEqual(kept);
  });

  it('versiunea de dinainte de docs/23 (fara sectiune in fotografie): regulile de acum ale firmei, altfel cele implicite', async () => {
    const { f, projectId } = await setup();
    const row = await prisma.quotingProjectVersion.findUniqueOrThrow({ where: { projectId_versionNo: { projectId, versionNo: await freeze(f, projectId) } } });
    const { production: _frozen, ...oldSnapshot } = row.priceSnapshot as Rec;
    // randul versiunii nu se poate modifica (trigger): o versiune veche se scrie ca rand nou, fara cheie
    const old = await prisma.quotingProjectVersion.create({
      data: { ...row, id: undefined, versionNo: row.versionNo + 1, data: row.data as Prisma.InputJsonValue, result: row.result as Prisma.InputJsonValue, priceSnapshot: oldSnapshot as Prisma.InputJsonValue },
    });
    const path = `/projects/${projectId}/versions/${old.versionNo}/production`;
    expect(await made(http('GET', path, f.users.OWNER), 200)).toMatchObject({ source: 'VERSION', versionNo: old.versionNo, rulesSource: 'DEFAULT', rules: { joinery: { frontMm: 37 } } });
    expect((await putRules(f, { production: { joinery: { frontMm: 50 } } })).status).toBe(200);
    expect(await made(http('GET', path, f.users.OWNER), 200)).toMatchObject({ rulesSource: 'COMPANY', rules: { joinery: { frontMm: 50 } } });
  });

  it('randul de reguli de dinainte de migrare: {} pentru productie, accepta un PUT pe alta sectiune; sectiunile nu se calca', async () => {
    const f = await firm();
    // INSERT fara coloana noua, ca de pe versiunea veche a serverului: ia valoarea implicita din migrare
    await prisma.$executeRaw`INSERT INTO "company_pricing_rules" ("company_id", "simple", "advanced", "labour", "installation_transport", "document", "updated_by_user_id", "updated_at")
      VALUES (${f.companyId}, '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, ${f.users.OWNER}, now())`;
    const row = () => prisma.companyPricingRules.findUniqueOrThrow({ where: { companyId: f.companyId } });
    expect((await row()).production).toEqual({});
    const terms = await putRules(f, { document: { numberPrefix: 'P', validityDays: 21, advancePercent: null, terms: null, header: null } });
    expect([terms.status, (await row()).production]).toEqual([200, {}]);
    expect((await putRules(f, { production: { shelves: { extraPositions: 3 }, joinery: { camDepthMm: null } } })).status).toBe(200);
    const saved = await row();
    expect(saved.production).toEqual({ shelves: { extraPositions: 3 }, joinery: { camDepthMm: null } });
    expect(saved.document).toMatchObject({ validityDays: 21 });
    // raspunsul GET /rules are sectiunea, iar o valoare in afara limitelor sau un camp necunoscut nu se salveaza
    expect(((await http('GET', '/rules', f.users.OWNER)).json as { sections: Rec }).sections.production).toEqual(saved.production);
    for (const bad of [{ shelves: { extraPositions: 11 } }, { joinery: { frontMm: 5 } }, { joinery: { altceva: 1 } }, { altceva: {} }]) {
      const r = await putRules(f, { production: bad });
      expect([r.status, r.json]).toMatchObject([400, { error: { code: 'QUOTING_RULES_INVALID' } }]);
    }
    expect((await row()).production).toEqual(saved.production);
    // regulile raman ale managerilor (QUOTING_CATALOG_MANAGE)
    expect((await http('PUT', '/rules', f.users.EMPLOYEE_TRUSTED, { production: {} })).status).toBe(403);
  });

  it('reluarea importului din aplicatia veche nu sterge regulile de gaurire puse intre timp de firma, nici cu --overwrite', async () => {
    const f = await firm();
    const run = (overwrite = false) => importOfertareRapida(prisma, { companyId: f.companyId, data: baza.data, dryRun: false, today: GOLDEN_TODAY, overwrite });
    const row = () => prisma.companyPricingRules.findUniqueOrThrow({ where: { companyId: f.companyId } });
    await run();
    const imported = await row();
    expect((await putRules(f, { production: { joinery: { frontMm: 45 } } })).status).toBe(200);
    // aplicatia veche nu are reguli de gaurire: cele ale firmei nu sunt o divergenta, deci reluarea trece si nu scrie regulile
    const again = await run();
    expect([again.errors, again.divergences, again.rulesChanged]).toEqual([[], [], false]);
    // alta sectiune schimbata de firma: reluarea se refuza, iar cu --overwrite randul de reguli chiar se scrie din nou
    expect((await putRules(f, { document: { numberPrefix: 'P', validityDays: 77, advancePercent: null, terms: null, header: null } })).status).toBe(200);
    await expect(run()).rejects.toThrow(/erori/);
    const forced = await run(true);
    expect([forced.errors, forced.divergences, forced.rulesChanged]).toEqual([[], ['regulile firmei'], true]);
    const saved = await row();
    expect([saved.document, saved.production]).toEqual([imported.document, { joinery: { frontMm: 45 } }]);
  });

  it('migrarea: felurile noi de documente trec de CHECK; un fel necunoscut sau un document de productie „cu costuri” nu', async () => {
    const { f, projectId } = await setup();
    const version = await prisma.quotingProjectVersion.findUniqueOrThrow({ where: { projectId_versionNo: { projectId, versionNo: await freeze(f, projectId) } } });
    const insert = async (kind: string, withCosts = false) => {
      const file = await prisma.attachment.create({ data: { entityType: 'QUOTING_PROJECT', entityId: projectId, filename: `${kind}.pdf`, mimeType: 'application/pdf', sizeBytes: 1, storageKey: `test/${tag}/${randomUUID()}`, status: 'SAFE' } });
      return prisma.quotingDocument.create({ data: { companyId: f.companyId, projectId, versionId: version.id, kind, attachmentId: file.id, withCosts, createdByUserId: f.users.OWNER } });
    };
    // intai refuzurile: dupa randurile bune, unicul (version_id, kind) ar putea raspunde inaintea CHECK-ului
    await expect(insert('fel_necunoscut')).rejects.toThrow(/quoting_documents_kind_check/);
    for (const kind of ['production_sheets_pdf', 'production_labels_pdf']) await expect(insert(kind, true)).rejects.toThrow(/quoting_documents_with_costs_check/);
    for (const kind of ['production_sheets_pdf', 'production_labels_pdf', 'labels_pdf']) expect((await insert(kind)).kind).toBe(kind);
  });

  it('alta firma (abonata, cu acces la costuri), versiunea inexistenta si un numar imposibil → 404, fara date', async () => {
    const { f, projectId } = await setup();
    const versionNo = await freeze(f, projectId);
    const other = await firm();
    const tries: [string, string, string, unknown?][] = [
      ['POST', `/projects/${projectId}/production`, other.users.OWNER, {}],
      ['GET', `/projects/${projectId}/versions/${versionNo}/production`, other.users.OWNER],
      ['GET', `/projects/${projectId}/versions/99/production`, f.users.OWNER],
      ['GET', `/projects/${projectId}/versions/0/production`, f.users.OWNER],
      ['GET', `/projects/${projectId}/versions/3000000000/production`, f.users.OWNER],
    ];
    for (const [method, path, who, body] of tries) {
      const r = await http(method, path, who, body);
      expect([path, r.status]).toEqual([path, 404]);
      expect(r.json).toMatchObject({ error: { code: 'QUOTING_PROJECT_NOT_FOUND' } });
    }
    // ciorna care nu trece de schema → 400 structurat
    const bad = await http('POST', `/projects/${projectId}/production`, f.users.OWNER, { draft: { corpuri: 'x' } });
    expect([bad.status, bad.json]).toMatchObject([400, { error: { code: 'VALIDATION_ERROR' } }]);
  });
});
