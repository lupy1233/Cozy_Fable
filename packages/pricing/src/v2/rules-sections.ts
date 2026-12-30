/* Regulile firmei pe sectiuni (docs/19 §3.7, §9.11): asa se pastreaza in company_pricing_rules.
   - simple / advanced / labour: impart cheile lui PricingRules (fiecare cheie intr-o singura sectiune);
   - installationTransport: implicitele unei oferte noi (montaj, transport); motorul le primeste prin ajustarile ofertei;
   - document: numerotarea si textele documentelor din afara platformei; motorul nu le citeste.
   Cursul EUR NU e regula de firma: vine din platforma si se ingheata in versiune (`PlatformRates`).
   Tariful se pastreaza brut (`labourRateValue` + moneda); conversia in lei se face la calcul.

   Invarianta (testata pe toate variantele setului de aur):
     rulesFromSections(sectionsFromLegacySettings(setari), ratesFromLegacySettings(setari)) = rulesFromLegacySettings(setari) */
import { NEW_FIRM_DEFAULTS, newFirmRules, rulesFromLegacySettings } from './catalog-v1';
import type { InstallConfig } from './labour';
import { FURNITURE_TYPE_DEFS } from './furniture-types';
import type { PricingRules } from './types';
import type { ProductionRulesInput } from '../production/rules';

export const SIMPLE_RULE_KEYS = ['markup', 'labourRateCurrency', 'roundingStep', 'vatRate', 'installPercentDefault'] as const;
export const ADVANCED_RULE_KEYS = [
  'sheetThicknessMm', 'frontGapMm', 'stackedGapMm', 'hingesByHeight', 'drawerBoxHeightMm', 'drawerDepthClearanceMm',
  'ballSlideLengths', 'boxSystemLengths', 'corniceBandMm', 'slidingMedianReductionMm', 'compartmentMaxMm', 'worktopRails',
  'worktopWholeSheet', 'plinthHeightKitchenMm', 'plinthHeightMm', 'plinthOtherRooms', 'joinery', 'drawerHeightUnderDoorsMm',
  'endPanelExtraMm', 'fillerMaxMm', 'wasteSheet', 'wasteEdge', 'glassPriceSet', 'glassPriceFallback', 'stalePriceDays',
  'baseHours', 'baseHoursFallback', 'hourIncrements', 'sheetPricing', 'targetRatioPal', 'targetRatioMdf',
  'workshopHoursPerDay', 'minWorkDays', 'supplyDays', 'holidays', 'defaultSheetLengthMm', 'nestingMarginMm', 'kerfMm', 'minOffcutMm'
] as const;
export const LABOUR_RULE_KEYS = ['labourMode', 'opMinutes', 'activityRates', 'purchasedServices', 'labourB', 'labourPricedBy', 'team'] as const;

type SimpleKey = (typeof SIMPLE_RULE_KEYS)[number];
type AdvancedKey = (typeof ADVANCED_RULE_KEYS)[number];
type LabourKey = (typeof LABOUR_RULE_KEYS)[number];

/* „Preturi si procente”: tariful brut (null = nesetat / invalid; motorul avertizeaza si calculeaza cu 0) */
export type SimpleRules = Partial<Pick<PricingRules, SimpleKey>> & {
  labourRateValue?: number | null;
  /* OR-4 2c: discountul propus unui proiect nou (procent 0..100 sau lei); motorul nu-l citeste, ajunge in ajustarile ciornei */
  defaultDiscount?: { tip: 'procent' | 'valoare'; value: number } | null;
};
export type AdvancedRules = Partial<Pick<PricingRules, AdvancedKey>>;
export type LabourRules = Partial<Pick<PricingRules, LabourKey>>;

export interface InstallationTransportRules {
  /* metoda de montaj propusa unei oferte noi; null = montajul procentual vechi (installPercentDefault) */
  install?: InstallConfig | null;
  transport?: number;          // lei, suma fixa
  transportPerKm?: number;     // lei / km
}

export interface DocumentRules {
  numberPrefix?: string;       // implicit „OF-”
  validityDays?: number | null;
  advancePercent?: number | null;   // fractie (0,5 = 50 %)
  terms?: string | null;
  /* antetul documentelor pentru clientii din afara platformei (doar acolo) */
  header?: { slogan?: string | null; phone?: string | null; email?: string | null; address?: string | null } | null;
}

export interface RuleSections {
  simple: SimpleRules;
  advanced: AdvancedRules;
  labour: LabourRules;
  installationTransport: InstallationTransportRules;
  document: DocumentRules;
  /* raspunsurile firmei (docs/23 §11): cheia scrisa = raspuns dat. Pretul le citeste doar prin constructionOfSections: grupa
     `construction` si cele cateva raspunsuri despre gaurire de care tine o placa sau o piesa cumparata */
  production: ProductionRulesInput;
}

/* cursul platformei (exchange-rate / system_settings.eur_ron_rate), inghetat in versiune */
export interface PlatformRates { eurRate: number; eurRateUpdatedAt: string | null }

export const RULES_SCHEMA_VERSION = 1;
export const DEFAULT_NUMBER_PREFIX = 'OF-';

