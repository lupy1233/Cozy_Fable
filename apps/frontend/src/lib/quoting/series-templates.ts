import { doorsForWidth, isFurnitureShape } from '@marketplace/pricing';
import { FURNITURE_INSTALL_HOURS_MAX, MAX_CABINET_COUNT, MAX_CABINET_FRONTS, cabinetProductionSchema, cabinetZonesSchema, cutAtCharBoundary, furniturePieceSchema, type QuotingDraft } from '@marketplace/shared';
import type { QuotingTemplateDto } from './types';
import {
  CABINET_TYPE_DEFS,
  MAX_DRAFT_CABINETS,
  MAX_DRAFT_ROOMS,
  ROOM_ORIGIN_KEY,
  ROOM_TYPE_DEFS,
  addCabinet,
  allowedOptions,
  cabinetNeedsRoomOverLimit,
  isKnownType,
  newCabinet,
  newId,
  scalarRoomOptions,
  typeDef,
  type DraftCabinet,
  type OwnRules,
  type RoomOrigin,
} from './workspace-model';

// OR-4 etapa 2a — „ce se pastreaza din aplicatia veche” (docs/20 OR-4, livrabilul 3): seria de latimi si sablonul de
// camera. Portate din comportamentul aplicatiei vechi (rapid.js: parseazaSerie, corpuriDinSerie, corpuriDinSablon), pe
// ciorna v3. Functii pure; interfata le cheama intr-o singura editare.

// limitele ciornei stau langa celelalte operatii pe ciorna (workspace-model); aici doar reexportate
export { MAX_DRAFT_CABINETS, MAX_DRAFT_ROOMS };

/* ------------------------------ seria ------------------------------ */
// ca in aplicatia veche: latimea intre 100 si 3.000 mm, cel mult 40 de corpuri intr-o serie
export const SERIES_MIN_MM = 100;
export const SERIES_MAX_MM = 3_000;
export const SERIES_MAX_PIECES = 40;

// erorile au cod si valori (textul e al interfetei, in limba paginii); aplicatia veche le scria direct in romana
export type SeriesError =
  | { code: 'EMPTY' }
  | { code: 'NOT_A_WIDTH'; token: string }
  | { code: 'WIDTH_OUT_OF_RANGE'; width: number; min: number; max: number }
  | { code: 'COUNT_OUT_OF_RANGE'; count: number; max: number }
  | { code: 'TOO_MANY'; count: number; max: number }
  | { code: 'DRAFT_FULL'; left: number; max: number }
  // runda 2 2a: corpurilor le-ar trebui o camera noua a tipului lor, iar proiectul are deja toate camerele
  | { code: 'ROOMS_FULL'; max: number };

/* „600 600 800” → trei corpuri; „3x600” → trei de 600; „2×450 800 900” → 450, 450, 800, 900. Separatori: spatiu, virgula,
   punct si virgula, plus; multiplicator x / X / ×; zecimale cu punct, rotunjite la mm (virgula separa latimile, ca in
   aplicatia veche). Cu orice eroare, nimic nu
   se adauga (ca in aplicatia veche: seria se corecteaza si se trimite din nou). */
export function parseSeries(text: string): { widths: number[]; errors: SeriesError[] } {
  const widths: number[] = [];
  const errors: SeriesError[] = [];
  const tokens = String(text ?? '')
    .split(/[\s,;+]+/)
    .filter(Boolean);
  if (tokens.length === 0) return { widths, errors: [{ code: 'EMPTY' }] };
  for (const token of tokens) {
    const m = /^(?:(\d+)\s*[x×X]\s*)?(\d+(?:[.,]\d+)?)$/.exec(token);
    if (!m) {
      errors.push({ code: 'NOT_A_WIDTH', token: token.slice(0, 40) });
      continue;
    }
    const count = m[1] ? parseInt(m[1], 10) : 1;
    const width = Math.round(parseFloat(m[2].replace(',', '.')));
    if (!(width >= SERIES_MIN_MM && width <= SERIES_MAX_MM)) {
      errors.push({ code: 'WIDTH_OUT_OF_RANGE', width, min: SERIES_MIN_MM, max: SERIES_MAX_MM });
      continue;
    }
    if (!(count >= 1 && count <= SERIES_MAX_PIECES)) {
      errors.push({ code: 'COUNT_OUT_OF_RANGE', count, max: SERIES_MAX_PIECES });
      continue;
    }
    // fara bucla de milioane de elemente: peste limita seria e oricum refuzata
    for (let i = 0; i < count && widths.length <= SERIES_MAX_PIECES; i++) widths.push(width);
  }
  if (widths.length > SERIES_MAX_PIECES) {
    const total = tokens.reduce((n, t) => {
      const m = /^(?:(\d+)\s*[x×X]\s*)?\d/.exec(t);
      return n + (m?.[1] ? parseInt(m[1], 10) : 1);
    }, 0);
    errors.push({ code: 'TOO_MANY', count: total, max: SERIES_MAX_PIECES });
  }
  return { widths: errors.length ? [] : widths, errors };
}

