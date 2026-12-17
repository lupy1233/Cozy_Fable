/* OR-8a (docs/20 §OR-8; D-OR-20, D-OR-21, D-OR-33) — estimarea marimii proiectului: tipurile comune backend / frontend.
   „Volum estimat” = fara lei (corpuri, metri liniari, fronturi, orele de referinta, acoperirea); „Estimare cu preturile tale”
   = intervalul in lei al firmei care a preluat cererea. Doar tipuri de camera si coduri: niciun text al clientului. */

/** Cum a intrat o camera in propunere */
export const ESTIMATE_ROOM_METHODS = ['piece3d', 'kitchen3d', 'kitchenAnswers', 'widths'] as const;
export type EstimateRoomMethod = (typeof ESTIMATE_ROOM_METHODS)[number];

/** De ce o camera a ramas in afara calculului (niciodata 3 m sau bucatarie din oficiu) */
export const ESTIMATE_EXCLUSION_REASONS = [
  'DESIGN_HELP', // clientul a cerut ajutor la proiectare
  'NO_ANSWERS', // cerere veche, fara raspunsuri
  'UNKNOWN_FLOW', // versiune de formular necunoscuta
  'NO_MEASURES', // fara latimi (inclusiv proiect propriu doar cu lungimea aproximativa)
  'FREE_FORM', // formularul liber „Alta piesa”
  'INVALID', // datele piesei / ale planului nu se pot citi
  'TOO_COMPLEX', // piesa are prea multe compartimente pentru un corp
] as const;
export type EstimateExclusionReason = (typeof ESTIMATE_EXCLUSION_REASONS)[number];

/** Semnele propunerii (presupunerile aratate in „Pe ce se bazeaza”) */
export const ESTIMATE_FLAGS = [
  'NEAR_TYPE', // camara / spalatoria / balconul → camera cea mai apropiata; piesa → tipul cel mai apropiat
  'CORNER_DEDUCTED', // la L / U suprapunerea coltului s-a scazut o singura data
  'NO_WALL_CABINETS', // „Fara corpuri suspendate”: fara rand de sus
  'APPLIANCE_SKIPPED', // un electrocasnic nu a incaput sau nu are corp (frigider independent / nehotarat)
  'TALL_FROM_CEILING', // inaltimea coloanelor din inaltimea tavanului
  'DEFAULT_CEILING', // tavanul lipsa: inaltimea tipica
  'SPLIT_900', // latimile impartite in module de cel mult 900 mm
  'PRODUCT_TO_COMPLETE', // piesa cumparata (canapea, fotoliu…): fara pret pana la alegerea produsului
  'ISLAND', // insula: un rand de jos pe lungimea ei
] as const;
export type EstimateFlag = (typeof ESTIMATE_FLAGS)[number];

export const ESTIMATE_STATUSES = ['OK', 'PARTIAL', 'FAILED'] as const;
export type EstimateStatus = (typeof ESTIMATE_STATUSES)[number];

export interface EstimateRoomCoverageDto {
  roomId: string;
  roomType: string;
  covered: boolean;
  method: EstimateRoomMethod | null;
  reason: EstimateExclusionReason | null;
  cabinets: number;
  flags: EstimateFlag[];
}

/** Volumul estimat al unei cereri (fara lei, fara firma) */
export interface EstimateVolumeDto {
  mappingVersion: string;
  requestVersion: number | null;
  status: EstimateStatus;
  cabinets: number;
  /** metri liniari de mobilier, pe randuri */
  linearM: { lower: number; upper: number; tall: number };
  fronts: number;
  /** orele de referinta (catalogul sintetic al platformei); null = necalculate (esec al motorului) */
  referenceHours: number | null;
  rooms: EstimateRoomCoverageDto[];
  flags: EstimateFlag[];
}

export const ESTIMATE_CONFIDENCES = ['HIGH', 'MEDIUM', 'LOW'] as const;
export type EstimateConfidence = (typeof ESTIMATE_CONFIDENCES)[number];
/** cat se largeste intervalul dupa incredere (fractiune din fiecare capat) */
export const ESTIMATE_WIDEN: Readonly<Record<EstimateConfidence, number>> = { HIGH: 0, MEDIUM: 0.1, LOW: 0.25 };
/** capetele intervalului se rotunjesc la atatia lei (jos in jos, sus in sus) */
export const ESTIMATE_ROUND_LEI = 500;

export interface LeiRange {
  low: number;
  high: number;
}

