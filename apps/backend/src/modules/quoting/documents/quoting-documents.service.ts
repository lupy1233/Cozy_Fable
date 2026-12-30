import { safeErrorSummary } from '../../../common/logging/safe-error';
import { randomUUID } from 'node:crypto';
import { ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, Optional, type OnModuleDestroy } from '@nestjs/common';
import { cutLabels, cutListCsv, resolvedFromSnapshot, supplierNeedsCsv, type PriceSnapshot } from '@marketplace/pricing';
import {
  ERROR_CODES,
  MAX_QUOTING_PROJECT_FILES,
  QUOTING_PRICED_DOCUMENT_KINDS,
  QUOTING_PRODUCTION_SECTIONS,
  quotingDocumentCreateSchema,
  type QuotingDocumentDto,
  type QuotingDocumentHeaderDto,
  type QuotingDocumentKind,
  type QuotingDocumentListDto,
  type QuotingDocumentOptions,
  type QuotingDraft,
  type QuotingLabelOrder,
  type QuotingProductionSection,
} from '@marketplace/shared';
import type { Attachment, QuotingDocument, QuotingProject, QuotingProjectVersion } from '@prisma/client';
import { type CompanyContext } from '../../../common/company-context/company-context';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import { runTx } from '../../../infra/prisma/tx';
import { StorageService } from '../../../infra/storage/storage.service';
import { PdfBrowserHolder, documentRenderFailed, launchPdfBrowser, reportPdfRenderFailure, settlesWithin } from '../../billing/pdf-browser';
import { OutboxService } from '../../outbox/outbox.service';
import { CatalogResolverService, sectionsFromRow } from '../catalog-resolver.service';
import { QuotingOnboardingService } from '../onboarding/quoting-onboarding.service';
import { QuotingProjectsService } from '../quoting-projects.service';
import { QuotingEngineService, engineHttpError } from '../engine/quoting-engine.service';
import { versionProductionInput } from '../production/production-rules';
import { bucharestToday, zodOrBadRequest } from '../quoting.helpers';
import { PdfQueue } from './production-pdf-queue';
import { cuttingPlanHtml, labelsHtml, offerHtml, safeLogo, withDocumentFont } from './quoting-documents.html';

// OR-4 2b — documentele uneltei de ofertare (docs/19 §2.2 QuotingDocumentsService; docs/20 §OR-4 livrabilul 4).
//  - Se genereaza doar dintr-o versiune inghetata (D-OR-27): din datele, fotografia de pret si rezultatul ei, deci un
//    document refacut mai tarziu are aceleasi sume ale produselor si acelasi total. Oferta ia sumele din rezultatul inghetat
//    (totalul = finalTotal); din regulile CURENTE ale firmei (sectiunea document, care nu e in fotografia de pret) vin
//    antetul, valabilitatea (numarata de la ziua versiunii), procentul de avans si conditiile (docs/19 §3.9.1);
//    lista de debitare si necesarul se recalculeaza din `data` + fotografia de pret, in ziua versiunii.
//  - Generarea merge si in doar citire (abonament expirat, plan fara QUOTING_TOOL): versiunile sunt deja inghetate. Din
//    ciorna nu se genereaza nimic (inghetarea e WRITE).
//  - Fisierul se urca prin StorageService.putObject si se da prin adresa presemnata (invarianta 3.4): Nest nu serveste niciun
//    fisier. Atasamentul e QUOTING_PROJECT / proiectul, SAFE (generat de server, nu incarcat de un om).
//  - D-OR-28: cel mult 50 de fisiere pe proiect (toate atasamentele QUOTING_PROJECT), numarate sub blocarea proiectului si
//    sub lacatul consultativ `QUOTING_PROJECT:{id}`, deci doua generari simultane nu trec amandoua de limita. Azi documentele
//    sunt singurele atasamente QUOTING_PROJECT; incarcarea schitelor / pozelor (OR-5) trebuie sa ia acelasi lacat si sa
//    numere la fel. Regenerarea aceluiasi fel din aceeasi versiune inlocuieste fisierul (nu ocupa un loc nou).
//  - D-OR-26: necesarul cu preturile de achizitie e un fel separat; il genereaza, il vede in lista, il descarca si il sterge
//    doar cine are QUOTING_COSTS_VIEW (dupa setarea firmei). Pentru ceilalti nu exista (404), ca la proiectul altei firme.
//  - Chrome si storage-ul raman in afara tranzactiei: se randeaza si se urca intai, apoi o tranzactie scurta scrie randurile.
//  - docs/23: fisele de productie si etichetele pieselor vin din acelasi calcul ca pagina de productie a versiunii
//    (versionProductionInput: aceleasi date, aceleasi reguli inghetate, deci aceeasi amprenta); fara preturi si fara client.
//    Ce s-a ales la tiparire (ordinea etichetelor, doar fisele unei statii) nu se tine in baza: se vede in numele fisierului.