// corpurile seriei, de tipul ales, in camera tipului (ca addCabinet): latimea din serie, restul din tipul corpului. Fara
// nume scris in ciorna: lista arata numele tipului in limba paginii, iar latimea e pe rand (aplicatia veche scria
// „<tip> <latime>” in romana). Peste limita ciornei: nimic (eroarea DRAFT_FULL o arata interfata inainte). Runda 1: camera
// ceruta (a corpului deschis, cand e de tipul potrivit) are prioritate fata de prima camera a tipului (ca addCabinet).
export function addSeries(draft: QuotingDraft, tip: string, widths: readonly number[], roomId?: string, model?: DraftCabinet, own?: OwnRules): { draft: QuotingDraft; ids: string[] } {
  if (widths.length === 0 || draft.corpuri.length + widths.length > MAX_DRAFT_CABINETS) return { draft, ids: [] };
  const first = addCabinet(draft, tip, roomId, own);
  // nicio camera pentru tipul lor (limita de camere): nimic
  if (!first.id) return { draft, ids: [] };
  const cameraId = (first.draft.corpuri.at(-1) as DraftCabinet).cameraId;
  const corpuri = first.draft.corpuri.slice(0, -1);
  const ids: string[] = [];
  for (const width of widths) {
    const base = seriesCabinet(tip, width, own);
    const zoned = seriesZones(tip, model);
    // cu zone: nisa si usile suprapuse ale tipului nu se citesc (ca la pornirea zonelor in panou)
    const c: DraftCabinet = { ...base, cameraId, ...zoned, ...(zoned.zones ? { optiuni: { ...base.optiuni, usiStivuite: false, nisa: 0 } } : {}) };
    ids.push(c.id);
    corpuri.push(c);
  }
  return { draft: { ...first.draft, corpuri }, ids };
}

// un corp nou cu latimea din serie; cu regulile firmei, usile urmeaza latimea (o usa pana la …)
export function seriesCabinet(tip: string, width: number, own?: OwnRules): DraftCabinet {
  const base = newCabinet(tip, undefined, own);
  const doors = own && (base.usi ?? 0) > 0 && base.optiuni?.deschidere !== 'glisante' ? doorsForWidth(base.tip, width, own) : null;
  return { ...base, latime: width, ...(doors !== null ? { usi: doors } : {}) };
}

// OR-Z: corpul deschis de acelasi tip, cu zone, da zonele fiecarui corp din serie: coloanele fara latimi blocate (se impart
// egal pe latimea noua), inaltimile raman; campurile vechi golite, ca la pornirea zonelor in panou
function seriesZones(tip: string, model?: DraftCabinet): Partial<DraftCabinet> {
  const parsed = model && model.tip === tip ? cabinetZonesSchema.safeParse(model.zones) : null;
  if (!parsed?.success) return {};
  const zones = { columns: parsed.data.columns.map(({ widthMm: _w, ...col }) => JSON.parse(JSON.stringify(col)) as typeof col) };
  return { zones, usi: 0, sertare: 0, polite: 0, bara: false, inaltimeUsi: 0 };
}

// incap n corpuri noi? Cu tipul (si camera corpului deschis), si camera lor: un tip fara camera in proiect cere una noua
export function seriesFits(draft: QuotingDraft, n: number, tip?: string, roomId?: string): SeriesError | null {
  const left = MAX_DRAFT_CABINETS - draft.corpuri.length;
  if (n > left) return { code: 'DRAFT_FULL', left: Math.max(0, left), max: MAX_DRAFT_CABINETS };
  return tip && cabinetNeedsRoomOverLimit(draft, tip, roomId) ? { code: 'ROOMS_FULL', max: MAX_DRAFT_ROOMS } : null;
}

