import { ForbiddenException, HttpException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  AI_MESSAGE_SETTING_KEYS,
  AI_SKETCH_READ_MESSAGES_DEFAULT,
  ERROR_CODES,
  METERED_PLAN_FEATURE_KEYS,
  aiMessagesPerUse,
  isMeteredPlanFeature,
  type AiMessageHistoryPageDto,
  type AiMessagesBlockReason,
  type AiMessagesDto,
  type AiMessagesPerUse,
  type AiPackUsageDto,
  type MeteredPlanFeatureKey,
} from '@marketplace/shared';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { SettingsService } from '../../common/settings/settings.service';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { VAT_RATE_DEFAULT, VAT_RATE_SETTING, priceWithVat } from '../billing/vat';
import { EntitlementsService, type CompanyEntitlements } from '../entitlements/entitlements.service';
import { aiKeyConfigured } from './ai-key';

/* D-OR-41 (PO 2026-12-30: „facem pachete de mesaje”) — mesajele AI cumparate de firma.
   Ordinea unei folosiri: intai limita lunara a planului (EntitlementsService.consume, neschimbat), apoi soldul cumparat. Functia
   care lipseste din plan ramane 403 PLAN_FEATURE_REQUIRED, oricat sold ar avea firma.
   Banii:
   - fiecare miscare = UN rand in registru si schimbarea soldului, in aceeasi instructiune SQL (sau in tranzactia platii);
   - soldul scade cu UPDATE … WHERE balance >= cat trebuie: doua cereri la ultimul mesaj → trece exact una;
   - indexul unic (usage_id, type): o folosire se restituie cel mult o data, si daca prima incercare a reusit fara raspuns;
   - indexul unic order_id: o plata confirmata da mesajele o singura data. */

type Tx = Prisma.TransactionClient;

/** ce s-a luat pentru o folosire; restituirea pune inapoi exact asta, de unde s-a luat */
export interface AiUseReservation {
  companyId: string;
  feature: MeteredPlanFeatureKey;
  usageId: string;
  source: 'PLAN' | 'PACK';
  periodStart: string;
}

export const AI_MESSAGE_HISTORY_DEFAULT_LIMIT = 20;
export const AI_MESSAGE_HISTORY_MAX_LIMIT = 50;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// o folosire fara raspuns dupa atatea ore s-a pierdut (o repornire a serverului in timpul apelului); un apel dureaza cel mult 5 minute
const LOST_USE_AFTER_MS = 2 * 3_600_000;
const LOST_USE_WINDOW_MS = 7 * 86_400_000;

const responseOf = (e: unknown): { code?: unknown; details?: Record<string, unknown> } | null =>
  e instanceof HttpException ? (e.getResponse() as { code?: unknown; details?: Record<string, unknown> }) : null;

