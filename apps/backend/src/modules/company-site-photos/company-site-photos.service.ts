import {
  type AdminCompanySiteDto,
  COMPANY_SITE_CONSENT_VERSION,
  COMPANY_SITE_PHOTOS_SETTING_KEY,
  COMPANY_SITE_SEARCH_COOLDOWN_MS,
  type CompanySiteFailure,
  type CompanySitePhotosDto,
  type CompanySiteSourceInput,
  ERROR_CODES,
  normalizeCompanySiteUrl,
} from '@marketplace/shared';
import { InjectQueue } from '@nestjs/bullmq';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { type CompanySiteSource, Prisma } from '@prisma/client';
import type { Queue } from 'bullmq';
import { createHash, randomUUID } from 'node:crypto';
import { activeMembershipWhere } from '../../common/company-context/active-membership';
import { companyCan } from '../../common/company-context/company-context';
import { SETTING_DEFAULTS } from '../../common/settings/setting-defaults';
import { SettingsService } from '../../common/settings/settings.service';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { runTx } from '../../infra/prisma/tx';
import { QUEUE_COMPANY_SITE_PHOTOS } from '../../infra/queues/queues.module';
import { StorageService } from '../../infra/storage/storage.service';
import { AuditService } from '../audit/audit.service';
import { EntitlementsService } from '../entitlements/entitlements.service';
import { MAX_PORTFOLIO_ITEMS, PortfolioImagesService } from '../uploads/portfolio-images.service';
import { COMPANY_SITE_PHOTO_ENTITY_TYPE, extForMime, PORTFOLIO_ENTITY_TYPE, UploadsService } from '../uploads/uploads.service';
import { crawlSite, type FoundImage, SITE_CRAWL_LIMITS, SiteCrawlError } from './site-crawl';
import { SiteFetcher } from './site-fetch';
import { imageKey } from './site-html';

export const IMPORT_SITE_PHOTOS_JOB = 'import.company-site-photos';
export const SWEEP_SITE_PHOTOS_JOB = 'sweep.company-site-photos';
// cate poze pot astepta alegerea firmei
export const MAX_WAITING_SITE_PHOTOS = 60;
const RERUN_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
// o cautare ceruta si neinceputa (coada cazuta, server repornit) se pune din nou la rand
const STALE_QUEUED_MS = 15 * 60 * 1000;
const SWEEP_BATCH = 200;

type StoreOutcome = 'ADDED' | 'KNOWN' | 'CONSENT_GONE';

// D-E15-3 (PO 2026-12-18): pozele de pe site-ul firmei. Adresa si acordul le da firma; pozele intra intr-o zona privata,
// din care firma le pune in portofoliu. De acolo, drumul spre Caietul de idei e cel din D-OR-36 (aprobarea adminului).
@Injectable()
export class CompanySitePhotosService {
  private readonly logger = new Logger(CompanySitePhotosService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly entitlements: EntitlementsService,
    private readonly storage: StorageService,
    private readonly uploads: UploadsService,
    private readonly portfolio: PortfolioImagesService,
    private readonly audit: AuditService,
    private readonly fetcher: SiteFetcher,
    @InjectQueue(QUEUE_COMPANY_SITE_PHOTOS) private readonly queue: Queue,
  ) {}

  enabled(): Promise<boolean> {
    return this.settings.getBool(COMPANY_SITE_PHOTOS_SETTING_KEY, SETTING_DEFAULTS.company_site_photos_enabled);
  }

  private async assertEnabled(): Promise<void> {
    if (!(await this.enabled())) {
      throw new ConflictException({ code: ERROR_CODES.COMPANY_SITE_PHOTOS_DISABLED, message: 'Company site photos are turned off' });
    }
  }