/* ------------------------------ sablonul de camera ------------------------------ */
// valorile permise ale optiunilor cu lista (aceleasi ca in panou)
export const OPTION_VALUES: Record<string, string[]> = {
  deschidere: ['balamale', 'push', 'glisante', 'fara'],
  tipSertar: ['bile', 'tandembox'],
  soclu: ['picioare', 'plinta', 'fara'],
  imbinare: ['', 'demontabil', 'confirmat'],
  // docs/23 §11: cum se inchide latura bifata ca vazuta; '' = dupa regula firmei
  vazutaCa: ['', 'masca', 'laterala'],
};
// optiunile camerei pe care le citeste motorul (OPTIUNI_CAMERA_IMPLICITE din motorul v2)
const ROOM_BOOL_OPTIONS = ['cornisa', 'bandouLed', 'blatPlacaIntreaga'] as const;
const ROOM_MEMBER_LISTS = ['cornisaMembri', 'ledMembri'] as const;
const MM_LIMIT = 20_000;

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const intIn = (v: unknown, min: number, max: number): number | undefined => (finite(v) && Number.isInteger(v) && v >= min && v <= max ? v : undefined);
const mmIn = (v: unknown): number | undefined => (finite(v) && v >= 1 && v <= MM_LIMIT ? Math.round(v) : undefined);

// o optiune a corpului din sablon: doar cele permise tipului, cu valoarea de felul implicitului (sablon vechi sau scris
// prin API: valori inventate nu intra in pret — ca curataOptiuni din aplicatia veche)
function cleanOptions(tip: string, base: Record<string, unknown>, raw: unknown): Record<string, unknown> {
  const out = { ...base };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  const allowed = new Set(allowedOptions(tip));
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!allowed.has(k) || !(Object.hasOwn(base, k) || OPTION_VALUES[k])) continue;
    const d = base[k];
    if (OPTION_VALUES[k]) {
      if (typeof v === 'string' && OPTION_VALUES[k].includes(v)) out[k] = v;
    } else if (typeof d === 'boolean') {
      if (typeof v === 'boolean') out[k] = v;
    } else if (typeof d === 'number') {
      if (finite(v) && v >= 0 && v <= MM_LIMIT) out[k] = v;
    }
  }
  return out;
}

// un corp din sablon: id nou, tipul cunoscut (altfel corp personalizat), cotele si bucatile valide, fara materiale (se iau
// din proiect, ca in aplicatia veche); orice alt camp scris prin API ramane pe dinafara
function cabinetFromTemplate(raw: Record<string, unknown>, cameraId: string): DraftCabinet {
  const tip = typeof raw.tip === 'string' && isKnownType(raw.tip) ? raw.tip : 'custom';
  const c = { ...newCabinet(tip), cameraId };
  const def = typeDef(tip);
  c.latime = mmIn(raw.latime) ?? c.latime;
  c.inaltime = mmIn(raw.inaltime) ?? c.inaltime;
  c.adancime = mmIn(raw.adancime) ?? c.adancime;
  if (def.dims.latime2) c.latime2 = mmIn(raw.latime2) ?? c.latime2;
  for (const k of ['usi', 'sertare', 'polite'] as const) {
    const n = intIn(raw[k], 0, MAX_CABINET_COUNT);
    if (n !== undefined) c[k] = n;
  }
  if (typeof raw.bara === 'boolean') c.bara = raw.bara;
  const hDoors = finite(raw.inaltimeUsi) && raw.inaltimeUsi >= 0 && raw.inaltimeUsi <= MM_LIMIT ? Math.round(raw.inaltimeUsi) : undefined;
  if (hDoors !== undefined) c.inaltimeUsi = hDoors;
  c.cantitate = intIn(raw.cantitate, 1, 1_000) ?? 1;
  // taiat fara sa rupa un emoji (o jumatate singura e refuzata la salvare)
  if (typeof raw.nume === 'string' && raw.nume.trim()) c.nume = cutAtCharBoundary(raw.nume.trim(), 120);
  c.optiuni = cleanOptions(tip, c.optiuni ?? {}, raw.optiuni);
  // fronturile pe bucati (inaltimile sertarelor etc.) raman; materialul lor nu (e al proiectului)
  // OR-Z: zonele sablonului (doar pe tipurile standard), fara materialul fronturilor pe compartiment
  const zones = (def.forma || 'standard') === 'standard' ? cabinetZonesSchema.safeParse(raw.zones) : null;
  if (zones?.success) {
    c.zones = { columns: zones.data.columns.map((col) => ({ ...col, cells: col.cells.map(({ frontMaterialId: _f, ...rest }) => rest) })) };
  }
  // OR-P: optiunile piesei fara corp si montajul produsului raman; produsul ales nu (e articolul catalogului de azi)
  if (isFurnitureShape(def.forma)) {
    const piece = furniturePieceSchema.safeParse(raw.piesa);
    if (piece.success && Object.keys(piece.data).length) c.piesa = piece.data;
    if (def.forma === 'produs' && typeof raw.montaj === 'boolean') c.montaj = raw.montaj;
    const ore = typeof raw.oreMontaj === 'number' && Number.isFinite(raw.oreMontaj) ? Math.min(FURNITURE_INSTALL_HOURS_MAX, Math.max(0, raw.oreMontaj)) : null;
    if (def.forma === 'produs' && ore !== null) c.oreMontaj = ore;
  }
  // docs/23: partea balamalelor si sertarele sus / jos tin de forma corpului, deci raman
  const production = cabinetProductionSchema.safeParse(raw.production);
  if (production.success && Object.keys(production.data).length) c.production = production.data;
  if (Array.isArray(raw.fronts)) {
    c.fronts = raw.fronts
      .filter((f): f is Record<string, unknown> => !!f && typeof f === 'object' && !Array.isArray(f))
      .slice(0, MAX_CABINET_FRONTS)
      .map(({ materialId: _m, ...rest }) => rest);
  }
  return c;
}

