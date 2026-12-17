import { randomUUID } from 'node:crypto';
import { composePerMeter } from '@marketplace/pricing';
import { QUOTING_LOGO_MAX_BYTES } from '@marketplace/shared';
import type { CompanyMemberRole } from '@prisma/client';
import type { CompanyContext } from '../../../common/company-context/company-context';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import type { StorageService } from '../../../infra/storage/storage.service';
import { testDatabaseUrl } from '../../../test/db-guard';
import { EntitlementsService } from '../../entitlements/entitlements.service';
import { SupplierCatalogService } from '../../supplier-catalog/supplier-catalog.service';
import { QUOTING_LOGO_ENTITY_TYPE, UploadsService } from '../../uploads/uploads.service';
import { CatalogResolverService } from '../catalog-resolver.service';
import { QuotingCatalogService } from '../quoting-catalog.service';
import { priceDraft } from '../../../test/engine-inline';
import { MAX_QUOTING_LOGO_UPLOADS, QuotingOnboardingService } from './quoting-onboarding.service';

// OR-4 2d — asistentul de pornire pe PostgreSQL real (storage-ul e un dublu in memorie). Dovedeste:
//  - o firma noua fara catalog nu poate calcula bucataria; dupa „Folosesc catalogul comun” o calculeaza, cu feroneria in
//    pret (articolul implicit pe rol propus);
//  - bifa in bloc nu atinge selectiile existente (pretul firmei, articolul oprit) si nici implicitele alese; a doua
//    apasare nu schimba nimic;
//  - starea se deduce din date (antet, reguli, catalog, proiecte);
//  - logo-ul: doar imagini de cel mult 2 MB; logo-ul activ = cel mai nou SAFE; la o incarcare noua incarcarile vechi ies,
//    in afara logo-ului activ; stergerea scoate tot; in PDF intra incorporat.
jest.setTimeout(120_000);

