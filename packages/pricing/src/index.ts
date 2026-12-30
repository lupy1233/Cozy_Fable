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
import * as motorV2 from './v2/engine';
import * as debitareV2 from './v2/cut-list';
import { resolveLegacyCatalog } from './v2/catalog-v1';
import { installConflict, type InstallConfig, type Team } from './v2/labour';
import { cabinetExtras } from './production/engine-result';
import { layoutFromResult, type CabinetLayout, type EngineCabinetResult } from './v2/layout';
import type { ConstructionRules } from './v2/construction';
import { composePerMeter, perMeterEstimateFromTotals, perMeterOffer, type EstimatePerMeterV2Result, type PerMeterEngineTotals } from './v2/per-meter';
import type { PricingRules, ResolvedCatalog } from './v2/types';
import type { CabinetZones } from './v2/zones';
import { PricingInputError } from './errors';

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
  /** OR-Z (D-OR-31): coloanele si compartimentele corpului (doar la forma standard); lipsa = corpul de azi */
  zones?: CabinetZones;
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

export type { PricingErrorCode } from './errors';
export { PricingInputError, PRICING_ERROR_CODES } from './errors';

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

import { FURNITURE_TYPE_DEFS } from './v2/furniture-types';
/* OR-P (D-OR-32): piesele fara corp — formele, optiunile si limitele lor */
export {
  FURNITURE_TYPE_DEFS, FURNITURE_SHAPES, isFurnitureShape, BED_STORAGES, BED_BASES, TABLE_SHAPES, BENCH_STYLES,
  FURNITURE_LEGS_MIN, FURNITURE_LEGS_MAX, INSTALL_HOURS_MAX
} from './v2/furniture-types';
export type { FurnitureShape } from './v2/furniture-types';

/* OR-P: registrul tipurilor include si piesele fara corp (pat, masa, banca, taburet, oglinda, produse cumparate) */
export const CABINET_TYPES = { ...tipuri.TIPURI_CORPURI, ...FURNITURE_TYPE_DEFS } as typeof tipuri.TIPURI_CORPURI;
export const ROOM_TYPES = tipuri.CAMERE_TIPURI;
export const DEFAULT_CABINET_OPTIONS = tipuri.OPTIUNI_IMPLICITE;
export const FURNITURE_SPEC_SCHEMA = specLegacy.SPEC_SCHEMA;
export const FURNITURE_SPEC_VERSION = specLegacy.SPEC_VERSIUNE;

/* ======================================================================================
   Motorul v2 (OR-2, docs/19 §9, D-OR-6): retete pe roluri, reguli de firma, fronturi pe zone si componente,
   manopera A + B, montaj cu o singura metoda, transport pe km, layoutCabinet. Exporturile de mai sus raman pe
   motorul vechi; produsul trece pe v2 in OR-3. Cu recipeSet = 'v1' rezultatele sunt cele vechi (paritate la ban).
   ====================================================================================== */

