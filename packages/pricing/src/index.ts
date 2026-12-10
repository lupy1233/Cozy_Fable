/* Fatada motorului de pret (OR-1, docs/19 §10.2).
   API in engleza peste copia din ./legacy (motorul aplicatiei vechi, commitul dff43fe), care ramane oracolul
   neschimbat: reparatiile se fac aici, nu in copie. Formele de date (corp, camera, catalog) raman cele vechi,
   cu nume romanesti; formele noi vin in OR-2. */
import * as motor from './legacy/motor.js';
import * as tipuri from './legacy/tipuri-corpuri.js';
import * as debitare from './legacy/debitare.js';
import * as nestingLegacy from './legacy/nesting.js';
import * as specLegacy from './legacy/spec.js';
import * as rapid from './legacy/rapid.js';

/* ---------- tipuri ---------- */

/** Data calendaristica `YYYY-MM-DD`. */
export type IsoDate = string;

export interface CatalogItem {
  id: string;
  nume?: string;
  activ?: boolean;
  moneda?: 'RON' | 'EUR';
  actualizat?: string;
  [key: string]: unknown;
}

export interface Catalog {
  pal: CatalogItem[];
  pfl?: CatalogItem[];
  cant?: CatalogItem[];
  feronerie?: CatalogItem[];
  consumabile?: CatalogItem[];
  mdf?: CatalogItem[];
  blaturi?: CatalogItem[];
  setari: Record<string, unknown>;
  [key: string]: unknown;
}

export interface CabinetOptions {
  deschidere?: string;
  tipSertar?: string;
  soclu?: string;
  imbinare?: string;
  [key: string]: unknown;
}

export interface Cabinet {
  id: string;
  tip: string;
  cameraId?: string;
  latime: number;
  inaltime: number;
  adancime: number;
  latime2?: number;
  polite?: number;
  usi?: number;
  sertare?: number;
  bara?: boolean;
  inaltimeUsi?: number;
  cantitate?: number;
  optiuni?: CabinetOptions;
  palId?: string;
  palFrontId?: string;
  blatId?: string;
  [key: string]: unknown;
}

export interface Room {
  id: string;
  tip: string;
  nume?: string;
  optiuni?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface OfferAdjustments {
  discountTip?: string;
  discountVal?: number | string;
  montajActiv?: boolean;
  montajProcent?: number;
  transport?: number;
  [key: string]: unknown;
}

export interface Offer {
  camere: Room[];
  corpuri: Cabinet[];
  extra?: unknown[];
  ajustari?: OfferAdjustments;
}

/** Optiunile oricarui calcul. `today` e obligatoriu: motorul nu citeste ceasul. */
export interface PricingOptions {
  today: IsoDate;
  /** tipul camerei, pentru regulile care depind de ea (plinta) */
  roomType?: string;
  /** placile pe material din nestingul listei de debitare (taxarea pe placi intregi) */
  nestedSheets?: Record<string, { nrPlaci: number }>;
}

export type CabinetResult = ReturnType<typeof motor.calculeazaCorp>;
export type RoomResult = ReturnType<typeof motor.calculeazaCamera>;
export type OfferTotals = ReturnType<typeof motor.totaluriOferta>;
export type CutList = ReturnType<typeof debitare.listaDebitare>;
export type NestingInput = Parameters<typeof nestingLegacy.nesting>[0];
export type NestingResult = ReturnType<typeof nestingLegacy.nesting>;
export type SpecConversion = ReturnType<typeof specLegacy.specToOferta>;
export type PerMeterEstimate = ReturnType<typeof rapid.estimarePeMetru>;
export type CabinetFactory = (type: string) => Cabinet;

/* ---------- erori ---------- */

export type PricingErrorCode = 'TODAY_REQUIRED' | 'NEGATIVE_DISCOUNT' | 'INVALID_DISCOUNT';

export class PricingInputError extends Error {
  readonly code: PricingErrorCode;

  constructor(code: PricingErrorCode, message: string) {
    super(message);
    this.name = 'PricingInputError';
    this.code = code;
  }
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function legacyOptions(options: PricingOptions): Record<string, unknown> {
  if (!options || typeof options.today !== 'string' || !ISO_DATE.test(options.today)) {
    throw new PricingInputError('TODAY_REQUIRED', 'options.today (YYYY-MM-DD) is required: the engine never reads the clock.');
  }
  const out: Record<string, unknown> = { azi: options.today };
  if (options.roomType) out.tipCamera = options.roomType;
  if (options.nestedSheets) out.placiNesting = options.nestedSheets;
  return out;
}

/** Refuza ce motorul vechi accepta gresit: un discount negativ marea pretul, desi avertizarea spunea „se ignora”. */
export function validateOffer(offer: Offer): void {
  const value = offer?.ajustari?.discountVal;
  if (value === undefined || value === null || value === '') return;
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) throw new PricingInputError('INVALID_DISCOUNT', 'ajustari.discountVal must be a number.');
  if (n < 0) throw new PricingInputError('NEGATIVE_DISCOUNT', 'ajustari.discountVal cannot be negative.');
}

/* ---------- calcul ---------- */

export function priceCabinet(cabinet: Cabinet, catalog: Catalog, options: PricingOptions): CabinetResult {
  return motor.calculeazaCorp(cabinet, catalog, legacyOptions(options));
}

export function priceRoom(room: Room, cabinets: Cabinet[], catalog: Catalog, options: PricingOptions): RoomResult {
  return motor.calculeazaCamera(room, cabinets, catalog, legacyOptions(options));
}

export function priceOffer(offer: Offer, catalog: Catalog, options: PricingOptions): OfferTotals {
  validateOffer(offer);
  return motor.totaluriOferta(offer, catalog, legacyOptions(options));
}

export function cutList(offer: Offer, catalog: Catalog, options: PricingOptions): CutList {
  return debitare.listaDebitare(offer, catalog, legacyOptions(options));
}

export function nest(input: NestingInput): NestingResult {
  return nestingLegacy.nesting(input);
}

export function parseSeries(text: string, limits?: { minim?: number; maxim?: number; maxBucati?: number }): ReturnType<typeof rapid.parseazaSerie> {
  return rapid.parseazaSerie(text, limits);
}

export function estimatePerMeter(
  roomType: string,
  meters: number,
  catalog: Catalog,
  factory: CabinetFactory,
  options: PricingOptions,
): PerMeterEstimate {
  return rapid.estimarePeMetru(roomType, meters, catalog, factory, legacyOptions(options));
}

export function specToOffer(furnitureSpec: unknown, catalog: Catalog): SpecConversion {
  return specLegacy.specToOferta(furnitureSpec, catalog);
}

/* ---------- registre ---------- */

export const CABINET_TYPES = tipuri.TIPURI_CORPURI;
export const ROOM_TYPES = tipuri.CAMERE_TIPURI;
export const DEFAULT_CABINET_OPTIONS = tipuri.OPTIUNI_IMPLICITE;
export const FURNITURE_SPEC_SCHEMA = specLegacy.SPEC_SCHEMA;
export const FURNITURE_SPEC_VERSION = specLegacy.SPEC_VERSIUNE;
