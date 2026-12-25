import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { priceSnapshot, production, resolveCatalog, sampleKitchenL, type EngineCatalog } from '@marketplace/pricing';
import type { DraftJob } from '@marketplace/pricing/dist/compute/draft-compute';
import { ERROR_CODES, type QuotingDraft } from '@marketplace/shared';
import { BadRequestException, NotFoundException, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import type { CompanyContext } from '../../../common/company-context/company-context';
import { AllExceptionsFilter } from '../../../common/filters/all-exceptions.filter';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import { costKeys } from '../../../test/cost-sweep';
import { inlineEngineService } from '../../../test/engine-inline';
import { AuditService } from '../../audit/audit.service';
import { EntitlementsService } from '../../entitlements/entitlements.service';
import { CatalogResolverService } from '../catalog-resolver.service';
import { QuotingEngineService } from '../engine/quoting-engine.service';
import { QuotingProjectsService } from '../quoting-projects.service';
import { bucharestToday } from '../quoting.helpers';
import { QuotingProductionController } from './quoting-production.controller';
import { QuotingProductionService } from './quoting-production.service';

/* docs/23 — productia unui proiect, fara baza de date: ciorna calculata e exact cea de la /calculate, regulile vin din locul
   potrivit (versiune → firma → implicite), iar raspunsul e acelasi pentru toti membrii si nu depinde de niciun pret. */
// un test face cateva calcule intregi: pe serverul de CI, cu masurarea acoperirii, trec de cele 5 s implicite
jest.setTimeout(60_000);
type Rec = Record<string, unknown>;
type Catalog = Record<string, Rec[]> & { setari: Rec };
const readCatalog = (): Catalog => JSON.parse(readFileSync(join(__dirname, '../../../../../../packages/pricing/test/fixtures/catalog.snapshot.json'), 'utf8')) as Catalog;
const engineOf = (catalog: Catalog): EngineCatalog => ({ catalog, items: [], resolved: resolveCatalog(catalog as never, { recipeSet: 'v2' }), warnings: [] }) as unknown as EngineCatalog;
/** acelasi catalog, cu fiecare pret, tarif si adaos schimbat (valori canar, usor de gasit intr-un raspuns) */
const CANARIES = ['987.6543', '987.65', '456.7891', '456.79'];
function repriced(catalog: Catalog): Catalog {
  const PRICE = /^(pret.*|adaos(Materiale|Feronerie|Manopera)?|manoperaOra|tva|cursEur|montajProcent)$/;
  const walk = (x: unknown): unknown => {
    if (Array.isArray(x)) return x.map(walk);
    if (!x || typeof x !== 'object') return x;
    return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, PRICE.test(k) && typeof v === 'number' ? (k.startsWith('pret') ? 987.6543 : 456.7891) : walk(v)]));
  };
  return walk(catalog) as Catalog;
}

const COMPANY = 'firma-1';
const kitchen = (extra: Rec = {}): QuotingDraft => ({ ...sampleKitchenL(), extra: [{ nume: 'Linie extra', cant: 2, pret: 987.6543 }], ajustari: { discountVal: 5 }, ...extra }) as unknown as QuotingDraft;
/** ciorna cu un corp de baza de alta latime, ca sa se vada in raspuns care ciorna s-a calculat */
const MARKED = kitchen().corpuri.find((c) => c.tip === 'buc_baza')!.id;
const widened = (d: QuotingDraft, latime: number): QuotingDraft => ({ ...d, corpuri: d.corpuri.map((c) => (c.id === MARKED ? { ...c, latime } : c)) }) as QuotingDraft;
const widthOf = (r: { model: { cabinets: { id: string; W: number }[] } }) => r.model.cabinets.find((c) => c.id === MARKED)?.W;

