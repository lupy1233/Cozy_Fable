import { draftEdit, isFurnitureShape, type ConstructionRules } from '@marketplace/pricing';
import { MAX_DRAFT_CABINETS, MAX_DRAFT_ROOMS, uniqueCabinetIds, type QuotingDraft } from '@marketplace/shared';
import type { CabinetZone, MaterialKind, QuotingCatalogItem, WorkspaceCabinetLayout, WorkspaceCabinetView } from './types';

// OR-4 — modelul spatiului de lucru: tipurile de corp (registrul motorului), zonele listei, operatiile pe ciorna
// (un corp, mai multe corpuri selectate) si gruparea pe material de front. Functii pure, testate separat.
// OR-7c: operatiile pure pe ciorna stau in @marketplace/pricing (`draftEdit`), ca serverul (chatul AI pe 3D) sa le aplice
// prin aceleasi functii; aici raman reexportate cu tipurile ciornei (QuotingDraft), plus ce tine de vederile listei.

export type DraftCabinet = QuotingDraft['corpuri'][number] & {
  // numele scris de om (sau venit din sablon); fara el, lista arata numele tipului
  nume?: string;
  optiuni?: Record<string, unknown>;
  palId?: string;
  palFrontId?: string;
  blatId?: string;
  bara?: boolean;
  inaltimeUsi?: number;
  latime2?: number;
  frontMaterials?: Record<string, unknown>;
};
export type CabinetTypeDef = draftEdit.CabinetTypeDef;
export type CabinetPatch = Partial<Omit<DraftCabinet, 'id' | 'optiuni'>> & { optiuni?: Record<string, unknown> };
export type RoomOrigin = draftEdit.RoomOrigin;
// regulile de constructie ale firmei (docs/23 §11), pentru corpul nou: cotele, usile, cutia de sertar. null = ale platformei de dinainte
export type OwnRules = ConstructionRules | null | undefined;
export type Zone = CabinetZone;

export const {
  CABINET_TYPE_DEFS, ROOM_TYPE_DEFS, POSITION_OPTIONS, COUNT_FIELDS, OPTION_DEFAULTS, ZONES, TALL_TYPE_MIN_MM, ROOM_ORIGIN_KEY,
  isKnownType, typeDef, allowedOptions, newId, fieldMeaning, scalarRoomOptions, roomAccepts,
} = draftEdit;
export const zoneOf = draftEdit.zoneOf as (c: Pick<DraftCabinet, 'tip'>) => Zone;
export const zoneOfCabinet = (c: DraftCabinet, view: WorkspaceCabinetView | undefined): Zone => view?.zone ?? zoneOf(c);
export const newCabinet = draftEdit.newCabinet as (tip: string, id?: string, own?: OwnRules) => DraftCabinet;
export const clearFrontOverrides = draftEdit.clearFrontOverrides as unknown as (c: DraftCabinet) => DraftCabinet;
export const updateCabinet = draftEdit.updateCabinet as unknown as (draft: QuotingDraft, id: string, patch: CabinetPatch, own?: OwnRules) => QuotingDraft;
export const bulkUpdate = draftEdit.bulkUpdate as unknown as (draft: QuotingDraft, ids: ReadonlySet<string>, patch: CabinetPatch, own?: OwnRules) => QuotingDraft;
export const disposableRoom = draftEdit.disposableRoom as unknown as (room: QuotingDraft['camere'][number]) => boolean;
export const removeCabinets = draftEdit.removeCabinets as unknown as (draft: QuotingDraft, ids: ReadonlySet<string>) => QuotingDraft;
export const preferredRoom = draftEdit.preferredRoom as unknown as (draft: QuotingDraft, tip: string, activeId: string | null | undefined) => string | undefined;
export const cabinetNeedsRoomOverLimit = draftEdit.cabinetNeedsRoomOverLimit as unknown as (draft: QuotingDraft, tip: string, roomId?: string) => boolean;
export const addCabinet = draftEdit.addCabinet as unknown as (draft: QuotingDraft, tip: string, roomId?: string, own?: OwnRules) => { draft: QuotingDraft; id: string | null };
export const duplicateCabinet = draftEdit.duplicateCabinet as unknown as (draft: QuotingDraft, id: string) => { draft: QuotingDraft; id: string | null };