type DocumentRow = QuotingDocument & { attachment: Attachment; version: Pick<QuotingProjectVersion, 'versionNo'> };

interface BuiltFile {
  bytes: Buffer;
  mimeType: string;
  filename: string;
}

const FILE_SUFFIX: Record<QuotingDocumentKind, string> = {
  offer_pdf: 'oferta.pdf',
  cut_list_csv: 'lista-debitare.csv',
  cutting_plan_pdf: 'plan-taiere.pdf',
  labels_pdf: 'etichete.pdf',
  supplier_needs_csv: 'necesar-furnizori.csv',
  supplier_needs_priced_csv: 'necesar-furnizori-preturi.csv',
  production_sheets_pdf: 'fise-productie.pdf',
  production_labels_pdf: 'etichete-piese.pdf',
};
/* hartia ceruta altfel decat cea obisnuita spune in numele ei ce e: ordinea etichetelor, respectiv partile fiselor */
const LABEL_ORDER_NAME: Record<QuotingLabelOrder, string> = { CABINETS: 'pe-corpuri', SAW: 'ordinea-taierii', SUPPLIER: 'ordinea-furnizorului' };
const SECTION_NAME: Record<QuotingProductionSection, string> = { SUMMARY: 'totaluri', SAW: 'debitare', CABINETS: 'montaj', DRILLING: 'gaurire' };
function fileSuffix(kind: QuotingDocumentKind, options?: QuotingDocumentOptions): string {
  const { labels, sheets } = options ?? {};
  if (kind === 'production_labels_pdf' && labels) return `etichete-piese-${LABEL_ORDER_NAME[labels.order ?? 'CABINETS']}.pdf`;
  if (kind === 'production_sheets_pdf' && sheets?.length) return `fise-${QUOTING_PRODUCTION_SECTIONS.filter((x) => sheets.includes(x)).map((x) => SECTION_NAME[x]).join('-')}.pdf`;
  return FILE_SUFFIX[kind];
}
const MIME_PDF = 'application/pdf';
const MIME_CSV = 'text/csv; charset=utf-8';

interface PdfOptions {
  /** marginea colii A4, pe toate laturile (implicit 14 mm) */
  margin?: string;
  /** marimea si marginile colii vin din `@page`-ul paginii (fisele si etichetele de productie), nu A4 cu `margin` */
  preferCSSPageSize?: boolean;
  /** cat asteapta Chrome incarcarea paginii si, separat, scrierea PDF-ului; lipsa = valoarea puppeteer (30 s) */
  timeoutMs?: number;
  /** structura pentru cititoarele de ecran; lipsa = valoarea puppeteer (da) */
  tagged?: boolean;
  /** cat se asteapta deschiderea si, separat, inchiderea paginii; lipsa = cat asteapta puppeteer un raspuns (180 s) */
  openMs?: number;
  closeMs?: number;
}
/** docs/23: fisele unui proiect mare nu incap in cele 30 s implicite. Masurat pe fise reale, pe un calculator ocupat
    (2026-12-25): 280 de corpuri = 626 de pagini in 16 s; 980 de corpuri (un proiect are cel mult 1.000) = 1.839 de pagini in
    97 s. Limita ramane sub cele 180 s ale unui apel catre Chrome (protocolTimeout), ca jurnalul sa spuna „timp depasit” */
