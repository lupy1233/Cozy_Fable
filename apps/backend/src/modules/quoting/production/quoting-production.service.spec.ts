import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { buildEngineCatalog, catalogRowsFromLegacy, priceSnapshot, production, ratesFromLegacySettings, resolveCatalog, sampleKitchenL, type EngineCatalog } from '@marketplace/pricing';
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
/** docs/23 §11: ca in CatalogResolverService pentru un proiect 'v2' — acelasi catalog, cu corpurile facute dupa randul de reguli al firmei */
function ownEngineOf(catalog: Catalog, section: unknown): EngineCatalog {
  let id = 0;
  const rows = catalogRowsFromLegacy(catalog as never, { newId: () => `00000000-0000-4000-8000-${String(++id).padStart(12, '0')}` });
  return buildEngineCatalog({ supplierItems: [], ...rows, sections: { ...rows.sections, production: section ?? {} }, rates: ratesFromLegacySettings(catalog.setari), recipeSet: 'v2', withConstruction: true } as never);
}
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

/** `own` = proiect viu cu regulile de constructie ale firmei (§11); fara el, geometria dinainte (proiectele 'v1') */
function harness(o: { companyRules?: unknown; catalog?: Catalog; stored?: QuotingDraft; id?: string; own?: boolean } = {}) {
  const row = { rules: o.companyRules === undefined ? null : { production: o.companyRules } };
  const catalog = o.catalog ?? readCatalog();
  const eng = engineOf(catalog);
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
  // catalogul si randul de reguli, din aceeasi citire
  const read = () => ({ eng: o.own ? ownEngineOf(catalog, row.rules?.production) : eng, rules: row.rules });
  const resolver = {
    resolve: jest.fn(async (_companyId: string, _set: string, _db?: unknown) => read().eng),
    rulesRow: jest.fn(async (_companyId: string, _db?: unknown) => row.rules),
    resolveWithRules: jest.fn(async (_companyId: string, _set: string, _db?: unknown) => read()),
    construction: jest.fn(async () => read().eng.resolved.rules.construction ?? null),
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
    expect([h.resolver.resolve.mock.calls, h.resolver.resolveWithRules.mock.calls]).toEqual([[], []]);
    h.row.rules = { production: { joinery: { frontMm: 100 }, hinges: { endMm: 200 } } };
    expect(JSON.stringify(await h.service.version(ctx(), 'p1', 2))).toBe(JSON.stringify(before));
  });

  /* De la docs/23 incoace, o versiune poate avea inghetat orice numar dintre capetele de mai jos, cele de pe live. Ce se poate SCRIE se
     poate strange mai tarziu; ce e deja inghetat, nu. Amprentele sunt ale codului de pe live (9548592), pe acelasi proiect: 42 dintre
     numere muta sau schimba gauri in el, pe celelalte 5 le tine comparatia regulilor */
  describe('regulile inghetate la capetele limitelor de pe live raman aceleasi, cu aceleasi gauri', () => {
    type Groups = Record<string, Rec>;
    const LIVE: Record<string, Record<string, [number, number]>> = {
      joinery: {
        frontMm: [15, 200], rearMm: [10, 200], dowelDiameterMm: [5, 12], dowelFaceDepthMm: [5, 16], dowelEdgeDepthMm: [10, 40], camDiameterMm: [10, 26], camDistanceMm: [15, 60], camDepthMm: [6, 25],
        boltEdgeDiameterMm: [5, 10], boltFaceDiameterMm: [3, 10], boltFaceDepthMm: [6, 18], confirmatFaceDiameterMm: [5, 10], confirmatEdgeDiameterMm: [3, 8], confirmatEdgeDepthMm: [20, 70], confirmatEndMm: [20, 150],
      },
      shelves: { extraPositions: [0, 10], diameterMm: [3, 8], depthMm: [6, 16], frontMm: [20, 150], supportOffsetMm: [0, 10], rearMm: [20, 150] },
      hinges: {
        cupDiameterMm: [26, 40], cupDepthMm: [8, 16], cupEdgeMm: [3, 9], endMm: [50, 250], screwDiameterMm: [1.5, 10], screwDepthMm: [5, 14], plateSetbackMm: [20, 70], plateDiameterMm: [2, 10], plateDepthMm: [6, 16],
      },
      sliding: { heightDeductionMm: [10, 200], trackDepthMm: [30, 150] },
      runners: { diameterMm: [2, 8], depthMm: [6, 16] },
      handles: { spacingMm: [16, 1200], diameterMm: [3, 8], doorEdgeMm: [15, 200], doorEndMm: [15, 600], drawerTopMm: [15, 200] },
      rails: { diameterMm: [3, 8], depthMm: [6, 16] },
      legs: { frontMm: [41, 300], rearMm: [41, 300], sideMm: [40, 300] },
      hand: { countersinkMm: [8, 16], backScrewStepMm: [40, 300], wallFixFromMm: [500, 2600] },
    };
    // fiecare gaura care se poate cere, pornita: altfel numerele ei nu s-ar vedea nicaieri
    const holes = { shelves: { holes: 'AROUND' }, hinges: { screwPattern: 'P48_6', plate: 'EURO32' }, runners: { ball: 'BALL_45' }, handles: { holes: 'BAR', drawer: 'TOP' }, rails: { holes: 'PINS32' }, legs: { holes: 'AXILO_PRESS' } };
    const CAMS: Groups = { ...holes, joinery: { system: 'ECCENTRIC', dowels: 'ALL', boxJoint: 'DOWEL', grid: 'SYMMETRIC' } };
    const SCREWS: Groups = { ...holes, joinery: { system: 'CONFIRMAT', dowels: 'NONE', boxJoint: 'CONFIRMAT', grid: 'SNAP32' } };
    const frozenAt = (options: Groups, end: 0 | 1): Groups => {
      const defaults = production.DEFAULT_PRODUCTION_RULES as unknown as Groups;
      const numbers = (g: string) => Object.fromEntries(Object.entries(LIVE[g] ?? {}).map(([k, limits]) => [k, limits[end]]));
      return Object.fromEntries([...Object.keys(defaults), 'hand'].map((g) => [g, { ...defaults[g], ...options[g], ...numbers(g) }]));
    };
    const project = (): QuotingDraft => {
      const d = kitchen(), { cameraId, palCorpId, palFrontId } = d.corpuri[0];
      const own = { cameraId, palCorpId, palFrontId, deschidere: 'maner', cantitate: 1 };
      return { ...d, corpuri: [
        ...d.corpuri,
        { ...own, id: 'v1', tip: 'dor_dulap_glisant', nume: 'Glisant', latime: 1800, inaltime: 2300, adancime: 650, usi: 2, polite: 3, sertare: 0, bara: true },
        { ...own, id: 'v2', tip: 'dor_comoda', nume: 'Comoda', latime: 1000, inaltime: 800, adancime: 450, usi: 0, polite: 0, sertare: 4 },
      ] } as unknown as QuotingDraft;
    };

    it.each<[string, Groups, 0 | 1, string]>([
      ['excentric, cele mai mici numere', CAMS, 0, 'E3E18DA4'],
      ['excentric, cele mai mari numere', CAMS, 1, '6A60F362'],
      ['eurosurub, cele mai mici numere', SCREWS, 0, 'DFD3D4F3'],
      ['eurosurub, cele mai mari numere', SCREWS, 1, '71F02F21'],
    ])('%s', async (_name, options, end, fingerprint) => {
      expect(Object.values(LIVE).flatMap((group) => Object.keys(group))).toHaveLength(47);
      const rules = frozenAt(options, end);
      const h = harness({ stored: project() });
      h.storeVersion(1, { production: rules });
      const out = await h.service.version(ctx(), 'p1', 1);
      expect(out.rules).toEqual(rules);
      expect([out.rulesSource, out.fingerprint]).toEqual(['VERSION', fingerprint]);
    });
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
    // citirea care se ingheata trece prin tranzactie, nu prin alta conexiune; regulile nu se mai citesc a doua oara, separat de catalog
    expect(h.resolver.resolveWithRules).toHaveBeenLastCalledWith(COMPANY, 'v2', h.tx);
    expect(h.resolver.rulesRow).not.toHaveBeenCalled();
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
    h.resolver.resolveWithRules.mockImplementationOnce(async () => {
      const before = { eng: h.eng, rules: h.row.rules };
      h.row.rules = { production: { joinery: { frontMm: 60 } } };
      return before;
    });
    const v = (await h.projects.freeze(ctx(), 'u1', 'p1')) as { versionNo: number };
    expect(v.versionNo).toBe(1);
    expect(prices(h.jobs)).toBe(2);
    expect(snapshotOf(h, 1).production).toEqual(production.resolveProductionRules({ joinery: { frontMm: 60 } }));
    expect(h.versions.size).toBe(1);
  });
});

