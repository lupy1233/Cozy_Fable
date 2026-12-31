import { z } from 'zod';
import { CURRENCIES, QUOTE_DELIVERY_TERM_UNITS, QUOTE_VAT_MODES, type QuoteDeliveryTermUnit, type QuoteVatMode } from './enums';
import { MAX_ATTACHMENTS_PER_QUOTE, MAX_DELIVERY_TERM_VALUE, MAX_DESIGN_INCLUDES_LENGTH, MAX_WARRANTY_MONTHS } from './quote.schemas';

/* OR-6 — trimiterea unei versiuni inghetate ca oferta pe cererea clientului (docs/19 §7, docs/20 §OR-6).
   Unealta nu ocoleste regulile ofertelor: calea vine din starea ofertei (create / revise / reoffer / extra), iar trimiterea
   cheama metodele QuotesService. Pretul nu se scrie de mana: vine din versiune, in regimul de TVA si moneda alese. */

export const QUOTING_SEND_PATHS = ['create', 'revise', 'reoffer', 'extra'] as const;
export type QuotingSendPath = (typeof QUOTING_SEND_PATHS)[number];

/** De ce nu se poate trimite acum (motivul pe ecran). */
export const QUOTING_SEND_BLOCK_REASONS = [
  'NO_CLAIM', // proiectul nu e legat de o cerere preluata
  'CLAIM_CLOSED', // locul de preluare nu mai e activ (expirat, retras, pierdut)
  'REQUEST_CLOSED', // cererea nu mai primeste oferte
  'MANAGED_EMPLOYEE', // EMPLOYEE_MANAGED nu trimite oferte
  'FIELDS_NOT_EDITABLE', // rolul nu poate completa pretul / descrierea (permisiunile pe campuri)
  'READ_ONLY_SUBSCRIPTION', // abonament expirat: doar citire (D-OR-12 / D-OR-27)
  'READ_ONLY_PLAN', // plan fara unealta: doar citire (D-OR-16)
  'PROJECT_ARCHIVED',
  'VERSION_ALREADY_SENT', // versiunea a plecat deja; pentru alta varianta se ingheata alta versiune
  'PRICE_TO_COMPLETE', // produse fara pret (OR-P)
  'NOTHING_TO_SEND', // versiune fara total
  'WAITING_FOR_CLIENT', // oferta trimisa, fara cerere de modificare, sub 3 versiuni
  'QUOTE_CLOSED', // oferta acceptata / refuzata / retrasa
] as const;
export type QuotingSendBlockReason = (typeof QUOTING_SEND_BLOCK_REASONS)[number];

/** De ce lipseste impartirea pe camere (roomPrices). */
export const QUOTING_ROOM_SPLIT_REASONS = ['UNLINKED_CABINETS', 'ROOM_WITHOUT_PRICE', 'NO_REQUEST_ROOMS'] as const;
export type QuotingRoomSplitReason = (typeof QUOTING_ROOM_SPLIT_REASONS)[number];

/** De ce un regim de TVA nu e permis. */
export const QUOTING_VAT_BLOCK_REASONS = ['NOT_VAT_PAYER', 'VAT_PAYER', 'RATE_DIFFERS'] as const;
export type QuotingVatBlockReason = (typeof QUOTING_VAT_BLOCK_REASONS)[number];

/** Sursele imaginilor (D-OR-9): desenele 2D (OR-6) si cadrele 3D (OR-7a: vederea axonometrica a camerei, randata pe server). */
export const QUOTING_SEND_IMAGE_KINDS = ['front_2d', 'view_3d'] as const;
export type QuotingSendImageKind = (typeof QUOTING_SEND_IMAGE_KINDS)[number];

/** PDF-ul „Detaliu oferta” ocupa un loc; restul pana la 5 sunt imagini. */
export const MAX_QUOTING_SEND_IMAGES = MAX_ATTACHMENTS_PER_QUOTE - 1;
export const MAX_QUOTING_SEND_DESCRIPTION = 5000;

export interface QuotingSendImageOption {
  /** id stabil in versiune: `<kind>:<cheie>` */
  id: string;
  kind: QuotingSendImageKind;
  label: string;
  /** previzualizarea (SVG generat de server, fara text al utilizatorului neescapat); null cand sursa n-are previzualizare */
  previewSvg: string | null;
}

export interface QuotingSendRoomShare {
  requestRoomId: string;
  /** tipul camerei din cerere (RoomType), tradus pe ecran */
  roomType: string;
  price: number;
}

export interface QuotingSendPriceOption {
  vatMode: QuoteVatMode;
  allowed: boolean;
  reason: QuotingVatBlockReason | null;
  /** pretul in RON si in EUR (cursul inghetat in versiune) */
  priceRon: number;
  priceEur: number;
}

