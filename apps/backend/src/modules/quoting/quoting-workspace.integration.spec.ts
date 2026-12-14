import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { Injectable, type CanActivate, type ExecutionContext, type INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import { composePerMeter, estimatePerMeterV2, resolvedFromSnapshot, type EngineCatalog, type PriceSnapshot } from '@marketplace/pricing';
import type { CompanyMemberRole } from '@prisma/client';
import type { CompanyContext } from '../../common/company-context/company-context';
import { AllExceptionsFilter } from '../../common/filters/all-exceptions.filter';
import { CompanyApprovedGuard } from '../../common/guards/company-approved.guard';
import { CompanyPermissionGuard } from '../../common/guards/company-permission.guard';
import { clientIpMiddleware } from '../../common/http/client-ip';
import { corsOptions } from '../../common/http/cors-options';
import { IdempotencyInterceptor } from '../../common/idempotency/idempotency.interceptor';
import { ClientIpThrottlerGuard } from '../../common/throttler/client-ip-throttler.guard';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { testDatabaseUrl } from '../../test/db-guard';
import { GOLDEN_TODAY, syntheticExports } from '../../test/quoting-fixtures';
import { AuditInterceptor } from '../audit/audit.interceptor';
import { AuditService } from '../audit/audit.service';
import { EntitlementsService } from '../entitlements/entitlements.service';
import { CatalogImportService } from '../supplier-catalog/catalog-import.service';
import { SupplierCatalogService } from '../supplier-catalog/supplier-catalog.service';
import { CatalogResolverService } from './catalog-resolver.service';
import { importOfertareRapida } from './ofertare-rapida-import';
import { QuotingAccessGuard } from './quoting-access.guard';
import { QuotingCatalogService } from './quoting-catalog.service';
import { QuotingProjectsService } from './quoting-projects.service';
import { priceDraft, testEngineService } from '../../test/engine-inline';
import { QuotingWorkspaceController } from './quoting-workspace.controller';
import { QuotingController } from './quoting.controller';
import { QuotingEngineService } from './engine/quoting-engine.service';

// OR-4 pe PostgreSQL real, prin HTTP (aplicatia Nest cu garzile reale ale rutelor, fara JWT: un middleware de test pune
// membrul pe cerere, ca JwtAuthGuard). Dovedeste pe RASPUNSURILE din retea ce primeste spatiul de lucru:
//  - angajatul supravegheat: /calculate (ciorna intreaga) fara chei de cost si fara preturile canar, cu desenul si
//    „ce intra” pe fiecare corp; datele motorului → 403;
//  - cine vede costurile: datele motorului (fotografia de pret) calculeaza in afara serverului EXACT totalurile lui;
//  - 429 pe /calculate cu Retry-After citibil din browser (CORS);
//  - abonament expirat / fara plan: modul din /quoting/access; ciorna trimisa dupa expirare → `usedSavedDraft`;
//  - Cache-Control: no-store pe fiecare raspuns al celor doua controllere (si pe erorile din serviciu);
//  - D-OR-18: angajatul vede orele (pe corp si pe proiect), nicio suma de manopera;
//  - amprenta catalogului (catalogStamp): aceeasi in /access si /engine, se muta la o schimbare de pret si la o stergere;
//  - limitele pe membru (R6): 8 membri din acelasi IP de birou, la bugetul intreg al interfetei, nu primesc niciun 429.
jest.setTimeout(300_000);

// In productie garda globala de limite (pe IP) ruleaza INAINTEA JWT, deci nu vede membrul. Testul limitelor pune membrul
// pe cerere tot dintr-o garda globala, inregistrata dupa ea (ca JwtAuthGuard in auth.module).
@Injectable()
class TestMemberGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<{ headers: Record<string, unknown>; user?: unknown }>();
    const who = req.headers['x-test-user'];
    if (typeof who === 'string' && who) req.user = { sub: who };
    return true;
  }
}
const url = testDatabaseUrl();
const ORIGIN = 'http://localhost:3000';
(url ? describe : describe.skip)('Ofertare Rapida (OR-4) spatiul de lucru, prin HTTP', () => {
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
  const exports = syntheticExports();
  const baza = exports.find((e) => e.variant === 'baza')!;
  const CANARIES = ['987.6543', '987.65', '456.7891', '456.79', '123.4567', '123.46'];
  // cheile de cost ale testului OR-3 plus tot ce ar purta un pret, un tarif sau orele (D-OR-18)
  const COST_KEY =
    /^(cost.*|costuri|listPrice|priceOverride|variantPriceOverrides|price(?!Status$|Date$).*|pret.*|priceSnapshot|snapshot|labour.*|tarif.*|val|valoare|vanzareBrut|moneda|mat|fer|man|materiale|feronerie|manopera|adaos.*|markup.*|sections|rates|ore|hours|minute.*|rezultate|totaluri)$/;
  // primul drum la care doua valori JSON difera, fara sa conteze ordinea cheilor (ciorna stocata vs. ciorna citita prin
  // schema are aceleasi valori, cu cheile in alta ordine)
  const firstDiff = (a: unknown, b: unknown, at = '$'): string | null => {
    if (a === b) return null;
    if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)) {
      for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
        const d = firstDiff((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${at}.${k}`);
        if (d) return d;
      }
      return null;
    }
    return `${at}: ${JSON.stringify(a)?.slice(0, 80)} ≠ ${JSON.stringify(b)?.slice(0, 80)}`;
  };
  const costKeys = (x: unknown, at = '$', out: string[] = []): string[] => {
    if (Array.isArray(x)) x.forEach((v, i) => costKeys(v, `${at}[${i}]`, out));
    else if (x && typeof x === 'object')
      for (const [k, v] of Object.entries(x)) {
        if (COST_KEY.test(k)) out.push(`${at}.${k}`);
        costKeys(v, `${at}.${k}`, out);
      }
    return out;
  };

  async function user(role: 'COMPANY_USER' | 'ADMIN' = 'COMPANY_USER') {
    const u = await prisma.user.create({ data: { email: `${randomUUID()}@example.invalid`, name: 'OR-4 test', role, passwordHash: 'test' } });
    users.push(u.id);
    return u.id;
  }
  async function firm(managedSeeCosts = false) {
    const c = await prisma.company.create({
      data: { name: `OR-4 ${tag}`, cui: randomUUID(), regComNumber: 'test', addressText: 'test', county: 'test', city: 'test', lat: 44.4, lng: 26.1, status: 'APPROVED', quotingManagedSeeCosts: managedSeeCosts },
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
  async function plan(quotingTool: boolean) {
    const p = await prisma.subscriptionPlan.create({
      data: {
        code: `OR4_${tag}_${plans.length}`.toUpperCase(), priceRon: 1, includedCredits: 0, marketplaceGatingDelayMin: 0, isActive: false,
        features: { create: [{ featureKey: 'QUOTING_TOOL', enabled: quotingTool, limitValue: null }] },
      },
    });
    plans.push(p.id);
    return p.id;
  }
  const subscribe = (companyId: string, planId: string, expired = false) =>
    prisma.subscription.create({
      data: { companyId, planId, status: expired ? 'EXPIRED' : 'ACTIVE', expiresAt: new Date(Date.now() + (expired ? -1 : 1) * 86_400_000) },
    });
  async function migratedFirm(data = baza.data) {
    const f = await firm();
    await importOfertareRapida(prisma, { companyId: f.companyId, data, dryRun: false, today: GOLDEN_TODAY });
    const list = await prisma.quotingProject.findMany({ where: { companyId: f.companyId }, orderBy: { number: 'asc' } });
    return { f, projects: list };
  }

  const http = async (method: string, path: string, who: string, body?: unknown) => {
    const res = await fetch(`${base}/quoting${path}`, {
      method,
      headers: { 'content-type': 'application/json', 'x-test-user': who, origin: ORIGIN },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, headers: res.headers, text, json: text ? (JSON.parse(text) as Record<string, unknown>) : null };
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 10_000 }])],
      controllers: [QuotingController, QuotingWorkspaceController],
      providers: [
        { provide: PrismaService, useValue: prisma },
        { provide: AuditService, useValue: { log: jest.fn(), record: jest.fn() } },
        EntitlementsService,
        CatalogResolverService,
        QuotingCatalogService,
        QuotingProjectsService,
        // PR-1: piscina de calcul (configuratia implicita), oprita la app.close()
        { provide: QuotingEngineService, useFactory: testEngineService },
        CatalogImportService,
        CompanyApprovedGuard,
        QuotingAccessGuard,
        CompanyPermissionGuard,
        IdempotencyInterceptor,
        AuditInterceptor,
      ],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    // in locul JwtAuthGuard: membrul vine dintr-un antet de test
    app.use((req: { headers: Record<string, unknown>; user?: unknown }, _res: unknown, next: () => void) => {
      const who = req.headers['x-test-user'];
      if (typeof who === 'string' && who) req.user = { sub: who };
      next();
    });
    app.useGlobalFilters(new AllExceptionsFilter());
    app.enableCors(corsOptions(new Set([ORIGIN])));
    await app.listen(0, '127.0.0.1');
    base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
    projects = moduleRef.get(QuotingProjectsService);
    catalog = moduleRef.get(QuotingCatalogService);
  });

  afterAll(async () => {
    await app?.close();
    await prisma.company.deleteMany({ where: { id: { in: companies } } });
    await prisma.catalogImportBatch.deleteMany({ where: { createdByUserId: { in: users } } });
    await prisma.supplierCatalogItem.deleteMany({ where: { supplierCode: { in: supplierCodes } } });
    await prisma.idempotencyKey.deleteMany({ where: { userId: { in: users } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.subscriptionPlanFeature.deleteMany({ where: { planId: { in: plans } } });
    await prisma.subscriptionPlan.deleteMany({ where: { id: { in: plans } } });
    await prisma.$disconnect();
  });

  /* ------------------------------ fara costuri in retea (D-OR-7) ------------------------------ */
  describe('angajatul supravegheat, pe raspunsurile HTTP', () => {
    let f: Firm;
    let projectId = '';
    const M = 'EMPLOYEE_MANAGED' as const;

    beforeAll(async () => {
      const m = await migratedFirm();
      f = m.f;
      await subscribe(f.companyId, await plan(true));
      // corpul cu cele mai multe usi: balamaua canar ajunge sigur in „ce intra”
      const withDoors = m.projects.find((p) => JSON.stringify(p.draft).includes('"usi":2')) ?? m.projects[0];
      projectId = withDoors.id;
      // balama canar: pretul de lista si pretul firmei sunt canare; devine articolul implicit pe HINGE
      const admin = await user('ADMIN');
      const code = `OR4-${tag}-CANARY`;
      supplierCodes.push(code);
      const s = await supplierAdmin.create(admin, { roleCode: 'HINGE', group: 'HARDWARE', supplierName: `Furnizor de proba ${tag}`, supplierCode: code, nameRo: 'Balama canar', unit: 'PIECE', listPrice: 456.7891, currency: 'RON' });
      await catalog.upsertSelection(ctx(f, 'OWNER'), s.id, { priceOverride: 987.6543 });
      await catalog.setRoleDefault(ctx(f, 'OWNER'), 'HINGE', { supplierItemId: s.id });
      // linie extra cu pret de cost (D-OR-7)
      const p = await prisma.quotingProject.findUniqueOrThrow({ where: { id: projectId } });
      await projects.update(ctx(f, 'OWNER'), projectId, `"${p.draftRevision}"`, { draft: { ...(p.draft as object), extra: [{ nume: 'Linie extra', cant: 2, pret: 123.4567 }] } as never });
    });

    it('/calculate cu ciorna primita: fara chei de cost, fara canare; desen si „ce intra” pe fiecare corp', async () => {
      const got = await http('GET', `/projects/${projectId}`, f.users[M]);
      expect(got.status).toBe(200);
      const draft = (got.json as { draft: { corpuri: { id: string }[] } }).draft;
      const calc = await http('POST', `/projects/${projectId}/calculate`, f.users[M], { draft });
      expect(calc.status).toBe(201);
      expect(costKeys(calc.json)).toEqual([]);
      for (const c of CANARIES) expect([c, calc.text.includes(c)]).toEqual([c, false]);
      const body = calc.json as { sales: { totals: { final: number }; cabinets: { cabinetId: string }[] }; cabinets: { cabinetId: string; layout: { panels: unknown[] }; contents: { hardware: { name: string }[] } }[] };
      expect(body.cabinets.map((c) => c.cabinetId)).toEqual(draft.corpuri.map((c) => c.id));
      expect(body.cabinets.every((c) => (c.layout?.panels.length ?? 0) > 0)).toBe(true);
      // control pozitiv: balamaua canar e in „ce intra” (numele), deci lipsa pretului e dovedita pe o linie reala
      expect(body.cabinets.some((c) => c.contents.hardware.some((h) => h.name === 'Balama canar'))).toBe(true);
      expect(body.sales.totals.final).toBeGreaterThan(0);
    });

    it('celelalte rute ale spatiului de lucru: proiectul, catalogul, modul — fara chei de cost si fara canare', async () => {
      for (const path of [`/projects/${projectId}`, '/catalog?recipeSet=v1', '/access', '/projects']) {
        const r = await http('GET', path, f.users[M]);
        expect([path, r.status]).toEqual([path, 200]);
        expect([path, costKeys(r.json)]).toEqual([path, []]);
        for (const c of CANARIES) expect([path, c, r.text.includes(c)]).toEqual([path, c, false]);
      }
    });

    it('datele motorului: angajatul supravegheat → 403 (garda de permisiune), cel de incredere → 200', async () => {
      const denied = await http('GET', `/projects/${projectId}/engine`, f.users[M]);
      expect(denied.status).toBe(403);
      expect(denied.json).toMatchObject({ error: { code: 'FORBIDDEN', details: { permission: 'QUOTING_COSTS_VIEW' } } });
      for (const c of CANARIES) expect(denied.text.includes(c)).toBe(false);
      const trusted = await http('GET', `/projects/${projectId}/engine`, f.users.EMPLOYEE_TRUSTED);
      expect(trusted.status).toBe(200);
    });

    it('control pozitiv: proprietarul vede preturile canar in calcul si in datele motorului', async () => {
      const calc = await http('POST', `/projects/${projectId}/calculate`, f.users.OWNER, {});
      expect(calc.text).toContain('987.6543');
      const eng = await http('GET', `/projects/${projectId}/engine`, f.users.OWNER);
      expect(eng.text).toContain('987.6543');
      expect(eng.json).toMatchObject({ recipeSet: 'v1', engineVersion: expect.any(String), today: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
    });

    it('alta firma (abonata, cu acces la costuri): proiectul nu e al ei → 404 pe datele motorului si pe calcul, fara canare', async () => {
      const other = await firm();
      await subscribe(other.companyId, await plan(true));
      for (const [method, path] of [
        ['GET', `/projects/${projectId}/engine`],
        ['POST', `/projects/${projectId}/calculate`],
      ] as const) {
        const res = await http(method, path, other.users.OWNER, method === 'POST' ? {} : undefined);
        expect(res.status).toBe(404);
        expect(res.json).toMatchObject({ error: { code: 'QUOTING_PROJECT_NOT_FOUND' } });
        for (const c of CANARIES) expect(res.text.includes(c)).toBe(false);
      }
    });

    it('D-OR-26 pornita: angajatul supravegheat vede costurile (calcul, motor, /access); catalogul si regulile raman ale managerilor; oprita din nou → ascunse', async () => {
      await prisma.company.update({ where: { id: f.companyId }, data: { quotingManagedSeeCosts: true } });
      try {
        const calc = await http('POST', `/projects/${projectId}/calculate`, f.users[M], {});
        expect(calc.status).toBe(201);
        expect(calc.text).toContain('987.6543');
        const eng = await http('GET', `/projects/${projectId}/engine`, f.users[M]);
        expect(eng.status).toBe(200);
        expect(eng.text).toContain('987.6543');
        expect((await http('GET', '/access', f.users[M])).json).toMatchObject({
          permissions: { viewCosts: true, manageCatalog: false },
          settings: { managedSeeCosts: true },
        });
        const cat = await http('GET', '/catalog?recipeSet=v1', f.users[M]);
        expect(cat.text).toContain('987.6543');
        // QUOTING_CATALOG_MANAGE nu se schimba: alegerile din catalog raman refuzate
        const denied = await http('GET', '/catalog/supplier', f.users[M]);
        expect(denied.status).toBe(403);
        expect(denied.json).toMatchObject({ error: { details: { permission: 'QUOTING_CATALOG_MANAGE' } } });
        expect((await http('GET', '/rules', f.users[M])).status).toBe(200);
      } finally {
        await prisma.company.update({ where: { id: f.companyId }, data: { quotingManagedSeeCosts: false } });
      }
      const again = await http('POST', `/projects/${projectId}/calculate`, f.users[M], {});
      expect(costKeys(again.json)).toEqual([]);
      for (const c of CANARIES) expect(again.text.includes(c)).toBe(false);
      expect((await http('GET', `/projects/${projectId}/engine`, f.users[M])).status).toBe(403);
      expect((await http('GET', '/access', f.users[M])).json).toMatchObject({ permissions: { viewCosts: false }, settings: { managedSeeCosts: false } });
    });

    it('D-OR-26 pornita in timpul editarii: ciorna ascunsa a angajatului (extra fara pret, montaj fara oameni × ore) se salveaza si se calculeaza cu campurile stocate', async () => {
      const own = ctx(f, 'OWNER');
      const base = (await projects.get(own, projectId)) as unknown as { draft: Record<string, unknown>; draftRevision: number };
      const p = (await projects.create(own, f.users.OWNER, { title: 'D-OR-26 tranzitie', recipeSet: 'v1', draft: base.draft as never })) as unknown as { id: string };
      const full = {
        ...base.draft,
        extra: [{ nume: 'Transport special', cant: 1, pret: 321.5 }],
        ajustari: { ...((base.draft.ajustari as object) ?? {}), montaj: { method: 'HOURS', people: 2, hours: 6 }, montajActiv: false },
      };
      const r0 = (await projects.get(own, p.id)) as unknown as { draftRevision: number };
      await projects.update(own, p.id, String(r0.draftRevision), { draft: full });
      const managedOff = { ...ctx(f, M), permissionSettings: { managedSeeQuotingCosts: false } } as CompanyContext;
      const seen = (await projects.get(managedOff, p.id)) as unknown as { draft: { extra: Record<string, unknown>[]; ajustari: { montaj: Record<string, unknown> } }; draftRevision: number };
      expect(seen.draft.extra[0]).not.toHaveProperty('pret');
      expect(seen.draft.ajustari.montaj).not.toHaveProperty('people');
      // setarea porneste; angajatul trimite ciorna din fila lui (cea ascunsa), cu o editare
      const managedOn = { ...ctx(f, M), permissionSettings: { managedSeeQuotingCosts: true } } as CompanyContext;
      const edited = { ...seen.draft, materiale: { ...((seen.draft as Record<string, unknown>).materiale as object) } };
      const calc = (await projects.calculate(managedOn, p.id, { draft: edited })) as unknown as { totals: { montaj: number; final: number } };
      const ownCalc = (await projects.calculate(own, p.id, {})) as unknown as { totals: { montaj: number; final: number } };
      expect([calc.totals.montaj, calc.totals.final]).toEqual([ownCalc.totals.montaj, ownCalc.totals.final]);
      await projects.update(managedOn, p.id, String(seen.draftRevision), { draft: edited });
      const after = (await projects.get(own, p.id)) as unknown as { draft: { extra: Record<string, unknown>[]; ajustari: { montaj: Record<string, unknown> } } };
      expect(after.draft.extra).toEqual([{ nume: 'Transport special', cant: 1, pret: 321.5 }]);
      expect(after.draft.ajustari.montaj).toMatchObject({ method: 'HOURS', people: 2, hours: 6 });
      // cine trimite ciorna intreaga isi schimba liniile extra si montajul, ca inainte
      const r2 = (await projects.get(own, p.id)) as unknown as { draftRevision: number };
      await projects.update(managedOn, p.id, String(r2.draftRevision), { draft: { ...full, extra: [{ nume: 'Transport special', cant: 2, pret: 300 }] } });
      expect(((await projects.get(own, p.id)) as unknown as { draft: { extra: unknown[] } }).draft.extra).toEqual([{ nume: 'Transport special', cant: 2, pret: 300 }]);
    });

    it('/access: angajatul supravegheat nu vede costurile; proprietarul da; modul FULL', async () => {
      expect((await http('GET', '/access', f.users[M])).json).toMatchObject({ mode: 'FULL', permissions: { viewCosts: false, manageCatalog: false } });
      expect((await http('GET', '/access', f.users.OWNER)).json).toMatchObject({ mode: 'FULL', permissions: { viewCosts: true, manageCatalog: true } });
    });

    it('D-OR-18 („Vizibile, fara lei”): angajatul primeste orele pe corp si pe proiect, egale cu ale motorului; nicio suma de manopera', async () => {
      const emp = await http('POST', `/projects/${projectId}/calculate`, f.users[M], {});
      const own = await http('POST', `/projects/${projectId}/calculate`, f.users.OWNER, {});
      const e = emp.json as { workHours: number; cabinets: { cabinetId: string; workHours: number }[] };
      const o = own.json as { totals: { ore: number; rezultate: { corp: { id: string }; r: { ore: number; manopera: { A: { valoare: number }; B: { value: number } } } }[] } };
      const r2 = (n: number) => Math.round(n * 100) / 100;
      expect(e.workHours).toBe(r2(o.totals.ore));
      expect(e.workHours).toBeGreaterThan(0);
      expect(e.cabinets.map((c) => [c.cabinetId, c.workHours])).toEqual(o.totals.rezultate.map((x) => [x.corp.id, r2(x.r.ore)]));
      // nicio cheie de manopera sau de tarif (costKeys interzice labour.*, manopera, man, ore, hours, val, valoare) si nicio
      // valoare de manopera din rezultatul proprietarului, ca text
      expect(costKeys(emp.json)).toEqual([]);
      // (doar valorile cu zecimale: un numar intreg poate fi si o dimensiune de piesa)
      const lei = o.totals.rezultate.flatMap((x) => [x.r.manopera.A.valoare, x.r.manopera.B.value]).filter((v) => v > 0 && !Number.isInteger(v));
      expect(lei.length).toBeGreaterThan(0);
      for (const v of lei) expect([v, emp.text.includes(String(v))]).toEqual([v, false]);
      expect(emp.text).not.toMatch(/"people"|"hours"/);
    });

    // OR-4 etapa 2a, runda 1 (A): estimarea pe metru a angajatului mergea prin /calculate, care pune la loc liniile extra si
    // montajul pe ore ale proiectului (restoreHiddenForNonViewer / pinForNonViewer) → pretul pe metru umflat. Ruta ei
    // (/estimate) calculeaza doar estimarea, cu `extra: []` si `ajustari: {}` puse de server.
    it('runda 1 2a: /estimate da angajatului pretul de vanzare al estimarii proprietarului din browser; extra si montajul pe ore ale proiectului nu intra, un montaj trimis nu conteaza', async () => {
      // montajul pe ore al proiectului, pus de proprietar (D-OR-15), langa linia extra cu pret din beforeAll
      const p0 = await prisma.quotingProject.findUniqueOrThrow({ where: { id: projectId } });
      const stored = p0.draft as { ajustari?: Record<string, unknown>; materiale?: unknown; extra?: unknown[] };
      await projects.update(ctx(f, 'OWNER'), projectId, `"${p0.draftRevision}"`, {
        draft: { ...stored, ajustari: { ...(stored.ajustari ?? {}), montaj: { method: 'HOURS', people: 2, hours: 6 }, montajActiv: false } } as never,
      });
      expect((stored.extra ?? []).length).toBeGreaterThan(0);
      const composed = composePerMeter('bucatarie', 3);
      if (!composed.ok) throw new Error(composed.error);
      // ce trimite dialogul (estimateDraft), plus un montaj pe ore scris de mana: nu trebuie sa conteze
      const draft = {
        camere: [{ ...composed.room }],
        corpuri: composed.cabinets.map((x) => ({ ...x })),
        extra: [{ nume: 'Linie extra de mana', cant: 1, pret: 5000 }],
        ajustari: { montaj: { method: 'HOURS', people: 1, hours: 1 }, discountTip: 'procent', discountVal: 10 },
        ...(stored.materiale ? { materiale: stored.materiale } : {}),
      };
      // referinta: estimarea proprietarului in browser = datele motorului prin retea + estimatePerMeterV2 (ca estimateLocal)
      const eng = (await http('GET', `/projects/${projectId}/engine`, f.users.OWNER)).json as { snapshot: PriceSnapshot; today: string };
      const snap = resolvedFromSnapshot(eng.snapshot);
      const ref = estimatePerMeterV2('bucatarie', 3, snap.catalog as never, { today: eng.today, resolved: snap.resolved, projectMaterials: stored.materiale } as never);
      if (!ref.ok) throw new Error(ref.error);

      const est = await http('POST', `/projects/${projectId}/estimate`, f.users[M], { draft });
      expect(est.status).toBe(201);
      expect(costKeys(est.json)).toEqual([]);
      for (const c of CANARIES) expect([c, est.text.includes(c)]).toEqual([c, false]);
      const t = (est.json as { sales: { totals: { products: number; net: number; vat: number; final: number; installation: number; discount: number } } }).sales.totals;
      expect({ products: t.products, net: t.net, vat: t.vat, final: t.final }).toEqual({ products: ref.totals.products, net: ref.totals.net, vat: ref.totals.vat, final: ref.totals.final });
      expect([t.installation, t.discount]).toEqual([0, 0]);
      expect(t.net).toBe(t.products);

      // control pozitiv: aceeasi ciorna prin /calculate (drumul de dinainte) ia linia extra si montajul pe ore ale proiectului
      // (fara discountul scris de mana, pe care /calculate il aplica: controlul compara totalurile)
      const calc = await http('POST', `/projects/${projectId}/calculate`, f.users[M], { draft: { ...draft, ajustari: {} } });
      expect([calc.status, calc.status === 201 ? '' : calc.text]).toEqual([201, '']);
      const c =(calc.json as { sales: { totals: { products: number; final: number; installation: number } } }).sales.totals;
      expect(c.installation).toBeGreaterThan(0);
      expect(c.products).toBeGreaterThan(t.products);
      expect(c.final).toBeGreaterThan(t.final);

      // proprietarul pe aceeasi ruta: totalurile motorului, tot fara extra si fara montaj
      const own = (await http('POST', `/projects/${projectId}/estimate`, f.users.OWNER, { draft })).json as { totals: { final: number; montaj: number; produse: number } };
      expect([own.totals.final, own.totals.montaj]).toEqual([ref.totals.final, 0]);
      // fara ciorna → 400 (nu ciorna salvata)
      expect((await http('POST', `/projects/${projectId}/estimate`, f.users[M], {})).json).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });
    });

    // runda 2 2a (r1-remove-prunes-any-emptied-room): regula camerelor golite se sprijina pe semnul camerei facute de un
    // sablon / o estimare. Daca serverul l-ar pierde, camerele sabloanelor n-ar mai iesi niciodata dupa o reincarcare
    it('runda 2 2a: semnul camerei de sablon („origine”) ramane la salvare si la recitire — salvat de proprietar si de angajat', async () => {
      for (const who of ['OWNER', M] as const) {
        const p = await prisma.quotingProject.findUniqueOrThrow({ where: { id: projectId } });
        const draft = p.draft as { camere: Record<string, unknown>[] };
        const origine = { sursa: who === 'OWNER' ? 'sablon' : 'estimare', nume: `Sablon ${who}`, optiuni: { cornisa: true, bandouLed: false } };
        const camere = draft.camere.map((r, i) => (i === 0 ? { ...r, origine } : r));
        await projects.update(ctx(f, who), projectId, `"${p.draftRevision}"`, { draft: { ...draft, camere } } as never);
        for (const reader of ['OWNER', M] as const) {
          const got = await http('GET', `/projects/${projectId}`, f.users[reader]);
          expect([who, reader, got.status]).toEqual([who, reader, 200]);
          const room = (got.json as { draft: { camere: Record<string, unknown>[] } }).draft.camere[0];
          expect([who, reader, room.origine]).toEqual([who, reader, origine]);
        }
      }
    });
  });

  /* ------------------------------ calculul din browser = calculul serverului ------------------------------ */
  it('fotografia de pret din /engine (JSON prin retea) da exact totalurile serverului, pe toate exporturile de proba', async () => {
    const diffs: string[] = [];
    let n = 0;
    for (const e of exports) {
      const m = await migratedFirm(e.data);
      await subscribe(m.f.companyId, await plan(true));
      const eng = (await http('GET', `/projects/${m.projects[0].id}/engine`, m.f.users.OWNER)).json as { snapshot: PriceSnapshot; catalogWarnings: string[]; today: string };
      const fromSnap = { ...resolvedFromSnapshot(eng.snapshot), warnings: eng.catalogWarnings } as unknown as EngineCatalog;
      for (const p of m.projects) {
        const server = (await projects.calculate(ctx(m.f, 'OWNER'), p.id)) as { totals: unknown };
        const local = priceDraft(p.draft as never, fromSnap, eng.today);
        n++;
        const d = firstDiff(local, server.totals);
        if (d) diffs.push(`${e.variant} ${p.number}: ${d}`);
      }
    }
    expect(diffs).toEqual([]);
    expect(n).toBe(36);
  });

  /* ------------------------------ 429 si Retry-After ------------------------------ */
  it('/calculate: a 21-a cerere pe minut a aceluiasi membru → 429 cu Retry-After, expus prin CORS', async () => {
    const m = await migratedFirm();
    await subscribe(m.f.companyId, await plan(true));
    const who = m.f.users.MANAGER;
    const empty = { draft: { camere: [], corpuri: [], extra: [], ajustari: {} } };
    const statuses: number[] = [];
    let last: Awaited<ReturnType<typeof http>> | null = null;
    for (let i = 0; i < 21; i++) {
      last = await http('POST', `/projects/${m.projects[0].id}/calculate`, who, empty);
      statuses.push(last.status);
    }
    expect(statuses.slice(0, 20).every((s) => s === 201)).toBe(true);
    expect(last!.status).toBe(429);
    expect(Number(last!.headers.get('retry-after'))).toBeGreaterThan(0);
    expect((last!.headers.get('access-control-expose-headers') ?? '').toLowerCase()).toContain('retry-after');
    expect(last!.json).toMatchObject({ error: { code: 'RATE_LIMITED' } });
  });

  /* ------------------------------ abonamentul (D-OR-12) ------------------------------ */
  it('abonament expirat: /access READ_ONLY; datele motorului → 403 readOnly; proiectul, exportul si calculul ciornei salvate merg', async () => {
    const m = await migratedFirm();
    await subscribe(m.f.companyId, await plan(true), true);
    const owner = m.f.users.OWNER;
    expect((await http('GET', '/access', owner)).json).toMatchObject({ mode: 'READ_ONLY', readOnlyReason: 'NO_ACTIVE_SUBSCRIPTION', lastExpired: expect.any(Object) });
    const eng = await http('GET', `/projects/${m.projects[0].id}/engine`, owner);
    expect(eng.status).toBe(403);
    expect(eng.json).toMatchObject({ error: { code: 'SUBSCRIPTION_INACTIVE', details: { readOnly: true } } });
    expect((await http('GET', `/projects/${m.projects[0].id}`, owner)).status).toBe(200);
    expect((await http('GET', `/projects/${m.projects[0].id}/export`, owner)).status).toBe(200);
    const savedCalc = await http('POST', `/projects/${m.projects[0].id}/calculate`, owner, {});
    expect(savedCalc.status).toBe(201);
    expect(savedCalc.json).not.toHaveProperty('usedSavedDraft');
    const save = await http('PUT', `/projects/${m.projects[0].id}`, owner, { title: 'x' });
    expect(save.status).toBe(403);
    // o ciorna trimisa dupa expirare nu se calculeaza: raspunsul (pretul ciornei salvate) o spune, si angajatului
    const edited = { ...(m.projects[0].draft as object), corpuri: [] };
    for (const who of [owner, m.f.users.EMPLOYEE_MANAGED]) {
      const withBody = await http('POST', `/projects/${m.projects[0].id}/calculate`, who, { draft: edited });
      expect(withBody.status).toBe(201);
      expect(withBody.json).toMatchObject({ usedSavedDraft: true });
    }
    const ownerBody = (await http('POST', `/projects/${m.projects[0].id}/calculate`, owner, { draft: edited })).json as { totals: { final: number } };
    expect(ownerBody.totals.final).toBe((savedCalc.json as { totals: { final: number } }).totals.final);
  });

  // runda 1 2a (B): estimarea e un calcul nou → in doar citire se refuza (nu se calculeaza ciorna salvata in locul ei), cu
  // codul pe care dialogul il arata; ambele feluri de doar citire (abonament expirat, plan fara QUOTING_TOOL — D-OR-16)
  it('runda 1 2a: /estimate in doar citire → 403 cu readOnly (expirat: SUBSCRIPTION_INACTIVE; plan fara functie: PLAN_FEATURE_REQUIRED)', async () => {
    const composed = composePerMeter('dormitor', 3);
    if (!composed.ok) throw new Error(composed.error);
    const draft = { camere: [{ ...composed.room }], corpuri: composed.cabinets, extra: [], ajustari: {} };
    const expired = await migratedFirm();
    await subscribe(expired.f.companyId, await plan(true), true);
    const noFeature = await migratedFirm();
    await subscribe(noFeature.f.companyId, await plan(false));
    for (const [m, code, reason] of [
      [expired, 'SUBSCRIPTION_INACTIVE', 'NO_ACTIVE_SUBSCRIPTION'],
      [noFeature, 'PLAN_FEATURE_REQUIRED', 'PLAN_WITHOUT_FEATURE'],
    ] as const) {
      expect((await http('GET', '/access', m.f.users.OWNER)).json).toMatchObject({ mode: 'READ_ONLY', readOnlyReason: reason });
      for (const who of [m.f.users.OWNER, m.f.users.EMPLOYEE_MANAGED]) {
        const r = await http('POST', `/projects/${m.projects[0].id}/estimate`, who, { draft });
        expect([code, r.status]).toEqual([code, 403]);
        expect(r.json).toMatchObject({ error: { code, details: { readOnly: true, reason } } });
      }
    }
  });

  it('runda 2 (G5): id-uri de corp duplicate in ciorna salvata → citite unice si deterministe, fara nicio scriere; pretul ciornei salvate are aceleasi chei', async () => {
    const m = await migratedFirm();
    const p0 = m.projects[0];
    const d = p0.draft as { corpuri: { id: string }[] };
    expect(d.corpuri.length).toBeGreaterThanOrEqual(2);
    const dup = d.corpuri[0].id;
    // scrisa direct (API vechi / import): al doilea corp are id-ul primului
    const stored = { ...d, corpuri: d.corpuri.map((c, i) => (i === 1 ? { ...c, id: dup } : c)) };
    await prisma.quotingProject.update({ where: { id: p0.id }, data: { draft: stored as object } });
    const rev = (await prisma.quotingProject.findUniqueOrThrow({ where: { id: p0.id } })).draftRevision;
    await subscribe(m.f.companyId, await plan(true), true);
    for (const who of [m.f.users.OWNER, m.f.users.EMPLOYEE_MANAGED]) {
      const a1 = (await http('GET', `/projects/${p0.id}`, who)).json as { draft: { corpuri: { id: string }[] }; draftRevision: number };
      const a2 = (await http('GET', `/projects/${p0.id}`, who)).json as { draft: { corpuri: { id: string }[] } };
      const ids = a1.draft.corpuri.map((c) => c.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids.slice(0, 2)).toEqual([dup, `${dup}~2`]);
      expect(a2.draft.corpuri.map((c) => c.id)).toEqual(ids);
      expect(a1.draftRevision).toBe(rev);
    }
    // doar citire: calculul ciornei salvate (fara corp) — vederea angajatului are cate un rand pe fiecare id al listei
    const calc = (await http('POST', `/projects/${p0.id}/calculate`, m.f.users.EMPLOYEE_MANAGED, {})).json as { cabinets: { cabinetId: string }[] };
    expect(calc.cabinets.map((c) => c.cabinetId).slice(0, 2)).toEqual([dup, `${dup}~2`]);
    // nimic scris: aceeasi revizie, aceleasi id-uri in baza
    const after = await prisma.quotingProject.findUniqueOrThrow({ where: { id: p0.id } });
    expect(after.draftRevision).toBe(rev);
    expect((after.draft as { corpuri: { id: string }[] }).corpuri[1].id).toBe(dup);
  });

  /* ------------------------------ cache HTTP (engine-snapshot-http-disk-cache) ------------------------------ */
  it('Cache-Control: no-store pe fiecare raspuns /quoting al celor doua controllere, si pe o eroare din serviciu', async () => {
    const m = await migratedFirm();
    await subscribe(m.f.companyId, await plan(true));
    const owner = m.f.users.OWNER;
    const id = m.projects[0].id;
    const checks: [string, string, unknown?][] = [
      ['GET', '/access'],
      ['GET', `/projects/${id}/engine`],
      ['GET', '/rules'],
      ['GET', '/catalog?recipeSet=v1'],
      ['GET', '/projects'],
      ['GET', `/projects/${id}`],
      ['GET', `/projects/${id}/versions`],
      ['GET', `/projects/${id}/export`],
      ['POST', `/projects/${id}/calculate`, {}],
      ['GET', `/projects/${randomUUID()}`],
      ['GET', `/projects/${randomUUID()}/engine`],
    ];
    const seen: [string, number, string | null, string | null][] = [];
    for (const [method, path, body] of checks) {
      const r = await http(method, path, owner, body);
      seen.push([path, r.status, r.headers.get('cache-control'), r.headers.get('pragma')]);
    }
    for (const [path, , cc, pragma] of seen) expect([path, cc, pragma]).toEqual([path, 'no-store', 'no-cache']);
    // controlul: cele doua erori sunt chiar erori din serviciu (proiect strain), nu raspunsuri de date
    expect(seen.slice(-2).map((x) => x[1])).toEqual([404, 404]);
  });

  /* ------------------------------ prospetimea datelor motorului ------------------------------ */
  it('amprenta catalogului: aceeasi in /access si /engine; se muta la o schimbare de pret si la o stergere, nu altfel', async () => {
    const m = await migratedFirm();
    await subscribe(m.f.companyId, await plan(true));
    const owner = m.f.users.OWNER;
    const stamp = async () => (await http('GET', '/access', owner)).json!.catalogStamp as string;
    const s0 = await stamp();
    expect(s0).toMatch(/^[0-9a-f]{32}$/);
    const eng = (await http('GET', `/projects/${m.projects[0].id}/engine`, owner)).json as { catalogStamp: string };
    expect(eng.catalogStamp).toBe(s0);
    // o salvare de proiect nu e o schimbare de catalog
    const p = await prisma.quotingProject.findUniqueOrThrow({ where: { id: m.projects[0].id } });
    await projects.update(ctx(m.f, 'OWNER'), p.id, `"${p.draftRevision}"`, { title: 'alt titlu' } as never);
    expect(await stamp()).toBe(s0);
    // pretul unui articol propriu
    const item = await prisma.companyCatalogItem.findFirstOrThrow({ where: { companyId: m.f.companyId, listPrice: { not: null } } });
    await prisma.companyCatalogItem.update({ where: { id: item.id }, data: { listPrice: Number(item.listPrice) + 1 } });
    const s1 = await stamp();
    expect(s1).not.toBe(s0);
    // stergerea unui implicit pe rol (updated_at maxim nu se schimba neaparat; numarul de randuri da)
    const def = await prisma.companyRoleDefault.findFirstOrThrow({ where: { companyId: m.f.companyId } });
    await prisma.companyRoleDefault.delete({ where: { companyId_roleCode: { companyId: def.companyId, roleCode: def.roleCode } } });
    const s2 = await stamp();
    expect(s2).not.toBe(s1);
    // alta firma nu muta amprenta acestei firme
    const other = await migratedFirm();
    await prisma.companyCatalogItem.updateMany({ where: { companyId: other.f.companyId }, data: { listPrice: 1 } });
    expect(await stamp()).toBe(s2);
  });

  it('fara plan si fara proiecte: /access → NONE (200, pagina arata ce include planul); proiectele → 403 PLAN_FEATURE_REQUIRED', async () => {
    const f = await firm();
    const a = await http('GET', '/access', f.users.OWNER);
    expect(a.status).toBe(200);
    expect(a.json).toMatchObject({ mode: 'NONE' });
    const list = await http('GET', '/projects', f.users.OWNER);
    expect(list.status).toBe(403);
    expect(list.json).toMatchObject({ error: { code: 'PLAN_FEATURE_REQUIRED' } });
  });

  /* ------------------------------ D-OR-37 (sprintul 18b) ------------------------------ */
  it('D-OR-37: crearea si editarea refuza campurile clientului (400, nimic scris); proiectul, lista si exportul nu au „client”', async () => {
    const f = await firm();
    await subscribe(f.companyId, await plan(true));
    const owner = f.users.OWNER;
    const santinela = { clientName: 'Client SANTINELA', clientEmail: 'santinela@example.invalid', clientPhone: '0799 555 000', clientAddressText: 'Strada Santinela 1' };
    const before = await prisma.quotingProject.count({ where: { companyId: f.companyId } });
    for (const [k, v] of Object.entries(santinela)) {
      const r = await http('POST', '/projects', owner, { title: 'Bucatarie', [k]: v });
      expect([k, r.status, (r.json?.error as Record<string, unknown> | undefined)?.code]).toEqual([k, 400, 'VALIDATION_ERROR']);
    }
    expect(await prisma.quotingProject.count({ where: { companyId: f.companyId } })).toBe(before);
    const created = await http('POST', '/projects', owner, { title: 'Bucatarie' });
    expect(created.status).toBe(201);
    const id = String(created.json!.id);
    const rev = Number(created.json!.draftRevision);
    for (const [k, v] of Object.entries(santinela)) {
      const r = await fetch(`${base}/quoting/projects/${id}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'x-test-user': owner, origin: ORIGIN, 'if-match': String(rev) },
        body: JSON.stringify({ [k]: v }),
      });
      expect([k, r.status, ((await r.json()) as { error?: { code?: string } }).error?.code]).toEqual([k, 400, 'VALIDATION_ERROR']);
    }
    expect((await prisma.quotingProject.findUniqueOrThrow({ where: { id } })).draftRevision).toBe(rev);
    // control pozitiv: acelasi PUT, cu aceleasi antete, fara campuri client* → 200
    const ok = await fetch(`${base}/quoting/projects/${id}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-test-user': owner, origin: ORIGIN, 'if-match': String(rev) },
      body: JSON.stringify({ title: 'Bucatarie in L' }),
    });
    expect(ok.status).toBe(200);
    expect((await prisma.quotingProject.findUniqueOrThrow({ where: { id } })).draftRevision).toBe(rev + 1);
    for (const path of [`/projects/${id}`, '/projects', `/projects/${id}/export`]) {
      const r = await http('GET', path, owner);
      expect([path, r.status]).toEqual([path, 200]);
      expect([path, /"client(Name|Email|Phone|AddressText)?"\s*:/.test(r.text)]).toEqual([path, false]);
      for (const v of Object.values(santinela)) expect([path, r.text.includes(v)]).toEqual([path, false]);
    }
  });

  /* ------------------------------ limitele pe membru (R6) ------------------------------ */
  // Aplicatia de aici are garzile de productie pentru limite: ClientIpThrottlerGuard global (100 / min pe IP si ruta, inaintea
  // membrului) + limitele pe membru din quoting-throttle.ts; IP-ul vine din antetul de incredere (x-real-ip, peer loopback),
  // ca intr-un birou: toti membrii au acelasi IP.
  describe('limitele pe membru: un birou in spatele aceluiasi IP', () => {
    let office: INestApplication;
    let officeBase = '';
    const OFFICE_IP = '203.0.113.50';
    beforeAll(async () => {
      const moduleRef = await Test.createTestingModule({
        imports: [ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 100 }])],
        controllers: [QuotingController, QuotingWorkspaceController],
        providers: [
          { provide: APP_GUARD, useClass: ClientIpThrottlerGuard },
          { provide: APP_GUARD, useClass: TestMemberGuard },
          { provide: PrismaService, useValue: prisma },
          { provide: AuditService, useValue: { log: jest.fn(), record: jest.fn() } },
          EntitlementsService,
          CatalogResolverService,
          QuotingCatalogService,
          QuotingProjectsService,
          // PR-1: piscina de calcul (configuratia implicita), oprita la app.close()
          { provide: QuotingEngineService, useFactory: testEngineService },
          CatalogImportService,
          CompanyApprovedGuard,
          QuotingAccessGuard,
          CompanyPermissionGuard,
          IdempotencyInterceptor,
          AuditInterceptor,
        ],
      }).compile();
      office = moduleRef.createNestApplication({ logger: false });
      office.use(clientIpMiddleware('x-real-ip'));
      office.useGlobalFilters(new AllExceptionsFilter());
      office.enableCors(corsOptions(new Set([ORIGIN])));
      await office.listen(0, '127.0.0.1');
      officeBase = `http://127.0.0.1:${(office.getHttpServer().address() as AddressInfo).port}`;
    });
    afterAll(async () => {
      await office?.close();
    });
    const officeHttp = async (method: string, path: string, who: string, body?: unknown, ifMatch?: number) => {
      const headers: Record<string, string> = { 'content-type': 'application/json', 'x-test-user': who, 'x-real-ip': OFFICE_IP, origin: ORIGIN };
      if (ifMatch !== undefined) headers['if-match'] = String(ifMatch);
      const res = await fetch(`${officeBase}/quoting${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await res.text();
      return { status: res.status, json: text ? (JSON.parse(text) as Record<string, unknown>) : null };
    };

    it('8 membri, acelasi IP, fiecare la bugetul interfetei (15 calcule, 40 de salvari, citiri periodice) intr-un minut: niciun 429', async () => {
      const m = await migratedFirm();
      await subscribe(m.f.companyId, await plan(true));
      const members: { id: string; viewCosts: boolean }[] = Object.entries(m.f.users).map(([role, id]) => ({ id, viewCosts: role !== 'EMPLOYEE_MANAGED' }));
      for (let i = 0; i < 4; i++) {
        const id = await user();
        await prisma.companyMember.create({ data: { companyId: m.f.companyId, userId: id, role: i % 2 ? 'EMPLOYEE_TRUSTED' : 'EMPLOYEE_MANAGED' } });
        members.push({ id, viewCosts: i % 2 === 1 });
      }
      expect(members).toHaveLength(8);
      const base = m.projects[0].draft as { corpuri: { latime?: number }[] } & Record<string, unknown>;
      const small = { ...base, corpuri: base.corpuri.slice(0, 2) };
      const statuses: Record<string, number[]> = {};
      const note = (route: string, status: number) => (statuses[route] ??= []).push(status);

      // fiecare membru: proiectul lui, apoi un minut de lucru la plafonul interfetei, toti in acelasi timp
      await Promise.all(
        members.map(async (mem, k) => {
          const created = await officeHttp('POST', '/projects', mem.id, { title: `R6 ${k}`, draft: small });
          note('create', created.status);
          const id = String(created.json?.id);
          let rev = Number(created.json?.draftRevision);
          for (let i = 0; i < 40; i++) {
            if (i % 13 === 0) {
              note('access', (await officeHttp('GET', '/access', mem.id)).status);
              note('project', (await officeHttp('GET', `/projects/${id}`, mem.id)).status);
              if (mem.viewCosts) note('engine', (await officeHttp('GET', `/projects/${id}/engine`, mem.id)).status);
            }
            const draft = { ...small, corpuri: small.corpuri.map((c, j) => (j === 0 ? { ...c, latime: 500 + i } : c)) };
            const saved = await officeHttp('PUT', `/projects/${id}`, mem.id, { draft }, rev);
            note('save', saved.status);
            if (saved.status === 200) rev = Number(saved.json?.draftRevision);
            if (i % 3 === 0 || i === 1) note('calculate', (await officeHttp('POST', `/projects/${id}/calculate`, mem.id, { draft })).status);
          }
        }),
      );
      const summary = Object.fromEntries(Object.entries(statuses).map(([r, l]) => [r, { n: l.length, codes: [...new Set(l)].sort() }]));
      expect(summary).toEqual({
        create: { n: 8, codes: [201] },
        access: { n: 32, codes: [200] },
        project: { n: 32, codes: [200] },
        engine: { n: 20, codes: [200] },
        save: { n: 320, codes: [200] },
        calculate: { n: 120, codes: [201] },
      });

      // limita ramane pe membru: unul care trece de 20 de calcule primeste 429, colegul din acelasi IP nu
      const [first, second] = members;
      const firstProject = (await prisma.quotingProject.findFirst({ where: { companyId: m.f.companyId, title: 'R6 0' } }))!;
      const secondProject = (await prisma.quotingProject.findFirst({ where: { companyId: m.f.companyId, title: 'R6 1' } }))!;
      const extra: number[] = [];
      for (let i = 0; i < 6; i++) extra.push((await officeHttp('POST', `/projects/${firstProject.id}/calculate`, first.id, {})).status);
      expect(extra.slice(0, 5).every((x) => x === 201)).toBe(true);
      expect(extra[5]).toBe(429);
      expect((await officeHttp('POST', `/projects/${secondProject.id}/calculate`, second.id, {})).status).toBe(201);
      // fiecare ruta are contorul ei: cel oprit la calcul isi citeste proiectul mai departe
      expect((await officeHttp('GET', `/projects/${firstProject.id}`, first.id)).status).toBe(200);
    });
  });
});
