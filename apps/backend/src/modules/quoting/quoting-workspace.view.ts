import { hasMoneyAmount, isFurnitureShape, layoutFromResult, production, type CabinetLayout } from '@marketplace/pricing';

type AnyRec = Record<string, unknown>;

// OR-4 — ce primeste, pe fiecare corp, cine nu are QUOTING_COSTS_VIEW (spatiul de lucru, raspunsul lui /calculate):
// desenul frontului (aceleasi cifre ca pretul: layoutFromResult pe rezultatul care a dat pretul, adica layoutCabinet),
// avertizarile fara sume de bani, „ce intra” (piese, feronerie, consumabile) fara preturi si orele de manopera.
// Totul e construit pe liste de campuri permise: un camp nou al motorului nu ajunge aici fara sa fie adaugat de mana.
// D-OR-18 (hotarat de PO, 2026-12-11, „Vizibile, fara lei”): angajatul vede ORELE (modelul A, pe corp si pe proiect),
// niciodata o suma de manopera (nici valoarea A, nici valoarea B — modelul B e o suma in lei, fara ore —, nici tariful).
// Cheia e `workHours`: testul OR-3 interzice cheia `hours` in raspunsurile angajatului (montajul pe ore, D-OR-15).

// aceeasi regula ca salesOfferView (hasMoneyAmount): o avertizare cu o suma de bani nu ajunge la angajat

// avertizarile catalogului pe care motorul le repeta pe fiecare corp (aceeasi cauza pentru tot proiectul): nu se arata
// pe randuri, ci o singura data la nivelul proiectului. Preturile neactualizate se arata din lista lor (stalePrices /
// preturiVechi), nu din text; cursul EUR lipsa se arata o data. Textele vin din motor (engine.js, calculeazaCorp).
const STALE_PRICES = /^\d+ (preț neactualizat|prețuri neactualizate) de peste \d+ de zile/;
const EUR_RATE_MISSING = /^(Corpul folosește|Elementele camerei folosesc) articole (cu preț )?în EUR, dar cursul EUR/;
export const isStalePriceWarning = (w: string) => STALE_PRICES.test(w);
export const isCatalogWideWarning = (w: string) => STALE_PRICES.test(w) || EUR_RATE_MISSING.test(w);

// OR-P: PRODUCT = eticheta unui produs cumparat (numele produsului, fara pret)
export type WorkspaceMaterialKind = 'PAL' | 'MDF' | 'GLASS' | 'PRODUCT';
// zonele listei, ca zona motorului (docs/19 §9.6: superior → sus, tipul mai inalt de 1500 mm → coloane), plus panourile
// OR-P: furniture = piesele fara corp (pat, masa, banca, taburet, oglinda, produsele cumparate)
export type WorkspaceZone = 'base' | 'wall' | 'tall' | 'panel' | 'furniture';

