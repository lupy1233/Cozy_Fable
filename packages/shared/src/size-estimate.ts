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