/** GET /quoting/claims/:claimSlotId/estimate — „Estimare cu preturile tale” */
export interface ClaimEstimateDto {
  claimSlotId: string;
  requestVersion: number | null;
  mappingVersion: string;
  engineVersion: string;
  volume: EstimateVolumeDto;
  confidence: EstimateConfidence;
  /** preturi de vanzare (ca totalul din spatiul de lucru); null = nimic de calculat (nicio camera acoperita) */
  sale: { net: LeiRange; final: LeiRange } | null;
  /** true = motorul a respins propunerea pe catalogul firmei (de ex. fara placa activa): intervalul lipseste, volumul ramane */
  rangeUnavailable: boolean;
  /** corpuri cu pret de completat (produse cumparate) — nu intra in interval */
  toComplete: number;
  /** categoriile de front folosite la capete ('SHEET' / 'MDF_FINISHED') */
  frontGroups: string[];
  /** doar pentru cine vede costurile (QUOTING_COSTS_VIEW): costul de productie si manopera la capete, plus orele de productie
   *  cu regulile firmei (rotunjite la o zecimala) — orele firmei tin de structura ei de cost, ca la import (D-OR-26) */
  costs?: { low: { cost: number; labour: number }; high: { cost: number; labour: number }; hours: number };
}

/** Un rand din raportul din Admin: scorul de azi langa volum */
export interface EstimateReportRowDto {
  requestId: string;
  publishedAt: string;
  roomTypes: string[];
  score: { size: 'SMALL' | 'MEDIUM' | 'LARGE'; creditCost: number; baseScore: number } | null;
  volume: EstimateVolumeDto | null;
}

export interface EstimateReportSizeSummaryDto {
  size: 'SMALL' | 'MEDIUM' | 'LARGE';
  count: number;
  medianCabinets: number | null;
  medianLinearM: number | null;
  medianHours: number | null;
}

/** GET /admin/sizing/estimate-report */
export interface EstimateReportDto {
  mappingVersion: string;
  sampleSize: number;
  /** cereri pentru care volumul nu s-a putut calcula acum (piscina ocupata); apar cu volume = null */
  pending: number;
  rows: EstimateReportRowDto[];
  bySize: EstimateReportSizeSummaryDto[];
}

/* ------------------------------------------------------------------ OR-8b: estimarea inlocuieste punctajul (D-OR-20) ------------------------------------------------------------------
   Comutatorul din Admin (system_settings.sizing_source): SCORE (implicit) = scorul de azi, neschimbat; ESTIMATE = cu raspunsul PO
   din 2026-12-14: marimea S/M/L (si deci zilele de raspuns) vine din ORELE estimate (timpul de lucru, la fel indiferent de material),
   iar creditele vin din VALOAREA estimata a cererii (1 credit ≈ credit_value_ron lei, aceeasi valoare ca azi), decuplate de marime.
   Valoarea = preturile de lista ale catalogului comun + regulile unei firme noi (aceeasi baza ca intervalul clientului), cu TVA,
   media dintre frontul cel mai ieftin si cel mai scump din categoria ceruta, fara largire si fara rotunjirea intervalului.
   Valorile se ingheata la publicare / editare pe cerere (project_size, credit_cost, sla_working_days), ca azi. Totul sau nimic:
   orele sau valoarea lipsa (volum PARTIAL / FAILED, catalogul comun fara preturi, produse fara pret) → scorul de azi pentru
   cererea aceea (sizing_source = SCORE pe cerere). */
export const SIZING_SOURCES = ['SCORE', 'ESTIMATE'] as const;
export type SizingSource = (typeof SIZING_SOURCES)[number];

export const ESTIMATE_SIZING_SETTING_KEYS = {
  source: 'sizing_source',
  mediumMinHours: 'estimate_size_medium_min_hours',
  largeMinHours: 'estimate_size_large_min_hours',
  slaDaysSmall: 'estimate_sla_days_small',
  slaDaysMedium: 'estimate_sla_days_medium',
  slaDaysLarge: 'estimate_sla_days_large',
} as const;

/** intervalul orientativ pentru client (D-OR-21): comutatorul lui, separat, oprit implicit */
export const CLIENT_PRICE_RANGE_SETTING_KEY = 'client_price_range_enabled';

export const ESTIMATE_SIZING_LIMITS = { hoursMax: 10_000, slaDaysMin: 1, slaDaysMax: 30 } as const;

/** pragurile estimarii; null = nesetat (comutatorul nu poate fi pornit si, pornit, cade pe scor) */
export interface EstimateSizingRules {
  source: SizingSource;
  mediumMinHours: number | null;
  largeMinHours: number | null;
  slaDays: { SMALL: number | null; MEDIUM: number | null; LARGE: number | null };
}

function parseDecimalInRange(value: string | undefined, lo: number, hi: number): number | null {
  if (value === undefined || !/^\d+(\.\d+)?$/.test(value.trim())) return null;
  const n = Number(value.trim());
  return Number.isFinite(n) && n >= lo && n <= hi ? n : null;
}
function parseDays(value: string | undefined): number | null {
  if (value === undefined || !/^\d+$/.test(value.trim())) return null;
  const n = Number(value.trim());
  return n >= ESTIMATE_SIZING_LIMITS.slaDaysMin && n <= ESTIMATE_SIZING_LIMITS.slaDaysMax ? n : null;
}

