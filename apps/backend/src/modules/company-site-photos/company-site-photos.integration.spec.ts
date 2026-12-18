import { randomUUID } from 'node:crypto';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { ERROR_CODES } from '@marketplace/shared';
import sharp from 'sharp';
import { SettingsService } from '../../common/settings/settings.service';
import { StorageService } from '../../infra/storage/storage.service';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { testDatabaseUrl } from '../../test/db-guard';
import { PLAN_GRID, seedPlanGrid, type PlanGridEntry } from '../billing/plan-grid';
import { SubscriptionsService } from '../billing/subscriptions.service';
import { EntitlementsService } from '../entitlements/entitlements.service';
import { MAX_PORTFOLIO_ITEMS, PortfolioImagesService } from '../uploads/portfolio-images.service';
import { COMPANY_SITE_PHOTO_ENTITY_TYPE, UploadsService } from '../uploads/uploads.service';
import { CompanySitePhotosService } from './company-site-photos.service';
import { SiteFetcher } from './site-fetch';

// D-E15-3 pe PostgreSQL real, cu un site de proba local: acord → cautare → alegere → portofoliu, si retragerea.
jest.setTimeout(120_000);

const url = testDatabaseUrl();
(url ? describe : describe.skip)('D-E15-3 — pozele de pe site-ul firmei', () => {
  const prisma = new PrismaService(url ? { datasources: { db: { url } } } : undefined);
  // stocare in memorie, cu ce foloseste drumul real (scan + curatare)
  const objects = new Map<string, { body: Buffer; mime: string }>();
  const storage = {
    putObject: async (key: string, body: Buffer, mime: string) => void objects.set(key, { body, mime }),
    headObject: async (key: string) => {
      const o = objects.get(key);
      return o ? { sizeBytes: o.body.length, mimeType: o.mime, etag: 'e' } : null;
    },
    getObjectBytes: async (key: string) => objects.get(key)?.body,
    deleteObject: async (key: string) => void objects.delete(key),
    getPresignedDownloadUrl: async (key: string) => `https://storage.example.test/${key}`,
  };
  const jobs: { name: string; data: { companyId: string }; opts: { jobId: string } }[] = [];
  const queue = { add: async (name: string, data: { companyId: string }, opts: { jobId: string }) => void jobs.push({ name, data, opts }) };
  const logged: { action: string; entityId: string; userId: string }[] = [];
  const audit = { log: async (e: { action: string; entityId: string; userId: string }) => void logged.push(e) };
  const entitlements = new EntitlementsService(prisma);
  const subscriptions = new SubscriptionsService(prisma, {} as never, {} as never);
  let on = true;
  const settings = Object.assign(new SettingsService(prisma), { getBool: async () => on });
  const uploads = Object.assign(Object.create(UploadsService.prototype) as UploadsService, { prisma, storage, logger: { warn: () => undefined }, enqueueScan: async () => undefined });
  const portfolio = new PortfolioImagesService(prisma, uploads, storage as never);

  let server: http.Server;
  let port = 0;
  let hits: string[] = [];
  let onImage: (() => Promise<void>) | null = null;
  const images: Record<string, Buffer> = {};
  const fetcher = new SiteFetcher({
    resolve: async () => [{ address: '127.0.0.1', family: 4 }],
    isAllowedAddress: (_ip, host) => host.endsWith('firma-proba.test'),
    portFor: () => port,
  });
  const service = new CompanySitePhotosService(prisma, settings, entitlements, storage as never, uploads, portfolio, audit as never, fetcher, queue as never);

  const tag = randomUUID().slice(0, 6).toUpperCase();
  const grid: PlanGridEntry[] = PLAN_GRID.map((p) => ({ ...p, code: `SITE_${tag}_${p.code}` as PlanGridEntry['code'] }));
  const planIds: Record<string, string> = {};
  const companies: string[] = [];
  const users: string[] = [];
  const SITE = 'http://firma-proba.test/';

  async function firm(plan: 'SILVER' | 'PLATINUM' = 'PLATINUM') {
    const company = await prisma.company.create({
      data: { name: `Firma de probă ${tag}`, cui: randomUUID(), regComNumber: 'test', addressText: 'test', county: 'test', city: 'test', lat: 44.4, lng: 26.1, status: 'APPROVED' },
    });
    companies.push(company.id);
    const user = await prisma.user.create({ data: { email: `site-${randomUUID()}@example.test`, name: 'Proprietar de probă', role: 'COMPANY_USER', passwordHash: 'test-only' } });
    users.push(user.id);
    await prisma.companyMember.create({ data: { userId: user.id, companyId: company.id, role: 'OWNER' } });
    await prisma.$transaction((tx) => subscriptions.grantOrExtend(company.id, planIds[plan], 30, tx));
    return { companyId: company.id, ownerId: user.id };
  }
  const agree = (f: { companyId: string; ownerId: string }, websiteUrl = SITE) => service.saveSource(f.companyId, f.ownerId, { websiteUrl, consent: true });
  const files = (companyId: string) => prisma.attachment.findMany({ where: { entityType: COMPANY_SITE_PHOTO_ENTITY_TYPE, entityId: companyId } });
  const objectsOf = (companyId: string) => [...objects.keys()].filter((k) => k.includes(companyId));

  beforeAll(async () => {
    await seedPlanGrid(prisma, grid);
    for (const base of ['SILVER', 'PLATINUM'] as const) {
      planIds[base] = (await prisma.subscriptionPlan.findUniqueOrThrow({ where: { code: `SITE_${tag}_${base}` } })).id;
    }
    const photo = (color: string, width = 900, height = 700) => sharp({ create: { width, height, channels: 3, background: color } });
    images['/img/bucatarie.jpg'] = await photo('#884422').withExif({ IFD0: { Artist: 'Persoana de proba' } }).jpeg().toBuffer();
    images['/img/copie.jpg'] = images['/img/bucatarie.jpg'];
    images['/img/dressing.png'] = await photo('#224488').png().toBuffer();
    images['/img/mica.jpg'] = await photo('#111111', 200, 150).jpeg().toBuffer();
    images['/img/falsa.jpg'] = Buffer.from('<html>nu e poza</html>');
    const html: Record<string, string> = {
      '/': '<a href="/portofoliu">Portofoliu</a><img src="/img/logo.png"><img src="/img/mica.jpg"><img src="/img/falsa.jpg">',
      '/portofoliu': '<img src="/img/bucatarie.jpg"><img src="/img/copie.jpg"><img src="/img/dressing-200x150.png"><a href="/proiect/dressing">d</a><img src="http://alt-domeniu.test/x.jpg">',
    };
    html['/proiect/dressing'] = '<img src="/img/dressing.png">';
    images['/img/dressing-200x150.png'] = await photo('#224488', 200, 150).png().toBuffer();
    server = http.createServer((req, res) => {
      const path = req.url ?? '';
      hits.push(path);
      if (html[path]) return void res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html[path]);
      if (images[path]) return void (onImage?.() ?? Promise.resolve()).then(() => res.writeHead(200, { 'Content-Type': 'image/jpeg' }).end(images[path]));
      if (path === '/mutat') return void res.writeHead(302, { Location: 'http://sub.firma-proba.test/' }).end();
      if (path === '/fisier') return void res.writeHead(200, { 'Content-Type': 'application/pdf' }).end('x');
      return void res.writeHead(404).end();
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    port = (server.address() as AddressInfo).port;
  });

  beforeEach(() => {
    on = true;
    hits = [];
    jobs.length = 0;
    logged.length = 0;
    onImage = null;
  });

  afterAll(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    const items = await prisma.companyPortfolioItem.findMany({ where: { companyId: { in: companies } }, select: { id: true } });
    await prisma.attachment.deleteMany({ where: { entityId: { in: [...companies, ...items.map((i) => i.id)] } } });
    await prisma.company.deleteMany({ where: { id: { in: companies } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.subscriptionPlan.deleteMany({ where: { id: { in: Object.values(planIds) } } });
    await prisma.$disconnect();
  });

  it('acord → cautare → poza aleasa ajunge lucrare in portofoliu, fara EXIF; cea respinsa nu mai revine', async () => {
    const f = await firm();
    const queued = await agree(f, 'http://firma-proba.test');
    expect([queued.status, queued.websiteUrl, jobs.length]).toEqual(['QUEUED', SITE, 1]);
    expect(logged).toEqual([expect.objectContaining({ action: 'COMPANY_SITE_CONSENT_GIVEN', entityId: f.companyId, userId: f.ownerId })]);

    await service.runImport(f.companyId);
    const found = await service.getForUser(f.ownerId);
    // copia identica, poza mica, sigla, fisierul fals si poza de pe un domeniu inaccesibil nu intra
    expect([found.status, found.lastAdded, found.photos.length]).toEqual(['DONE', 2, 2]);
    expect(await prisma.companyPortfolioItem.count({ where: { companyId: f.companyId } })).toBe(0); // nimic public fara alegerea firmei
    for (const key of objectsOf(f.companyId)) {
      expect(key).toMatch(/\/clean-/);
      expect((await sharp(objects.get(key)?.body).metadata()).exif).toBeUndefined();
    }

    // a doua rulare a aceluiasi job nu mai citeste site-ul
    hits = [];
    await service.runImport(f.companyId);
    expect(hits).toEqual([]);

    const [first, second] = found.photos;
    const afterAdd = await service.addToPortfolio(f.companyId, first.id, '  Bucătărie Pipera ');
    expect(afterAdd.photos.map((p) => p.id)).toEqual([second.id]);
    const [item] = await prisma.companyPortfolioItem.findMany({ where: { companyId: f.companyId } });
    expect(item.title).toBe('Bucătărie Pipera');
    expect((await portfolio.urlsForItems([item.id])).get(item.id)).toContain('/clean-');
    await expect(service.addToPortfolio(f.companyId, first.id, 'Din nou')).rejects.toMatchObject({ status: 404 });

    expect((await service.dismiss(f.companyId, second.id)).photos).toEqual([]);
    expect(await files(f.companyId)).toEqual([]);
    expect(objectsOf(f.companyId)).toHaveLength(1); // doar poza din portofoliu

    // peste o saptamana: aceleasi poze nu se mai descarca si nu se mai propun
    await prisma.companySiteSource.update({ where: { companyId: f.companyId }, data: { requestedAt: new Date(Date.now() - 8 * 86_400_000) } });
    expect(await service.sweep()).toBeGreaterThanOrEqual(1);
    hits = [];
    await service.runImport(f.companyId);
    expect(hits).not.toContain('/img/dressing.png');
    expect((await service.getForUser(f.ownerId)).photos).toEqual([]);
  });

  it('retragerea acordului: pozele nealese se sterg, cele din portofoliu raman; merge si cu functia oprita', async () => {
    const f = await firm();
    await agree(f);
    await service.runImport(f.companyId);
    const { photos } = await service.getForUser(f.ownerId);
    await service.addToPortfolio(f.companyId, photos[0].id, 'Dressing');
    on = false;
    const after = await service.withdrawConsent(f.ownerId);
    expect([after.available, after.consentAt, after.status]).toEqual([false, null, null]);
    expect([await files(f.companyId), await prisma.companySitePhoto.count({ where: { companyId: f.companyId, status: 'NEW' } })]).toEqual([[], 0]);
    expect(objectsOf(f.companyId)).toHaveLength(1);
    expect(await prisma.companyPortfolioItem.count({ where: { companyId: f.companyId } })).toBe(1);
    on = true;
    await expect(service.requestSearch(f.companyId)).rejects.toMatchObject({ response: { code: ERROR_CODES.COMPANY_SITE_CONSENT_REQUIRED } });
    await service.runImport(f.companyId);
    expect(await files(f.companyId)).toEqual([]);
  });

  it('acordul retras IN TIMPUL cautarii: nimic nu se mai scrie', async () => {
    const f = await firm();
    await agree(f);
    onImage = async () => {
      onImage = null;
      await service.withdrawConsent(f.ownerId);
    };
    await service.runImport(f.companyId);
    expect([await files(f.companyId), objectsOf(f.companyId)]).toEqual([[], []]);
    expect((await service.getForUser(f.ownerId)).status).toBeNull();
  });

  it('adresa schimbata: acord nou, pozele vechi nealese dispar; aceeasi adresa nu porneste nimic', async () => {
    const f = await firm();
    await agree(f);
    await service.runImport(f.companyId);
    jobs.length = 0;
    await agree(f);
    expect(jobs).toEqual([]);
    const changed = await agree(f, 'http://www.firma-proba.test/fisier');
    expect([changed.photos, changed.status, jobs.length]).toEqual([[], 'QUEUED', 1]);
    expect(objectsOf(f.companyId)).toEqual([]);
    await service.runImport(f.companyId);
    expect((await service.getForUser(f.ownerId)).failure).toBe('NOT_A_PAGE');
    await agree(f, 'http://firma-proba.test/mutat');
    await service.runImport(f.companyId);
    expect((await service.getForUser(f.ownerId)).failure).toBe('OTHER_SITE');
  });

  it('oprita din Admin sau fara plan: nu se citeste nimic si nu se accepta acordul', async () => {
    const f = await firm();
    on = false;
    await expect(agree(f)).rejects.toMatchObject({ response: { code: ERROR_CODES.COMPANY_SITE_PHOTOS_DISABLED } });
    on = true;
    await agree(f);
    on = false;
    await service.runImport(f.companyId);
    expect([hits, await service.sweep()]).toEqual([[], 0]);
    on = true;
    const silver = await firm('SILVER');
    await agree(silver); // garda de plan e pe ruta; jobul si lista verifica si ele
    await service.runImport(silver.companyId);
    expect(hits).toEqual([]);
    expect((await service.getForUser(silver.ownerId)).available).toBe(false);
  });

  it('o cautare pe ora; plafonul de lucrari; pozele altei firme nu se ating', async () => {
    const [a, b] = [await firm(), await firm()];
    await agree(a);
    await service.runImport(a.companyId);
    await expect(service.requestSearch(a.companyId)).rejects.toMatchObject({ response: { code: ERROR_CODES.COMPANY_SITE_SEARCH_TOO_SOON } });
    await prisma.companySiteSource.update({ where: { companyId: a.companyId }, data: { requestedAt: new Date(Date.now() - 61 * 60_000) } });
    const both = await Promise.allSettled([service.requestSearch(a.companyId), service.requestSearch(a.companyId)]);
    expect(both.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);

    const [photo] = (await service.getForUser(a.ownerId)).photos;
    await expect(service.addToPortfolio(b.companyId, photo.id, 'Furata')).rejects.toMatchObject({ status: 404 });
    await expect(service.dismiss(b.companyId, photo.id)).rejects.toMatchObject({ status: 404 });
    await prisma.companyPortfolioItem.createMany({ data: Array.from({ length: MAX_PORTFOLIO_ITEMS }, (_, i) => ({ companyId: a.companyId, title: `Lucrare ${i}` })) });
    await expect(service.addToPortfolio(a.companyId, photo.id, 'Peste plafon')).rejects.toMatchObject({ response: { code: ERROR_CODES.COMPANY_PORTFOLIO_LIMIT_REACHED } });
    expect((await service.getForUser(a.ownerId)).photos).toHaveLength(2); // nimic pierdut la refuz
  });

  it('doua prime salvari deodata: un singur acord, o singura cautare', async () => {
    const f = await firm();
    await Promise.all([agree(f), agree(f)]);
    expect([jobs.length, logged.length]).toEqual([1, 1]);
  });

  it('un fisier respins mai tarziu la verificare elibereaza locul, si cu functia oprita', async () => {
    const f = await firm();
    await agree(f);
    await service.runImport(f.companyId);
    const [file] = await files(f.companyId);
    await prisma.attachment.update({ where: { id: file.id }, data: { status: 'BLOCKED' } });
    on = false;
    await service.sweep();
    expect((await files(f.companyId)).map((a) => a.id)).not.toContain(file.id);
    expect(objects.has(file.storageKey)).toBe(false);
    expect(await prisma.companySitePhoto.count({ where: { companyId: f.companyId, status: 'NEW' } })).toBe(1);
  });

  // stocarea reala: daca marimea sau tipul scrise de server nu s-ar potrivi, scanul ar respinge tacut orice poza
  const endpoint = process.env.TEST_S3_ENDPOINT;
  (endpoint ? it : it.skip)('poza scrisa de server in MinIO trece verificarea reala', async () => {
    const env: Record<string, string> = {
      S3_ENDPOINT: endpoint as string, S3_REGION: 'us-east-1', S3_BUCKET: process.env.TEST_S3_BUCKET ?? 'uploads',
      S3_ACCESS_KEY: process.env.TEST_S3_ACCESS_KEY ?? 'minioadmin', S3_SECRET_KEY: process.env.TEST_S3_SECRET_KEY ?? 'minioadmin',
    };
    const real = new StorageService({ getOrThrow: (k: string) => env[k], get: (k: string) => env[k] } as never);
    const realUploads = Object.assign(Object.create(UploadsService.prototype) as UploadsService, { prisma, storage: real, logger: { warn: () => undefined } });
    const realService = new CompanySitePhotosService(prisma, settings, entitlements, real, realUploads, new PortfolioImagesService(prisma, realUploads, real), audit as never, fetcher, queue as never);
    const f = await firm();
    try {
      await realService.saveSource(f.companyId, f.ownerId, { websiteUrl: SITE, consent: true });
      await realService.runImport(f.companyId);
      const { photos } = await realService.getForUser(f.ownerId);
      expect(photos).toHaveLength(2);
      const res = await fetch(photos[0].imageUrl);
      expect([res.status, res.headers.get('content-type')]).toEqual([200, 'image/jpeg']);
    } finally {
      const left = await files(f.companyId);
      await realService.withdrawConsent(f.ownerId);
      for (const file of left) expect(await real.headObject(file.storageKey)).toBeNull();
      real.onModuleDestroy();
    }
  });

  it('un angajat fara drept pe profil nu vede si nu retrage acordul', async () => {
    const f = await firm();
    await prisma.companyMember.updateMany({ where: { userId: f.ownerId }, data: { role: 'EMPLOYEE_MANAGED' } });
    await expect(service.getForUser(f.ownerId)).rejects.toMatchObject({ status: 403 });
    await expect(service.withdrawConsent(f.ownerId)).rejects.toMatchObject({ status: 403 });
  });
});