function harness(o: { companyRules?: unknown; catalog?: Catalog; stored?: QuotingDraft; id?: string } = {}) {
  const row = { rules: o.companyRules === undefined ? null : { production: o.companyRules } };
  const eng = engineOf(o.catalog ?? readCatalog());
  const project = {
    id: o.id ?? 'p1', companyId: COMPANY, number: 'OF-2026-0001', title: 'Bucătărie de probă', recipeSet: 'v2', status: 'DRAFT', deletedAt: null,
    draft: o.stored ?? kitchen(), draftRevision: 3, createdAt: new Date('2026-12-20T08:00:00Z'), updatedAt: new Date('2026-12-20T08:00:00Z'),
  };
  const versions = new Map<number, Rec>();
  const tables = {
    quotingProject: {
      findFirst: jest.fn(async ({ where }: { where: Rec }) => (where.id === project.id && where.companyId === COMPANY && where.deletedAt === null ? project : null)),
      // salvarea ciornei: doar peste revizia asteptata; ciorna trece prin JSON, ca in coloana
      updateMany: jest.fn(async ({ where, data }: { where: Rec; data: { draft?: unknown } }) => {
        if (where.draftRevision !== project.draftRevision) return { count: 0 };
        project.draftRevision++;
        if (data.draft) project.draft = JSON.parse(JSON.stringify(data.draft)) as QuotingDraft;
        return { count: 1 };
      }),
    },
    quotingProjectVersion: {
      findUnique: jest.fn(async ({ where }: { where: { projectId_versionNo: { projectId: string; versionNo: number } } }) =>
        where.projectId_versionNo.projectId === project.id ? (versions.get(where.projectId_versionNo.versionNo) ?? null) : null),
      aggregate: jest.fn(async () => ({ _max: { versionNo: versions.size ? Math.max(...versions.keys()) : null } })),
      // ce s-ar scrie in coloanele JSON (fara referinte catre obiectele din memorie)
      create: jest.fn(async ({ data }: { data: Rec }) => {
        const saved = { ...data, ...(JSON.parse(JSON.stringify({ data: data.data, priceSnapshot: data.priceSnapshot, result: data.result })) as Rec), id: `v${data.versionNo}`, createdAt: new Date() };
        versions.set(data.versionNo as number, saved);
        return saved;
      }),
    },
  };
  // tranzactia are aceleasi tabele, dar e alt client: citirile de sub blocare trebuie sa treaca prin el
  const tx = { ...tables, $queryRaw: jest.fn(async () => [{ id: project.id }]) };
  const prisma = { ...tables, $transaction: jest.fn(async (fn: (t: unknown) => Promise<unknown>) => fn(tx)) };
  const resolver = {
    resolve: jest.fn(async (_companyId: string, _set: string, _db?: unknown) => eng),
    rulesRow: jest.fn(async (_companyId: string, _db?: unknown) => row.rules),
  };
  const { engine, jobs } = inlineEngineService();
  const projects = new QuotingProjectsService(prisma as never, resolver as never, engine);
  const service = new QuotingProductionService(projects, resolver as never, engine);
  /** o versiune deja in baza (fotografia ei poate fi una veche, fara sectiunea de productie) */
  const storeVersion = (versionNo: number, snapshot: Rec = {}, v: Rec = {}) =>
    versions.set(versionNo, { id: `v${versionNo}`, projectId: project.id, versionNo, data: project.draft, priceSnapshot: { ...priceSnapshot(eng), ...snapshot }, createdAt: new Date('2026-07-22T10:00:00Z'), ...v });
  return { service, projects, engine, jobs, resolver, prisma, tx, versions, row, project, eng, storeVersion };
}
const ctx = (memberRole: CompanyContext['memberRole'] = 'OWNER', more: Partial<CompanyContext> = {}) =>
  ({ companyId: COMPANY, memberRole, status: 'APPROVED', quotingAccess: 'FULL', ...more }) as CompanyContext;
type ProductionJob = Extract<DraftJob, { kind: 'production' }>;
const lastJob = (jobs: DraftJob[]) => jobs[jobs.length - 1] as ProductionJob;

