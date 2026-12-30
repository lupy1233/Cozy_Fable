import type { AddressInfo } from 'node:net';
import { newFirmSections, production } from '@marketplace/pricing';
import { productionRulesSchema, quotingRuleSectionsSchema } from '@marketplace/shared';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import type { CompanyContext } from '../../common/company-context/company-context';
import { AllExceptionsFilter } from '../../common/filters/all-exceptions.filter';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { EntitlementsService } from '../entitlements/entitlements.service';
import { CatalogImportService } from '../supplier-catalog/catalog-import.service';
import { CatalogResolverService } from './catalog-resolver.service';
import { QuotingCatalogService } from './quoting-catalog.service';
import { QuotingProjectsService } from './quoting-projects.service';
import { QuotingController } from './quoting.controller';

/* docs/23 §11 — regulile firmei prin HTTP, cu garzile, validarea si auditul adevarate, dar fara baza de date: un singur rand in memorie,
   cu blocarea randului firmei ca in PostgreSQL. Acelasi lucru pe baza adevarata: quoting.integration.spec.ts. */
type Rec = Record<string, unknown>;
const COMPANY = 'firma-1';
const MEMBERS: Record<string, CompanyContext['memberRole']> = { proprietar: 'OWNER', manager: 'MANAGER', incredere: 'EMPLOYEE_TRUSTED', angajat: 'EMPLOYEE_MANAGED' };
const ANSWERS = {
  joinery: { frontMm: 45 },
  construction: { fronts: { gapMm: 4 }, drawers: { sideHeightsMm: [60, 200] } },
  lists: { codes: { SIDE_LEFT: 'LAT' } },
  machine: { drills: [5, 8] },
  later: ['band-thin'],
};

/** randul din company_pricing_rules. Fiecare citire si scriere dureaza; SELECT … FOR UPDATE asteapta sfarsitul tranzactiei care tine randul
    firmei, iar ce scrie o tranzactie se vede abia dupa ea */
function memoryDb() {
  const state = { row: null as Rec | null, writes: 0, audit: [] as Rec[] };
  let clock = Date.parse('2026-12-30T08:00:00.000Z');
  let queue: Promise<void> = Promise.resolve();
  const pause = () => new Promise((done) => setTimeout(done, 3));
  const tables = {
    systemSetting: { findUnique: async () => null },
    companyMember: { findUnique: async ({ where }: { where: { userId: string } }) => (MEMBERS[where.userId] ? { companyId: COMPANY, role: MEMBERS[where.userId] } : null) },
    company: { findFirst: async () => ({ id: COMPANY, status: 'APPROVED', suspendedUntil: null, quotingManagedSeeCosts: false }) },
    auditLog: { create: async ({ data }: { data: Rec }) => void state.audit.push(data) },
    companyPricingRules: { findUnique: async () => { await pause(); return state.row; } },
  };
  const $transaction = async (work: (tx: unknown) => Promise<unknown>) => {
    let release = () => {};
    let staged: Rec | null = null;
    const tx = {
      ...tables,
      $queryRaw: async () => {
        const turn = queue;
        queue = new Promise((done) => (release = () => done()));
        await turn;
        return [{ id: COMPANY }];
      },
      companyPricingRules: {
        findUnique: tables.companyPricingRules.findUnique,
        upsert: async ({ create, update }: { create: Rec; update: Rec }) => {
          await pause();
          staged = { ...(JSON.parse(JSON.stringify(state.row ? { ...state.row, ...update } : create)) as Rec), updatedAt: new Date((clock += 1000)) };
        },
      },
    };
    try {
      const out = await work(tx);
      if (staged) Object.assign(state, { row: staged, writes: state.writes + 1 });
      return out;
    } finally {
      release();
    }
  };
  return { state, prisma: { ...tables, $transaction } };
}

