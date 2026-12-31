import { ENGINE_VERSION, cutListV2, isFurnitureShape, layoutFromResult, priceOfferV2, production, resolvedFromSnapshot } from '@marketplace/pricing';
import type { QuotingDraft } from '@marketplace/shared';
import type {
  CabinetZone,
  CalculateSalesResponse,
  CalculateViewerResponse,
  MaterialKind,
  QuotingEnginePayload,
  StalePrice,
  WorkspaceCabinetLayout,
  WorkspaceCabinetView,
  WorkspaceLine,
  WorkspacePanel,
  WorkspacePricing,
  WorkspaceTotals,
} from './types';

// OR-4 — pretul pe loc, in browser, pentru cine are QUOTING_COSTS_VIEW (docs/19 §4.2), si aducerea ambelor cai
// (browser / server) la aceeasi forma pentru interfata. Desenul vine din acelasi rezultat ca pretul (layoutFromResult pe
// rezultatul corpului = layoutCabinet).

type AnyRec = Record<string, unknown>;
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const str = (v: unknown): string | null => (typeof v === 'string' && v.length ? v : null);
const arr = (v: unknown): AnyRec[] => (Array.isArray(v) ? v.filter((x): x is AnyRec => !!x && typeof x === 'object') : []);
const round2 = (n: number) => Math.round(n * 100) / 100;

export interface LocalEngine {
  catalog: unknown;
  resolved: unknown;
  warnings: string[];
  today: string;
  engineVersion: string;
}

// datele primite de la server → intrarea motorului (NaN-urile refacute de resolvedFromSnapshot)
export function engineFromPayload(p: QuotingEnginePayload): LocalEngine {
  const { catalog, resolved } = resolvedFromSnapshot(p.snapshot as never);
  return { catalog, resolved, warnings: [...(p.catalogWarnings ?? [])], today: p.today, engineVersion: p.engineVersion };
}

// motorul din pagina e acelasi cu al serverului? altfel calculul local ar da alt pret → se foloseste serverul
export function engineMatches(p: Pick<QuotingEnginePayload, 'engineVersion'>): boolean {
  return p.engineVersion === ENGINE_VERSION;
}

// aceeasi compunere ca priceDraft din backend (quoting-projects.service.ts): lista de debitare (placile din nesting),
// apoi totalurile, cu avertizarile catalogului in fata. Testul de integrare OR-4 leaga fotografia de totalurile serverului;
// verificarea din browser leaga aceasta copie de /calculate.
export function priceDraftLocal(draft: QuotingDraft, eng: LocalEngine): AnyRec {
  const offer = { camere: draft.camere, corpuri: draft.corpuri, extra: draft.extra ?? [], ajustari: draft.ajustari ?? {} };
  const opts = { today: eng.today, resolved: eng.resolved, projectMaterials: draft.materiale };
  const cut = cutListV2(clone(offer) as never, eng.catalog as never, opts as never) as unknown as { peMaterial?: Record<string, { id: string; nesting?: { nrPlaci: number } }> };
  const nestedSheets: Record<string, { nrPlaci: number }> = {};
  for (const g of Object.values(cut.peMaterial ?? {})) if (g.nesting) nestedSheets[g.id] = { nrPlaci: g.nesting.nrPlaci };
  const out = clone(priceOfferV2(clone(offer) as never, eng.catalog as never, { ...opts, nestedSheets } as never)) as AnyRec;
  if (eng.warnings.length) {
    out.avertizari = [...eng.warnings, ...(Array.isArray(out.avertizari) ? out.avertizari : [])];
    out.avertizariCatalog = [...eng.warnings];
  }
  return out;
}

/* ------------------------------ avertizarile de catalog ------------------------------ */
// Motorul repeta pe FIECARE corp avertizarea preturilor neactualizate si a cursului EUR lipsa (aceeasi cauza pentru tot
// proiectul): nu stau pe randuri, ci o data la proiect — preturile vechi din lista lor (stalePrices), nu din text.
// Aceleasi expresii ca vederea serverului (quoting-workspace.view.ts); textele vin din engine.js (calculeazaCorp).
const STALE_PRICES = /^\d+ (preț neactualizat|prețuri neactualizate) de peste \d+ de zile/;
const EUR_RATE_MISSING = /^(Corpul folosește|Elementele camerei folosesc) articole (cu preț )?în EUR, dar cursul EUR/;
export const isStalePriceWarning = (w: string) => STALE_PRICES.test(w);
export const isCatalogWideWarning = (w: string) => STALE_PRICES.test(w) || EUR_RATE_MISSING.test(w);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((w): w is string => typeof w === 'string') : []);
const unique = (xs: string[]) => [...new Set(xs)];