export type TemplateError = { code: 'TEMPLATE_EMPTY' } | { code: 'DRAFT_FULL'; left: number; max: number } | { code: 'ROOMS_FULL'; max: number };

export function templateFits(draft: QuotingDraft, template: Pick<QuotingTemplateDto, 'cabinets'>): TemplateError | null {
  const n = Array.isArray(template.cabinets) ? template.cabinets.length : 0;
  if (n === 0) return { code: 'TEMPLATE_EMPTY' };
  if (draft.camere.length >= MAX_DRAFT_ROOMS) return { code: 'ROOMS_FULL', max: MAX_DRAFT_ROOMS };
  return seriesFits(draft, n) as TemplateError | null;
}

/* sablonul aplicat: o camera noua (tipul si optiunile sablonului, cu numele lui) si corpurile lui, cu id-uri noi. Listele de
   corpuri ale camerei (cornisa / LED doar pe o parte din suspendate) trec pe id-urile noi — toate copiile unui id repetat
   in sablon, ca uniqueCabinetIds; un id care nu e in sablon cade. Tipul camerei e al sablonului (si unul din afara listei,
   ca in aplicatia veche: adaugaCamera(sablon.tipCamera)); doar lipsa lui se completeaza din corpuri. Nu incape: ciorna
   ramane la fel. Camera poarta semnul ROOM_ORIGIN_KEY (de unde vine si ce a pus sablonul in ea): golita si neschimbata, iese
   din ciorna (regula camerelor golite din workspace-model, runda 2 2a). */
export function applyTemplate(
  draft: QuotingDraft,
  template: QuotingTemplateDto,
  sursa: RoomOrigin['sursa'] = 'sablon',
): { draft: QuotingDraft; roomId: string | null; ids: string[] } {
  if (templateFits(draft, template)) return { draft, roomId: null, ids: [] };
  const raws = (template.cabinets as unknown[]).filter((c): c is Record<string, unknown> => !!c && typeof c === 'object' && !Array.isArray(c));
  const roomId = newId('r');
  const renamed = new Map<string, string[]>();
  const cabinets = raws.map((raw) => {
    const c = cabinetFromTemplate(raw, roomId);
    if (typeof raw.id === 'string') renamed.set(raw.id, [...(renamed.get(raw.id) ?? []), c.id]);
    return c;
  });
  const rawType = typeof template.roomType === 'string' ? template.roomType.trim() : '';
  const fromCabinets = cabinets.map((c) => CABINET_TYPE_DEFS[c.tip]?.camera).find((r) => r && ROOM_TYPE_DEFS.some((x) => x.tip === r));
  const tip = rawType && rawType.length <= 40 ? rawType : (fromCabinets ?? 'bucatarie');
  const optiuni: Record<string, unknown> = {};
  const rawOptions = template.roomOptions && typeof template.roomOptions === 'object' && !Array.isArray(template.roomOptions) ? (template.roomOptions as Record<string, unknown>) : {};
  for (const k of ROOM_BOOL_OPTIONS) if (typeof rawOptions[k] === 'boolean') optiuni[k] = rawOptions[k];
  for (const k of ROOM_MEMBER_LISTS) {
    const list = rawOptions[k];
    if (!Array.isArray(list)) continue;
    optiuni[k] = [...new Set(list.flatMap((id) => (typeof id === 'string' ? (renamed.get(id) ?? []) : [])))];
  }
  const name = typeof template.name === 'string' && template.name.trim() ? cutAtCharBoundary(template.name.trim(), 120) : undefined;
  const origin: RoomOrigin = { sursa, ...(name ? { nume: name } : {}), optiuni: scalarRoomOptions(optiuni) };
  const room = { id: roomId, tip, ...(name ? { nume: name } : {}), ...(Object.keys(optiuni).length ? { optiuni } : {}), [ROOM_ORIGIN_KEY]: origin };
  return { draft: { ...draft, camere: [...draft.camere, room], corpuri: [...draft.corpuri, ...cabinets] }, roomId, ids: cabinets.map((c) => c.id) };
}

