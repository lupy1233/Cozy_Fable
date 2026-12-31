import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import type { Browser } from 'puppeteer';
import type { QuoteDto, QuoteVersionDto } from '@marketplace/shared';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { withDeletedRecords } from '../../infra/prisma/soft-delete';
import { formatBucharestDate, formatDateOnly } from '../../infra/calendar/bucharest-format';
import type { CompanyContext } from '../../common/company-context/company-context';
import { OutboxService } from '../outbox/outbox.service';
import { PdfBrowserHolder, documentRenderFailed, launchPdfBrowser, reportPdfRenderFailure } from '../billing/pdf-browser';
import { QuotesService } from './quotes.service';
import { SettingsService } from '../../common/settings/settings.service';
import { maskFreeText, plainContactText } from '../../common/privacy/contact-masking';
import { clientDataHiddenChecker } from './claim-context-access';

// Sprint 6 — PDF oferta (decizie Sprint-0 §9: puppeteer). Dubla afisare RON/EUR (D-v6-12),
// linie design_fee (D-v6-11) + total oferta (E-client-1). Documentul reflecta versiunea
// acceptata (sau ultima, pe ofertele neacceptate / acceptate inainte de migrare).
@Injectable()
export class QuotePdfService implements OnModuleDestroy {
  private readonly logger = new Logger(QuotePdfService.name);
  // g4: pornire comuna (fara doua procese la cereri simultane), inchis dupa o randare ratata
  private readonly browsers = new PdfBrowserHolder(() => launchPdfBrowser(this.logger));

  constructor(
    private readonly prisma: PrismaService,
    private readonly quotes: QuotesService,
    private readonly outbox: OutboxService,
    private readonly settings: SettingsService,
  ) {}

  async onModuleDestroy(): Promise<void> {
    await this.browsers.close();
  }

  async generateForCompany(ctx: CompanyContext, quoteId: string): Promise<Buffer> {
    const dto = await this.quotes.getQuoteForCompany(ctx, quoteId);
    // PL-2 (D-OR-34): titlul cererii (text scris de client) mascat cat timp datele clientului
    // sunt ascunse firmei (gratia de retragere gratuita)
    const slot = await this.prisma.claimSlot.findUnique({
      where: { id: dto.claimSlotId },
      select: { status: true, createdAt: true, clientDataRevealedAt: true, request: { select: { status: true } } },
    });
    const hiddenInGrace = await clientDataHiddenChecker(this.settings);
    return this.render(dto, slot ? hiddenInGrace(slot) : true);
  }

  async generateForClient(userId: string, quoteId: string): Promise<Buffer> {
    const dto = await this.quotes.getQuoteForClient(userId, quoteId);
    return this.render(dto);
  }

  private async getBrowser(): Promise<Browser> {
    // import lazy: Chromium porneste doar la prima generare (g4: cu browser local in dev).
    return this.browsers.get();
  }

  // g4: randarea propriu-zisa (Chrome). Esecul → avertisment in jurnal + clopotelul adminilor
  // (o data pe zi) + 503 DOCUMENT_RENDER_FAILED, nu 500 generic / fisier PDF stricat.
  private async printPdf(html: string): Promise<Buffer> {
    try {
      const browser = await this.getBrowser();
      const page = await browser.newPage();
      try {
        await page.setContent(html, { waitUntil: 'load' });
        const pdf = await page.pdf({
          format: 'A4',
          printBackground: true,
          margin: { top: '18mm', bottom: '18mm', left: '16mm', right: '16mm' },
        });
        return Buffer.from(pdf);
      } finally {
        await page.close().catch(() => undefined);
      }
    } catch (err) {
      await this.browsers.reset();
      await reportPdfRenderFailure({ prisma: this.prisma, outbox: this.outbox, logger: this.logger }, 'quote', err);
      throw documentRenderFailed();
    }
  }

  private async render(dto: QuoteDto, maskTitle = false): Promise<Buffer> {
    const request = await withDeletedRecords('AUTHORIZED_QUOTE_DOCUMENT', () => this.prisma.request.findUnique({
      where: { id: dto.requestId },
      select: { title: true, addressText: true, city: true, county: true },
    }));
    const company = await withDeletedRecords('AUTHORIZED_QUOTE_DOCUMENT', () => this.prisma.company.findUnique({
      where: { id: dto.companyId },
      select: { name: true, cui: true, regComNumber: true, addressText: true },
    }));
    const latest = dto.versions.reduce((a, b) => (b.version > a.version ? b : a));
    const current =
      (dto.acceptedVersionId && dto.versions.find((v) => v.id === dto.acceptedVersionId)) || latest;
    const html = this.buildHtml(dto, current, {
      requestTitle: maskTitle ? maskFreeText(request?.title) : (request?.title ?? ''),
      requestLocation: [request?.city, request?.county].filter(Boolean).join(', '),
      companyName: company?.name ?? dto.companyName,
      companyCui: company?.cui ?? '',
      companyReg: company?.regComNumber ?? '',
      companyAddress: company?.addressText ?? '',
    });

    return this.printPdf(html);
  }

  private money(amount: number | null, currency: string): string {
    if (amount == null) return '—';
    return `${new Intl.NumberFormat('ro-RO', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount)} ${currency}`;
  }