describe('QuotingProductionService — ciorna (docs/23)', () => {
  it('ciorna trimisa, nesalvata: raspunsul are modelul, planul, regulile, numarul si titlul proiectului; nu scrie nimic', async () => {
    const h = harness();
    const out = await h.service.draft(ctx(), 'p1', { draft: widened(kitchen(), 912) });
    expect(out).toMatchObject({ source: 'DRAFT', versionNo: null, rulesSource: 'DEFAULT', projectNumber: 'OF-2026-0001', projectTitle: 'Bucătărie de probă' });
    expect(out).not.toHaveProperty('usedSavedDraft');
    expect(Object.keys(out).sort()).toEqual(['fingerprint', 'model', 'plan', 'projectNumber', 'projectTitle', 'rules', 'rulesSource', 'source', 'versionNo']);
    expect(widthOf(out)).toBe(912);
    expect(out.model.cabinets.length).toBe(kitchen().corpuri.length);
    expect(out.model.parts.some((p) => p.ops.some((op) => op.kind === 'HOLE'))).toBe(true);
    expect(out.fingerprint).toMatch(/\S/);
    expect(lastJob(h.jobs)).toMatchObject({ kind: 'production', today: bucharestToday(), rules: {} });
  });

  it('fara `draft` in corp se calculeaza ciorna salvata', async () => {
    const h = harness({ stored: widened(kitchen(), 934) });
    for (const body of [undefined, {}, { altceva: 1 }]) expect(widthOf(await h.service.draft(ctx(), 'p1', body))).toBe(934);
  });

  it('in doar citire ciorna trimisa se ignora si raspunsul o spune (usedSavedDraft), ca la /calculate', async () => {
    const h = harness({ stored: widened(kitchen(), 934) });
    const readOnly = ctx('OWNER', { quotingAccess: 'READ_ONLY' });
    const out = await h.service.draft(readOnly, 'p1', { draft: widened(kitchen(), 912) });
    expect([widthOf(out), out.usedSavedDraft]).toEqual([934, true]);
    expect(await h.service.draft(readOnly, 'p1', {})).not.toHaveProperty('usedSavedDraft');
  });

  it('acelasi membru, aceeasi ciorna: motorul primeste exact ciorna de la /calculate, in fiecare combinatie', async () => {
    const h = harness({ stored: kitchen({ ajustari: { montaj: { method: 'HOURS', people: 2, hours: 6 }, montajActiv: false } }) });
    const hidden = { ...widened(kitchen(), 912), extra: [{ nume: 'Linie extra', cant: 9 }], ajustari: { montaj: { method: 'HOURS' }, montajActiv: false } };
    const byCosts = { managedSeeQuotingCosts: true } as CompanyContext['permissionSettings'];
    const cases: [string, CompanyContext, unknown][] = [
      ['proprietar', ctx(), { draft: widened(kitchen(), 912) }],
      ['proprietar, fara ciorna', ctx(), {}],
      ['angajat fara costuri', ctx('EMPLOYEE_MANAGED'), { draft: hidden }],
      ['angajat care vede costurile prin setare, cu ciorna ascunsa', ctx('EMPLOYEE_MANAGED', { permissionSettings: byCosts }), { draft: hidden }],
      ['doar citire', ctx('OWNER', { quotingAccess: 'READ_ONLY' }), { draft: widened(kitchen(), 912) }],
    ];
    for (const [name, who, body] of cases) {
      const priced = await h.projects.calculate(who, 'p1', body);
      const calcJob = h.jobs[h.jobs.length - 1];
      const made = await h.service.draft(who, 'p1', body);
      const job = lastJob(h.jobs);
      expect([name, calcJob.kind, job.kind]).toEqual([name, 'price', 'production']);
      expect([name, job.draft]).toEqual([name, calcJob.draft]);
      expect([name, job.today]).toEqual([name, calcJob.today]);
      expect([name, Boolean(made.usedSavedDraft)]).toEqual([name, Boolean((priced as Rec).usedSavedDraft)]);
    }
  });

  it('alegerile de gaurire ale unui corp trec neschimbate prin ciorna trimisa, salvare si inghetare, si pentru angajatul fara costuri', async () => {
    // corpul cu o singura usa: balamalele stau implicit in stanga, iar omul le muta in dreapta
    const DOOR = 'k-b3';
    const choice = { hinges: ['RIGHT'] };
    const chosen = (extra: Rec = {}) => { const d = kitchen(extra); return { ...d, corpuri: d.corpuri.map((c) => (c.id === DOOR ? { ...c, production: choice } : c)) } as QuotingDraft; };
    const inJob = (jobs: DraftJob[]) => (lastJob(jobs).draft.corpuri as unknown as Rec[]).find((c) => c.id === DOOR)?.production;
    const doorHinges = (r: { model: { parts: { cabinetId: string; hinge?: unknown }[] } }) => r.model.parts.filter((p) => p.cabinetId === DOOR && p.hinge).map((p) => p.hinge);
    const employee = ctx('EMPLOYEE_MANAGED');
    // ciorna asa cum o are angajatul: liniile extra fara pret (serverul le ia pe cele salvate)
    const hidden = { extra: [{ nume: 'Linie extra', cant: 2 }] };
    const h = harness();
    const plain = await h.service.draft(employee, 'p1', { draft: kitchen(hidden) });
    expect([inJob(h.jobs), doorHinges(plain)]).toEqual([undefined, ['LEFT']]);
    const sent = await h.service.draft(employee, 'p1', { draft: chosen(hidden) });
    expect([inJob(h.jobs), doorHinges(sent)]).toEqual([choice, ['RIGHT']]);
    expect(sent.fingerprint).not.toBe(plain.fingerprint);
    // versiunea 1 fara alegere; angajatul salveaza alegerea, apoi se ingheata versiunea 2
    await h.projects.freeze(ctx(), 'u1', 'p1');
    await h.projects.update(employee, 'p1', '"3"', { draft: chosen(hidden) });
    await h.projects.freeze(ctx(), 'u1', 'p1');
    const [first, second] = [await h.service.version(employee, 'p1', 1), await h.service.version(employee, 'p1', 2)];
    expect([inJob(h.jobs), doorHinges(first), doorHinges(second)]).toEqual([choice, ['LEFT'], ['RIGHT']]);
    expect(second.fingerprint).not.toBe(first.fingerprint);
  });

  it('ciorna stricata → 400 VALIDATION_ERROR; proiectul altei firme → 404', async () => {
    const h = harness();
    const bad = await h.service.draft(ctx(), 'p1', { draft: { corpuri: 'x' } }).catch((e: unknown) => e);
    expect(bad).toBeInstanceOf(BadRequestException);
    expect((bad as BadRequestException).getResponse()).toMatchObject({ code: ERROR_CODES.VALIDATION_ERROR });
    // doua camere cu acelasi id: le refuza motorul, cu acelasi 400
    const twice = kitchen();
    const dup = await h.service.draft(ctx(), 'p1', { draft: { ...twice, camere: [...twice.camere, twice.camere[0]] } }).catch((e: unknown) => e);
    expect((dup as BadRequestException).getResponse()).toMatchObject({ code: ERROR_CODES.VALIDATION_ERROR });
    const foreign = await h.service.draft(ctx('OWNER', { companyId: 'firma-2' }), 'p1', {}).catch((e: unknown) => e);
    expect(foreign).toBeInstanceOf(NotFoundException);
    expect((foreign as NotFoundException).getResponse()).toMatchObject({ code: ERROR_CODES.QUOTING_PROJECT_NOT_FOUND });
  });

  it('regulile firmei ajung in motor si schimba gaurile; rulesSource spune de unde vin', async () => {
    const base = await harness().service.draft(ctx(), 'p1');
    const h = harness({ companyRules: { joinery: { frontMm: 60 } } });
    const own = await h.service.draft(ctx(), 'p1');
    expect([base.rulesSource, own.rulesSource]).toEqual(['DEFAULT', 'COMPANY']);
    expect([base.rules.joinery.frontMm, own.rules.joinery.frontMm]).toEqual([37, 60]);
    expect(own.fingerprint).not.toBe(base.fingerprint);
    expect(JSON.stringify(own.model.parts)).not.toBe(JSON.stringify(base.model.parts));
    // un rand al firmei fara nicio regula schimbata inseamna tot valorile implicite
    const empty = await harness({ companyRules: { joinery: {} } }).service.draft(ctx(), 'p1');
    expect([empty.rulesSource, empty.fingerprint]).toEqual(['DEFAULT', base.fingerprint]);
  });
});

