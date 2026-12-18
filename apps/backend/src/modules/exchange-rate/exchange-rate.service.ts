import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ExchangeRateRefreshDto } from '@marketplace/shared';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { runTx } from '../../infra/prisma/tx';
import { AuditService } from '../audit/audit.service';
import { bucharestDate } from '../billing/ledger-check.service';
import { OutboxService } from '../outbox/outbox.service';
import { SETTING_EUR_RON_RATE, SETTING_EUR_RON_RATE_DATE } from '../quotes/quotes.constants';
import { BNR_FEED_MAX_CHARS, parseBnrEurRate, type BnrEurRate } from './bnr-feed';

// PO 2026-12-10: cursul euro–leu vine zilnic de la BNR (inlocuieste cursul fix scris de mana).
// Cursul ramane INFORMATIV (D-v6-12): suma contractuala e cea din moneda aleasa de firma.
// Se pastreaza un singur curs (ultimul publicat) + data lui; fara istoric.

export const BNR_FETCH_TIMEOUT_MS = 10_000;
// BNR nu publica in weekend si de sarbatori (cel mai lung gol obisnuit: 4–5 zile). Peste atat,
// cursul afisat e vechi dintr-un motiv care cere un om: adminii primesc un anunt pe zi.
export const RATE_STALE_AFTER_DAYS = 6;
export const RATE_STALE_EVENT = 'exchange_rate.stale';
// markerul din audit pentru scrierile facute de job (audit-snapshot.ts: auditUserAgent)
export const BNR_AUDIT_MARKER = 'bnr-rate';

export class BnrFeedError extends Error {
  constructor(public readonly reason: 'HTTP' | 'NETWORK' | 'FORMAT') {
    super(`BNR feed unavailable (${reason})`);
  }
}

export type RateRefreshResult = ExchangeRateRefreshDto;

export function daysBetween(fromDate: string, toDate: string): number {
  return Math.round((Date.parse(`${toDate}T00:00:00Z`) - Date.parse(`${fromDate}T00:00:00Z`)) / 86_400_000);
}

// Corpul raspunsului, citit cu plafon: nu tinem in memorie mai mult decat poate fi fluxul BNR.
async function readCapped(res: Response, maxChars: number): Promise<string | null> {
  const declared = Number(res.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxChars) return null;
  if (!res.body) return null;
  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
    if (text.length > maxChars) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
  }
  return text + decoder.decode();
}

