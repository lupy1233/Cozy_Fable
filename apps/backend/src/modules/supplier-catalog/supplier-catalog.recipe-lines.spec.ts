/* OR-3 runda 6, fara baza de date:
   - admin-platform-recipes-push-firms-over-max-recipe-lines: Admin nu poate duce retetele platformei atat de sus incat o
     firma cu QUOTING_RECIPES_MAX coduri × QUOTING_RECIPE_LINES_MAX linii sa treaca de MAX_RECIPE_LINES (409).
   - unknown-role-check-accepts-cant-roles-never-priced: liniile pe rolurile de cant sunt refuzate (400 UNKNOWN_ROLE). */
import { ConflictException, BadRequestException } from '@nestjs/common';
import { MAX_RECIPE_LINES, PLATFORM_ROLES, RECIPES_FURNITURE, RECIPES_V1, RECIPES_V2_ADDITIONS } from '@marketplace/pricing';
import { QUOTING_RECIPES_MAX, QUOTING_RECIPE_LINES_MAX } from '@marketplace/shared';
import type { PrismaService } from '../../infra/prisma/prisma.service';
import { recipeInputOrBadRequest } from '../quoting/quoting.helpers';
import { SupplierCatalogService } from './supplier-catalog.service';

type Row = { id: string; companyId: null; code: string; appliesTo: string; recipeSet: 'v1' | 'v2'; lines: unknown[]; isActive: boolean };
const linie = (componentRole = 'HINGE') => ({ componentRole, qty: 1, driver: 'CABINET', missingPolicy: 'WARN_EXCLUDE' });
const linii = (n: number) => Array.from({ length: n }, () => linie());
const REZERVA = QUOTING_RECIPES_MAX * QUOTING_RECIPE_LINES_MAX;
/* OR-P: retetele mobilierului (8 linii) intra in ambele seturi */
const COD_V1 = [...RECIPES_V1, ...RECIPES_FURNITURE].reduce((s, r) => s + r.lines.length, 0);
const COD_V2 = COD_V1 + RECIPES_V2_ADDITIONS.reduce((s, r) => s + r.lines.length, 0);
/* cate linii mai poate adauga platforma (pe setul v2, cel mai mare) */
const LOC = MAX_RECIPE_LINES - REZERVA - COD_V2;

function harness(rows: Row[]) {
  const scrieri: string[] = [];
  const blocari: string[] = [];
  const tx = {
    $queryRaw: jest.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => { blocari.push(strings.join('?') + JSON.stringify(values)); return [{}]; }),
    quantityRecipe: {
      findMany: jest.fn(async () => rows.map(({ code, appliesTo, recipeSet, lines, isActive }) => ({ code, appliesTo, recipeSet, lines, isActive }))),
      findFirst: jest.fn(async ({ where }: { where: { code: string; recipeSet: string } }) => rows.find((r) => r.code === where.code && r.recipeSet === where.recipeSet) ?? null),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: Partial<Row> }) => {
        scrieri.push(`update ${where.id}`);
        const r = rows.find((x) => x.id === where.id)!;
        Object.assign(r, data);
        return r;
      }),
      create: jest.fn(async ({ data }: { data: Omit<Row, 'id'> }) => {
        const r = { id: `n${rows.length}`, ...data } as Row;
        scrieri.push(`create ${r.code}`);
        rows.push(r);
        return r;
      }),
    },
  };
  const prisma = { $transaction: jest.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)) } as unknown as PrismaService;
  return { svc: new SupplierCatalogService(prisma), scrieri, blocari, rows };
}
const rand = (code: string, n: number, recipeSet: 'v1' | 'v2' = 'v2', isActive = true): Row =>
  ({ id: code, companyId: null, code, appliesTo: 'X', recipeSet, lines: linii(n), isActive });
const body = (code: string, n: number, recipeSet: 'v1' | 'v2' = 'v2', isActive = true) =>
  ({ code, appliesTo: 'X', recipeSet, lines: linii(n), isActive });
const err = async (p: Promise<unknown>) => p.then(() => null, (e: unknown) => e);

