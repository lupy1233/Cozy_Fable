import { randomUUID } from 'node:crypto';
import { ERROR_CODES } from '@marketplace/shared';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { testDatabaseUrl } from '../../test/db-guard';
import { PLAN_GRID, seedPlanGrid, type PlanGridEntry } from '../billing/plan-grid';
import { SubscriptionsService } from '../billing/subscriptions.service';
import { CompaniesService } from '../companies/companies.service';
import { EntitlementsService } from '../entitlements/entitlements.service';
import { recordPortfolioInspirationUse } from '../requests/portfolio-inspiration-notice';
import { PortfolioImagesService } from '../uploads/portfolio-images.service';
import { PORTFOLIO_ENTITY_TYPE, UploadsService } from '../uploads/uploads.service';
import { InspirationBoardsService } from './boards.service';
import { CompanyInspirationService } from './company-inspiration.service';
import { InspirationService } from './inspiration.service';

// PL-3 (D-OR-36) pe PostgreSQL real: lucrarile trimise de firme in Caietul de idei.
//  - trimisa = PENDING, nevazuta; aprobata = in Caiet, in alegerea pe cerere si in colectii;
//  - firma iesita din Platinum: pozele ei trimise dispar (nu se sterg), pozele din Admin raman;
//  - poza noua pe lucrare → inapoi la PENDING, ascunsa; lucrarea stearsa → poza stearsa logic;
//  - adminul nu schimba firma / poza / publicarea unei poze trimise de firma;
//  - e-mailul „un client s-a inspirat” — o data pe (cerere, firma), doar pentru pozele firmelor.
jest.setTimeout(120_000);

