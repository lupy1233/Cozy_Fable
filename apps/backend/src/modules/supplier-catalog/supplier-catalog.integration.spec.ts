import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { ERROR_CODES } from '@marketplace/shared';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { testDatabaseUrl } from '../../test/db-guard';
import { CATALOG_CSV_COLUMNS, CatalogImportService, type ImportDiffEntry, type ImportScope } from './catalog-import.service';
import { SupplierCatalogService } from './supplier-catalog.service';

// D-OR-10 pe PostgreSQL real: orice schimbare de pret trece prin lotul „previzualizare → aplicare”
// (catalogul comun din Admin si importul CSV al firmei), cu amprenta care refuza aplicarea peste un catalog schimbat.
jest.setTimeout(120_000);
const url = testDatabaseUrl();
(url ? describe : describe.skip)('Catalog import (OR-3, D-OR-10) against PostgreSQL', () => {
  const prisma = new PrismaService(url ? { datasources: { db: { url } } } : undefined);
  const admin = new SupplierCatalogService(prisma);
  const imports = new CatalogImportService(prisma);
  const tag = randomUUID().slice(0, 8);
  const S = `Furnizor ${tag}`;
  const S2 = `Furnizor2 ${tag}`;
  const PLATFORM: ImportScope = { kind: 'PLATFORM' };
  const users: string[] = [];
  const companies: string[] = [];
  const H = CATALOG_CSV_COLUMNS.join(';');
  // un rand CSV in ordinea coloanelor (gol = nespecificat)
  const line = (v: Partial<Record<(typeof CATALOG_CSV_COLUMNS)[number], string>>) => CATALOG_CSV_COLUMNS.map((c) => v[c] ?? '').join(';');
  const ours = (diff: ImportDiffEntry[]) => diff.filter((d) => d.key.supplierName.endsWith(tag));
  const httpError = async (p: Promise<unknown>) => {
    try {
      await p;
    } catch (e) {
      const r = (e as BadRequestException | ConflictException).getResponse() as { code: string; details?: Record<string, unknown> };
      return { status: (e as BadRequestException).getStatus(), ...r };
    }
    throw new Error('expected an HTTP error');
  };
  let adminId = '';
  let itemA = '';

  beforeAll(async () => {
    const u = await prisma.user.create({ data: { email: `${randomUUID()}@example.invalid`, name: 'OR-3 admin', role: 'ADMIN', passwordHash: 'test' } });
    users.push(u.id);
    adminId = u.id;
    const a = await admin.create(adminId, { roleCode: 'HINGE', group: 'HARDWARE', supplierName: S, supplierCode: 'A-1', nameRo: 'Balama test', unit: 'PIECE', listPrice: 10, currency: 'RON' });
    itemA = a.id;
    await admin.create(adminId, { roleCode: 'HINGE', group: 'HARDWARE', supplierName: S, supplierCode: 'D-1', nameRo: '=Formula in nume', unit: 'PIECE', listPrice: 2.5, currency: 'RON' });
  });

  afterAll(async () => {
    await prisma.company.deleteMany({ where: { id: { in: companies } } });
    await prisma.supplierCatalogItem.deleteMany({ where: { supplierName: { in: [S, S2] } } });
    await prisma.catalogImportBatch.deleteMany({ where: { createdByUserId: { in: users } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.$disconnect();
  });

  it('o editare manuala din Admin lasa un lot MANUAL aplicat; articolul nou e „de verificat”', async () => {
    const a = await prisma.supplierCatalogItem.findUniqueOrThrow({ where: { id: itemA } });
    expect(a.priceStatus).toBe('ESTIMATED');
    expect(a.priceSource).toBe('MANUAL');
    const b = await prisma.catalogImportBatch.findUniqueOrThrow({ where: { id: a.lastImportBatchId as string } });
    expect(b).toMatchObject({ source: 'MANUAL', status: 'APPLIED', companyId: null, createdByUserId: adminId });
    const upd = await admin.update(adminId, itemA, { listPrice: 11 });
    expect(upd).toMatchObject({ price: 11, status: 'CONFIRMED', priceSource: 'MANUAL' });
    const a2 = await prisma.supplierCatalogItem.findUniqueOrThrow({ where: { id: itemA } });
    expect(a2.lastImportBatchId).not.toBe(a.lastImportBatchId);
  });

  it('rolurile spun cate articole active cu pret au (pagina Admin arata ce lipseste)', async () => {
    const count = async () => (await admin.roles()).find((r) => r.code === 'HINGE')!.activeItems;
    const before = await count();
    const x = await admin.create(adminId, { roleCode: 'HINGE', group: 'HARDWARE', supplierName: S, supplierCode: 'CNT-1', nameRo: 'Numarat', unit: 'PIECE', listPrice: 1, currency: 'RON' });
    expect(await count()).toBe(before + 1);
    await admin.update(adminId, x.id, { isActive: false });
    expect(await count()).toBe(before);
    await prisma.supplierCatalogItem.delete({ where: { id: x.id } });
  });

  it('previzualizarea arata CREATE / UPDATE / UNCHANGED / ERROR; aplicarea scrie pretul, starea si lotul', async () => {
    const csv = [
      H,
      line({ supplierName: S, supplierCode: 'A-1', listPrice: '12,75', currency: 'RON', sourceUrl: 'https://example.com/a-1' }), // UPDATE (virgula zecimala)
      line({ supplierName: S, supplierCode: 'B-1', nameRo: 'Glisiera "test"; 45 cm', roleCode: 'HINGE', group: 'HARDWARE', unit: 'PIECE', listPrice: '1.234,5', currency: 'RON' }), // CREATE
      line({ supplierName: S, supplierCode: 'D-1', listPrice: '2,5', currency: 'RON' }), // UNCHANGED
      line({ supplierName: S, supplierCode: 'E-1', nameRo: 'Fara rol', group: 'HARDWARE', unit: 'PIECE', listPrice: '3', currency: 'RON' }), // ERROR: rol lipsa
      line({ supplierName: S, supplierCode: 'F-1', listPrice: '3', currency: 'USD' }), // ERROR: moneda
      line({ supplierName: S, supplierCode: 'D-1', listPrice: '9', currency: 'RON' }), // ERROR: dublura
    ]
      .join('\r\n')
      .replace('Glisiera "test"; 45 cm', '"Glisiera ""test""; 45 cm"');
    const p = await imports.preview(PLATFORM, adminId, csv, 'test.csv');
    expect(p.status).toBe('PREVIEW');
    expect(p.summary).toEqual({ rows: 6, create: 1, update: 1, unchanged: 1, error: 3, priceChanges: 1 });
    expect(p.diff.map((d) => d.action)).toEqual(['UPDATE', 'CREATE', 'UNCHANGED', 'ERROR', 'ERROR', 'ERROR']);
    expect(p.diff[0]).toMatchObject({ rowNo: 2, target: 'SUPPLIER_ITEM', targetId: itemA, before: { price: 11, currency: 'RON' } });
    expect(p.diff[0].changes).toEqual(expect.arrayContaining(['price', 'sourceUrl']));
    expect(p.diff[3].errors.join(' ')).toMatch(/roleCode is required/);
    expect(p.diff[4].errors.join(' ')).toMatch(/currency/);
    expect(p.diff[5].errors.join(' ')).toMatch(/duplicate/);
    // nimic nu s-a schimbat la previzualizare
    expect(Number((await prisma.supplierCatalogItem.findUniqueOrThrow({ where: { id: itemA } })).listPrice)).toBe(11);

    const r = await imports.apply(PLATFORM, adminId, p.id);
    expect(r).toEqual({ id: p.id, status: 'APPLIED', count: 2 });
    const a = await prisma.supplierCatalogItem.findUniqueOrThrow({ where: { id: itemA } });
    expect(Number(a.listPrice)).toBe(12.75);
    expect(a).toMatchObject({ priceStatus: 'LIST', priceSource: 'FILE_IMPORT', sourceUrl: 'https://example.com/a-1', lastImportBatchId: p.id });
    const b = await prisma.supplierCatalogItem.findFirstOrThrow({ where: { supplierName: S, supplierCode: 'B-1' } });
    expect(b).toMatchObject({ nameRo: 'Glisiera "test"; 45 cm', priceStatus: 'ESTIMATED', priceSource: 'FILE_IMPORT', lastImportBatchId: p.id });
    expect(Number(b.listPrice)).toBe(1234.5);
    const batch = await prisma.catalogImportBatch.findUniqueOrThrow({ where: { id: p.id } });
    expect(batch).toMatchObject({ status: 'APPLIED', appliedByUserId: adminId });

    // a doua aplicare a aceluiasi lot → 409
    const again = await httpError(imports.apply(PLATFORM, adminId, p.id));
    expect(again).toMatchObject({ status: 409, code: ERROR_CODES.CATALOG_IMPORT_STALE });
  });

  it('catalogul schimbat intre previzualizare si aplicare → 409 CATALOG_IMPORT_STALE, nimic aplicat', async () => {
    const p = await imports.preview(PLATFORM, adminId, [H, line({ supplierName: S, supplierCode: 'A-1', listPrice: '13', currency: 'RON' })].join('\n'), null);
    expect(p.summary).toMatchObject({ update: 1 });
    await admin.update(adminId, itemA, { listPrice: 14 });
    const res = await httpError(imports.apply(PLATFORM, adminId, p.id));
    expect(res).toMatchObject({ status: 409, code: ERROR_CODES.CATALOG_IMPORT_STALE });
    expect(Number((await prisma.supplierCatalogItem.findUniqueOrThrow({ where: { id: itemA } })).listPrice)).toBe(14);
    expect((await prisma.catalogImportBatch.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('PREVIEW');
    // lotul ramas se poate renunta; dupa renuntare nu se mai aplica
    expect(await imports.discard(PLATFORM, p.id)).toEqual({ id: p.id, status: 'DISCARDED' });
    expect(await httpError(imports.apply(PLATFORM, adminId, p.id))).toMatchObject({ status: 409, code: ERROR_CODES.CATALOG_IMPORT_STALE });
  });

  it('exportul se reimporta fara schimbari (inclusiv celula protejata la formule)', async () => {
    const csv = await imports.exportCsv(PLATFORM);
    expect(csv).toContain("'=Formula in nume");
    const p = await imports.preview(PLATFORM, adminId, csv, 'export.csv');
    const mine = ours(p.diff);
    expect(mine.length).toBe(3);
    expect(mine.map((d) => [d.key.supplierCode, d.action])).toEqual(expect.arrayContaining([['A-1', 'UNCHANGED'], ['B-1', 'UNCHANGED'], ['D-1', 'UNCHANGED']]));
    await imports.discard(PLATFORM, p.id);
  });

  it('antetul gresit, fisierul gol sau ghilimelele neinchise → 400 CATALOG_IMPORT_INVALID', async () => {
    const bad = await httpError(imports.preview(PLATFORM, adminId, 'supplierName;supplierCode;pret\nX;1;2', null));
    expect(bad).toMatchObject({ status: 400, code: ERROR_CODES.CATALOG_IMPORT_INVALID });
    expect(bad.details).toMatchObject({ unknown: ['pret'], missing: ['listPrice', 'currency'] });
    expect(await httpError(imports.preview(PLATFORM, adminId, H, null))).toMatchObject({ status: 400, code: ERROR_CODES.CATALOG_IMPORT_INVALID });
    expect(await httpError(imports.preview(PLATFORM, adminId, `${H}\n"${S};A-1;;;;;;1;RON;;;`, null))).toMatchObject({ status: 400, code: ERROR_CODES.CATALOG_IMPORT_INVALID });
  });

  it("firma: separator ',', bifa cu pretul ei, articol propriu; acelasi pret de lista nu creeaza un pret al firmei", async () => {
    const c = await prisma.company.create({
      data: { name: `OR-3 import ${tag}`, cui: randomUUID(), regComNumber: 'test', addressText: 'test', county: 'test', city: 'test', lat: 44.4, lng: 26.1, status: 'APPROVED' },
    });
    companies.push(c.id);
    const scope: ImportScope = { kind: 'COMPANY', companyId: c.id };
    const H2 = CATALOG_CSV_COLUMNS.join(',');
    const csv = [
      H2,
      `"${S}",A-1,,,,,,"9,99",RON,,,`, // bifa noua cu pretul firmei
      `"${S}",D-1,,,,,,2.5,RON,,,`, // bifa noua la pretul de lista: fara pret al firmei
      `"${S2}",P-1,"Maner, propriu",,HINGE,HARDWARE,PIECE,7.5,RON,,,`, // articol propriu
    ].join('\n');
    const p = await imports.preview(scope, adminId, csv, 'firma.csv');
    expect(p.diff.map((d) => [d.target, d.action])).toEqual([
      ['SELECTION', 'CREATE'],
      ['SELECTION', 'CREATE'],
      ['COMPANY_ITEM', 'CREATE'],
    ]);
    expect(p.diff[1].changes).toEqual(['select']);
    await imports.apply(scope, adminId, p.id);
    const sels = await prisma.companyCatalogSelection.findMany({ where: { companyId: c.id }, include: { supplierItem: true } });
    const selA = sels.find((s) => s.supplierItem.supplierCode === 'A-1')!;
    const selD = sels.find((s) => s.supplierItem.supplierCode === 'D-1')!;
    expect(Number(selA.priceOverride)).toBe(9.99);
    expect(selA).toMatchObject({ priceStatus: 'CONFIRMED', priceSource: 'FILE_IMPORT', lastImportBatchId: p.id });
    expect(selD.priceOverride).toBeNull();
    expect(selD.lastImportBatchId).toBe(p.id);
    const own = await prisma.companyCatalogItem.findFirstOrThrow({ where: { companyId: c.id, supplierCode: 'P-1' } });
    expect(own).toMatchObject({ nameRo: 'Maner, propriu', priceStatus: 'CONFIRMED', lastImportBatchId: p.id });
    // catalogul comun nu se schimba din importul firmei
    expect(Number((await prisma.supplierCatalogItem.findUniqueOrThrow({ where: { id: itemA } })).listPrice)).toBe(14);

    // exportul firmei se reimporta fara schimbari
    const back = await imports.preview(scope, adminId, await imports.exportCsv(scope), 'firma-export.csv');
    expect(back.diff.map((d) => [d.key.supplierCode, d.action]).sort()).toEqual([['A-1', 'UNCHANGED'], ['D-1', 'UNCHANGED'], ['P-1', 'UNCHANGED']]);
    // un lot al firmei nu se vede si nu se aplica din alt scop
    expect(await httpError(imports.apply(PLATFORM, adminId, back.id))).toMatchObject({ status: 404 });
  });

  /* ------------------------------ reparatiile dupa review (2026-12-10) ------------------------------ */
  async function company(name: string): Promise<ImportScope> {
    const c = await prisma.company.create({
      data: { name: `OR-3 ${name} ${tag}`, cui: randomUUID(), regComNumber: 'test', addressText: 'test', county: 'test', city: 'test', lat: 44.4, lng: 26.1, status: 'APPROVED' },
    });
    companies.push(c.id);
    return { kind: 'COMPANY', companyId: c.id };
  }
  const csvOf = (...rows: string[]) => [H, ...rows].join('\n');

  it('catalog-unit-1: Admin refuza unitatea / grupa pe care motorul nu le citeste; CSV: CREATE gresit → ERROR, schimbare valida → aplicata', async () => {
    const base = { supplierName: S, nameRo: 'Test forma', listPrice: 5, currency: 'RON' as const };
    expect(await httpError(admin.create(adminId, { ...base, supplierCode: 'U-1', roleCode: 'CARCASS_SHEET', group: 'SHEET', unit: 'M2' }))).toMatchObject({ status: 400, code: ERROR_CODES.VALIDATION_ERROR, details: { field: 'unit' } });
    expect(await httpError(admin.create(adminId, { ...base, supplierCode: 'U-2', roleCode: 'HINGE', group: 'SHEET', unit: 'SHEET' }))).toMatchObject({ status: 400, details: { field: 'group' } });
    expect(await httpError(admin.update(adminId, itemA, { group: 'SHEET', unit: 'SHEET' }))).toMatchObject({ status: 400, details: { field: 'group' } });
    const g = await admin.create(adminId, { ...base, supplierCode: 'G-1', roleCode: 'HINGE', group: 'HARDWARE', unit: 'PIECE' });

    const p = await imports.preview(PLATFORM, adminId, csvOf(
      line({ supplierName: S, supplierCode: 'U-3', nameRo: 'Placa pe m2', roleCode: 'CARCASS_SHEET', group: 'SHEET', unit: 'M2', listPrice: '100', currency: 'RON' }),
      line({ supplierName: S, supplierCode: 'U-4', nameRo: 'Front MDF', roleCode: 'FRONT_MATERIAL', group: 'MDF_FINISHED', unit: 'M2', listPrice: '80', currency: 'RON' }),
      line({ supplierName: S, supplierCode: 'A-1', group: 'SHEET', unit: 'SHEET', listPrice: '14', currency: 'RON' }),
      line({ supplierName: S, supplierCode: 'G-1', unit: 'SET', listPrice: '5', currency: 'RON' }),
    ), null);
    expect(p.diff.map((d) => d.action)).toEqual(['ERROR', 'CREATE', 'ERROR', 'UPDATE']);
    expect(p.diff[0].errors.join(' ')).toMatch(/unit M2 does not fit group SHEET/);
    expect(p.diff[2].errors.join(' ')).toMatch(/HINGE belongs to group HARDWARE/);
    expect(p.diff[3].changes).toEqual(['unit']);
    await imports.apply(PLATFORM, adminId, p.id);
    expect((await prisma.supplierCatalogItem.findUniqueOrThrow({ where: { id: g.id } })).unit).toBe('SET');
    expect((await prisma.supplierCatalogItem.findUniqueOrThrow({ where: { id: itemA } })).group).toBe('HARDWARE');
  });

  it('firma: rol / grupa / unitate pe un articol comun → ERROR; pe articolul propriu: schimbarea valida (si nameEn) se aplica, cea invalida → ERROR', async () => {
    const scope = await company('forma');
    const own = await imports.preview(scope, adminId, csvOf(line({ supplierName: S2, supplierCode: 'P-2', nameRo: 'Maner propriu', roleCode: 'HINGE', group: 'HARDWARE', unit: 'PIECE', listPrice: '5', currency: 'RON' })), null);
    await imports.apply(scope, adminId, own.id);
    const p = await imports.preview(scope, adminId, csvOf(
      line({ supplierName: S, supplierCode: 'A-1', unit: 'SET', listPrice: '14', currency: 'RON' }),
      line({ supplierName: S2, supplierCode: 'P-2', nameEn: 'Own handle', unit: 'SET', listPrice: '5', currency: 'RON' }),
    ), null);
    expect(p.diff.map((d) => [d.target, d.action])).toEqual([['SELECTION', 'ERROR'], ['COMPANY_ITEM', 'UPDATE']]);
    expect(p.diff[0].errors.join(' ')).toMatch(/can only be changed by the platform/);
    expect(p.diff[1].changes).toEqual(expect.arrayContaining(['unit', 'nameEn']));
    await imports.apply(scope, adminId, p.id);
    const row = await prisma.companyCatalogItem.findFirstOrThrow({ where: { companyId: (scope as { companyId: string }).companyId, supplierCode: 'P-2' } });
    expect([row.unit, row.nameEn, row.priceStatus]).toEqual(['SET', 'Own handle', 'CONFIRMED']);
    const bad = await imports.preview(scope, adminId, csvOf(line({ supplierName: S2, supplierCode: 'P-2', group: 'SHEET', unit: 'SHEET', listPrice: '5', currency: 'RON' })), null);
    expect(bad.diff[0]).toMatchObject({ action: 'ERROR', target: 'COMPANY_ITEM' });
    await imports.discard(scope, bad.id);
  });

  it('selectia: pretul de lista schimbat intre previzualizare si aplicare → 409 STALE (amprenta include pretul comun)', async () => {
    const scope = await company('stale');
    const d1 = await prisma.supplierCatalogItem.findFirstOrThrow({ where: { supplierName: S, supplierCode: 'D-1' } });
    const sel = await imports.preview(scope, adminId, csvOf(line({ supplierName: S, supplierCode: 'D-1', listPrice: d1.listPrice!.toString().replace('.', ','), currency: 'RON' })), null);
    await imports.apply(scope, adminId, sel.id);
    // actualizarea reusita a unei selectii existente (drumul obisnuit al firmei): pretul ei si bifa „Activ”
    const own = await imports.preview(scope, adminId, csvOf(line({ supplierName: S, supplierCode: 'D-1', listPrice: '3', currency: 'RON', isActive: 'false' })), null);
    expect(own.diff[0]).toMatchObject({ target: 'SELECTION', action: 'UPDATE' });
    expect(own.diff[0].changes).toEqual(expect.arrayContaining(['price', 'isActive']));
    await imports.apply(scope, adminId, own.id);
    const updated = await prisma.companyCatalogSelection.findFirstOrThrow({ where: { companyId: (scope as { companyId: string }).companyId, supplierItemId: d1.id } });
    expect([Number(updated.priceOverride), updated.priceStatus, updated.priceSource, updated.lastImportBatchId, updated.isActive]).toEqual([3, 'CONFIRMED', 'FILE_IMPORT', own.id, false]);
    const p = await imports.preview(scope, adminId, csvOf(line({ supplierName: S, supplierCode: 'D-1', listPrice: '3,5', currency: 'RON' })), null);
    expect(p.diff[0]).toMatchObject({ target: 'SELECTION', action: 'UPDATE', changes: ['price'] });
    await admin.update(adminId, d1.id, { listPrice: 2.75 });
    expect(await httpError(imports.apply(scope, adminId, p.id))).toMatchObject({ status: 409, code: ERROR_CODES.CATALOG_IMPORT_STALE });
    const row = await prisma.companyCatalogSelection.findFirstOrThrow({ where: { companyId: (scope as { companyId: string }).companyId, supplierItemId: d1.id } });
    expect([Number(row.priceOverride), row.lastImportBatchId]).toEqual([3, own.id]);
  });

  it('renuntarea la un lot deja aplicat → 409, lotul ramane aplicat', async () => {
    const p = await imports.preview(PLATFORM, adminId, csvOf(line({ supplierName: S, supplierCode: 'G-1', listPrice: '6', currency: 'RON' })), null);
    await imports.apply(PLATFORM, adminId, p.id);
    expect(await httpError(imports.discard(PLATFORM, p.id))).toMatchObject({ status: 409, code: ERROR_CODES.CATALOG_IMPORT_STALE });
    expect((await prisma.catalogImportBatch.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('APPLIED');
  });

  type Bulk = Record<string, (...a: unknown[]) => Promise<unknown>>;
  const bulkProto = CatalogImportService.prototype as unknown as Bulk;
  const origBulk = bulkProto.applyBulk;
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  // cate sesiuni ale bazei asteapta acum la o blocare (randuri, lacate consultative)
  const waitingOnLock = async () =>
    (await prisma.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`)[0].n;

  it('doua loturi pe aceeasi cheie, aplicate deodata → unul aplicat, celalalt 409 (si pentru un articol nou, fara rand de blocat)', async () => {
    // import-5 (runda 2): primul lot ajuns la scriere asteapta pana cand al doilea fie asteapta la o blocare (cu blocari),
    // fie a trecut si el de verificarea amprentei (fara blocari: ambele s-ar aplica si testul pica)
    let arrived = 0;
    const spy = jest.spyOn(bulkProto, 'applyBulk').mockImplementation(async function (this: unknown, ...a: unknown[]) {
      arrived++;
      const t0 = Date.now();
      while (arrived < 2 && (await waitingOnLock()) === 0 && Date.now() - t0 < 15_000) await sleep(25);
      return origBulk.apply(this, a);
    });
    try {
      for (const [code, existing] of [['G-1', true], ['NEW-1', false]] as const) {
        arrived = 0;
        const row = (price: string) => csvOf(line({ supplierName: S, supplierCode: code, nameRo: 'Concurenta', roleCode: 'HINGE', group: 'HARDWARE', unit: 'PIECE', listPrice: price, currency: 'RON' }));
        const p1 = await imports.preview(PLATFORM, adminId, row('20'), null);
        const p2 = await imports.preview(PLATFORM, adminId, row('21'), null);
        expect(p1.diff[0].action).toBe(existing ? 'UPDATE' : 'CREATE');
        const r = await Promise.allSettled([imports.apply(PLATFORM, adminId, p1.id), imports.apply(PLATFORM, adminId, p2.id)]);
        expect([code, r.filter((x) => x.status === 'fulfilled').length]).toEqual([code, 1]);
        const lost = r.find((x) => x.status === 'rejected') as PromiseRejectedResult;
        expect((lost.reason as ConflictException).getResponse()).toMatchObject({ code: ERROR_CODES.CATALOG_IMPORT_STALE });
        const won = r[0].status === 'fulfilled' ? 20 : 21;
        const rows = await prisma.supplierCatalogItem.findMany({ where: { supplierName: S, supplierCode: code } });
        expect(rows.map((x) => Number(x.listPrice))).toEqual([won]);
        // al doilea lot n-a ajuns la scriere
        expect([code, arrived]).toEqual([code, 1]);
      }
    } finally {
      spy.mockRestore();
    }
  });

  it('data verificarii in viitor sau inexistenta, numarul ambiguu → eroare de rand', async () => {
    const p = await imports.preview(PLATFORM, adminId, csvOf(
      line({ supplierName: S, supplierCode: 'A-1', listPrice: '14', currency: 'RON', priceCheckedAt: '2099-01-01' }),
      line({ supplierName: S, supplierCode: 'D-1', listPrice: '2,75', currency: 'RON', priceCheckedAt: '2026-02-30' }),
      line({ supplierName: S, supplierCode: 'G-1', listPrice: '1.234', currency: 'RON' }),
    ), null);
    expect(p.diff.map((d) => d.action)).toEqual(['ERROR', 'ERROR', 'ERROR']);
    expect(p.diff[0].errors.join(' ')).toMatch(/priceCheckedAt/);
    expect(p.diff[1].errors.join(' ')).toMatch(/priceCheckedAt/);
    expect(p.diff[2].errors.join(' ')).toMatch(/ambiguous/);
    await imports.discard(PLATFORM, p.id);
  });

  it('aplicarea in bloc: 1.500 de randuri noi apoi 1.500 de preturi schimbate, cu un numar mic de interogari', async () => {
    let counting = false;
    let queries = 0;
    prisma.$use(async (params, next) => {
      if (counting) queries++;
      return next(params);
    });
    const N = 1_500;
    const rows = (price: (i: number) => string) =>
      Array.from({ length: N }, (_, i) => line({ supplierName: S2, supplierCode: `BULK-${String(i).padStart(4, '0')}`, nameRo: `Articol ${i}`, roleCode: 'HINGE', group: 'HARDWARE', unit: 'PIECE', listPrice: price(i), currency: 'RON' }));
    const created = await imports.preview(PLATFORM, adminId, csvOf(...rows((i) => String(i + 1))), 'bulk.csv');
    expect(created.summary).toMatchObject({ create: N, error: 0 });
    counting = true;
    await imports.apply(PLATFORM, adminId, created.id);
    counting = false;
    const createQueries = queries;
    const updated = await imports.preview(PLATFORM, adminId, csvOf(...rows((i) => `${i + 1},5`)), 'bulk2.csv');
    expect(updated.summary).toMatchObject({ update: N, error: 0 });
    queries = 0;
    counting = true;
    await imports.apply(PLATFORM, adminId, updated.id);
    counting = false;
    // cateva interogari pe lot, nu una pe rand (inainte: ~1.500 de scrieri una dupa alta, peste limita de 20 s la distanta mare)
    expect([createQueries > 3, createQueries < 40, queries > 3, queries < 40]).toEqual([true, true, true, true]);
    const sample = await prisma.supplierCatalogItem.findFirstOrThrow({ where: { supplierName: S2, supplierCode: 'BULK-0999' } });
    expect([Number(sample.listPrice), sample.priceStatus, sample.lastImportBatchId]).toEqual([1000.5, 'LIST', updated.id]);
    expect(await prisma.supplierCatalogItem.count({ where: { supplierName: S2, supplierCode: { startsWith: 'BULK-' }, lastImportBatchId: updated.id } })).toBe(N);
  });

  /* ------------------------------ runda 2 a review-ului (2026-12-10) ------------------------------ */
  it('import-discard-race: renuntarea in timpul aplicarii asteapta lotul si primeste 409; lotul ramane aplicat', async () => {
    const p = await imports.preview(PLATFORM, adminId, csvOf(line({ supplierName: S, supplierCode: 'RACE-1', nameRo: 'Cursa', roleCode: 'HINGE', group: 'HARDWARE', unit: 'PIECE', listPrice: '4', currency: 'RON' })), null);
    let reached: () => void = () => undefined;
    const atGate = new Promise<void>((r) => (reached = r));
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    // aplicarea se opreste inainte de scriere, cu randul lotului blocat (FOR UPDATE)
    const spy = jest.spyOn(bulkProto, 'applyBulk').mockImplementation(async function (this: unknown, ...a: unknown[]) {
      reached();
      await gate;
      return origBulk.apply(this, a);
    });
    try {
      const applying = imports.apply(PLATFORM, adminId, p.id);
      await atGate;
      const discarding = imports.discard(PLATFORM, p.id).then(
        () => 'renuntat',
        (e: unknown) => e,
      );
      // renuntarea asteapta randul lotului
      const t0 = Date.now();
      while ((await waitingOnLock()) === 0 && Date.now() - t0 < 15_000) await sleep(25);
      expect(await waitingOnLock()).toBeGreaterThan(0);
      release();
      await applying;
      const r = await discarding;
      expect(r).toBeInstanceOf(ConflictException);
      expect((r as ConflictException).getResponse()).toMatchObject({ code: ERROR_CODES.CATALOG_IMPORT_STALE });
      expect((await prisma.catalogImportBatch.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('APPLIED');
      expect(await prisma.supplierCatalogItem.count({ where: { supplierName: S, supplierCode: 'RACE-1' } })).toBe(1);
    } finally {
      release();
      spy.mockRestore();
    }
  });

  it('catalog-unit-1 (runda 2): exceptia MDF e doar pentru corp si front; spatele si fundul de sertar pe MDF → 400 / ERROR', async () => {
    const base = { supplierName: S, nameRo: 'Test MDF', listPrice: 5, currency: 'RON' as const, unit: 'M2' as const, group: 'MDF_FINISHED' as const };
    expect(await httpError(admin.create(adminId, { ...base, supplierCode: 'M-1', roleCode: 'BACK_PANEL' }))).toMatchObject({ status: 400, code: ERROR_CODES.VALIDATION_ERROR, details: { field: 'group' } });
    expect(await httpError(admin.create(adminId, { ...base, supplierCode: 'M-2', roleCode: 'DRAWER_BOTTOM' }))).toMatchObject({ status: 400, details: { field: 'group' } });
    await admin.create(adminId, { ...base, supplierCode: 'M-3', roleCode: 'CARCASS_SHEET' });
    await admin.create(adminId, { ...base, supplierCode: 'M-4', roleCode: 'FRONT_MATERIAL' });
    const p = await imports.preview(PLATFORM, adminId, csvOf(line({ supplierName: S, supplierCode: 'M-5', nameRo: 'Spate MDF', roleCode: 'BACK_PANEL', group: 'MDF_FINISHED', unit: 'M2', listPrice: '5', currency: 'RON' })), null);
    expect(p.diff[0]).toMatchObject({ action: 'ERROR' });
    expect(p.diff[0].errors.join(' ')).toMatch(/BACK_PANEL belongs to group SHEET/);
    await imports.discard(PLATFORM, p.id);
  });

  it('company-export-shared-key-roundtrip + item-price-date-utc: exportul firmei cu o cheie comuna (un singur rand, al articolului propriu) se reimporta fara nicio schimbare; data e ziua de la Bucuresti', async () => {
    const scope = await company('cheie');
    const companyId = (scope as { companyId: string }).companyId;
    const own = await imports.preview(scope, adminId, csvOf(line({ supplierName: S2, supplierCode: 'K-1', nameRo: 'Propriu K', roleCode: 'HINGE', group: 'HARDWARE', unit: 'PIECE', listPrice: '40', currency: 'RON' })), null);
    await imports.apply(scope, adminId, own.id);
    // adminul adauga apoi articolul comun cu aceeasi cheie, iar firma il bifeaza din aplicatie
    const common = await admin.create(adminId, { roleCode: 'HINGE', group: 'HARDWARE', supplierName: S2, supplierCode: 'K-1', nameRo: 'Comun K', unit: 'PIECE', listPrice: 50, currency: 'RON' });
    await prisma.companyCatalogSelection.create({ data: { companyId, supplierItemId: common.id, priceOverride: 45, currencyOverride: 'RON', priceStatus: 'CONFIRMED' } });
    // 01:30 la Bucuresti pe 11 martie = 23:30 UTC pe 10 martie
    await prisma.companyCatalogItem.updateMany({ where: { companyId, supplierCode: 'K-1' }, data: { priceCheckedAt: new Date('2026-03-10T23:30:00Z') } });
    const state = async () => {
      const it = await prisma.companyCatalogItem.findFirstOrThrow({ where: { companyId, supplierCode: 'K-1' } });
      const sel = await prisma.companyCatalogSelection.findUniqueOrThrow({ where: { companyId_supplierItemId: { companyId, supplierItemId: common.id } } });
      return [it.nameRo, it.listPrice?.toString(), it.priceCheckedAt?.toISOString(), it.updatedAt.toISOString(), sel.priceOverride?.toString(), sel.updatedAt.toISOString()];
    };
    const before = await state();
    const csv = await imports.exportCsv(scope);
    const k = csv.split(/\r?\n/).filter((l) => l.includes('K-1'));
    expect(k).toHaveLength(1);
    expect(k[0]).toContain('Propriu K');
    expect(k[0]).toContain('2026-03-11');
    const back = await imports.preview(scope, adminId, csv, 'firma-export.csv');
    expect(back.diff.map((d) => [d.key.supplierCode, d.target, d.action])).toEqual([['K-1', 'COMPANY_ITEM', 'UNCHANGED']]);
    expect((await imports.apply(scope, adminId, back.id)).count).toBe(0);
    expect(await state()).toEqual(before);
    // o schimbare pe randul exportat schimba articolul propriu (il bate pe cel comun, ca inainte); selectia ramane
    const edit = await imports.preview(scope, adminId, csvOf(line({ supplierName: S2, supplierCode: 'K-1', listPrice: '41', currency: 'RON' })), null);
    expect(edit.diff[0]).toMatchObject({ action: 'UPDATE', target: 'COMPANY_ITEM', changes: ['price'] });
    await imports.apply(scope, adminId, edit.id);
    const [, price, , , selPrice, selUpdated] = await state();
    expect([Number(price), Number(selPrice), selUpdated]).toEqual([41, 45, before[5]]);
  });

  it('csv-currency-switch-leaves-variants + variant-override-currency-redenominated: importul CSV care schimba moneda lasa variantele in moneda lor', async () => {
    type V = { lengthMm: number; price: number; currency?: string };
    // catalogul comun: variante in EUR scrise fara moneda (rand vechi); CSV-ul trece articolul pe lei
    const sup = await admin.create(adminId, { roleCode: 'HANGING_RAIL', group: 'HARDWARE', supplierName: S, supplierCode: 'V-1', nameRo: 'Bara variante', unit: 'PIECE', listPrice: 10, currency: 'EUR' });
    await prisma.supplierCatalogItem.update({ where: { id: sup.id }, data: { attributes: { variants: [{ lengthMm: 500, price: 12 }] } } });
    const p1 = await imports.preview(PLATFORM, adminId, csvOf(line({ supplierName: S, supplierCode: 'V-1', listPrice: '50', currency: 'RON' })), null);
    expect(p1.diff[0].changes).toEqual(expect.arrayContaining(['price', 'currency']));
    await imports.apply(PLATFORM, adminId, p1.id);
    const supRow = await prisma.supplierCatalogItem.findUniqueOrThrow({ where: { id: sup.id } });
    expect([supRow.currency, (supRow.attributes as { variants: V[] }).variants]).toEqual(['RON', [{ lengthMm: 500, price: 12, currency: 'EUR' }]]);

    // firma: pretul ei in lei cu o varianta (rand vechi, fara moneda); CSV-ul trece pretul firmei pe EUR
    const scope = await company('moneda');
    const companyId = (scope as { companyId: string }).companyId;
    await prisma.companyCatalogSelection.create({ data: { companyId, supplierItemId: sup.id, priceOverride: 45, currencyOverride: 'RON', variantPriceOverrides: [{ lengthMm: 500, price: 55 }] } });
    const p2 = await imports.preview(scope, adminId, csvOf(line({ supplierName: S, supplierCode: 'V-1', listPrice: '9', currency: 'EUR' })), null);
    expect(p2.diff[0]).toMatchObject({ target: 'SELECTION', action: 'UPDATE' });
    await imports.apply(scope, adminId, p2.id);
    const sel = await prisma.companyCatalogSelection.findUniqueOrThrow({ where: { companyId_supplierItemId: { companyId, supplierItemId: sup.id } } });
    expect([sel.currencyOverride, sel.variantPriceOverrides]).toEqual(['EUR', [{ lengthMm: 500, price: 55, currency: 'RON' }]]);

    // articolul propriu: variante in lei (rand vechi); CSV-ul trece articolul pe EUR
    const own = await imports.preview(scope, adminId, csvOf(line({ supplierName: S2, supplierCode: 'V-2', nameRo: 'Bara proprie', roleCode: 'OTHER_HARDWARE', group: 'HARDWARE', unit: 'PIECE', listPrice: '30', currency: 'RON' })), null);
    await imports.apply(scope, adminId, own.id);
    await prisma.companyCatalogItem.updateMany({ where: { companyId, supplierCode: 'V-2' }, data: { attributes: { variants: [{ lengthMm: 600, price: 33 }], backsplashPricePerMl: 4 } } });
    const p3 = await imports.preview(scope, adminId, csvOf(line({ supplierName: S2, supplierCode: 'V-2', listPrice: '7', currency: 'EUR' })), null);
    await imports.apply(scope, adminId, p3.id);
    const ownRow = await prisma.companyCatalogItem.findFirstOrThrow({ where: { companyId, supplierCode: 'V-2' } });
    expect([ownRow.currency, ownRow.attributes]).toEqual(['EUR', { variants: [{ lengthMm: 600, price: 33, currency: 'RON' }], backsplashPricePerMl: 4, backsplashCurrency: 'RON' }]);
    // fara schimbare de moneda, atributele nu se ating
    const p4 = await imports.preview(scope, adminId, csvOf(line({ supplierName: S2, supplierCode: 'V-2', listPrice: '8', currency: 'EUR' })), null);
    await imports.apply(scope, adminId, p4.id);
    expect((await prisma.companyCatalogItem.findFirstOrThrow({ where: { companyId, supplierCode: 'V-2' } })).attributes).toEqual(ownRow.attributes);
  });

  it('selection-own-price-null-currency-redenominated: CSV-ul platformei care schimba moneda lasa preturile firmelor in moneda de dinainte', async () => {
    const sup = await admin.create(adminId, { roleCode: 'HANGING_RAIL', group: 'HARDWARE', supplierName: S, supplierCode: 'V-3', nameRo: 'Bara moneda', unit: 'PIECE', listPrice: 10, currency: 'EUR' });
    const a = (await company('moneda-a')) as { companyId: string };
    const b = (await company('moneda-b')) as { companyId: string };
    const c = (await company('moneda-c')) as { companyId: string };
    // randuri vechi: (a) pret propriu fara moneda + varianta fara moneda; (b) doar varianta fara moneda; (c) pret cu moneda proprie
    await prisma.companyCatalogSelection.create({ data: { companyId: a.companyId, supplierItemId: sup.id, priceOverride: 45, variantPriceOverrides: [{ lengthMm: 500, price: 55 }] } });
    await prisma.companyCatalogSelection.create({ data: { companyId: b.companyId, supplierItemId: sup.id, variantPriceOverrides: [{ lengthMm: 500, price: 60 }] } });
    await prisma.companyCatalogSelection.create({ data: { companyId: c.companyId, supplierItemId: sup.id, priceOverride: 200, currencyOverride: 'RON' } });
    const p = await imports.preview(PLATFORM, adminId, csvOf(line({ supplierName: S, supplierCode: 'V-3', listPrice: '50', currency: 'RON' })), null);
    await imports.apply(PLATFORM, adminId, p.id);
    const sel = async (companyId: string) => prisma.companyCatalogSelection.findUniqueOrThrow({ where: { companyId_supplierItemId: { companyId, supplierItemId: sup.id } } });
    const [sa, sb, sc] = [await sel(a.companyId), await sel(b.companyId), await sel(c.companyId)];
    expect([sa.currencyOverride, sa.variantPriceOverrides]).toEqual(['EUR', [{ lengthMm: 500, price: 55, currency: 'EUR' }]]);
    expect([sb.currencyOverride, sb.variantPriceOverrides]).toEqual([null, [{ lengthMm: 500, price: 60, currency: 'EUR' }]]);
    expect([Number(sc.priceOverride), sc.currencyOverride]).toEqual([200, 'RON']);
    expect((await prisma.supplierCatalogItem.findUniqueOrThrow({ where: { id: sup.id } })).currency).toBe('RON');
  });

  it('own-own-shared-key-export-roundtrip + export-hides-codeless-selections (runda 3): doua articole proprii cu aceeasi cheie → fiecare rand cu cheia e eroare; selectiile fara cod raman in export', async () => {
    const scope = await company('dublura');
    const companyId = (scope as { companyId: string }).companyId;
    const own = (supplierCode: string | null, nameRo: string, roleCode: string, group: 'SHEET' | 'MDF_FINISHED' | 'HARDWARE', unit: 'SHEET' | 'M2' | 'PIECE', listPrice: number) =>
      prisma.companyCatalogItem.create({ data: { companyId, supplierName: S2, supplierCode, nameRo, roleCode, group, unit, listPrice, currency: 'RON', priceStatus: 'CONFIRMED' } });
    // (a) un PAL si un MDF cu acelasi furnizor + cod (ex. doua articole vechi cu acelasi decor)
    const pal = await own('D-1', 'PAL D', 'CARCASS_SHEET', 'SHEET', 'SHEET', 200);
    const mdf = await own('D-1', 'MDF D', 'FRONT_MATERIAL', 'MDF_FINISHED', 'M2', 300);
    const snapshot = async () => (await prisma.companyCatalogItem.findMany({ where: { id: { in: [pal.id, mdf.id] } }, orderBy: { id: 'asc' } })).map((r) => [r.id, r.nameRo, r.group, r.listPrice?.toString(), r.updatedAt.toISOString()]);
    const before = await snapshot();
    const csv = await imports.exportCsv(scope);
    expect(csv.split(/\r?\n/).filter((l) => l.includes(';D-1;'))).toHaveLength(2);
    const back = await imports.preview(scope, adminId, csv, 'firma-export.csv');
    const d1 = back.diff.filter((d) => d.key.supplierCode === 'D-1');
    expect(d1.map((d) => d.action)).toEqual(['ERROR', 'ERROR']);
    expect(d1[0].errors.join(' ')).toMatch(/2 own items have this supplierName \+ supplierCode/);
    await imports.apply(scope, adminId, back.id);
    expect(await snapshot()).toEqual(before);
    // un singur rand cu cheia → tot eroare (nu se ghiceste tinta)
    const one = await imports.preview(scope, adminId, csvOf(line({ supplierName: S2, supplierCode: 'D-1', listPrice: '250', currency: 'RON' })), null);
    expect(one.diff[0]).toMatchObject({ action: 'ERROR', target: 'COMPANY_ITEM', targetId: null });
    // un al doilea articol cu aceeasi cheie aparut dupa previzualizare → aplicarea e refuzata (amprenta)
    await prisma.companyCatalogItem.update({ where: { id: mdf.id }, data: { supplierCode: 'D-9' } });
    const single = await imports.preview(scope, adminId, csvOf(line({ supplierName: S2, supplierCode: 'D-1', listPrice: '250', currency: 'RON' })), null);
    expect(single.diff[0]).toMatchObject({ action: 'UPDATE', target: 'COMPANY_ITEM', targetId: pal.id });
    await prisma.companyCatalogItem.update({ where: { id: mdf.id }, data: { supplierCode: 'D-1' } });
    expect(await httpError(imports.apply(scope, adminId, single.id))).toMatchObject({ code: 'CATALOG_IMPORT_STALE' });

    // (b) selectii fara cod + un articol propriu fara cod al aceluiasi furnizor: selectiile raman in export (doar de citit)
    const common = await admin.create(adminId, { roleCode: 'HINGE', group: 'HARDWARE', supplierName: S2, supplierCode: null, nameRo: `Comun fara cod ${tag}`, unit: 'PIECE', listPrice: 12, currency: 'RON' });
    await prisma.companyCatalogSelection.create({ data: { companyId, supplierItemId: common.id, priceOverride: 11, currencyOverride: 'RON', priceStatus: 'CONFIRMED' } });
    await own(null, `Propriu fara cod ${tag}`, 'HINGE', 'HARDWARE', 'PIECE', 9);
    const csv2 = await imports.exportCsv(scope);
    expect(csv2).toContain(`Comun fara cod ${tag}`);
    expect(csv2).toContain(`Propriu fara cod ${tag}`);
  });
});