export interface WorkspacePanel {
  role: string;
  name: string;
  component: string | null;
  // corp / front / pfl / sticla / blat (campul `mat` al motorului, redenumit: `mat` e cheie de cost in testele OR-3)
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

export interface WorkspaceCabinetLayout {
  width: number;
  // inaltimea carcasei (aceeasi cu campul „Inaltime”); soclul / picioarele de sub ea sunt in `base`
  height: number;
  base: number;
  depth: number;
  approximate: boolean;
  // docs/23 §11: la cat de podea prinde firma un corp suspendat fara inaltime scrisa (lipsa = WALL_MOUNT_DEFAULT_MM)
  mountMm?: number;
  panels: WorkspacePanel[];
  // OR-Z: zonele corpului care au intrat in pret (interiorul liber, coordonatele desenului); null = corp fara zone
  zones: WorkspaceZones | null;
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

export interface WorkspaceMaterial {
  id: string;
  name: string;
  kind: WorkspaceMaterialKind;
}

export interface WorkspacePiece {
  name: string;
  role: string | null;
  kind: string;
  materialId: string | null;
  length: number;
  width: number;
  count: number;
  edges: Record<string, string> | null;
}

export interface WorkspaceLine {
  name: string;
  code: string | null;
  role: string | null;
  count: number;
  unit: string | null;
  length: number | null;
}

export interface WorkspaceCabinetView {
  cabinetId: string;
  quantity: number;
  zone: WorkspaceZone;
  carcass: WorkspaceMaterial | null;
  // null = corpul nu are fronturi (modul deschis, cuier, birou)
  front: WorkspaceMaterial | null;
  layout: WorkspaceCabinetLayout | null;
  warnings: string[];
  // orele modelului A pe o bucata (D-OR-18)
  workHours: number;
  // OR-P: products = produsul cumparat (fara pret); toComplete = produsul nu are pret (oferta nu se trimite clientului)
  contents: { pieces: WorkspacePiece[]; hardware: WorkspaceLine[]; consumables: WorkspaceLine[]; products: WorkspaceLine[] };
  toComplete: boolean;
}

// partea de proiect a raspunsului pentru angajat, langa `sales` (salesOfferView, neschimbat)
export interface WorkspaceProjectView {
  cabinets: WorkspaceCabinetView[];
  // avertizarile camerelor (blat, cornisa, LED …) si cele de catalog repetate pe corpuri, o singura data, fara sume
  projectWarnings: string[];
  // orele modelului A pe tot proiectul (corpuri × cantitate + elementele camerelor), D-OR-18
  workHours: number;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.length ? v : null);
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const numOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const arr = (v: unknown): AnyRec[] => (Array.isArray(v) ? v.filter((x): x is AnyRec => !!x && typeof x === 'object') : []);
const round2 = (n: number) => Math.round(n * 100) / 100;
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((w): w is string => typeof w === 'string') : []);

function material(m: unknown, glass = false): WorkspaceMaterial | null {
  if (!m || typeof m !== 'object') return null;
  const r = m as AnyRec;
  const id = str(r.id);
  if (!id) return null;
  const kind: WorkspaceMaterialKind = glass ? 'GLASS' : r.fel === 'mdf' ? 'MDF' : r.fel === 'produs' ? 'PRODUCT' : 'PAL';
  return { id, name: str(r.nume) ?? id, kind };
}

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

// frontul corpului = materialul cu cea mai mare arie de front (frontPeMaterial: fronturile pe material, cu suprascrierile
// pe front / componenta aplicate), ca eticheta, grupa si pretul sa spuna acelasi lucru; fara piese de front → null.
// Usile de sticla se compara cu fronturile proprii: sticla + laterala vazuta / umplere din PAL = „sticla” (runda 2, G10)
export function frontMaterialOf(r: AnyRec): WorkspaceMaterial | null {
  const pieces = arr(r.panouri);
  const hasFront = pieces.some((p) => p.mat === 'front');
  const glass = glassAreaOf(r);
  const hasGlass = glass > 0 || pieces.some((p) => p.mat === 'sticla');
  if (!hasFront) return hasGlass ? material(r.matFront, true) : null;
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

export function zoneOfResult(r: AnyRec): WorkspaceZone {
  if (isFurnitureShape(r.forma)) return 'furniture';
  if (r.forma === 'front' || r.forma === 'panou') return 'panel';
  if (r.zona === 'frontUpper') return 'wall';
  if (r.zona === 'frontTall') return 'tall';
  return 'base';
}

export function workspaceLayout(l: CabinetLayout | null, carcassHeight?: number): WorkspaceCabinetLayout | null {
  if (!l) return null;
  const H = typeof carcassHeight === 'number' && carcassHeight > 0 ? carcassHeight : num(l.height);
  return {
    width: num(l.width),
    height: H,
    base: Math.max(0, round2(num(l.height) - H)),
    depth: num(l.depth),
    approximate: Boolean(l.approximate),
    ...(l.mountMm !== undefined ? { mountMm: l.mountMm } : {}),
    panels: (l.panels ?? []).map((p) => ({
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
    })),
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
}

function line(x: AnyRec): WorkspaceLine {
  return { name: str(x.nume) ?? '', code: str(x.cod), role: str(x.role), count: num(x.buc), unit: str(x.um), length: numOrNull(x.lungime) };
}

function safeLayout(r: AnyRec, corp: AnyRec | undefined): CabinetLayout | null {
  try {
    return layoutFromResult(r as never, production.cabinetExtras(corp));
  } catch {
    // corp fara geometrie desenabila (ex. un rezultat partial): fara desen, restul ramane
    return null;
  }
}

// un rand din `rezultate` al motorului ({ corp, r, q }) → vederea fara costuri
export function workspaceCabinetView(row: AnyRec): WorkspaceCabinetView | null {
  const corp = row.corp as AnyRec | undefined;
  const r = row.r as AnyRec | undefined;
  const cabinetId = str(corp?.id);
  if (!cabinetId || !r) return null;
  return {
    cabinetId,
    quantity: num(row.q) || 1,
    zone: zoneOfResult(r),
    carcass: material(r.matCorp),
    front: frontMaterialOf(r),
    layout: workspaceLayout(safeLayout(r, corp), numOrNull(r.H) ?? undefined),
    warnings: strings(r.avertizari).filter((w) => !hasMoneyAmount(w) && !isCatalogWideWarning(w)),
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
      hardware: arr(r.liniiFeronerie).map(line),
      consumables: arr(r.liniiConsumabile).map(line),
      products: arr(r.liniiProduse).map(line),
    },
    toComplete: !!(r.produs && typeof r.produs === 'object' && (r.produs as AnyRec).deCompletat === true),
  };
}

// totalurile motorului (priceDraft) → lista pe corpuri, in ordinea ciornei
export function workspaceCabinetsView(totals: AnyRec): WorkspaceCabinetView[] {
  return arr(totals.rezultate)
    .map(workspaceCabinetView)
    .filter((x): x is WorkspaceCabinetView => x !== null);
}

// avertizarile la nivel de proiect care nu sunt in salesOfferView: ale camerelor si cele de catalog repetate pe corpuri
export function workspaceProjectWarnings(totals: AnyRec): string[] {
  const out = new Set<string>();
  for (const row of arr(totals.rezultate)) for (const w of strings((row.r as AnyRec | undefined)?.avertizari)) if (isCatalogWideWarning(w) && !isStalePriceWarning(w)) out.add(w);
  for (const room of Object.values((totals.camereCalc ?? {}) as Record<string, unknown>)) {
    for (const w of strings((room as AnyRec | null)?.avertizari)) if (!isStalePriceWarning(w)) out.add(w);
  }
  return [...out].filter((w) => !hasMoneyAmount(w));
}

export function workspaceProjectView(totals: AnyRec): WorkspaceProjectView {
  return { cabinets: workspaceCabinetsView(totals), projectWarnings: workspaceProjectWarnings(totals), workHours: round2(num(totals.ore)) };
}