const url = testDatabaseUrl();
(url ? describe : describe.skip)('PL-3 — portofoliul firmelor in Caietul de idei', () => {
  const prisma = new PrismaService(url ? { datasources: { db: { url } } } : undefined);
  const storage = { getPresignedDownloadUrl: async (key: string) => `https://storage.example.test/${key}`, deleteObject: async () => undefined };
  const entitlements = new EntitlementsService(prisma);
  const inspiration = new InspirationService(prisma, storage as never, {} as never, entitlements);
  const submissions = new CompanyInspirationService(prisma, storage as never, inspiration);
  const boards = new InspirationBoardsService(prisma, inspiration);
  const subscriptions = new SubscriptionsService(prisma, {} as never, {} as never);
  const uploads = Object.assign(Object.create(UploadsService.prototype) as UploadsService, { prisma });
  const portfolioImages = new PortfolioImagesService(prisma, uploads, storage as never);
  const companiesService = new CompaniesService(prisma, {} as never, {} as never, {} as never, undefined, portfolioImages);

  const tag = randomUUID().slice(0, 6).toUpperCase();
  const grid: PlanGridEntry[] = PLAN_GRID.map((p) => ({ ...p, code: `PL3_${tag}_${p.code}` as PlanGridEntry['code'] }));
  const planIds: Record<string, string> = {};
  const companies: string[] = [];
  const users: string[] = [];

  async function firm(plan: 'SILVER' | 'PLATINUM') {
    const company = await prisma.company.create({
      data: { name: `Firma de probă ${tag}`, cui: randomUUID(), regComNumber: 'test', addressText: 'test', county: 'test', city: 'test', lat: 44.4, lng: 26.1, status: 'APPROVED' },
    });
    companies.push(company.id);
    const user = await prisma.user.create({
      data: { email: `pl3-${randomUUID()}@example.test`, name: 'Proprietar de probă', role: 'COMPANY_USER', passwordHash: 'test-only' },
    });
    users.push(user.id);
    await prisma.companyMember.create({ data: { userId: user.id, companyId: company.id, role: 'OWNER' } });
    await prisma.$transaction((tx) => subscriptions.grantOrExtend(company.id, planIds[plan], 30, tx));
    return { companyId: company.id, ownerId: user.id };
  }

  async function workWithImage(companyId: string, title = 'Bucătărie de probă') {
    const item = await prisma.companyPortfolioItem.create({ data: { companyId, title } });
    const att = await prisma.attachment.create({
      data: { entityType: PORTFOLIO_ENTITY_TYPE, entityId: item.id, filename: 'poza.jpg', mimeType: 'image/jpeg', sizeBytes: 10, storageKey: `company_portfolio/${randomUUID()}.jpg`, status: 'SAFE' },
    });
    return { itemId: item.id, attachmentId: att.id };
  }

  const publicIds = async (companyId?: string) => (await inspiration.listPublic(companyId ? { company: companyId } : {})).map((p) => p.id);
  const submit = (companyId: string, itemId: string, title = 'Bucătărie albă') =>
    submissions.submit(companyId, { portfolioItemId: itemId, title, roomType: 'KITCHEN', colors: ['WHITE'], materials: [] });

  beforeAll(async () => {
    await seedPlanGrid(prisma, grid);
    for (const base of ['SILVER', 'PLATINUM'] as const) {
      planIds[base] = (await prisma.subscriptionPlan.findUniqueOrThrow({ where: { code: `PL3_${tag}_${base}` } })).id;
    }
  });

  afterAll(async () => {
    await prisma.inspirationBoard.deleteMany({ where: { userId: { in: users } } });
    await prisma.attachment.deleteMany({ where: { entityType: PORTFOLIO_ENTITY_TYPE, storageKey: { startsWith: 'company_portfolio/' }, entityId: { in: (await prisma.companyPortfolioItem.findMany({ where: { companyId: { in: companies } }, select: { id: true } })).map((i) => i.id).concat(companies) } } });
    await prisma.company.deleteMany({ where: { id: { in: companies } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.subscriptionPlan.deleteMany({ where: { id: { in: Object.values(planIds) } } });
    await prisma.$disconnect();
  });

  it('trimisa = in asteptare (nevazuta); aprobata = in Caiet, in alegerea pe cerere si in colectii', async () => {
    const { companyId, ownerId } = await firm('PLATINUM');
    const { itemId } = await workWithImage(companyId);
    const sent = await submit(companyId, itemId);
    expect([sent.reviewStatus, sent.publiclyVisible, sent.imageUrl?.startsWith('https://storage.example.test/')]).toEqual(['PENDING', false, true]);
    expect(await publicIds(companyId)).toEqual([]);
    await expect(inspiration.assertSelectable([sent.id])).rejects.toMatchObject({ status: 400 });

    // o a doua trimitere a aceleiasi lucrari e refuzata
    await expect(submit(companyId, itemId)).rejects.toMatchObject({ response: { code: ERROR_CODES.INSPIRATION_ALREADY_SUBMITTED } });

    await inspiration.approve(sent.id, sent.submittedAt!);
    expect(await publicIds(companyId)).toEqual([sent.id]);
    await expect(inspiration.assertSelectable([sent.id])).resolves.toBeUndefined();
    const [mine] = await submissions.list(companyId);
    expect([mine.reviewStatus, mine.publiclyVisible]).toEqual(['APPROVED', true]);

    const board = await prisma.inspirationBoard.create({ data: { userId: ownerId, name: `Colecție ${tag}`, items: { create: { photoId: sent.id } } } });
    expect((await boards.detail(ownerId, board.id)).photos.map((p) => p.id)).toEqual([sent.id]);

    // firma modifica etichetele → din nou la verificare, ascunsa
    const edited = await submissions.update(companyId, sent.id, { title: 'Bucătărie albă cu insulă', roomType: 'KITCHEN', colors: [], materials: [] });
    expect([edited.reviewStatus, edited.publiclyVisible]).toEqual(['PENDING', false]);
    expect(await publicIds(companyId)).toEqual([]);
  });

  it('firma iesita din Platinum: pozele ei trimise se ascund (Caiet, cerere, colectii), cele din Admin raman', async () => {
    const { companyId, ownerId } = await firm('PLATINUM');
    const { itemId } = await workWithImage(companyId);
    const sent = await submit(companyId, itemId);
    await inspiration.approve(sent.id, sent.submittedAt!);
    const adminPhoto = await prisma.inspirationPhoto.create({
      data: { companyId, title: 'Poză din Admin', roomType: 'LIVING', imageUrl: 'https://example.test/admin.jpg', published: true, colors: [], materials: [], systems: [] },
    });
    const board = await prisma.inspirationBoard.create({
      data: { userId: ownerId, name: `Colecție plan ${tag}`, items: { create: [{ photoId: sent.id }, { photoId: adminPhoto.id }] } },
    });
    expect((await publicIds(companyId)).sort()).toEqual([sent.id, adminPhoto.id].sort());

    await prisma.$transaction((tx) => subscriptions.grantOrExtend(companyId, planIds.SILVER, 30, tx));
    expect(await publicIds(companyId)).toEqual([adminPhoto.id]);
    await expect(inspiration.assertSelectable([sent.id])).rejects.toMatchObject({ response: { details: { photoIds: [sent.id] } } });
    expect((await boards.detail(ownerId, board.id)).photos.map((p) => p.id)).toEqual([adminPhoto.id]);
    expect((await boards.list(ownerId)).find((b) => b.id === board.id)?.itemsCount).toBe(1);
    // nu s-a sters nimic: firma o vede in lista ei, doar ca nepublica
    const [mine] = await submissions.list(companyId);
    expect([mine.id, mine.reviewStatus, mine.publiclyVisible]).toEqual([sent.id, 'APPROVED', false]);
    // lista adminului spune de ce nu apare
    const adminRow = (await inspiration.listAdmin()).find((p) => p.id === sent.id);
    expect([adminRow?.source, adminRow?.companyHasPortfolioFeature]).toEqual(['COMPANY', false]);

    // inapoi pe Platinum → reapare, fara o noua verificare
    await prisma.$transaction((tx) => subscriptions.grantOrExtend(companyId, planIds.PLATINUM, 30, tx));
    expect(await publicIds(companyId)).toContain(sent.id);
  });

  it('poza noua pe lucrare → la verificare din nou; lucrarea stearsa → poza iese din Caiet', async () => {
    const { companyId, ownerId } = await firm('PLATINUM');
    const { itemId } = await workWithImage(companyId);
    const sent = await submit(companyId, itemId);
    await inspiration.approve(sent.id, sent.submittedAt!);

    const staged = await prisma.attachment.create({
      data: { entityType: PORTFOLIO_ENTITY_TYPE, entityId: companyId, filename: 'noua.jpg', mimeType: 'image/jpeg', sizeBytes: 10, storageKey: `company_portfolio/${randomUUID()}.jpg`, status: 'SAFE' },
    });
    await prisma.$transaction((tx) => portfolioImages.attachInTx(tx, companyId, itemId, staged.id));
    const after = await prisma.inspirationPhoto.findUniqueOrThrow({ where: { id: sent.id } });
    expect([after.attachmentId, after.reviewStatus, after.published]).toEqual([staged.id, 'PENDING', false]);
    expect(await publicIds(companyId)).toEqual([]);

    await companiesService.deletePortfolioItem(ownerId, itemId).catch(() => undefined);
    const gone = await prisma.inspirationPhoto.findUniqueOrThrow({ where: { id: sent.id } });
    expect([gone.deletedAt !== null, gone.published, gone.portfolioItemId, gone.attachmentId]).toEqual([true, false, null, null]);
    expect(await submissions.list(companyId)).toEqual([]);
  });

  it('fara poza verificata nu se trimite; retrasa se poate trimite din nou; lucrarea altei firme = 404', async () => {
    const { companyId } = await firm('PLATINUM');
    const other = await firm('PLATINUM');
    const bare = await prisma.companyPortfolioItem.create({ data: { companyId, title: 'Fără poză' } });
    await expect(submit(companyId, bare.id)).rejects.toMatchObject({ response: { code: ERROR_CODES.INSPIRATION_PORTFOLIO_IMAGE_MISSING } });
    const { itemId } = await workWithImage(other.companyId);
    await expect(submit(companyId, itemId)).rejects.toMatchObject({ status: 404 });

    const own = await workWithImage(companyId);
    const first = await submit(companyId, own.itemId);
    await submissions.withdraw(companyId, first.id);
    await expect(submissions.withdraw(other.companyId, first.id)).rejects.toMatchObject({ status: 404 });
    const second = await submit(companyId, own.itemId);
    expect(second.id).not.toBe(first.id);
    expect((await submissions.list(companyId)).map((s) => s.id)).toEqual([second.id]);
  });

  it('adminul decide pe versiunea vazuta: dupa o modificare a firmei, aprobarea / respingerea veche da 409 si nu publica nimic', async () => {
    const { companyId } = await firm('PLATINUM');
    const { itemId } = await workWithImage(companyId);
    const sent = await submit(companyId, itemId);
    const [seen] = (await inspiration.listAdmin()).filter((p) => p.id === sent.id);
    expect(seen.submittedAt).toBe(sent.submittedAt);
    // firma schimba titlul cat timp cardul e deschis la admin (ramane PENDING, aceeasi poza)
    await new Promise((r) => setTimeout(r, 5));
    await submissions.update(companyId, sent.id, { title: 'Alt titlu, nevazut de admin', roomType: 'KITCHEN', colors: [], materials: [] });
    const conflict = { response: { code: ERROR_CODES.CONCURRENT_MODIFICATION } };
    await expect(inspiration.approve(sent.id, seen.submittedAt!)).rejects.toMatchObject(conflict);
    await expect(inspiration.reject(sent.id, 'Poza e neclară', seen.submittedAt!)).rejects.toMatchObject(conflict);
    await expect(inspiration.approve(sent.id, 'nu-e-data')).rejects.toMatchObject(conflict);
    expect(await publicIds(companyId)).toEqual([]);
    // pe versiunea noua, aprobarea merge
    const [fresh] = (await inspiration.listAdmin()).filter((p) => p.id === sent.id);
    await inspiration.approve(sent.id, fresh.submittedAt!);
    expect(await publicIds(companyId)).toEqual([sent.id]);
  });

  it('adminul: aproba / respinge cu motiv; nu schimba firma, poza sau publicarea unei poze a firmei', async () => {
    const { companyId } = await firm('PLATINUM');
    const { itemId } = await workWithImage(companyId);
    const sent = await submit(companyId, itemId);
    await inspiration.reject(sent.id, 'Poza e neclară', sent.submittedAt!);
    const [mine] = await submissions.list(companyId);
    expect([mine.reviewStatus, mine.rejectionReason, mine.publiclyVisible]).toEqual(['REJECTED', 'Poza e neclară', false]);
    const locked = { response: { code: ERROR_CODES.INSPIRATION_COMPANY_PHOTO_LOCKED } };
    await expect(inspiration.update(sent.id, { published: true })).rejects.toMatchObject(locked);
    await expect(inspiration.update(sent.id, { companyId })).rejects.toMatchObject(locked);
    await expect(inspiration.presignImage(sent.id, { filename: 'a.jpg', mimeType: 'image/jpeg', sizeBytes: 10 })).rejects.toMatchObject(locked);
    // etichetele le poate corecta
    await expect(inspiration.update(sent.id, { title: 'Bucătărie albă (corectat)' })).resolves.toMatchObject({ title: 'Bucătărie albă (corectat)' });
  });

  it('e-mailul „un client s-a inspirat”: o data pe (cerere, firma), catre proprietar si manageri, doar pentru pozele firmelor', async () => {
    const a = await firm('PLATINUM');
    const b = await firm('PLATINUM');
    const workA1 = await workWithImage(a.companyId, 'Living 1');
    const workA2 = await workWithImage(a.companyId, 'Living 2');
    const p1 = await submit(a.companyId, workA1.itemId, 'Living cu bibliotecă');
    const p2 = await submit(a.companyId, workA2.itemId, 'Living cu raft');
    await inspiration.approve(p1.id, p1.submittedAt!);
    await inspiration.approve(p2.id, p2.submittedAt!);
    // revizia PL-3: o poza respinsa (sau din nou la verificare) nu mai anunta firma
    const workB = await workWithImage(b.companyId, 'Living 3');
    const rejectedOfB = await submit(b.companyId, workB.itemId, 'Living respins');
    await inspiration.reject(rejectedOfB.id, 'Poza e neclară', rejectedOfB.submittedAt!);
    const adminPhotoOfB = await prisma.inspirationPhoto.create({
      data: { companyId: b.companyId, title: 'Poză din Admin', roomType: 'LIVING', imageUrl: 'https://example.test/b.jpg', published: true, colors: [], materials: [], systems: [] },
    });
    const calls: { key: string; type: string; payload: unknown; targets: string[] }[] = [];
    const outbox = { record: async (_tx: unknown, key: string, type: string, payload: unknown, targets: string[]) => void calls.push({ key, type, payload, targets }) };
    const requestId = randomUUID();
    await prisma.$transaction((tx) => recordPortfolioInspirationUse(tx, outbox as never, requestId, [p1.id, p2.id, adminPhotoOfB.id, rejectedOfB.id]));
    expect(calls).toEqual([
      {
        key: `inspiration.portfolio_used:${requestId}:${a.companyId}`,
        type: 'inspiration.portfolio_used',
        payload: { companyId: a.companyId, photoTitles: ['Living cu bibliotecă', 'Living cu raft'] },
        targets: [a.ownerId],
      },
    ]);
  });
});