function material(m: unknown, glass = false): WorkspaceCabinetView['carcass'] {
  if (!m || typeof m !== 'object') return null;
  const r = m as AnyRec;
  const id = str(r.id);
  if (!id) return null;
  const kind: MaterialKind = glass ? 'GLASS' : r.fel === 'mdf' ? 'MDF' : r.fel === 'produs' ? 'PRODUCT' : 'PAL';
  return { id, name: str(r.nume) ?? id, kind };
}

// frontul corpului = materialul cu cea mai mare arie de front (frontPeMaterial are suprascrierile pe front / componenta
// aplicate), ca eticheta, grupa si pretul sa spuna acelasi lucru; fara piese de front → null (aceeasi regula ca serverul)
// aria de sticla a corpului (m²): din rezultat (arii.sticla) sau din piese
export function glassAreaOf(r: AnyRec): number {
  const fromResult = num((r.arii as AnyRec | undefined)?.sticla);
  if (fromResult > 0) return fromResult;
  return arr(r.panouri)
    .filter((p) => p.mat === 'sticla')
    .reduce((s, p) => s + (num(p.l1) * num(p.l2) * (num(p.buc) || 1)) / 1e6, 0);
}

// piesele de front care imbraca corpul (panoul de capat, umplerea, plinta, cornisa) nu sunt frontul lui
const CLADDING_COMPONENTS = new Set(['END_PANEL', 'FILLER', 'PLINTH', 'CORNICE']);
// cea mai mare arie pe material a fronturilor proprii (usi, fronturi de sertar …), fara imbracaminte
function largestOwnFrontArea(r: AnyRec): number {
  const byMaterial = new Map<string, number>();
  for (const p of arr(r.panouri)) {
    if (p.mat !== 'front' || CLADDING_COMPONENTS.has(String(p.component ?? ''))) continue;
    const k = String(p.materialId ?? '');
    byMaterial.set(k, (byMaterial.get(k) ?? 0) + (num(p.l1) * num(p.l2) * (num(p.buc) || 1)) / 1e6);
  }
  return Math.max(0, ...byMaterial.values());
}

// frontul corpului = materialul cu cea mai mare arie de front; usile de sticla se compara cu fronturile proprii (un corp cu
// usi de sticla si laterala vazuta / umplere din PAL e „sticla”, nu PAL: glass-door-with-visible-side-tagged-pal)
export function frontMaterialOf(r: AnyRec): WorkspaceCabinetView['front'] {
  const pieces = arr(r.panouri);
  const hasFront = pieces.some((p) => p.mat === 'front');
  const glass = glassAreaOf(r);
  if (!hasFront) return glass > 0 || pieces.some((p) => p.mat === 'sticla') ? material(r.matFront, true) : null;
  let best: AnyRec | null = null;
  for (const f of Object.values((r.frontPeMaterial ?? {}) as Record<string, unknown>)) {
    if (!f || typeof f !== 'object') continue;
    const e = f as AnyRec;
    if (!best || num(e.arie) > num(best.arie)) best = e;
  }
  // usile de sticla sunt frontul corpului cand acopera cel putin cat fronturile proprii din alt material (laterala vazuta
  // si umplerea nu conteaza: imbraca corpul)
  if (glass > 0 && glass >= largestOwnFrontArea(r)) return material(r.matFront, true);
  return best ? material({ id: best.id, nume: best.nume, fel: best.fel }) : material(r.matFront);
}

export function zoneOfResult(r: AnyRec): CabinetZone {
  if (isFurnitureShape(r.forma)) return 'furniture';
  if (r.forma === 'front' || r.forma === 'panou') return 'panel';
  if (r.zona === 'frontUpper') return 'wall';
  if (r.zona === 'frontTall') return 'tall';
  return 'base';
}