const url = testDatabaseUrl();
(url ? describe : describe.skip)('Ofertare Rapida (OR-4 2d) asistentul de pornire', () => {
  const prisma = new PrismaService(url ? { datasources: { db: { url } } } : undefined);
  const supplierAdmin = new SupplierCatalogService(prisma);
  const objects = new Map<string, Buffer>();
  const storage = {
    getPresignedUploadUrl: jest.fn(async (key: string) => `https://storage.example.test/put/${key}`),
    getPresignedDownloadUrl: jest.fn(async (key: string) => `https://storage.example.test/${key}`),
    getObjectBytes: jest.fn(async (key: string) => {
      const b = objects.get(key);
      if (!b) throw new Error('NoSuchKey');
      return b;
    }),
    deleteObject: jest.fn(async (key: string) => {
      objects.delete(key);
    }),
  };
  const queue = { add: jest.fn(), getJob: jest.fn() };
  const uploads = new UploadsService(prisma, storage as unknown as StorageService, queue as never);
  const service = new QuotingOnboardingService(prisma, storage as unknown as StorageService, uploads);
  const catalog = new QuotingCatalogService(prisma, new CatalogResolverService(prisma), new EntitlementsService(prisma));
  const resolver = new CatalogResolverService(prisma);
  const companies: string[] = [];
  const users: string[] = [];
  const supplierCodes: string[] = [];
  const tag = randomUUID().slice(0, 8);
  let admin = '';

  async function firm() {
    const c = await prisma.company.create({
      data: { name: `Firma noua ${tag}`, cui: randomUUID(), regComNumber: 'test', addressText: 'Strada Proba 1', county: 'Ilfov', city: 'Exemplu', lat: 44.4, lng: 26.1, status: 'APPROVED' },
    });
    companies.push(c.id);
    const u = await prisma.user.create({ data: { email: `${randomUUID()}@example.invalid`, name: 'OR-4 2d test', role: 'COMPANY_USER', passwordHash: 'test' } });
    users.push(u.id);
    await prisma.companyMember.create({ data: { companyId: c.id, userId: u.id, role: 'OWNER' } });
    return { companyId: c.id, userId: u.id };
  }
  const ctx = (companyId: string, role: CompanyMemberRole = 'OWNER'): CompanyContext => ({ companyId, memberRole: role, status: 'APPROVED' }) as CompanyContext;
  async function common(roleCode: string, group: string, unit: string, nameRo: string, price: number, attributes?: Record<string, unknown>) {
    const code = `OR42D-${tag}-${supplierCodes.length}`;
    supplierCodes.push(code);
    return supplierAdmin.create(admin, { roleCode, group, supplierName: `Furnizor de proba ${tag}`, supplierCode: code, nameRo, unit, listPrice: price, currency: 'RON', ...(attributes ? { attributes } : {}) } as never);
  }
  const kitchen = () => {
    const c = composePerMeter('bucatarie', 3);
    if (!('cabinets' in c)) throw new Error('compunerea a esuat');
    return { camere: [{ ...c.room }], corpuri: c.cabinets, extra: [], ajustari: {} };
  };
  const warningsOf = (x: unknown): string[] => JSON.stringify(x).match(/Rolul „[A-Z_0-9]+" nu are articol ales/g) ?? [];

  beforeAll(async () => {
    const a = await prisma.user.create({ data: { email: `${randomUUID()}@example.invalid`, name: 'admin', role: 'ADMIN', passwordHash: 'test' } });
    users.push(a.id);
    admin = a.id;
    await common('CARCASS_SHEET', 'SHEET', 'SHEET', `PAL de proba ${tag}`, 210, { thicknessMm: 18, widthMm: 2800, heightMm: 2070 });
    await common('HINGE', 'HARDWARE', 'PIECE', `Balama de proba ${tag}`, 4.5);
  });

  afterAll(async () => {
    await prisma.attachment.deleteMany({ where: { entityType: QUOTING_LOGO_ENTITY_TYPE, entityId: { in: companies } } });
    await prisma.company.deleteMany({ where: { id: { in: companies } } });
    await prisma.supplierCatalogItem.deleteMany({ where: { supplierCode: { in: supplierCodes } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.$disconnect();
  });

  it('firma noua: fara catalog bucataria nu se calculeaza; dupa catalogul comun se calculeaza, cu balamalele in pret', async () => {
    const f = await firm();
    await expect(resolver.resolve(f.companyId, 'v2').then((eng) => priceDraft(kitchen() as never, eng, '2026-12-13'))).rejects.toThrow(/plac/i);
    const before = await service.status(ctx(f.companyId), f.userId);
    expect(before.catalog).toMatchObject({ selected: 0, ownItems: 0, roleDefaults: 0 });
    expect(before.catalog.commonAvailable).toBeGreaterThanOrEqual(2);

    const r = await service.useCommonCatalog(ctx(f.companyId));
    expect(r.selected).toBe(r.commonAvailable);
    expect(r.roleDefaults).toBeGreaterThan(0);
    const hinge = await prisma.companyRoleDefault.findUnique({ where: { companyId_roleCode: { companyId: f.companyId, roleCode: 'HINGE' } } });
    expect(hinge?.supplierItemId).toBeTruthy();

    const totals = priceDraft(kitchen() as never, await resolver.resolve(f.companyId, 'v2'), '2026-12-13');
    expect(Number(totals.produse)).toBeGreaterThan(0);
    expect(warningsOf(totals)).not.toContain('Rolul „HINGE" nu are articol ales');

    // a doua apasare: nimic nou
    const again = await service.useCommonCatalog(ctx(f.companyId));
    expect(again).toMatchObject({ selected: 0, roleDefaults: 0 });
    const after = await service.status(ctx(f.companyId), f.userId);
    expect(after.catalog.selected).toBe(r.commonAvailable);
  });

  it('nu atinge selectiile si implicitele existente (pretul firmei, articolul oprit, implicitul ales)', async () => {
    const f = await firm();
    const mine = await common('HINGE', 'HARDWARE', 'PIECE', `ZZ Balama aleasa ${tag}`, 9);
    const off = await common('HANDLE', 'HARDWARE', 'PIECE', `Maner oprit ${tag}`, 7);
    await catalog.upsertSelection(ctx(f.companyId), mine.id, { priceOverride: 11.5 });
    await catalog.upsertSelection(ctx(f.companyId), off.id, { isActive: false });
    await catalog.setRoleDefault(ctx(f.companyId), 'HINGE', { supplierItemId: mine.id });

    await service.useCommonCatalog(ctx(f.companyId));
    const selMine = await prisma.companyCatalogSelection.findUnique({ where: { companyId_supplierItemId: { companyId: f.companyId, supplierItemId: mine.id } } });
    const selOff = await prisma.companyCatalogSelection.findUnique({ where: { companyId_supplierItemId: { companyId: f.companyId, supplierItemId: off.id } } });
    expect(Number(selMine?.priceOverride)).toBe(11.5);
    expect(selOff?.isActive).toBe(false);
    const hinge = await prisma.companyRoleDefault.findUnique({ where: { companyId_roleCode: { companyId: f.companyId, roleCode: 'HINGE' } } });
    expect(hinge?.supplierItemId).toBe(mine.id);
    // articolul oprit nu devine implicit
    const handle = await prisma.companyRoleDefault.findUnique({ where: { companyId_roleCode: { companyId: f.companyId, roleCode: 'HANDLE' } } });
    expect(handle?.supplierItemId ?? null).not.toBe(off.id);
  });

  it('doua apasari simultane: aceleasi selectii, cate un implicit pe rol', async () => {
    const f = await firm();
    const [a, b] = await Promise.all([service.useCommonCatalog(ctx(f.companyId)), service.useCommonCatalog(ctx(f.companyId))]);
    expect(a.selected + b.selected).toBe(a.commonAvailable);
    expect(Math.min(a.selected, b.selected)).toBe(0);
  });

  it('starea: antetul, regulile si proiectele se citesc din date; propunerile vin din profilul firmei', async () => {
    const f = await firm();
    const s0 = await service.status(ctx(f.companyId), f.userId);
    expect(s0).toMatchObject({ headerSaved: false, rulesSaved: false, markupsSet: false, labourRateSet: false, projects: 0, latestProject: null, logo: { status: 'NONE', url: null } });
    expect(s0.proposedHeader.address).toBe('Strada Proba 1, Exemplu, Ilfov');
    expect(s0.proposedHeader.email).toMatch(/@example\.invalid$/);

    await catalog.updateRules(ctx(f.companyId), f.userId, {
      simple: { markup: { base: 0, materials: 0.3, hardware: 0.3, labour: 0.3 }, labourRateValue: 50, labourRateCurrency: 'RON', roundingStep: 1, vatRate: 0.21, installPercentDefault: 0 },
      document: { header: { slogan: null, phone: '0700 000 000', email: null, address: null } },
    });
    await prisma.quotingProject.create({ data: { companyId: f.companyId, number: `T-${tag}`, title: 'Bucătărie exemplu', draft: kitchen(), createdByUserId: f.userId } as never });
    const s1 = await service.status(ctx(f.companyId), f.userId);
    expect(s1).toMatchObject({ headerSaved: true, rulesSaved: true, markupsSet: true, labourRateSet: true, projects: 1, latestProject: { title: 'Bucătărie exemplu' } });
  });

  it('logo-ul: tipul si marimea se verifica; cel mai nou SAFE e activ; o incarcare noua scoate restul; stergerea scoate tot', async () => {
    const f = await firm();
    const c = ctx(f.companyId);
    await expect(service.presignLogo(c, { filename: 'logo.svg', mimeType: 'image/svg+xml', sizeBytes: 100 })).rejects.toMatchObject({ response: { code: 'FILE_TYPE_NOT_ALLOWED' } });
    await expect(service.presignLogo(c, { filename: 'logo.pdf', mimeType: 'application/pdf', sizeBytes: 100 })).rejects.toMatchObject({ response: { code: 'FILE_TYPE_NOT_ALLOWED' } });
    await expect(service.presignLogo(c, { filename: 'logo.png', mimeType: 'image/png', sizeBytes: QUOTING_LOGO_MAX_BYTES + 1 })).rejects.toMatchObject({ response: { code: 'FILE_TOO_LARGE' } });

    const row = async (status: 'SAFE' | 'BLOCKED' | 'PENDING_SCAN', minutesAgo: number) => {
      const id = randomUUID();
      const key = `quoting_logo/${f.companyId}/${id}/clean.png`;
      objects.set(key, Buffer.from('89504e470d0a1a0a', 'hex'));
      await prisma.attachment.create({ data: { id, entityType: QUOTING_LOGO_ENTITY_TYPE, entityId: f.companyId, filename: 'logo.png', mimeType: 'image/png', sizeBytes: 8, storageKey: key, status, createdAt: new Date(Date.now() - minutesAgo * 60_000) } });
      return { id, key };
    };
    const old = await row('SAFE', 30);
    const active = await row('SAFE', 20);
    await row('BLOCKED', 10);
    expect((await service.logo(f.companyId)).row?.id).toBe(active.id);
    expect(await service.logoDataUri(f.companyId)).toBe(`data:image/png;base64,${Buffer.from('89504e470d0a1a0a', 'hex').toString('base64')}`);
    expect((await service.status(c, f.userId)).logo).toEqual({ status: 'SAFE', url: `https://storage.example.test/${active.key}` });

    // o incarcare noua: raman doar logo-ul activ si incarcarea noua (in limita de 3)
    const p = await service.presignLogo(c, { filename: 'nou.png', mimeType: 'image/png', sizeBytes: 100 });
    const left = await prisma.attachment.findMany({ where: { entityType: QUOTING_LOGO_ENTITY_TYPE, entityId: f.companyId } });
    expect(left.map((r) => r.id).sort()).toEqual([active.id, p.attachmentId].sort());
    expect(objects.has(old.key)).toBe(false);
    expect(left.length).toBeLessThanOrEqual(MAX_QUOTING_LOGO_UPLOADS);

    await service.removeLogo(c);
    expect(await prisma.attachment.count({ where: { entityType: QUOTING_LOGO_ENTITY_TYPE, entityId: f.companyId } })).toBe(0);
    expect(objects.has(active.key)).toBe(false);
    expect(await service.logo(f.companyId)).toEqual({ status: 'NONE', row: null });
    expect(await service.logoDataUri(f.companyId)).toBeNull();
  });

  it('logo-ul doar respins sau in curs: starea se arata, fara adresa', async () => {
    const f = await firm();
    await prisma.attachment.create({ data: { entityType: QUOTING_LOGO_ENTITY_TYPE, entityId: f.companyId, filename: 'x.png', mimeType: 'image/png', sizeBytes: 8, storageKey: `quoting_logo/${f.companyId}/x`, status: 'BLOCKED' } });
    expect((await service.status(ctx(f.companyId), f.userId)).logo).toEqual({ status: 'BLOCKED', url: null });
    await prisma.attachment.create({ data: { entityType: QUOTING_LOGO_ENTITY_TYPE, entityId: f.companyId, filename: 'y.png', mimeType: 'image/png', sizeBytes: 8, storageKey: `quoting_logo/${f.companyId}/y`, status: 'PENDING_SCAN', createdAt: new Date(Date.now() + 1000) } });
    expect((await service.status(ctx(f.companyId), f.userId)).logo).toEqual({ status: 'PENDING', url: null });
  });
});