describe('QuotingProductionService — fara preturi (docs/23, D-OR-26)', () => {
  it('angajatul fara costuri primeste exact raspunsul proprietarului: nicio cheie de cost, nicio valoare de pret', async () => {
    const h = harness({ catalog: repriced(readCatalog()) });
    h.storeVersion(1, { production: {} });
    const employee = ctx('EMPLOYEE_MANAGED');
    for (const read of [(who: CompanyContext) => h.service.draft(who, 'p1'), (who: CompanyContext) => h.service.version(who, 'p1', 1)]) {
      const text = JSON.stringify(await read(employee));
      expect(text).toBe(JSON.stringify(await read(ctx())));
      expect(costKeys(JSON.parse(text))).toEqual([]);
      for (const c of CANARIES) expect([c, text.includes(c)]).toEqual([c, false]);
    }
    // control: aceeasi cautare gaseste preturile in calculul proprietarului
    const priced = JSON.stringify(await h.projects.calculate(ctx(), 'p1'));
    expect(costKeys(JSON.parse(priced)).length).toBeGreaterThan(5);
    expect(priced).toContain('987.6543');
  });

  it('raspunsul nu depinde de niciun pret: acelasi proiect, cu toate preturile si adaosurile schimbate, e identic', async () => {
    const [a, b] = await Promise.all([harness(), harness({ catalog: repriced(readCatalog()) })].map((h) => h.service.draft(ctx(), 'p1')));
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  });

  it('cautarea insasi: `mat` trece doar ca fel de placa, nu ca suma sau obiect de costuri', () => {
    expect(costKeys({ parts: [{ mat: 'corp' }, { mat: 'sticla' }] })).toEqual([]);
    expect(costKeys({ parts: [{ mat: 12.5 }, { mat: { pret: 1 } }, { mat: 'altceva' }] })).toEqual(['$.parts[0].mat', '$.parts[1].mat', '$.parts[1].mat.pret', '$.parts[2].mat']);
  });
});

