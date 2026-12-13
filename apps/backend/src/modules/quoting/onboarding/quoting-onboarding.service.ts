import {
  ERROR_CODES,
  QUOTING_LOGO_MAX_BYTES,
  QUOTING_LOGO_MIME_TYPES,
  type PresignUploadResultDto,
  type QuotingCommonCatalogResultDto,
  type QuotingLogoStatus,
  type QuotingOnboardingStatusDto,
} from '@marketplace/shared';
import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import type { Attachment } from '@prisma/client';
import type { CompanyContext } from '../../../common/company-context/company-context';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import { runTx } from '../../../infra/prisma/tx';
import { StorageService } from '../../../infra/storage/storage.service';
import { roleDefaultProblem, roleGroups } from '../../supplier-catalog/catalog-item-shape';
import { QUOTING_LOGO_ENTITY_TYPE, UploadsService, type PresignInput } from '../../uploads/uploads.service';
import { sectionsFromRow } from '../catalog-resolver.service';

// cate incarcari de logo poate tine o firma deodata (logo-ul activ + unul in curs de inlocuire + o reincercare)
export const MAX_QUOTING_LOGO_UPLOADS = 3;
// logo-ul ajunge in oferta PDF ca imagine incorporata: se citeste cel mult atat din storage
const LOGO_READ_MAX_BYTES = QUOTING_LOGO_MAX_BYTES;

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const positive = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0;

// OR-4 2d — asistentul de pornire (docs/20 OR-4, livrabilul 6). Fara tabel nou: starea se deduce din date (antetul si
// regulile din company_pricing_rules, catalogul firmei, proiectele), iar logo-ul e un atasament (entity_type QUOTING_LOGO,
// entity_id = firma) incarcat prin acelasi drum ca pozele din portofoliu: adresa presemnata, confirmare, scan care
// re-encodeaza imaginea (fara EXIF) si verifica tipul dupa continut. Logo-ul activ = cel mai nou atasament SAFE.
@Injectable()
export class QuotingOnboardingService {
  private readonly logger = new Logger(QuotingOnboardingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly uploads: UploadsService,
  ) {}

  async status(ctx: CompanyContext, userId: string): Promise<QuotingOnboardingStatusDto> {
    const companyId = ctx.companyId;
    const [company, user, rules, commonAvailable, selected, ownItems, roleDefaults, projects, latest, logo] = await Promise.all([
      this.prisma.company.findUnique({ where: { id: companyId }, select: { name: true, addressText: true, city: true, county: true, billingEmail: true } }),
      this.prisma.user.findUnique({ where: { id: userId }, select: { email: true } }),
      this.prisma.companyPricingRules.findUnique({ where: { companyId } }),
      this.prisma.supplierCatalogItem.count({ where: { isActive: true } }),
      this.prisma.companyCatalogSelection.count({ where: { companyId, isActive: true } }),
      this.prisma.companyCatalogItem.count({ where: { companyId, archivedAt: null, isActive: true } }),
      this.prisma.companyRoleDefault.count({ where: { companyId } }),
      this.prisma.quotingProject.count({ where: { companyId, deletedAt: null } }),
      this.prisma.quotingProject.findFirst({ where: { companyId, deletedAt: null }, orderBy: { createdAt: 'desc' }, select: { id: true, title: true } }),
      this.logo(companyId),
    ]);
    const sections = rules ? sectionsFromRow(rules) : null;
    const header = sections?.document?.header ?? null;
    const markup = sections?.simple?.markup as Record<string, unknown> | undefined;
    const labourRate = (sections?.simple as { labourRateValue?: unknown } | undefined)?.labourRateValue;
    const address = [text(company?.addressText), text(company?.city), text(company?.county)].filter(Boolean).join(', ');
    return {
      company: { name: company?.name ?? '' },
      proposedHeader: { address: address || null, email: text(company?.billingEmail) ?? text(user?.email) },
      headerSaved: !!header && Object.values(header).some((v) => text(v) !== null),
      logo: { status: logo.status, url: logo.row ? await this.storage.getPresignedDownloadUrl(logo.row.storageKey) : null },
      catalog: { commonAvailable, selected, ownItems, roleDefaults },
      rulesSaved: !!rules,
      markupsSet: !!markup && ['materials', 'hardware', 'labour'].some((k) => positive(markup[k])),
      labourRateSet: typeof labourRate === 'number' && Number.isFinite(labourRate) && labourRate >= 0,
      projects,
      latestProject: latest,
    };
  }