/** raw = cheie -> valoare din system_settings; cheie lipsa / invalida = nesetat (sursa: SCORE) */
export function resolveEstimateSizingRules(raw: Partial<Record<string, string | undefined>>): EstimateSizingRules {
  const k = ESTIMATE_SIZING_SETTING_KEYS;
  return {
    source: raw[k.source]?.trim() === 'ESTIMATE' ? 'ESTIMATE' : 'SCORE',
    mediumMinHours: parseDecimalInRange(raw[k.mediumMinHours], 0, ESTIMATE_SIZING_LIMITS.hoursMax),
    largeMinHours: parseDecimalInRange(raw[k.largeMinHours], 0, ESTIMATE_SIZING_LIMITS.hoursMax),
    slaDays: { SMALL: parseDays(raw[k.slaDaysSmall]), MEDIUM: parseDays(raw[k.slaDaysMedium]), LARGE: parseDays(raw[k.slaDaysLarge]) },
  };
}

/** pragurile sunt complete si coerente: M < L (strict), zilele toate setate */
export function estimateSizingReady(r: EstimateSizingRules): boolean {
  return (
    r.mediumMinHours !== null &&
    r.largeMinHours !== null &&
    r.mediumMinHours > 0 &&
    r.largeMinHours > r.mediumMinHours &&
    r.slaDays.SMALL !== null &&
    r.slaDays.MEDIUM !== null &&
    r.slaDays.LARGE !== null
  );
}

export interface EstimateSizingResult {
  size: 'SMALL' | 'MEDIUM' | 'LARGE';
  creditCost: number;
  slaWorkingDays: number;
}

/** marimea din ore (doar pragurile); null = orele nu sunt folosibile */
export function sizeFromHours(volume: Pick<EstimateVolumeDto, 'status' | 'referenceHours'>, rules: EstimateSizingRules): 'SMALL' | 'MEDIUM' | 'LARGE' | null {
  if (!estimateSizingReady(rules)) return null;
  if (volume.status !== 'OK' || volume.referenceHours === null || !Number.isFinite(volume.referenceHours) || volume.referenceHours <= 0) return null;
  const h = volume.referenceHours;
  return h >= rules.largeMinHours! ? 'LARGE' : h >= rules.mediumMinHours! ? 'MEDIUM' : 'SMALL';
}

/** creditele din valoarea estimata (lei cu TVA): in sus la credit_value_ron, intre claim_cost_min si claim_cost_max (ca azi) */
export function creditsFromValue(valueLei: number, cost: { creditValueRon: number; min: number; max: number | null }): number | null {
  if (!Number.isFinite(valueLei) || valueLei <= 0 || !(cost.creditValueRon > 0)) return null;
  // rotunjirea la 1e-6 evita ceil(12.000000001) = 13 din impartirile cu zecimale
  const raw = Math.ceil(Math.round((valueLei / cost.creditValueRon) * 1e6) / 1e6);
  const floored = Math.max(cost.min, raw);
  return cost.max === null ? floored : Math.min(floored, cost.max);
}

/** volumul (ore) + valoarea (lei) → marimea, creditele si zilele de raspuns. null (totul sau nimic) = orele sau valoarea
 *  lipsesc, ori pragurile nu sunt complete → scorul de azi. */
export function sizingFromEstimate(
  volume: Pick<EstimateVolumeDto, 'status' | 'referenceHours'>,
  valueLei: number | null,
  rules: EstimateSizingRules,
  cost: { creditValueRon: number; min: number; max: number | null },
): EstimateSizingResult | null {
  const size = sizeFromHours(volume, rules);
  if (!size || valueLei === null) return null;
  const creditCost = creditsFromValue(valueLei, cost);
  if (creditCost === null) return null;
  return { size, creditCost, slaWorkingDays: rules.slaDays[size]! };
}

/** volumul aratat firmelor inainte de preluare („Cereri disponibile”, detaliul cererii, „Preluari”): fara lei */
export interface EstimateVolumeSummaryDto {
  status: EstimateStatus;
  cabinets: number;
  /** metrii liniari de mobilier (jos + sus + coloane) */
  linearM: number;
  fronts: number;
}

/** GET /requests/:id/price-range — intervalul orientativ pentru client (D-OR-21), cu TVA, din catalogul comun */
export interface ClientPriceRangeDto {
  /** null = nu se arata nimic (comutatorul oprit, catalogul comun fara preturile necesare, nicio camera acoperita) */
  range: LeiRange | null;
  /** camerele lasate deoparte (de ex. cu ajutor la proiectare): intervalul nu le cuprinde */
  partial: boolean;
}
/** intervalul clientului: largit cu atat in plus fata de increderea estimarii si rotunjit la atatia lei */
export const CLIENT_RANGE_EXTRA_WIDEN = 0.15;
export const CLIENT_RANGE_ROUND_LEI = 1000;
