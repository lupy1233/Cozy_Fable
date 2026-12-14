import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  ERROR_CODES,
  QUOTING_LOGO_MAX_BYTES,
  QUOTING_LOGO_MIME_TYPES,
  isReservedBrandedFormSlug,
  type AdminBrandedFormInput,
  type BrandedFormDto,
  type BrandedFormLogoStatus,
  type BrandedFormPublicDto,
  type BrandedFormSettingsInput,
  type PresignUploadResultDto,
} from '@marketplace/shared';
import { Prisma, type Attachment, type CompanyBrandedForm } from '@prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { StorageService } from '../../infra/storage/storage.service';
import { EntitlementsService } from '../entitlements/entitlements.service';
import { BRANDED_FORM_LOGO_ENTITY_TYPE, UploadsService, type PresignInput } from '../uploads/uploads.service';

type Db = PrismaService | Prisma.TransactionClient;

// cate incarcari de logo tine o firma deodata (cel activ + unul in curs + o reincercare)
const MAX_LOGO_UPLOADS = 3;

// PL-3 (D-OR-36): formularul de cerere cu brandul firmei. „Disponibil” = randul exista, adminul l-a pornit,
// firma e aprobata si nestearsa, iar planul ei activ include BRANDED_REQUEST_FORM. Toate caile (pagina publica,
// ciorna, publicarea, preluarea) folosesc aceeasi verificare.
@Injectable()
export class BrandedFormsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly uploads: UploadsService,
    private readonly entitlements: EntitlementsService,
  ) {}

  /* ----------------------------- disponibilitatea ----------------------------- */

  private async availableRow(
    where: { slug: string } | { companyId: string },
    db: Db = this.prisma,
  ): Promise<(CompanyBrandedForm & { company: { name: string } }) | null> {
    const row = await db.companyBrandedForm.findFirst({
      where: { ...where, enabled: true, company: { status: 'APPROVED', deletedAt: null } },
      include: { company: { select: { name: true } } },
    });
    if (!row) return null;
    const withFeature = await this.entitlements.companiesWithFeature([row.companyId], 'BRANDED_REQUEST_FORM', db);
    return withFeature.has(row.companyId) ? row : null;
  }

  // ciorna din /f/<slug>: firma tinta sau null (acelasi raspuns pentru necunoscut / oprit / fara plan)
  async resolveSlug(slug: string, db: Db = this.prisma): Promise<{ companyId: string; companyName: string } | null> {
    const normalized = slug.trim().toLowerCase();
    if (!normalized) return null;
    const row = await this.availableRow({ slug: normalized }, db);
    return row ? { companyId: row.companyId, companyName: row.company.name } : null;
  }

  // publicarea / preluarea unei cereri directe: formularul firmei merge inca
  async isAvailableForCompany(companyId: string, db: Db = this.prisma): Promise<boolean> {
    return (await this.availableRow({ companyId }, db)) !== null;
  }

  async publicBySlug(slug: string): Promise<BrandedFormPublicDto> {
    const normalized = slug.trim().toLowerCase();
    const row = normalized ? await this.availableRow({ slug: normalized }) : null;
    if (!row) return { available: false };
    const logo = await this.logo(row.companyId);
    return {
      available: true,
      slug: row.slug,
      companyName: row.company.name,
      primaryColor: row.primaryColor,
      title: { ro: row.titleRo, en: row.titleEn },
      welcome: { ro: row.welcomeRo, en: row.welcomeEn },
      logoUrl: logo.row ? await this.storage.getPresignedDownloadUrl(logo.row.storageKey) : null,
    };
  }

  /* ------------------------------- firma / admin ------------------------------- */

  async getForCompany(companyId: string): Promise<BrandedFormDto | null> {
    const row = await this.prisma.companyBrandedForm.findUnique({ where: { companyId } });
    return row ? this.toDto(row) : null;
  }

  // proprietarul (COMPANY_PROFILE_EDIT + cheia de plan, din garzi): doar dupa ce adminul a pornit formularul
  async updateByCompany(companyId: string, userId: string, dto: BrandedFormSettingsInput): Promise<BrandedFormDto> {
    const changed = await this.prisma.companyBrandedForm.updateMany({
      where: { companyId, enabled: true },
      data: { ...this.settingsData(dto), updatedByUserId: userId },
    });
    if (changed.count === 0) throw this.unavailable();
    return (await this.getForCompany(companyId)) as BrandedFormDto;
  }

  async getForAdmin(companyId: string): Promise<{ companyId: string; form: BrandedFormDto | null }> {
    await this.requireCompany(companyId);
    return { companyId, form: await this.getForCompany(companyId) };
  }

  // adminul: comutatorul, slug-ul (schimbat = linkul vechi nu mai merge) si setarile
  async upsertByAdmin(companyId: string, userId: string, dto: AdminBrandedFormInput): Promise<BrandedFormDto> {
    await this.requireCompany(companyId);
    const slug = dto.slug.trim().toLowerCase();
    if (isReservedBrandedFormSlug(slug)) {
      throw new BadRequestException({ code: ERROR_CODES.BRANDED_FORM_SLUG_RESERVED, message: 'This link name is reserved' });
    }
    const data = { ...this.settingsData(dto), slug, enabled: dto.enabled, updatedByUserId: userId };
    try {
      await this.prisma.companyBrandedForm.upsert({ where: { companyId }, create: { companyId, ...data }, update: data });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new ConflictException({ code: ERROR_CODES.BRANDED_FORM_SLUG_TAKEN, message: 'This link name is used by another company' });
      }
      throw e;
    }
    return (await this.getForCompany(companyId)) as BrandedFormDto;
  }

  /* ---------------------------------- logo-ul ---------------------------------- */

  // proprietarul: doar cu formularul pornit; adminul: oricand exista randul (pregateste versiunea inainte de pornire)
  async presignLogo(companyId: string, input: PresignInput, by: 'COMPANY' | 'ADMIN'): Promise<PresignUploadResultDto> {
    await this.requireEditableRow(companyId, by);
    if (!(QUOTING_LOGO_MIME_TYPES as readonly string[]).includes(input.mimeType)) {
      throw new BadRequestException({ code: ERROR_CODES.FILE_TYPE_NOT_ALLOWED, message: 'Only JPEG, PNG or WebP images are allowed' });
    }
    if (!Number.isInteger(input.sizeBytes) || input.sizeBytes <= 0 || input.sizeBytes > QUOTING_LOGO_MAX_BYTES) {
      throw new BadRequestException({ code: ERROR_CODES.FILE_TOO_LARGE, message: 'The logo must be at most 2 MB' });
    }
    await this.pruneLogos(companyId, true);
    return this.uploads.presign(BRANDED_FORM_LOGO_ENTITY_TYPE, companyId, input, MAX_LOGO_UPLOADS);
  }

  async confirmLogo(companyId: string, attachmentId: string, by: 'COMPANY' | 'ADMIN') {
    await this.requireEditableRow(companyId, by);
    const a = await this.uploads.confirm(BRANDED_FORM_LOGO_ENTITY_TYPE, companyId, attachmentId);
    if (a.status === 'SAFE') await this.pruneLogos(companyId, false);
    return { ...a, downloadUrl: null };
  }

  async removeLogo(companyId: string, by: 'COMPANY' | 'ADMIN') {
    await this.requireEditableRow(companyId, by);
    const rows = await this.prisma.attachment.findMany({ where: { entityType: BRANDED_FORM_LOGO_ENTITY_TYPE, entityId: companyId } });
    await this.deleteRows(rows);
    return { removed: rows.length };
  }

  // logo-ul activ = cel mai nou atasament SAFE; o incarcare mai noua in curs / respinsa se arata doar fara logo activ
  private async logo(companyId: string): Promise<{ status: BrandedFormLogoStatus; row: Attachment | null }> {
    const rows = await this.prisma.attachment.findMany({
      where: { entityType: BRANDED_FORM_LOGO_ENTITY_TYPE, entityId: companyId },
      orderBy: { createdAt: 'desc' },
    });
    const safe = rows.find((r) => r.status === 'SAFE') ?? null;
    if (safe) return { status: 'SAFE', row: safe };
    const newest = rows[0];
    if (!newest) return { status: 'NONE', row: null };
    return { status: newest.status === 'BLOCKED' ? 'BLOCKED' : 'PENDING', row: null };
  }

  private async pruneLogos(companyId: string, keepActive: boolean): Promise<void> {
    const rows = await this.prisma.attachment.findMany({
      where: { entityType: BRANDED_FORM_LOGO_ENTITY_TYPE, entityId: companyId },
      orderBy: { createdAt: 'desc' },
    });
    const keep = new Set<string>();
    const safe = rows.find((r) => r.status === 'SAFE');
    if (safe) keep.add(safe.id);
    if (keepActive) {
      const fresh = Date.now() - 60 * 60 * 1000;
      for (const r of rows) {
        if ((r.status === 'PENDING_UPLOAD' || r.status === 'PENDING_SCAN') && r.createdAt.getTime() > fresh) keep.add(r.id);
      }
    }
    await this.deleteRows(rows.filter((r) => !keep.has(r.id)));
  }

  private async deleteRows(rows: Attachment[]): Promise<void> {
    for (const r of rows) {
      const gone = await this.prisma.attachment.deleteMany({ where: { id: r.id, storageKey: r.storageKey } });
      if (gone.count > 0) await this.storage.deleteObject(r.storageKey).catch(() => undefined);
    }
  }

  /* --------------------------------- ajutatoare --------------------------------- */

  private settingsData(dto: BrandedFormSettingsInput) {
    const out: Prisma.CompanyBrandedFormUncheckedUpdateInput = {};
    if (dto.primaryColor !== undefined) out.primaryColor = dto.primaryColor;
    if (dto.titleRo !== undefined) out.titleRo = dto.titleRo;
    if (dto.titleEn !== undefined) out.titleEn = dto.titleEn;
    if (dto.welcomeRo !== undefined) out.welcomeRo = dto.welcomeRo;
    if (dto.welcomeEn !== undefined) out.welcomeEn = dto.welcomeEn;
    return out as Record<string, string | null>;
  }

  private async requireCompany(companyId: string): Promise<void> {
    const company = await this.prisma.company.findFirst({ where: { id: companyId, deletedAt: null }, select: { id: true } });
    if (!company) throw new NotFoundException({ code: ERROR_CODES.NOT_FOUND, message: 'Company not found' });
  }

  private async requireEditableRow(companyId: string, by: 'COMPANY' | 'ADMIN'): Promise<void> {
    const row = await this.prisma.companyBrandedForm.findUnique({ where: { companyId }, select: { enabled: true } });
    if (!row || (by === 'COMPANY' && !row.enabled)) throw this.unavailable();
  }

  private unavailable() {
    return new ConflictException({ code: ERROR_CODES.BRANDED_FORM_UNAVAILABLE, message: 'The branded request form is not available' });
  }

  private async toDto(row: CompanyBrandedForm): Promise<BrandedFormDto> {
    const [logo, available, company] = await Promise.all([
      this.logo(row.companyId),
      this.isAvailableForCompany(row.companyId),
      this.entitlements.companiesWithFeature([row.companyId], 'BRANDED_REQUEST_FORM'),
    ]);
    return {
      slug: row.slug,
      enabled: row.enabled,
      planIncludesFeature: company.has(row.companyId),
      available,
      primaryColor: row.primaryColor,
      titleRo: row.titleRo,
      titleEn: row.titleEn,
      welcomeRo: row.welcomeRo,
      welcomeEn: row.welcomeEn,
      logo: { status: logo.status, url: logo.row ? await this.storage.getPresignedDownloadUrl(logo.row.storageKey) : null },
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