  // „Folosesc catalogul comun” (pasul 2): bifeaza toate articolele comune active pe care firma nu le are inca (o selectie
  // existenta, cu pretul ei sau oprita, nu se atinge) si propune articolul implicit pe fiecare rol fara implicit: primul
  // articol folosit al rolului (dupa nume). Fara implicitul pe rol, retetele lasa feroneria afara din pret.
  // Idempotenta: a doua apasare nu schimba nimic.
  async useCommonCatalog(ctx: CompanyContext): Promise<QuotingCommonCatalogResultDto> {
    const companyId = ctx.companyId;
    return runTx(this.prisma, 'write', async (tx) => {
      // aceeasi firma, doua apasari simultane: una dupa alta (implicitele pe rol se aleg pe selectiile deja scrise)
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`quoting-onboarding-catalog:${companyId}`}, 0))::text`;
      // articolele comune spre care se scriu chei straine: FOR KEY SHARE, in ordinea id-urilor (ca importul si Adminul);
      // o schimbare de pret din Admin nu asteapta, o stergere da
      const common = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "supplier_catalog_items" WHERE "is_active" = true ORDER BY "id" FOR KEY SHARE`;
      const existing = new Set((await tx.companyCatalogSelection.findMany({ where: { companyId }, select: { supplierItemId: true } })).map((s) => s.supplierItemId));
      const toAdd = common.filter((c) => !existing.has(c.id));
      if (toAdd.length > 0) {
        await tx.companyCatalogSelection.createMany({ data: toAdd.map((c) => ({ companyId, supplierItemId: c.id, isActive: true })), skipDuplicates: true });
      }
      const roles = await roleGroups(tx, companyId);
      const taken = new Set((await tx.companyRoleDefault.findMany({ where: { companyId }, select: { roleCode: true } })).map((d) => d.roleCode));
      const used = await tx.companyCatalogSelection.findMany({
        where: { companyId, isActive: true, supplierItem: { isActive: true } },
        select: { supplierItemId: true, supplierItem: { select: { roleCode: true, group: true, nameRo: true } } },
      });
      used.sort((a, b) => a.supplierItem.nameRo.localeCompare(b.supplierItem.nameRo, 'ro') || a.supplierItemId.localeCompare(b.supplierItemId));
      const defaults: { companyId: string; roleCode: string; supplierItemId: string }[] = [];
      for (const s of used) {
        const roleCode = s.supplierItem.roleCode;
        if (taken.has(roleCode) || !roles.has(roleCode)) continue;
        if (roleDefaultProblem(roleCode, s.supplierItem, roles)) continue;
        taken.add(roleCode);
        defaults.push({ companyId, roleCode, supplierItemId: s.supplierItemId });
      }
      if (defaults.length > 0) await tx.companyRoleDefault.createMany({ data: defaults, skipDuplicates: true });
      return { selected: toAdd.length, roleDefaults: defaults.length, commonAvailable: common.length };
    });
  }

  /* ------------------------------ logo-ul ------------------------------ */
  async presignLogo(ctx: CompanyContext, input: PresignInput): Promise<PresignUploadResultDto> {
    if (!(QUOTING_LOGO_MIME_TYPES as readonly string[]).includes(input.mimeType)) {
      throw new BadRequestException({ code: ERROR_CODES.FILE_TYPE_NOT_ALLOWED, message: 'Only JPEG, PNG or WebP images are allowed' });
    }
    if (!Number.isInteger(input.sizeBytes) || input.sizeBytes <= 0 || input.sizeBytes > QUOTING_LOGO_MAX_BYTES) {
      throw new BadRequestException({ code: ERROR_CODES.FILE_TOO_LARGE, message: 'The logo must be at most 2 MB' });
    }
    // incarcarile vechi (inlocuite, respinse sau abandonate) ies inainte de numaratoare: ramane doar logo-ul activ
    await this.pruneLogos(ctx.companyId, true);
    return this.uploads.presign(QUOTING_LOGO_ENTITY_TYPE, ctx.companyId, input, MAX_QUOTING_LOGO_UPLOADS);
  }

  async confirmLogo(ctx: CompanyContext, attachmentId: string) {
    const a = await this.uploads.confirm(QUOTING_LOGO_ENTITY_TYPE, ctx.companyId, attachmentId);
    // logo-ul nou a trecut scanul: cel vechi iese (o singura imagine pe firma)
    if (a.status === 'SAFE') await this.pruneLogos(ctx.companyId, false);
    return { ...a, downloadUrl: null };
  }

  async removeLogo(ctx: CompanyContext) {
    const rows = await this.prisma.attachment.findMany({ where: { entityType: QUOTING_LOGO_ENTITY_TYPE, entityId: ctx.companyId } });
    await this.deleteRows(rows);
    return { removed: rows.length };
  }

  // logo-ul activ (cel mai nou SAFE) si starea de afisat: o incarcare mai noua in curs / respinsa se arata doar cand nu
  // exista inca un logo activ
  async logo(companyId: string): Promise<{ status: QuotingLogoStatus; row: Attachment | null }> {
    const rows = await this.prisma.attachment.findMany({ where: { entityType: QUOTING_LOGO_ENTITY_TYPE, entityId: companyId }, orderBy: { createdAt: 'desc' } });
    const safe = rows.find((r) => r.status === 'SAFE') ?? null;
    if (safe) return { status: 'SAFE', row: safe };
    const newest = rows[0];
    if (!newest) return { status: 'NONE', row: null };
    return { status: newest.status === 'BLOCKED' ? 'BLOCKED' : 'PENDING', row: null };
  }

  async logoUrl(companyId: string): Promise<string | null> {
    const { row } = await this.logo(companyId);
    return row ? this.storage.getPresignedDownloadUrl(row.storageKey) : null;
  }

  // logo-ul pentru oferta PDF, incorporat (data:): Chromium-ul care tipareste nu iese in retea dupa el. Un logo care nu se
  // poate citi nu opreste documentul (oferta iese fara logo)
  async logoDataUri(companyId: string): Promise<string | null> {
    const { row } = await this.logo(companyId);
    if (!row) return null;
    try {
      const bytes = await this.storage.getObjectBytes(row.storageKey, LOGO_READ_MAX_BYTES);
      return `data:${row.mimeType};base64,${bytes.toString('base64')}`;
    } catch (e) {
      this.logger.warn(`Quoting logo unreadable for company ${companyId}: ${(e as Error)?.name ?? 'error'}`);
      return null;
    }
  }

  // keepActive: la o incarcare noua ramane logo-ul activ (si incarcarile proaspete in curs); dupa un logo nou SAFE ramane
  // doar el
  private async pruneLogos(companyId: string, keepActive: boolean): Promise<void> {
    const rows = await this.prisma.attachment.findMany({ where: { entityType: QUOTING_LOGO_ENTITY_TYPE, entityId: companyId }, orderBy: { createdAt: 'desc' } });
    const safe = rows.filter((r) => r.status === 'SAFE');
    const keep = new Set<string>();
    if (safe[0]) keep.add(safe[0].id);
    if (keepActive) {
      const fresh = Date.now() - 60 * 60 * 1000;
      for (const r of rows) if ((r.status === 'PENDING_UPLOAD' || r.status === 'PENDING_SCAN') && r.createdAt.getTime() > fresh) keep.add(r.id);
    }
    await this.deleteRows(rows.filter((r) => !keep.has(r.id)));
  }

  private async deleteRows(rows: Attachment[]): Promise<void> {
    if (rows.length === 0) return;
    // randul intai (conditionat pe cheie: un scan care a mutat intre timp imaginea pe o cheie curata nu e sters pe jumatate)
    for (const r of rows) {
      const gone = await this.prisma.attachment.deleteMany({ where: { id: r.id, storageKey: r.storageKey } });
      if (gone.count > 0) await this.storage.deleteObject(r.storageKey).catch(() => undefined);
    }
  }
}