export type { PricingRules, ResolvedCatalog } from './v2/types';
export type { CabinetLayout, PanelLayout, Panel3dLike, LayoutRole } from './v2/layout';
export type { InstallConfig, InstallMethod, LabourBCategory, LabourBRules, Team } from './v2/labour';
export { layoutFromResult, toPanel3d, faceArea } from './v2/layout';
export type { LayoutZones, LayoutZoneColumn, LayoutZoneCell } from './v2/layout';
/* OR-7a: scena 3D a proiectului (asezarea pe pereti + materialele din catalog), aceeasi pentru firma, client si cadrele trimise */
export {
  buildScene, placeAlongWall, toRoom, scenePlacements, sceneVisuals, kindOfGroup, markMirrors, panelKind, panelLook, normalizeHex,
  sceneInputFromPriced, sceneRowOf, readPlacements, readWalls, readOpenings, readRoomColors, readSceneRoom, readPozitie, sceneView, sceneCopies, SCENE_MAX_ITEMS,
  SCENE_CATEGORY_COLORS, SCENE_NEUTRAL_COLORS, WALL_MOUNT_DEFAULT_MM, wallMountMm, typeMountMm, hungLevel, SCENE_WALL_HEIGHT_MM
} from './v2/scene3d';
export type {
  SceneRotation, SceneRow, ScenePlacement, SceneWallInput, ScenePanelInput, SceneCabinetInput, SceneRoomInput, SceneWall,
  SceneItem, ScenePanel, SceneBounds, SceneRoom, WallRowItem, SceneMaterialKind, SceneGloss, SceneVisual, SceneVisuals, SceneCatalogRow,
  SceneView, SceneViewRoom, SceneViewPanel, SceneViewMaterial, SceneOpening, SceneOpeningKind, SceneFloorPattern, SceneRoomColors, SceneViewOpening
} from './v2/scene3d';
/* OR-Z: zonele corpului (modelul, citirea, geometria, limitele) — aceeasi functie pentru motor, desen si editor */
export {
  ZONE_TYPES, ZONE_FILLS, MAX_ZONE_COLUMNS, MAX_ZONE_CELLS, MAX_ZONE_DRAWERS, MAX_ZONE_SHELVES, MAX_ZONE_RAILS, MAX_ZONE_SHOE_SHELVES,
  MAX_ZONE_TOTAL, ZONE_COLUMN_MIN_MM, ZONE_CELL_MIN_MM, ZONE_HANGING_MIN_DEPTH_MM, ZONE_HANGING_MIN_HEIGHT_MM, ZONE_SINGLE_LEAF_MAX_MM,
  readZones, checkZoneLimits, resolveCabinetZones, zoneCount, zoneCountMax, zoneCountMin, zonesTotal, doorLeavesFor
} from './v2/zones';
export type { ZoneType, ZoneFill, ZoneCell, ZoneColumn, CabinetZones, ResolvedZones, ResolvedZoneColumn, ResolvedZoneCell } from './v2/zones';
export { LABOUR_B_CATEGORIES, ACTIVITIES, labourB, compareAB, teamCapacity } from './v2/labour';
export { PLATFORM_ROLES, RECIPES_V1, RECIPES_V2_ADDITIONS, RECIPES_FURNITURE, HOUR_INCREMENTS_V1, DEFAULT_LABOUR_B_PERCENT, NEW_FIRM_DEFAULTS, newFirmRules, rulesFromLegacySettings } from './v2/catalog-v1';

export interface ResolveCatalogOptions {
  recipeSet?: 'v1' | 'v2';
  /** OR-2: articolele inactive nu se taxeaza (implicit true); false = comportamentul vechi */
  inactiveNotCharged?: boolean;
  /** articolul implicit al firmei pe rol (company_role_defaults), inclusiv FRONT_MATERIAL / CARCASS_SHEET / WORKTOP */
  roleDefaults?: Record<string, string>;
  /** regulile firmei peste cele citite din setarile vechi */
  rules?: Partial<PricingRules>;
}

export function resolveCatalog(catalog: Catalog, options: ResolveCatalogOptions = {}): ResolvedCatalog {
  const r = resolveLegacyCatalog(catalog as never, options);
  return options.rules ? { ...r, rules: { ...r.rules, ...options.rules } } : r;
}

export interface ZoneMaterials { carcass?: string; frontLower?: string; frontUpper?: string; frontTall?: string; worktop?: string }

export interface PricingOptionsV2 extends PricingOptions, ResolveCatalogOptions {
  /** catalogul deja rezolvat (altfel se rezolva la fiecare apel) */
  resolved?: ResolvedCatalog;
  /** materialele implicite ale proiectului */
  projectMaterials?: { palId?: string; palFrontId?: string; blatId?: string };
  /** materialele pe zone ale camerei (cand corpul e calculat singur; in oferta vin din camera.zoneMaterials) */
  roomMaterials?: ZoneMaterials;
  projectRoleOverrides?: Record<string, string>;
  roomRoleOverrides?: Record<string, string>;
  /** echipa proiectului (altfel cea din reguli) si echipa aleasa de mana */
  team?: Team;
  teamOverride?: { people: number; days: number };
  /** km pana la client, pentru transportul pe km */
  km?: number;
  /** calendarul platformei: (azi, zile lucratoare, zile libere) → data livrarii */
  workingDays?: (from: Date, days: number, holidays: string[]) => Date;
}