// rezultatele calculului pe corp, pentru ciorna afisata: un corp al carui tip s-a schimbat de la calcul ia zona dupa
// tipul nou (altfel ramane in grupa veche pana vine pretul: stale-zone-after-retype); restul raman cum le-a dat motorul
export function viewsForDraft(cabinets: WorkspaceCabinetView[], draft: QuotingDraft | undefined, priced: QuotingDraft | null): Map<string, WorkspaceCabinetView> {
  const pricedTip = new Map((priced?.corpuri ?? []).map((c) => [c.id, c.tip]));
  const nowTip = new Map((draft?.corpuri ?? []).map((c) => [c.id, c]));
  return new Map(
    cabinets.map((v) => {
      const c = nowTip.get(v.cabinetId) as DraftCabinet | undefined;
      const was = pricedTip.get(v.cabinetId);
      return [v.cabinetId, c && was !== undefined && was !== c.tip ? { ...v, zone: zoneOf(c) } : v] as [string, WorkspaceCabinetView];
    }),
  );
}

// id-uri de corp duplicate (proiecte vechi, clienti API): lista, desenul si editarile ar lovi doua corpuri deodata. Al
// doilea (si urmatoarele) primeste id-ul cu sufix (~2, ~3 …), DETERMINIST — acelasi ca pe server (uniqueCabinetIds din
// shared), deci doi membri, doua file si calculul vad aceleasi id-uri fara nicio scriere; fara duplicate, acelasi obiect.
export function dedupeCabinetIds(draft: QuotingDraft): QuotingDraft {
  return uniqueCabinetIds(draft);
}

// limitele ciornei vin din schema (@marketplace/shared, runda 1 2a: o singura sursa); peste ele salvarea e refuzata, deci
// adaugarile se opresc inainte
export { MAX_DRAFT_CABINETS, MAX_DRAFT_ROOMS };

/* ------------------------------ materialele ------------------------------ */
export function materialKindOf(item: Pick<QuotingCatalogItem, 'group'> | undefined): MaterialKind {
  if (!item) return 'PAL';
  if (item.group === 'MDF_FINISHED') return 'MDF';
  if (item.group === 'GLASS') return 'GLASS';
  return 'PAL';
}

// materialul de front al unui corp: din rezultatul motorului (ce s-a calculat), altfel din ciorna (corp, apoi proiect)
// NONE = corp fara fronturi (modul deschis, cuier, birou): nu poarta eticheta si nici grupa unui front pe care nu-l are
export type FrontKind = MaterialKind | 'NONE';
export interface FrontInfo {
  id: string | null;
  name: string | null;
  kind: FrontKind;
  colorHex: string | null;
}

// cu calcul: frontul cu cea mai mare arie din rezultat (cu suprascrierile aplicate) sau NONE; fara calcul: din ciorna
export function frontOf(c: DraftCabinet, draft: QuotingDraft, view: WorkspaceCabinetView | undefined, catalog: Map<string, QuotingCatalogItem>): FrontInfo {
  // OR-P: produsul cumparat are eticheta lui (numele produsului); piesele din placi fara fronturi arata materialul corpului
  const forma = typeDef(c.tip).forma;
  if (forma === 'produs') {
    const id = view?.carcass?.id ?? (typeof c.produsId === 'string' && c.produsId ? c.produsId : null);
    return { id, name: view?.carcass?.name ?? (id ? (catalog.get(id)?.name ?? null) : null), kind: 'PRODUCT', colorHex: null };
  }
  if (isFurnitureShape(forma) && (!view || view.front === null)) {
    const cc = carcassOf(c, draft, view, catalog);
    return { id: cc.id, name: cc.name, kind: materialKindOf(cc.id ? catalog.get(cc.id) : undefined), colorHex: cc.colorHex };
  }
  if (view && view.front === null) return { id: null, name: null, kind: 'NONE', colorHex: null };
  const fromView = view?.front;
  const id = fromView?.id ?? c.palFrontId ?? draft.materiale?.palFrontId ?? null;
  const item = id ? catalog.get(id) : undefined;
  const glass = !fromView && Boolean(c.optiuni?.sticla) && zoneOf(c) === 'wall';
  const kind: MaterialKind = glass ? 'GLASS' : (fromView?.kind ?? materialKindOf(item));
  return { id, name: fromView?.name ?? item?.name ?? null, kind, colorHex: item?.colorHex ?? null };
}

