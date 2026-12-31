// E-admin-platform-58 — planurile de abonament ca date: registrul functiilor per plan.
// Doar MARKETPLACE_ACCESS e inregistrat (= ce verifica SubscriptionActiveGuard: lista/detaliu
// marketplace + preluarea unei cereri noi; h2: lucrul pe preluarile existente nu il cere). Functiile uneltelor (Ofertare Rapida, citiri AI) se adauga doar dupa
// decizia PO; coloana limit_value e pregatita pentru cote.

// OR-3 (D-OR-7, confirmata de PO 2026-12-10): unealta de ofertare (acces) si citirile AI de schite
// (contorizate lunar). Ambele intra inchise; ce plan le include = D-OR-8.
// PL-1 (D-OR-8 punctul 3, D-OR-30): chatul AI pe 3D (contorizat lunar, separat de citiri) si avantajele Platinum
// (portofoliul in Caietul de idei, formularul de cerere cu brandul firmei; functiile vin in PL-3).
export const PLAN_FEATURE_KEYS = [
  'MARKETPLACE_ACCESS',
  'QUOTING_TOOL',
  'AI_SKETCH_READS',
  'AI_3D_CHAT',
  'PORTFOLIO_INSPIRATION',
  'BRANDED_REQUEST_FORM',
] as const;
export type PlanFeatureKey = (typeof PLAN_FEATURE_KEYS)[number];

// Cheile contorizate lunar: limit_value e obligatoriu (>= 0), luna = luna calendaristica la ora
// Bucurestiului; enabled false = nicio folosire; limita 0 = nimic din abonament, doar mesajele AI cumparate (D-OR-41).
export const METERED_PLAN_FEATURE_KEYS = ['AI_SKETCH_READS', 'AI_3D_CHAT'] as const;
export type MeteredPlanFeatureKey = (typeof METERED_PLAN_FEATURE_KEYS)[number];

export function isMeteredPlanFeature(key: string): key is MeteredPlanFeatureKey {
  return (METERED_PLAN_FEATURE_KEYS as readonly string[]).includes(key);
}

export interface PlanFeatureValue {
  enabled: boolean;
  limit: number | null; // null = fara limita
}

export type PlanFeaturesDto = Record<PlanFeatureKey, PlanFeatureValue>;

// Rand lipsa = functie dezactivata (un plan nou nu primeste nimic implicit).
export const PLAN_FEATURE_DEFAULTS: Readonly<PlanFeaturesDto> = Object.freeze({
  MARKETPLACE_ACCESS: Object.freeze({ enabled: false, limit: null }),
  QUOTING_TOOL: Object.freeze({ enabled: false, limit: null }),
  AI_SKETCH_READS: Object.freeze({ enabled: false, limit: 0 }),
  AI_3D_CHAT: Object.freeze({ enabled: false, limit: 0 }),
  PORTFOLIO_INSPIRATION: Object.freeze({ enabled: false, limit: null }),
  BRANDED_REQUEST_FORM: Object.freeze({ enabled: false, limit: null }),
});

// Codul planului (identitatea lui): majuscule, cifre, underscore; 2..32 caractere.
export const PLAN_CODE_RE = /^[A-Z][A-Z0-9_]{1,31}$/;
export type PlanCode = string;

export function isPlanFeatureKey(key: string): key is PlanFeatureKey {
  return (PLAN_FEATURE_KEYS as readonly string[]).includes(key);
}

// Randurile subscription_plan_features → map complet pe registru. Cheile necunoscute se ignora.
export function resolvePlanFeatures(
  rows: readonly { featureKey: string; enabled: boolean; limitValue: number | null }[],
): PlanFeaturesDto {
  const out = {} as PlanFeaturesDto;
  for (const key of PLAN_FEATURE_KEYS) out[key] = { ...PLAN_FEATURE_DEFAULTS[key] };
  for (const row of rows) {
    if (!isPlanFeatureKey(row.featureKey)) continue;
    // o cheie contorizata fara limita salvata se inchide (limita 0), nu devine nelimitata
    const limit = row.limitValue ?? (isMeteredPlanFeature(row.featureKey) ? 0 : null);
    out[row.featureKey] = { enabled: row.enabled, limit };
  }
  return out;
}

// PL-1: o functie e „folosibila” in plan cand e pornita; la cheile contorizate si cu limita > 0.
export function planFeatureUsable(features: Partial<PlanFeaturesDto> | null | undefined, key: PlanFeatureKey): boolean {
  const f = features?.[key];
  if (!f?.enabled) return false;
  return isMeteredPlanFeature(key) ? (f.limit ?? 0) > 0 : true;
}

// PL-1 (D-OR-24, D-OR-30): ce plan deblocheaza o cheie = cel mai ieftin plan activ si cumparabil (pret > 0; planul de
// 0 lei nu se cumpara online) care o are folosibila. La pret egal decide codul (ordinea nu depinde de baza). Fara un
// astfel de plan → null (apelantul arata textul general „Vezi planurile”).
export function cheapestPlanWithFeature<
  P extends { priceRon: number; isActive?: boolean; code?: string | null; tier?: string | null; features: Partial<PlanFeaturesDto> },
>(plans: readonly P[] | null | undefined, key: PlanFeatureKey): P | null {
  let best: P | null = null;
  const codeOf = (p: P) => p.code ?? p.tier ?? '';
  for (const p of plans ?? []) {
    if (p.isActive === false || !(p.priceRon > 0) || !planFeatureUsable(p.features, key)) continue;
    if (!best || p.priceRon < best.priceRon || (p.priceRon === best.priceRon && codeOf(p) < codeOf(best))) best = p;
  }
  return best;
}
