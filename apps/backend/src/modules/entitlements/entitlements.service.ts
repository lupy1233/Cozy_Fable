import { ForbiddenException, Injectable } from '@nestjs/common';
import {
  ERROR_CODES,
  PLAN_FEATURE_DEFAULTS,
  resolvePlanFeatures,
  type EntitlementsDto,
  type LastExpiredSubscriptionDto,
  type MeteredPlanFeatureKey,
  type PlanFeatureKey,
  type PlanFeaturesDto,
} from '@marketplace/shared';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';

// E-admin-platform-58 — SINGURUL loc unde e scris predicatul "abonament activ" (4.8/4.16):
// status ACTIVE si neexpirat. Garda, SubscriptionsService, workerul de expirare si KPI-ul admin
// il folosesc pe acesta; orice regula noua (gratie, trial) se schimba doar aici.
export function activeSubscriptionWhere(now: Date = new Date()): Prisma.SubscriptionWhereInput {
  return { status: 'ACTIVE', expiresAt: { gt: now } };
}

export interface CompanyEntitlements {
  subscriptionId: string | null;
  planId: string | null;
  planCode: string | null;
  nameRo: string | null;
  nameEn: string | null;
  isFree: boolean;
  isTrial: boolean;
  expiresAt: Date | null;
  gatingDelayMinutes: number | null;
  features: PlanFeaturesDto;
}

type Db = PrismaService | Prisma.TransactionClient;

// OR-3 (D-OR-12 + raspunsul PO din 2026-12-10): accesul la o functie. READ_ONLY = proiectele se vad si se
// exporta, restul se blocheaza. Vezi featureAccess pentru regula exacta.
export type FeatureAccessMode = 'FULL' | 'READ_ONLY' | 'NONE';
// de ce doar citire: fara abonament activ (reinnoire) sau cu un plan activ fara functie (alt plan)
export type ReadOnlyReason = 'NO_ACTIVE_SUBSCRIPTION' | 'PLAN_WITHOUT_FEATURE';
export interface FeatureAccess {
  mode: FeatureAccessMode;
  entitlements: CompanyEntitlements;
  lastExpired: LastExpiredSubscriptionDto | null;
  readOnlyReason?: ReadOnlyReason | null;
}

export interface FeatureUsage {
  feature: MeteredPlanFeatureKey;
  enabled: boolean;
  limit: number;
  used: number;
  periodStart: string;
}

// Invarianta 3.3: luna de consum = luna calendaristica la ora Bucurestiului. Text 'YYYY-MM-DD' trimis
// ca ::date in SQL (un Date JS local intr-o coloana DATE poate cadea pe ziua dinainte).
export function bucharestPeriodStart(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit' }).formatToParts(now);
  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  return `${year}-${month}-01`;
}

function defaultFeatures(): PlanFeaturesDto {
  return resolvePlanFeatures([]);
}

// Ce ii da firmei abonamentul activ (planul + functiile lui). Un singur query.
@Injectable()
export class EntitlementsService {
  constructor(private readonly prisma: PrismaService) {}

  async forCompany(companyId: string, db: Db = this.prisma): Promise<CompanyEntitlements> {
    const sub = await db.subscription.findFirst({
      where: { companyId, ...activeSubscriptionWhere() },
      include: { plan: { include: { features: true } } },
      orderBy: { expiresAt: 'desc' },
    });
    if (!sub) {
      return {
        subscriptionId: null,
        planId: null,
        planCode: null,
        nameRo: null,
        nameEn: null,
        isFree: false,
        isTrial: false,
        expiresAt: null,
        gatingDelayMinutes: null,
        features: defaultFeatures(),
      };
    }
    const { plan } = sub;
    return {
      subscriptionId: sub.id,
      planId: plan.id,
      planCode: plan.code,
      nameRo: plan.nameRo,
      nameEn: plan.nameEn,
      isFree: plan.priceRon === 0,
      isTrial: sub.isTrial,
      expiresAt: sub.expiresAt,
      gatingDelayMinutes: plan.marketplaceGatingDelayMin,
      features: resolvePlanFeatures(plan.features),
    };
  }

  has(e: CompanyEntitlements, key: PlanFeatureKey): boolean {
    return (e.features[key] ?? PLAN_FEATURE_DEFAULTS[key]).enabled;
  }

