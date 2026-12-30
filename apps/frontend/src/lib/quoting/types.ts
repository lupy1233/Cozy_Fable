import type { ConstructionRules } from '@marketplace/pricing';
import type { QuotingDraft } from '@marketplace/shared';

// OR-4 — tipurile raspunsurilor /quoting folosite de spatiul de lucru (oglinda backendului, fara costuri unde nu e cazul).

export type QuotingAccessMode = 'FULL' | 'READ_ONLY' | 'NONE';
export type QuotingReadOnlyReason = 'NO_ACTIVE_SUBSCRIPTION' | 'PLAN_WITHOUT_FEATURE';

export interface QuotingAccessDto {
  mode: QuotingAccessMode;
  readOnlyReason: QuotingReadOnlyReason | null;
  lastExpired: { planCode?: string; expiresAt?: string } | null;
  // OR-4 2b (D-OR-26): viewCosts tine cont de setarea firmei „angajatii obisnuiti vad costurile”
  permissions: { viewCosts: boolean; manageCatalog: boolean };
  settings?: { managedSeeCosts: boolean };
  engineVersion: string;
  today: string;
  // amprenta catalogului (ce citeste motorul); schimbata → datele motorului se reincarca. null fara unealta (NONE)
  catalogStamp: string | null;
}

