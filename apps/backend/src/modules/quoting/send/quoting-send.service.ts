import { safeErrorSummary } from '../../../common/logging/safe-error';
import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  ERROR_CODES,
  MAX_QUOTE_VERSIONS,
  MAX_QUOTING_SEND_IMAGES,
  quotingSendSchema,
  type QuoteDto,
  type QuotingSendBlockReason,
  type QuotingSendOptionsDto,
  type QuotingSendPath,
} from '@marketplace/shared';
import { Prisma, type ClaimSlot, type QuotingProject, type QuotingProjectVersion, type Request } from '@prisma/client';
import { type CompanyContext } from '../../../common/company-context/company-context';
import { SettingsService } from '../../../common/settings/settings.service';
import { maskFreeText } from '../../../common/privacy/contact-masking';
import { clientDataHiddenChecker } from '../../quotes/claim-context-access';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import { StorageService } from '../../../infra/storage/storage.service';
import { VAT_RATE_DEFAULT, VAT_RATE_SETTING } from '../../billing/vat';
import { nonExtraCount } from '../../quotes/quote-dto.mapper';
import { isRequestOpenForOffers } from '../../quotes/quote-lock';
import { QUOTE_ATTACHMENT_ENTITY } from '../../quotes/quotes.constants';
import type { OfferFieldsDto } from '../../quotes/dto/quote.dto';
import { touchedFieldKeys, type PreviousOfferFields } from '../../quotes/quotes.helpers';
import { QuotesService, type QuoteWriteHooks } from '../../quotes/quotes.service';
import { CatalogResolverService, sectionsFromRow } from '../catalog-resolver.service';
import { QuotingDocumentsService, documentFilename, priceToComplete } from '../documents/quoting-documents.service';
import { versionDraft } from '../production/production-rules';
import { QuotingProjectsService } from '../quoting-projects.service';
import { bucharestToday, zodOrBadRequest } from '../quoting.helpers';
import { SEND_IMAGE_SOURCES, sourceOf } from './quoting-send.images';
import {
  buildDescription,
  deliveryDays,
  detailHtml,
  elevationLegend,
  elevationSvg,
  elevations,
  includes,
  priceFor,
  priceOptions,
  roomSplit,
  type DetailSource,
} from './quoting-send.model';

/* OR-6 — QuotingSendService (docs/19 §7, docs/20 §OR-6): o versiune inghetata pleaca drept Quote / QuoteVersion.
   - Calea (create / revise / reoffer / extra) vine din starea locului de preluare si a ofertei; trimiterea cheama metodele
     QuotesService, care verifica din nou TOT sub lacat (loc activ, cerere deschisa, EMPLOYEE_MANAGED, permisiunile pe campuri,
     3 versiuni, cererea de modificare). Unealta nu scrie nimic in tabelele ofertelor singura.
   - Legatura cu proiectul (quoting_project_sends) si proiectul in SENT se scriu in tranzactia variantei (carligul
     QuoteWriteHooks): o varianta fara legatura nu poate exista, iar aceeasi versiune nu pleaca de doua ori (cheia unica).
   - Idempotenta: ruta are @Idempotent({ transactional: true }); QuotesService pastreaza oferta (QuoteDto) ca raspuns in
     aceeasi tranzactie, deci o reluare cu aceeasi cheie intoarce aceeasi oferta, fara a doua varianta.
   - Fisierele (PDF-ul „Detaliu oferta” + imaginile) se randeaza si se urca INAINTE de tranzactie, ca atasamente SAFE in
     „cosul” locului de preluare (QUOTE_VERSION / claimSlotId), apoi QuotesService le muta pe varianta. La eroare se sterg. */

type Path = QuotingSendPath;
interface SendState {
  path: Path | null;
  reason: QuotingSendBlockReason | null;
  slot: (ClaimSlot & { request: Request }) | null;
  quote: { id: string; status: string; versionsUsed: number; latest: PreviousOfferFields | null } | null;
  changeRequest: { id: string; text: string } | null;
}

const notAllowed = (reason: string, extra: Record<string, unknown> = {}) =>
  new ConflictException({ code: ERROR_CODES.QUOTING_SEND_NOT_ALLOWED, message: 'This version cannot be sent now', details: { reason, ...extra } });
const versionNotFound = () => new NotFoundException({ code: ERROR_CODES.QUOTING_PROJECT_NOT_FOUND, message: 'Version not found' });

@Injectable()
export class QuotingSendService {
  private readonly logger = new Logger(QuotingSendService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly settings: SettingsService,
    private readonly projects: QuotingProjectsService,
    private readonly documents: QuotingDocumentsService,
    private readonly resolver: CatalogResolverService,
    private readonly quotes: QuotesService,
  ) {}