  // PL-3: dintre firmele date, cele care au azi functia — aceeasi rezolvare ca forCompany (abonamentul activ care expira
  // ultimul, functiile lui), intr-o singura interogare pentru toata lista (filtrul public al Caietului de idei).
  async companiesWithFeature(companyIds: string[], key: PlanFeatureKey, db: Db = this.prisma, now: Date = new Date()): Promise<Set<string>> {
    const ids = [...new Set(companyIds)];
    if (ids.length === 0) return new Set();
    const subs = await db.subscription.findMany({
      where: { companyId: { in: ids }, ...activeSubscriptionWhere(now) },
      include: { plan: { include: { features: true } } },
      orderBy: [{ companyId: 'asc' }, { expiresAt: 'desc' }],
    });
    const result = new Set<string>();
    const seen = new Set<string>();
    for (const sub of subs) {
      if (seen.has(sub.companyId)) continue;
      seen.add(sub.companyId);
      const features = resolvePlanFeatures(sub.plan.features);
      if ((features[key] ?? PLAN_FEATURE_DEFAULTS[key]).enabled) result.add(sub.companyId);
    }
    return result;
  }

  // OR-3 (D-OR-12). Fara abonament activ: ultimul plan expirat decide intre READ_ONLY si NONE.
  // Retrogradarea (plan activ fara functie, dupa unul care o avea, de ex. Gold → Silver in grila PL-1): D-OR-16, mai jos.
  // Regula (D-OR-12 + PO 2026-12-10, „Doar citire si export” si la trecerea pe un plan fara functie):
  //  - plan activ cu functia → FULL;
  //  - altfel READ_ONLY daca firma are date ale functiei sau a avut-o: pentru QUOTING_TOOL, cel putin un proiect
  //    de ofertare nesters, SAU ultimul abonament expirat avea functia;
  //  - altfel NONE (403 PLAN_FEATURE_REQUIRED).
  // Proiectele sunt criteriul de baza: o schimbare de plan pe un abonament activ rescrie acelasi rand
  // (SubscriptionsService.grantOrExtend), deci planul vechi nu ramane in istoric. Consecinta: o firma migrata
  // (proiecte importate) vede si exporta proiectele chiar daca niciun plan nu are inca QUOTING_TOOL.
  async featureAccess(companyId: string, key: PlanFeatureKey, db: Db = this.prisma, now: Date = new Date()): Promise<FeatureAccess> {
    const entitlements = await this.forCompany(companyId, db);
    if (this.has(entitlements, key)) return { mode: 'FULL', entitlements, lastExpired: null, readOnlyReason: null };
    const last = await db.subscription.findFirst({
      where: { companyId, expiresAt: { lte: now } },
      include: { plan: { include: { features: true } } },
      orderBy: { expiresAt: 'desc' },
    });
    const lastExpired: LastExpiredSubscriptionDto | null = last
      ? { planCode: last.plan.code, nameRo: last.plan.nameRo, nameEn: last.plan.nameEn, expiredAt: last.expiresAt.toISOString() }
      : null;
    const had = last ? resolvePlanFeatures(last.plan.features)[key]?.enabled === true : false;
    const hasData = !had && key === 'QUOTING_TOOL' ? (await db.quotingProject.count({ where: { companyId, deletedAt: null } })) > 0 : false;
    if (!had && !hasData) return { mode: 'NONE', entitlements, lastExpired, readOnlyReason: null };
    return {
      mode: 'READ_ONLY',
      entitlements,
      lastExpired,
      readOnlyReason: entitlements.subscriptionId ? 'PLAN_WITHOUT_FEATURE' : 'NO_ACTIVE_SUBSCRIPTION',
    };
  }