export interface OfferAdjustmentsV2 extends OfferAdjustments {
  montaj?: InstallConfig | null;
  transportPerKm?: number;
  km?: number;
}

function v2Options(options: PricingOptionsV2): Record<string, unknown> {
  const out = legacyOptions(options);
  if (options.resolved) out.resolved = options.resolved;
  if (options.recipeSet) out.recipeSet = options.recipeSet;
  if (options.inactiveNotCharged !== undefined) out.inactiveNotCharged = options.inactiveNotCharged;
  if (options.projectMaterials) out.projectMaterials = options.projectMaterials;
  if (options.roomMaterials) out.roomMaterials = options.roomMaterials;
  if (options.projectRoleOverrides) out.projectRoleOverrides = options.projectRoleOverrides;
  if (options.roomRoleOverrides) out.roomRoleOverrides = options.roomRoleOverrides;
  if (options.team) out.team = options.team;
  if (options.teamOverride) out.teamOverride = options.teamOverride;
  if (options.km !== undefined) out.km = options.km;
  if (options.workingDays) out.calendarLucru = options.workingDays;
  return out;
}

/* regulile si rolurile firmei se aplica printr-un catalog rezolvat; fara el, motorul rezolva singur catalogul vechi */
function withResolved(catalog: Catalog, options: PricingOptionsV2): Record<string, unknown> {
  const out = v2Options(options);
  if (!out.resolved && (options.rules || options.roleDefaults)) out.resolved = resolveCatalog(catalog, options);
  return out;
}

export function priceCabinetV2(cabinet: Cabinet, catalog: Catalog, options: PricingOptionsV2) {
  return motorV2.calculeazaCorp(cabinet, catalog, withResolved(catalog, options));
}

export function priceRoomV2(room: Room, cabinets: Cabinet[], catalog: Catalog, options: PricingOptionsV2) {
  return motorV2.calculeazaCamera(room, cabinets, catalog, withResolved(catalog, options));
}

export function priceOfferV2(offer: Offer & { ajustari?: OfferAdjustmentsV2 }, catalog: Catalog, options: PricingOptionsV2) {
  validateOffer(offer);
  const conflict = installConflict(offer.ajustari ?? {});
  if (conflict) throw new PricingInputError('INSTALL_METHOD_CONFLICT', conflict);
  return motorV2.totaluriOferta(offer, catalog, withResolved(catalog, options));
}

export function cutListV2(offer: Offer, catalog: Catalog, options: PricingOptionsV2) {
  return debitareV2.listaDebitare(offer, catalog, withResolved(catalog, options));
}

/* OR-4 2b — documentele (QuotingDocumentsService): aceleasi functii ca in aplicatia veche, fara DOM */
export type CutListV2 = ReturnType<typeof cutListV2>;
/** CSV-ul listei de debitare (separator „;”, BOM, zecimale cu virgula, formulele neutralizate). */
export function cutListCsv(list: CutListV2): string {
  return debitareV2.csvDebitare(list);
}
/** O eticheta pe bucata (corp, reper, dimensiuni finite / brute, material, muchii). */
export function cutLabels(list: CutListV2): ReturnType<typeof debitareV2.etichete> {
  return debitareV2.etichete(list);
}
/** Desenul SVG al unei placi din nesting (planul de taiere). */
export function sheetSvg(sheet: unknown, options: { latimePx?: number } = {}): string {
  return nestingLegacy.svgPlaca(sheet as never, options as never);
}
/** Necesarul pe furnizor ca CSV de comanda; preturile de achizitie doar cu `withPrices` (D-OR-26). */
export function supplierNeedsCsv(needs: ReturnType<typeof supplyNeedsV2>, options: { withPrices: boolean }): string {
  return debitareV2.csvNecesar(needs, { cuPreturi: options.withPrices });
}

/** Limita de piese la nesting pe un calcul; peste ea cutListV2 arunca PricingInputError('TOO_MANY_PIECES'). */
export const MAX_NESTED_PIECES: number = debitareV2.MAX_NESTED_PIECES;