export function carcassOf(c: DraftCabinet, draft: QuotingDraft, view: WorkspaceCabinetView | undefined, catalog: Map<string, QuotingCatalogItem>) {
  const id = view?.carcass?.id ?? c.palId ?? draft.materiale?.palId ?? null;
  const item = id ? catalog.get(id) : undefined;
  return { id, name: view?.carcass?.name ?? item?.name ?? null, colorHex: item?.colorHex ?? null };
}

// feroneria principala a corpului: balamale / glisiere / sistemul usilor glisante, altfel prima linie
const MAIN_HARDWARE_ROLES = ['HINGE', 'HINGE_PUSH', 'HINGE_CORNER', 'DRAWER_BOX_SYSTEM', 'DRAWER_BALL_SLIDE', 'SLIDING_DOOR_SET', 'LIFT_PISTON', 'PUSH_OPENER'];
export function mainHardware(view: WorkspaceCabinetView | undefined): { name: string; count: number } | null {
  const lines = view?.contents.hardware ?? [];
  for (const role of MAIN_HARDWARE_ROLES) {
    const l = lines.find((x) => x.role === role);
    if (l) return { name: l.name, count: l.count };
  }
  return lines[0] ? { name: lines[0].name, count: lines[0].count } : null;
}

/* ------------------------------ gruparea ------------------------------ */
export interface CabinetGroup {
  key: string;
  zone?: Zone;
  front?: FrontInfo;
  ids: string[];
  // vanzarea grupului (pe bucata × cantitate); null cand calculul lipseste pentru un corp
  subtotal: number | null;
  // bucatile grupului (cantitatile insumate): fiecare vanzare pe bucata e rotunjita la bani
  units?: number;
}

const unitsOf = (c: DraftCabinet, view: WorkspaceCabinetView | undefined) => view?.quantity || c.cantitate || 1;
export const saleOf = (c: DraftCabinet, view: WorkspaceCabinetView | undefined) => (view && view.sale !== null ? view.sale * unitsOf(c, view) : null);

function addSale(acc: number | null, v: number | null): number | null {
  return acc === null || v === null ? null : Math.round((acc + v) * 100) / 100;
}

/* „Produse” = corpurile + ce nu tine de un corp anume: blatul si elementele camerei (plinta, cornisa, LED …), plusul
   pentru placi intregi si liniile extra. Diferenta se arata separat, la bani (2 zecimale, ca subtotalurile afisate sa se
   adune exact la total); null cat timp un corp n-are inca pret. Fara rotunjire de pret (pasul 0), vanzarea pe bucata e
   rotunjita la bani, deci fiecare bucata poate abate cu cel mult 0,005: o diferenta sub aceasta toleranta nu e un rand
   (fara „±0,01” fantoma: rounding-step-zero-phantom-closing-row) */
export function otherLinesSale(products: number | null | undefined, groups: CabinetGroup[]): number | null {
  if (products == null || !Number.isFinite(products) || groups.some((g) => g.subtotal == null)) return null;
  const rest = Math.round((products - groups.reduce((s, g) => s + (g.subtotal ?? 0), 0)) * 100) / 100;
  const tolerance = 0.005 * Math.max(1, groups.reduce((s, g) => s + (g.units ?? g.ids.length), 0)) + 1e-9;
  return Math.abs(rest) <= tolerance ? 0 : rest;
}

export function groupByZone(draft: QuotingDraft, views: Map<string, WorkspaceCabinetView>): CabinetGroup[] {
  return ZONES.map((zone) => {
    const items = (draft.corpuri as DraftCabinet[]).filter((c) => zoneOfCabinet(c, views.get(c.id)) === zone);
    return {
      key: zone,
      zone,
      ids: items.map((c) => c.id),
      subtotal: items.reduce<number | null>((s, c) => addSale(s, saleOf(c, views.get(c.id))), 0),
      units: items.reduce((s, c) => s + unitsOf(c, views.get(c.id)), 0),
    };
  }).filter((g) => g.ids.length > 0);
}