  // Citirea si retragerea acordului merg si fara plan, cu firma suspendata sau cu functia oprita: acordul se poate
  // retrage oricand. De aceea nu trec prin CompanyApprovedGuard / PlanFeatureGuard.
  private async managedCompanyId(userId: string): Promise<string> {
    const member = await this.prisma.companyMember.findUnique({ where: activeMembershipWhere(userId) });
    if (!member) throw new NotFoundException({ code: ERROR_CODES.NOT_FOUND, message: 'User is not a member of any company' });
    if (!companyCan({ memberRole: member.role }, 'COMPANY_PROFILE_EDIT')) {
      throw new ForbiddenException({ code: ERROR_CODES.FORBIDDEN, message: 'Your role in the company does not allow this action' });
    }
    return member.companyId;
  }

  async getForUser(userId: string): Promise<CompanySitePhotosDto> {
    return this.view(await this.managedCompanyId(userId));
  }

  private async view(companyId: string): Promise<CompanySitePhotosDto> {
    const [source, available] = await Promise.all([
      this.prisma.companySiteSource.findUnique({ where: { companyId } }),
      this.companyMayUse(companyId),
    ]);
    const next = source?.requestedAt ? source.requestedAt.getTime() + COMPANY_SITE_SEARCH_COOLDOWN_MS : 0;
    return {
      available,
      websiteUrl: source?.websiteUrl ?? null,
      consentAt: source?.consentAt?.toISOString() ?? null,
      status: source?.status ?? null,
      failure: (source?.failure as CompanySiteFailure | null | undefined) ?? null,
      lastRunAt: source?.lastRunAt?.toISOString() ?? null,
      lastAdded: source?.lastAdded ?? 0,
      nextSearchAt: next > Date.now() ? new Date(next).toISOString() : null,
      photos: available && source?.consentAt ? await this.waitingPhotos(companyId) : [],
    };
  }

  // doar pozele trecute de verificare (SAFE), cu legaturi presemnate scurte
  private async waitingPhotos(companyId: string): Promise<CompanySitePhotosDto['photos']> {
    const rows = await this.prisma.companySitePhoto.findMany({
      where: { companyId, status: 'NEW', attachmentId: { not: null } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, attachmentId: true },
    });
    const files = await this.prisma.attachment.findMany({
      where: { id: { in: rows.map((r) => r.attachmentId as string) }, entityType: COMPANY_SITE_PHOTO_ENTITY_TYPE, entityId: companyId, status: 'SAFE' },
      select: { id: true, storageKey: true },
    });
    const keys = new Map(files.map((f) => [f.id, f.storageKey]));
    const photos: Promise<{ id: string; imageUrl: string }>[] = [];
    for (const row of rows) {
      const key = keys.get(row.attachmentId as string);
      if (key) photos.push(this.storage.getPresignedDownloadUrl(key).then((imageUrl) => ({ id: row.id, imageUrl })));
    }
    return Promise.all(photos);
  }

  // pornita din Admin + firma aprobata + functia de plan
  private async companyMayUse(companyId: string): Promise<boolean> {
    if (!(await this.enabled())) return false;
    const company = await this.prisma.company.findFirst({ where: { id: companyId, deletedAt: null, status: 'APPROVED' }, select: { id: true } });
    if (!company) return false;
    return this.entitlements.has(await this.entitlements.forCompany(companyId), 'PORTFOLIO_INSPIRATION');
  }