/* docs/23 §11 — corpul facut dupa regulile de constructie ale firmei: aceleasi reguli in raspuns, in fotografie si la citirea versiunii,
   iar o versiune facuta fara ele nu se schimba, orice raspunde firma dupa aceea. */
describe('regulile de constructie ale firmei in productie (docs/23 §11)', () => {
  const ANSWERS = {
    joinery: { confirmatEdgeDepthMm: 40 },
    hand: { countersinkMm: null },
    construction: { fronts: { gapMm: 5 }, carcass: { railWidthMm: 100 } },
    lists: { codes: { SIDE_LEFT: 'LAT_ST' } },
    machine: { drills: [5, 8] },
    later: ['band-thin'],
  };
  const constructionOf = (section: unknown) => ownEngineOf(readCatalog(), section).resolved.rules.construction!;
  const rulesOf = (section: unknown) => production.resolveProductionRules(section as production.ProductionRulesInput, { construction: constructionOf(section) });
  const snapshotOf = (h: ReturnType<typeof harness>, no: number) => h.versions.get(no)!.priceSnapshot as { rules: Rec; production: Rec };
  const asJson = (x: unknown) => JSON.parse(JSON.stringify(x)) as Rec;

  it('ciorna: raspunsul spune cum s-au facut placile, la fel pentru angajatul fara costuri; intrebarile sarite nu ies de aici', async () => {
    const h = harness({ own: true, companyRules: ANSWERS, catalog: repriced(readCatalog()) });
    const out = await h.service.draft(ctx(), 'p1');
    expect(Object.keys(out).sort()).toEqual(['construction', 'fingerprint', 'model', 'plan', 'projectNumber', 'projectTitle', 'rules', 'rulesSource', 'source', 'versionNo']);
    expect(out.construction).toEqual(constructionOf(ANSWERS));
    expect(out.construction).toMatchObject({ fronts: { gapMm: 5 }, carcass: { railWidthMm: 100 } });
    expect([out.rulesSource, out.rules]).toEqual(['COMPANY', rulesOf(ANSWERS)]);
    expect(out.rules).toMatchObject({ joinery: { confirmatEdgeDepthMm: 40 }, hand: { countersinkMm: null }, lists: { codes: { SIDE_LEFT: 'LAT_ST' } }, machine: { drills: [5, 8] } });
    const text = JSON.stringify(out);
    expect(JSON.stringify(await h.service.draft(ctx('EMPLOYEE_MANAGED'), 'p1'))).toBe(text);
    expect([costKeys(JSON.parse(text)), CANARIES.filter((c) => text.includes(c)), text.includes('band-thin')]).toEqual([[], [], false]);
    expect(lastJob(h.jobs).rules).not.toHaveProperty('later');
    // raspunsul firmei schimba placile, nu doar textul: alt rost, alte cote de front
    const start = await harness({ own: true }).service.draft(ctx(), 'p1');
    expect([start.rulesSource, start.construction]).toEqual(['DEFAULT', constructionOf({})]);
    const fronts = (r: typeof out) => r.model.parts.filter((p) => p.kind === 'DOOR').map((p) => [p.length, p.width]);
    expect(fronts(out)).not.toEqual(fronts(start));
  });

  it('inghetarea: constructia si toate regulile, cu semnul lor; ce raspunde firma dupa aceea intra doar in versiunea urmatoare', async () => {
    const h = harness({ own: true, companyRules: ANSWERS });
    await h.projects.freeze(ctx(), 'u1', 'p1');
    const snap = snapshotOf(h, 1);
    expect(snap.rules.construction).toEqual(constructionOf(ANSWERS));
    expect(snap.production).toEqual({ ...asJson(rulesOf(ANSWERS)), frozen: true });
    // „nu facem” ramane scris; intrebarile sarite si raspunsurile brute de constructie nu au ce cauta in versiune
    expect([(snap.production.hand as Rec).countersinkMm, 'later' in snap.production, 'construction' in snap.production]).toEqual([null, false, false]);
    const first = await h.service.version(ctx(), 'p1', 1);
    expect(first).toMatchObject({ rulesSource: 'VERSION', construction: { fronts: { gapMm: 5 } }, rules: { hand: { countersinkMm: null }, lists: { codes: { SIDE_LEFT: 'LAT_ST' } } } });
    // semnul e al fotografiei, nu o regula: nu apare in raspuns
    expect(first.rules).not.toHaveProperty('frozen');
    const draft = await h.service.draft(ctx(), 'p1');
    expect([first.fingerprint, first.construction, asJson(first.rules)]).toEqual([draft.fingerprint, draft.construction, asJson(draft.rules)]);

    const before = JSON.stringify(first);
    h.row.rules = { production: { construction: { fronts: { gapMm: 2 } }, lists: { codes: { SIDE_LEFT: 'ALT' } }, hand: { countersinkMm: 10 } } };
    expect(JSON.stringify(await h.service.version(ctx(), 'p1', 1))).toBe(before);
    await h.projects.freeze(ctx(), 'u1', 'p1');
    expect(await h.service.version(ctx(), 'p1', 2)).toMatchObject({ construction: { fronts: { gapMm: 2 }, carcass: { railWidthMm: 80 } }, rules: { hand: { countersinkMm: 10 }, lists: { codes: { SIDE_LEFT: 'ALT' } } } });
    expect(JSON.stringify(await h.service.version(ctx(), 'p1', 1))).toBe(before);
  });

  it('versiunea inghetata dupa docs/23, dar inainte de §11: are regulile ei, deci ramane aceeasi pana la ultimul octet, orice raspunde firma', async () => {
    const h = harness({ own: true });
    h.storeVersion(1, { production: asJson(production.resolveProductionRules({ joinery: { frontMm: 45 } })) });
    const read = async () => JSON.stringify(await h.service.version(ctx(), 'p1', 1));
    const before = await read();
    const jobs = h.jobs.splice(0);
    h.row.rules = { production: ANSWERS };
    expect(await read()).toBe(before);
    // si motorul primeste exact aceeasi lucrare
    expect(h.jobs).toEqual(jobs);
    expect(JSON.parse(before)).toMatchObject({ source: 'VERSION', rulesSource: 'VERSION', rules: { joinery: { frontMm: 45 } } });
  });

  // docs/23 §2.2: fotografia ei nu are reguli de gaurire. Raspunsul o spune: source VERSION, dar rulesSource COMPANY sau DEFAULT
  it('versiunea de dinainte de docs/23, fara reguli in ea: placile raman ale ei, dar se gaureste dupa raspunsurile de azi ale firmei', async () => {
    const h = harness({ own: true });
    h.storeVersion(1);
    const read = () => h.service.version(ctx(), 'p1', 1);
    const before = await read();
    expect([before.source, before.rulesSource, before.rules]).toEqual(['VERSION', 'DEFAULT', production.DEFAULT_PRODUCTION_RULES]);
    // ce tine de constructie, de lista si de masina nu ajunge la ea
    h.row.rules = { production: { construction: ANSWERS.construction, lists: ANSWERS.lists, machine: ANSWERS.machine, later: ANSWERS.later } };
    expect(JSON.stringify(await read())).toBe(JSON.stringify(before));

    const joinery = { ...ANSWERS.joinery, frontMm: 45 };
    h.row.rules = { production: { ...ANSWERS, joinery } };
    const after = await read();
    expect([after.source, after.rulesSource, after.construction, after.rules.lists, after.rules.machine]).toEqual(['VERSION', 'COMPANY', undefined, undefined, undefined]);
    // „nu facem” (null) exista doar langa regulile de constructie: aici ramane, ca pana acum, regula lipsa
    expect(after.rules).toEqual({ ...production.DEFAULT_PRODUCTION_RULES, joinery: { ...production.DEFAULT_PRODUCTION_RULES.joinery, ...joinery } });
    const boards = (r: typeof after) => r.model.parts.map((p) => [p.id, p.length, p.width, p.thickness, p.cutLength, p.cutWidth, p.edges]);
    const holes = (r: typeof after) => r.model.parts.map((p) => [p.id, p.ops]);
    expect([boards(after), after.plan]).toEqual([boards(before), before.plan]);
    expect(holes(after)).not.toEqual(holes(before));
    expect(after.fingerprint).not.toBe(before.fingerprint);
  });

  it('un raspuns schimbat cat se calcula intra in versiune (calculul se reia); o intrebare sarita nu cere alt calcul', async () => {
    const prices = (jobs: DraftJob[]) => jobs.filter((j) => j.kind === 'price').length;
    const changedMeanwhile = async (next: Rec) => {
      const h = harness({ own: true, companyRules: ANSWERS });
      h.resolver.resolveWithRules.mockImplementationOnce(async () => {
        const before = { eng: ownEngineOf(readCatalog(), h.row.rules?.production), rules: h.row.rules };
        h.row.rules = { production: next };
        return before;
      });
      await h.projects.freeze(ctx(), 'u1', 'p1');
      return { calculations: prices(h.jobs), snap: snapshotOf(h, 1) };
    };
    const gap = await changedMeanwhile({ ...ANSWERS, construction: { fronts: { gapMm: 2 } } });
    expect([gap.calculations, (gap.snap.rules.construction as Rec & { fronts: Rec }).fronts.gapMm]).toEqual([2, 2]);
    // codul din lista de debitare nu schimba pretul, dar versiunea trebuie sa-l aiba pe cel de acum
    const code = await changedMeanwhile({ ...ANSWERS, lists: { codes: { SIDE_LEFT: 'ALT' } } });
    expect([code.calculations, (code.snap.production.lists as { codes: Rec }).codes.SIDE_LEFT]).toEqual([2, 'ALT']);
    const later = await changedMeanwhile({ ...ANSWERS, later: ['band-thin', 'band-thick'] });
    expect([later.calculations, later.snap.production]).toEqual([1, { ...asJson(rulesOf(ANSWERS)), frozen: true }]);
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