/** Limita pe corp pentru usi, sertare si polite; peste ea motorul arunca PricingInputError('CABINET_COUNT_TOO_LARGE'). */
export const MAX_CABINET_COUNT: number = motorV2.MAX_CABINET_COUNT;
/** Limita pe corp pentru intrarile din corp.fronts (runda 4); peste ea tot CABINET_COUNT_TOO_LARGE. */
export const MAX_CABINET_FRONTS: number = motorV2.MAX_CABINET_FRONTS;
/* OR-3 runda 5: limitele avertizarilor (pe corp / camera, pe listele ofertei) si a liniilor de reteta rezolvate */
export const MAX_LIST_WARNINGS: number = motorV2.MAX_LIST_WARNINGS;
export const MAX_OFFER_WARNINGS: number = motorV2.MAX_OFFER_WARNINGS;
export { MAX_RECIPE_LINES, MAX_RECIPE_WARNINGS } from './v2/recipes';

/** Cate piese ar intra la nesting (buc × cantitate, doar materialele cu placa), fara sa ruleze nesting-ul. */
export function nestedPieceCountV2(offer: Offer, catalog: Catalog, options: PricingOptionsV2): number {
  return debitareV2.numarPieseNesting(offer, catalog, withResolved(catalog, options));
}

/** Piesele corpului asezate in spatiu (mm), din aceleasi cifre ca pretul; convertibile in Panel3d cu toPanel3d. */
export function layoutCabinet(cabinet: Cabinet, catalog: Catalog, options: PricingOptionsV2): CabinetLayout {
  return layoutFromResult(priceCabinetV2(cabinet, catalog, options) as unknown as EngineCabinetResult, cabinetExtras(cabinet));
}

/** Necesarul de aprovizionare (pe furnizor) cu motorul v2. */
export function supplyNeedsV2(offer: Offer, catalog: Catalog, options: PricingOptionsV2) {
  return motorV2.necesarAprovizionare(offer, catalog, withResolved(catalog, options));
}

/** Necesarul cu motorul vechi (oracolul migrarii). */
export function supplyNeeds(offer: Offer, catalog: Catalog, options: PricingOptions) {
  return motor.necesarAprovizionare(offer, catalog, legacyOptions(options));
}

/* ============================ OR-3: datele din platforma ============================ */
/** Versiunea motorului scrisa in fiecare versiune de proiect (engine_version). */
export const ENGINE_VERSION = '0.0.3+v2';
/* regulile de constructie ale firmei (docs/23 §11) */
export type { ConstructionRules, ConstructionInput, BandPlace } from './v2/construction';
export {
  START_CONSTRUCTION, CONSTRUCTION_LIMITS, CONSTRUCTION_CHOICES, CONSTRUCTION_SWITCHES, CONSTRUCTION_LISTS, HINGE_ROWS, DERIVED_CONSTRUCTION, MOVED_ADVANCED_RULES,
  resolveConstruction, constructionOfSections, bandMm, edgeCut, compartmentsFor
} from './v2/construction';
/* corpul nou dupa regulile firmei: cotele, usile, cutia de sertar */
export { doorsForWidth, ownCabinet, type NewCabinetFields } from './v2/own-cabinet';
export type {
  RuleSections, SimpleRules, AdvancedRules, LabourRules, InstallationTransportRules, DocumentRules, PlatformRates
} from './v2/rules-sections';
export {
  SIMPLE_RULE_KEYS, ADVANCED_RULE_KEYS, LABOUR_RULE_KEYS, RULES_SCHEMA_VERSION, DEFAULT_NUMBER_PREFIX, DEAD_LEGACY_SETTING_KEYS,
  sectionsFromLegacySettings, ratesFromLegacySettings, newFirmSections, rulesFromSections
} from './v2/rules-sections';
export type {
  CatalogItemGroup, CatalogItemUnit, CatalogPriceStatus, CatalogPriceSource, CatalogCurrency, CatalogGrain, Money, CatalogVariant,
  CatalogItemAttributes, CatalogItemRow, CompanyItemRow, SelectionRow, RoleDefaultRow, RecipeRow, EngineCatalogInput, EngineItem,
  EngineCatalog, CatalogItemView, SalesOfferView, PriceSnapshot, VariantPriceOverride
} from './v2/catalog-rows';
export {
  MATERIAL_ROLES, buildEngineCatalog, engineItems, resolveRecipes, listFor, toNumber, catalogView, salesOfferView, priceSnapshot,
  resolvedFromSnapshot, hasMoneyAmount, PRICE_SNAPSHOT_VERSION, UNITS_BY_GROUP, unitAllowed, convertCurrency, bucharestDay,
  attributesNeedCurrency, stampAttributeCurrencies, overridesNeedCurrency, stampOverrideCurrencies, effectiveSelectionCurrency,
  ROLE_EXTRA_GROUPS, acceptedGroups, roleDefaultMismatch
} from './v2/catalog-rows';
export type { RoleDefaultMismatch } from './v2/catalog-rows';
export type { LegacyCatalogRows } from './v2/legacy-import';
export { catalogRowsFromLegacy, itemRowFromLegacy, LEGACY_GLASS_ID, LEGACY_LISTS } from './v2/legacy-import';