export interface QuotingSendOptionsDto {
  projectId: string;
  versionNo: number;
  path: QuotingSendPath | null;
  reason: QuotingSendBlockReason | null;
  /** oferta existenta pe locul de preluare (null la create) */
  quote: { id: string; status: string; versionsUsed: number; versionsLimit: number } | null;
  /** cererea de modificare la care raspunde varianta (doar la revise) */
  changeRequest: { id: string; text: string } | null;
  prices: QuotingSendPriceOption[];
  vat: { isVatPayer: boolean; rulesRatePercent: number; platformRatePercent: number };
  eurRonRate: number;
  defaults: {
    vatMode: QuoteVatMode;
    currency: (typeof CURRENCIES)[number];
    deliveryTermValue: number | null;
    deliveryTermUnit: QuoteDeliveryTermUnit;
    warrantyMonths: number | null;
    includesTransport: boolean;
    includesAssembly: boolean;
    validityDays: number | null;
    description: string;
  };
  roomSplit: { available: boolean; reason: QuotingRoomSplitReason | null; rooms: QuotingSendRoomShare[] };
  requiresDesignFee: boolean;
  images: QuotingSendImageOption[];
  maxImages: number;
}

export const quotingSendSchema = z
  .object({
    /** calea vazuta pe ecran; alta cale la trimitere → 409 (starea ofertei s-a schimbat) */
    path: z.enum(QUOTING_SEND_PATHS),
    vatMode: z.enum(QUOTE_VAT_MODES),
    currency: z.enum(CURRENCIES),
    deliveryTermValue: z.number().int().min(1).max(MAX_DELIVERY_TERM_VALUE),
    deliveryTermUnit: z.enum(QUOTE_DELIVERY_TERM_UNITS),
    warrantyMonths: z.number().int().min(1).max(MAX_WARRANTY_MONTHS),
    validityDays: z.number().int().min(1).max(365).optional(),
    description: z.string().trim().min(1, 'descriptionRequired').max(MAX_QUOTING_SEND_DESCRIPTION),
    designFee: z.number().positive().max(100_000_000).optional(),
    designIncludes: z.string().trim().min(1).max(MAX_DESIGN_INCLUDES_LENGTH).optional(),
    withRoomPrices: z.boolean(),
    imageIds: z.array(z.string().min(1).max(120)).max(MAX_QUOTING_SEND_IMAGES),
  })
  .strict();
export type QuotingSendInput = z.infer<typeof quotingSendSchema>;

/* OR-7a (D-OR-9, partea a doua): vizualizarea 3D interactiva a ofertei primite, din versiunea inghetata trimisa.
   Lista alba: geometria pieselor (mm, in camera), aspectul materialelor si numele curatate ale corpurilor si camerelor.
   Fara preturi, costuri, id-uri sau nume de materiale / furnizori, fara surse si note ale importului. */
export const SCENE3D_MATERIAL_KINDS = ['PAL', 'MDF', 'GLASS', 'WORKTOP', 'BACK', 'PRODUCT', 'METAL'] as const;
export type Scene3dMaterialKind = (typeof SCENE3D_MATERIAL_KINDS)[number];
export interface Scene3dMaterialDto {
  color: string;
  gloss: 'MATTE' | 'SATIN' | 'GLOSS';
  grain: boolean;
  kind: Scene3dMaterialKind;
  /** false = catalogul nu are culoarea; s-a folosit culoarea neutra a categoriei */
  fromCatalog: boolean;
  /** oglinda (`kind` ramane GLASS): opaca si lucioasa, nu sticla prin care se vede */
  mirrorGlass?: true;
}
/** o piesa: [x, y, z, w, h, d] in mm (centrul si dimensiunile), materialul (index), fata (true = front / usa / sertar) */
export interface Scene3dPanelDto {
  i: number;
  m: number;
  f: boolean;
  b: [number, number, number, number, number, number];
}
export interface Scene3dRoomDto {
  name: string;
  walls: { x0: number; z0: number; x1: number; z1: number; height: number }[];
  /** numarul si numele curatat al corpului; marimea din oferta (latime, inaltime, adancime, in mm), care lipseste la corpul de colt; `hung` = nu sta pe podea (prins pe perete) */
  items: { nr: number; name: string; size?: [number, number, number]; hung?: true }[];
  panels: Scene3dPanelDto[];
  bounds: { min: [number, number, number]; max: [number, number, number] };
  approximate: boolean;
  /** golurile camerei desenate de client (w = indexul peretelui din `walls`, offset de la capatul lui de pornire, mm) si culorile ei */
  openings?: { w: number; kind: 'DOOR' | 'DOOR_DOUBLE' | 'WINDOW' | 'WINDOW_WIDE' | 'OUTLET'; offset: number; width: number; height: number; sill: number }[];
  colors?: { wall: string; floor: string; pattern?: 'PARCHET' | 'SPIC' | 'GRESIE' };
}
export interface Scene3dDto {
  rooms: Scene3dRoomDto[];
  materials: Scene3dMaterialDto[];
}