  private buildHtml(
    dto: QuoteDto,
    v: QuoteVersionDto,
    extra: {
      requestTitle: string;
      requestLocation: string;
      companyName: string;
      companyCui: string;
      companyReg: string;
      companyAddress: string;
    },
  ): string {
    const esc = (s: string | null | undefined) =>
      plainContactText(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
    // a4: moneda e a VARIANTEI din document (o varianta noua poate fi in alta moneda)
    const currency = v.currency ?? dto.currency;
    const altCurrency = currency === 'RON' ? 'EUR' : 'RON';
    const priceMain = this.money(v.price, currency);
    const priceAlt = this.money(currency === 'RON' ? v.priceEur : v.priceRon, altCurrency);
    const designMain = v.designFee != null ? this.money(v.designFee, currency) : null;
    const designAlt =
      v.designFee != null
        ? this.money(currency === 'RON' ? v.designFeeEur : v.designFeeRon, altCurrency)
        : null;

    const designRow = designMain
      ? `<tr><td>Proiectare (design)</td><td class="num">${designMain}<div class="alt">${designAlt}</div></td></tr>`
      : '';
    // a3 — aceleasi rubrici ca pe card si in tabelul de comparare; "—" pe variantele vechi
    const vatLabel =
      v.vatMode === 'VAT_INCLUDED'
        ? `Prețul include TVA (${v.vatRatePercent}%)`
        : v.vatMode === 'VAT_EXCLUDED'
          ? `Prețul nu include TVA (${v.vatRatePercent}%)`
          : v.vatMode === 'NOT_VAT_PAYER'
            ? 'Firma nu este plătitoare de TVA'
            : '—';
    const totalWithVatRow =
      v.totalWithVat != null
        ? `<tr><td>Total cu TVA</td><td class="num">${this.money(v.totalWithVat, currency)}</td></tr>`
        : '';
    const yesNo = (b: boolean | null) => (b == null ? '—' : b ? 'Inclus în preț' : 'Nu este inclus');
    const designIncludesBox = v.designIncludes
      ? `<div class="box"><strong>Ce include proiectarea</strong><div style="margin-top:6px; white-space:pre-wrap">${esc(v.designIncludes)}</div></div>`
      : '';

    return `<!doctype html>
<html lang="ro"><head><meta charset="utf-8"><style>
  * { font-family: 'Segoe UI', Arial, sans-serif; color: #1f2937; }
  body { font-size: 12px; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  .muted { color: #6b7280; font-size: 11px; }
  .box { border: 1px solid #e5e7eb; border-radius: 8px; padding: 12px 14px; margin-top: 12px; }
  table { width: 100%; border-collapse: collapse; margin-top: 6px; }
  td { padding: 6px 4px; border-bottom: 1px solid #f1f5f9; vertical-align: top; }
  td.num { text-align: right; font-weight: 600; white-space: nowrap; }
  .alt { font-weight: 400; color: #6b7280; font-size: 10px; }
  .total td { border-top: 2px solid #111827; border-bottom: none; font-size: 14px; }
  .header { display: flex; justify-content: space-between; align-items: flex-start; }
  .tag { display: inline-block; background: #eef2ff; color: #3730a3; border-radius: 6px; padding: 2px 8px; font-size: 10px; }
</style></head><body>
  <div class="header">
    <div>
      <h1>Ofertă</h1>
      <div class="muted">Versiunea ${v.version}${v.isExtra ? ' (suplimentară)' : ''} · ${esc(dto.status)}</div>
    </div>
    <div style="text-align:right">
      <div class="tag">${dto.eurRonRateDate ? `Curs BNR din ${formatDateOnly(dto.eurRonRateDate)}` : 'Curs informativ'}: 1 EUR = ${dto.eurRonRate} RON</div>
      <div class="muted" style="margin-top:6px">Valabil până la: ${formatBucharestDate(v.validUntil)}</div>
    </div>
  </div>

  <div class="box">
    <strong>${esc(extra.companyName)}</strong>
    <div class="muted">CUI ${esc(extra.companyCui)} · ${esc(extra.companyReg)}</div>
    <div class="muted">${esc(extra.companyAddress)}</div>
  </div>

  <div class="box">
    <div><strong>Proiect:</strong> ${esc(extra.requestTitle)}</div>
    <div class="muted">${esc(extra.requestLocation)}</div>
  </div>

  <div class="box">
    <table>
      <tr><td>Preț lucrare</td><td class="num">${priceMain}<div class="alt">${priceAlt}</div></td></tr>
      ${designRow}
      <tr class="total"><td>Total ofertă</td><td class="num">${this.money(v.total, currency)}<div class="alt">${this.money(currency === 'RON' ? v.totalEur : v.totalRon, altCurrency)}</div></td></tr>
      <tr><td>TVA</td><td class="num">${esc(vatLabel)}</td></tr>
      ${totalWithVatRow}
      <tr><td>Termen livrare</td><td class="num">${esc(v.deliveryTerm) || '—'}</td></tr>
      <tr><td>Dată livrare estimată</td><td class="num">${formatDateOnly(v.deliveryDate) || '—'}</td></tr>
      <tr><td>Garanție</td><td class="num">${esc(v.warranty) || '—'}</td></tr>
      <tr><td>Transport</td><td class="num">${yesNo(v.includesTransport)}</td></tr>
      <tr><td>Montaj</td><td class="num">${yesNo(v.includesAssembly)}</td></tr>
    </table>
  </div>

  ${designIncludesBox}

  <div class="box">
    <strong>Descriere</strong>
    <div style="margin-top:6px; white-space:pre-wrap">${esc(v.description)}</div>
  </div>

  <p class="muted" style="margin-top:18px">
    Sumă contractuală exprimată în ${currency}. Valoarea în ${altCurrency} este informativă,
    calculată la cursul fix configurat. Document generat automat de platforma Cozy Home.
  </p>
</body></html>`;
  }
}