describe('admin-platform-recipes-push-firms-over-max-recipe-lines (runda 6)', () => {
  it('cifrele: platforma din cod are 73 de linii (65 + 8 ale mobilierului, OR-P), rezerva firmei 5.000, limita 6.000 → loc de 927 de linii', () => {
    expect([COD_V2, REZERVA, MAX_RECIPE_LINES, LOC]).toEqual([73, 5_000, 6_000, 927]);
  });

  it('exact pana la limita trece; o linie peste → 409 PLAN_LIMIT_REACHED, fara scriere', async () => {
    const h = harness([rand('A.r', LOC - 50)]);
    await expect(h.svc.upsertRecipe(body('B.r', 50))).resolves.toMatchObject({ code: 'B.r', status: 'ACTIVE' });
    const e = await err(h.svc.upsertRecipe(body('C.r', 1)));
    expect(e).toBeInstanceOf(ConflictException);
    expect((e as ConflictException).getResponse()).toEqual({
      code: 'PLAN_LIMIT_REACHED', message: 'Platform recipe lines limit reached',
      details: { reason: 'PLATFORM_RECIPE_LINES', recipeSet: 'v2', platformLines: COD_V2 + LOC + 1, reserved: REZERVA, limit: MAX_RECIPE_LINES },
    });
    expect(h.scrieri).toEqual(['create B.r']);
    /* fiecare scriere a luat blocarea platformei */
    expect(h.blocari).toHaveLength(2);
    expect(h.blocari.every((b) => b.includes('pg_advisory_xact_lock') && b.includes('quoting_recipes:platform'))).toBe(true);
  });

  it('randul inlocuit se numara o singura data (si cel care inlocuieste o reteta din cod)', async () => {
    /* la limita exact; un cod are cel mult QUOTING_RECIPE_LINES_MAX linii (schema) */
    const h = harness([rand('A.r', LOC - 50), rand('B.r', 50)]);
    /* B.r rescris cu tot atatea linii: acelasi total */
    await expect(h.svc.upsertRecipe(body('B.r', 50))).resolves.toMatchObject({ code: 'B.r' });
    /* acelasi cod si in setul v1: la proiectele v2 randul v2 il bate (o singura data), la v1 e sub limita → trece */
    await expect(h.svc.upsertRecipe(body('B.r', 50, 'v1'))).resolves.toMatchObject({ code: 'B.r' });
    /* o reteta din cod suprascrisa cu tot atatea linii cat avea: acelasi total */
    const v1 = RECIPES_V1[0];
    await expect(h.svc.upsertRecipe({ ...body(v1.code, v1.lines.length, 'v1'), appliesTo: v1.appliesTo })).resolves.toMatchObject({ code: v1.code });
    /* cu o linie in plus: peste */
    expect(await err(h.svc.upsertRecipe({ ...body(v1.code, v1.lines.length + 1, 'v1'), appliesTo: v1.appliesTo }))).toBeInstanceOf(ConflictException);
  });

  it('se numara maximul dintre setul v1 si v2 (un rand v1 intra in amandoua)', async () => {
    const h = harness([rand('A.r', LOC, 'v1')]);
    expect(await err(h.svc.upsertRecipe(body('B.r', 1, 'v2')))).toBeInstanceOf(ConflictException);
    expect(await err(h.svc.upsertRecipe(body('B.r', 1, 'v1')))).toBeInstanceOf(ConflictException);
  });

  it('maximul: un rand v1 mai mare decat geamanul lui v2 numara la proiectele v1', async () => {
    /* v2 = COD_V2 + (LOC - 1) + 1 = limita exact; v1 = COD_V1 + (LOC - 1) */
    expect(COD_V1).toBeGreaterThan(16);
    const h = harness([rand('X.r', LOC - 1, 'v1'), rand('B.r', 1, 'v2')]);
    /* B.r pe v1 cu 50 de linii: la v2 tot randul v2 (1 linie) conteaza, la v1 cele 50 → v1 peste limita */
    const e = await err(h.svc.upsertRecipe(body('B.r', 50, 'v1')));
    expect(e).toBeInstanceOf(ConflictException);
    expect(((e as ConflictException).getResponse() as { details: { platformLines: number; recipeSet: string } }).details).toMatchObject({ recipeSet: 'v1', platformLines: COD_V1 + LOC - 1 + 50 });
  });

  it('runda 7: fiecare set separat — cu v2 deja peste limita, setul v1 nu mai poate creste peste ea', async () => {
    /* stare veche, peste limita pe v2: v1 = 960 de linii rezolvate, v2 = 1.100 (randuri scrise inainte de garda) */
    const V1 = 960 - COD_V1;
    const h = harness([rand('V1.r', V1, 'v1'), rand('V2.r', 1_100 - COD_V2 - V1 - 1, 'v2'), rand('C.r', 1, 'v2')]);
    /* C.r pe v1 cu 50 de linii: la v2 tot geamanul lui (1 linie) conteaza, deci maximul (1.100) nu creste — dar v1 trece de
       la 960 la 1.010, peste limita (1.000): refuzat */
    const e = await err(h.svc.upsertRecipe(body('C.r', 50, 'v1')));
    expect(e).toBeInstanceOf(ConflictException);
    expect(((e as ConflictException).getResponse() as { details: unknown }).details).toMatchObject({ recipeSet: 'v1', platformLines: 1_010 });
    expect(h.scrieri).toEqual([]);
    /* pana la limita, v1 poate creste (1.000); v2, peste limita, poate doar scadea */
    await expect(h.svc.upsertRecipe(body('C.r', 40, 'v1'))).resolves.toMatchObject({ code: 'C.r' });
    expect(await err(h.svc.upsertRecipe(body('C.r', 2, 'v2')))).toBeInstanceOf(ConflictException);
    await expect(h.svc.upsertRecipe(body('V2.r', 10, 'v2'))).resolves.toMatchObject({ code: 'V2.r' });
  });

  it('un rand inactiv scoate liniile; o stare deja peste limita se poate repara (scrierea care nu creste trece)', async () => {
    const h = harness([rand('A.r', LOC), rand('B.r', 40), rand('C.r', 40)]);   // 80 de linii peste limita (randuri vechi)
    expect(await err(h.svc.upsertRecipe(body('D.r', 1)))).toBeInstanceOf(ConflictException);
    /* fiecare pas scade numarul, dar starea ramane peste limita: trece */
    await expect(h.svc.upsertRecipe(body('B.r', 40, 'v2', false))).resolves.toMatchObject({ status: 'INACTIVE' });
    await expect(h.svc.upsertRecipe(body('C.r', 10))).resolves.toMatchObject({ status: 'ACTIVE' });
    expect(await err(h.svc.upsertRecipe(body('C.r', 11)))).toBeInstanceOf(ConflictException);   // creste, peste limita
    await expect(h.svc.upsertRecipe(body('C.r', 10, 'v2', false))).resolves.toMatchObject({ status: 'INACTIVE' });
    /* acum la limita exact; un rand nou inactiv nu adauga nimic */
    await expect(h.svc.upsertRecipe(body('D.r', 50, 'v2', false))).resolves.toMatchObject({ status: 'INACTIVE' });
    expect(await err(h.svc.upsertRecipe(body('D.r', 1)))).toBeInstanceOf(ConflictException);
  });
});