  private async loadVersion(ctx: CompanyContext, projectId: string, versionNo: number) {
    const project = await this.projects.requireProject(ctx, projectId);
    const version = await this.prisma.quotingProjectVersion.findUnique({ where: { projectId_versionNo: { projectId, versionNo } } });
    if (!version) throw versionNotFound();
    return { project, version };
  }

  /* ------------------------------------------------------------ calea ------------------------------------------------------------ */

  // Ordinea motivelor: ce tine de membru si de abonament, apoi proiectul si versiunea, apoi locul si oferta.
  private async state(ctx: CompanyContext, project: QuotingProject, version: QuotingProjectVersion): Promise<SendState> {
    const blocked = (reason: QuotingSendBlockReason, rest: Partial<SendState> = {}): SendState => ({ path: null, reason, slot: null, quote: null, changeRequest: null, ...rest });
    if (ctx.quotingAccess === 'READ_ONLY') return blocked(ctx.entitlements?.subscriptionId ? 'READ_ONLY_PLAN' : 'READ_ONLY_SUBSCRIPTION');
    if (ctx.memberRole === 'EMPLOYEE_MANAGED') return blocked('MANAGED_EMPLOYEE');
    if (project.status === 'ARCHIVED') return blocked('PROJECT_ARCHIVED');
    if (!project.claimSlotId) return blocked('NO_CLAIM');
    const sent = await this.prisma.quotingProjectSend.findUnique({ where: { projectVersionId: version.id }, select: { id: true } });
    if (sent) return blocked('VERSION_ALREADY_SENT');
    if (priceToComplete(version.result).length) return blocked('PRICE_TO_COMPLETE');
    if (!(Number(version.finalTotal) > 0) || !(Number(version.netTotal) > 0)) return blocked('NOTHING_TO_SEND');
    const allowed = await this.quotes.editableFieldsFor(ctx.companyId, ctx.memberRole);
    if (!allowed.has('PRICE') || !allowed.has('DESCRIPTION')) return blocked('FIELDS_NOT_EDITABLE');

    const slot = await this.prisma.claimSlot.findUnique({ where: { id: project.claimSlotId }, include: { request: true } });
    if (!slot || slot.companyId !== ctx.companyId) return blocked('NO_CLAIM');
    if (!isRequestOpenForOffers({ status: slot.request.status, deletedAt: slot.request.deletedAt })) return blocked('REQUEST_CLOSED', { slot });
    if (slot.status === 'ACTIVE') {
      // prima oferta atinge mereu si termenul si garantia (touchedFieldKeys fara varianta precedenta)
      if (!allowed.has('DELIVERY_TERM') || !allowed.has('WARRANTY')) return blocked('FIELDS_NOT_EDITABLE', { slot });
      return { path: 'create', reason: null, slot, quote: null, changeRequest: null };
    }
    if (slot.status !== 'OFFER_SENT' || !slot.quoteId) return blocked('CLAIM_CLOSED', { slot });

    const q = await this.prisma.quote.findUnique({
      where: { id: slot.quoteId },
      include: { versions: { orderBy: { version: 'desc' }, include: { changeRequests: { where: { status: 'PENDING' }, orderBy: { createdAt: 'desc' } } } } },
    });
    if (!q || q.companyId !== ctx.companyId) return blocked('CLAIM_CLOSED', { slot });
    const latest = q.versions[0] ?? null;
    const quote = {
      id: q.id,
      status: q.status,
      versionsUsed: nonExtraCount(q.versions),
      latest: latest ? { warrantyMonths: latest.warrantyMonths, deliveryTermValue: latest.deliveryTermValue, deliveryTermUnit: latest.deliveryTermUnit, deliveryDate: latest.deliveryDate } : null,
    };
    if (q.status !== 'SENT' && q.status !== 'EXPIRED') return blocked('QUOTE_CLOSED', { slot, quote });
    // cererea de modificare se face doar pe ultima varianta (QuotesService.requestChange), deci e a ei
    const pending = latest?.changeRequests[0];
    if (pending) return { path: 'revise', reason: null, slot, quote, changeRequest: { id: pending.id, text: maskFreeText(pending.requestedText) } }; // M2 / PL-2: textul clientului mereu mascat catre firma
    if (quote.versionsUsed >= MAX_QUOTE_VERSIONS) return { path: 'extra', reason: null, slot, quote, changeRequest: null };
    // docs/19 §7.1: reofertarea doar pe oferta expirata (QuotesService o permite si pe SENT; unealta e mai stricta)
    if (q.status === 'EXPIRED') return { path: 'reoffer', reason: null, slot, quote, changeRequest: null };
    return blocked('WAITING_FOR_CLIENT', { slot, quote });
  }