export interface QuotingProjectSummary {
  id: string;
  number: string;
  legacyNumber: string | null;
  title: string;
  status: 'DRAFT' | 'SENT' | 'ARCHIVED';
  // D-OR-37 (sprintul 18b): proiectul nu are date despre client (clientul unei cereri se vede doar pe fisa preluarii)
  legacyStatus: string | null;
  legacyTotal: number | null;
  recipeSet: string;
  draftRevision: number;
  // OR-5a: proiectul preluarii (importul pieselor din cerere); null pentru proiectele firmei
  claimSlotId?: string | null;
  requestId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface QuotingProjectDto extends QuotingProjectSummary {
  draft: QuotingDraft;
  // docs/23 §11: regulile de constructie ale firmei, pentru corpul nou (fara preturi, deci le vede oricine editeaza)
  construction?: ConstructionRules | null;
}

export interface QuotingProjectList {
  items: QuotingProjectSummary[];
  total: number;
  page: number;
  pageSize: number;
}

// catalogul firmei (GET /quoting/catalog); price / currency doar pentru cine vede costurile
export interface QuotingCatalogItem {
  id: string;
  rowId: string;
  source: string;
  group: string;
  roleCode: string;
  name: string;
  nameEn: string | null;
  supplierName: string | null;
  supplierCode: string | null;
  unit: string;
  thicknessMm: number | null;
  colorHex: string | null;
  gloss: string | null;
  grain: string | null;
  priceStatus: string;
  stale: boolean;
  active: boolean;
  price?: number;
  currency?: string;
}

export interface QuotingCatalogDto {
  items: QuotingCatalogItem[];
  roleDefaults: Record<string, string>;
  stalePriceDays: number;
}

/* ------------------------------ vederea pe corp (aceeasi forma pentru ambele cai) ------------------------------ */
// OR-P: PRODUCT = eticheta unui produs cumparat (numele lui)
export type MaterialKind = 'PAL' | 'MDF' | 'GLASS' | 'PRODUCT';
// zona listei = zona motorului (superior → sus, tip mai inalt de 1500 mm → coloane), plus panourile
// OR-P: furniture = piesele fara corp (pat, masa, banca, taburet, oglinda, produsele cumparate)
export type CabinetZone = 'base' | 'wall' | 'tall' | 'panel' | 'furniture';
// OR-P: un produs cumparat fara pret („preț de completat”)
export interface PriceToComplete {
  cabinetId: string;
  name: string;
}
export interface StalePrice {
  id: string;
  name: string;
  days: number;
}

export interface WorkspacePanel {
  role: string;
  name: string;
  component: string | null;
  kind: string;
  materialId: string | null;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  normal: string;
  hinge: string | null;
}

export interface WorkspaceLine {
  name: string;
  code: string | null;
  role: string | null;
  count: number;
  unit: string | null;
  length: number | null;
  // doar pe calea celor care vad costurile (calculul din browser)
  unitPrice?: number;
  value?: number;
}

export interface WorkspaceCabinetLayout {
  width: number;
  // inaltimea carcasei (campul „Inaltime”); soclul / picioarele de sub ea in `base`
  height: number;
  base: number;
  depth: number;
  approximate: boolean;
  // docs/23 §11: la cat de podea prinde firma un corp suspendat fara inaltime scrisa (lipsa = cea obisnuita)
  mountMm?: number;
  panels: WorkspacePanel[];
  // OR-Z: zonele care au intrat in pret (interiorul liber, coordonatele desenului); null = corp fara zone
  zones?: WorkspaceZones | null;
}

export interface WorkspaceZoneCell {
  y0: number;
  y1: number;
  type: string;
  fill: string | null;
  count: number;
}
export interface WorkspaceZones {
  columns: { x0: number; x1: number; cells: WorkspaceZoneCell[] }[];
}

export interface WorkspaceCabinetView {
  cabinetId: string;
  quantity: number;
  zone: CabinetZone;
  carcass: { id: string; name: string; kind: MaterialKind } | null;
  // frontul cu cea mai mare arie (cu suprascrierile pe front aplicate); null = corp fara fronturi
  front: { id: string; name: string; kind: MaterialKind } | null;
  layout: WorkspaceCabinetLayout | null;
  // doar avertizarile corpului; cele de catalog (preturi vechi, curs EUR) stau o data la proiect
  warnings: string[];
  // orele modelului A pe o bucata — ambele cai (D-OR-18: angajatul vede orele, nu lei)
  workHours: number;
  contents: {
    pieces: { name: string; role: string | null; kind: string; materialId: string | null; length: number; width: number; count: number; edges: Record<string, string> | null }[];
    hardware: WorkspaceLine[];
    consumables: WorkspaceLine[];
    // OR-P: produsul cumparat (cu pret doar pentru cine vede costurile)
    products?: WorkspaceLine[];
  };
  // OR-P: produsul nu are pret — oferta nu se trimite clientului pana la completare
  toComplete?: boolean;
  // vanzarea pe bucata x cantitate (ambele cai); costul si manopera in lei doar pentru cine vede costurile
  sale: number | null;
  cost?: { total: number; materials: number; hardware: number; labour: number };
  hours?: { a: number; bValue: number; aValue: number; pricedBy: string };
}

export interface WorkspaceTotals {
  products: number;
  discount: number;
  afterDiscount: number;
  installation: number;
  transport: number;
  net: number;
  vat: number;
  final: number;
  // doar pentru cine vede costurile
  cost?: number;
  hours?: number;
}

// rezultatul unui calcul, pe oricare cale (browser sau server)
export interface WorkspacePricing {
  source: 'local' | 'server';
  engineVersion: string;
  totals: WorkspaceTotals;
  cabinets: WorkspaceCabinetView[];
  warnings: string[];
  // pentru verificare: draftul (serializat) din care a iesit
  draftKey: string;
  // avertizarile proiectului (oferta, catalog, camere), fiecare o data; fara textul preturilor vechi (vezi stalePrices)
  projectWarnings: string[];
  // articolele cu pret mai vechi decat pragul catalogului, folosite in proiect
  stalePrices: StalePrice[];
  // orele modelului A pe tot proiectul (D-OR-18)
  workHours: number;
  // serverul a ignorat ciorna trimisa (doar citire) si a calculat ciorna salvata
  usedSavedDraft: boolean;
  // OR-P: produsele fara pret din proiect
  toComplete: PriceToComplete[];
}

// raspunsurile /calculate
export interface CalculateViewerResponse {
  engineVersion: string;
  totals: Record<string, unknown>;
  usedSavedDraft?: boolean;
}
export interface CalculateSalesResponse {
  engineVersion: string;
  sales: {
    totals: WorkspaceTotals;
    cabinets: { cabinetId: string; type: string; quantity: number; sale: number }[];
    warnings: string[];
    stalePrices?: StalePrice[];
    toComplete?: PriceToComplete[];
  };
  cabinets: Omit<WorkspaceCabinetView, 'sale' | 'cost' | 'hours'>[];
  projectWarnings?: string[];
  workHours?: number;
  usedSavedDraft?: boolean;
}
export type CalculateResponse = CalculateViewerResponse | CalculateSalesResponse;

// datele motorului (GET /quoting/projects/:id/engine), doar cine vede costurile
export interface QuotingEnginePayload {
  engineVersion: string;
  today: string;
  recipeSet: string;
  catalogStamp?: string;
  snapshot: unknown;
  catalogWarnings: string[];
}

// un sablon de camera al firmei (GET /quoting/templates, QuotingCatalogService.templates). roomOptions si cabinets sunt
// jsonb scrise prin API: interfata le curata la aplicare (series-templates.ts, applyTemplate)
export interface QuotingTemplateDto {
  id: string;
  name: string;
  roomType: string;
  roomOptions: unknown;
  cabinets: unknown;
  createdAt: string;
}

/* ------------------------------ OR-4 2c: paginile catalogului, regulilor si sabloanelor ------------------------------ */
export type QuotingCurrency = 'RON' | 'EUR';

// GET /quoting/catalog/overview: articolele firmei (bifate din catalogul comun si proprii); preturile doar pentru cine vede
// costurile (pe articolele comune: pretul de lista si pretul firmei)
export interface CatalogOverviewItem extends QuotingCatalogItem {
  priceDate: string | null;
  listPrice?: number | null;
  listCurrency?: QuotingCurrency | null;
  ownPrice?: number | null;
  ownCurrency?: QuotingCurrency | null;
}
export interface CatalogRole {
  code: string;
  group: string;
  nameRo: string;
  nameEn: string;
  unit: string;
  own: boolean;
}
export interface CatalogOverviewDto {
  viewCosts: boolean;
  stalePriceDays: number;
  items: CatalogOverviewItem[];
  roles: CatalogRole[];
  roleDefaults: { roleCode: string; supplierItemId: string | null; companyItemId: string | null }[];
}

// GET /quoting/catalog/supplier (doar QUOTING_CATALOG_MANAGE)
export interface SupplierItem {
  id: string;
  selected: boolean;
  selectedActive: boolean;
  roleCode: string;
  group: string;
  supplierName: string;
  supplierCode: string | null;
  nameRo: string;
  nameEn: string | null;
  unit: string;
  listPrice: number;
  currency: QuotingCurrency;
  priceStatus: string;
  priceUpdatedAt: string;
  priceCheckedAt: string | null;
}
export interface SupplierSearchDto {
  items: SupplierItem[];
  total: number;
  page: number;
  pageSize: number;
}

// previzualizarea unui import (POST /quoting/catalog/imports): diferentele, nimic scris inca
export interface CatalogImportDiffEntry {
  rowNo: number;
  action: 'CREATE' | 'UPDATE' | 'UNCHANGED' | 'ERROR';
  target: 'SUPPLIER_ITEM' | 'COMPANY_ITEM' | 'SELECTION' | null;
  key: { supplierName: string; supplierCode: string };
  changes: string[];
  before: { price: number | null; currency: string | null } | null;
  after: { nameRo?: string; listPrice?: number; currency?: string; isActive?: boolean } | null;
  errors: string[];
}
export interface CatalogImportBatch {
  id: string;
  status: string;
  summary: { rows: number; create: number; update: number; unchanged: number; error: number; priceChanges: number };
  diff: CatalogImportDiffEntry[];
}

// GET /quoting/rules (doar cine vede costurile)
export type RuleSectionsDto = Record<'simple' | 'advanced' | 'labour' | 'installationTransport' | 'document' | 'production', Record<string, unknown>>;
export interface QuotingRulesDto {
  sections: RuleSectionsDto;
  schemaVersion: number;
  updatedAt: string | null;
  isDefault: boolean;
  rates: { eurRate: number; eurRateUpdatedAt: string | null };
}

export interface QuotingRecipeDto {
  code: string;
  appliesTo: string;
  recipeSet: 'v1' | 'v2';
  lines: unknown[];
  overridden: boolean;
}
export interface QuotingRecipesDto {
  recipes: QuotingRecipeDto[];
  companyOverrides: { code: string; recipeSet: string; isActive: boolean }[];
}

export interface QuotingTemplateInputDto {
  name: string;
  roomType: string;
  roomOptions: Record<string, unknown>;
  cabinets: Record<string, unknown>[];
}