@Injectable()
export class ExchangeRateService {
  private readonly logger = new Logger(ExchangeRateService.name);
  private readonly feedUrl: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    config: ConfigService,
  ) {
    this.feedUrl = config.getOrThrow<string>('BNR_RATES_URL');
  }

  /** Citeste fluxul BNR. Adresa vine doar din configurare; redirecturile nu se urmeaza. */
  async fetchBnr(): Promise<BnrEurRate> {
    let xml: string | null;
    try {
      const res = await fetch(this.feedUrl, {
        redirect: 'error',
        headers: { Accept: 'application/xml, text/xml', 'User-Agent': 'cozyhome-rates/1.0' },
        signal: AbortSignal.timeout(BNR_FETCH_TIMEOUT_MS),
      });
      if (!res.ok) throw new BnrFeedError('HTTP');
      xml = await readCapped(res, BNR_FEED_MAX_CHARS);
    } catch (e) {
      if (e instanceof BnrFeedError) throw e;
      throw new BnrFeedError('NETWORK');
    }
    const parsed = xml ? parseBnrEurRate(xml) : null;
    if (!parsed) throw new BnrFeedError('FORMAT');
    return parsed;
  }

  /**
   * Aduce cursul BNR si il scrie daca e mai nou decat cel pastrat. Idempotent pe data cursului:
   * rulat de doua ori in aceeasi zi nu schimba nimic a doua oara. Un curs scris de mana din Admin
   * (fara data) e inlocuit la prima citire reusita.
   */
  async refreshFromBnr(actor?: { userId: string }): Promise<RateRefreshResult> {
    const fetched = await this.fetchBnr();
    const value = String(fetched.rate);
    const outcome = await runTx(this.prisma, 'write', async (tx) => {
      const rows = await tx.systemSetting.findMany({
        where: { key: { in: [SETTING_EUR_RON_RATE, SETTING_EUR_RON_RATE_DATE] } },
      });
      const storedValue = rows.find((r) => r.key === SETTING_EUR_RON_RATE)?.value ?? null;
      const storedDate = rows.find((r) => r.key === SETTING_EUR_RON_RATE_DATE)?.value ?? '';
      // Fluxul nu ne duce inapoi in timp, iar acelasi curs din aceeasi zi nu se rescrie.
      if (storedDate && fetched.date < storedDate) return { changed: false as const, storedValue };
      // comparatie numerica: „5.3300” pastrat si 5.33 citit sunt acelasi curs
      if (storedDate === fetched.date && storedValue !== null && Number(storedValue) === fetched.rate) {
        return { changed: false as const, storedValue };
      }
      const updatedBy = actor?.userId ?? null;
      await tx.systemSetting.upsert({
        where: { key: SETTING_EUR_RON_RATE },
        update: { value, updatedBy },
        create: { key: SETTING_EUR_RON_RATE, value, updatedBy },
      });
      await tx.systemSetting.upsert({
        where: { key: SETTING_EUR_RON_RATE_DATE },
        update: { value: fetched.date, updatedBy },
        create: { key: SETTING_EUR_RON_RATE_DATE, value: fetched.date, updatedBy },
      });
      return { changed: true as const, storedValue };
    });
    if (!outcome.changed) return { status: 'UNCHANGED', rate: fetched.rate, date: fetched.date };
    await this.audit.log({
      userId: actor?.userId ?? null,
      role: actor ? 'ADMIN' : null,
      action: 'SETTING_UPDATED',
      entityType: 'system_setting',
      entityId: SETTING_EUR_RON_RATE,
      userAgent: BNR_AUDIT_MARKER,
      before: { key: SETTING_EUR_RON_RATE, value: outcome.storedValue },
      after: { key: SETTING_EUR_RON_RATE, value, date: fetched.date },
    });
    this.logger.log(`eur_ron_rate = ${value} (BNR ${fetched.date})`);
    return { status: 'UPDATED', rate: fetched.rate, date: fetched.date };
  }

  /**
   * Jobul zilnic. La esec cursul pastrat ramane neatins, iar eroarea se arunca mai departe ca
   * jobul sa fie reincercat si, daca tot pica, sa apara in Admin → Joburi. Separat, cand cursul
   * a ramas vechi de mai mult de RATE_STALE_AFTER_DAYS zile, adminii primesc un anunt pe zi.
   */
  async runDaily(now: Date = new Date()): Promise<RateRefreshResult | null> {
    let result: RateRefreshResult | null = null;
    let failure: unknown = null;
    try {
      result = await this.refreshFromBnr();
    } catch (e) {
      failure = e;
      this.logger.warn(`BNR rate refresh failed: ${e instanceof BnrFeedError ? e.reason : 'UNEXPECTED'}`);
    }
    await this.alertIfStale(now, failure !== null);
    if (failure) throw failure;
    return result;
  }

  private async alertIfStale(now: Date, fetchFailed: boolean): Promise<void> {
    const today = bucharestDate(now);
    const row = await this.prisma.systemSetting.findUnique({ where: { key: SETTING_EUR_RON_RATE_DATE } });
    const rateDate = row?.value && /^\d{4}-\d{2}-\d{2}$/.test(row.value) ? row.value : null;
    // fara data = curs scris de mana sau nicio citire reusita inca: anuntam doar daca citirea a picat
    const ageDays = rateDate ? daysBetween(rateDate, today) : null;
    const stale = ageDays !== null ? ageDays > RATE_STALE_AFTER_DAYS : fetchFailed;
    if (!stale) return;
    this.logger.error(`eur_ron_rate stale: date=${rateDate ?? 'none'} today=${today}`);
    await runTx(this.prisma, 'write', async (tx) => {
      const admins = await tx.user.findMany({ where: { role: 'ADMIN', deletedAt: null }, select: { id: true } });
      await this.outbox.record(
        tx,
        `${RATE_STALE_EVENT}:${today}`,
        RATE_STALE_EVENT,
        { checkedOn: today, rateDate, ageDays },
        admins.map((a) => a.id),
      );
    });
  }
}