describe('QuotingProductionService — versiunea inghetata (docs/23)', () => {
  it('datele, catalogul si ziua versiunii; regulile inghetate raman si dupa ce firma le schimba', async () => {
    const h = harness({ companyRules: { joinery: { frontMm: 60 } }, stored: widened(kitchen(), 934) });
    h.storeVersion(2, { production: { joinery: { frontMm: 45 } } }, { data: widened(kitchen(), 912) });
    const before = await h.service.version(ctx(), 'p1', 2);
    expect(before).toMatchObject({ source: 'VERSION', versionNo: 2, rulesSource: 'VERSION', projectNumber: 'OF-2026-0001', projectTitle: 'Bucătărie de probă' });
    expect([widthOf(before), before.rules.joinery.frontMm]).toEqual([912, 45]);
    expect(lastJob(h.jobs)).toMatchObject({ kind: 'production', today: '2026-07-22', rules: { joinery: { frontMm: 45 } } });
    // catalogul de acum al firmei nu se citeste: versiunea are fotografia ei
    expect(h.resolver.resolve).not.toHaveBeenCalled();
    h.row.rules = { production: { joinery: { frontMm: 100 }, hinges: { endMm: 200 } } };
    expect(JSON.stringify(await h.service.version(ctx(), 'p1', 2))).toBe(JSON.stringify(before));
  });

  it('versiune de dinainte de docs/23: regulile de acum ale firmei, altfel cele implicite', async () => {
    const own = harness({ companyRules: { joinery: { frontMm: 60 } } });
    own.storeVersion(1);
    expect(await own.service.version(ctx(), 'p1', 1)).toMatchObject({ rulesSource: 'COMPANY', rules: { joinery: { frontMm: 60 } } });
    const none = harness();
    none.storeVersion(1);
    expect(await none.service.version(ctx(), 'p1', 1)).toMatchObject({ rulesSource: 'DEFAULT', rules: { joinery: { frontMm: 37 } } });
  });

  it('versiunea inexistenta, un numar imposibil si proiectul altei firme → acelasi 404', async () => {
    const h = harness();
    h.storeVersion(1);
    const tries: [CompanyContext, string, number][] = [[ctx(), 'p1', 2], [ctx(), 'p1', 0], [ctx(), 'p1', -1], [ctx(), 'p1', 3_000_000_000], [ctx('OWNER', { companyId: 'firma-2' }), 'p1', 1], [ctx(), 'p2', 1]];
    for (const [who, id, no] of tries) {
      const e = await h.service.version(who, id, no).catch((x: unknown) => x);
      expect([id, no, e instanceof NotFoundException]).toEqual([id, no, true]);
      expect((e as NotFoundException).getResponse()).toMatchObject({ code: ERROR_CODES.QUOTING_PROJECT_NOT_FOUND });
    }
    expect(h.jobs).toEqual([]);
  });
});