const num = (v: unknown, implicit = NaN): number => {
  const n = v === null || v === undefined || v === '' ? NaN : Number(v);
  return Number.isFinite(n) ? n : implicit;
};
const pick = <K extends keyof PricingRules>(r: PricingRules, keys: readonly K[]) =>
  Object.fromEntries(keys.map(k => [k, structuredClone(r[k])])) as Pick<PricingRules, K>;

/* cheile vechi care nu se migreaza (raportate de scriptul de migrare, nu pierdute tacut) */
export const DEAD_LEGACY_SETTING_KEYS = ['lungimeBlatImplicita', 'firma.valabilitate'] as const;

/* setarile aplicatiei vechi → sectiuni (pentru migrare). Procentele scrise ca numere intregi devin fractii. */
export function sectionsFromLegacySettings(setari: Record<string, unknown> = {}): RuleSections {
  const r = rulesFromLegacySettings(setari);
  const t = num(setari.manoperaOra);
  const avans = num(setari.avansProcent);
  const valab = num(setari.zileValabilitate);
  return {
    simple: { ...pick(r, SIMPLE_RULE_KEYS), labourRateValue: t >= 0 ? t : null },
    advanced: pick(r, ADVANCED_RULE_KEYS),
    labour: pick(r, LABOUR_RULE_KEYS),
    installationTransport: { install: null, transport: 0, transportPerKm: 0 },
    document: {
      numberPrefix: DEFAULT_NUMBER_PREFIX,
      validityDays: Number.isFinite(valab) ? valab : null,
      advancePercent: Number.isFinite(avans) ? avans / 100 : null,
      terms: null,
      header: null
    },
    production: {}
  };
}

/* cursul din setarile vechi (doar pentru migrare: versiunea migrata ingheata cursul exportului, nu cel de azi) */
export function ratesFromLegacySettings(setari: Record<string, unknown> = {}): PlatformRates {
  return { eurRate: num(setari.cursEur, 0), eurRateUpdatedAt: typeof setari.cursActualizat === 'string' ? setari.cursActualizat : null };
}

/* sectiunile unei firme noi (D-OR-6, D-OR-10): regulile implicite, cu echipa 2 × 8 h si avertizarea de pret la 90 de zile */
export function newFirmSections(): RuleSections {
  const r = newFirmRules();
  return {
    simple: { ...pick(r, SIMPLE_RULE_KEYS), labourRateValue: null },
    advanced: pick(r, ADVANCED_RULE_KEYS),
    labour: pick(r, LABOUR_RULE_KEYS),
    installationTransport: { install: null, transport: 0, transportPerKm: 0 },
    document: { numberPrefix: DEFAULT_NUMBER_PREFIX, validityDays: null, advancePercent: null, terms: null, header: null },
    production: {}
  };
}

/* sectiuni (eventual partiale) + cursul platformei → regulile motorului.
   Baza = regulile unei firme noi; o cheie prezenta in sectiune (si cu null) bate baza. */
export function rulesFromSections(sections: Partial<RuleSections>, rates: PlatformRates): PricingRules {
  const out: PricingRules = newFirmRules();
  const o = out as unknown as Record<string, unknown>;
  const aplica = (sec: Record<string, unknown> | undefined, keys: readonly string[]) => {
    if (!sec) return;
    for (const k of keys) if (Object.prototype.hasOwnProperty.call(sec, k)) o[k] = structuredClone(sec[k]);
  };
  aplica(sections.simple as Record<string, unknown>, SIMPLE_RULE_KEYS);
  aplica(sections.advanced as Record<string, unknown>, ADVANCED_RULE_KEYS);
  aplica(sections.labour as Record<string, unknown>, LABOUR_RULE_KEYS);
  /* OR-P: regulile salvate inainte de piesele fara corp nu au orele de baza ale tipurilor noi (cheia se inlocuieste
     intreaga): doar tipurile noi primesc orele implicite; orele tipurilor de azi raman cele salvate */
  if (out.baseHours && typeof out.baseHours === 'object') {
    for (const [id, d] of Object.entries(FURNITURE_TYPE_DEFS)) if (!Object.prototype.hasOwnProperty.call(out.baseHours, id)) out.baseHours[id] = d.oreBaza;
  }
  /* aceleasi limite ca adaptorul setarilor vechi (rulesFromLegacySettings): 0 ore pe zi → zile de lucru infinite,
     un sertar sub usi de 0 mm → sertare fara inaltime */
  out.workshopHoursPerDay = Math.max(1, num(out.workshopHoursPerDay, 16));
  out.drawerHeightUnderDoorsMm = Math.max(60, num(out.drawerHeightUnderDoorsMm, 180));
  const eur = num(rates.eurRate, 0);
  const t = num(sections.simple?.labourRateValue);
  out.labourRateGiven = t >= 0;
  out.labourRate = t >= 0 ? (out.labourRateCurrency === 'EUR' ? (eur > 0 ? t * eur : NaN) : t) : NaN;
  out.eurRate = eur;
  out.eurRateUpdatedAt = rates.eurRateUpdatedAt ?? null;
  return out;
}

/* echipa implicita a firmelor noi, reexportata pentru ecranele de reguli */
export const NEW_FIRM_TEAM = NEW_FIRM_DEFAULTS.team;