/* ------------------------------ OR-4 2c: salvarea unui sablon ------------------------------ */
// optiunile camerei pe care le citeste aplicarea (pentru pagina sabloanelor si meniul din spatiul de lucru)
export const TEMPLATE_ROOM_BOOL_OPTIONS = ROOM_BOOL_OPTIONS;
export const TEMPLATE_NAME_MAX = 120;

// un corp asa cum se salveaza in sablon: aceeasi curatare ca la aplicare (cabinetFromTemplate: tipul cunoscut, cotele si
// bucatile valide, optiunile permise tipului, fronturile fara material, fara materialele proiectului), dar cu id-ul lui
// (listele cornisei / LED-ului trimit la el) si fara camera
export function templateCabinetForSave(raw: Record<string, unknown>, id?: string): Record<string, unknown> {
  const { cameraId: _cam, ...c } = cabinetFromTemplate(raw, '');
  return { ...c, id: id ?? (typeof raw.id === 'string' && raw.id ? raw.id : c.id) };
}

// optiunile camerei pentru sablon: comutatoarele cunoscute si listele cornisei / LED-ului taiate la corpurile date
export function templateRoomOptions(raw: unknown, cabinetIds: readonly string[]): Record<string, unknown> {
  const opts = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const ids = new Set(cabinetIds);
  const out: Record<string, unknown> = {};
  for (const k of ROOM_BOOL_OPTIONS) if (typeof opts[k] === 'boolean') out[k] = opts[k];
  for (const k of ROOM_MEMBER_LISTS) {
    const list = opts[k];
    if (Array.isArray(list)) out[k] = [...new Set(list.filter((id): id is string => typeof id === 'string' && ids.has(id)))];
  }
  return out;
}

export type TemplateSaveError = { code: 'ROOM_NOT_FOUND' } | { code: 'ROOM_EMPTY' } | { code: 'TOO_MANY'; max: number };
export const TEMPLATE_CABINETS_MAX = 200;

// „Salveaza camera ca sablon”: camera ciornei → corpul sablonului (tipul camerei, optiunile ei, corpurile ei curatate).
// Semnul de origine (`origine`) si setarile proprii ale camerei (materiale pe zone, suprascrieri) nu intra.
export function templateFromRoom(
  draft: QuotingDraft,
  roomId: string,
  name: string,
): { template: { name: string; roomType: string; roomOptions: Record<string, unknown>; cabinets: Record<string, unknown>[] } } | { error: TemplateSaveError } {
  const room = draft.camere.find((r) => r.id === roomId);
  if (!room) return { error: { code: 'ROOM_NOT_FOUND' } };
  const raws = draft.corpuri.filter((c) => c.cameraId === roomId) as unknown as Record<string, unknown>[];
  if (raws.length === 0) return { error: { code: 'ROOM_EMPTY' } };
  if (raws.length > TEMPLATE_CABINETS_MAX) return { error: { code: 'TOO_MANY', max: TEMPLATE_CABINETS_MAX } };
  const cabinets = raws.map((c) => templateCabinetForSave(c));
  const roomType = typeof room.tip === 'string' && room.tip.trim() && room.tip.length <= 40 ? room.tip : 'bucatarie';
  const fallback = typeof room.nume === 'string' && room.nume.trim() ? room.nume.trim() : roomType;
  return {
    template: {
      name: cutAtCharBoundary((name.trim() || fallback).slice(0, TEMPLATE_NAME_MAX * 2), TEMPLATE_NAME_MAX),
      roomType,
      roomOptions: templateRoomOptions(room.optiuni, cabinets.map((c) => c.id as string)),
      cabinets,
    },
  };
}