export const PRODUCTION_PDF_TIMEOUT_MS = 150_000;
/** un Chrome incremenit (procesul exista, dar nu mai raspunde) ar tine randul tuturor firmelor minute in sir: pagina se deschide in
    cel mult 30 s, iar dupa o eroare pagina si browserul au cate 5 s sa se inchida, apoi procesul se opreste */
export const PRODUCTION_PDF_OPEN_MS = 30_000;
export const PRODUCTION_PDF_CLOSE_MS = 5_000;
// fara structura pentru cititoare de ecran: pe 2.000 de pagini de desene, 20 MB in loc de 85 si o treime din timp in minus
const PRODUCTION_PDF: PdfOptions = {
  margin: '0mm', preferCSSPageSize: true, timeoutMs: PRODUCTION_PDF_TIMEOUT_MS, tagged: false, openMs: PRODUCTION_PDF_OPEN_MS, closeMs: PRODUCTION_PDF_CLOSE_MS,
};

const fileLimit = () =>
  new ConflictException({
    code: ERROR_CODES.QUOTING_PROJECT_FILES_LIMIT,
    message: `The project already has ${MAX_QUOTING_PROJECT_FILES} files; delete one to add another`,
    details: { limit: MAX_QUOTING_PROJECT_FILES },
  });
// OR-P: produsele fara pret ale unei versiuni (rezultatul motorului: totaluriOferta.deCompletat)
export function priceToComplete(result: unknown): { corpId: string; nume: string }[] {
  const r = result && typeof result === 'object' ? (result as Record<string, unknown>) : {};
  const list = Array.isArray(r.deCompletat) ? r.deCompletat : [];
  return list
    .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
    .map((x) => ({ corpId: String(x.corpId ?? ''), nume: String(x.nume ?? '') }));
}
const documentNotFound = () => new NotFoundException({ code: ERROR_CODES.QUOTING_PROJECT_NOT_FOUND, message: 'Document not found' });
const versionNotFound = () => new NotFoundException({ code: ERROR_CODES.QUOTING_PROJECT_NOT_FOUND, message: 'Version not found' });

// numele fisierului: doar litere, cifre, liniuta (numarul proiectului e al firmei, poate avea orice prefix)
export function documentFilename(projectNumber: string, versionNo: number, kind: QuotingDocumentKind, options?: QuotingDocumentOptions): string {
  const base = projectNumber.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'proiect';
  return `${base}-v${versionNo}-${fileSuffix(kind, options)}`;
}

export const isPricedKind = (kind: string): boolean => (QUOTING_PRICED_DOCUMENT_KINDS as readonly string[]).includes(kind);

