import type { PrismaClient } from '@prisma/client';
import { PLAN_FEATURE_KEYS, isMeteredPlanFeature, type PlanFeatureKey } from '@marketplace/shared';

// PL-1 (D-OR-30, D-OR-8): grila de pornire Silver / Gold / Platinum. Valori de seed, toate modificabile din Admin:
// numele si preturile sunt date (provizorii), nu cod. Creditele incluse raman cele de dinainte (15 / 50 / 120).
// a1 (PO 2026-11-13): fara intarziere de acces pe plan (gating 0); coloana si setarea din Admin raman.
// AI_3D_CHAT (D-OR-8 punctul 3): propunerea PL-1, unitatea = un raspuns AI in chatul 3D; 30 Gold, 150 Platinum.
export interface PlanGridEntry {
  code: 'SILVER' | 'GOLD' | 'PLATINUM';
  nameRo: string;
  nameEn: string;
  priceRon: number;
  includedCredits: number;
  marketplaceGatingDelayMin: number;
  // fiecare cheie din registru, scrisa explicit (o cheie lipsa din grila = inchisa)
  features: Record<PlanFeatureKey, { enabled: boolean; limit: number | null }>;
}

const OFF = { enabled: false, limit: null } as const;
const ON = { enabled: true, limit: null } as const;
const METERED_OFF = { enabled: false, limit: 0 } as const;

export const PLAN_GRID: readonly PlanGridEntry[] = Object.freeze([
  {
    code: 'SILVER',
    nameRo: 'Silver',
    nameEn: 'Silver',
    priceRon: 899,
    includedCredits: 15,
    marketplaceGatingDelayMin: 0,
    features: {
      MARKETPLACE_ACCESS: ON,
      QUOTING_TOOL: OFF,
      AI_SKETCH_READS: METERED_OFF,
      AI_3D_CHAT: METERED_OFF,
      PORTFOLIO_INSPIRATION: OFF,
      BRANDED_REQUEST_FORM: OFF,
    },
  },
  {
    code: 'GOLD',
    nameRo: 'Gold',
    nameEn: 'Gold',
    priceRon: 1499,
    includedCredits: 50,
    marketplaceGatingDelayMin: 0,
    features: {
      MARKETPLACE_ACCESS: ON,
      QUOTING_TOOL: ON,
      AI_SKETCH_READS: { enabled: true, limit: 10 },
      AI_3D_CHAT: { enabled: true, limit: 30 },
      PORTFOLIO_INSPIRATION: OFF,
      BRANDED_REQUEST_FORM: OFF,
    },
  },
  {
    code: 'PLATINUM',
    nameRo: 'Platinum',
    nameEn: 'Platinum',
    priceRon: 2999,
    includedCredits: 120,
    marketplaceGatingDelayMin: 0,
    features: {
      MARKETPLACE_ACCESS: ON,
      QUOTING_TOOL: ON,
      AI_SKETCH_READS: { enabled: true, limit: 50 },
      AI_3D_CHAT: { enabled: true, limit: 150 },
      PORTFOLIO_INSPIRATION: ON,
      BRANDED_REQUEST_FORM: ON,
    },
  },
]);

type Db = Pick<PrismaClient, 'subscriptionPlan' | 'subscriptionPlanFeature'>;

const LEGACY_TIERS = ['SILVER', 'GOLD', 'PLATINUM'] as const;
function legacyTier(code: string): (typeof LEGACY_TIERS)[number] | undefined {
  return (LEGACY_TIERS as readonly string[]).includes(code) ? (code as (typeof LEGACY_TIERS)[number]) : undefined;
}

function featureRow(key: PlanFeatureKey, v: { enabled: boolean; limit: number | null }) {
  return { enabled: v.enabled, limitValue: isMeteredPlanFeature(key) ? (v.limit ?? 0) : null };
}

// Seed: grila doar pe o baza NOUA. Un plan care exista deja (dupa cod) nu se atinge deloc: nici pretul, creditele, numele,
// nici functiile (nici cele lipsa — pe o baza existenta, functiile noi le pune PO din Admin sau cu scriptul
// pl1-plan-grid.ts, ambele cu jurnal de audit). Revizia PL-1: un seed repetat pe productie nu porneste Ofertarea pe preturile vechi.
export async function seedPlanGrid(db: Db, grid: readonly PlanGridEntry[] = PLAN_GRID): Promise<void> {
  for (const p of grid) {
    const existing = await db.subscriptionPlan.findUnique({ where: { code: p.code }, select: { id: true } });
    if (existing) continue;
    await db.subscriptionPlan.create({
      data: {
        code: p.code,
        // tier = enumul legacy (coloana veche, unica), doar pentru cele 3 coduri ale lui
        tier: legacyTier(p.code),
        nameRo: p.nameRo,
        nameEn: p.nameEn,
        priceRon: p.priceRon,
        includedCredits: p.includedCredits,
        marketplaceGatingDelayMin: p.marketplaceGatingDelayMin,
        features: { create: PLAN_FEATURE_KEYS.map((key) => ({ featureKey: key, ...featureRow(key, p.features[key]) })) },
      },
    });
  }
}

export interface PlanGridChange {
  code: string;
  field: string;
  from: unknown;
  to: unknown;
}

// Productie (o data, PL-1): aduce FUNCTIILE planurilor SILVER / GOLD / PLATINUM la grila si pune numele doar unde
// lipsesc. Preturile si creditele NU le atinge (le pune PO din Admin, D-OR-30). Idempotent: a doua rulare nu mai
// gaseste nimic de schimbat. Un plan care nu exista se sare (nu se creeaza planuri pe productie). `apply: false` =
// doar lista schimbarilor.
export async function alignPlanGridFeatures(
  db: Db,
  opts: { apply: boolean },
  grid: readonly PlanGridEntry[] = PLAN_GRID,
): Promise<{ changes: PlanGridChange[]; missingPlans: string[] }> {
  const changes: PlanGridChange[] = [];
  const missingPlans: string[] = [];
  for (const p of grid) {
    const plan = await db.subscriptionPlan.findUnique({ where: { code: p.code }, include: { features: true } });
    if (!plan) {
      missingPlans.push(p.code);
      continue;
    }
    const names: { nameRo?: string; nameEn?: string } = {};
    if (!plan.nameRo?.trim()) names.nameRo = p.nameRo;
    if (!plan.nameEn?.trim()) names.nameEn = p.nameEn;
    for (const [field, to] of Object.entries(names)) changes.push({ code: p.code, field, from: null, to });
    if (opts.apply && Object.keys(names).length) await db.subscriptionPlan.update({ where: { id: plan.id }, data: names });
    for (const key of PLAN_FEATURE_KEYS) {
      const want = featureRow(key, p.features[key]);
      const row = plan.features.find((f) => f.featureKey === key);
      if (row && row.enabled === want.enabled && row.limitValue === want.limitValue) continue;
      changes.push({
        code: p.code,
        field: key,
        from: row ? { enabled: row.enabled, limit: row.limitValue } : null,
        to: { enabled: want.enabled, limit: want.limitValue },
      });
      if (opts.apply) {
        await db.subscriptionPlanFeature.upsert({
          where: { planId_featureKey: { planId: plan.id, featureKey: key } },
          update: want,
          create: { planId: plan.id, featureKey: key, ...want },
        });
      }
    }
  }
  return { changes, missingPlans };
}