  // OR-3 (docs/19 §3.11): rezervarea unei unitati din limita lunara. Atomic intr-un singur
  // INSERT … ON CONFLICT DO UPDATE … WHERE used_count < limita: doua cereri la limita → exact una trece.
  // Limita 0 sau functie oprita se verifica INAINTE (altfel primul INSERT ar trece de limita 0).
  async consume(companyId: string, key: MeteredPlanFeatureKey, opts: { db?: Db; now?: Date } = {}): Promise<FeatureUsage> {
    const db = opts.db ?? this.prisma;
    const e = await this.forCompany(companyId, db);
    const f = e.features[key] ?? PLAN_FEATURE_DEFAULTS[key];
    if (!f.enabled) {
      throw new ForbiddenException({
        code: ERROR_CODES.PLAN_FEATURE_REQUIRED,
        message: 'Your plan does not include this feature',
        details: { feature: key },
      });
    }
    const limit = f.limit ?? 0;
    const periodStart = bucharestPeriodStart(opts.now);
    const refused = () =>
      new ForbiddenException({
        code: ERROR_CODES.PLAN_LIMIT_REACHED,
        message: 'Monthly limit reached',
        details: { feature: key, limit, periodStart },
      });
    if (limit <= 0) throw refused();
    const rows = await db.$queryRaw<{ used_count: number }[]>`
      INSERT INTO "company_feature_usage" ("company_id", "feature_key", "period_start", "used_count", "updated_at")
      VALUES (${companyId}, ${key}, ${periodStart}::date, 1, now())
      ON CONFLICT ("company_id", "feature_key", "period_start")
      DO UPDATE SET "used_count" = "company_feature_usage"."used_count" + 1, "updated_at" = now()
      WHERE "company_feature_usage"."used_count" < ${limit}
      RETURNING "used_count"`;
    if (!rows.length) throw refused();
    return { feature: key, enabled: true, limit, used: Number(rows[0].used_count), periodStart };
  }

  // Restituirea unei rezervari (furnizorul AI n-a raspuns): pe luna rezervarii, nu pe luna curenta; podea 0.
  async refund(companyId: string, key: MeteredPlanFeatureKey, periodStart: string, db: Db = this.prisma): Promise<void> {
    await db.$executeRaw`
      UPDATE "company_feature_usage" SET "used_count" = GREATEST("used_count" - 1, 0), "updated_at" = now()
      WHERE "company_id" = ${companyId} AND "feature_key" = ${key} AND "period_start" = ${periodStart}::date`;
  }

  async usage(companyId: string, key: MeteredPlanFeatureKey, db: Db = this.prisma, now: Date = new Date()): Promise<FeatureUsage> {
    const e = await this.forCompany(companyId, db);
    const f = e.features[key] ?? PLAN_FEATURE_DEFAULTS[key];
    const periodStart = bucharestPeriodStart(now);
    const rows = await db.$queryRaw<{ used_count: number }[]>`
      SELECT "used_count" FROM "company_feature_usage"
      WHERE "company_id" = ${companyId} AND "feature_key" = ${key} AND "period_start" = ${periodStart}::date`;
    return { feature: key, enabled: f.enabled, limit: f.limit ?? 0, used: rows.length ? Number(rows[0].used_count) : 0, periodStart };
  }

  // h2: ultimul abonament incheiat (fara abonament activ) — pentru mesajul comun cu data
  // expirarii. Statusul ramane ACTIVE dupa expirare (aplicatia se uita la data), deci luam
  // randul cu expiresAt cel mai tarziu DEJA TRECUT. Un rand anulat cu data in viitor nu e o
  // expirare reala: nu inventam o data (review m4) — fara expirare reala → null, iar mesajul
  // comun foloseste varianta fara data. null = si cand firma n-a avut niciodata abonament.
  async lastExpired(companyId: string, db: Db = this.prisma): Promise<LastExpiredSubscriptionDto | null> {
    const sub = await db.subscription.findFirst({
      where: { companyId, expiresAt: { lte: new Date() } },
      include: { plan: true },
      orderBy: { expiresAt: 'desc' },
    });
    if (!sub) return null;
    return {
      planCode: sub.plan.code,
      nameRo: sub.plan.nameRo,
      nameEn: sub.plan.nameEn,
      expiredAt: sub.expiresAt.toISOString(),
    };
  }

  toDto(e: CompanyEntitlements, lastExpired: LastExpiredSubscriptionDto | null = null): EntitlementsDto {
    return {
      planId: e.planId,
      planCode: e.planCode,
      nameRo: e.nameRo,
      nameEn: e.nameEn,
      isFree: e.isFree,
      isTrial: e.isTrial,
      expiresAt: e.expiresAt?.toISOString() ?? null,
      gatingDelayMinutes: e.gatingDelayMinutes,
      features: e.features,
      lastExpired: e.subscriptionId ? null : lastExpired,
    };
  }
}