  // Adresa + acordul. Acordul e legat de adresa: alta adresa = acord nou, iar pozele nealese de la cea veche se sterg.
  async saveSource(companyId: string, userId: string, input: CompanySiteSourceInput): Promise<CompanySitePhotosDto> {
    await this.assertEnabled();
    const websiteUrl = normalizeCompanySiteUrl(input.websiteUrl);
    if (!websiteUrl || input.consent !== true) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_ERROR, message: 'Invalid website address or missing consent' });
    }
    const now = new Date();
    const result = await runTx(this.prisma, 'write', async (tx) => {
      // la prima salvare randul adresei nu exista inca: doua salvari deodata se aseaza pe randul firmei
      await tx.$executeRaw`SELECT id FROM companies WHERE id = ${companyId} FOR UPDATE`;
      await this.lockSource(tx, companyId);
      const current = await tx.companySiteSource.findUnique({ where: { companyId } });
      if (current?.consentAt && current.websiteUrl === websiteUrl) return null; // nimic nou
      const keys = current && current.websiteUrl !== websiteUrl ? await this.deleteWaiting(tx, companyId) : [];
      const data = {
        websiteUrl,
        consentAt: now,
        consentUserId: userId,
        consentVersion: COMPANY_SITE_CONSENT_VERSION,
        status: 'QUEUED' as const,
        failure: null,
        requestedAt: now,
        lastRunAt: null,
        lastAdded: 0,
      };
      const source = await tx.companySiteSource.upsert({ where: { companyId }, create: { companyId, ...data }, update: data });
      return { source, keys };
    });
    if (result) {
      await this.portfolio.deleteObjects(result.keys);
      await this.logConsent('COMPANY_SITE_CONSENT_GIVEN', companyId, userId);
      await this.enqueue(result.source);
    }
    return this.view(companyId);
  }

  async withdrawConsent(userId: string): Promise<CompanySitePhotosDto> {
    const companyId = await this.managedCompanyId(userId);
    const keys = await runTx(this.prisma, 'write', async (tx) => {
      await this.lockSource(tx, companyId);
      const changed = await tx.companySiteSource.updateMany({
        where: { companyId, consentAt: { not: null } },
        data: { consentAt: null, consentUserId: null, consentVersion: null, status: null, failure: null },
      });
      return changed.count === 0 ? null : this.deleteWaiting(tx, companyId);
    });
    if (keys) {
      await this.portfolio.deleteObjects(keys);
      await this.logConsent('COMPANY_SITE_CONSENT_WITHDRAWN', companyId, userId);
    }
    return this.view(companyId);
  }

  private logConsent(action: string, companyId: string, userId: string): Promise<void> {
    return this.audit.log({ userId, role: 'COMPANY_USER', action, entityType: 'company', entityId: companyId });
  }

  async requestSearch(companyId: string): Promise<CompanySitePhotosDto> {
    await this.assertEnabled();
    const now = new Date();
    // conditionat: doua apasari deodata pornesc o singura cautare
    const started = await this.prisma.companySiteSource.updateMany({
      where: {
        companyId,
        consentAt: { not: null },
        OR: [{ requestedAt: null }, { requestedAt: { lte: new Date(now.getTime() - COMPANY_SITE_SEARCH_COOLDOWN_MS) } }],
      },
      data: { requestedAt: now, status: 'QUEUED', failure: null },
    });
    if (started.count > 0) {
      await this.enqueue({ companyId, requestedAt: now });
      return this.view(companyId);
    }
    const source = await this.prisma.companySiteSource.findUnique({ where: { companyId } });
    if (!source?.consentAt || !source.requestedAt) {
      throw new ConflictException({ code: ERROR_CODES.COMPANY_SITE_CONSENT_REQUIRED, message: 'Consent is required first' });
    }
    throw new ConflictException({
      code: ERROR_CODES.COMPANY_SITE_SEARCH_TOO_SOON,
      message: 'A search was requested less than an hour ago',
      details: { nextSearchAt: new Date(source.requestedAt.getTime() + COMPANY_SITE_SEARCH_COOLDOWN_MS).toISOString() },
    });
  }

  // Poza aleasa devine o lucrare in portofoliu (aceleasi reguli ca „Adauga un proiect”: plafon, poza SAFE).
  async addToPortfolio(companyId: string, photoId: string, title: string): Promise<CompanySitePhotosDto> {
    await this.assertEnabled();
    await runTx(this.prisma, 'write', async (tx) => {
      await tx.$executeRaw`SELECT id FROM companies WHERE id = ${companyId} FOR UPDATE`;
      if ((await tx.companyPortfolioItem.count({ where: { companyId } })) >= MAX_PORTFOLIO_ITEMS) {
        throw new ConflictException({
          code: ERROR_CODES.COMPANY_PORTFOLIO_LIMIT_REACHED,
          message: 'Portfolio item limit reached',
          details: { max: MAX_PORTFOLIO_ITEMS },
        });
      }
      const photo = await tx.companySitePhoto.findFirst({ where: { id: photoId, companyId, status: 'NEW' } });
      if (!photo?.attachmentId) throw this.photoNotFound();
      const taken = await tx.companySitePhoto.updateMany({
        where: { id: photoId, companyId, status: 'NEW' },
        data: { status: 'ADDED', attachmentId: null },
      });
      if (taken.count === 0) throw this.photoNotFound();
      const item = await tx.companyPortfolioItem.create({ data: { companyId, title: title.trim() } });
      await tx.attachment.updateMany({
        where: { id: photo.attachmentId, entityType: COMPANY_SITE_PHOTO_ENTITY_TYPE, entityId: companyId },
        data: { entityType: PORTFOLIO_ENTITY_TYPE },
      });
      await this.portfolio.attachInTx(tx, companyId, item.id, photo.attachmentId);
    });
    return this.view(companyId);
  }

  // Data la o parte: fisierul se sterge, amprenta ramane (poza nu mai e propusa).
  async dismiss(companyId: string, photoId: string): Promise<CompanySitePhotosDto> {
    const keys = await this.dismissWhere({ id: photoId, companyId });
    if (!keys) throw this.photoNotFound();
    return this.view(companyId);
  }

  private async dismissWhere(where: { id?: string; attachmentId?: string; companyId: string }): Promise<string[] | null> {
    const keys = await runTx(this.prisma, 'write', async (tx) => {
      const photo = await tx.companySitePhoto.findFirst({ where: { ...where, status: 'NEW' } });
      if (!photo) return null;
      const changed = await tx.companySitePhoto.updateMany({ where: { id: photo.id, status: 'NEW' }, data: { status: 'DISMISSED', attachmentId: null } });
      if (changed.count === 0) return null;
      return this.deleteFiles(tx, where.companyId, photo.attachmentId ? [photo.attachmentId] : []);
    });
    if (keys) await this.portfolio.deleteObjects(keys);
    return keys;
  }

  async adminGet(companyId: string): Promise<AdminCompanySiteDto | null> {
    const source = await this.prisma.companySiteSource.findUnique({ where: { companyId }, select: { websiteUrl: true, consentAt: true } });
    return source ? { websiteUrl: source.websiteUrl, consentAt: source.consentAt?.toISOString() ?? null } : null;
  }

  // ===== jobul =====

  async enqueue(source: Pick<CompanySiteSource, 'companyId' | 'requestedAt'>): Promise<void> {
    try {
      // cate un job pe cerere (nu pe firma): o adresa schimbata in timpul unei cautari isi primeste cautarea ei
      const jobId = `site-photos-${source.companyId}-${source.requestedAt?.getTime() ?? 0}`;
      await this.queue.add(
        IMPORT_SITE_PHOTOS_JOB,
        { companyId: source.companyId },
        { jobId, attempts: 3, backoff: { type: 'exponential', delay: 30_000 }, removeOnComplete: true, removeOnFail: 100 },
      );
    } catch {
      // QUEUED in baza = intentia durabila; maturarea din ora urmatoare o reia
      this.logger.warn(`Site photo import scheduling deferred for company ${source.companyId}`);
    }
  }

  // O data pe ora: firmele cu ultima cautare mai veche de 7 zile + cautarile cerute care nu au pornit.
  async sweep(now = new Date()): Promise<number> {
    await this.dropUnusable(); // si cu functia oprita: doar curata
    if (!(await this.enabled())) return 0;
    const rows = await this.prisma.companySiteSource.findMany({
      where: {
        consentAt: { not: null },
        company: { status: 'APPROVED', deletedAt: null },
        OR: [
          { status: 'QUEUED', requestedAt: { lt: new Date(now.getTime() - STALE_QUEUED_MS) } },
          { status: { in: ['DONE', 'FAILED'] }, requestedAt: { lt: new Date(now.getTime() - RERUN_AFTER_MS) } },
        ],
      },
      orderBy: [{ requestedAt: 'asc' }, { companyId: 'asc' }],
      select: { companyId: true, consentAt: true, requestedAt: true },
    });
    const allowed = await this.entitlements.companiesWithFeature(rows.map((r) => r.companyId), 'PORTFOLIO_INSPIRATION', this.prisma, now);
    const due = rows.filter((r) => allowed.has(r.companyId)).slice(0, SWEEP_BATCH);
    let started = 0;
    for (const row of due) {
      const changed = await this.prisma.companySiteSource.updateMany({
        where: { companyId: row.companyId, consentAt: row.consentAt, requestedAt: row.requestedAt },
        data: { requestedAt: now, status: 'QUEUED', failure: null },
      });
      if (changed.count === 0) continue;
      await this.enqueue({ companyId: row.companyId, requestedAt: now });
      started += 1;
    }
    return started;
  }

  // Pozele care nu mai pot fi alese: fisier respins la o verificare reluata mai tarziu (altfel ocupa un loc pe veci).
  private async dropUnusable(): Promise<void> {
    const blocked = await this.prisma.attachment.findMany({
      where: { entityType: COMPANY_SITE_PHOTO_ENTITY_TYPE, status: 'BLOCKED' },
      orderBy: { id: 'asc' },
      take: SWEEP_BATCH,
      select: { id: true, entityId: true },
    });
    for (const file of blocked) await this.dismissWhere({ attachmentId: file.id, companyId: file.entityId });
  }

  // Idempotent: doar o cautare ceruta (QUEUED) ruleaza; fiecare poza se scrie doar daca acordul citit la inceput e inca
  // in vigoare (aceeasi adresa, aceeasi data), sub blocarea randului pe care il schimba si retragerea.
  async runImport(companyId: string): Promise<void> {
    const source = await this.prisma.companySiteSource.findUnique({ where: { companyId } });
    if (!source?.consentAt || source.status !== 'QUEUED' || !(await this.companyMayUse(companyId))) return;
    const [known, waiting] = await Promise.all([
      this.prisma.companySitePhoto.findMany({ where: { companyId }, select: { sourceUrl: true } }),
      this.prisma.companySitePhoto.count({ where: { companyId, status: 'NEW' } }),
    ]);
    const room = Math.min(SITE_CRAWL_LIMITS.newPhotos, MAX_WAITING_SITE_PHOTOS - waiting);
    let added = 0;
    let failure: CompanySiteFailure | null = null;
    if (room > 0) {
      const knownKeys = new Set(known.map((k) => imageKey(new URL(k.sourceUrl))));
      const signal = AbortSignal.timeout(SITE_CRAWL_LIMITS.totalTimeoutMs);
      try {
        for await (const image of crawlSite(this.fetcher, source.websiteUrl, knownKeys, signal)) {
          // comutatorul din Admin opreste si o cautare in curs
          if (!(await this.enabled())) break;
          const outcome = await this.storeCandidate(source, image);
          if (outcome === 'CONSENT_GONE') return;
          if (outcome === 'ADDED') added += 1;
          if (added >= room) break;
        }
      } catch (error) {
        if (!(error instanceof SiteCrawlError)) throw error; // baza / stocarea: BullMQ reincearca
        failure = error.failure;
      }
    }
    await this.prisma.companySiteSource.updateMany({
      where: this.sameConsent(source),
      data: { status: failure ? 'FAILED' : 'DONE', failure, lastRunAt: new Date(), lastAdded: added },
    });
    this.logger.log(`Site photo import finished for company ${companyId}: ${added} new${failure ? `, ${failure}` : ''}`);
  }

  private sameConsent(source: CompanySiteSource): Prisma.CompanySiteSourceWhereInput {
    return { companyId: source.companyId, consentAt: source.consentAt, websiteUrl: source.websiteUrl };
  }

  private async storeCandidate(source: CompanySiteSource, image: FoundImage): Promise<StoreOutcome> {
    const { companyId } = source;
    const contentHash = createHash('sha256').update(image.bytes).digest('hex');
    const known = await this.prisma.companySitePhoto.findUnique({
      where: { companyId_contentHash: { companyId, contentHash } },
      select: { id: true },
    });
    if (known) return 'KNOWN';

    const attachmentId = randomUUID();
    // nume neutru: nimic din adresa site-ului nu ajunge in cheie
    const filename = `site-photo.${extForMime(image.mimeType)}`;
    const storageKey = `${COMPANY_SITE_PHOTO_ENTITY_TYPE.toLowerCase()}/${companyId}/${attachmentId}/${filename}`;
    await this.storage.putObject(storageKey, image.bytes, image.mimeType);
    let outcome: StoreOutcome = 'KNOWN';
    try {
      outcome = await runTx(this.prisma, 'write', async (tx): Promise<StoreOutcome> => {
        const held = await tx.companySiteSource.updateMany({ where: this.sameConsent(source), data: { updatedAt: new Date() } });
        if (held.count === 0) return 'CONSENT_GONE';
        await tx.attachment.create({
          data: {
            id: attachmentId,
            entityType: COMPANY_SITE_PHOTO_ENTITY_TYPE,
            entityId: companyId,
            filename,
            mimeType: image.mimeType,
            sizeBytes: image.bytes.length,
            storageKey,
            status: 'PENDING_SCAN',
          },
        });
        await tx.companySitePhoto.create({ data: { companyId, sourceUrl: image.url, contentHash, attachmentId } });
        return 'ADDED';
      });
    } catch (error) {
      // aceeasi poza, scrisa intre timp de o alta rulare
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
    } finally {
      if (outcome !== 'ADDED') await this.storage.deleteObject(storageKey).catch(() => undefined);
    }
    if (outcome !== 'ADDED') return outcome;

    // verificarea si curatarea (EXIF, GPS) folosite la toate incarcarile; daca pica, le reia coada de fisiere
    await this.uploads.scan(attachmentId).catch(() => this.uploads.enqueueScan(attachmentId));
    const blocked = await this.prisma.attachment.findFirst({ where: { id: attachmentId, status: 'BLOCKED' }, select: { id: true } });
    if (!blocked) return 'ADDED';
    await this.dismissWhere({ attachmentId, companyId });
    return 'KNOWN';
  }

  // ===== ajutoare =====

  private photoNotFound(): NotFoundException {
    return new NotFoundException({ code: ERROR_CODES.NOT_FOUND, message: 'Photo not found' });
  }

  private async lockSource(tx: Prisma.TransactionClient, companyId: string): Promise<void> {
    await tx.$executeRaw`SELECT company_id FROM company_site_sources WHERE company_id = ${companyId} FOR UPDATE`;
  }

  // Pozele inca nealese dispar cu totul (si amprenta: la un acord nou pot fi propuse iar).
  private async deleteWaiting(tx: Prisma.TransactionClient, companyId: string): Promise<string[]> {
    const rows = await tx.$queryRaw<{ id: string; attachment_id: string | null }[]>`
      DELETE FROM company_site_photos WHERE company_id = ${companyId} AND status = 'NEW' RETURNING id, attachment_id`;
    return this.deleteFiles(tx, companyId, rows.flatMap((r) => (r.attachment_id ? [r.attachment_id] : [])));
  }

  // Doar fisierele ramase in zona privata (o poza aleasa intre timp apartine deja portofoliului).
  private async deleteFiles(tx: Prisma.TransactionClient, companyId: string, attachmentIds: string[]): Promise<string[]> {
    const where = { id: { in: attachmentIds }, entityType: COMPANY_SITE_PHOTO_ENTITY_TYPE, entityId: companyId };
    const files = await tx.attachment.findMany({ where, select: { storageKey: true } });
    await tx.attachment.deleteMany({ where });
    return files.map((f) => f.storageKey);
  }
}