describe('inghetarea tine regulile de gaurire ale firmei (docs/23)', () => {
  const snapshotOf = (h: ReturnType<typeof harness>, no: number) => h.versions.get(no)!.priceSnapshot as Rec;
  const prices = (jobs: DraftJob[]) => jobs.filter((j) => j.kind === 'price').length;

  // toate regulile, nu doar ce a schimbat firma: o valoare implicita schimbata mai tarziu in cod nu muta gaurile unei versiuni
  it('regulile de acum intra complete in fotografia versiunii, langa aspectul materialelor; fara reguli schimbate = cele implicite', async () => {
    const h = harness({ companyRules: { joinery: { frontMm: 45 }, hinges: { cupDepthMm: null } } });
    await h.projects.freeze(ctx(), 'u1', 'p1');
    const { DEFAULT_PRODUCTION_RULES: DEFAULTS } = production;
    expect(snapshotOf(h, 1).production).toEqual({ ...DEFAULTS, joinery: { ...DEFAULTS.joinery, frontMm: 45 }, hinges: { ...DEFAULTS.hinges, cupDepthMm: null } });
    expect(snapshotOf(h, 1)).toHaveProperty('visuals');
    expect(prices(h.jobs)).toBe(1);
    // citirea care se ingheata trece prin tranzactie, nu prin alta conexiune
    expect(h.resolver.rulesRow).toHaveBeenLastCalledWith(COMPANY, h.tx);
    for (const companyRules of [undefined, {}]) {
      const none = harness({ companyRules });
      await none.projects.freeze(ctx(), 'u1', 'p1');
      expect(snapshotOf(none, 1).production).toEqual(DEFAULTS);
      expect(await none.service.version(ctx(), 'p1', 1)).toMatchObject({ rulesSource: 'VERSION', rules: { joinery: { frontMm: 37 } } });
    }
  });

  it('regulile schimbate dupa inghetare nu schimba versiunea; versiunea urmatoare le ia pe cele noi', async () => {
    const h = harness({ companyRules: { joinery: { frontMm: 45 } } });
    await h.projects.freeze(ctx(), 'u1', 'p1');
    const first = JSON.stringify(await h.service.version(ctx(), 'p1', 1));
    h.row.rules = { production: { joinery: { frontMm: 100 }, hinges: { endMm: 200 } } };
    expect(JSON.stringify(await h.service.version(ctx(), 'p1', 1))).toBe(first);
    await h.projects.freeze(ctx(), 'u1', 'p1');
    const second = await h.service.version(ctx(), 'p1', 2);
    expect([second.rulesSource, second.rules.joinery.frontMm, second.rules.hinges.endMm]).toEqual(['VERSION', 100, 200]);
    expect(second.fingerprint).not.toBe((JSON.parse(first) as { fingerprint: string }).fingerprint);
  });

  it('regulile schimbate cat se calcula: nepotrivirea se vede sub blocare, se calculeaza din nou, versiunea le are pe cele noi', async () => {
    const h = harness({ companyRules: { joinery: { frontMm: 45 } } });
    h.resolver.rulesRow.mockImplementationOnce(async () => {
      const read = h.row.rules;
      h.row.rules = { production: { joinery: { frontMm: 60 } } };
      return read;
    });
    const v = (await h.projects.freeze(ctx(), 'u1', 'p1')) as { versionNo: number };
    expect(v.versionNo).toBe(1);
    expect(prices(h.jobs)).toBe(2);
    expect(snapshotOf(h, 1).production).toEqual(production.resolveProductionRules({ joinery: { frontMm: 60 } }));
    expect(h.versions.size).toBe(1);
  });
});