export function groupByFront(draft: QuotingDraft, views: Map<string, WorkspaceCabinetView>, catalog: Map<string, QuotingCatalogItem>): CabinetGroup[] {
  const groups = new Map<string, CabinetGroup>();
  for (const c of draft.corpuri as DraftCabinet[]) {
    const front = frontOf(c, draft, views.get(c.id), catalog);
    const key = `${front.kind}:${front.id ?? '-'}`;
    const g = groups.get(key) ?? { key, front, ids: [], subtotal: 0, units: 0 };
    g.ids.push(c.id);
    g.subtotal = addSale(g.subtotal, saleOf(c, views.get(c.id)));
    g.units = (g.units ?? 0) + unitsOf(c, views.get(c.id));
    groups.set(key, g);
  }
  return [...groups.values()];
}

/* ------------------------------ desenul cat asteapta pretul ------------------------------ */
// Desenul vine din calcul. Cat calculul asteapta (pauza bugetului, Retry-After dupa 429), cotele din ciorna se schimba
// deja: desenul ultimului calcul se intinde la cotele ciornei (latime, inaltimea carcasei, adancime) si se marcheaza
// aproximativ — doar pretul asteapta (drawing-lags-draft-during-wait). Soclul / picioarele raman. Runda 3 (R3-7,
// drawing-count-change-shown-as-exact), ca in docs/19:
//  - alt tip sau alt numar de usi / sertare / polite decat la calcul → fara desen („Se calculează desenul…”) pana vine
//    calculul (desenul vechi ar arata alt corp);
//  - orice alta schimbare a corpului (deschiderea, sticla, inaltimea usilor, fronturile, materialele…) sau doar cotele →
//    desenul vechi (intins la cote), marcat „Desen aproximativ”. Marcajul in plus e inofensiv; lipsa lui era greseala.
// Nu schimba desenul: id-ul, numele si cantitatea.
export type DrawingState = { layout: WorkspaceCabinetLayout | null; stale: boolean };
const DRAWING_NEUTRAL = new Set(['id', 'nume', 'cantitate', 'latime', 'inaltime', 'adancime']);
function otherChanges(priced: DraftCabinet, cabinet: DraftCabinet): boolean {
  const a = priced as unknown as Record<string, unknown>;
  const b = cabinet as unknown as Record<string, unknown>;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (DRAWING_NEUTRAL.has(k)) continue;
    if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) return true;
  }
  return false;
}
export function layoutForDraft(layout: WorkspaceCabinetLayout | null | undefined, cabinet: DraftCabinet, priced: DraftCabinet | undefined): DrawingState {
  if (!layout) return { layout: null, stale: false };
  if (priced && priced.tip !== cabinet.tip) return { layout: null, stale: true };
  const w = Number(cabinet.latime) > 0 ? Number(cabinet.latime) : layout.width;
  const h = Number(cabinet.inaltime) > 0 ? Number(cabinet.inaltime) : layout.height;
  const d = Number(cabinet.adancime) > 0 ? Number(cabinet.adancime) : layout.depth;
  if (priced && COUNT_FIELDS.some((k) => Number(priced[k] ?? 0) !== Number(cabinet[k] ?? 0))) return { layout: null, stale: true };
  const other = priced ? otherChanges(priced, cabinet) : false;
  if (Math.abs(w - layout.width) < 0.5 && Math.abs(h - layout.height) < 0.5 && Math.abs(d - layout.depth) < 0.5)
    return other ? { layout: { ...layout, approximate: true }, stale: true } : { layout, stale: false };
  if (!(layout.width > 0 && layout.height > 0 && layout.depth > 0)) return { layout, stale: true };
  const sx = w / layout.width;
  const sy = h / layout.height;
  const sz = d / layout.depth;
  const base = Math.max(0, layout.base ?? 0);
  const panels = layout.panels.map((p) => {
    // piesele de sub carcasa (soclu, picioare) pastreaza inaltimea; restul se intind de la soclu in sus
    const above = p.y - p.h / 2 >= base - 0.5;
    return {
      ...p,
      x: p.x * sx,
      w: p.w * sx,
      z: p.z * sz,
      d: p.d * sz,
      ...(above ? { y: base + (p.y - base) * sy, h: p.h * sy } : {}),
    };
  });
  return { layout: { ...layout, width: w, height: h, depth: d, approximate: true, panels }, stale: true };
}
