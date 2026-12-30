import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ForbiddenException } from '@nestjs/common';
import {
  MAX_CABINET_COUNT, MAX_CABINET_FRONTS, MAX_NESTED_PIECES, MAX_RECIPE_LINES, nestedPieceCountV2, resolveRecipes, resolvedFromSnapshot,
  type RecipeRow,
} from '@marketplace/pricing';
import { QUOTING_RECIPES_MAX, QUOTING_RECIPE_LINES_MAX, can } from '@marketplace/shared';
import type { CompanyMemberRole, Prisma } from '@prisma/client';
import type { CompanyContext } from '../../common/company-context/company-context';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { testDatabaseUrl } from '../../test/db-guard';
import { GOLDEN_TODAY, syntheticExports } from '../../test/quoting-fixtures';
import { QUOTING_ROUTES, routeHandlers } from '../../test/quoting-routes';
import type { AccessTokenPayload } from '../auth/auth.constants';
import { EntitlementsService } from '../entitlements/entitlements.service';
import { roleDefaultProblem, roleGroups } from '../supplier-catalog/catalog-item-shape';
import { CatalogImportService } from '../supplier-catalog/catalog-import.service';
import { SupplierCatalogService } from '../supplier-catalog/supplier-catalog.service';
import { CatalogResolverService } from './catalog-resolver.service';
import { importOfertareRapida, legacyProjectTitle, LEGACY_FREE_TEXT_KEYS, type ImportReport, type OfertareRapidaExport } from './ofertare-rapida-import';
import { QuotingCatalogService } from './quoting-catalog.service';
import { QuotingProjectsService } from './quoting-projects.service';
import { priceDraft, testEngineService } from '../../test/engine-inline';
import type { EngineRunner } from './ofertare-rapida-import';
import { bucharestToday } from './quoting.helpers';
import { QuotingController } from './quoting.controller';