describe('rutele productiei prin HTTP, fara baza de date (docs/23)', () => {
  const ID = '3f0c9a52-8a53-4c58-9d4e-2b1f6f7a9c01';
  const MEMBERS: Record<string, { companyId: string; role: CompanyContext['memberRole'] }> = {
    proprietar: { companyId: COMPANY, role: 'OWNER' },
    angajat: { companyId: COMPANY, role: 'EMPLOYEE_MANAGED' },
    strain: { companyId: 'firma-2', role: 'OWNER' },
  };
  let mode: 'FULL' | 'READ_ONLY' | 'NONE' = 'FULL';
  let app: INestApplication;
  let base = '';
  const http = async (method: string, path: string, who: string, body?: unknown) => {
    const res = await fetch(`${base}/quoting/projects/${path}`, { method, headers: { 'content-type': 'application/json', 'x-test-user': who }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, cache: res.headers.get('cache-control'), text, json: JSON.parse(text) as Rec & { error?: { code: string } } };
  };

  beforeAll(async () => {
    const h = harness({ id: ID, stored: widened(kitchen(), 934) });
    h.storeVersion(1, { production: {} });
    // garzile adevarate, cu randurile lor din memorie: membrul, firma lui si modul uneltei
    const guardTables = {
      companyMember: { findUnique: async ({ where }: { where: { userId: string } }) => MEMBERS[where.userId] ?? null },
      company: { findFirst: async ({ where }: { where: { id: string } }) => ({ id: where.id, status: 'APPROVED', suspendedUntil: null, quotingManagedSeeCosts: false }) },
    };
    const moduleRef = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 10_000 }])],
      controllers: [QuotingProductionController],
      providers: [
        QuotingProductionService,
        { provide: QuotingProjectsService, useValue: h.projects },
        { provide: CatalogResolverService, useValue: h.resolver },
        { provide: QuotingEngineService, useValue: h.engine },
        { provide: PrismaService, useValue: guardTables },
        { provide: EntitlementsService, useValue: { featureAccess: async () => ({ mode, entitlements: null, readOnlyReason: 'NO_ACTIVE_SUBSCRIPTION', lastExpired: null }) } },
        { provide: AuditService, useValue: { log: jest.fn(), record: jest.fn() } },
      ],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    app.use((req: { headers: Rec; user?: unknown }, _res: unknown, next: () => void) => {
      req.user = { sub: String(req.headers['x-test-user']) };
      next();
    });
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.listen(0, '127.0.0.1');
    base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });
  afterAll(() => app.close());
  beforeEach(() => {
    mode = 'FULL';
  });

  it('ciorna (POST, 201) si versiunea (GET, 200): acelasi raspuns pentru proprietar si angajat, fara costuri si fara cache', async () => {
    const sent = { draft: widened(kitchen(), 912) };
    const [owner, employee] = [await http('POST', `${ID}/production`, 'proprietar', sent), await http('POST', `${ID}/production`, 'angajat', sent)];
    expect([owner.status, employee.status, owner.cache]).toEqual([201, 201, 'no-store']);
    expect(owner.json).toMatchObject({ source: 'DRAFT', versionNo: null, projectNumber: 'OF-2026-0001' });
    expect(widthOf(owner.json as never)).toBe(912);
    expect(employee.text).toBe(owner.text);
    const [first, second] = [await http('GET', `${ID}/versions/1/production`, 'proprietar'), await http('GET', `${ID}/versions/1/production`, 'angajat')];
    expect([first.status, second.status, first.cache]).toEqual([200, 200, 'no-store']);
    expect(first.json).toMatchObject({ source: 'VERSION', versionNo: 1, rulesSource: 'VERSION' });
    expect(second.text).toBe(first.text);
    for (const r of [employee, second]) expect([costKeys(r.json), CANARIES.filter((c) => r.text.includes(c))]).toEqual([[], []]);
  });

  it('doar citire: ambele rute raman deschise, ciorna trimisa se ignora; firma fara unealta → 403', async () => {
    mode = 'READ_ONLY';
    const saved = await http('POST', `${ID}/production`, 'proprietar', { draft: widened(kitchen(), 912) });
    expect([saved.status, saved.json.usedSavedDraft, widthOf(saved.json as never)]).toEqual([201, true, 934]);
    expect((await http('GET', `${ID}/versions/1/production`, 'angajat')).status).toBe(200);
    mode = 'NONE';
    const none = await http('POST', `${ID}/production`, 'proprietar', {});
    expect([none.status, none.json.error?.code]).toEqual([403, 'PLAN_FEATURE_REQUIRED']);
  });

  it('404 pentru alta firma si versiunea inexistenta; 400 pentru id, numar sau ciorna stricate', async () => {
    const tries: [string, string, string, unknown, number, string][] = [
      ['POST', `${ID}/production`, 'strain', {}, 404, 'QUOTING_PROJECT_NOT_FOUND'],
      ['GET', `${ID}/versions/1/production`, 'strain', undefined, 404, 'QUOTING_PROJECT_NOT_FOUND'],
      ['GET', `${ID}/versions/2/production`, 'proprietar', undefined, 404, 'QUOTING_PROJECT_NOT_FOUND'],
      ['GET', `${ID}/versions/3000000000/production`, 'proprietar', undefined, 404, 'QUOTING_PROJECT_NOT_FOUND'],
      ['POST', `${ID}/production`, 'proprietar', { draft: { corpuri: 'x' } }, 400, 'VALIDATION_ERROR'],
    ];
    for (const [method, path, who, body, status, code] of tries) {
      const r = await http(method, path, who, body);
      expect([path, who, r.status, r.json.error?.code]).toEqual([path, who, status, code]);
    }
    for (const path of ['nu-e-uuid/versions/1/production', `${ID}/versions/abc/production`]) expect([path, (await http('GET', path, 'proprietar')).status]).toEqual([path, 400]);
  });
});