// desenul = layoutFromResult pe rezultatul care a dat pretul, cu alegerile corpului (balamale, sertare sus / jos), deci corpul
// care se gaureste; inaltimea = carcasa (campul „Inaltime”), soclul separat
function layoutOf(r: AnyRec, corp: unknown): WorkspaceCabinetLayout | null {
  try {
    const l = layoutFromResult(r as never, production.cabinetExtras(corp));
    const H = num(r.H) > 0 ? num(r.H) : num(l.height);
    return {
      width: num(l.width),
      height: H,
      base: Math.max(0, round2(num(l.height) - H)),
      depth: num(l.depth),
      approximate: Boolean(l.approximate),
      ...(l.mountMm !== undefined ? { mountMm: l.mountMm } : {}),
      panels: panelsOf(l.panels),
      // OR-Z: zonele care au intrat in pret (aceeasi forma ca pe server)
      zones: l.zones
        ? {
            columns: l.zones.columns.map((c) => ({
              x0: num(c.x0),
              x1: num(c.x1),
              cells: c.cells.map((z) => ({ y0: num(z.y0), y1: num(z.y1), type: String(z.type), fill: str(z.fill), count: num(z.count) })),
            })),
          }
        : null,
    };
  } catch {
    return null;
  }
}

function panelsOf(list: ReturnType<typeof layoutFromResult>['panels']): WorkspacePanel[] {
  return list.map((p) => ({
    role: String(p.role),
    name: String(p.name ?? ''),
    component: str(p.component),
    kind: String(p.mat),
    materialId: str(p.materialId),
    x: num(p.x),
    y: num(p.y),
    z: num(p.z),
    w: num(p.w),
    h: num(p.h),
    d: num(p.d),
    normal: String(p.normal),
    hinge: str(p.hinge),
  }));
}

const line = (x: AnyRec, withPrice: boolean): WorkspaceLine => ({
  name: str(x.nume) ?? '',
  code: str(x.cod),
  role: str(x.role),
  count: num(x.buc),
  unit: str(x.um),
  length: typeof x.lungime === 'number' ? x.lungime : null,
  ...(withPrice ? { unitPrice: num(x.pret), value: num(x.val) } : {}),
});

// un rand {corp, r, q} din rezultatul motorului → vederea completa (cu costuri), pentru cine le vede
export function viewerCabinetView(row: AnyRec): WorkspaceCabinetView | null {
  const corp = row.corp as AnyRec | undefined;
  const r = row.r as AnyRec | undefined;
  const cabinetId = str(corp?.id);
  if (!cabinetId || !r) return null;
  const costuri = (r.costuri ?? {}) as AnyRec;
  const manopera = (r.manopera ?? {}) as { A?: { ore?: number; valoare?: number }; B?: { value?: number }; pricedBy?: string };
  return {
    cabinetId,
    quantity: num(row.q) || 1,
    zone: zoneOfResult(r),
    carcass: material(r.matCorp),
    front: frontMaterialOf(r),
    layout: layoutOf(r, corp),
    warnings: strings(r.avertizari).filter((w) => !isCatalogWideWarning(w)),
    workHours: round2(num(r.ore)),
    contents: {
      pieces: arr(r.panouri).map((p) => ({
        name: str(p.nume) ?? '',
        role: str(p.role),
        kind: String(p.mat ?? ''),
        materialId: str(p.materialId),
        length: num(p.l1),
        width: num(p.l2),
        count: num(p.buc),
        edges: p.muchii && typeof p.muchii === 'object' ? Object.fromEntries(Object.entries(p.muchii as AnyRec).map(([k, v]) => [k, String(v ?? '')])) : null,
      })),
      hardware: arr(r.liniiFeronerie).map((x) => line(x, true)),
      consumables: arr(r.liniiConsumabile).map((x) => line(x, true)),
      products: arr(r.liniiProduse).map((x) => line(x, true)),
    },
    toComplete: !!(r.produs && typeof r.produs === 'object' && (r.produs as AnyRec).deCompletat === true),
    sale: round2(num(costuri.vanzare)),
    cost: { total: round2(num(costuri.total)), materials: round2(num(costuri.materiale)), hardware: round2(num(costuri.feronerie) + num(costuri.consumabile)), labour: round2(num(costuri.manopera)) },
    hours: { a: num(manopera.A?.ore ?? r.ore), aValue: round2(num(manopera.A?.valoare)), bValue: round2(num(manopera.B?.value)), pricedBy: String(manopera.pricedBy ?? 'A') },
  };
}