describe('unknown-role-check-accepts-cant-roles-never-priced (runda 6)', () => {
  const CANT = Object.keys(PLATFORM_ROLES).filter((r) => PLATFORM_ROLES[r].list === 'cant');

  it('rolurile de cant sunt EDGE_BAND_THIN si EDGE_BAND_THICK; nicio reteta a platformei nu le foloseste', () => {
    expect(CANT.sort()).toEqual(['EDGE_BAND_THICK', 'EDGE_BAND_THIN']);
    for (const r of [...RECIPES_V1, ...RECIPES_V2_ADDITIONS]) {
      expect(() => recipeInputOrBadRequest({ code: r.code, appliesTo: r.appliesTo, recipeSet: r.recipeSet, lines: r.lines })).not.toThrow();
    }
  });

  it.each(['EDGE_BAND_THIN', 'EDGE_BAND_THICK', 'PRODUCT_SOFA', 'PRODUCT_WASHBASIN'])('%s → 400 UNKNOWN_ROLE; allowed fara rolurile de cant si de produse (OR-P)', (rol) => {
    let e: unknown;
    try { recipeInputOrBadRequest({ code: 'X.r', appliesTo: 'X', recipeSet: 'v2', lines: [linie('HINGE'), linie(rol)] }); } catch (x) { e = x; }
    expect(e).toBeInstanceOf(BadRequestException);
    const r = (e as BadRequestException).getResponse() as { code: string; details: { field: string; reason: string; allowed: string[] } };
    expect(r.code).toBe('VALIDATION_ERROR');
    expect(r.details).toMatchObject({ field: 'lines.1.componentRole', reason: 'UNKNOWN_ROLE' });
    expect(r.details.allowed).toContain('HINGE');
    expect(r.details.allowed.filter((a) => CANT.includes(a))).toEqual([]);
    const PRODUSE = Object.keys(PLATFORM_ROLES).filter((k) => PLATFORM_ROLES[k].list === 'produse');
    expect(PRODUSE).toHaveLength(4);
    expect(r.details.allowed.filter((a) => PRODUSE.includes(a))).toEqual([]);
    expect(r.details.allowed).toHaveLength(Object.keys(PLATFORM_ROLES).length - CANT.length - PRODUSE.length);
  });

  it('Admin: o linie pe un rol de cant e refuzata inainte de tranzactie', async () => {
    const h = harness([]);
    const e = await err(h.svc.upsertRecipe({ code: 'X.r', appliesTo: 'X', recipeSet: 'v2', lines: [linie('EDGE_BAND_THIN')] }));
    expect(e).toBeInstanceOf(BadRequestException);
    expect(h.blocari).toEqual([]);
  });
});