// OR-3 pe PostgreSQL real (doar TEST_DATABASE_URL local, db-guard): migrarea pe exportul de proba (setul de aur
// anonimizat), pretul firmei, versiunile imuabile, numerotarea, contorul lunar sub concurenta, abonamentul expirat
// si „fara preturi de cost” pentru angajatul supravegheat pe FIECARE ruta /quoting pe care o poate chema.
jest.setTimeout(300_000);
const url = testDatabaseUrl();
(url ? describe : describe.skip)('Ofertare Rapida (OR-3) against PostgreSQL', () => {
  const prisma = new PrismaService(url ? { datasources: { db: { url } } } : undefined);
  const entitlements = new EntitlementsService(prisma);
  const resolver = new CatalogResolverService(prisma);
  const catalog = new QuotingCatalogService(prisma, resolver, entitlements);
  const engine = testEngineService();
  const projects = new QuotingProjectsService(prisma, resolver, engine);
  // PR-1: importul calculeaza in piscina; testele care schimba rezultatul motorului nou invelesc piscina reala
  const priceSpy = (fn: (job: { kind: string }, real: () => Promise<unknown>) => Promise<unknown>): EngineRunner => ({
    run: <T>(job: Parameters<EngineRunner['run']>[0], o?: Parameters<EngineRunner['run']>[1]) =>
      (job.kind === 'price' ? fn(job, () => engine.pool.run(job, o)) : engine.pool.run(job, o)) as Promise<T>,
  });
  const imports = new CatalogImportService(prisma);
  const supplierAdmin = new SupplierCatalogService(prisma);
  const controller = new QuotingController(projects, catalog, imports);
  const companies: string[] = [];
  const users: string[] = [];
  const plans: string[] = [];
  const supplierCodes: string[] = [];
  const tag = randomUUID().slice(0, 8);
  const exports = syntheticExports();
  const baza = exports.find((e) => e.variant === 'baza')!;

  async function user(role: 'COMPANY_USER' | 'ADMIN' = 'COMPANY_USER') {
    const u = await prisma.user.create({ data: { email: `${randomUUID()}@example.invalid`, name: 'OR-3 test', role, passwordHash: 'test' } });
    users.push(u.id);
    return u.id;
  }
  async function firm(managedSeeCosts = false) {
    const c = await prisma.company.create({
      data: { name: `OR-3 ${tag}`, cui: randomUUID(), regComNumber: 'test', addressText: 'test', county: 'test', city: 'test', lat: 44.4, lng: 26.1, status: 'APPROVED', quotingManagedSeeCosts: managedSeeCosts },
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
  const who = (f: Firm, role: CompanyMemberRole) => ({ sub: f.users[role] }) as AccessTokenPayload;
  const ban = (a: unknown, b: unknown) => Math.round(Number(a) * 100) === Math.round(Number(b) * 100);

  afterAll(async () => {
    await engine.onModuleDestroy();
    await prisma.company.deleteMany({ where: { id: { in: companies } } });
    await prisma.catalogImportBatch.deleteMany({ where: { createdByUserId: { in: users } } });
    await prisma.supplierCatalogItem.deleteMany({ where: { supplierCode: { in: supplierCodes } } });
    await prisma.idempotencyKey.deleteMany({ where: { userId: { in: users } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.subscriptionPlanFeature.deleteMany({ where: { planId: { in: plans } } });
    await prisma.subscriptionPlan.deleteMany({ where: { id: { in: plans } } });
    await prisma.$disconnect();
  });

  /* ------------------------------ migrarea (docs/19 §8.2) ------------------------------ */
  describe('migrarea pe exportul de proba', () => {
    it('toate cele 36 de oferte: egale la ban cu motorul vechi (si cu setul de aur); a doua rulare nu schimba nimic', async () => {
      let offers = 0;
      const unexpected: string[] = [];
      for (const e of exports) {
        const f = await firm();
        const year = 2026;
        const data = { ...e.data, contor: { an: year, ultimul: 40 } };
        const dry = await importOfertareRapida(prisma, { companyId: f.companyId, data, dryRun: true, today: GOLDEN_TODAY });
        expect(dry.errors).toEqual([]);
        expect(await prisma.quotingProject.count({ where: { companyId: f.companyId } })).toBe(0);
        const real = await importOfertareRapida(prisma, { companyId: f.companyId, data, dryRun: false, today: GOLDEN_TODAY });
        for (const [r, mode] of [[dry, 'proba'], [real, 'baza']] as const) {
          for (const o of r.offers) {
            expect([o.number, o.status]).toEqual([o.number, 'NEW']);
            // oracolul: motorul vechi rulat acum = rezultatul din setul de aur
            if (!ban(o.finalLegacy, e.expected[o.number].final)) unexpected.push(`${mode} ${o.number}: vechi ${o.finalLegacy} ≠ aur ${e.expected[o.number].final}`);
            if (o.equalAtBan !== true && !o.expected) unexpected.push(`${mode} ${o.number}: ${o.differences.join('; ')}`);
          }
        }
        offers += real.offers.length;
        const versions = await prisma.quotingProjectVersion.findMany({ where: { project: { companyId: f.companyId } }, include: { project: true } });
        expect(versions).toHaveLength(real.offers.length);
        for (const v of versions) {
          const o = real.offers.find((x) => x.number === v.project.number)!;
          expect(v.project.legacyNumber).toBe(v.project.number);
          expect(v.project.recipeSet).toBe('v1');
          expect(ban(v.finalTotal, o.finalNew)).toBe(true);
        }
        // PO 2026-12-10: ciorna ramane ciorna; trimisa → arhivata cu statusul vechi, data si totalul salvat
        // D-OR-37 (sprintul 18b): fara client / contact; titlul neutru, nu numele vechi al proiectului
        for (const pr of await prisma.quotingProject.findMany({ where: { companyId: f.companyId } })) {
          const src = data.oferte!.find((o) => o.numar === pr.number)!;
          const archived = src.status !== 'ciorna';
          expect([pr.number, pr.status, pr.legacyStatus]).toEqual([pr.number, archived ? 'ARCHIVED' : 'DRAFT', archived ? src.status : null]);
          expect(ban(pr.legacyTotal, src.total)).toBe(true);
          expect(pr.title).toBe(legacyProjectTitle(pr.number));
          expect(pr.createdAt.toISOString()).toBe(`${src.data}T00:00:00.000Z`);
        }
        // D-OR-37: exportul de proba are client, contact si nume de proiect pe fiecare oferta; nimic nu ajunge in baza / raport
        expect([dry.clientDataSkipped, real.clientDataSkipped]).toEqual([real.offers.length, real.offers.length]);
        expect(await clientDataLeaks(f.companyId, data, [dry, real])).toEqual([]);
        // contorul: max(numerele migrate, contorul scris de PO) → urmatorul numar continua
        const counter = await prisma.quotingNumberCounter.findUnique({ where: { companyId_year: { companyId: f.companyId, year } } });
        expect(counter?.lastValue).toBe(Math.max(40, ...real.offers.map((o) => Number(o.number.slice(-4)))));
        // a doua rulare: idempotenta
        const again = await importOfertareRapida(prisma, { companyId: f.companyId, data, dryRun: false, today: GOLDEN_TODAY });
        expect(again.catalog).toMatchObject({ create: 0, update: 0 });
        expect(again.offers.every((o) => o.status === 'EXISTS')).toBe(true);
        expect(await prisma.quotingProject.count({ where: { companyId: f.companyId } })).toBe(real.offers.length);
        expect(await prisma.quotingProjectVersion.count({ where: { project: { companyId: f.companyId } } })).toBe(real.offers.length);
      }
      expect(unexpected).toEqual([]);
      expect(offers).toBe(36);
    });

    // D-OR-37: valorile din campurile clientului (client, clientContact.*, proiect, note) cautate in tot ce a scris importul
    // (proiecte, versiuni, loturi) si in rapoarte. Intoarce valorile gasite (gol = nimic personal nu a trecut)
    async function clientDataLeaks(companyId: string, data: OfertareRapidaExport, reports: ImportReport[]): Promise<string[]> {
      const needles = new Set<string>();
      for (const o of data.oferte ?? []) {
        const r = o as unknown as Record<string, unknown>;
        for (const k of ['client', 'proiect', 'note']) if (typeof r[k] === 'string' && (r[k] as string).trim()) needles.add((r[k] as string).trim());
        for (const v of Object.values((r.clientContact ?? {}) as Record<string, unknown>)) if (typeof v === 'string' && v.trim()) needles.add(v.trim());
        // textul liber de pe corpuri si camere (observatii, indiciul de material, note)
        for (const row of [...((r.corpuri ?? []) as Record<string, unknown>[]), ...((r.camere ?? []) as Record<string, unknown>[])]) {
          for (const k of LEGACY_FREE_TEXT_KEYS) if (typeof row?.[k] === 'string' && (row[k] as string).trim()) needles.add((row[k] as string).trim());
        }
      }
      // corpurile sabloanelor (revizia restransa 18b)
      for (const t of data.sabloane ?? []) {
        for (const row of (t.corpuri ?? []) as Record<string, unknown>[]) {
          for (const k of LEGACY_FREE_TEXT_KEYS) if (typeof row?.[k] === 'string' && (row[k] as string).trim()) needles.add((row[k] as string).trim());
        }
      }
      expect(needles.size).toBeGreaterThan(0);
      const [projects, versions, batches, templates] = await Promise.all([
        prisma.quotingProject.findMany({ where: { companyId } }),
        prisma.quotingProjectVersion.findMany({ where: { project: { companyId } } }),
        prisma.catalogImportBatch.findMany({ where: { companyId } }),
        prisma.quotingTemplate.findMany({ where: { companyId } }),
      ]);
      const hay = JSON.stringify({ projects, versions, batches, templates, reports });
      return [...needles].filter((n) => hay.includes(n));
    }

    it('D-OR-37 clean import: clientul, contactul, numele vechi al proiectului si notele nu intra nicaieri', async () => {
      const f = await firm();
      const data: OfertareRapidaExport = {
        ...baza.data,
        oferte: baza.data.oferte!.map((o, i) => ({
          ...o,
          client: `Client SANTINELA ${i}`,
          clientContact: { telefon: `0799 555 ${String(i).padStart(3, '0')}`, email: `santinela${i}@example.invalid`, adresa: `Strada Santinela ${i}` },
          proiect: `Bucatarie familia Santinela ${i}`,
          note: `Sunati la 0799 555 ${String(i).padStart(3, '0')} dupa ora 18, Santinela ${i}`,
          // revizia 18b: textul liber de pe corpuri si camere (observatiile de productie din aplicatia veche)
          corpuri: (o.corpuri ?? []).map((c, k) => ({ ...(c as object), observatii: `Montaj la dna Santinela ${i}-${k}, tel. 0799 444 ${String(k).padStart(3, '0')}`, materialHint: `PAL ales de Santinela ${i}-${k}`, incredere: 'incredere-santinela-' + i })),
          camere: (o.camere ?? []).map((c, k) => ({ ...(c as object), nota: `Camera copilului Santinela ${i}-${k}` })),
        })) as OfertareRapidaExport['oferte'],
        // un sablon cu text liber pe corpuri (revizia restransa 18b)
        sabloane: [{ nume: 'Sablon de proba 18b', tipCamera: 'bucatarie', corpuri: [{ tip: 'baza', latime: 600, observatii: 'Sablon pentru dna Santinela, tel. 0799 333 000', nota: 'Nota sablon Santinela' }] }],
      };
      const dry = await importOfertareRapida(prisma, { companyId: f.companyId, data, dryRun: true, today: GOLDEN_TODAY });
      const real = await importOfertareRapida(prisma, { companyId: f.companyId, data, dryRun: false, today: GOLDEN_TODAY });
      expect(real.errors).toEqual([]);
      expect(real.offers.length).toBeGreaterThan(0);
      expect([dry.clientDataSkipped, real.clientDataSkipped]).toEqual([real.offers.length, real.offers.length]);
      expect(await clientDataLeaks(f.companyId, data, [dry, real])).toEqual([]);
      const rows = await prisma.quotingProject.findMany({ where: { companyId: f.companyId } });
      expect(rows.length).toBe(real.offers.length);
      for (const pr of rows) {
        expect(pr.title).toBe(legacyProjectTitle(pr.number));
        expect((pr.draft as Record<string, unknown>).note).toBeUndefined();
        const d = pr.draft as { corpuri: Record<string, unknown>[]; camere: Record<string, unknown>[] };
        for (const row of [...d.corpuri, ...d.camere]) for (const k of LEGACY_FREE_TEXT_KEYS) expect([pr.number, k, row[k]]).toEqual([pr.number, k, undefined]);
      }
      // raportul spune doar numele cheilor scoase, nu valorile
      expect(real.offers.some((o) => o.differences.some((x) => x.includes('corpuri.observatii')))).toBe(true);
      const tpl = await prisma.quotingTemplate.findMany({ where: { companyId: f.companyId } });
      expect(tpl.map((t) => t.name)).toEqual(['Sablon de proba 18b']);
      expect(tpl[0].cabinets).toEqual([{ tip: 'baza', latime: 600 }]);
      // totalurile nu depind de textul scos: aceleasi ca la importul fara santinele
      const plain = await firm();
      const ref = await importOfertareRapida(prisma, { companyId: plain.companyId, data: baza.data, dryRun: true, today: GOLDEN_TODAY });
      expect(real.offers.map((o) => [o.number, o.finalNew])).toEqual(ref.offers.map((o) => [o.number, o.finalNew]));
      // coloanele clientului nu mai exista deloc in tabel (migratia 18b)
      const cols = await prisma.$queryRaw<{ column_name: string }[]>`
        SELECT column_name FROM information_schema.columns WHERE table_name = 'quoting_projects' AND (column_name LIKE 'client%' OR column_name = 'anonymized_at')`;
      expect(cols).toEqual([]);
    });

    async function nothingWritten(companyId: string) {
      const counts = await Promise.all([
        prisma.companyCatalogItem.count({ where: { companyId } }),
        prisma.companyCatalogSelection.count({ where: { companyId } }),
        prisma.companyRoleDefault.count({ where: { companyId } }),
        prisma.companyPricingRules.count({ where: { companyId } }),
        prisma.catalogImportBatch.count({ where: { companyId } }),
        prisma.quotingProject.count({ where: { companyId } }),
        prisma.quotingNumberCounter.count({ where: { companyId } }),
      ]);
      expect(counts).toEqual([0, 0, 0, 0, 0, 0, 0]);
    }
    const offerView = (r: Awaited<ReturnType<typeof importOfertareRapida>>) =>
      r.offers.map((o) => ({ n: o.number, s: o.status, eq: o.equalAtBan, ex: o.expected, fin: o.finalNew, plat: o.finalAtPlatformRate, ls: o.legacyStatus, st: o.savedTotal, e: o.errors }));

    it('mig-1: proba ruleaza acelasi drum ca scrierea (acelasi raport) si nu lasa nimic in baza', async () => {
      const f = await firm();
      const data = { ...baza.data, contor: { an: 2026, ultimul: 3 } };
      const dry = await importOfertareRapida(prisma, { companyId: f.companyId, data, dryRun: true, today: GOLDEN_TODAY });
      await nothingWritten(f.companyId);
      expect(dry.batchId).toBeNull();
      const real = await importOfertareRapida(prisma, { companyId: f.companyId, data, dryRun: false, today: GOLDEN_TODAY });
      expect(real.batchId).not.toBeNull();
      expect(offerView(dry)).toEqual(offerView(real));
      expect([dry.catalog, dry.legacy, dry.rulesChanged, dry.divergences, dry.counters]).toEqual([real.catalog, real.legacy, real.rulesChanged, real.divergences, real.counters]);
      expect(dry.offers.every((o) => o.finalNew !== null)).toBe(true);
    });

    it('mig-1 + mig-2: diferenta neasteptata fata de motorul vechi opreste scrierea, chiar daca oferta foloseste articole inactive', async () => {
      // toata feroneria inactiva: motorul nou n-o taxeaza → diferenta ASTEPTATA (taxata, totalurile sunt egale la ban)
      const inactive = JSON.parse(JSON.stringify(baza.data)) as OfertareRapidaExport;
      for (const h of (inactive.materiale as { feronerie: { activ?: boolean }[] }).feronerie) h.activ = false;
      const f1 = await firm();
      const ok = await importOfertareRapida(prisma, { companyId: f1.companyId, data: inactive, dryRun: true, today: GOLDEN_TODAY });
      const withInactive = ok.offers.filter((o) => o.usesInactive.length > 0);
      expect(withInactive.length).toBeGreaterThan(0);
      for (const o of withInactive) expect([o.number, o.equalAtBan, o.expected]).toEqual([o.number, false, true]);
      expect(ok.errors).toEqual([]);

      // aceeasi oferta, cu inca o diferenta (motorul nou da +1 leu la final): inainte (euristica „foloseste inactive”) trecea drept
      // asteptata si se scria; acum recalculul cu inactivele taxate nu o explica → neasteptata, scrierea e refuzata
      const target = withInactive[0].number;
      let calls = 0;
      const plusOne = priceSpy(async (_job, real) => {
        const r = (await real()) as Record<string, unknown>;
        calls++;
        // apelurile 1–2 = oferta tinta (motorul nou + recalculul cu inactivele taxate); ofertele sunt luate in ordinea exportului
        return calls <= 2 ? { ...r, final: Number(r.final) + 1 } : r;
      });
      const order = (inactive.oferte ?? []).map((o) => o.numar);
      const first = { ...inactive, oferte: [inactive.oferte![order.indexOf(target)], ...inactive.oferte!.filter((o) => o.numar !== target)] };
      try {
        const f2 = await firm();
        const dry = await importOfertareRapida(prisma, { companyId: f2.companyId, data: first, dryRun: true, today: GOLDEN_TODAY, engine: plusOne });
        const t = dry.offers.find((o) => o.number === target)!;
        expect([t.usesInactive.length > 0, t.equalAtBan, t.expected]).toEqual([true, false, false]);
        expect(dry.errors.join(' ')).toContain(`oferta ${target}: diferente neasteptate`);
        calls = 0;
        await expect(importOfertareRapida(prisma, { companyId: f2.companyId, data: first, dryRun: false, today: GOLDEN_TODAY, engine: plusOne })).rejects.toThrow(/erori/);
        await nothingWritten(f2.companyId);
      } finally {
        calls = 0;
      }
    });

    it('mig-8: motorul nou arunca pe o oferta → raportul o listeaza, celelalte se verifica; scrierea e refuzata', async () => {
      // primul calcul cu motorul nou (prima oferta) arunca; restul trec prin piscina reala
      let failNext = true;
      const once = priceSpy(async (_job, real) => {
        if (failNext) {
          failNext = false;
          throw new Error('defect de test');
        }
        return real();
      });
      {
        const f = await firm();
        const dry = await importOfertareRapida(prisma, { companyId: f.companyId, data: baza.data, dryRun: true, today: GOLDEN_TODAY, engine: once });
        const [bad, ...rest] = dry.offers;
        expect(bad.status).toBe('ERROR');
        expect(bad.errors.join(' ')).toContain('motorul nou: defect de test');
        expect(rest.length).toBeGreaterThan(0);
        expect(rest.every((o) => o.status === 'NEW' && o.equalAtBan === true)).toBe(true);
        failNext = true;
        await expect(importOfertareRapida(prisma, { companyId: f.companyId, data: baza.data, dryRun: false, today: GOLDEN_TODAY, engine: once })).rejects.toThrow(/erori/);
        await nothingWritten(f.companyId);
      }
    });

    it('mig-6: a doua rulare nu suprascrie in tacere ce a schimbat firma (pret, arhivare, reguli); --overwrite le suprascrie', async () => {
      const f = await firm();
      await importOfertareRapida(prisma, { companyId: f.companyId, data: baza.data, dryRun: false, today: GOLDEN_TODAY });
      const [a, b] = await prisma.companyCatalogItem.findMany({ where: { companyId: f.companyId, legacyId: { not: null } }, orderBy: { legacyId: 'asc' }, take: 2 });
      const exportPrice = a.listPrice!.toString();
      await prisma.companyCatalogItem.update({ where: { id: a.id }, data: { listPrice: a.listPrice!.plus(7) } });
      await prisma.companyCatalogItem.update({ where: { id: b.id }, data: { archivedAt: new Date(), isActive: false } });
      await prisma.companyPricingRules.update({ where: { companyId: f.companyId }, data: { document: { terms: 'schimbat de firma' } } });

      const dry = await importOfertareRapida(prisma, { companyId: f.companyId, data: baza.data, dryRun: true, today: GOLDEN_TODAY });
      expect(dry.divergences).toEqual(expect.arrayContaining([`articol ${a.legacyId}: listPrice`, expect.stringMatching(new RegExp(`^articol ${b.legacyId}: .*archivedAt`)), 'regulile firmei']));
      expect(dry.errors.join(' ')).toMatch(/--overwrite/);
      await expect(importOfertareRapida(prisma, { companyId: f.companyId, data: baza.data, dryRun: false, today: GOLDEN_TODAY })).rejects.toThrow(/erori/);
      // nimic suprascris
      expect((await prisma.companyCatalogItem.findUniqueOrThrow({ where: { id: a.id } })).listPrice!.toString()).toBe(a.listPrice!.plus(7).toString());
      expect((await prisma.companyCatalogItem.findUniqueOrThrow({ where: { id: b.id } })).archivedAt).not.toBeNull();
      expect(await prisma.catalogImportBatch.count({ where: { companyId: f.companyId } })).toBe(1);

      const forced = await importOfertareRapida(prisma, { companyId: f.companyId, data: baza.data, dryRun: false, today: GOLDEN_TODAY, overwrite: true });
      expect(forced.overwrite).toBe(true);
      expect(forced.divergences.length).toBe(dry.divergences.length);
      expect((await prisma.companyCatalogItem.findUniqueOrThrow({ where: { id: a.id } })).listPrice!.toString()).toBe(exportPrice);
      expect((await prisma.companyCatalogItem.findUniqueOrThrow({ where: { id: b.id } })).archivedAt).toBeNull();
      expect(forced.offers.every((o) => o.status === 'EXISTS')).toBe(true);
      // dupa suprascriere: din nou la fel
      const again = await importOfertareRapida(prisma, { companyId: f.companyId, data: baza.data, dryRun: true, today: GOLDEN_TODAY });
      expect(again.divergences).toEqual([]);
    });

    it('PO 2026-12-10: proiect arhivat la migrare → se poate readuce la ciorna; statusul vechi si totalul salvat raman vizibile', async () => {
      const f = await firm();
      const data = JSON.parse(JSON.stringify(baza.data)) as OfertareRapidaExport;
      const sent = data.oferte!.find((o) => o.status === 'trimisa')!;
      sent.total = Number(sent.total) + 10; // totalul salvat atunci difera de recalcul: se pastreaza si se semnaleaza
      sent.snapshot = { final: sent.total };
      const r = await importOfertareRapida(prisma, { companyId: f.companyId, data, dryRun: false, today: GOLDEN_TODAY });
      const check = r.offers.find((o) => o.number === sent.numar)!;
      expect([check.legacyStatus, check.savedTotalMatches]).toEqual(['trimisa', false]);
      const pr = await prisma.quotingProject.findFirstOrThrow({ where: { companyId: f.companyId, number: sent.numar } });
      expect(ban(pr.legacyTotal, sent.total)).toBe(true);
      const owner = ctx(f, 'OWNER');
      const dto = (await projects.get(owner, pr.id)) as unknown as { status: string; legacyStatus: string; legacyTotal: number };
      expect([dto.status, dto.legacyStatus, dto.legacyTotal]).toEqual(['ARCHIVED', 'trimisa', Number(sent.total.toFixed(2))]);
      const back = (await projects.update(owner, pr.id, String(pr.draftRevision), { status: 'DRAFT' })) as unknown as { status: string; legacyStatus: string };
      expect([back.status, back.legacyStatus]).toEqual(['DRAFT', 'trimisa']);
    });

    it('statusul si data din aplicatia veche se valideaza (status necunoscut / data invalida → eroare in raport)', async () => {
      const f = await firm();
      const data = JSON.parse(JSON.stringify(baza.data)) as OfertareRapidaExport;
      data.oferte![0].status = 'pierduta';
      data.oferte![1].data = '2026-13-45';
      const dry = await importOfertareRapida(prisma, { companyId: f.companyId, data, dryRun: true, today: GOLDEN_TODAY });
      expect(dry.offers[0].errors.join(' ')).toMatch(/status necunoscut/);
      expect(dry.offers[1].errors.join(' ')).toMatch(/AAAA-LL-ZZ/);
      await expect(importOfertareRapida(prisma, { companyId: f.companyId, data, dryRun: false, today: GOLDEN_TODAY })).rejects.toThrow(/erori/);
      await nothingWritten(f.companyId);
    });

    it('o oferta invalida → raportul o listeaza si scrierea e refuzata (nimic partial)', async () => {
      const f = await firm();
      const bad = { ...baza.data, oferte: [...(baza.data.oferte ?? []).slice(0, 1), { numar: 'nr-gresit', camere: [], corpuri: [] }] };
      const dry = await importOfertareRapida(prisma, { companyId: f.companyId, data: bad, dryRun: true, today: GOLDEN_TODAY });
      expect(dry.errors.join(' ')).toMatch(/OF-YYYY-NNNN/);
      await expect(importOfertareRapida(prisma, { companyId: f.companyId, data: bad, dryRun: false, today: GOLDEN_TODAY })).rejects.toThrow(/erori/);
      expect(await prisma.companyCatalogItem.count({ where: { companyId: f.companyId } })).toBe(0);
    });
  });

  /* ------------------------------ catalogul firmei + versiunile ------------------------------ */
  async function migratedFirm() {
    const f = await firm();
    await importOfertareRapida(prisma, { companyId: f.companyId, data: baza.data, dryRun: false, today: GOLDEN_TODAY });
    const project = await prisma.quotingProject.findFirstOrThrow({ where: { companyId: f.companyId }, orderBy: { number: 'asc' } });
    return { f, project };
  }

  it('balama din catalogul comun: bifata, cu pretul firmei, implicita pe HINGE → se schimba doar feroneria', async () => {
    const { f, project } = await migratedFirm();
    const admin = await user('ADMIN');
    const code = `OR3-${tag}-HINGE`;
    supplierCodes.push(code);
    const item = await supplierAdmin.create(admin, {
      roleCode: 'HINGE', group: 'HARDWARE', supplierName: `Furnizor de proba ${tag}`, supplierCode: code, nameRo: 'Balama de proba', unit: 'PIECE', listPrice: 90, currency: 'RON',
    });
    expect(item.status).toBe('ESTIMATED'); // nou in catalogul comun = „de verificat” (D-OR-10)
    const before = (await projects.calculate(ctx(f, "OWNER"), project.id)) as unknown as { totals: Record<string, number> };
    // firma migrata are deja un articol implicit pe HINGE (rolurile scrise in cod → company_role_defaults)
    const orig = await prisma.companyRoleDefault.findUniqueOrThrow({ where: { companyId_roleCode: { companyId: f.companyId, roleCode: 'HINGE' } } });
    await catalog.upsertSelection(ctx(f, 'OWNER'), item.id, { priceOverride: 7.25 });
    await catalog.setRoleDefault(ctx(f, 'OWNER'), 'HINGE', { supplierItemId: item.id });
    const view = await catalog.resolvedCatalog(ctx(f, 'OWNER'), 'v1');
    const resolved = view.items.find((i: { id: string }) => i.id === item.id) as unknown as { price: number; priceStatus: string };
    expect(resolved.price).toBe(7.25); // pretul firmei bate pretul de lista (90)
    expect(resolved.priceStatus).toBe('CONFIRMED');
    const after = (await projects.calculate(ctx(f, "OWNER"), project.id)) as unknown as { totals: Record<string, number> };
    expect(after.totals.fer).not.toBeCloseTo(before.totals.fer, 2);
    expect(after.totals.mat).toBeCloseTo(before.totals.mat, 6);
    expect(after.totals.man).toBeCloseTo(before.totals.man, 6);
    // implicitul de dinainte pus la loc → acelasi pret ca la inceput
    await catalog.setRoleDefault(ctx(f, 'OWNER'), 'HINGE', orig.companyItemId ? { companyItemId: orig.companyItemId } : { supplierItemId: orig.supplierItemId });
    const back = (await projects.calculate(ctx(f, "OWNER"), project.id)) as unknown as { totals: Record<string, number> };
    expect(back.totals.final).toBeCloseTo(before.totals.final, 6);
  });

  it('versiunea inghetata nu urmeaza catalogul; baza refuza UPDATE pe versiuni', async () => {
    const { f, project } = await migratedFirm();
    const v = (await projects.freeze(ctx(f, 'OWNER'), f.users.OWNER, project.id)) as { versionNo: number; totals: { final: number } };
    expect(v.versionNo).toBe(2); // 1 = versiunea migrata
    const pal = await prisma.companyCatalogItem.findFirstOrThrow({ where: { companyId: f.companyId, group: 'SHEET', isActive: true }, orderBy: { position: 'asc' } });
    await catalog.updateItem(ctx(f, 'OWNER'), pal.id, { listPrice: Number(pal.listPrice) * 3 });
    const now = (await projects.calculate(ctx(f, "OWNER"), project.id)) as unknown as { totals: { final: number } };
    expect(now.totals.final).not.toBeCloseTo(v.totals.final, 0);
    const again = (await projects.getVersion(ctx(f, 'OWNER'), project.id, 2)) as { totals: { final: number } };
    expect(again.totals.final).toBe(v.totals.final);
    await expect(prisma.$executeRaw`UPDATE "quoting_project_versions" SET "final_total" = 1 WHERE "project_id" = ${project.id}`).rejects.toThrow(/immutable/);
    // recalculul din fotografia de pret (si din datele versiunii) = totalul inghetat, desi catalogul s-a schimbat
    const row = await prisma.quotingProjectVersion.findUniqueOrThrow({ where: { projectId_versionNo: { projectId: project.id, versionNo: 2 } } });
    const din = resolvedFromSnapshot(row.priceSnapshot as never);
    const recalc = priceDraft(row.data as never, { ...din, items: [] } as never, bucharestToday()) as { final: number };
    expect(recalc.final).toBeCloseTo(v.totals.final, 2);
    expect(Number(row.finalTotal)).toBeCloseTo(recalc.final, 2);
  });

  /* PR-1: inghetarea calculeaza in piscina, in afara tranzactiei; sub blocare verifica ca a calculat exact ce ingheata */
  it('PR-1: ciorna schimbata cat se calcula → se calculeaza din nou (sub blocare) si versiunea are pretul ciornei noi; datele motorului schimbate la fiecare citire → tot nu 409', async () => {
    const { f, project } = await migratedFirm();
    const owner = ctx(f, 'OWNER');
    // o editare care schimba pretul (discountul in procente, citit de motor din discountVal / discountTip) scrisa „de alt membru” cat ruleaza calculul
    const bump = async () => {
      const p = await prisma.quotingProject.findUniqueOrThrow({ where: { id: project.id } });
      const d = p.draft as { ajustari?: Record<string, unknown> };
      const discountVal = Number(d.ajustari?.discountVal ?? 0) + 5;
      await prisma.quotingProject.update({ where: { id: project.id }, data: { draft: { ...d, ajustari: { ...(d.ajustari ?? {}), discountTip: 'procent', discountVal } } as never, draftRevision: { increment: 1 } } });
    };
    const priceBefore = ((await projects.calculate(owner, project.id)) as unknown as { totals: { final: number } }).totals.final;
    let edits = 1;
    const racing = { price: async (...a: Parameters<typeof engine.price>) => { const r = await engine.price(...a); if (edits > 0) { edits--; await bump(); } return r; } };
    const svc = new QuotingProjectsService(prisma, resolver, racing as never);
    const v = (await svc.freeze(owner, f.users.OWNER, project.id)) as { versionNo: number; totals: { final: number } };
    // pretul versiunii = calculul ciornei de acum (dupa editare), nu al celei citite la inceput
    const now = (await projects.calculate(owner, project.id)) as unknown as { totals: { final: number } };
    expect(v.totals.final).toBe(now.totals.final);
    expect(v.totals.final).toBeLessThan(priceBefore);
    const row = await prisma.quotingProjectVersion.findUniqueOrThrow({ where: { projectId_versionNo: { projectId: project.id, versionNo: v.versionNo } } });
    const stored = await prisma.quotingProject.findUniqueOrThrow({ where: { id: project.id } });
    expect((row.data as { ajustari: { discountVal: number } }).ajustari.discountVal).toBe((stored.draft as { ajustari: { discountVal: number } }).ajustari.discountVal);

    // catalogul / regulile schimbate (aici: o avertizare in plus) intre fiecare citire din afara tranzactiei si cea de sub
    // blocare: inainte, a doua nepotrivire dadea 409 „proiectul a fost schimbat de altcineva” desi ciorna era aceeasi
    let n = 0;
    const drifting = {
      // docs/23: catalogul si regulile de gaurire care se ingheata in versiune (aici neschimbate), din aceeasi citire
      resolveWithRules: async (companyId: string, set: 'v1' | 'v2', tx?: unknown) => {
        const { eng, rules } = await resolver.resolveWithRules(companyId, set, tx as never);
        return { eng: tx ? eng : { ...eng, warnings: [...(eng.warnings ?? []), `schimbat ${++n}`] }, rules };
      },
    };
    const calls: { timeoutMs?: number }[] = [];
    const watching = { price: (...a: Parameters<typeof engine.price>) => { calls.push(a[4] ?? {}); return engine.price(...a); } };
    const svc2 = new QuotingProjectsService(prisma, drifting as never, watching as never);
    const before = await prisma.quotingProjectVersion.count({ where: { projectId: project.id } });
    const v2 = (await svc2.freeze(owner, f.users.OWNER, project.id)) as { versionNo: number; totals: { final: number } };
    expect(v2.versionNo).toBe(v.versionNo + 1);
    expect(await prisma.quotingProjectVersion.count({ where: { projectId: project.id } })).toBe(before + 1);
    expect(v2.totals.final).toBe(now.totals.final);
    // prima incercare in afara tranzactiei, a doua sub blocare, cu un timp care incape in tranzactie
    expect(calls).toEqual([{}, { timeoutMs: 15_000 }]);
  });

  /* ------------------------------ reparatiile dupa review: catalogul firmei ------------------------------ */
  const httpErr = async (p: Promise<unknown>) => {
    try {
      await p;
    } catch (e) {
      const r = (e as { getResponse: () => { code: string; details?: Record<string, unknown> }; getStatus: () => number });
      return { status: r.getStatus(), ...r.getResponse() };
    }
    throw new Error('expected an HTTP error');
  };

  it('catalog-unit-1 + idor-1 + catalog-stale-1: articolul propriu (unitate / grupa citite de motor, fara textura, data verificarii)', async () => {
    const f = await firm();
    const owner = ctx(f, 'OWNER');
    const base = { nameRo: 'Articol test', listPrice: 10, currency: 'RON' as const };
    expect(await httpErr(catalog.createItem(owner, { ...base, roleCode: 'CARCASS_SHEET', group: 'SHEET', unit: 'M2' }))).toMatchObject({ status: 400, code: 'VALIDATION_ERROR', details: { field: 'unit' } });
    expect(await httpErr(catalog.createItem(owner, { ...base, roleCode: 'CARCASS_SHEET', group: 'HARDWARE', unit: 'PIECE' }))).toMatchObject({ status: 400, details: { field: 'group' } });
    expect(await httpErr(catalog.createItem(owner, { ...base, roleCode: 'NU_EXISTA', group: 'HARDWARE', unit: 'PIECE' }))).toMatchObject({ status: 400, details: { field: 'roleCode' } });
    // idor-1: nu exista inca incarcare de textura pentru catalog → orice id de atasament e refuzat (nu se poate lega un fisier strain)
    expect(await httpErr(catalog.createItem(owner, { ...base, roleCode: 'HINGE', group: 'HARDWARE', unit: 'PIECE', textureAttachmentId: randomUUID() }))).toMatchObject({ status: 400, details: { field: 'textureAttachmentId' } });
    // frontul MDF (grupa MDF_FINISHED, pe m²) e primit de rolul de placa FRONT_MATERIAL
    const { id } = await catalog.createItem(owner, { ...base, roleCode: 'FRONT_MATERIAL', group: 'MDF_FINISHED', unit: 'M2' });
    expect(await httpErr(catalog.updateItem(owner, id, { unit: 'PIECE' }))).toMatchObject({ status: 400, details: { field: 'unit' } });
    expect(await httpErr(catalog.updateItem(owner, id, { textureAttachmentId: randomUUID() }))).toMatchObject({ status: 400, details: { field: 'textureAttachmentId' } });
    // catalog-stale-1: un pret scris de mana muta si data verificarii
    await prisma.companyCatalogItem.update({ where: { id }, data: { priceCheckedAt: new Date('2025-01-01T00:00:00Z') } });
    const before = Date.now();
    await catalog.updateItem(owner, id, { listPrice: 12 });
    const row = await prisma.companyCatalogItem.findUniqueOrThrow({ where: { id } });
    expect(row.priceCheckedAt!.getTime()).toBeGreaterThanOrEqual(before - 1_000);
    expect(Number(row.listPrice)).toBe(12);
  });

  it('import-3: fara pret propriu nu ramane moneda firmei (selectia arata pretul de lista in moneda lui)', async () => {
    const f = await firm();
    const owner = ctx(f, 'OWNER');
    const adminId = await user('ADMIN');
    const code = `I3-${tag}`;
    supplierCodes.push(code);
    const sup = await supplierAdmin.create(adminId, { roleCode: 'HINGE', group: 'HARDWARE', supplierName: `Furnizor ${tag}`, supplierCode: code, nameRo: 'Balama I3', unit: 'PIECE', listPrice: 4, currency: 'RON' });
    // moneda fara pret: nu se pastreaza
    await catalog.upsertSelection(owner, sup.id, { currencyOverride: 'EUR' });
    const where = { companyId_supplierItemId: { companyId: f.companyId, supplierItemId: sup.id } };
    expect((await prisma.companyCatalogSelection.findUniqueOrThrow({ where })).currencyOverride).toBeNull();
    await catalog.upsertSelection(owner, sup.id, { priceOverride: 1.5, currencyOverride: 'EUR' });
    expect((await prisma.companyCatalogSelection.findUniqueOrThrow({ where })).currencyOverride).toBe('EUR');
    // pretul propriu sters → moneda lui dispare odata cu el
    await catalog.upsertSelection(owner, sup.id, { priceOverride: null });
    const sel = await prisma.companyCatalogSelection.findUniqueOrThrow({ where });
    expect([sel.priceOverride, sel.currencyOverride]).toEqual([null, null]);
    // exportul firmei arata pretul de lista, in moneda lui, chiar si pentru un rand vechi ramas cu moneda (stare de dinainte)
    await prisma.companyCatalogSelection.update({ where, data: { currencyOverride: 'EUR' } });
    const csv = await imports.exportCsv({ kind: 'COMPANY', companyId: f.companyId });
    const line = csv.split(/\r?\n/).find((l) => l.includes(code))!;
    expect(line).toMatch(/;4;RON;/);
  });

  it('rules-lost-update: doua salvari pe sectiuni diferite, in paralel, raman amandoua', async () => {
    const f = await firm();
    const owner = ctx(f, 'OWNER');
    const { sections } = await catalog.rules(owner);
    await Promise.all([
      catalog.updateRules(owner, f.users.OWNER, { advanced: { ...sections.advanced, minWorkDays: 7 } }),
      catalog.updateRules(owner, f.users.OWNER, { document: { ...sections.document, terms: 'Conditii de test' } }),
      catalog.updateRules(owner, f.users.OWNER, { advanced: { ...sections.advanced, minWorkDays: 7 } }),
    ]);
    const after = (await catalog.rules(owner)).sections as { advanced: { minWorkDays?: number }; document: { terms?: string } };
    expect([after.advanced.minWorkDays, after.document.terms]).toEqual([7, 'Conditii de test']);
  });

  it('docs/23 §11: doua roluri au numele noi dupa migrari; rulata iar, migrarea nu atinge un nume pus de admin', async () => {
    const names = (db: PrismaService | Prisma.TransactionClient) => db.catalogRole.findMany({
      where: { companyId: null, code: { in: ['DRAWER_BALL_SLIDE', 'EDGE_BAND_THIN'] } }, orderBy: { code: 'asc' }, select: { code: true, nameRo: true, nameEn: true },
    });
    const renamed = [
      { code: 'DRAWER_BALL_SLIDE', nameRo: 'Glisiere pentru cutia din placă', nameEn: 'Runners for the board drawer box' },
      { code: 'EDGE_BAND_THIN', nameRo: 'Cant pentru corp', nameEn: 'Edge band for the cabinet body' },
    ];
    expect(await names(prisma)).toEqual(renamed);
    const sql = readFileSync(join(__dirname, '../../../prisma/migrations/20261230080000_catalog_role_names/migration.sql'), 'utf8');
    const undo = new Error('undo');
    await expect(prisma.$transaction(async (tx) => {
      await tx.catalogRole.updateMany({ where: { companyId: null, code: 'DRAWER_BALL_SLIDE' }, data: { nameRo: 'Numele adminului', nameEn: 'DRAWER_BALL_SLIDE' } });
      for (const statement of sql.replace(/^--.*$/gm, '').split(';').filter((s) => s.trim())) await tx.$executeRawUnsafe(statement);
      expect(await names(tx)).toEqual([{ ...renamed[0], nameRo: 'Numele adminului' }, renamed[1]]);
      throw undo;
    })).rejects.toBe(undo);
  });

  it('docs/23 §11: raspunsurile salvate deodata, langa o fila veche, raman toate, chiar daca firma nu avea inca randul; fila veche nu le poate inlocui; data veche → 409, nimic scris', async () => {
    const [f, other] = [await firm(), await firm()];
    const owner = ctx(f, 'OWNER');
    const row = (x: Firm = f) => prisma.companyPricingRules.findUniqueOrThrow({ where: { companyId: x.companyId } });
    const answer = (construction: Record<string, unknown>, ifMatch?: string) => catalog.answerRules(owner, f.users.OWNER, { production: { construction } }, ifMatch);
    const document = { ...(await catalog.rules(owner)).sections.document, terms: 'Conditii de test' };
    await Promise.all([
      answer({ fronts: { gapMm: 2.5 } }),
      // fila deschisa dinaintea ecranului de intrebari (fara If-Match) salveaza alta sectiune
      catalog.updateRules(owner, f.users.OWNER, { document }),
      answer({ sizes: { baseH: 790 } }),
      answer({ fronts: { oneDoorUpToMm: 500 } }),
    ]);
    const production = { construction: { fronts: { gapMm: 2.5, oneDoorUpToMm: 500 }, sizes: { baseH: 790 } } };
    const first = await row();
    expect([first.production, first.document]).toEqual([production, document]);
    // regulile de productie ale aceleiasi file nu inlocuiesc raspunsurile
    expect(await httpErr(catalog.updateRules(owner, f.users.OWNER, { production: { joinery: { frontMm: 45 } } }))).toMatchObject({
      status: 409, code: 'CONCURRENT_MODIFICATION', details: { updatedAt: first.updatedAt.toISOString() },
    });
    expect(await row()).toEqual(first);
    // randul nou are celelalte reguli ca dupa primul PUT al altei firme, care nu are ce versiune sa arate
    await catalog.updateRules(ctx(other, 'OWNER'), other.users.OWNER, { document, production });
    const rules = ({ companyId: _company, updatedByUserId: _user, createdAt: _created, updatedAt: _updated, ...rest }: Awaited<ReturnType<typeof row>>) => rest;
    expect(rules(first)).toEqual(rules(await row(other)));
    // doua file cu aceeasi data citita: trece una singura, cealalta afla data de acum
    const read = `"${first.updatedAt.toISOString()}"`;
    const tries = await Promise.allSettled([answer({ sizes: { baseH: 800 } }, read), answer({ sizes: { baseH: 810 } }, read)]);
    expect(tries.map((t) => t.status).sort()).toEqual(['fulfilled', 'rejected']);
    const now = await row();
    expect(now.production).toEqual({ ...production, construction: { ...production.construction, sizes: { baseH: tries[0].status === 'fulfilled' ? 800 : 810 } } });
    const refused = tries.find((t) => t.status === 'rejected') as PromiseRejectedResult;
    expect(await httpErr(Promise.reject(refused.reason))).toMatchObject({ status: 409, code: 'CONCURRENT_MODIFICATION', details: { updatedAt: now.updatedAt.toISOString() } });
  });

  it('sends-restrict-blocks-cascade: trimiterile urmeaza stergerea in cascada a versiunii / ofertei (nu o blocheaza)', async () => {
    const rules = await prisma.$queryRaw<{ constraint_name: string; delete_rule: string }[]>`
      SELECT "constraint_name", "delete_rule" FROM "information_schema"."referential_constraints"
      WHERE "constraint_name" LIKE 'quoting_project_sends_%_fkey' ORDER BY "constraint_name"`;
    expect(rules.map((r) => r.delete_rule)).toEqual(['CASCADE', 'CASCADE', 'CASCADE']);
  });

  it('ciorna: If-Match lipsa → 428; revizie veche → 409 cu revizia curenta', async () => {
    const { f, project } = await migratedFirm();
    await expect(projects.update(ctx(f, 'OWNER'), project.id, undefined, { title: 'x' })).rejects.toMatchObject({ status: 428 });
    const ok = await projects.update(ctx(f, 'OWNER'), project.id, `"${project.draftRevision}"`, { title: 'Titlu nou' });
    expect(ok.draftRevision).toBe(project.draftRevision + 1);
    const err = await projects.update(ctx(f, 'OWNER'), project.id, `"${project.draftRevision}"`, { title: 'Alt titlu' }).catch((e) => e);
    expect(err.getResponse()).toMatchObject({ code: 'QUOTING_DRAFT_CONFLICT', details: { currentRevision: project.draftRevision + 1 } });
  });

  it('numerotarea: 6 proiecte create in paralel primesc numere unice si consecutive', async () => {
    const f = await firm();
    const out = await Promise.all(Array.from({ length: 6 }, (_, i) => projects.create(ctx(f, 'OWNER'), f.users.OWNER, { title: `P${i}` })));
    const year = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric' }).format(new Date());
    expect(out.map((p) => p.number).sort()).toEqual([1, 2, 3, 4, 5, 6].map((n) => `OF-${year}-${String(n).padStart(4, '0')}`));
  });

  /* ------------------------------ abonamentul ------------------------------ */
  async function plan(features: { QUOTING_TOOL?: boolean; AI_SKETCH_READS?: number | null }) {
    const p = await prisma.subscriptionPlan.create({
      data: {
        code: `OR3_${tag}_${plans.length}`.toUpperCase(), priceRon: 1, includedCredits: 0, isActive: false,
        features: {
          create: [
            { featureKey: 'QUOTING_TOOL', enabled: !!features.QUOTING_TOOL, limitValue: null },
            ...(features.AI_SKETCH_READS !== undefined ? [{ featureKey: 'AI_SKETCH_READS', enabled: true, limitValue: features.AI_SKETCH_READS }] : []),
          ],
        },
      },
    });
    plans.push(p.id);
    return p.id;
  }
  const subscribe = (companyId: string, planId: string, expired = false) =>
    prisma.subscription.create({
      data: { companyId, planId, status: expired ? 'EXPIRED' : 'ACTIVE', expiresAt: new Date(Date.now() + (expired ? -1 : 1) * 86_400_000) },
    });

  it('contorul lunar: atomic sub concurenta (10 cereri, limita 3 → exact 3); rambursarea elibereaza o citire', async () => {
    const f = await firm();
    await subscribe(f.companyId, await plan({ QUOTING_TOOL: true, AI_SKETCH_READS: 3 }));
    const res = await Promise.allSettled(Array.from({ length: 10 }, () => entitlements.consume(f.companyId, 'AI_SKETCH_READS')));
    const ok = res.filter((r) => r.status === 'fulfilled');
    expect(ok).toHaveLength(3);
    for (const r of res.filter((x) => x.status === 'rejected') as PromiseRejectedResult[]) {
      expect(r.reason).toBeInstanceOf(ForbiddenException);
      expect(r.reason.getResponse()).toMatchObject({ code: 'PLAN_LIMIT_REACHED' });
    }
    const usage = await entitlements.usage(f.companyId, 'AI_SKETCH_READS');
    expect(usage).toMatchObject({ used: 3, limit: 3 });
    await entitlements.refund(f.companyId, 'AI_SKETCH_READS', usage.periodStart);
    await expect(entitlements.consume(f.companyId, 'AI_SKETCH_READS')).resolves.toMatchObject({ used: 3 });
    await expect(entitlements.consume(f.companyId, 'AI_SKETCH_READS')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('luna noua incepe la miezul noptii la Bucuresti (iarna UTC+2, vara UTC+3)', async () => {
    const f = await firm();
    await subscribe(f.companyId, await plan({ QUOTING_TOOL: true, AI_SKETCH_READS: 1 }));
    const at = (iso: string) => entitlements.consume(f.companyId, 'AI_SKETCH_READS', { now: new Date(iso) });
    await expect(at('2026-01-31T21:59:59Z')).resolves.toMatchObject({ periodStart: '2026-01-01' });
    await expect(at('2026-01-31T21:59:59Z')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(at('2026-01-31T22:00:00Z')).resolves.toMatchObject({ periodStart: '2026-02-01' });
    await expect(at('2026-06-30T20:59:59Z')).resolves.toMatchObject({ periodStart: '2026-06-01' });
    await expect(at('2026-06-30T21:00:00Z')).resolves.toMatchObject({ periodStart: '2026-07-01' });
  });

  it('limita 0 sau cheie oprita → refuz; fara abonament → PLAN_FEATURE_REQUIRED', async () => {
    const f = await firm();
    await expect(entitlements.consume(f.companyId, 'AI_SKETCH_READS')).rejects.toMatchObject({ response: { code: 'PLAN_FEATURE_REQUIRED' } });
    await subscribe(f.companyId, await plan({ QUOTING_TOOL: true, AI_SKETCH_READS: 0 }));
    await expect(entitlements.consume(f.companyId, 'AI_SKETCH_READS')).rejects.toMatchObject({ response: { code: 'PLAN_LIMIT_REACHED' } });
  });

  it('D-OR-12: plan activ cu QUOTING_TOOL → FULL; expirat → READ_ONLY; plan activ fara → NONE', async () => {
    const a = await firm();
    await subscribe(a.companyId, await plan({ QUOTING_TOOL: true }));
    expect((await entitlements.featureAccess(a.companyId, 'QUOTING_TOOL')).mode).toBe('FULL');
    const b = await firm();
    await subscribe(b.companyId, await plan({ QUOTING_TOOL: true }), true);
    const ro = await entitlements.featureAccess(b.companyId, 'QUOTING_TOOL');
    expect(ro.mode).toBe('READ_ONLY');
    expect(ro.lastExpired).toEqual(expect.objectContaining({ planCode: expect.any(String) }));
    const c = await firm();
    await subscribe(c.companyId, await plan({ QUOTING_TOOL: false }));
    expect((await entitlements.featureAccess(c.companyId, 'QUOTING_TOOL')).mode).toBe('NONE');
    const d = await firm();
    expect((await entitlements.featureAccess(d.companyId, 'QUOTING_TOOL')).mode).toBe('NONE');
  });

  it('PO 2026-12-10: plan activ fara QUOTING_TOOL → doar citire daca firma are proiecte sau a avut functia; altfel 403', async () => {
    // a) firma cu proiecte (migrata), plan activ fara functie → READ_ONLY, motivul = alt plan
    const { f: a } = await migratedFirm();
    await subscribe(a.companyId, await plan({ QUOTING_TOOL: false }));
    expect(await entitlements.featureAccess(a.companyId, 'QUOTING_TOOL')).toMatchObject({ mode: 'READ_ONLY', readOnlyReason: 'PLAN_WITHOUT_FEATURE' });
    // b) planul expirat avea functia, apoi un plan activ fara ea (alt rand de abonament) → READ_ONLY
    const b = await firm();
    await subscribe(b.companyId, await plan({ QUOTING_TOOL: true }), true);
    await subscribe(b.companyId, await plan({ QUOTING_TOOL: false }));
    expect(await entitlements.featureAccess(b.companyId, 'QUOTING_TOOL')).toMatchObject({ mode: 'READ_ONLY', readOnlyReason: 'PLAN_WITHOUT_FEATURE' });
    // c) n-a avut functia si nu are proiecte → NONE (403 PLAN_FEATURE_REQUIRED); un proiect sters nu conteaza
    const c = await firm();
    await subscribe(c.companyId, await plan({ QUOTING_TOOL: false }));
    const del = await prisma.quotingProject.create({ data: { companyId: c.companyId, number: 'OF-2026-9999', title: 'Sters', draft: {}, createdByUserId: c.users.OWNER, deletedAt: new Date() } });
    expect(del.deletedAt).toBeTruthy();
    expect((await entitlements.featureAccess(c.companyId, 'QUOTING_TOOL')).mode).toBe('NONE');
    // d) fara niciun abonament, dar cu proiecte → READ_ONLY, motivul = reinnoire
    const { f: d } = await migratedFirm();
    expect(await entitlements.featureAccess(d.companyId, 'QUOTING_TOOL')).toMatchObject({ mode: 'READ_ONLY', readOnlyReason: 'NO_ACTIVE_SUBSCRIPTION' });
  });

  it('D-OR-12: dupa expirare, calculate foloseste doar ciorna salvata (o ciorna trimisa in cerere se ignora)', async () => {
    const { f, project } = await migratedFirm();
    const ro = { ...ctx(f, 'OWNER'), quotingAccess: 'READ_ONLY' } as CompanyContext;
    const stored = (await projects.calculate(ctx(f, 'OWNER'), project.id)) as unknown as { totals: { final: number } };
    const draft = project.draft as { corpuri: unknown[] };
    const smaller = { ...draft, corpuri: draft.corpuri.slice(0, 1) };
    const full = (await projects.calculate(ctx(f, 'OWNER'), project.id, { draft: smaller })) as unknown as { totals: { final: number } };
    expect(full.totals.final).not.toBeCloseTo(stored.totals.final, 0); // control: cu acces complet ciorna trimisa conteaza
    const readOnly = (await projects.calculate(ro, project.id, { draft: smaller })) as unknown as { totals: { final: number } };
    expect(readOnly.totals.final).toBeCloseTo(stored.totals.final, 2);
  });

  it('firma noua, catalog gol: calculul unei ciorne cu corpuri → 400 VALIDATION_ERROR (NO_SHEET_MATERIAL), nu 500', async () => {
    const { project } = await migratedFirm();
    const f = await firm();
    const p = await projects.create(ctx(f, 'OWNER'), f.users.OWNER, { title: 'Catalog gol', draft: project.draft as never });
    const err = await projects.calculate(ctx(f, 'OWNER'), p.id).catch((e) => e);
    expect(err.getResponse?.()).toMatchObject({ code: 'VALIDATION_ERROR', details: { pricing: 'NO_SHEET_MATERIAL' } });
    const frz = await projects.freeze(ctx(f, 'OWNER'), f.users.OWNER, p.id).catch((e) => e);
    expect(frz.getResponse?.()).toMatchObject({ code: 'VALIDATION_ERROR', details: { pricing: 'NO_SHEET_MATERIAL' } });
    // o ciorna goala se calculeaza (0)
    const empty = await projects.create(ctx(f, 'OWNER'), f.users.OWNER, { title: 'Gol' });
    expect(((await projects.calculate(ctx(f, 'OWNER'), empty.id)) as unknown as { totals: { final: number } }).totals.final).toBe(0);
  });

  it('PO 2026-12-10: angajatul fara costuri nu schimba montajul (calculate cu ciorna facuta de mana, update) si nu vede oameni × ore', async () => {
    const { f, project } = await migratedFirm();
    const M = 'EMPLOYEE_MANAGED' as const;
    const base = project.draft as Record<string, unknown> & { ajustari?: Record<string, unknown> };
    const montaj = { method: 'HOURS', people: 3, hours: 7 };
    await projects.update(ctx(f, 'OWNER'), project.id, `"${project.draftRevision}"`, { draft: { ...base, ajustari: { ...(base.ajustari ?? {}), montaj } } as never });
    const ref = (await projects.calculate(ctx(f, 'OWNER'), project.id)) as unknown as { totals: { montaj: number; final: number } };
    expect(ref.totals.montaj).toBeGreaterThan(0);
    const crafted = { ...base, ajustari: { ...(base.ajustari ?? {}), montaj: { method: 'HOURS', people: 1, hours: 1 } } };
    // control: proprietarul cu ciorna facuta de mana primeste alt montaj
    const o = (await projects.calculate(ctx(f, 'OWNER'), project.id, { draft: crafted })) as unknown as { totals: { montaj: number } };
    expect(o.totals.montaj).toBeLessThan(ref.totals.montaj);
    // angajatul: aceeasi ciorna → montajul stocat (nu afla tariful din 1 om × 1 ora), si fara montaj deloc → tot cel stocat
    const seenByEmployee: unknown[] = [];
    for (const d of [crafted, { ...base, ajustari: { ...(base.ajustari ?? {}), montaj: undefined, montajActiv: false } }]) {
      const m = (await projects.calculate(ctx(f, M), project.id, { draft: d })) as { sales: { totals: { installation: number; final: number } } };
      expect(m.sales.totals.installation).toBeCloseTo(ref.totals.montaj, 2);
      seenByEmployee.push(m);
    }
    // update de la angajat: montajul ramane cel stocat
    const cur = await prisma.quotingProject.findUniqueOrThrow({ where: { id: project.id } });
    seenByEmployee.push(await projects.update(ctx(f, M), project.id, `"${cur.draftRevision}"`, { title: 'Editat de angajat', draft: crafted as never }));
    const after = await prisma.quotingProject.findUniqueOrThrow({ where: { id: project.id } });
    expect((after.draft as { ajustari: { montaj: unknown } }).ajustari.montaj).toEqual(montaj);
    expect(after.title).toBe('Editat de angajat');
    // versiunea inghetata de angajat ia ciorna stocata (montajul proprietarului), nu ce a trimis el
    seenByEmployee.push(await projects.freeze(ctx(f, M), f.users[M], project.id));
    const fv = await prisma.quotingProjectVersion.findFirstOrThrow({ where: { projectId: project.id }, orderBy: { versionNo: 'desc' } });
    expect((fv.data as { ajustari: { montaj: unknown } }).ajustari.montaj).toEqual(montaj);
    expect(Number((fv.result as { montaj: number }).montaj)).toBeCloseTo(ref.totals.montaj, 2);
    // un proiect nou de la angajat nu porneste cu montaj pe ore
    const created = await projects.create(ctx(f, M), f.users[M], { title: 'Nou', draft: crafted as never });
    const stored = await prisma.quotingProject.findUniqueOrThrow({ where: { id: created.id } });
    expect((stored.draft as { ajustari: Record<string, unknown> }).ajustari.montaj).toBeUndefined();
    // ce citeste angajatul: metoda, fara oameni × ore (ciorna, versiunea, exportul)
    await projects.freeze(ctx(f, 'OWNER'), f.users.OWNER, project.id);
    const reads = [await projects.get(ctx(f, M), project.id), await projects.getVersion(ctx(f, M), project.id, 2), await projects.exportProject(ctx(f, M), project.id)];
    // nici calculul, salvarea, inghetarea, lista proiectelor sau lista versiunilor nu poarta oameni × ore
    for (const r of [...seenByEmployee, await projects.list(ctx(f, M), {}), await projects.listVersions(ctx(f, M), project.id)]) {
      expect(JSON.stringify(r)).not.toMatch(/"people"|"hours"/);
    }
    for (const r of reads) {
      const t = JSON.stringify(r);
      expect(t).toContain('"method":"HOURS"');
      expect(t).not.toMatch(/"people"|"hours"/);
    }
    expect(JSON.stringify(await projects.get(ctx(f, 'OWNER'), project.id))).toContain('"people":3');
  });

  it('D-OR-15 (PO 2026-12-10, „Doar montajul pe ore e blocat”): angajatul pune si schimba montajul procent / pe corp / pe metru; montajul pe ore il pun si il schimba doar cei care vad costurile', async () => {
    const { f, project } = await migratedFirm();
    const M = 'EMPLOYEE_MANAGED' as const;
    const T = 'EMPLOYEE_TRUSTED' as const;
    const base = project.draft as Record<string, unknown> & { ajustari?: Record<string, unknown> };
    const { montaj: _m, montajActiv: _a, montajProcent: _p, ...restAj } = (base.ajustari ?? {}) as Record<string, unknown>;
    const draftWith = (install: Record<string, unknown>) => ({ ...base, ajustari: { ...restAj, ...install } }) as never;
    const storedAj = async (id: string) => ((await prisma.quotingProject.findUniqueOrThrow({ where: { id } })).draft as { ajustari: Record<string, unknown> }).ajustari;
    const pick = (aj: Record<string, unknown>) => ({ montaj: aj.montaj, montajActiv: aj.montajActiv, montajProcent: aj.montajProcent });
    const rev = async (id: string) => `"${(await prisma.quotingProject.findUniqueOrThrow({ where: { id } })).draftRevision}"`;
    const empTotals = async (id: string, body?: unknown) =>
      ((await projects.calculate(ctx(f, M), id, body as never)) as unknown as { sales: { totals: { afterDiscount: number; installation: number } } }).sales.totals;
    const ownerMontaj = async (id: string, body?: unknown) => ((await projects.calculate(ctx(f, 'OWNER'), id, body as never)) as unknown as { totals: { montaj: number } }).totals.montaj;

    // 1. proiect nou de la angajat, montaj ca procent: se pastreaza si se calculeaza
    const percent = { montaj: { method: 'PERCENT', percent: 10 } };
    const p1 = await projects.create(ctx(f, M), f.users[M], { title: 'Montaj procent', draft: draftWith(percent) });
    expect(pick(await storedAj(p1.id))).toEqual(percent);
    const t1 = await empTotals(p1.id);
    expect(t1.installation).toBeGreaterThan(0);
    expect(Math.abs(t1.installation - t1.afterDiscount * 0.1)).toBeLessThanOrEqual(Math.max(1, t1.afterDiscount * 0.01));

    // 2. angajatul trece proiectul pe montaj pe corp (salvat) si calculeaza pe metru (nesalvat): aceleasi sume ca la proprietar
    const perCab = { montaj: { method: 'PER_CABINET', perCabinet: 150 } };
    await projects.update(ctx(f, M), p1.id, await rev(p1.id), { draft: draftWith(perCab) });
    expect(pick(await storedAj(p1.id))).toEqual(perCab);
    const t2 = await empTotals(p1.id);
    expect(t2.installation).toBeGreaterThan(0);
    expect(t2.installation).toBeCloseTo(await ownerMontaj(p1.id), 2);
    expect(t2.installation).not.toBeCloseTo(t1.installation, 2);
    const perMl = { draft: draftWith({ montaj: { method: 'PER_ML', perMl: 90 } }) };
    expect((await empTotals(p1.id, perMl)).installation).toBeCloseTo(await ownerMontaj(p1.id, perMl), 2);

    // 3. angajatul incearca montaj pe ore: ignorat, ramane cel stocat (si o metoda necunoscuta, pe care motorul ar calcula-o tot pe ore)
    const hoursTry = { montaj: { method: 'HOURS', people: 1, hours: 1 } };
    await projects.update(ctx(f, M), p1.id, await rev(p1.id), { draft: draftWith(hoursTry) });
    expect(pick(await storedAj(p1.id))).toEqual(perCab);
    for (const method of ['HOURS', 'hours', 'ORE']) {
      const t = await empTotals(p1.id, { draft: draftWith({ montaj: { method, people: 1, hours: 1 } }) });
      expect(t.installation).toBeCloseTo(t2.installation, 2);
    }
    // control: proprietarul cu aceeasi ciorna primeste montajul pe ore
    expect(await ownerMontaj(p1.id, { draft: draftWith(hoursTry) })).not.toBeCloseTo(t2.installation, 2);

    // 4. montaj pe ore pus de proprietar: angajatul nu-l schimba si nu-l sterge (nici cu procent, pe corp, fara montaj sau cu bifa veche)
    const hours = { montaj: { method: 'HOURS', people: 2, hours: 4 }, montajActiv: false, montajProcent: 12 };
    await projects.update(ctx(f, 'OWNER'), p1.id, await rev(p1.id), { draft: draftWith(hours) });
    expect(pick(await storedAj(p1.id))).toEqual(hours);
    const hoursTotal = await ownerMontaj(p1.id);
    expect(hoursTotal).toBeGreaterThan(0);
    for (const change of [percent, perCab, {}, { montajActiv: true, montajProcent: 20 }]) {
      await projects.update(ctx(f, M), p1.id, await rev(p1.id), { draft: draftWith(change) });
      expect(pick(await storedAj(p1.id))).toEqual(hours);
      expect((await empTotals(p1.id, { draft: draftWith(change) })).installation).toBeCloseTo(hoursTotal, 2);
    }
    const seen = await projects.get(ctx(f, M), p1.id);
    expect((seen.draft as { ajustari: Record<string, unknown> }).ajustari.montaj).toEqual({ method: 'HOURS' });
    expect(JSON.stringify(seen)).not.toMatch(/"people"|"hours"/);

    // 5. cine vede costurile pune si schimba montajul pe ore (proprietarul, angajatul de incredere)
    const more = { montaj: { method: 'HOURS', people: 3, hours: 4 } };
    await projects.update(ctx(f, 'OWNER'), p1.id, await rev(p1.id), { draft: draftWith(more) });
    expect(pick(await storedAj(p1.id))).toEqual(more);
    expect(await ownerMontaj(p1.id)).toBeGreaterThan(hoursTotal);
    await projects.update(ctx(f, T), p1.id, await rev(p1.id), { draft: draftWith(percent) });
    expect(pick(await storedAj(p1.id))).toEqual(percent);
    await projects.update(ctx(f, T), p1.id, await rev(p1.id), { draft: draftWith(hours) });
    expect(pick(await storedAj(p1.id))).toEqual(hours);
    const p2 = await projects.create(ctx(f, T), f.users[T], { title: 'Montaj pe ore', draft: draftWith(more) });
    expect(pick(await storedAj(p2.id))).toEqual(more);
  });

  /* ------------------------------ fara costuri (D-OR-7) ------------------------------ */
  describe('angajatul supravegheat nu primeste preturi de cost pe nicio ruta permisa', () => {
    const CANARIES = ['987.6543', '987.65', '456.7891', '456.79', '123.4567', '123.46'];
    const COST_KEY = /^(cost|costTotal|listPrice|priceOverride|variantPriceOverrides|price|pret|pretUnit|pretMl|priceSnapshot|labourRate|labourModePriced|mat|fer|man|materiale|feronerie|manopera|adaos.*|markup.*|sections|rates)$/;
    let f: Firm;
    const ids: Record<string, string> = {};

    beforeAll(async () => {
      const m = await migratedFirm();
      f = m.f;
      ids.project = m.project.id;
      const admin = await user('ADMIN');
      const code = `OR3-${tag}-CANARY`;
      supplierCodes.push(code);
      const s = await supplierAdmin.create(admin, { roleCode: 'HINGE', group: 'HARDWARE', supplierName: `Furnizor de proba ${tag}`, supplierCode: code, nameRo: 'Canar', unit: 'PIECE', listPrice: 456.7891, currency: 'RON' });
      await catalog.upsertSelection(ctx(f, 'OWNER'), s.id, { priceOverride: 987.6543 });
      await catalog.createItem(ctx(f, 'OWNER'), { roleCode: 'OTHER_HARDWARE', group: 'HARDWARE', nameRo: 'Articol propriu', unit: 'PIECE', listPrice: 456.7891, currency: 'RON' });
      const p = await prisma.quotingProject.findUniqueOrThrow({ where: { id: ids.project } });
      await projects.update(ctx(f, 'OWNER'), ids.project, `"${p.draftRevision}"`, {
        draft: { ...(p.draft as object), extra: [{ nume: 'Linie extra', cant: 2, pret: 123.4567 }] },
      });
      await projects.freeze(ctx(f, 'OWNER'), f.users.OWNER, ids.project);
      ids.throwaway = (await projects.create(ctx(f, 'OWNER'), f.users.OWNER, { title: 'De sters' })).id;
      ids.template = (await catalog.createTemplate(ctx(f, 'OWNER'), f.users.OWNER, { name: 'Sablon', roomType: 'bucatarie', cabinets: [{ id: 'k1', tip: 'buc_jos', latime: 600, inaltime: 720, adancime: 560 }] })).id;
    });

    const M = 'EMPLOYEE_MANAGED' as const;
    // argumentele fiecarei rute pe care o poate chema angajatul supravegheat; o ruta permisa fara rand → testul pica
    const ARGS: Record<string, (role: CompanyMemberRole) => Promise<unknown[]> | unknown[]> = {
      resolvedCatalog: (r) => [ctx(f, r), 'v1'],
      recipes: (r) => [ctx(f, r), 'v1'],
      templates: (r) => [ctx(f, r)],
      // OR-4 2c: o ruta noua fara costuri pentru angajat (pagina catalogului)
      catalogOverview: (r) => [ctx(f, r)],
      listProjects: (r) => [ctx(f, r), {}],
      createProject: (r) => [ctx(f, r), who(f, r), { title: `Nou ${r}` }],
      getProject: (r) => [ctx(f, r), ids.project],
      updateProject: async (r) => {
        const p = await prisma.quotingProject.findUniqueOrThrow({ where: { id: ids.project } });
        return [ctx(f, r), ids.project, `"${p.draftRevision}"`, { title: `Editat ${r}`, draft: p.draft }];
      },
      removeProject: async (r) => [ctx(f, r), (await projects.create(ctx(f, 'OWNER'), f.users.OWNER, { title: `X ${r}` })).id],
      calculate: (r) => [ctx(f, r), ids.project, {}],
      // estimarea pe metru (runda 1 2a): trimite chiar ciorna proiectului, cu liniile extra (canarul); serverul le scoate
      estimate: async (r) => [ctx(f, r), ids.project, { draft: (await prisma.quotingProject.findUniqueOrThrow({ where: { id: ids.project } })).draft }],
      listVersions: (r) => [ctx(f, r), ids.project],
      freeze: (r) => [ctx(f, r), who(f, r), ids.project],
      getVersion: (r) => [ctx(f, r), ids.project, 2],
      exportProject: (r) => [ctx(f, r), ids.project],
      usage: (r) => [ctx(f, r)],
    };
    const call = async (name: string, role: CompanyMemberRole) => {
      const fn = (controller as unknown as Record<string, (...a: unknown[]) => unknown>)[name].bind(controller);
      return fn(...(await ARGS[name](role)));
    };
    const costKeys = (x: unknown, at = '$', out: string[] = []): string[] => {
      if (Array.isArray(x)) x.forEach((v, i) => costKeys(v, `${at}[${i}]`, out));
      else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) {
        if (COST_KEY.test(k)) out.push(`${at}.${k}`);
        costKeys(v, `${at}.${k}`, out);
      }
      return out;
    };

    it('fiecare ruta permisa are un rand in tabelul de argumente (si niciuna interzisa)', () => {
      const allowed = routeHandlers(QuotingController).filter((n) => can(M, QUOTING_ROUTES[n].permission)).sort();
      expect(Object.keys(ARGS).sort()).toEqual(allowed);
    });

    it('niciun raspuns nu are chei de cost sau preturile de cost (canare)', async () => {
      const leaks: string[] = [];
      for (const name of Object.keys(ARGS)) {
        const body = JSON.stringify(await call(name, M));
        const keys = costKeys(JSON.parse(body ?? 'null'));
        if (keys.length) leaks.push(`${name}: ${keys.slice(0, 5).join(', ')}`);
        for (const c of CANARIES) if (body?.includes(c)) leaks.push(`${name}: contine ${c}`);
      }
      expect(leaks).toEqual([]);
    });

    it('control pozitiv: proprietarul vede aceleasi preturi (testul de mai sus nu e gol)', async () => {
      expect(JSON.stringify(await call('resolvedCatalog', 'OWNER'))).toContain('987.6543');
      expect(JSON.stringify(await call('getProject', 'OWNER'))).toContain('123.4567');
      const v = (await call('getVersion', 'OWNER')) as { totals: { cost: number }; priceSnapshot: unknown };
      expect(v.totals.cost).toBeGreaterThan(0);
      expect(v.priceSnapshot).toBeTruthy();
      // calculul angajatului supravegheat = acelasi pret de vanzare, fara costuri
      const owner = (await call('calculate', 'OWNER')) as { totals: { final: number } };
      const managed = (await call('calculate', M)) as { sales: { totals: { final: number } } };
      expect(managed.sales.totals.final).toBeCloseTo(owner.totals.final, 2);
    });

    it('angajatul supravegheat nu poate scoate sau schimba liniile extra ale ciornei', async () => {
      const p = await prisma.quotingProject.findUniqueOrThrow({ where: { id: ids.project } });
      await projects.update(ctx(f, M), ids.project, `"${p.draftRevision}"`, { draft: { ...(p.draft as object), extra: [] } });
      const after = await prisma.quotingProject.findUniqueOrThrow({ where: { id: ids.project } });
      expect(JSON.stringify(after.draft)).toContain('123.4567');
    });

    it('nonviewer-draft-roundtrip-400: angajatul trimite inapoi exact ciorna primita (linie extra fara pret, montaj pe ore fara oameni × ore)', async () => {
      const p0 = await prisma.quotingProject.findUniqueOrThrow({ where: { id: ids.project } });
      const montaj = { method: 'HOURS', people: 2, hours: 5 };
      const d0 = p0.draft as { ajustari?: Record<string, unknown> };
      await projects.update(ctx(f, 'OWNER'), ids.project, `"${p0.draftRevision}"`, { draft: { ...d0, ajustari: { ...(d0.ajustari ?? {}), montaj } } as never });
      const got = (await projects.get(ctx(f, M), ids.project)) as unknown as { draft: { extra: Record<string, unknown>[]; ajustari: { montaj: Record<string, unknown> } }; draftRevision: number };
      // ce primeste angajatul: linia extra fara pret, montajul fara oameni × ore
      expect(got.draft.extra.length).toBeGreaterThan(0);
      expect(got.draft.extra.every((x) => !('pret' in x))).toBe(true);
      expect(got.draft.ajustari.montaj).toEqual({ method: 'HOURS' });
      const ref = (await projects.calculate(ctx(f, M), ids.project, {})) as { sales: { totals: { final: number } } };
      // calcul cu ciorna primita (nesalvata) si salvarea ei, neschimbata: fara 400; liniile extra si montajul raman cele stocate
      const calc = (await projects.calculate(ctx(f, M), ids.project, { draft: got.draft })) as { sales: { totals: { final: number } } };
      expect(calc.sales.totals.final).toBeCloseTo(ref.sales.totals.final, 2);
      const rev = (await prisma.quotingProject.findUniqueOrThrow({ where: { id: ids.project } })).draftRevision;
      await projects.update(ctx(f, M), ids.project, `"${rev}"`, { title: 'Salvat de angajat', draft: got.draft as never });
      const after = await prisma.quotingProject.findUniqueOrThrow({ where: { id: ids.project } });
      expect(JSON.stringify(after.draft)).toContain('123.4567');
      expect((after.draft as { ajustari: { montaj: unknown } }).ajustari.montaj).toEqual(montaj);
      expect(after.title).toBe('Salvat de angajat');
      // control: proprietarul cu o linie extra fara pret primeste tot 400 (validarea ramane pentru cine vede costurile)
      await expect(projects.update(ctx(f, 'OWNER'), ids.project, `"${after.draftRevision}"`, { draft: got.draft as never })).rejects.toMatchObject({ status: 400 });
      // runda 3: aceeasi ciorna trimisa ca proiect nou → fara 400; proiectul nou nu are linii extra si nici montaj pe ore
      const copy = await projects.create(ctx(f, M), f.users[M], { title: 'Copie de la angajat', draft: got.draft as never });
      const stored = (await prisma.quotingProject.findUniqueOrThrow({ where: { id: copy.id } })).draft as { extra: unknown[]; ajustari: Record<string, unknown> };
      expect(stored.extra).toEqual([]);
      expect(stored.ajustari.montaj).toBeUndefined();
      await expect(projects.create(ctx(f, 'OWNER'), f.users.OWNER, { title: 'Control', draft: got.draft as never })).rejects.toMatchObject({ status: 400 });
    });

    it('nonviewer-nonhours-montaj-people-hours-passthrough (runda 3): fara montaj pe ore, oamenii × orele raman cele stocate la salvarea angajatului', async () => {
      const p0 = await prisma.quotingProject.findUniqueOrThrow({ where: { id: ids.project } });
      const d0 = p0.draft as { ajustari?: Record<string, unknown> };
      const withMontaj = (montaj: Record<string, unknown>) => ({ ...d0, ajustari: { ...(d0.ajustari ?? {}), montaj } }) as never;
      const rev = async () => `"${(await prisma.quotingProject.findUniqueOrThrow({ where: { id: ids.project } })).draftRevision}"`;
      const storedMontaj = async () => ((await prisma.quotingProject.findUniqueOrThrow({ where: { id: ids.project } })).draft as { ajustari: { montaj: unknown } }).ajustari.montaj;
      // proprietarul: montaj pe corp care pastreaza si oameni × ore (editorul lui pastreaza campurile celorlalte metode)
      await projects.update(ctx(f, 'OWNER'), ids.project, await rev(), { draft: withMontaj({ method: 'PER_CABINET', perCabinet: 150, people: 2, hours: 4 }) });
      // angajatul trimite inapoi ciorna primita (fara oameni × ore): nu se pierd
      const got = (await projects.get(ctx(f, M), ids.project)) as unknown as { draft: { ajustari: { montaj: Record<string, unknown> } } };
      expect(got.draft.ajustari.montaj).toEqual({ method: 'PER_CABINET', perCabinet: 150 });
      await projects.update(ctx(f, M), ids.project, await rev(), { draft: got.draft as never });
      expect(await storedMontaj()).toEqual({ method: 'PER_CABINET', perCabinet: 150, people: 2, hours: 4 });
      // angajatul schimba metoda si suma si incearca oameni × ore proprii: metoda si suma da, oamenii × orele raman cele stocate
      await projects.update(ctx(f, M), ids.project, await rev(), { draft: withMontaj({ method: 'PER_ML', perMl: 90, people: 1, hours: 1 }) });
      expect(await storedMontaj()).toEqual({ method: 'PER_ML', perMl: 90, people: 2, hours: 4 });
      // fara oameni × ore stocate: cele trimise de angajat se sterg
      await projects.update(ctx(f, 'OWNER'), ids.project, await rev(), { draft: withMontaj({ method: 'PERCENT', percent: 10 }) });
      await projects.update(ctx(f, M), ids.project, await rev(), { draft: withMontaj({ method: 'PER_CABINET', perCabinet: 100, people: 1, hours: 1 }) });
      expect(await storedMontaj()).toEqual({ method: 'PER_CABINET', perCabinet: 100 });
    });

    it('nonviewer-pin-stale-stored-ifmatch-ahead (runda 3): un If-Match „din viitor” → 409, chiar daca altcineva salveaza intre citire si scriere', async () => {
      const p0 = await prisma.quotingProject.findUniqueOrThrow({ where: { id: ids.project } });
      const d0 = p0.draft as { ajustari?: Record<string, unknown> };
      const R = p0.draftRevision;
      const hours = { method: 'HOURS', people: 2, hours: 4 };
      // proprietarul salveaza montajul pe ore exact intre citirea angajatului si scrierea lui
      const real = projects.requireProject.bind(projects);
      let armed = true;
      const spy = jest.spyOn(projects, 'requireProject').mockImplementation(async (...args: Parameters<typeof projects.requireProject>) => {
        const found = await real(...args);
        if (armed) {
          armed = false;
          await projects.update(ctx(f, 'OWNER'), ids.project, `"${R}"`, { draft: { ...d0, ajustari: { ...(d0.ajustari ?? {}), montaj: hours } } as never });
        }
        return found;
      });
      try {
        const err = await projects
          .update(ctx(f, M), ids.project, `"${R + 1}"`, { draft: { ...d0, ajustari: { ...(d0.ajustari ?? {}), montaj: { method: 'PER_CABINET', perCabinet: 100 } } } as never })
          .then(() => null, (e: { getStatus: () => number; getResponse: () => unknown }) => ({ status: e.getStatus(), body: e.getResponse() }));
        // revizia din raspuns e cea de acum (dupa salvarea proprietarului), ca reincercarea sa porneasca de la ea
        expect(err).toMatchObject({ status: 409, body: { code: 'QUOTING_DRAFT_CONFLICT', details: { currentRevision: R + 1 } } });
      } finally {
        spy.mockRestore();
      }
      expect(armed).toBe(false);
      const after = await prisma.quotingProject.findUniqueOrThrow({ where: { id: ids.project } });
      expect([after.draftRevision, (after.draft as { ajustari: { montaj: unknown } }).ajustari.montaj]).toEqual([R + 1, hours]);
    });

    it('priceDraft pe catalogul firmei: cu pretul extra 123.4567 x 2 in cost (verificare de sanatate)', async () => {
      const eng = await resolver.resolve(f.companyId, 'v1');
      const p = await prisma.quotingProject.findUniqueOrThrow({ where: { id: ids.project } });
      const t = priceDraft(p.draft as never, eng, GOLDEN_TODAY) as { cost: number };
      expect(t.cost).toBeGreaterThan(246);
    });
  });

  /* ------------------------------ runda 2 a review-ului (2026-12-10) ------------------------------ */
  describe('runda 2 a review-ului OR-3', () => {
    const errOf = async (p: Promise<unknown>) => {
      try {
        await p;
      } catch (e) {
        const r = e as { getResponse?: () => Record<string, unknown>; getStatus?: () => number };
        if (!r.getResponse) throw e;
        return { status: r.getStatus?.(), ...r.getResponse() };
      }
      throw new Error('expected an HTTP error');
    };
    const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
    const exportWith = (edit: (d: OfertareRapidaExport) => void) => {
      const d = clone(baza.data) as OfertareRapidaExport;
      edit(d);
      return d;
    };
    const run = (companyId: string, data: OfertareRapidaExport, dryRun: boolean, overwrite = false) =>
      importOfertareRapida(prisma, { companyId, data, dryRun, today: GOLDEN_TODAY, overwrite });

    it('calculate-nesting-dos: peste limita de piese → 400 TOO_MANY_PIECES la calcul si la versiune; in migrare e o eroare pe oferta', async () => {
      const { f, project } = await migratedFirm();
      const owner = ctx(f, 'OWNER');
      const draft = clone(project.draft) as { camere: unknown[]; corpuri: { cantitate?: number }[]; ajustari?: Record<string, unknown> };
      for (const c of draft.corpuri) c.cantitate = 1000;
      const eng = await resolver.resolve(f.companyId, 'v1');
      const pieces = nestedPieceCountV2(clone({ camere: draft.camere, corpuri: draft.corpuri, extra: [], ajustari: draft.ajustari ?? {} }) as never, eng.catalog as never, { today: GOLDEN_TODAY, resolved: eng.resolved } as never);
      expect(pieces).toBeGreaterThan(MAX_NESTED_PIECES);
      const big = await projects.create(owner, f.users.OWNER, { title: 'Prea multe piese', recipeSet: 'v1', draft: draft as never });
      for (const call of [
        () => projects.calculate(owner, big.id),
        () => projects.calculate(owner, project.id, { draft }),
        () => projects.calculate(ctx(f, 'EMPLOYEE_MANAGED'), big.id),
        () => projects.freeze(owner, f.users.OWNER, big.id),
      ]) {
        expect(await errOf(call())).toMatchObject({ status: 400, code: 'VALIDATION_ERROR', details: { pricing: 'TOO_MANY_PIECES' } });
      }
      expect(await prisma.quotingProjectVersion.count({ where: { projectId: big.id } })).toBe(0);

      // migrarea: oferta peste limita = eroare pe oferta (inainte de motorul vechi); celelalte se verifica; scrierea e refuzata
      const data = exportWith((d) => {
        for (const c of d.oferte![0].corpuri as { cantitate?: number }[]) c.cantitate = 1000;
      });
      const f2 = await firm();
      const dry = await run(f2.companyId, data, true);
      const [first, ...rest] = dry.offers;
      expect(first.status).toBe('ERROR');
      expect(first.errors.join(' ')).toMatch(/TOO_MANY_PIECES/);
      expect(first.finalLegacy).toBeNull();
      expect(rest.length).toBeGreaterThan(0);
      expect(rest.every((o) => o.errors.length === 0 && o.equalAtBan === true)).toBe(true);
      await expect(run(f2.companyId, data, false)).rejects.toThrow(/erori/);
      expect(await prisma.quotingProject.count({ where: { companyId: f2.companyId } })).toBe(0);
    });

    it('usi-loop-before-piece-cap: un corp cu peste 50 de usi / sertare / polite → 400 imediat (schema la salvare, motorul pe o ciorna salvata); in migrare e o eroare pe oferta', async () => {
      const { f, project } = await migratedFirm();
      const owner = ctx(f, 'OWNER');
      const versionsBefore = await prisma.quotingProjectVersion.count({ where: { projectId: project.id } });
      for (const camp of ['usi', 'sertare', 'polite'] as const) {
        const draft = clone(project.draft) as { corpuri: Record<string, unknown>[] };
        draft.corpuri[0][camp] = MAX_CABINET_COUNT + 1;
        // in corpul cererii: schema refuza
        expect(await errOf(projects.calculate(owner, project.id, { draft }))).toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
        // ciorna salvata pe alta cale (inainte de limita): motorul refuza inainte de bucle, la calcul si la versiune
        await prisma.quotingProject.update({ where: { id: project.id }, data: { draft: draft as never } });
        const t0 = Date.now();
        for (const call of [() => projects.calculate(owner, project.id), () => projects.calculate(ctx(f, 'EMPLOYEE_MANAGED'), project.id), () => projects.freeze(owner, f.users.OWNER, project.id)]) {
          expect(await errOf(call())).toMatchObject({ status: 400, code: 'VALIDATION_ERROR', details: { pricing: 'CABINET_COUNT_TOO_LARGE' } });
        }
        expect(Date.now() - t0).toBeLessThan(5_000);
      }
      expect(await prisma.quotingProjectVersion.count({ where: { projectId: project.id } })).toBe(versionsBefore);

      // migrarea: oferta cu un corp peste limita = eroare pe oferta; celelalte se verifica; scrierea e refuzata
      const data = exportWith((d) => {
        (d.oferte![0].corpuri as Record<string, unknown>[])[0].usi = MAX_CABINET_COUNT + 1;
      });
      const f2 = await firm();
      const dry = await run(f2.companyId, data, true);
      const [first, ...rest] = dry.offers;
      expect(first.status).toBe('ERROR');
      expect(first.errors.length).toBeGreaterThan(0);
      expect(rest.every((o) => o.errors.length === 0 && o.equalAtBan === true)).toBe(true);
      await expect(run(f2.companyId, data, false)).rejects.toThrow(/erori/);
    });

    it('duplicate-room-id + fronts-array-scan-per-front-unit (runda 4): doua camere cu acelasi id sau peste 200 de fronturi pe corp → 400 (schema; motorul pe o ciorna salvata); in migrare, eroare pe oferta', async () => {
      const { f, project } = await migratedFirm();
      const owner = ctx(f, 'OWNER');
      const versionsBefore = await prisma.quotingProjectVersion.count({ where: { projectId: project.id } });
      type D = { camere: Record<string, unknown>[]; corpuri: Record<string, unknown>[] };
      expect((project.draft as unknown as D).camere.length).toBeGreaterThan(0);
      const cazuri: [(d: D) => void, string][] = [
        [(d) => void d.camere.push({ ...d.camere[0], nume: 'Copie cu acelasi id' }), 'DUPLICATE_ROOM_ID'],
        [(d) => void (d.corpuri[0].fronts = Array.from({ length: MAX_CABINET_FRONTS + 1 }, () => ({}))), 'CABINET_COUNT_TOO_LARGE'],
      ];
      for (const [strica, cod] of cazuri) {
        const draft = clone(project.draft) as unknown as D;
        strica(draft);
        expect(await errOf(projects.calculate(owner, project.id, { draft }))).toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
        await prisma.quotingProject.update({ where: { id: project.id }, data: { draft: draft as never } });
        for (const call of [() => projects.calculate(owner, project.id), () => projects.calculate(ctx(f, 'EMPLOYEE_MANAGED'), project.id), () => projects.freeze(owner, f.users.OWNER, project.id)]) {
          expect(await errOf(call())).toMatchObject({ status: 400, code: 'VALIDATION_ERROR', details: { pricing: cod } });
        }
      }
      expect(await prisma.quotingProjectVersion.count({ where: { projectId: project.id } })).toBe(versionsBefore);
      // migrarea: o oferta veche cu doua camere cu acelasi id = eroare pe oferta; celelalte se verifica; scrierea e refuzata
      const data = exportWith((d) => {
        const camere = d.oferte![0].camere as Record<string, unknown>[];
        camere.push({ ...camere[0] });
      });
      const f2 = await firm();
      const dry = await run(f2.companyId, data, true);
      const [first, ...rest] = dry.offers;
      expect(first.status).toBe('ERROR');
      expect(rest.every((o) => o.errors.length === 0 && o.equalAtBan === true)).toBe(true);
      await expect(run(f2.companyId, data, false)).rejects.toThrow(/erori/);
    });

    it('variant-override-currency-redenominated + csv-currency-switch-leaves-variants: fiecare pret pastreaza moneda in care a fost scris', async () => {
      const { f } = await migratedFirm();
      const owner = ctx(f, 'OWNER');
      const admin = await user('ADMIN');
      const rate = (await resolver.platformRates()).eurRate;
      const code = `OR3-${tag}-CUR`;
      supplierCodes.push(code);
      const s = await supplierAdmin.create(admin, {
        roleCode: 'HANGING_RAIL', group: 'HARDWARE', supplierName: `Furnizor de proba ${tag}`, supplierCode: code, nameRo: 'Bara cu variante', unit: 'PIECE',
        listPrice: 10, currency: 'EUR', attributes: { variants: [{ lengthMm: 500, price: 12 }, { lengthMm: 1000, price: 20 }] },
      });
      type V = { lengthMm: number; price: number | null; currency?: string | null };
      const storedSupplier = async () => (await prisma.supplierCatalogItem.findUniqueOrThrow({ where: { id: s.id } })).attributes as { variants: V[] };
      expect((await storedSupplier()).variants.map((v) => v.currency)).toEqual(['EUR', 'EUR']);
      const item = async (rowId: string) => (await resolver.resolve(f.companyId, 'v1')).items.find((i) => i.rowId === rowId)!;
      const priceAt = (it: { variants: V[] | null }, mm: number) => it.variants!.find((v) => v.lengthMm === mm)!.price as number;
      const selWhere = { companyId_supplierItemId: { companyId: f.companyId, supplierItemId: s.id } };

      // (a) pretul firmei pe o varianta, scris in lei; firma trece apoi pretul propriu pe EUR → varianta ramane 55 lei
      await catalog.upsertSelection(owner, s.id, { priceOverride: 50, currencyOverride: 'RON', variantPriceOverrides: [{ lengthMm: 500, price: 55 }] });
      let it = await item(s.id);
      expect(it.currency).toBe('RON');
      expect(priceAt(it, 500)).toBeCloseTo(55, 6);
      expect(priceAt(it, 1000)).toBeCloseTo(20 * rate, 6);
      await catalog.upsertSelection(owner, s.id, { currencyOverride: 'EUR' });
      it = await item(s.id);
      expect(it.currency).toBe('EUR');
      expect(priceAt(it, 500)).toBeCloseTo(55 / rate, 6);
      expect(priceAt(it, 1000)).toBeCloseTo(20, 6);
      // rand scris inainte de runda 2 (fara moneda): la schimbarea monedei primeste moneda de dinainte
      await prisma.companyCatalogSelection.update({ where: selWhere, data: { priceOverride: 50, currencyOverride: 'RON', variantPriceOverrides: [{ lengthMm: 500, price: 55 }] } });
      await catalog.upsertSelection(owner, s.id, { currencyOverride: 'EUR' });
      expect((await prisma.companyCatalogSelection.findUniqueOrThrow({ where: selWhere })).variantPriceOverrides).toEqual([{ lengthMm: 500, price: 55, currency: 'RON' }]);
      expect(priceAt(await item(s.id), 500)).toBeCloseTo(55 / rate, 6);
      // fara pret propriu (moneda listei, EUR): varianta firmei tot 55 lei
      await catalog.upsertSelection(owner, s.id, { priceOverride: null });
      it = await item(s.id);
      expect([it.currency, Number(priceAt(it, 500).toFixed(6))]).toEqual(['EUR', Number((55 / rate).toFixed(6))]);

      // (b) articolul propriu: variante si contrablat in lei, apoi moneda articolului devine EUR
      const own = await catalog.createItem(owner, {
        roleCode: 'WORKTOP', group: 'WORKTOP', nameRo: 'Blat propriu', unit: 'ML', listPrice: 300, currency: 'RON', attributes: { backsplashPricePerMl: 40, sheetLengthMm: 4100 },
      });
      const rail = await catalog.createItem(owner, {
        roleCode: 'OTHER_HARDWARE', group: 'HARDWARE', nameRo: 'Bara proprie', unit: 'PIECE', listPrice: 30, currency: 'RON', attributes: { variants: [{ lengthMm: 600, price: 33 }] },
      });
      await catalog.updateItem(owner, own.id, { listPrice: 60, currency: 'EUR' });
      await catalog.updateItem(owner, rail.id, { listPrice: 7, currency: 'EUR' });
      expect((await item(own.id)).backsplashPricePerMl).toBeCloseTo(40 / rate, 6);
      expect(priceAt(await item(rail.id), 600)).toBeCloseTo(33 / rate, 6);
      // rand fara moneda (scris inainte): schimbarea monedei il insemneaza cu moneda de dinainte
      await prisma.companyCatalogItem.update({ where: { id: rail.id }, data: { currency: 'RON', attributes: { variants: [{ lengthMm: 600, price: 33 }] } } });
      await catalog.updateItem(owner, rail.id, { currency: 'EUR' });
      expect(((await prisma.companyCatalogItem.findUniqueOrThrow({ where: { id: rail.id } })).attributes as { variants: V[] }).variants).toEqual([{ lengthMm: 600, price: 33, currency: 'RON' }]);
      expect(priceAt(await item(rail.id), 600)).toBeCloseTo(33 / rate, 6);
      // Admin: moneda schimbata fara atribute → variantele raman in moneda de dinainte (si pe un rand fara moneda)
      await prisma.supplierCatalogItem.update({ where: { id: s.id }, data: { attributes: { variants: [{ lengthMm: 500, price: 12 }, { lengthMm: 1000, price: 20 }] } } });
      await supplierAdmin.update(admin, s.id, { currency: 'RON', listPrice: 50 });
      expect((await storedSupplier()).variants.map((v) => v.currency)).toEqual(['EUR', 'EUR']);
      expect(priceAt(await item(s.id), 1000)).toBeCloseTo(20 * rate, 6);
    });

    it('selection-own-price-null-currency-redenominated: pretul propriu fara moneda primeste moneda la scriere; randurile vechi o primesc cand adminul schimba moneda', async () => {
      const { f } = await migratedFirm();
      const owner = ctx(f, 'OWNER');
      const admin = await user('ADMIN');
      const rate = (await resolver.platformRates()).eurRate;
      const code = `OR3-${tag}-CUR3`;
      supplierCodes.push(code);
      const s = await supplierAdmin.create(admin, {
        roleCode: 'HANGING_RAIL', group: 'HARDWARE', supplierName: `Furnizor de proba ${tag}`, supplierCode: code, nameRo: 'Bara moneda', unit: 'PIECE',
        listPrice: 10, currency: 'EUR', attributes: { variants: [{ lengthMm: 500, price: 12 }] },
      });
      const selWhere = { companyId_supplierItemId: { companyId: f.companyId, supplierItemId: s.id } };
      const stored = async () => prisma.companyCatalogSelection.findUniqueOrThrow({ where: selWhere });
      const item = async () => (await resolver.resolve(f.companyId, 'v1')).items.find((i) => i.rowId === s.id)!;
      // scrierea: la creare, la o editare fara moneda si cu moneda trimisa goala → moneda efectiva de acum (EUR)
      await catalog.upsertSelection(owner, s.id, { priceOverride: 9 });
      expect((await stored()).currencyOverride).toBe('EUR');
      await prisma.companyCatalogSelection.update({ where: selWhere, data: { currencyOverride: null } });
      await catalog.upsertSelection(owner, s.id, { isActive: true });
      expect((await stored()).currencyOverride).toBe('EUR');
      await catalog.upsertSelection(owner, s.id, { priceOverride: 8, currencyOverride: null });
      expect([Number((await stored()).priceOverride), (await stored()).currencyOverride]).toEqual([8, 'EUR']);
      // rand vechi (pret propriu si varianta fara moneda): adminul trece articolul pe lei → firma pastreaza 8 EUR si 11 EUR
      await prisma.companyCatalogSelection.update({ where: selWhere, data: { currencyOverride: null, variantPriceOverrides: [{ lengthMm: 500, price: 11 }] } });
      await supplierAdmin.update(admin, s.id, { currency: 'RON', listPrice: 50 });
      const after = await stored();
      expect([after.currencyOverride, after.variantPriceOverrides]).toEqual(['EUR', [{ lengthMm: 500, price: 11, currency: 'EUR' }]]);
      const it = await item();
      expect([it.currency, it.price]).toEqual(['EUR', 8]);
      expect(it.variants!.find((v) => v.lengthMm === 500)!.price).toBeCloseTo(11, 6);
      // fara pret propriu, varianta firmei fara moneda: o primeste pe a listei de dinainte, moneda proprie ramane goala
      await prisma.companyCatalogSelection.update({ where: selWhere, data: { priceOverride: null, currencyOverride: null, variantPriceOverrides: [{ lengthMm: 500, price: 60 }] } });
      await supplierAdmin.update(admin, s.id, { currency: 'EUR', listPrice: 10 });
      const after2 = await stored();
      expect([after2.currencyOverride, after2.variantPriceOverrides]).toEqual([null, [{ lengthMm: 500, price: 60, currency: 'RON' }]]);
      expect((await item()).variants!.find((v) => v.lengthMm === 500)!.price).toBeCloseTo(60 / rate, 6);
    });

    // runda 4: tranzactia care tine randul articolului comun (ca importul CSV al firmei, lockTargets: FOR SHARE), deschisa
    // pana la release(); intre timp testul porneste operatia de verificat si se uita la ce asteapta
    // keyShare: ca proba migrarii (cheie straina spre articol), altfel ca importul CSV
    const holdSupplierRow = async (supplierItemId: string, inside?: (tx: Prisma.TransactionClient) => Promise<unknown>, keyShare = false) => {
      let release!: () => void;
      const gate = new Promise<void>((r) => (release = r));
      let held!: () => void;
      const heldP = new Promise<void>((r) => (held = r));
      const done = prisma.$transaction(
        async (tx) => {
          if (keyShare) await tx.$queryRaw`SELECT "id" FROM "supplier_catalog_items" WHERE "id" = ${supplierItemId} FOR KEY SHARE`;
          else await tx.$queryRaw`SELECT "id" FROM "supplier_catalog_items" WHERE "id" = ${supplierItemId} FOR SHARE`;
          if (inside) await inside(tx);
          held();
          await gate;
        },
        { timeout: 20_000 },
      );
      await heldP;
      return { release, done };
    };
    const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

    it('admin-edit-stamp-lock-order-deadlock (runda 4): schimbarea de moneda din Admin blocheaza intai articolul, apoi selectiile (ca importul CSV)', async () => {
      const { f } = await migratedFirm();
      const owner = ctx(f, 'OWNER');
      const admin = await user('ADMIN');
      const code = `OR3-${tag}-LOCK`;
      supplierCodes.push(code);
      const s = await supplierAdmin.create(admin, {
        roleCode: 'HANGING_RAIL', group: 'HARDWARE', supplierName: `Furnizor de proba ${tag}`, supplierCode: code, nameRo: 'Ordinea blocarilor', unit: 'PIECE', listPrice: 10, currency: 'EUR',
      });
      const selWhere = { companyId_supplierItemId: { companyId: f.companyId, supplierItemId: s.id } };
      // rand vechi pe care insemnarea il blocheaza: pret propriu fara moneda
      await catalog.upsertSelection(owner, s.id, { priceOverride: 9 });
      await prisma.companyCatalogSelection.update({ where: selWhere, data: { currencyOverride: null } });
      const imp = await holdSupplierRow(s.id);
      const edit = supplierAdmin.update(admin, s.id, { currency: 'RON', listPrice: 50 }).catch((e: unknown) => e);
      let selectionFree: unknown;
      try {
        await pause(400);
        // adminul asteapta la randul articolului, inainte sa blocheze selectia firmei: importul ar putea s-o blocheze (fara blocaj reciproc)
        selectionFree = await prisma.$queryRaw`SELECT "id" FROM "company_catalog_selections" WHERE "company_id" = ${f.companyId} AND "supplier_item_id" = ${s.id} FOR UPDATE NOWAIT`.catch((e: unknown) => e);
      } finally {
        imp.release();
        await imp.done;
      }
      expect(selectionFree).toHaveLength(1);
      expect(await edit).not.toBeInstanceOf(Error);
      expect((await prisma.companyCatalogSelection.findUniqueOrThrow({ where: selWhere })).currencyOverride).toBe('EUR');
    });

    it('admin-edit-stamp-lock-order-deadlock (runda 4, redenumire): o redenumire din Admin asteapta cheia straina a probei inainte sa blocheze selectiile', async () => {
      const { f } = await migratedFirm();
      const owner = ctx(f, 'OWNER');
      const admin = await user('ADMIN');
      const code = `OR3-${tag}-KEY`;
      supplierCodes.push(code, `${code}-R`);
      const s = await supplierAdmin.create(admin, {
        roleCode: 'HANGING_RAIL', group: 'HARDWARE', supplierName: `Furnizor de proba ${tag}`, supplierCode: code, nameRo: 'Redenumire', unit: 'PIECE', listPrice: 10, currency: 'EUR',
      });
      const selWhere = { companyId_supplierItemId: { companyId: f.companyId, supplierItemId: s.id } };
      await catalog.upsertSelection(owner, s.id, { priceOverride: 9 });
      await prisma.companyCatalogSelection.update({ where: selWhere, data: { currencyOverride: null } });
      const probe = await holdSupplierRow(s.id, undefined, true);
      const edit = supplierAdmin.update(admin, s.id, { supplierCode: `${code}-R`, currency: 'RON', listPrice: 50 }).catch((e: unknown) => e);
      let selectionFree: unknown;
      try {
        await pause(400);
        selectionFree = await prisma.$queryRaw`SELECT "id" FROM "company_catalog_selections" WHERE "company_id" = ${f.companyId} AND "supplier_item_id" = ${s.id} FOR UPDATE NOWAIT`.catch((e: unknown) => e);
      } finally {
        probe.release();
        await probe.done;
      }
      expect(selectionFree).toHaveLength(1);
      expect(await edit).not.toBeInstanceOf(Error);
      expect((await prisma.companyCatalogSelection.findUniqueOrThrow({ where: selWhere })).currencyOverride).toBe('EUR');
      expect((await prisma.supplierCatalogItem.findUniqueOrThrow({ where: { id: s.id } })).supplierCode).toBe(`${code}-R`);
    });

    it('upsert-selection-lost-update-null-currency (runda 4): o salvare a firmei care asteapta un import nu lasa pretul propriu fara moneda', async () => {
      const { f } = await migratedFirm();
      const owner = ctx(f, 'OWNER');
      const admin = await user('ADMIN');
      const code = `OR3-${tag}-LOST`;
      supplierCodes.push(code);
      const s = await supplierAdmin.create(admin, {
        roleCode: 'HANGING_RAIL', group: 'HARDWARE', supplierName: `Furnizor de proba ${tag}`, supplierCode: code, nameRo: 'Salvare in paralel', unit: 'PIECE', listPrice: 10, currency: 'RON',
      });
      const selWhere = { companyId_supplierItemId: { companyId: f.companyId, supplierItemId: s.id } };
      await catalog.upsertSelection(owner, s.id, { isActive: true }); // fara pret propriu
      // ca importul CSV: articolul comun blocat, pretul firmei (200 EUR) scris, inca necomis
      const imp = await holdSupplierRow(s.id, (tx) => tx.companyCatalogSelection.update({ where: selWhere, data: { priceOverride: 200, currencyOverride: 'EUR' } }));
      const save = catalog.upsertSelection(owner, s.id, { isActive: false });
      try {
        await pause(400);
      } finally {
        imp.release();
        await imp.done;
      }
      await save;
      const row = await prisma.companyCatalogSelection.findUniqueOrThrow({ where: selWhere });
      expect([Number(row.priceOverride), row.currencyOverride, row.isActive]).toEqual([200, 'EUR', false]);
    });

    it('company-recipe-count-unbounded-per-cabinet (runda 4) + recipe-cap-per-set-v2-loads-both-sets (runda 5): cel mult 100 de coduri pe firma, numarate pe ambele seturi; un cod existent se rescrie oricand', async () => {
      const { f } = await migratedFirm();
      const owner = ctx(f, 'OWNER');
      const reteta = (i: number, qty = 1) => ({ code: `X${i}.r`, appliesTo: 'X', recipeSet: 'v2', lines: [{ componentRole: 'HINGE', qty, driver: 'CABINET', missingPolicy: 'WARN_EXCLUDE' }] });
      for (let i = 0; i < 100; i++) await catalog.upsertRecipe(owner, reteta(i));
      await expect(catalog.upsertRecipe(owner, reteta(100))).rejects.toMatchObject({ status: 409, response: { code: 'PLAN_LIMIT_REACHED', details: { limit: 100 } } });
      // rescrierea unui cod existent
      await expect(catalog.upsertRecipe(owner, reteta(7, 2))).resolves.toMatchObject({ code: 'X7.r' });
      // runda 5: un proiect v2 incarca si setul v1 → un cod nou in v1 se numara si el …
      await expect(catalog.upsertRecipe(owner, { ...reteta(100), recipeSet: 'v1' })).rejects.toMatchObject({ status: 409, response: { code: 'PLAN_LIMIT_REACHED', details: { limit: 100 } } });
      // … dar acelasi cod in celalalt set nu e un cod nou (la un proiect v2 se incarca o singura data)
      await expect(catalog.upsertRecipe(owner, { ...reteta(7), recipeSet: 'v1' })).resolves.toMatchObject({ recipeSet: 'v1' });
      expect((await prisma.quantityRecipe.findMany({ where: { companyId: f.companyId }, distinct: ['code'], select: { code: true } })).length).toBe(100);
      expect(await prisma.quantityRecipe.count({ where: { companyId: f.companyId } })).toBe(101);
      // o firma care incepe cu v1: aceeasi limita, pe total
      const g = await firm();
      const gOwner = ctx(g, 'OWNER');
      for (let i = 0; i < 60; i++) await catalog.upsertRecipe(gOwner, { ...reteta(i), recipeSet: 'v1' });
      for (let i = 60; i < 100; i++) await catalog.upsertRecipe(gOwner, reteta(i));
      await expect(catalog.upsertRecipe(gOwner, reteta(100))).rejects.toMatchObject({ status: 409 });
      await expect(catalog.upsertRecipe(gOwner, { ...reteta(100), recipeSet: 'v1' })).rejects.toMatchObject({ status: 409 });
    });

    it('clearing-own-price-confirms-estimated-list-price: stergerea pretului propriu, moneda sau variantele singure nu confirma pretul de lista', async () => {
      const { f } = await migratedFirm();
      const owner = ctx(f, 'OWNER');
      const admin = await user('ADMIN');
      const code = `OR3-${tag}-EST`;
      supplierCodes.push(code);
      const s = await supplierAdmin.create(admin, {
        roleCode: 'HANGING_RAIL', group: 'HARDWARE', supplierName: `Furnizor de proba ${tag}`, supplierCode: code, nameRo: 'De verificat', unit: 'PIECE',
        listPrice: 11, currency: 'RON', attributes: { variants: [{ lengthMm: 500, price: 12 }] },
      });
      expect(s.status).toBe('ESTIMATED');
      const status = async (companyId: string) => (await resolver.resolve(companyId, 'v1')).items.find((i) => i.rowId === s.id)!.priceStatus;
      const selWhere = { companyId_supplierItemId: { companyId: f.companyId, supplierItemId: s.id } };
      await catalog.upsertSelection(owner, s.id, { priceOverride: 9 });
      expect(await status(f.companyId)).toBe('CONFIRMED');
      await catalog.upsertSelection(owner, s.id, { priceOverride: null });
      expect(await status(f.companyId)).toBe('ESTIMATED');
      const row = await prisma.companyCatalogSelection.findUniqueOrThrow({ where: selWhere });
      expect([row.priceStatus, row.priceSource, row.priceUpdatedAt]).toEqual(['ESTIMATED', null, null]);
      await catalog.upsertSelection(owner, s.id, { variantPriceOverrides: [{ lengthMm: 500, price: 13 }] });
      expect(await status(f.companyId)).toBe('ESTIMATED');
      await catalog.upsertSelection(owner, s.id, { currencyOverride: 'EUR' });
      expect(await status(f.companyId)).toBe('ESTIMATED');
      // selectie noua trimisa cu priceOverride null
      const f2 = await firm();
      await catalog.upsertSelection(ctx(f2, 'OWNER'), s.id, { priceOverride: null });
      expect(await status(f2.companyId)).toBe('ESTIMATED');
      // confirmarea explicita ramane drumul firmei
      await catalog.upsertSelection(owner, s.id, { confirmPrice: true });
      expect(await status(f.companyId)).toBe('CONFIRMED');
    });

    it('migration-rerun-duplicate-legacy-engine-id + mig-match-inactive: un id vechi sta pe un singur rand; articolul comun inactiv nu se potriveste', async () => {
      const admin = await user('ADMIN');
      const L = 'suport_polita';
      const name = `Furnizor de proba ${tag} flip`;
      const [code1, code2, code3] = ['FLIP1', 'FLIP2', 'FLIP3'].map((c) => `OR3-${tag}-${c}`);
      supplierCodes.push(code1, code2, code3);
      const data = exportWith((d) => {
        const leg = (d.materiale as { feronerie: { id: string; furnizor?: string; cod?: string }[] }).feronerie.find((x) => x.id === L)!;
        leg.furnizor = name;
        leg.cod = code1;
      });
      const leg = (data.materiale as { feronerie: { id: string; cod?: string }[] }).feronerie.find((x) => x.id === L)!;
      const shape = { roleCode: 'SHELF_SUPPORT', group: 'HARDWARE', supplierName: name, nameRo: 'Suport de proba', unit: 'PIECE', listPrice: 3, currency: 'RON' } as const;
      const s1 = await supplierAdmin.create(admin, { ...shape, supplierCode: code1 });
      const f = await firm();
      const rowsFor = async () => [
        await prisma.companyCatalogItem.count({ where: { companyId: f.companyId, legacyId: L } }),
        await prisma.companyCatalogSelection.count({ where: { companyId: f.companyId, legacyId: L } }),
      ];
      const first = await run(f.companyId, data, false);
      expect(first.legacy.matched).toContainEqual({ legacyId: L, supplierItemId: s1.id });
      expect(await rowsFor()).toEqual([0, 1]);

      // 1. selectie → articol propriu: adminul opreste articolul comun; nu se mai potriveste (motivul in notMatched)
      await supplierAdmin.update(admin, s1.id, { isActive: false });
      const dry = await run(f.companyId, data, true);
      expect(dry.legacy.notMatched).toContainEqual(expect.objectContaining({ legacyId: L, supplierItemId: s1.id, reasons: expect.arrayContaining(['articolul comun e inactiv']) }));
      expect(dry.divergences).toEqual(expect.arrayContaining([expect.stringMatching(new RegExp(`^articol ${L}: era selectia`))]));
      await expect(run(f.companyId, data, false)).rejects.toThrow(/erori/);
      expect(await rowsFor()).toEqual([0, 1]);
      const forced = await run(f.companyId, data, false, true);
      expect(forced.catalog.retired).toBe(1);
      expect(await rowsFor()).toEqual([1, 0]);
      const oldSel = await prisma.companyCatalogSelection.findUniqueOrThrow({ where: { companyId_supplierItemId: { companyId: f.companyId, supplierItemId: s1.id } } });
      expect([oldSel.legacyId, oldSel.isActive]).toEqual([null, false]);
      // ofertele raman egale la ban (articolul propriu e activ, ca in aplicatia veche), nu „asteptate”
      expect(forced.offers.every((o) => o.equalAtBan === true)).toBe(true);
      expect((await run(f.companyId, data, true)).divergences).toEqual([]);

      // 2. articol propriu → selectie: exportul are acum codul unui articol comun activ
      leg.cod = code2;
      const s2 = await supplierAdmin.create(admin, { ...shape, supplierCode: code2 });
      const dry2 = await run(f.companyId, data, true);
      expect(dry2.divergences).toEqual(expect.arrayContaining([expect.stringMatching(new RegExp(`^selectie ${L}: era articol propriu`))]));
      await expect(run(f.companyId, data, false)).rejects.toThrow(/erori/);
      expect(await rowsFor()).toEqual([1, 0]);
      await run(f.companyId, data, false, true);
      expect(await rowsFor()).toEqual([0, 1]);
      const own = await prisma.companyCatalogItem.findFirstOrThrow({ where: { companyId: f.companyId, supplierCode: code1 } });
      expect([own.legacyId, own.isActive, own.archivedAt !== null]).toEqual([null, false, true]);

      // 3. selectia trece pe alt articol comun: s2 isi schimba codul, s3 primeste cheia exportului
      await supplierAdmin.update(admin, s2.id, { supplierCode: code3 });
      const s3 = await supplierAdmin.create(admin, { ...shape, supplierCode: code2 });
      const dry3 = await run(f.companyId, data, true);
      expect(dry3.divergences).toEqual(expect.arrayContaining([`selectie ${L}: alt articol comun (${s2.id} → ${s3.id})`]));
      await expect(run(f.companyId, data, false)).rejects.toThrow(/erori/);
      await run(f.companyId, data, false, true);
      expect(await rowsFor()).toEqual([0, 1]);
      const now = await prisma.companyCatalogSelection.findMany({ where: { companyId: f.companyId, supplierItemId: { in: [s2.id, s3.id] } }, orderBy: { createdAt: 'asc' } });
      expect(now.map((x) => [x.supplierItemId, x.legacyId, x.isActive])).toEqual([[s2.id, null, false], [s3.id, L, true]]);
      expect((await run(f.companyId, data, true)).divergences).toEqual([]);
    });

    it('retire-orphans-unemitted-role-default (runda 3): implicitul pus de firma pe un rol nescris de migrare se muta pe randul nou cand randul lui se retrage', async () => {
      const admin = await user('ADMIN');
      const L = 'suport_polita';
      const name = `Furnizor de proba ${tag} orfan`;
      const code = `OR3-${tag}-ORF1`;
      supplierCodes.push(code);
      const data = exportWith((d) => {
        const leg = (d.materiale as { feronerie: { id: string; furnizor?: string; cod?: string }[] }).feronerie.find((x) => x.id === L)!;
        leg.furnizor = name;
        leg.cod = code;
      });
      const f = await firm();
      await run(f.companyId, data, false);
      const own = await prisma.companyCatalogItem.findFirstOrThrow({ where: { companyId: f.companyId, legacyId: L } });
      // firma pune articolul pe un rol de feronerie pe care migrarea nu-l scrie
      const emitted = (await prisma.companyRoleDefault.findMany({ where: { companyId: f.companyId } })).map((d) => d.roleCode);
      const role = (await prisma.catalogRole.findFirstOrThrow({ where: { companyId: null, isActive: true, group: 'HARDWARE', code: { notIn: emitted } }, orderBy: { code: 'asc' } })).code;
      await catalog.setRoleDefault(ctx(f, 'OWNER'), role, { companyItemId: own.id });
      const def = async () => prisma.companyRoleDefault.findUniqueOrThrow({ where: { companyId_roleCode: { companyId: f.companyId, roleCode: role } } });
      const roleEngineId = async () => (await resolver.resolve(f.companyId, 'v1')).resolved.roleDefaults[role];
      expect(await roleEngineId()).toBe(L);

      // 1. articol propriu → selectie (adminul adauga articolul comun): implicitul se muta pe selectie, in proba si la scriere
      const s1 = await supplierAdmin.create(admin, { roleCode: 'SHELF_SUPPORT', group: 'HARDWARE', supplierName: name, supplierCode: code, nameRo: 'Suport de proba', unit: 'PIECE', listPrice: 3, currency: 'RON' });
      const msg = `articol implicit pe ${role}: randul ${L} se retrage, implicitul se muta pe randul nou`;
      const dry = await run(f.companyId, data, true);
      expect(dry.divergences).toContain(msg);
      expect([(await def()).companyItemId, (await def()).supplierItemId]).toEqual([own.id, null]);
      const forced = await run(f.companyId, data, false, true);
      expect(forced.divergences).toEqual(dry.divergences);
      expect([(await def()).companyItemId, (await def()).supplierItemId]).toEqual([null, s1.id]);
      expect(await roleEngineId()).toBe(L);
      expect((await run(f.companyId, data, true)).divergences).toEqual([]);

      // 2. selectie → articol propriu (adminul opreste articolul comun): implicitul se muta pe articolul propriu nou
      await supplierAdmin.update(admin, s1.id, { isActive: false });
      expect((await run(f.companyId, data, true)).divergences).toContain(msg);
      await run(f.companyId, data, false, true);
      const own2 = await prisma.companyCatalogItem.findFirstOrThrow({ where: { companyId: f.companyId, legacyId: L } });
      expect(own2.id).not.toBe(own.id);
      expect([(await def()).companyItemId, (await def()).supplierItemId]).toEqual([own2.id, null]);
      expect(await roleEngineId()).toBe(L);
    });

    it('mig2-supplier-inactive-labelled-expected: un articol activ in export dar inactiv in catalogul citit din baza nu trece drept diferenta „asteptata”', async () => {
      const orig = CatalogResolverService.prototype.resolve;
      const spy = jest.spyOn(CatalogResolverService.prototype, 'resolve').mockImplementation(async function (this: CatalogResolverService, ...a: Parameters<typeof orig>) {
        const eng = await orig.apply(this, a);
        for (const it of eng.items) if (it.engineId === 'suport_polita') it.active = false;
        for (const x of ((eng.catalog as unknown as { feronerie?: { id: string; activ?: boolean }[] }).feronerie ?? [])) if (x.id === 'suport_polita') x.activ = false;
        return eng;
      });
      try {
        const f = await firm();
        const dry = await run(f.companyId, baza.data, true);
        const hit = dry.offers.filter((o) => o.equalAtBan === false);
        expect(hit.length).toBeGreaterThan(0);
        for (const o of hit) {
          expect([o.number, o.expected]).toEqual([o.number, false]);
          expect(o.differences.join(' ')).toMatch(/neasteptat: articole active in export, inactive in platforma: .*suport_polita/);
        }
        expect(dry.errors.join(' ')).toMatch(/diferente neasteptate/);
      } finally {
        spy.mockRestore();
      }
    });

    it('legacy-reimport-overwrites: articolul implicit sters sau schimbat de firma e o divergenta (refuz fara --overwrite, readus cu --overwrite)', async () => {
      const f = await firm();
      const where = { companyId_roleCode: { companyId: f.companyId, roleCode: 'HINGE' } };
      await run(f.companyId, baza.data, false);
      const hinge = await prisma.companyRoleDefault.findUniqueOrThrow({ where });
      // stergerea
      await prisma.companyRoleDefault.delete({ where });
      const dry = await run(f.companyId, baza.data, true);
      expect(dry.divergences).toEqual(expect.arrayContaining([expect.stringMatching(/^articol implicit pe HINGE \(lipseste/)]));
      await expect(run(f.companyId, baza.data, false)).rejects.toThrow(/erori/);
      expect(await prisma.companyRoleDefault.count({ where: { companyId: f.companyId, roleCode: 'HINGE' } })).toBe(0);
      await run(f.companyId, baza.data, false, true);
      expect(await prisma.companyRoleDefault.findUniqueOrThrow({ where })).toMatchObject({ supplierItemId: hinge.supplierItemId, companyItemId: hinge.companyItemId });
      // schimbarea pe alt articol al firmei
      const other = await prisma.companyCatalogItem.findFirstOrThrow({ where: { companyId: f.companyId, group: 'HARDWARE', NOT: { id: hinge.companyItemId ?? '' } } });
      await prisma.companyRoleDefault.update({ where, data: { companyItemId: other.id, supplierItemId: null } });
      const dry2 = await run(f.companyId, baza.data, true);
      expect(dry2.divergences).toContain('articol implicit pe HINGE');
      await expect(run(f.companyId, baza.data, false)).rejects.toThrow(/erori/);
      expect((await prisma.companyRoleDefault.findUniqueOrThrow({ where })).companyItemId).toBe(other.id);
      await run(f.companyId, baza.data, false, true);
      expect((await prisma.companyRoleDefault.findUniqueOrThrow({ where })).companyItemId).toBe(hinge.companyItemId);
      expect((await run(f.companyId, baza.data, true)).divergences).toEqual([]);
    });

    it('dry-run-holds-company-lock: cat ruleaza proba, firma poate crea un proiect (proba nu blocheaza randul firmei)', async () => {
      const { f } = await migratedFirm();
      const orig = CatalogResolverService.prototype.resolve;
      let release: () => void = () => undefined;
      const gate = new Promise<void>((r) => (release = r));
      let reached: () => void = () => undefined;
      const atGate = new Promise<void>((r) => (reached = r));
      let first = true;
      const spy = jest.spyOn(CatalogResolverService.prototype, 'resolve').mockImplementation(async function (this: CatalogResolverService, ...a: Parameters<typeof orig>) {
        // primul calcul din tranzactia probei asteapta la poarta
        if (first && a[2] !== undefined) {
          first = false;
          reached();
          await gate;
        }
        return orig.apply(this, a);
      });
      try {
        const dry = run(f.companyId, baza.data, true);
        await atGate;
        const created = await Promise.race([
          projects.create(ctx(f, 'OWNER'), f.users.OWNER, { title: 'In timpul probei' }).then(() => 'creat'),
          new Promise((r) => setTimeout(() => r('blocat'), 8_000)),
        ]);
        release();
        expect(created).toBe('creat');
        expect((await dry).errors).toEqual([]);
      } finally {
        release();
        spy.mockRestore();
      }
    });

    it('role-default-no-role-check: articolul implicit e unul pe care motorul il cauta pentru rol (grupa si lista); rol necunoscut → 400', async () => {
      const { f } = await migratedFirm();
      const owner = ctx(f, 'OWNER');
      const hw = await catalog.createItem(owner, { roleCode: 'OTHER_HARDWARE', group: 'HARDWARE', nameRo: 'Feronerie proprie', unit: 'PIECE', listPrice: 5, currency: 'RON' });
      const pal = await prisma.companyCatalogItem.findFirstOrThrow({ where: { companyId: f.companyId, roleCode: 'CARCASS_SHEET', archivedAt: null } });
      const pfl = await prisma.companyCatalogItem.findFirstOrThrow({ where: { companyId: f.companyId, roleCode: 'BACK_PANEL', archivedAt: null } });
      expect(await errOf(catalog.setRoleDefault(owner, 'GLASS_FRONT', { companyItemId: hw.id }))).toMatchObject({ status: 400, code: 'VALIDATION_ERROR', details: { reason: 'ROLE_GROUP_MISMATCH' } });
      expect(await errOf(catalog.setRoleDefault(owner, 'BACK_PANEL', { companyItemId: pal.id }))).toMatchObject({ status: 400, code: 'VALIDATION_ERROR', details: { reason: 'ROLE_LIST_MISMATCH' } });
      expect(await errOf(catalog.setRoleDefault(owner, 'NU_EXISTA', { companyItemId: hw.id }))).toMatchObject({ status: 400, code: 'VALIDATION_ERROR', details: { reason: 'UNKNOWN_ROLE' } });
      // cele valide trec
      await catalog.setRoleDefault(owner, 'HINGE', { companyItemId: hw.id });
      await catalog.setRoleDefault(owner, 'BACK_PANEL', { companyItemId: pfl.id });
      await catalog.setRoleDefault(owner, 'FRONT_MATERIAL', { companyItemId: pal.id });
      // implicitele scrise de migrare respecta aceeasi regula
      const roles = await roleGroups(prisma, f.companyId);
      const defs = await prisma.companyRoleDefault.findMany({ where: { companyId: f.companyId }, include: { companyItem: true, supplierItem: true } });
      expect(defs.length).toBeGreaterThan(5);
      const bad = defs.map((d) => [d.roleCode, roleDefaultProblem(d.roleCode, (d.companyItem ?? d.supplierItem)!, roles)?.message]).filter(([, m]) => m);
      expect(bad).toEqual([]);
    });

    it('role-default-invalidated-by-item-edit (runda 3): articolul implicit mutat pe alt rol / alta grupa dupa ce a devenit implicit se ignora, cu o avertizare la calcul', async () => {
      const { f, project } = await migratedFirm();
      const owner = ctx(f, 'OWNER');
      // runda 4 (role-default-warning-dropped-for-nonviewer-by-name): un nume cu cifre urmate de „Ron…” (filtrul de bani al
      // vederii fara costuri l-ar fi aruncat) — avertizarea trebuie sa ajunga si la angajat
      const glass = await catalog.createItem(owner, { roleCode: 'GLASS_FRONT', group: 'GLASS', nameRo: 'Sticla 6 Ronda', unit: 'M2', listPrice: 480, currency: 'RON' });
      await catalog.setRoleDefault(owner, 'GLASS_FRONT', { companyItemId: glass.id });
      const base = await resolver.resolve(f.companyId, 'v1');
      expect([base.glassItem?.rowId, base.resolved.rules.glassPriceSet, base.warnings]).toEqual([glass.id, 480, []]);
      // articolul devine feronerie la 5 lei (editare permisa: forma e valida); implicitul GLASS_FRONT ramane in baza
      await catalog.updateItem(owner, glass.id, { roleCode: 'OTHER_HARDWARE', group: 'HARDWARE', unit: 'PIECE', listPrice: 5 });
      expect(await prisma.companyRoleDefault.count({ where: { companyId: f.companyId, roleCode: 'GLASS_FRONT', companyItemId: glass.id } })).toBe(1);
      const after = await resolver.resolve(f.companyId, 'v1');
      expect(after.glassItem).toBeNull();
      expect(after.resolved.rules.glassPriceSet).not.toBe(5);
      expect(after.warnings).toHaveLength(1);
      expect(after.warnings[0]).toMatch(/GLASS_FRONT.*ROLE_GROUP_MISMATCH/);
      // avertizarea apare la calcul: la proprietar si in vederea fara costuri
      const own = (await projects.calculate(owner, project.id)) as unknown as { totals: { avertizari: string[] } };
      expect(own.totals.avertizari).toContain(after.warnings[0]);
      const sales = (await projects.calculate(ctx(f, 'EMPLOYEE_MANAGED'), project.id)) as unknown as { sales: { warnings: string[] } };
      expect(sales.sales.warnings).toContain(after.warnings[0]);
      // avertizarea nu are pretul articolului (nici cel vechi, nici cel nou)
      expect(after.warnings[0]).toContain('Sticla 6 Ronda');
      expect(after.warnings[0]).not.toMatch(/480|\b5 lei/);
    });

    it('recipe-cap-warning-amplification-oom (runda 5): o linie de reteta cu un rol pe care motorul nu il pune in pret → 400, la firma si la Admin', async () => {
      const f = await firm();
      const owner = ctx(f, 'OWNER');
      const code = `ROL${tag.replace(/[^a-z0-9]/gi, '').toUpperCase()}.r`;
      const line = (componentRole: string) => ({ componentRole, qty: 1, driver: 'CABINET', missingPolicy: 'WARN_EXCLUDE' });
      // runda 6 (unknown-role-check-accepts-cant-roles-never-priced): si rolurile de cant, care nu intra niciodata in pret prin retete
      for (const rol of ['ZZ_NOT_A_ROLE', 'CARCASS_SHEET', 'EDGE_BAND_THIN', 'EDGE_BAND_THICK']) {
        const body = { code, appliesTo: 'X', recipeSet: 'v2', lines: [line('HINGE'), line(rol)] };
        for (const call of [() => catalog.upsertRecipe(owner, body), () => supplierAdmin.upsertRecipe(body)]) {
          const e = await errOf(call());
          expect(e).toMatchObject({ status: 400, code: 'VALIDATION_ERROR', details: { field: 'lines.1.componentRole', reason: 'UNKNOWN_ROLE', allowed: expect.arrayContaining(['HINGE']) } });
          expect((e as unknown as { details: { allowed: string[] } }).details.allowed).not.toEqual(expect.arrayContaining(['EDGE_BAND_THIN']));
          expect((e as unknown as { details: { allowed: string[] } }).details.allowed).not.toContain('EDGE_BAND_THICK');
        }
      }
      expect(await prisma.quantityRecipe.count({ where: { code } })).toBe(0);
      // un rol cunoscut trece (doar la firma: Admin ar scrie un rand al platformei)
      await expect(catalog.upsertRecipe(owner, { code, appliesTo: 'X', recipeSet: 'v2', lines: [line('HINGE'), line('PLINTH_CORNER')] })).resolves.toMatchObject({ code });
    });

    it('admin-platform-recipes-push-firms-over-max-recipe-lines (runda 6): Admin nu poate lasa retetele platformei fara loc pentru retetele unei firme → 409', async () => {
      const prefix = `P6${tag.replace(/[^a-z0-9]/gi, '').toUpperCase()}`;
      const body = (code: string, n: number, isActive = true) =>
        ({ code, appliesTo: 'X', recipeSet: 'v2', isActive, lines: Array.from({ length: n }, () => ({ componentRole: 'HINGE', qty: 1, driver: 'CABINET', missingPolicy: 'WARN_EXCLUDE' })) });
      const platformLines = async () => {
        const rows = (await prisma.quantityRecipe.findMany({ where: { companyId: null } }))
          .map((r) => ({ ...r, companyId: null, lines: r.lines as unknown as RecipeRow['lines'] }) as RecipeRow);
        return Math.max(...(['v1', 'v2'] as const).map((set) => resolveRecipes(rows, set).reduce((s, r) => s + r.lines.length, 0)));
      };
      const loc = MAX_RECIPE_LINES - QUOTING_RECIPES_MAX * QUOTING_RECIPE_LINES_MAX;
      try {
        // umple platforma pana la limita exact: coduri de 50 de linii, apoi restul
        let i = 0;
        for (let rest = loc - (await platformLines()); rest > 0; rest -= Math.min(rest, QUOTING_RECIPE_LINES_MAX)) {
          await expect(supplierAdmin.upsertRecipe(body(`${prefix}_${i++}.r`, Math.min(rest, QUOTING_RECIPE_LINES_MAX)))).resolves.toMatchObject({ status: 'ACTIVE' });
        }
        expect(await platformLines()).toBe(loc);
        const n0 = await prisma.quantityRecipe.count({ where: { companyId: null } });
        expect(await errOf(supplierAdmin.upsertRecipe(body(`${prefix}_PESTE.r`, 1)))).toMatchObject({
          status: 409, code: 'PLAN_LIMIT_REACHED', details: { reason: 'PLATFORM_RECIPE_LINES', platformLines: loc + 1, limit: MAX_RECIPE_LINES },
        });
        expect(await prisma.quantityRecipe.count({ where: { companyId: null } })).toBe(n0);
        // rescrierea unui cod existent se numara o singura data; dezactivarea face loc
        const primul = (await prisma.quantityRecipe.findFirst({ where: { companyId: null, code: `${prefix}_0.r` } }))!;
        const n = (primul.lines as unknown[]).length;
        await expect(supplierAdmin.upsertRecipe(body(`${prefix}_0.r`, n))).resolves.toMatchObject({ status: 'ACTIVE' });
        await expect(supplierAdmin.upsertRecipe(body(`${prefix}_0.r`, n, false))).resolves.toMatchObject({ status: 'INACTIVE' });
        await expect(supplierAdmin.upsertRecipe(body(`${prefix}_PESTE.r`, 1))).resolves.toMatchObject({ status: 'ACTIVE' });
        // doua scrieri Admin simultane care, fiecare singura, ar incapea: blocarea platformei lasa sa treaca doar una.
        // Testul tine el blocarea, deci ambele trebuie sa astepte (fara blocare in serviciu ar trece amandoua cat o tine
        // testul — determinist, nu doar cand ordinea le suprapune din intamplare); la eliberare trece una, cealalta 409.
        const libere = loc - (await platformLines());
        const a = Math.ceil((libere + 1) / 2);
        const terminate: string[] = [];
        let scrieri!: Promise<PromiseSettledResult<unknown>[]>;
        await prisma.$transaction(async (t) => {
          await t.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'quoting_recipes:platform'}, 0))::text`;
          scrieri = Promise.allSettled(['X', 'Y'].map((k) => supplierAdmin.upsertRecipe(body(`${prefix}_${k}.r`, a)).finally(() => terminate.push(k))));
          await new Promise((res) => setTimeout(res, 750));
          expect(terminate).toEqual([]);
        }, { timeout: 10_000 });
        const r = await scrieri;
        expect(r.map((x) => x.status).sort()).toEqual(['fulfilled', 'rejected']);
        const respins = r.find((x): x is PromiseRejectedResult => x.status === 'rejected')!;
        expect(await errOf(Promise.reject(respins.reason))).toMatchObject({ status: 409, code: 'PLAN_LIMIT_REACHED', details: { reason: 'PLATFORM_RECIPE_LINES' } });
        expect(await platformLines()).toBeLessThanOrEqual(loc);
      } finally {
        await prisma.quantityRecipe.deleteMany({ where: { companyId: null, code: { startsWith: prefix } } });
      }
    });

    it('rename-currency-edit-vs-migration-rerun-deadlock (runda 5): rularea blocheaza intai articolele comune pe care le scrie, apoi selectiile (ordinea Admin / CSV)', async () => {
      const admin = await user('ADMIN');
      const L = 'suport_polita';
      const name = `Furnizor de proba ${tag} ordine`;
      const code = `OR3-${tag}-ORD`;
      supplierCodes.push(code);
      const data = exportWith((d) => {
        const leg = (d.materiale as { feronerie: { id: string; furnizor?: string; cod?: string }[] }).feronerie.find((x) => x.id === L)!;
        leg.furnizor = name;
        leg.cod = code;
      });
      const s = await supplierAdmin.create(admin, { roleCode: 'SHELF_SUPPORT', group: 'HARDWARE', supplierName: name, supplierCode: code, nameRo: 'Suport ordine', unit: 'PIECE', listPrice: 3, currency: 'RON' });
      const f = await firm();
      const first = await run(f.companyId, data, false);
      expect(first.legacy.matched).toContainEqual({ legacyId: L, supplierItemId: s.id });
      const selWhere = { companyId_supplierItemId: { companyId: f.companyId, supplierItemId: s.id } };
      expect(await prisma.companyRoleDefault.count({ where: { companyId: f.companyId, roleCode: 'SHELF_SUPPORT', supplierItemId: s.id } })).toBe(1);
      // firma isi schimba pretul (selectia diverge) si sterge implicitul pe SHELF_SUPPORT: re-rularea le scrie pe amandoua
      await prisma.companyCatalogSelection.update({ where: selWhere, data: { priceOverride: 99 } });
      await prisma.companyRoleDefault.deleteMany({ where: { companyId: f.companyId, roleCode: 'SHELF_SUPPORT' } });

      // ca editarea din Admin cu furnizor / cod: articolul comun blocat FOR UPDATE, inainte de rulare, tinut deschis
      let release!: () => void;
      const gate = new Promise<void>((r) => (release = r));
      let held!: (pid: number) => void;
      const heldP = new Promise<number>((r) => (held = r));
      const adminTx = prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT "id" FROM "supplier_catalog_items" WHERE "id" = ${s.id} FOR UPDATE`;
          const [{ pid }] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
          held(pid);
          await gate;
        },
        { timeout: 30_000 },
      );
      const adminPid = await heldP;
      const rerun = run(f.companyId, data, true).catch((e: unknown) => e);
      let blocked = false;
      let selectionFree: unknown;
      try {
        // pana cand rularea chiar asteapta dupa tranzactia „Admin” (nu un timp fix)
        for (let i = 0; i < 300 && !blocked; i++) {
          const [{ n }] = await prisma.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_stat_activity WHERE ${adminPid}::int = ANY(pg_blocking_pids(pid))`;
          blocked = n > 0;
          if (!blocked) await pause(50);
        }
        // rularea asteapta la articol, inainte sa scrie selectia: Admin isi poate lua selectia (fara blocaj reciproc)
        selectionFree = await prisma.$queryRaw`SELECT "id" FROM "company_catalog_selections" WHERE "company_id" = ${f.companyId} AND "supplier_item_id" = ${s.id} FOR UPDATE NOWAIT`.catch((e: unknown) => e);
      } finally {
        release();
        await adminTx;
      }
      expect(blocked).toBe(true);
      expect(selectionFree).toHaveLength(1);
      const dry = await rerun;
      expect(dry).not.toBeInstanceOf(Error);
      expect((dry as Awaited<ReturnType<typeof run>>).divergences).toEqual(
        expect.arrayContaining([expect.stringMatching(new RegExp(`^selectie ${L}:`)), expect.stringMatching(/^articol implicit pe SHELF_SUPPORT/)]),
      );
      // proba nu a scris nimic
      expect(Number((await prisma.companyCatalogSelection.findUniqueOrThrow({ where: selWhere })).priceOverride)).toBe(99);
      expect(await prisma.companyRoleDefault.count({ where: { companyId: f.companyId, roleCode: 'SHELF_SUPPORT' } })).toBe(0);
    });
  });
  /* ------------------------------ OR-4 2c: paginile catalogului, regulilor si sabloanelor ------------------------------ */
  describe('OR-4 2c — paginile', () => {
    const cab = (id: string, extra: Record<string, unknown> = {}) => ({ id, tip: 'buc_jos', latime: 600, inaltime: 720, adancime: 560, ...extra });

    it('sabloanele: le scriu doar OWNER / MANAGER (garda); salvarea curata materialele, camera si listele straine', async () => {
      const allowed = (r: CompanyMemberRole) => can(r, QUOTING_ROUTES.createTemplate.permission) && can(r, QUOTING_ROUTES.updateTemplate.permission) && can(r, QUOTING_ROUTES.archiveTemplate.permission);
      expect((['OWNER', 'MANAGER', 'EMPLOYEE_TRUSTED', 'EMPLOYEE_MANAGED'] as const).map(allowed)).toEqual([true, true, false, false]);
      expect(can('EMPLOYEE_MANAGED', QUOTING_ROUTES.templates.permission)).toBe(true);
      const f = await firm();
      const { id } = await catalog.createTemplate(ctx(f, 'OWNER'), f.users.OWNER, {
        name: 'Bucatarie de proba',
        roomType: 'bucatarie',
        roomOptions: { cornisa: true, cornisaMembri: ['k1', 'din-alta-camera'], origine: { sursa: 'sablon' } },
        cabinets: [cab('k1', { palId: 'p', palFrontId: 'f', blatId: 'b', cameraId: 'r9', frontMaterials: { DOOR: 'm' }, fronts: [{ h: 200, materialId: 'm' }] })],
      });
      const row = await prisma.quotingTemplate.findUniqueOrThrow({ where: { id } });
      expect(row.roomOptions).toEqual({ cornisa: true, cornisaMembri: ['k1'] });
      expect(row.cabinets).toEqual([{ ...cab('k1'), fronts: [{ h: 200 }] }]);
      // editarea: numele, tipul camerei, optiunile; apoi corpurile (lista cornisei se taie la corpurile ramase)
      await catalog.updateTemplate(ctx(f, 'MANAGER'), id, { name: 'Redenumit', roomType: 'living', roomOptions: { cornisa: false, bandouLed: true, cornisaMembri: ['k1'] } });
      await catalog.updateTemplate(ctx(f, 'MANAGER'), id, { cabinets: [cab('k2', { palId: 'x' })] });
      const edited = await prisma.quotingTemplate.findUniqueOrThrow({ where: { id } });
      expect([edited.name, edited.roomType, edited.roomOptions, edited.cabinets]).toEqual(['Redenumit', 'living', { cornisa: false, bandouLed: true, cornisaMembri: [] }, [cab('k2')]]);
      await expect(catalog.updateTemplate(ctx(f, 'OWNER'), id, {})).rejects.toMatchObject({ status: 400 });
      await expect(catalog.updateTemplate(ctx(f, 'OWNER'), id, { cabinets: [] })).rejects.toMatchObject({ status: 400 });
      // alta firma nu-l vede si nu-l schimba
      const g = await firm();
      await expect(catalog.updateTemplate(ctx(g, 'OWNER'), id, { name: 'Furat' })).rejects.toMatchObject({ status: 404 });
      await catalog.archiveTemplate(ctx(f, 'OWNER'), id);
      await expect(catalog.updateTemplate(ctx(f, 'OWNER'), id, { name: 'Dupa stergere' })).rejects.toMatchObject({ status: 404 });
      expect(await catalog.templates(ctx(f, 'EMPLOYEE_MANAGED'))).toEqual([]);
    });

    it('catalogul firmei: proprietarul vede pretul de lista si pretul firmei; angajatul fara costuri niciun pret', async () => {
      const f = await firm(false);
      const admin = await user('ADMIN');
      const code = `OR4C-${tag}-${randomUUID().slice(0, 6)}`;
      supplierCodes.push(code);
      const s = await supplierAdmin.create(admin, { roleCode: 'HINGE', group: 'HARDWARE', supplierName: `Furnizor de proba ${tag}`, supplierCode: code, nameRo: 'Balama de proba', unit: 'PIECE', listPrice: 12.3456, currency: 'RON' });
      const own = await catalog.createItem(ctx(f, 'OWNER'), { roleCode: 'OTHER_HARDWARE', group: 'HARDWARE', nameRo: 'Arhivat', unit: 'PIECE', listPrice: 1, currency: 'RON' });
      await catalog.archiveItem(ctx(f, 'OWNER'), own.id);
      // cautarea in catalogul comun spune daca e bifat
      const before = await catalog.searchSupplier({ search: code }, ctx(f, 'OWNER'));
      expect(before.items.map((i) => [i.id, i.selected])).toEqual([[s.id, false]]);
      await catalog.upsertSelection(ctx(f, 'OWNER'), s.id, { priceOverride: 15.5 });
      await catalog.setRoleDefault(ctx(f, 'OWNER'), 'HINGE', { supplierItemId: s.id });
      expect((await catalog.searchSupplier({ search: code }, ctx(f, 'OWNER'))).items.map((i) => [i.selected, i.selectedActive])).toEqual([[true, true]]);

      const owner = await catalog.catalogOverview(ctx(f, 'OWNER'));
      const item = owner.items.find((i) => i.rowId === s.id) as Record<string, unknown>;
      expect(item).toMatchObject({ price: 15.5, listPrice: 12.3456, listCurrency: 'RON', ownPrice: 15.5, ownCurrency: 'RON', priceStatus: 'CONFIRMED', stale: false });
      expect(owner.items.some((i) => i.name === 'Arhivat')).toBe(false);
      expect(owner.roleDefaults).toEqual([{ roleCode: 'HINGE', supplierItemId: s.id, companyItemId: null }]);
      expect(owner.roles.find((r) => r.code === 'HINGE')).toMatchObject({ group: 'HARDWARE', own: false });
      expect(owner.stalePriceDays).toBe(90);

      const managed = await catalog.catalogOverview(ctx(f, 'EMPLOYEE_MANAGED'));
      expect(managed.viewCosts).toBe(false);
      const body = JSON.stringify(managed);
      expect(body).not.toMatch(/12\.3456|15\.5|"listPrice"|"ownPrice"|"price"/);
      expect(managed.items.find((i) => i.rowId === s.id)).toMatchObject({ name: 'Balama de proba', priceStatus: 'CONFIRMED' });
    });

    it('pretul vechi (peste pragul firmei) se vede pe articol', async () => {
      const f = await firm();
      const admin = await user('ADMIN');
      const code = `OR4C-${tag}-${randomUUID().slice(0, 6)}`;
      supplierCodes.push(code);
      const s = await supplierAdmin.create(admin, { roleCode: 'HINGE', group: 'HARDWARE', supplierName: `Furnizor de proba ${tag}`, supplierCode: code, nameRo: 'Veche', unit: 'PIECE', listPrice: 5, currency: 'RON' });
      await catalog.upsertSelection(ctx(f, 'OWNER'), s.id, { isActive: true });
      const old = new Date(Date.now() - 120 * 86_400_000);
      await prisma.supplierCatalogItem.update({ where: { id: s.id }, data: { priceUpdatedAt: old, priceCheckedAt: old } });
      const it = (await catalog.catalogOverview(ctx(f, 'OWNER'))).items.find((i) => i.rowId === s.id);
      expect(it?.stale).toBe(true);
    });

    it('proiectul nou primeste montajul, transportul si discountul implicite ale firmei; pretul le include', async () => {
      const { f, project: src } = await migratedFirm();
      await catalog.updateRules(ctx(f, 'OWNER'), f.users.OWNER, {
        simple: { ...(await catalog.rules(ctx(f, 'OWNER'))).sections.simple, defaultDiscount: { tip: 'procent', value: 10 } },
        installationTransport: { install: { method: 'PER_CABINET', perCabinet: 100 }, transport: 250, transportPerKm: 0 },
      });
      const draft = { ...(src.draft as Record<string, unknown>), extra: [], ajustari: {} };
      const p = await projects.create(ctx(f, 'EMPLOYEE_MANAGED'), f.users.EMPLOYEE_MANAGED, { title: 'Cu implicite', draft });
      const stored = await prisma.quotingProject.findUniqueOrThrow({ where: { id: p.id } });
      expect((stored.draft as { ajustari: unknown }).ajustari).toEqual({ montaj: { method: 'PER_CABINET', perCabinet: 100 }, montajActiv: false, transport: 250, discountTip: 'procent', discountVal: 10 });
      const t = (await projects.calculate(ctx(f, 'OWNER'), p.id, {})) as unknown as { totals: { produse: number; discount: number; montaj: number; transport: number; final: number } };
      expect(t.totals.discount).toBeCloseTo(t.totals.produse * 0.1, 0);
      expect(t.totals.montaj).toBeGreaterThan(0);
      expect(t.totals.transport).toBeCloseTo(250, 2);
      // acelasi pret ca un proiect cu aceleasi ajustari scrise de mana
      const same = await projects.create(ctx(f, 'OWNER'), f.users.OWNER, { title: 'De mana', draft: { ...draft, ajustari: { montaj: { method: 'PER_CABINET', perCabinet: 100 }, montajActiv: false, transport: 250, discountTip: 'procent', discountVal: 10 } } as never });
      expect(((await projects.calculate(ctx(f, 'OWNER'), same.id, {})) as unknown as { totals: { final: number } }).totals.final).toBeCloseTo(t.totals.final, 2);
      // un proiect existent nu se schimba cand regulile se schimba
      await catalog.updateRules(ctx(f, 'OWNER'), f.users.OWNER, { simple: { ...(await catalog.rules(ctx(f, 'OWNER'))).sections.simple, defaultDiscount: null } });
      expect(((await prisma.quotingProject.findUniqueOrThrow({ where: { id: p.id } })).draft as { ajustari: { discountVal: number } }).ajustari.discountVal).toBe(10);
    });

    it('un procent schimbat in reguli schimba pretul proiectului deschis la urmatorul calcul (si amprenta catalogului)', async () => {
      const { f, project: p } = await migratedFirm();
      const a = (await projects.calculate(ctx(f, 'OWNER'), p.id, {})) as unknown as { totals: { produse: number } };
      const sim = (await catalog.rules(ctx(f, 'OWNER'))).sections.simple;
      await catalog.updateRules(ctx(f, 'OWNER'), f.users.OWNER, { simple: { ...sim, markup: { ...sim.markup!, materials: (sim.markup?.materials ?? 0) + 0.5 } } });
      const b = (await projects.calculate(ctx(f, 'OWNER'), p.id, {})) as unknown as { totals: { produse: number } };
      expect(b.totals.produse).toBeGreaterThan(a.totals.produse);
    });
  });
});