/* ============================ OR-4: estimarea pe metru liniar (v2) ============================ */
export type {
  PerMeterRow, PerMeterModule, PerMeterComposition, PerMeterRoomType, ModuleAllocation, EstimateCabinet, PerMeterErrorCode,
  PerMeterFailure, PerMeterWarning, PerMeterRoom, PerMeterComposed, ComposePerMeterResult, PerMeterTotals, PerMeterCosts,
  PerMeterEstimateV2, EstimatePerMeterV2Result, PerMeterStalePrice
} from './v2/per-meter';
export {
  PER_METER_ROOM_TYPES, PER_METER_COMPOSITIONS, PER_METER_MIN_METRES, PER_METER_MAX_METRES, PER_METER_MAX_CABINETS,
  PER_METER_COVERAGE_TOLERANCE, PER_METER_ROOM_ID, distributeModules, newCabinetFromType, composePerMeter
} from './v2/per-meter';

/** Estimarea pe metru liniar cu motorul v2: compozitia (composePerMeter), apoi pretul ofertei cu o camera exact ca ciorna
 *  din spatiul de lucru (priceDraftLocal): lista de debitare pentru placile din nesting, apoi totalurile, fara ajustari si
 *  fara extra. O intrare invalida intoarce { ok: false } neschimbat; erorile motorului (PricingInputError) trec mai departe. */
export function estimatePerMeterV2(roomType: string, metres: number, catalog: Catalog, options: PricingOptionsV2): EstimatePerMeterV2Result {
  const composed = composePerMeter(roomType, metres, (options.resolved as { rules?: { construction?: ConstructionRules } } | undefined)?.rules?.construction);
  if (!composed.ok) return composed;
  const cut = cutListV2(perMeterOffer(composed), catalog, options) as unknown as { peMaterial?: Record<string, { id: string; nesting?: { nrPlaci: number } | null }> };
  const nestedSheets: Record<string, { nrPlaci: number }> = {};
  for (const g of Object.values(cut.peMaterial ?? {})) if (g.nesting) nestedSheets[g.id] = { nrPlaci: g.nesting.nrPlaci };
  const totals = priceOfferV2(perMeterOffer(composed), catalog, { ...options, nestedSheets });
  return perMeterEstimateFromTotals(composed, totals as unknown as PerMeterEngineTotals);
}
export { sampleKitchenL, SAMPLE_KITCHEN_ROOM_ID } from './v2/scene-sample';

/* ============================ OR-7c: editarea ciornei si planificatorul 3D, comune interfetei si serverului ============================ */
/** operatiile pure pe ciorna (corpul nou, editarea, stergerea, camerele golite) — aceleasi in spatiul de lucru si in chatul AI */
export * as draftEdit from './workspace/draft-edit';
/** geometria planificatorului 3D (OR-7b): mutarea, adaugarea, laturile, perechile — aceeasi in interfata si in chatul AI */
export * as planner3d from './workspace/planner';

/* ============================ productie (docs/23) ============================ */
/** modelul 3D exact al corpurilor, programul de gaurire, planul de debitare si fisierele pentru masini; fara preturi.
 *  In backend, buildProduction / productionResult ruleaza doar in piscina motorului (engine-guard.spec.ts). */
export * as production from './production';