  private async context(ctx: CompanyContext, version: QuotingProjectVersion, slot: SendState['slot']) {
    const snap = version.priceSnapshot as unknown as { vatRate?: unknown };
    const [company, platformVat, rules, rooms] = await Promise.all([
      this.prisma.company.findUniqueOrThrow({ where: { id: ctx.companyId }, select: { name: true, cui: true, regComNumber: true, addressText: true, isVatPayer: true } }),
      this.settings.getNumber(VAT_RATE_SETTING, VAT_RATE_DEFAULT),
      this.resolver.rulesRow(ctx.companyId),
      slot ? this.prisma.requestRoom.findMany({ where: { requestId: slot.requestId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true, roomType: true } }) : Promise.resolve([]),
    ]);
    const doc = sectionsFromRow(rules).document ?? {};
    const vd = Number(doc.validityDays);
    const validityDays = doc.validityDays === null || doc.validityDays === undefined || !Number.isFinite(vd) || vd < 1 ? null : Math.min(365, Math.round(vd));
    const rulesVat = Number(snap.vatRate);
    const prices = priceOptions(
      { netTotal: Number(version.netTotal), finalTotal: Number(version.finalTotal), eurRonRate: Number(version.eurRonRate) },
      company.isVatPayer,
      Number.isFinite(rulesVat) ? rulesVat : 0,
      platformVat,
    );
    const src: DetailSource = { draft: versionDraft(version) as unknown as DetailSource['draft'], result: version.result as Record<string, unknown>, snapshot: version.priceSnapshot };
    return { company, platformVat, rulesVat: Number.isFinite(rulesVat) ? rulesVat : 0, validityDays, prices, src, rooms };
  }

  /* ------------------------------------------------------------ GET send-options ------------------------------------------------------------ */

  async options(ctx: CompanyContext, projectId: string, versionNo: number): Promise<QuotingSendOptionsDto> {
    const { project, version } = await this.loadVersion(ctx, projectId, versionNo);
    const st = await this.state(ctx, project, version);
    const c = await this.context(ctx, version, st.slot);
    const vatMode = c.company.isVatPayer ? 'VAT_INCLUDED' : 'NOT_VAT_PAYER';
    const inc = includes(version.result);
    const days = deliveryDays(version.result) ?? st.quote?.latest?.deliveryTermValue ?? null;
    const defaultPrice = priceFor(c.prices, vatMode, 'RON') ?? Number(version.netTotal);
    return {
      projectId,
      versionNo,
      path: st.path,
      reason: st.reason,
      quote: st.quote ? { id: st.quote.id, status: st.quote.status, versionsUsed: st.quote.versionsUsed, versionsLimit: MAX_QUOTE_VERSIONS } : null,
      changeRequest: st.changeRequest,
      prices: c.prices,
      vat: { isVatPayer: c.company.isVatPayer, rulesRatePercent: Math.round(c.rulesVat * 10000) / 100, platformRatePercent: c.platformVat },
      eurRonRate: Number(version.eurRonRate),
      defaults: {
        vatMode,
        currency: 'RON',
        deliveryTermValue: days,
        deliveryTermUnit: 'WORKING_DAYS',
        warrantyMonths: st.quote?.latest?.warrantyMonths ?? null,
        includesTransport: inc.transport,
        includesAssembly: inc.assembly,
        validityDays: c.validityDays,
        description: buildDescription(c.src, inc, days),
      },
      roomSplit: roomSplit(c.src.draft, c.src.result, c.rooms, defaultPrice),
      requiresDesignFee: Boolean(st.slot?.request.includesPaidDesign),
      images: SEND_IMAGE_SOURCES.flatMap((s) => s.list(c.src)),
      maxImages: MAX_QUOTING_SEND_IMAGES,
    };
  }

  /* ------------------------------------------------------------ POST send ------------------------------------------------------------ */