@Injectable()
export class QuotingDocumentsService implements OnModuleDestroy {
  private readonly logger = new Logger(QuotingDocumentsService.name);
  private readonly browsers = new PdfBrowserHolder(() => launchPdfBrowser(this.logger));
  // docs/23: documentele lungi de productie au Chrome-ul lor (inchis cand nu mai asteapta niciunul) si se fac pe rand
  private readonly productionBrowsers = new PdfBrowserHolder(() => launchPdfBrowser(this.logger), PRODUCTION_PDF_CLOSE_MS);
  private readonly productionPdfs = new PdfQueue();

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly projects: QuotingProjectsService,
    private readonly resolver: CatalogResolverService,
    private readonly outbox: OutboxService,
    // PR-1: lista de debitare si necesarul se refac in piscina de workeri
    private readonly engine: QuotingEngineService,
    // OR-4 2d: logo-ul firmei (antetul si oferta PDF); lipsa in testele care construiesc serviciul de mana = fara logo
    @Optional() private readonly logos?: QuotingOnboardingService,
  ) {}

  async onModuleDestroy(): Promise<void> {
    await Promise.all([this.browsers.close(), this.productionBrowsers.close()]);
  }

  private canSee(ctx: CompanyContext, kind: string): boolean {
    return !isPricedKind(kind) || this.projects.viewCosts(ctx);
  }

  private dto(d: DocumentRow): QuotingDocumentDto {
    return {
      id: d.id,
      versionId: d.versionId,
      versionNo: d.version.versionNo,
      kind: d.kind as QuotingDocumentKind,
      filename: d.attachment.filename,
      mimeType: d.attachment.mimeType,
      sizeBytes: d.attachment.sizeBytes,
      createdByUserId: d.createdByUserId,
      createdAt: d.createdAt.toISOString(),
      updatedAt: d.updatedAt.toISOString(),
    };
  }

  private countFiles(projectId: string, db: Pick<PrismaService, 'attachment'> = this.prisma): Promise<number> {
    return db.attachment.count({ where: { entityType: 'QUOTING_PROJECT', entityId: projectId } });
  }

  async list(ctx: CompanyContext, projectId: string): Promise<QuotingDocumentListDto> {
    await this.projects.requireProject(ctx, projectId);
    const [rows, used] = await Promise.all([
      this.prisma.quotingDocument.findMany({
        where: { projectId, companyId: ctx.companyId },
        include: { attachment: true, version: { select: { versionNo: true } } },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      }),
      this.countFiles(projectId),
    ]);
    return { items: rows.filter((d) => this.canSee(ctx, d.kind)).map((d) => this.dto(d)), used, limit: MAX_QUOTING_PROJECT_FILES };
  }

  // antetul firmei: acelasi pentru oferta PDF si pentru modul de prezentare (fara costuri, pentru orice membru)
  // withLogoUrl: adresa presemnata a logo-ului (modul de prezentare); oferta PDF il incorporeaza separat (logoDataUri)
  async header(ctx: CompanyContext, withLogoUrl = true): Promise<QuotingDocumentHeaderDto> {
    const [company, rules, logoUrl] = await Promise.all([
      this.prisma.company.findUnique({ where: { id: ctx.companyId }, select: { name: true } }),
      this.resolver.rulesRow(ctx.companyId),
      withLogoUrl && this.logos ? this.logos.logoUrl(ctx.companyId) : Promise.resolve(null),
    ]);
    const doc = sectionsFromRow(rules).document ?? {};
    const h = doc.header ?? {};
    const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
    const days = Number(doc.validityDays);
    return {
      companyName: company?.name ?? '',
      slogan: text(h.slogan),
      phone: text(h.phone),
      email: text(h.email),
      address: text(h.address),
      validityDays: doc.validityDays === null || doc.validityDays === undefined || !Number.isFinite(days) ? null : Math.max(0, Math.round(days)),
      logoUrl,
    };
  }

  async generate(ctx: CompanyContext, userId: string, projectId: string, versionNo: number, raw: unknown) {
    const { kind, options } = zodOrBadRequest(quotingDocumentCreateSchema, raw, 'document');
    if (!this.canSee(ctx, kind)) {
      throw new ForbiddenException({ code: ERROR_CODES.FORBIDDEN, message: 'Your role in the company does not allow this action', details: { permission: 'QUOTING_COSTS_VIEW' } });
    }
    const project = await this.projects.requireProject(ctx, projectId);
    const version = await this.prisma.quotingProjectVersion.findUnique({ where: { projectId_versionNo: { projectId, versionNo } } });
    if (!version) throw versionNotFound();
    // OR-P (D-OR-32): oferta pentru client nu pleaca cu produse fara pret („preț de completat”); documentele interne da
    if (kind === 'offer_pdf') {
      const items = priceToComplete(version.result);
      if (items.length) throw new ConflictException({ code: ERROR_CODES.QUOTING_PRICE_TO_COMPLETE, message: 'The version has products without a price; fill in the price and freeze a new version', details: { items } });
    }
    // refuzul ieftin, inainte de randare (se verifica din nou in tranzactie, sub lacat)
    const replacing = await this.prisma.quotingDocument.findUnique({ where: { versionId_kind: { versionId: version.id, kind } }, select: { id: true } });
    if (!replacing && (await this.countFiles(projectId)) >= MAX_QUOTING_PROJECT_FILES) throw fileLimit();

    const file = await this.build(ctx, project, version, kind, options);
    const attachmentId = randomUUID();
    const storageKey = `quoting_project/${projectId}/${attachmentId}/${file.filename}`;
    await this.storage.putObject(storageKey, file.bytes, file.mimeType);
    let oldKey: string | null = null;
    let row: DocumentRow;
    try {
      row = await runTx(this.prisma, 'write', async (tx) => {
        oldKey = null;
        const locked = await tx.$queryRaw<{ id: string }[]>`
          SELECT "id" FROM "quoting_projects" WHERE "id" = ${projectId} AND "company_id" = ${ctx.companyId} AND "deleted_at" IS NULL FOR UPDATE`;
        if (!locked.length) throw new NotFoundException({ code: ERROR_CODES.QUOTING_PROJECT_NOT_FOUND, message: 'Quoting project not found' });
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`QUOTING_PROJECT:${projectId}`}, 0))::text`;
        const prev = await tx.quotingDocument.findUnique({ where: { versionId_kind: { versionId: version.id, kind } }, include: { attachment: true } });
        if (prev) {
          oldKey = prev.attachment.storageKey;
          // stergerea atasamentului sterge si documentul (cascada); locul se refoloseste
          await tx.attachment.delete({ where: { id: prev.attachmentId } });
        } else if ((await this.countFiles(projectId, tx)) >= MAX_QUOTING_PROJECT_FILES) {
          throw fileLimit();
        }
        await tx.attachment.create({
          data: { id: attachmentId, entityType: 'QUOTING_PROJECT', entityId: projectId, filename: file.filename, mimeType: file.mimeType, sizeBytes: file.bytes.length, storageKey, status: 'SAFE' },
        });
        return tx.quotingDocument.create({
          data: { companyId: ctx.companyId, projectId, versionId: version.id, kind, attachmentId, withCosts: isPricedKind(kind), createdByUserId: userId },
          include: { attachment: true, version: { select: { versionNo: true } } },
        });
      });
    } catch (e) {
      await this.storage.deleteObject(storageKey).catch((err: unknown) => this.logger.warn(`Fisier ramas in storage (generare esuata ${storageKey}): ${safeErrorSummary(err)}`));
      throw e;
    }
    if (oldKey) await this.storage.deleteObject(oldKey).catch((err: unknown) => this.logger.warn(`Fisier ramas in storage (document inlocuit ${oldKey}): ${safeErrorSummary(err)}`));
    const url = await this.storage.getPresignedDownloadUrl(storageKey, { downloadName: file.filename });
    return { ...this.dto(row), url, replaced: Boolean(oldKey) };
  }

  private async findVisible(ctx: CompanyContext, projectId: string, documentId: string): Promise<DocumentRow> {
    await this.projects.requireProject(ctx, projectId);
    const d = await this.prisma.quotingDocument.findFirst({
      where: { id: documentId, projectId, companyId: ctx.companyId },
      include: { attachment: true, version: { select: { versionNo: true } } },
    });
    // necesarul cu preturi nu exista pentru cine nu vede costurile (ca proiectul altei firme)
    if (!d || !this.canSee(ctx, d.kind)) throw documentNotFound();
    return d;
  }

  async download(ctx: CompanyContext, projectId: string, documentId: string) {
    const d = await this.findVisible(ctx, projectId, documentId);
    const url = await this.storage.getPresignedDownloadUrl(d.attachment.storageKey, { downloadName: d.attachment.filename });
    return { ...this.dto(d), url };
  }

  async remove(ctx: CompanyContext, projectId: string, documentId: string) {
    const d = await this.findVisible(ctx, projectId, documentId);
    // atasamentul (si, prin cascada, documentul); obiectul din storage dupa commit
    const res = await this.prisma.attachment.deleteMany({ where: { id: d.attachmentId, entityType: 'QUOTING_PROJECT', entityId: projectId } });
    if (res.count) await this.storage.deleteObject(d.attachment.storageKey).catch((err: unknown) => this.logger.warn(`Fisier ramas in storage (document sters ${d.attachment.storageKey}): ${safeErrorSummary(err)}`));
    return { id: d.id, deleted: true };
  }

  /* ------------------------------------------------------------ continutul ------------------------------------------------------------ */

  private async build(ctx: CompanyContext, project: QuotingProject, version: QuotingProjectVersion, kind: QuotingDocumentKind, options?: QuotingDocumentOptions): Promise<BuiltFile> {
    const filename = documentFilename(project.number, version.versionNo, kind, options);
    const draft = version.data as unknown as QuotingDraft;
    const snap = version.priceSnapshot as unknown as PriceSnapshot;
    // ziua versiunii la Bucuresti: aceeasi zi ca la inghetare (preturile vechi, termenul), indiferent cand se genereaza
    const day = bucharestToday(version.createdAt);
    const title = `${project.number} v${version.versionNo}`;
    const eng = () => resolvedFromSnapshot(snap);
    switch (kind) {
      case 'offer_pdf': {
        const [header, logo] = await Promise.all([this.header(ctx, false), this.logos ? this.logos.logoDataUri(ctx.companyId) : Promise.resolve(null)]);
        const rules = sectionsFromRow(await this.resolver.rulesRow(ctx.companyId)).document ?? {};
        const html = offerHtml({
          company: { name: header.companyName },
          header,
          logo,
          rules: {
            validityDays: header.validityDays,
            advancePercent: rules.advancePercent === null || rules.advancePercent === undefined ? null : Number(rules.advancePercent),
            terms: typeof rules.terms === 'string' ? rules.terms : null,
          },
          project: { number: project.number, title: project.title },
          version: { versionNo: version.versionNo, day },
          vatRate: Number(snap.vatRate),
          draft,
          result: version.result as Record<string, unknown>,
        });
        return { bytes: await this.pdf(html), mimeType: MIME_PDF, filename };
      }
      case 'cut_list_csv': {
        const list = await this.engine.cutList(draft, eng(), day, ctx.companyId);
        return { bytes: Buffer.from(cutListCsv(list), 'utf8'), mimeType: MIME_CSV, filename };
      }
      case 'cutting_plan_pdf': {
        const e = eng();
        const list = await this.engine.cutList(draft, e, day, ctx.companyId);
        const html = cuttingPlanHtml({ title, rules: { kerfMm: e.resolved.rules.kerfMm, nestingMarginMm: e.resolved.rules.nestingMarginMm, minOffcutMm: e.resolved.rules.minOffcutMm, construction: e.resolved.rules.construction }, list });
        return { bytes: await this.pdf(html), mimeType: MIME_PDF, filename };
      }
      case 'labels_pdf': {
        const e = eng();
        const list = await this.engine.cutList(draft, e, day, ctx.companyId);
        const html = labelsHtml({ title, labels: cutLabels(list) as unknown as Record<string, unknown>[], construction: e.resolved.rules.construction });
        return { bytes: await this.pdf(html, { margin: '8mm' }), mimeType: MIME_PDF, filename };
      }
      case 'supplier_needs_csv':
      case 'supplier_needs_priced_csv': {
        const e = eng();
        // regulile de productie ale versiunii: aceleasi coduri de glisiere ca pe fise (docs/23 §11)
        const own = e.resolved.rules.construction ? await versionProductionInput(version, () => this.resolver.rulesRow(ctx.companyId)) : null;
        const needs = await this.engine.supplyNeeds(draft, e, day, ctx.companyId, own?.rules);
        return { bytes: Buffer.from(supplierNeedsCsv(needs, { withPrices: kind === 'supplier_needs_priced_csv' }), 'utf8'), mimeType: MIME_CSV, filename };
      }
      case 'production_sheets_pdf':
      case 'production_labels_pdf': {
        const [input, header, logo] = await Promise.all([
          versionProductionInput(version, () => this.resolver.rulesRow(ctx.companyId)),
          this.header(ctx, false),
          this.logos ? this.logos.logoDataUri(ctx.companyId) : Promise.resolve(null),
        ]);
        // numele si logo-ul firmei, ca pe oferta; fara datele de contact si fara client (D-OR-37)
        const html = () => this.engine.productionDocument(kind === 'production_sheets_pdf' ? 'sheets' : 'labels', input.draft, input.eng, input.day, ctx.companyId, input.rules, {
          projectNumber: project.number,
          versionNo: version.versionNo,
          day: input.day,
          companyName: header.companyName,
          logoDataUri: safeLogo(logo),
        }, options);
        return { bytes: await this.productionPdf(ctx.companyId, html), mimeType: MIME_PDF, filename };
      }
    }
  }

  /** un document de productie, la randul lui. Pagina se calculeaza abia atunci: ea singura poate avea zeci de MB */
  private async productionPdf(companyId: string, html: () => Promise<string>): Promise<Buffer> {
    try {
      return await this.productionPdfs.run(companyId, async () => this.pdf(withDocumentFont(await html()), PRODUCTION_PDF, this.productionBrowsers));
    } catch (e) {
      throw engineHttpError(e);
    } finally {
      if (this.productionPdfs.idle) await this.productionBrowsers.close();
    }
  }

  // OR-6: detaliul ofertei si desenele trimise clientului folosesc acelasi Chrome (o pornire, fara JavaScript)
  renderPdf(html: string): Promise<Buffer> {
    return this.pdf(html);
  }

  async renderPng(svg: string, widthPx: number, heightPx: number): Promise<Buffer> {
    try {
      const browser = await this.browsers.get();
      const page = await browser.newPage();
      try {
        await page.setJavaScriptEnabled(false);
        await page.setViewport({ width: Math.round(widthPx), height: Math.round(heightPx), deviceScaleFactor: 1 });
        await page.setContent(`<!DOCTYPE html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;background:#fff}svg{display:block}</style></head><body>${svg}</body></html>`, { waitUntil: 'load' });
        const out = await page.screenshot({ type: 'png', clip: { x: 0, y: 0, width: Math.round(widthPx), height: Math.round(heightPx) } });
        return Buffer.from(out);
      } finally {
        await page.close().catch(() => undefined);
      }
    } catch (err) {
      await this.browsers.reset();
      await reportPdfRenderFailure({ prisma: this.prisma, outbox: this.outbox, logger: this.logger }, 'quoting_document', err);
      throw documentRenderFailed();
    }
  }

  // Chrome comun (o pornire), fara JavaScript pe pagina; esecul → 503 DOCUMENT_RENDER_FAILED si alerta zilnica a adminilor
  private async pdf(html: string, { margin = '14mm', preferCSSPageSize = false, timeoutMs, tagged, openMs, closeMs }: PdfOptions = {}, browsers = this.browsers): Promise<Buffer> {
    const limit = timeoutMs === undefined ? {} : { timeout: timeoutMs };
    try {
      const browser = await browsers.get();
      const opening = browser.newPage();
      if (!(await settlesWithin(opening, openMs))) throw new Error(`Chrome did not open a page in ${openMs} ms`);
      const page = await opening;
      try {
        await page.setJavaScriptEnabled(false);
        await page.setContent(html, { waitUntil: 'load', ...limit });
        const out = await page.pdf({
          format: 'A4',
          printBackground: true,
          preferCSSPageSize,
          margin: { top: margin, bottom: margin, left: margin, right: margin },
          ...(tagged === undefined ? {} : { tagged }),
          ...limit,
        });
        return Buffer.from(out);
      } finally {
        await settlesWithin(page.close(), closeMs);
      }
    } catch (err) {
      await browsers.reset();
      await reportPdfRenderFailure({ prisma: this.prisma, outbox: this.outbox, logger: this.logger }, 'quoting_document', err);
      throw documentRenderFailed();
    }
  }
}