@Injectable()
export class AiMessagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly entitlements: EntitlementsService,
    private readonly config: ConfigService,
  ) {}

  /* ------------------------------ folosirea ------------------------------ */

  /** `usageId` = id-ul evenimentului din ai_usage_events al aceleiasi folosiri. La limita, cu sold prea mic → 403 PLAN_LIMIT_REACHED. */
  async reserve(companyId: string, feature: MeteredPlanFeatureKey, usageId: string): Promise<AiUseReservation> {
    try {
      const plan = await this.entitlements.consume(companyId, feature);
      return { companyId, feature, usageId, source: 'PLAN', periodStart: plan.periodStart };
    } catch (e) {
      const refused = responseOf(e);
      if (refused?.code !== ERROR_CODES.PLAN_LIMIT_REACHED) throw e;
      const amount = (await this.perUse())[feature];
      if (await this.debit(companyId, feature, usageId, amount)) {
        return { companyId, feature, usageId, source: 'PACK', periodStart: String(refused.details?.periodStart ?? '') };
      }
      throw new ForbiddenException({
        code: ERROR_CODES.PLAN_LIMIT_REACHED,
        message: 'Monthly limit reached and not enough bought AI messages',
        details: { ...refused.details, packBalance: await this.balance(companyId), packPerUse: amount },
      });
    }
  }

  async refund(r: AiUseReservation): Promise<void> {
    if (r.source === 'PLAN') return this.entitlements.refund(r.companyId, r.feature, r.periodStart);
    await this.prisma.$executeRaw`
      WITH back AS (
        INSERT INTO "ai_message_transactions" ("id", "company_id", "type", "amount", "feature_key", "usage_id")
        SELECT ${randomUUID()}::text, u."company_id", 'REFUND'::"ai_message_transaction_type", u."amount", u."feature_key", u."usage_id"
        FROM "ai_message_transactions" u
        WHERE u."company_id" = ${r.companyId} AND u."usage_id" = ${r.usageId} AND u."type" = 'USE'
        ON CONFLICT ("usage_id", "type") DO NOTHING
        RETURNING "amount"
      )
      UPDATE "company_ai_wallets" w SET "balance" = w."balance" + back."amount", "updated_at" = now()
      FROM back WHERE w."company_id" = ${r.companyId}`;
  }

  private async debit(companyId: string, feature: MeteredPlanFeatureKey, usageId: string, amount: number): Promise<boolean> {
    const rows = await this.prisma.$queryRaw<{ balance: number }[]>`
      WITH wallet AS (
        UPDATE "company_ai_wallets" SET "balance" = "balance" - ${amount}::int, "updated_at" = now()
        WHERE "company_id" = ${companyId} AND "balance" >= ${amount}::int
        RETURNING "company_id", "balance"
      ), entry AS (
        INSERT INTO "ai_message_transactions" ("id", "company_id", "type", "amount", "feature_key", "usage_id")
        SELECT ${randomUUID()}::text, wallet."company_id", 'USE'::"ai_message_transaction_type", ${amount}::int, ${feature}::text, ${usageId}::text
        FROM wallet
      )
      SELECT "balance" FROM wallet`;
    return rows.length > 0;
  }

  /** Folosiri scazute la care raspunsul nu a mai venit (serverul repornit in timpul apelului, restituire esuata): mesajele se dau inapoi. */
  async refundLost(now: Date = new Date()): Promise<number> {
    const rows = await this.prisma.$queryRaw<{ uses: number }[]>`
      WITH lost AS (
        SELECT u."company_id", u."amount", u."feature_key", u."usage_id"
        FROM "ai_message_transactions" u
        WHERE u."type" = 'USE'
          AND u."created_at" < ${new Date(now.getTime() - LOST_USE_AFTER_MS)}
          AND u."created_at" > ${new Date(now.getTime() - LOST_USE_WINDOW_MS)}
          AND NOT EXISTS (SELECT 1 FROM "ai_usage_events" e WHERE e."id" = u."usage_id" AND e."status" = 'SUCCEEDED')
          AND NOT EXISTS (SELECT 1 FROM "ai_message_transactions" r WHERE r."usage_id" = u."usage_id" AND r."type" = 'REFUND')
      ), back AS (
        INSERT INTO "ai_message_transactions" ("id", "company_id", "type", "amount", "feature_key", "usage_id")
        SELECT gen_random_uuid()::text, lost."company_id", 'REFUND'::"ai_message_transaction_type", lost."amount", lost."feature_key", lost."usage_id"
        FROM lost
        ON CONFLICT ("usage_id", "type") DO NOTHING
        RETURNING "company_id", "amount"
      ), total AS (
        SELECT "company_id", SUM("amount")::int AS "amount", COUNT(*)::int AS "uses" FROM back GROUP BY "company_id"
      ), wallet AS (
        UPDATE "company_ai_wallets" w SET "balance" = w."balance" + total."amount", "updated_at" = now()
        FROM total WHERE w."company_id" = total."company_id"
      )
      SELECT "uses" FROM total`;
    return rows.reduce((n, r) => n + Number(r.uses), 0);
  }

  /* ------------------------------ cumpararea ------------------------------ */

  /** plata confirmata: in tranzactia lui PaymentsService.confirm, sub lacatul firmei */
  async grantPurchase(order: { id: string; companyId: string }, messages: number, tx: Tx): Promise<void> {
    await tx.aiMessageTransaction.create({ data: { companyId: order.companyId, type: 'PURCHASE', amount: messages, orderId: order.id } });
    await tx.companyAiWallet.upsert({
      where: { companyId: order.companyId },
      update: { balance: { increment: messages } },
      create: { companyId: order.companyId, balance: messages },
    });
  }

  /** nu primim bani pe mesaje pe care firma nu le poate folosi acum (aceeasi regula ca h2-3 la credite) */
  private blockReason(e: CompanyEntitlements): AiMessagesBlockReason | null {
    if (!e.subscriptionId) return 'NO_ACTIVE_SUBSCRIPTION';
    // AI-ul sta in Ofertare: un plan cu functia AI pornita, dar fara Ofertare, nu are unde sa foloseasca mesajele
    if (!this.entitlements.has(e, 'QUOTING_TOOL') || !METERED_PLAN_FEATURE_KEYS.some((key) => this.entitlements.has(e, key))) return 'PLAN_WITHOUT_AI';
    return aiKeyConfigured(this.config) ? null : 'AI_NOT_CONFIGURED';
  }

  async assertCanBuy(companyId: string): Promise<void> {
    const reason = this.blockReason(await this.entitlements.forCompany(companyId));
    if (reason) {
      throw new HttpException({ code: ERROR_CODES.AI_MESSAGES_NOT_AVAILABLE, message: 'AI messages could not be used by this company now', details: { reason } }, 409);
    }
  }

  /* ------------------------------ citirile ------------------------------ */

  async balance(companyId: string): Promise<number> {
    const wallet = await this.prisma.companyAiWallet.findUnique({ where: { companyId }, select: { balance: true } });
    return wallet?.balance ?? 0;
  }

  async perUse(): Promise<AiMessagesPerUse> {
    return aiMessagesPerUse(await this.settings.getNumber(AI_MESSAGE_SETTING_KEYS.perSketchRead, AI_SKETCH_READ_MESSAGES_DEFAULT));
  }

  /** contorul unei functii AI: ce da abonamentul luna asta si soldul cumparat */
  async usage(companyId: string, feature: MeteredPlanFeatureKey): Promise<{ enabled: boolean; limit: number; used: number; periodStart: string; pack: AiPackUsageDto }> {
    const [{ enabled, limit, used, periodStart }, balance, perUse, onSale] = await Promise.all([
      this.entitlements.usage(companyId, feature),
      this.balance(companyId),
      this.perUse(),
      this.prisma.aiMessagePackage.count({ where: { isActive: true } }),
    ]);
    return { enabled, limit, used, periodStart, pack: { balance, perUse: perUse[feature], canBuy: enabled && onSale > 0 && aiKeyConfigured(this.config) } };
  }

  async summary(companyId: string): Promise<AiMessagesDto> {
    const [entitlements, balance, perUse, packages, vatRate, usage] = await Promise.all([
      this.entitlements.forCompany(companyId),
      this.balance(companyId),
      this.perUse(),
      this.prisma.aiMessagePackage.findMany({ where: { isActive: true }, orderBy: { messages: 'asc' } }),
      this.settings.getNumber(VAT_RATE_SETTING, VAT_RATE_DEFAULT),
      Promise.all(METERED_PLAN_FEATURE_KEYS.map((key) => this.entitlements.usage(companyId, key))),
    ]);
    return {
      balance,
      perUse,
      periodStart: usage[0].periodStart,
      plan: usage.map(({ feature, enabled, limit, used }) => ({ feature, enabled, limit, used })),
      blocked: this.blockReason(entitlements),
      packages: packages.map((p) => ({ id: p.id, messages: p.messages, priceRon: p.priceRon, ...priceWithVat(p.priceRon, vatRate) })),
    };
  }

  /** miscarile soldului, cele mai noi primele; numele membrului care a folosit mesajele apare doar proprietarului si managerilor */
  async history(companyId: string, opts: { cursor?: string | null; limit?: unknown; withNames: boolean }): Promise<AiMessageHistoryPageDto> {
    const asked = Number.parseInt(String(opts.limit ?? ''), 10);
    const limit = Number.isFinite(asked) && asked > 0 ? Math.min(asked, AI_MESSAGE_HISTORY_MAX_LIMIT) : AI_MESSAGE_HISTORY_DEFAULT_LIMIT;
    const cursor = opts.cursor?.trim() || null;
    // cursorul = ultima miscare vazuta, doar dintre ale firmei
    const known = !cursor || (UUID_RE.test(cursor) && (await this.prisma.aiMessageTransaction.findFirst({ where: { id: cursor, companyId }, select: { id: true } })));
    if (!known) throw new HttpException({ code: ERROR_CODES.VALIDATION_ERROR, message: 'Invalid cursor' }, 400);
    const rows = await this.prisma.aiMessageTransaction.findMany({
      where: { companyId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const page = rows.slice(0, limit);
    const names = opts.withNames ? await this.namesOf(companyId, page.map((r) => r.usageId).filter((id): id is string => !!id)) : new Map<string, string>();
    return {
      items: page.map((r) => ({
        id: r.id,
        createdAt: r.createdAt.toISOString(),
        type: r.type,
        amount: r.amount,
        feature: r.featureKey && isMeteredPlanFeature(r.featureKey) ? r.featureKey : null,
        memberName: (r.usageId && names.get(r.usageId)) || null,
      })),
      nextCursor: rows.length > limit ? page[page.length - 1].id : null,
    };
  }

  private async namesOf(companyId: string, usageIds: string[]): Promise<Map<string, string>> {
    if (!usageIds.length) return new Map();
    const events = await this.prisma.aiUsageEvent.findMany({ where: { id: { in: [...new Set(usageIds)] }, companyId }, select: { id: true, userId: true } });
    const users = await this.prisma.user.findMany({ where: { id: { in: [...new Set(events.map((e) => e.userId))] } }, select: { id: true, name: true } });
    const nameOf = new Map(users.map((u) => [u.id, u.name]));
    return new Map(events.flatMap((e) => (nameOf.has(e.userId) ? [[e.id, nameOf.get(e.userId)!] as const] : [])));
  }
}