  async send(ctx: CompanyContext, userId: string, projectId: string, versionNo: number, raw: unknown): Promise<QuoteDto> {
    const body = zodOrBadRequest(quotingSendSchema, raw, 'send');
    const { project, version } = await this.loadVersion(ctx, projectId, versionNo);
    const st = await this.state(ctx, project, version);
    if (!st.path || !st.slot) throw notAllowed(st.reason ?? 'NO_CLAIM');
    if (st.path !== body.path) throw notAllowed('PATH_CHANGED', { path: st.path });
    const c = await this.context(ctx, version, st.slot);
    const price = priceFor(c.prices, body.vatMode, body.currency);
    if (price === null || !(price > 0)) throw notAllowed('VAT_MODE', { vatMode: body.vatMode });
    let roomPrices: { requestRoomId: string; price: number }[] | undefined;
    if (body.withRoomPrices) {
      const split = roomSplit(c.src.draft, c.src.result, c.rooms, price);
      if (!split.available) throw notAllowed('ROOM_SPLIT', { split: split.reason });
      roomPrices = split.rooms.map((r) => ({ requestRoomId: r.requestRoomId, price: r.price }));
    }
    const imageIds = [...new Set(body.imageIds)];
    if (imageIds.length > MAX_QUOTING_SEND_IMAGES) throw notAllowed('IMAGE');
    for (const id of imageIds) {
      const s = sourceOf(id);
      if (!s || !s.list(c.src).some((o) => o.id === id)) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_ERROR, message: 'Unknown image', details: { fields: ['imageIds'], id } });
    }

    // permisiunile pe campuri, inainte de Chrome si storage (aceeasi regula ca assertFieldPermissions din QuotesService)
    const allowed = await this.quotes.editableFieldsFor(ctx.companyId, ctx.memberRole);
    const touched = touchedFieldKeys(
      { deliveryTermValue: body.deliveryTermValue, deliveryTermUnit: body.deliveryTermUnit, warrantyMonths: body.warrantyMonths, designFee: body.designFee } as OfferFieldsDto,
      st.quote?.latest ?? undefined,
    );
    const denied = touched.filter((k) => !allowed.has(k));
    if (denied.length) throw notAllowed('FIELDS_NOT_EDITABLE', { fields: denied });

    // fisierele, in afara tranzactiei (Chrome + storage)
    const day = bucharestToday(version.createdAt);
    // PL-2 (D-OR-34): documentul ramane si la firma — titlul (text scris de client) mascat daca
    // datele clientului sunt inca ascunse firmei la generare
    const hiddenInGrace = await clientDataHiddenChecker(this.settings);
    const requestTitle = hiddenInGrace(st.slot) ? maskFreeText(st.slot.request.title) : (st.slot.request.title ?? '');
    const drawings = elevations(c.src).map((e) => ({ title: e.title, svg: elevationSvg(e, 1400), legend: elevationLegend(e) }));
    const html = detailHtml({
      ...c.src,
      company: { name: c.company.name, cui: c.company.cui, regCom: c.company.regComNumber, address: c.company.addressText },
      request: { title: requestTitle, location: [st.slot.request.city, st.slot.request.county].filter(Boolean).join(', ') },
      project: { number: project.number, versionNo: version.versionNo, day },
      vatMode: body.vatMode,
      vatRatePercent: body.vatMode === 'NOT_VAT_PAYER' ? 0 : c.platformVat,
      totals: this.totals(version.result, Number(version.netTotal), Number(version.finalTotal)),
      currency: body.currency,
      price,
      eurRonRate: Number(version.eurRonRate),
      validityDays: body.validityDays ?? c.validityDays,
      drawings,
    });
    const files: { bytes: Buffer; mimeType: string; filename: string }[] = [
      { bytes: await this.documents.renderPdf(html), mimeType: 'application/pdf', filename: documentFilename(project.number, version.versionNo, 'offer_pdf').replace(/oferta\.pdf$/, 'detaliu-oferta.pdf') },
    ];
    const renderer = { png: (svg: string, w: number, h: number) => this.documents.renderPng(svg, w, h) };
    for (const id of imageIds) {
      const f = await (sourceOf(id) as NonNullable<ReturnType<typeof sourceOf>>).render(c.src, id, renderer);
      if (f) files.push(f);
    }

    const slotId = st.slot.id;
    const uploaded = await this.upload(slotId, files);
    const hooks: QuoteWriteHooks = {
      afterVersion: async (tx, w) => {
        // sub lacatul ofertei: reofertarea uneltei doar pe oferta inca expirata (QuotesService o permite si pe SENT)
        if (st.path === 'reoffer') {
          const q = await tx.quote.findUnique({ where: { id: w.quoteId }, select: { status: true } });
          if (q?.status !== 'EXPIRED') throw notAllowed('PATH_CHANGED', { path: null });
        }
        await tx.quotingProjectSend.create({ data: { projectVersionId: version.id, quoteId: w.quoteId, quoteVersionId: w.quoteVersionId, sentByUserId: userId } });
        // proiectul arhivat intre timp nu se trimite (tranzactia ofertei se anuleaza)
        const moved = await tx.quotingProject.updateMany({ where: { id: project.id, companyId: ctx.companyId, deletedAt: null, status: { not: 'ARCHIVED' } }, data: { status: 'SENT' } });
        if (moved.count !== 1) throw notAllowed('PROJECT_ARCHIVED');
      },
    };
    const fields = {
      price,
      currency: body.currency,
      vatMode: body.vatMode,
      deliveryTermValue: body.deliveryTermValue,
      deliveryTermUnit: body.deliveryTermUnit,
      warrantyMonths: body.warrantyMonths,
      includesTransport: includes(version.result).transport,
      includesAssembly: includes(version.result).assembly,
      description: body.description,
      ...(body.designFee !== undefined ? { designFee: body.designFee } : {}),
      ...(body.designIncludes !== undefined ? { designIncludes: body.designIncludes } : {}),
      ...(body.validityDays !== undefined ? { validityDays: body.validityDays } : c.validityDays ? { validityDays: c.validityDays } : {}),
      ...(roomPrices ? { roomPrices } : {}),
      attachmentIds: uploaded.map((u) => u.id),
    };
    try {
      switch (st.path) {
        case 'create':
          return await this.quotes.createQuote(ctx, userId, { ...fields, claimSlotId: slotId }, hooks);
        case 'revise':
          return await this.quotes.reviseQuote(ctx, userId, st.quote!.id, { ...fields, changeRequestId: st.changeRequest!.id }, hooks);
        case 'reoffer':
          return await this.quotes.reofferModify(ctx, userId, st.quote!.id, fields, hooks);
        case 'extra':
          return await this.quotes.extraVersion(ctx, userId, st.quote!.id, fields, hooks);
      }
    } catch (e) {
      await this.discard(slotId, uploaded);
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002' && String(e.meta?.target ?? '').includes('project_version_id')) throw notAllowed('VERSION_ALREADY_SENT');
      throw e;
    }
  }

  // totalurile pentru detaliu, din rezultatul inghetat (allow-list; netul si finalul din coloanele versiunii)
  private totals(result: unknown, net: number, final: number) {
    const r = result && typeof result === 'object' ? (result as Record<string, unknown>) : {};
    const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
    return { net, final, products: n(r.produse), discount: n(r.discount), installation: n(r.montaj), transport: n(r.transport) };
  }

  private async upload(slotId: string, files: { bytes: Buffer; mimeType: string; filename: string }[]) {
    const done: { id: string; storageKey: string }[] = [];
    try {
      for (const f of files) {
        const id = randomUUID();
        const storageKey = `${QUOTE_ATTACHMENT_ENTITY.toLowerCase()}/${slotId}/${id}/${f.filename}`;
        await this.storage.putObject(storageKey, f.bytes, f.mimeType);
        done.push({ id, storageKey });
        // generat de server din cifre inghetate (nu incarcat de un om) → SAFE, ca documentele uneltei
        await this.prisma.attachment.create({ data: { id, entityType: QUOTE_ATTACHMENT_ENTITY, entityId: slotId, filename: f.filename, mimeType: f.mimeType, sizeBytes: f.bytes.length, storageKey, status: 'SAFE' } });
      }
      return done;
    } catch (e) {
      // randurile scrise si obiectele urcate (si cel urcat fara rand)
      await this.prisma.attachment.deleteMany({ where: { id: { in: done.map((f) => f.id) }, entityType: QUOTE_ATTACHMENT_ENTITY, entityId: slotId } }).catch(() => undefined);
      for (const f of done) await this.storage.deleteObject(f.storageKey).catch((err: unknown) => this.logger.warn(`Fisier ramas in storage (urcare esuata ${f.storageKey}): ${safeErrorSummary(err)}`));
      throw e;
    }
  }

  // doar randurile ramase in „cosul” locului (cele mutate pe o varianta raman)
  private async discard(slotId: string, files: { id: string; storageKey: string }[]) {
    if (!files.length) return;
    const left = await this.prisma.attachment.findMany({ where: { id: { in: files.map((f) => f.id) }, entityType: QUOTE_ATTACHMENT_ENTITY, entityId: slotId }, select: { id: true, storageKey: true } });
    if (!left.length) return;
    await this.prisma.attachment.deleteMany({ where: { id: { in: left.map((f) => f.id) }, entityType: QUOTE_ATTACHMENT_ENTITY, entityId: slotId } });
    for (const f of left) await this.storage.deleteObject(f.storageKey).catch((err: unknown) => this.logger.warn(`Fisier ramas in storage (trimitere esuata ${f.storageKey}): ${safeErrorSummary(err)}`));
  }
}