describe('regulile firmei prin HTTP, fara baza de date (docs/23 §11)', () => {
  const db = memoryDb();
  // numara ca limitatorul adevarat, dar fiecare test o ia de la zero
  const hits = new Map<string, number>();
  const counter = {
    increment: async (key: string, _ttl: number, limit: number) => {
      const totalHits = (hits.get(key) ?? 0) + 1;
      hits.set(key, totalHits);
      return { totalHits, timeToExpire: 60, isBlocked: totalHits > limit, timeToBlockExpire: 60 };
    },
  };
  let mode: 'FULL' | 'READ_ONLY' | 'NONE' = 'FULL';
  let app: INestApplication;
  let base = '';
  const http = async (method: string, path: string, body?: unknown, { who = 'proprietar', ifMatch }: { who?: string; ifMatch?: string } = {}) => {
    const res = await fetch(`${base}/quoting/${path}`, {
      method,
      headers: { 'content-type': 'application/json', 'x-test-user': who, ...(ifMatch === undefined ? {} : { 'if-match': ifMatch }) },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const json = (await res.json()) as Rec & { sections: { production: Rec } & Rec; updatedAt: string; error?: { code: string; details?: Rec & { issues?: { path: string }[] } } };
    return { status: res.status, code: json.error?.code, json };
  };
  const read = async () => (await http('GET', 'rules')).json;
  const answers = async () => (await read()).sections.production;
  const patch = (body: unknown, o?: { who?: string; ifMatch?: string }) => http('PATCH', 'rules/answers', body, o);
  /** ca paginile de azi: PUT spune din ce versiune a plecat */
  const put = async (body: unknown, o?: { who?: string; ifMatch?: string }) => http('PUT', 'rules', body, { ifMatch: (await read()).updatedAt ?? 'none', ...o });
  /** ca o fila deschisa dinaintea ecranului de intrebari: PUT fara If-Match */
  const oldTab = (body: unknown) => http('PUT', 'rules', body);
  /** randul firmei, scris direct (ca unul salvat mai demult) */
  const store = (section: Rec | null) => Object.assign(db.state, { row: section && { companyId: COMPANY, ...newFirmSections(), production: section, schemaVersion: 1, updatedAt: new Date('2026-12-30T07:00:00.000Z') }, writes: 0, audit: [] });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot({ throttlers: [{ name: 'default', ttl: 60_000, limit: 10_000 }], storage: counter })],
      controllers: [QuotingController],
      providers: [
        QuotingCatalogService,
        CatalogResolverService,
        { provide: PrismaService, useValue: db.prisma },
        { provide: QuotingProjectsService, useValue: {} },
        { provide: CatalogImportService, useValue: {} },
        { provide: EntitlementsService, useValue: { featureAccess: async () => ({ mode, entitlements: null, readOnlyReason: 'NO_ACTIVE_SUBSCRIPTION', lastExpired: null }) } },
        { provide: AuditService, useValue: new AuditService(db.prisma as never, { getOrThrow: () => 'sare-de-proba' } as never) },
      ],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    app.use((req: { headers: Rec; user?: unknown }, _res: unknown, next: () => void) => {
      req.user = { sub: String(req.headers['x-test-user']), role: 'COMPANY_USER' };
      next();
    });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })); // ca in main.ts
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.listen(0, '127.0.0.1');
    base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });
  afterAll(() => app.close());
  beforeEach(() => {
    mode = 'FULL';
    hits.clear();
    store(structuredClone(ANSWERS));
  });

  it('PATCH: raspunsurile se imbina, listele se inlocuiesc, restul regulilor raman; raspunsul e cel de la GET', async () => {
    const before = (await read()).sections;
    const out = await patch({ production: { construction: { fronts: { oneDoorUpToMm: 650 }, drawers: { sideHeightsMm: [90] } }, hand: { countersinkMm: null } }, unset: ['joinery.frontMm'], later: ['legs-height'] });
    expect(out.status).toBe(200);
    expect(out.json.sections).toEqual({
      ...before,
      production: { construction: { fronts: { gapMm: 4, oneDoorUpToMm: 650 }, drawers: { sideHeightsMm: [90] } }, hand: { countersinkMm: null }, lists: ANSWERS.lists, machine: ANSWERS.machine, later: ['legs-height'] },
    });
    expect(out.json).toEqual({ id: COMPANY, ...(await read()) });
    expect([db.state.writes, (db.state.row as Rec).updatedByUserId]).toEqual([1, 'proprietar']);
  });

  it('PATCH la o firma fara reguli salvate: randul se face ca la primul PUT, cu regulile unei firme noi', async () => {
    store(null);
    expect(await read()).toMatchObject({ isDefault: true, updatedAt: null });
    const out = await patch({ production: { construction: { legs: { kitchenMm: 110 } } } }, { ifMatch: 'none' });
    expect([out.status, out.json.isDefault]).toEqual([200, false]);
    const patched = db.state.row;
    store(null);
    await put({ production: { construction: { legs: { kitchenMm: 110 } } } });
    expect({ ...db.state.row, updatedAt: null }).toEqual({ ...patched, updatedAt: null });
    expect(db.state.row).toMatchObject({ ...newFirmSections(), production: { construction: { legs: { kitchenMm: 110 } } } });
  });

  it('cine schimba: proprietarul si managerul; angajatii → 403, si pe PATCH, si pe PUT; nimic scris', async () => {
    const body = { production: { construction: { fronts: { gapMm: 5 } } } };
    for (const who of ['incredere', 'angajat']) for (const send of [patch, put]) {
      const r = await send(body, { who });
      expect([who, r.status, r.code]).toEqual([who, 403, 'FORBIDDEN']);
    }
    // angajatul obisnuit nici nu citeste regulile (langa ele stau adaosul si tariful); cel de incredere le citeste
    expect([(await http('GET', 'rules', undefined, { who: 'angajat' })).status, (await http('GET', 'rules', undefined, { who: 'incredere' })).status]).toEqual([403, 200]);
    expect([db.state.writes, db.state.audit]).toEqual([0, []]);
    expect([(await patch(body, { who: 'manager' })).status, (await patch(body)).status, db.state.writes]).toEqual([200, 200, 2]);
  });

  it('abonament expirat sau plan fara unealta → 403 si pe raspunsuri', async () => {
    for (const [now, code] of [['READ_ONLY', 'SUBSCRIPTION_INACTIVE'], ['NONE', 'PLAN_FEATURE_REQUIRED']] as const) {
      mode = now;
      const r = await patch({ production: {}, later: [] });
      expect([now, r.status, r.code]).toEqual([now, 403, code]);
    }
    expect(db.state.writes).toBe(0);
  });

  it('jurnalul de audit: aceeasi actiune ca la PUT, pe firma, fara continutul regulilor', async () => {
    await patch({ production: { construction: { fronts: { gapMm: 5 } } } });
    await put({ production: { joinery: { frontMm: 50 } } });
    expect(db.state.audit).toHaveLength(2);
    for (const entry of db.state.audit) {
      expect(entry).toMatchObject({ action: 'QUOTING_RULES_UPDATED', entityType: 'company_pricing_rules', entityId: COMPANY, userId: 'proprietar' });
      expect(Object.keys(entry.after as Rec).sort()).toEqual(['id', 'updatedAt']);
    }
  });

  it('cel mult 60 de raspunsuri salvate pe minut de un om: urmatorul → 429, nimic scris; colegul lui si citirea merg mai departe', async () => {
    const body = { production: { construction: { fronts: { gapMm: 5 } } } };
    expect((await patch(body)).status).toBe(200);
    // ca si cum ar fi salvat de 59 de ori in minutul asta
    expect([...hits.values()]).toEqual([1]);
    for (const key of hits.keys()) hits.set(key, 59);
    expect((await patch(body)).status).toBe(200);
    const r = await patch(body);
    expect([r.status, r.code, db.state.writes]).toEqual([429, 'RATE_LIMITED', 2]);
    expect([(await patch(body, { who: 'manager' })).status, (await http('GET', 'rules')).status, db.state.writes]).toEqual([200, 200, 3]);
  });

  describe('PUT cu regulile de productie: numai cine arata ce versiune a citit', () => {
    // grupele vechi, cum le stia pagina dinainte; intre timp firma a raspuns la toate intrebarile, multe chiar in aceste grupe
    const BEFORE = { joinery: { grid: 'SNAP32', boxJoint: 'CONFIRMAT' }, shelves: { frontMm: 50 }, hinges: { endMm: 90 } };
    const open = (section: Rec) => production.questionProgress(production.firmRules(section), production.QUESTIONS).open;

    it('o fila deschisa dinaintea ecranului de intrebari, fara If-Match → 409 cu data de acum: nimic scris, niciun raspuns pierdut', async () => {
      store({});
      const all = (await patch(production.agreeAll(production.firmRules({})).body)).json;
      const before = structuredClone(db.state);
      const { simple } = all.sections;
      // si cand corpul ei nu mai trece de schema de azi: omul trebuie sa reincarce, nu sa corecteze valori
      for (const body of [{ production: BEFORE }, { production: {} }, { production: null }, { simple, production: BEFORE }, { production: { files: { insideDown: true } } }]) {
        const r = await oldTab(body);
        expect([r.status, r.code, r.json.error?.details]).toEqual([409, 'CONCURRENT_MODIFICATION', { updatedAt: all.updatedAt }]);
      }
      expect(db.state).toEqual(before);
      expect(open(await answers())).toBe(0);
      // ce nu tine de raspunsuri i se salveaza ca pana acum
      expect((await oldTab({ simple })).status).toBe(200);
      expect(await answers()).toEqual(all.sections.production);
      // proba ca intrebarile numarate mai sus chiar stau in grupele pe care fila le-ar fi inlocuit
      expect(open({ ...all.sections.production, joinery: BEFORE.joinery, shelves: BEFORE.shelves, hinges: BEFORE.hinges })).toBeGreaterThan(0);
    });

    it('prima salvare a unei firme fara reguli trece si fara antet; a doua, nu', async () => {
      store(null);
      expect([(await oldTab({ production: BEFORE })).status, (await oldTab({ production: BEFORE })).status, db.state.writes]).toEqual([200, 409, 1]);
      expect(await answers()).toEqual(BEFORE);
    });

    it('cu versiunea citita: grupele noi care lipsesc din corp raman, cele vechi se inlocuiesc; alta sectiune nu atinge raspunsurile', async () => {
      expect((await put({ production: { hinges: { endMm: 90 } } })).json.sections.production).toEqual({ hinges: { endMm: 90 }, construction: ANSWERS.construction, lists: ANSWERS.lists, machine: ANSWERS.machine, later: ANSWERS.later });
      const { simple } = (await read()).sections;
      const kept = await answers();
      expect((await put({ simple })).status).toBe(200);
      expect(await answers()).toEqual(kept);
    });

    it('o grupa noua trimisa goala se sterge; trimisa cu valori, e cea trimisa', async () => {
      const out = await put({ production: { construction: {}, lists: { codes: { SIDE_LEFT: 'ALT' } }, later: [] } });
      expect([out.status, out.json.sections.production]).toEqual([200, { construction: {}, lists: { codes: { SIDE_LEFT: 'ALT' } }, machine: ANSWERS.machine, later: [] }]);
    });
  });

  it('salvari deodata: niciun raspuns nu se pierde, nici intre intrebari, nici langa alta sectiune salvata dintr-o fila veche', async () => {
    const paths = ['fronts.gapMm', 'fronts.oneDoorUpToMm', 'legs.kitchenMm', 'legs.otherMm', 'shelves.frontMm', 'joints.endMm'];
    const values = [5, 650, 110, 90, 10, 45];
    const labour = (await read()).sections.labour;
    const sent = await Promise.all([
      ...paths.map((p, i) => patch({ production: { construction: { [p.split('.')[0]]: { [p.split('.')[1]]: values[i] } } } })),
      oldTab({ labour }),
      patch({ production: { lists: { codes: { SIDE_RIGHT: 'LAD' } } }, unset: ['joinery.frontMm'] }),
    ]);
    expect(sent.map((r) => r.status)).toEqual(sent.map(() => 200));
    expect(db.state.writes).toBe(sent.length);
    expect(await answers()).toEqual({
      construction: { fronts: { gapMm: 5, oneDoorUpToMm: 650 }, legs: { kitchenMm: 110, otherMm: 90 }, shelves: { frontMm: 10 }, joints: { endMm: 45 }, drawers: ANSWERS.construction.drawers },
      lists: { codes: { SIDE_LEFT: 'LAT', SIDE_RIGHT: 'LAD' } }, machine: ANSWERS.machine, later: ANSWERS.later,
    });
  });

  describe('blocarea optimista (If-Match = updatedAt din GET)', () => {
    it('potrivita trece, si cu ghilimele sau W/; alta → 409 cu data de acum, nimic scris', async () => {
      const seen = (await read()).updatedAt;
      const next = await patch({ production: { joinery: { frontMm: 50 } } }, { ifMatch: seen });
      expect(next.status).toBe(200);
      for (const send of [patch, put]) {
        const stale = await send({ production: { joinery: { frontMm: 70 } } }, { ifMatch: seen });
        expect([stale.status, stale.code, stale.json.error?.details]).toEqual([409, 'CONCURRENT_MODIFICATION', { updatedAt: next.json.updatedAt }]);
      }
      expect([db.state.writes, (await answers()).joinery]).toEqual([1, { frontMm: 50 }]);
      const quoted = await put({ production: { joinery: { frontMm: 70 } } }, { ifMatch: `W/"${next.json.updatedAt}"` });
      expect((await patch({ production: { joinery: { frontMm: 71 } } }, { ifMatch: `"${quoted.json.updatedAt}"` })).status).toBe(200);
    });

    it('doua file cu aceeasi data: prima trece, a doua primeste 409; un raspuns fara antet se imbina peste ce e salvat', async () => {
      const ifMatch = (await read()).updatedAt;
      const two = await Promise.all([45, 46].map((endMm) => patch({ production: { construction: { joints: { endMm } } } }, { ifMatch })));
      expect(two.map((r) => r.status).sort()).toEqual([200, 409]);
      expect((await patch({ production: { construction: { joints: { endMm: 47 } } } })).status).toBe(200);
    });

    it('„none” = la citire firma nu avea reguli; un antet stricat → 400', async () => {
      expect((await patch({ production: {} }, { ifMatch: 'none' })).status).toBe(409);
      store(null);
      expect((await patch({ production: {} }, { ifMatch: '2026-12-30T07:00:00.000Z' })).status).toBe(409);
      expect((await patch({ production: {} }, { ifMatch: '"none"' })).status).toBe(200);
      for (const ifMatch of ['3', '*', '2026-12-30', 'ieri']) expect([ifMatch, (await patch({ production: {} }, { ifMatch })).code]).toEqual([ifMatch, 'VALIDATION_ERROR']);
    });
  });

  describe('ce nu se poate salva → 400 QUOTING_RULES_INVALID, nimic scris', () => {
    // fiecare cu drumul campului, ca ecranul sa-l poata arata
    const SECTIONS: [string, unknown, string][] = [
      ['peste limita', { construction: { fronts: { gapMm: 11 } } }, 'production.construction.fronts.gapMm'],
      ['sub limita', { machine: { drills: [0.5] } }, 'production.machine.drills.0'],
      ['null unde regula nu se poate refuza', { construction: { fronts: { gapMm: null } } }, 'production.construction.fronts.gapMm'],
      ['text in loc de numar', { construction: { legs: { kitchenMm: '120' } } }, 'production.construction.legs.kitchenMm'],
      ['optiune necunoscuta', { construction: { carcass: { bottom: 'ALTFEL' } } }, 'production.construction.carcass.bottom'],
      ['grupa necunoscuta', { reteta: {} }, 'production'],
      ['cheie necunoscuta', { construction: { fronts: { rostMm: 3 } } }, 'production.construction.fronts'],
      ['regula dedusa', { construction: { joints: { layout: 'GRID' } } }, 'production.construction.joints'],
      ['fata de jos a placii, care se deduce din masina', { files: { insideDown: true } }, 'production.files'],
      ['cod cu doua spatii', { lists: { codes: { SIDE_LEFT: 'LAT  ST' } } }, 'production.lists.codes.SIDE_LEFT'],
      ['cod ca formula', { lists: { codes: { SIDE_LEFT: '=1+1' } } }, 'production.lists.codes.SIDE_LEFT'],
      ['cod cu diacritice', { lists: { codes: { SIDE_LEFT: 'SPĂTE' } } }, 'production.lists.codes.SIDE_LEFT'],
      ['fel de piesa necunoscut', { lists: { codes: { ALTA: 'X' } } }, 'production.lists.codes'],
      ['prea multe burghie', { machine: { drills: Array.from({ length: 40 }, (_, i) => 1 + i / 2) } }, 'production.machine.drills'],
      ['lista goala', { machine: { drills: [] } }, 'production.machine.drills'],
      ['id de intrebare stricat', { later: ['Bands Thin'] }, 'production.later.0'],
      ['prea multe intrebari sarite', { later: Array.from({ length: 121 }, (_, i) => `q${i}`) }, 'production.later'],
      ['peste 64 KB', { later: Array.from({ length: 1200 }, () => 'x'.repeat(60)) }, 'production'],
    ];
    it.each(SECTIONS)('%s: la fel pe PATCH si pe PUT', async (_name, section, path) => {
      for (const send of [patch, put]) {
        const r = await send({ production: section });
        expect([r.status, r.code, r.json.error?.details?.issues?.map((i) => i.path)]).toEqual([400, 'QUOTING_RULES_INVALID', [path]]);
      }
      expect([db.state.writes, db.state.audit]).toEqual([0, []]);
    });

    it.each<[string, unknown]>([
      ['fara corp', undefined],
      ['fara sectiune', { unset: ['joinery.frontMm'] }],
      ['alta sectiune', { production: {}, simple: { vatRate: 0 } }],
      ['sterge o grupa intreaga', { production: {}, unset: ['construction'] }],
      ['sterge lista intrebarilor', { production: {}, unset: ['later'] }],
      ['sterge o regula care nu exista', { production: {}, unset: ['construction.fronts.rostMm'] }],
      ['sterge prin prototip', { production: {}, unset: ['construction.constructor', '__proto__.x'] }],
      ['cheie __proto__', '{"production":{"__proto__":{"gapMm":4}}}'],
      ['cheie __proto__ mai jos', '{"production":{"construction":{"__proto__":{"gapMm":4}}}}'],
    ])('PATCH, %s', async (_name, body) => {
      const r = await patch(body);
      expect([r.status, r.code, db.state.writes]).toEqual([400, 'QUOTING_RULES_INVALID', 0]);
    });

    // cateva mii de liste una in alta: putini octeti, dar destui sa umple stiva cui le parcurge
    it.each([1_500, 3_000, 6_000, 45_000])('%i de liste una in alta → 400 pe amandoua rutele, oriunde ar fi in corp', async (levels) => {
      const deep = '['.repeat(levels) + ']'.repeat(levels);
      const sent: [string, typeof patch][] = [
        [`{"production":${deep}}`, patch], [`{"production":${deep}}`, put],
        [`{"production":{"construction":{"fronts":${deep}}}}`, patch], [`{"production":{"construction":{"fronts":${deep}}}}`, put],
        [`{"production":{},"unset":${deep}}`, patch], [`{"production":{},"later":${deep}}`, patch], [`{"production":{"later":${deep}}}`, patch],
        ...Object.keys(newFirmSections()).map((section): [string, typeof patch] => [`{"${section}":${deep}}`, put]),
        [`{"simple":{"markup":${deep}}}`, put], [`{"advanced":{"hingesByHeight":${deep}}}`, put], [`{"document":{"terms":${deep}}}`, put],
      ];
      for (const [body, send] of sent) {
        const r = await send(body);
        expect([body.slice(0, 60), r.status, r.code]).toEqual([body.slice(0, 60), 400, 'QUOTING_RULES_INVALID']);
      }
      expect([db.state.writes, db.state.audit]).toEqual([0, []]);
    });
  });

  describe('un numar salvat inainte ca limita lui sa se stranga', () => {
    // cel mai mare numar care se poate scrie azi
    const { joinery, construction } = productionRulesSchema.shape;
    const LIMIT = { front: joinery.unwrap().shape.frontMm.unwrap().maxValue!, gap: construction.unwrap().shape.fronts.unwrap().shape.gapMm.unwrap().maxValue! };
    const OLD = { ...ANSWERS, joinery: { frontMm: LIMIT.front + 50 }, construction: { ...ANSWERS.construction, fronts: { gapMm: LIMIT.gap + 7 } } };
    const today = { ...ANSWERS, joinery: { frontMm: LIMIT.front }, construction: { ...ANSWERS.construction, fronts: { gapMm: LIMIT.gap } } };

    it('se citeste la limita de azi si nu opreste nicio alta salvare: alt raspuns, alta sectiune, toata sectiunea', async () => {
      store(structuredClone(OLD));
      expect([await answers(), db.state.writes]).toEqual([today, 0]);
      const one = await patch({ production: { hinges: { endMm: 90 } } });
      expect([one.status, one.json.sections.production]).toEqual([200, { ...today, hinges: { endMm: 90 } }]);
      store(structuredClone(OLD));
      const { simple } = (await read()).sections;
      expect([(await oldTab({ simple })).status, (db.state.row as Rec).production]).toEqual([200, today]);
      store(structuredClone(OLD));
      expect((await put({ production: await answers() })).status).toBe(200);
    });

    it('trimis acum, acelasi numar se refuza, cu drumul lui', async () => {
      store(structuredClone(OLD));
      for (const send of [patch, put]) {
        const r = await send({ production: { joinery: OLD.joinery } });
        expect([r.status, r.code, r.json.error?.details?.issues?.map((i) => i.path)]).toEqual([400, 'QUOTING_RULES_INVALID', ['production.joinery.frontMm']]);
      }
      expect(db.state.writes).toBe(0);
    });
  });

  it('toate raspunsurile propuse, dintr-o apasare: se salveaza, iar o a doua trimitere nu mai schimba nimic', async () => {
    store({});
    const { body } = production.agreeAll(production.firmRules({}));
    const saved = await patch(body);
    expect(saved.status).toBe(200);
    expect(production.questionProgress(production.firmRules(saved.json.sections.production), production.QUESTIONS).open).toBe(0);
    expect((await patch(body)).json.sections).toEqual(saved.json.sections);
    // randul intreg ramane bun pentru orice salvare de dupa aceea
    expect(quotingRuleSectionsSchema.safeParse(saved.json.sections).success).toBe(true);
  });
});