function viewerTotals(t: AnyRec): WorkspaceTotals {
  return {
    products: round2(num(t.produse)),
    discount: round2(num(t.discount)),
    afterDiscount: round2(num(t.dupaDiscount)),
    installation: round2(num(t.montaj)),
    transport: round2(num(t.transport)),
    net: round2(num(t.net)),
    vat: round2(num(t.tva)),
    final: round2(num(t.final)),
    cost: round2(num(t.cost)),
    hours: num(t.ore),
  };
}

const stalePricesOf = (v: unknown): StalePrice[] => arr(v).map((p) => ({ id: String(p.id ?? ''), name: String(p.nume ?? p.name ?? ''), days: num(p.zile ?? p.days) }));

// avertizarile proiectului din totalurile motorului: ale ofertei si ale catalogului (totals.avertizari), ale camerelor si
// cele de catalog repetate pe corpuri (cursul EUR), fiecare o data, fara textul preturilor vechi
function viewerProjectWarnings(totals: AnyRec): string[] {
  const rows = arr(totals.rezultate).flatMap((x) => strings((x.r as AnyRec | undefined)?.avertizari).filter(isCatalogWideWarning));
  const rooms = Object.values((totals.camereCalc ?? {}) as Record<string, unknown>).flatMap((c) => strings((c as AnyRec | null)?.avertizari));
  return unique([...strings(totals.avertizari), ...rows, ...rooms]).filter((w) => !isStalePriceWarning(w));
}

// totalurile motorului (calculul local sau /calculate pentru cine vede costurile) → forma interfetei
export function pricingFromTotals(totals: AnyRec, source: 'local' | 'server', engineVersion: string, draftKey: string, usedSavedDraft = false): WorkspacePricing {
  return {
    source,
    engineVersion,
    totals: viewerTotals(totals),
    cabinets: arr(totals.rezultate)
      .map(viewerCabinetView)
      .filter((x): x is WorkspaceCabinetView => x !== null),
    warnings: strings(totals.avertizari),
    draftKey,
    projectWarnings: viewerProjectWarnings(totals),
    stalePrices: stalePricesOf(totals.preturiVechi),
    workHours: round2(num(totals.ore)),
    usedSavedDraft,
    toComplete: arr(totals.deCompletat).map((p) => ({ cabinetId: String(p.corpId ?? ''), name: String(p.nume ?? '') })),
  };
}

// raspunsul /calculate (oricare forma) → forma interfetei
// serverul a ignorat ciorna trimisa (doar citire): rezultatul e al ciornei salvate
export function pricingFromResponse(res: CalculateViewerResponse | CalculateSalesResponse, draftKey: string): WorkspacePricing {
  const usedSavedDraft = res.usedSavedDraft === true;
  const key = usedSavedDraft ? 'saved' : draftKey;
  if ('totals' in res) return pricingFromTotals(res.totals, 'server', res.engineVersion, key, usedSavedDraft);
  const sale = new Map(res.sales.cabinets.map((c) => [c.cabinetId, c.sale]));
  return {
    source: 'server',
    engineVersion: res.engineVersion,
    totals: res.sales.totals,
    cabinets: (res.cabinets ?? []).map((c) => ({ ...c, warnings: strings(c.warnings).filter((w) => !isCatalogWideWarning(w)), workHours: num(c.workHours), zone: c.zone ?? 'base', sale: sale.get(c.cabinetId) ?? null })),
    warnings: res.sales.warnings ?? [],
    draftKey: key,
    projectWarnings: unique([...strings(res.sales.warnings), ...strings(res.projectWarnings)]).filter((w) => !isStalePriceWarning(w)),
    stalePrices: stalePricesOf(res.sales.stalePrices),
    workHours: round2(num(res.workHours)),
    usedSavedDraft,
    toComplete: arr(res.sales.toComplete).map((p) => ({ cabinetId: String(p.cabinetId ?? ''), name: String(p.name ?? '') })),
  };
}

// cheia unei ciorne (pentru a sti daca un rezultat mai e al ciornei de acum)
export function draftKeyOf(draft: QuotingDraft | undefined): string {
  return draft ? JSON.stringify(draft) : '';
}
