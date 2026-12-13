import { CABINET_TYPES, DEFAULT_CABINET_OPTIONS, FURNITURE_SHAPES, ROOM_TYPES, isFurnitureShape } from '@marketplace/pricing';
import { MAX_DRAFT_CABINETS, MAX_DRAFT_ROOMS, uniqueCabinetIds, type QuotingDraft } from '@marketplace/shared';
import type { CabinetZone, MaterialKind, QuotingCatalogItem, WorkspaceCabinetLayout, WorkspaceCabinetView } from './types';

// OR-4 — modelul spatiului de lucru: tipurile de corp (registrul motorului), zonele listei, operatiile pe ciorna
// (un corp, mai multe corpuri selectate) si gruparea pe material de front. Functii pure, testate separat.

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

export interface CabinetTypeDef {
  nume: string;
  camera: string | null;
  forma: string;
  dims: { latime: number; inaltime: number; adancime: number; latime2?: number };
  campuri: string[];
  optiuni: string[];
  implicite?: Record<string, unknown>;
  superior?: boolean;
  suspendat?: boolean;
  // OR-P: produsul cumparat — rolul lui de catalog si orele de montaj implicite
  rolProdus?: string;
  oreMontaj?: number;
}

export const CABINET_TYPE_DEFS = CABINET_TYPES as unknown as Record<string, CabinetTypeDef>;
export const ROOM_TYPE_DEFS = ROOM_TYPES as unknown as { tip: string; nume: string }[];

// optiunile de pozitie (tabul „Pozitie”), ca OPTIUNI_POZITIE din registrul motorului
export const POSITION_OPTIONS = ['lateralaVazutaSt', 'lateralaVazutaDr', 'umplereSt', 'umplereDr', 'spateVazut', 'imbinare'] as const;
// formele fara optiuni de pozitie (panou, front, masa si piesele fara corp — OR-P), ca optiuniPermise din registru
const NO_POSITION_SHAPES = new Set<string>(['front', 'panou', 'masa', ...FURNITURE_SHAPES]);
// campurile numerice ale unui corp (bucati), in afara dimensiunilor
export const COUNT_FIELDS = ['usi', 'sertare', 'polite'] as const;
export const OPTION_DEFAULTS = DEFAULT_CABINET_OPTIONS as unknown as Record<string, unknown>;

// cu Object.hasOwn, ca registrul motorului: un tip „constructor” / „toString” (schema accepta orice text) nu da peste
// Object.prototype (prototype-key-tip-crash)
export function isKnownType(tip: string): boolean {
  return typeof tip === 'string' && Object.hasOwn(CABINET_TYPE_DEFS, tip);
}
export function typeDef(tip: string): CabinetTypeDef {
  return isKnownType(tip) ? CABINET_TYPE_DEFS[tip] : CABINET_TYPE_DEFS.custom;
}

export function allowedOptions(tip: string): string[] {
  const def = typeDef(tip);
  const own = def.optiuni ?? [];
  return NO_POSITION_SHAPES.has(def.forma) ? own : [...own, ...POSITION_OPTIONS.filter((o) => !own.includes(o))];
}

/* ------------------------------ zonele listei ------------------------------ */
export type Zone = CabinetZone;
export const ZONES: Zone[] = ['base', 'wall', 'tall', 'panel', 'furniture'];
// Jos / Sus / Coloane / Panouri, cu regula motorului (engine.js, zonaCorp; docs/19 §9.6), ca grupa sa fie zona din care
// corpul ia materialul de front: tipul superior → sus; tipul mai inalt de 1500 mm → coloane; restul jos. Formele panou si
// front sunt panouri. Rezultatul calculului (view.zone) are prioritate; regula de aici e pentru randurile fara calcul.
export const TALL_TYPE_MIN_MM = 1_500;
export function zoneOf(c: Pick<DraftCabinet, 'tip'>): Zone {
  const def = typeDef(c.tip);
  // OR-P: piesele fara corp au grupa lor („Mobilier”)
  if (isFurnitureShape(def.forma)) return 'furniture';
  if (def.forma === 'front' || def.forma === 'panou') return 'panel';
  if (def.superior) return 'wall';
  if (def.dims.inaltime > TALL_TYPE_MIN_MM) return 'tall';
  return 'base';
}
export const zoneOfCabinet = (c: DraftCabinet, view: WorkspaceCabinetView | undefined): Zone => view?.zone ?? zoneOf(c);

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

/* ------------------------------ corp nou ------------------------------ */
let seq = 0;
export function newId(prefix = 'c'): string {
  seq += 1;
  const rnd = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10);
  return `${prefix}${rnd}${seq.toString(36)}`;
}

// ca in aplicatia veche (corpDin): dimensiunile tipului, bucatile implicite, optiunile implicite ale tipului
export function newCabinet(tip: string, id = newId()): DraftCabinet {
  const def = typeDef(tip);
  const imp = def.implicite ?? {};
  const optiuni: Record<string, unknown> = {};
  for (const k of Object.keys(OPTION_DEFAULTS)) optiuni[k] = k in imp ? imp[k] : OPTION_DEFAULTS[k];
  return {
    id,
    tip: isKnownType(tip) ? tip : 'custom',
    latime: def.dims.latime,
    inaltime: def.dims.inaltime,
    adancime: def.dims.adancime,
    ...(def.dims.latime2 ? { latime2: def.dims.latime2 } : {}),
    cantitate: 1,
    usi: Number(imp.usi) || 0,
    sertare: Number(imp.sertare) || 0,
    polite: Number(imp.polite) || 0,
    ...(imp.bara ? { bara: true } : {}),
    ...(imp.inaltimeUsi ? { inaltimeUsi: Number(imp.inaltimeUsi) } : {}),
    optiuni,
  };
}

/* ------------------------------ operatiile pe ciorna ------------------------------ */
export type CabinetPatch = Partial<Omit<DraftCabinet, 'id' | 'optiuni'>> & { optiuni?: Record<string, unknown> };

// campurile pe bucati ale unui tip (campuri din registru). „agatatori” (cuierul) e camp al registrului, dar motorul il
// citeste din `polite`: campul de stocare e polite (ca app.js din aplicatia veche)
const TYPE_FIELDS = ['usi', 'sertare', 'polite', 'bara', 'inaltimeUsi'] as const;
const DIMS = ['latime', 'inaltime', 'adancime'] as const;
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
// ce inseamna un camp de stocare la un tip (null = tipul nu il are): `polite` e „polite” sau „agatatori” (cuierul)
export function fieldMeaning(def: CabinetTypeDef, k: string): string | null {
  const c = def.campuri ?? [];
  if (k === 'polite') return c.includes('polite') ? 'polite' : c.includes('agatatori') ? 'agatatori' : null;
  return c.includes(k) ? k : null;
}
// implicitul unui camp pe bucati la un tip: din implicitele tipului, altfel ca motorul — bara lipsa = fara bara (false),
// inaltimea usilor lipsa = toata inaltimea (0), bucatile lipsa = 0. Un 0 / false scris explicit e tot implicitul, nu o
// alegere a omului (retype-explicit-default-counts-as-change)
const fieldDefault = (def: CabinetTypeDef, k: string): unknown => {
  const imp = def.implicite ?? {};
  return k in imp ? imp[k] : k === 'bara' ? false : 0;
};
// implicitul unei optiuni la un tip: implicitele tipului, apoi OPTIUNI_IMPLICITE
const optionDefault = (def: CabinetTypeDef, k: string): unknown => {
  const imp = def.implicite ?? {};
  return k in imp ? imp[k] : OPTION_DEFAULTS[k];
};

/* tipul schimbat, ca in tabelul de corectare din aplicatia veche. Regula, aceeasi pentru optiuni, cote si bucati: ce a
   ramas pe implicitul tipului vechi (sau lipseste = implicitul lui) ia implicitul tipului nou; ce a schimbat omul ramane,
   doar daca tipul nou are si el campul / optiunea. Astfel „Corp baza” → „Coloana cuptor” primeste nisa de 600 mm si usile
   suprapuse ale coloanei, iar „Biblioteca” primeste inaltimea usilor de 800 mm (retype-keeps-old-type-default-options,
   retype-inaltimeusi-undefined); un corp de jos trecut pe suspendat nu mai plateste soclu si blat. */
function retype(prev: DraftCabinet, next: DraftCabinet, tip: string, explicit: ReadonlySet<string>): DraftCabinet {
  const oldDef = typeDef(prev.tip);
  const def = typeDef(tip);
  const fresh = newCabinet(tip, prev.id);
  const freshRec = fresh as unknown as Record<string, unknown>;
  const allowed = new Set(allowedOptions(fresh.tip));
  const oldAllowed = new Set(allowedOptions(prev.tip));
  const had = next.optiuni ?? {};
  const explicitOptions = new Set(Object.keys(explicit.has('optiuni') ? (next.optiuni ?? {}) : {}));
  const optiuni: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fresh.optiuni ?? {})) {
    const changed = k in had && oldAllowed.has(k) && !same(had[k], optionDefault(oldDef, k));
    optiuni[k] = allowed.has(k) && (changed || explicitOptions.has(k)) ? had[k] : v;
  }
  const out: DraftCabinet = { ...next, tip: fresh.tip, optiuni };
  // OR-Z: zonele raman doar intre tipurile cu carcasa standard (motorul le ignora pe celelalte)
  // si campurile golite la pornirea zonelor revin la ale noului tip (altfel 0 usi / polite ar parea alese de om)
  const zonesDropped = !!out.zones && (def.forma || 'standard') !== 'standard';
  if (zonesDropped) delete out.zones;
  // OR-P: optiunile piesei raman doar pe aceeasi forma (patul nu da optiunile lui mesei); produsul ales si montajul doar pe
  // acelasi tip (altfel canapeaua aleasa ar ramane pe fotoliu si ar bate rolul lui)
  if (out.piesa !== undefined && !explicit.has('piesa') && def.forma !== oldDef.forma) delete out.piesa;
  if (!explicit.has('produsId') && fresh.tip !== prev.tip) delete out.produsId;
  if (def.forma !== 'produs') { delete out.montaj; delete out.oreMontaj; }
  const rec = out as unknown as Record<string, unknown>;
  const before = prev as unknown as Record<string, unknown>;
  for (const d of DIMS) if (!explicit.has(d) && before[d] === oldDef.dims[d]) out[d] = def.dims[d];
  if (!def.dims.latime2) delete out.latime2;
  else if (typeof out.latime2 !== 'number' || !out.latime2 || (!explicit.has('latime2') && out.latime2 === oldDef.dims.latime2)) out.latime2 = def.dims.latime2;
  for (const k of TYPE_FIELDS) {
    if (explicit.has(k)) continue;
    if (zonesDropped) {
      if (freshRec[k] === undefined) delete rec[k];
      else rec[k] = freshRec[k];
      continue;
    }
    const old = before[k] === undefined ? fieldDefault(oldDef, k) : before[k];
    const meaning = fieldMeaning(def, k);
    // ramane doar ce a schimbat omul pe un camp cu acelasi inteles la ambele tipuri (8 agatatori nu devin 8 polite)
    if (meaning !== null && meaning === fieldMeaning(oldDef, k) && !same(old, fieldDefault(oldDef, k))) continue;
    if (freshRec[k] === undefined) delete rec[k];
    else rec[k] = freshRec[k];
  }
  // OR-Z: zonele raman → campurile vechi raman golite (implicitele noului tip ar da avertizari pe campuri ascunse in panou)
  if (out.zones) {
    Object.assign(out, { usi: 0, sertare: 0, polite: 0, bara: false, inaltimeUsi: 0 });
    out.optiuni = { ...out.optiuni, usiStivuite: false, nisa: 0 };
  }
  return out;
}

// componentele de front ale motorului (engine.js, matPiesa): suprascrierile lor bat materialul fronturilor corpului.
// Panoul de capat si umplerea (laterala vazuta, umplere) sunt ale corpului si iau materialul nou; plinta si cornisa sunt
// elemente ale camerei (materialul lor ramane, ca in aplicatia veche)
const FRONT_COMPONENTS = ['DOOR', 'DOOR_UPPER', 'DOOR_LOWER', 'DRAWER_FRONT', 'APPLIANCE_FRONT', 'SLIDING_DOOR', 'END_PANEL', 'FILLER'];
const KEEP_ROOM_COMPONENTS = new Set(['PLINTH', 'CORNICE']);

/* „Front” ales pentru corp (rand, panou sau in bloc): materialul nou e al TUTUROR fronturilor corpului, deci suprascrierile
   pe front (fronts[i].materialId) si pe componenta (frontMaterials.DOOR …) se sterg — altfel ar castiga ele in pret, iar
   eticheta, grupa si desenul ar spune materialul nou (bulk-front-ignores-per-front-overrides). Raman: inaltimile pe
   front, cornisa si plinta (elemente ale camerei). Modelul OR-2 ramane: zonele + fiecare front separat, din sablon / API. */
export function clearFrontOverrides(c: DraftCabinet): DraftCabinet {
  const out: DraftCabinet = { ...c };
  if (c.frontMaterials && typeof c.frontMaterials === 'object') {
    const fm = { ...c.frontMaterials };
    for (const k of FRONT_COMPONENTS) delete fm[k];
    if (Object.keys(fm).length) out.frontMaterials = fm;
    else delete out.frontMaterials;
  }
  // OR-Z: si materialul ales pe compartimentele zonelor
  if (c.zones && Array.isArray(c.zones.columns) && c.zones.columns.some((col) => col.cells.some((z) => z.frontMaterialId))) {
    out.zones = { ...c.zones, columns: c.zones.columns.map((col) => ({ ...col, cells: col.cells.map(({ frontMaterialId: _f, ...rest }) => rest) })) };
  }
  if (Array.isArray(c.fronts)) {
    out.fronts = c.fronts.map((f) => {
      if (!f || typeof f !== 'object' || !('materialId' in f)) return f;
      // plinta si cornisa sunt ale camerei: materialul lor ramane si in fronts[] (etapa 2a,
      // plinth-fronts-entry-cleared-contradicts-keep-rule; acelasi lucru ca frontMaterials.PLINTH / CORNICE)
      if (KEEP_ROOM_COMPONENTS.has(String((f as Record<string, unknown>).kind))) return f;
      const copy = { ...(f as Record<string, unknown>) };
      delete copy.materialId;
      return copy;
    });
  }
  return out;
}

function applyPatch(c: DraftCabinet, patch: CabinetPatch): DraftCabinet {
  const { optiuni, ...rest } = patch;
  let next: DraftCabinet = { ...c, ...rest };
  if (optiuni) next.optiuni = { ...(c.optiuni ?? {}), ...optiuni };
  if ('palFrontId' in rest) {
    next = clearFrontOverrides(next);
    // „Ca la proiect” = fara material propriu
    if (!rest.palFrontId) delete next.palFrontId;
  }
  if ('palId' in rest && !rest.palId) delete next.palId;
  // OR-P: „Primul produs al rolului” = fara produs ales
  if ('produsId' in rest && !rest.produsId) delete next.produsId;
  // OR-Z: „Fără zone” = cheia scoasa (nu `zones: undefined` in ciorna)
  if ('zones' in rest && !rest.zones) delete next.zones;
  const tip = typeof rest.tip === 'string' ? rest.tip : undefined;
  const explicit = new Set(Object.keys(rest));
  if (optiuni) explicit.add('optiuni');
  return tip && tip !== c.tip ? retype(c, next, tip, explicit) : next;
}

export function updateCabinet(draft: QuotingDraft, id: string, patch: CabinetPatch): QuotingDraft {
  const corpuri = draft.corpuri.map((c) => (c.id === id ? applyPatch(c as DraftCabinet, patch) : c));
  // mutat in alta camera (selectul „Camera” din panou): camera ramasa fara corpuri urmeaza regula camerelor golite
  return { ...draft, camere: 'cameraId' in patch ? pruneEmptiedRooms(draft, corpuri) : draft.camere, corpuri };
}

// editarea in bloc: DOAR corpurile selectate se schimba (restul raman aceleasi obiecte). Optiunile se scriu doar pe
// tipurile care le au (bulk-opening-writes-disallowed-option); un corp la care nu se aplica nimic ramane neatins.
export function bulkUpdate(draft: QuotingDraft, ids: ReadonlySet<string>, patch: CabinetPatch): QuotingDraft {
  if (!ids.size) return draft;
  const { optiuni, ...rest } = patch;
  const corpuri = draft.corpuri.map((c) => {
    if (!ids.has(c.id)) return c;
    const own = optiuni ? Object.fromEntries(Object.entries(optiuni).filter(([k]) => allowedOptions(c.tip).includes(k))) : undefined;
    const hasOwn = own && Object.keys(own).length > 0;
    if (!Object.keys(rest).length && !hasOwn) return c;
    return applyPatch(c as DraftCabinet, { ...rest, ...(hasOwn ? { optiuni: own } : {}) });
  });
  return { ...draft, camere: 'cameraId' in rest ? pruneEmptiedRooms(draft, corpuri) : draft.camere, corpuri };
}

// id-uri de corp duplicate (proiecte vechi, clienti API): lista, desenul si editarile ar lovi doua corpuri deodata. Al
// doilea (si urmatoarele) primeste id-ul cu sufix (~2, ~3 …), DETERMINIST — acelasi ca pe server (uniqueCabinetIds din
// shared), deci doi membri, doua file si calculul vad aceleasi id-uri fara nicio scriere; fara duplicate, acelasi obiect.
export function dedupeCabinetIds(draft: QuotingDraft): QuotingDraft {
  return uniqueCabinetIds(draft);
}

/* ------------------------------ camerele golite ------------------------------
   Runda 2 2a (r1-remove-prunes-any-emptied-room). O camera iese singura din ciorna DOAR cand a creat-o un sablon sau o
   estimare pe metru (semnul ROOM_ORIGIN_KEY, pus de applyTemplate), a ramas exact cum a pus-o acolo (acelasi nume, aceleasi
   optiuni simple, fara materiale proprii) si ultimul ei corp pleaca: sters (unul sau mai multe) sau mutat in alta camera.
   Altfel optiunile ei (cornisa, banda LED), nevazute in interfata, s-ar plati de corpurile adaugate apoi in ea. Orice alta
   camera (cu nume sau setari puse de om, importata dintr-o oferta veche, creata odata cu primul ei corp) ramane si goala;
   camerele deja goale nu se ating. O singura functie (pruneEmptiedRooms) pe toate drumurile care pot goli o camera. */

// semnul camerei facute de un sablon / o estimare: de unde vine si ce a pus acolo (numele si optiunile simple); schema
// ciornei pastreaza campul (roomSchema e passthrough), serverul il salveaza si il intoarce neschimbat
export const ROOM_ORIGIN_KEY = 'origine';
export interface RoomOrigin {
  sursa: 'sablon' | 'estimare';
  nume?: string;
  optiuni: Record<string, unknown>;
}

// setarile proprii ale unei camere (materialele pe zone / roluri / fronturi): cu oricare din ele, camera nu mai e „a sablonului”
const ROOM_OWN_SETTINGS = ['zoneMaterials', 'roleOverrides', 'frontMaterials'] as const;

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const hasContent = (v: unknown) => v !== undefined && v !== null && !(isRecord(v) && Object.keys(v).length === 0) && !(Array.isArray(v) && v.length === 0);

// optiunile simple ale camerei (da/nu, numere, texte). Listele de corpuri (cornisa / LED pe o parte din suspendate) nu
// intra: ele tin id-uri de corpuri (raman si dupa stergerea corpurilor, nu primesc corpurile noi), deci nu spun nimic
// despre optiunile pe care le-a schimbat omul
export function scalarRoomOptions(optiuni: unknown): Record<string, unknown> {
  if (!isRecord(optiuni)) return {};
  return Object.fromEntries(Object.entries(optiuni).filter(([, v]) => v === null || typeof v !== 'object'));
}

const sameScalars = (a: Record<string, unknown>, b: Record<string, unknown>) => {
  const ka = Object.keys(a).sort();
  const kb = Object.keys(b).sort();
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && a[k] === b[k]);
};

// camera fara identitate proprie: facuta de un sablon / o estimare si neschimbata de atunci
export function disposableRoom(room: QuotingDraft['camere'][number]): boolean {
  const r = room as Record<string, unknown>;
  const origin = r[ROOM_ORIGIN_KEY];
  if (!isRecord(origin) || (origin.sursa !== 'sablon' && origin.sursa !== 'estimare') || !isRecord(origin.optiuni)) return false;
  const nume = typeof r.nume === 'string' && r.nume ? r.nume : undefined;
  const applied = typeof origin.nume === 'string' && origin.nume ? origin.nume : undefined;
  if (nume !== applied) return false;
  if (ROOM_OWN_SETTINGS.some((k) => hasContent(r[k]))) return false;
  return sameScalars(scalarRoomOptions(r.optiuni), origin.optiuni);
}

// camerele golite de aceasta schimbare (aveau corpuri in draft, nu mai au niciunul in corpuri) si fara identitate proprie
// ies; nimic de scos → acelasi tablou de camere
function pruneEmptiedRooms(draft: QuotingDraft, corpuri: QuotingDraft['corpuri']): QuotingDraft['camere'] {
  const had = new Set(draft.corpuri.map((c) => c.cameraId));
  const has = new Set(corpuri.map((c) => c.cameraId));
  const camere = draft.camere.filter((r) => !had.has(r.id) || has.has(r.id) || !disposableRoom(r));
  return camere.length === draft.camere.length ? draft.camere : camere;
}

// stergerea (din panou sau in bloc): corpurile ies, camerele golite urmeaza regula de mai sus
export function removeCabinets(draft: QuotingDraft, ids: ReadonlySet<string>): QuotingDraft {
  const corpuri = draft.corpuri.filter((c) => !ids.has(c.id));
  return { ...draft, camere: pruneEmptiedRooms(draft, corpuri), corpuri };
}

// camera primeste un corp de tipul dat: are tipul corpului, corpul merge in orice camera ('*' / fara tip) sau camera e de
// un tip din afara listei (de ex. „general” dintr-un sablon vechi; acolo orice corp e la locul lui). Runda 2 2a
export function roomAccepts(room: { tip: string }, tip: string): boolean {
  const want = typeDef(tip).camera;
  return !want || want === '*' || room.tip === want || !ROOM_TYPE_DEFS.some((r) => r.tip === room.tip);
}

// camera in care intra un corp nou adaugat din lista: a corpului deschis, cand o primeste (roomAccepts); altfel nimic
// (addCabinet cauta camera tipului). Runda 1 2a (adds-after-template-go-to-first-room-of-type): dupa un sablon / o estimare,
// corpurile adaugate langa corpul deschis nu mai sar in prima camera de acelasi tip
export function preferredRoom(draft: QuotingDraft, tip: string, activeId: string | null | undefined): string | undefined {
  const active = activeId ? draft.corpuri.find((c) => c.id === activeId) : undefined;
  const room = active ? draft.camere.find((r) => r.id === active.cameraId) : undefined;
  return room && roomAccepts(room, tip) ? room.id : undefined;
}

// unde ar intra un corp nou: camera data (daca il primeste), prima camera a tipului lui sau — pentru un corp fara tip de
// camera — prima camera a proiectului; fara ea, o camera noua (null = ar trebui una noua, dar ciorna are deja 50)
function roomForNewCabinet(draft: QuotingDraft, tip: string, roomId?: string): { id: string; isNew: boolean } | null {
  const given = roomId ? draft.camere.find((r) => r.id === roomId) : undefined;
  if (given && roomAccepts(given, tip)) return { id: given.id, isNew: false };
  const want = typeDef(tip).camera;
  const existing = want && want !== '*' ? draft.camere.find((r) => r.tip === want) : draft.camere[0];
  if (existing) return { id: existing.id, isNew: false };
  return draft.camere.length >= MAX_DRAFT_ROOMS ? null : { id: newId('r'), isNew: true };
}

// corpul de acest tip nu mai are loc: i-ar trebui o camera noua, iar ciorna are deja cele 50 (acelasi refuz ca la sablon)
export function cabinetNeedsRoomOverLimit(draft: QuotingDraft, tip: string, roomId?: string): boolean {
  return roomForNewCabinet(draft, tip, roomId) === null;
}

/* adauga un corp in camera data (sau in prima camera de tipul lui; fara ea se creeaza una a tipului — runda 2 2a: un corp
   de bucatarie nu mai intra niciodata in dormitor). Prima camera a proiectului ramane doar pentru corpurile fara tip de
   camera. Peste limita de camere: nimic (id null), ciorna ramane aceeasi. */
export function addCabinet(draft: QuotingDraft, tip: string, roomId?: string): { draft: QuotingDraft; id: string | null } {
  const room = roomForNewCabinet(draft, tip, roomId);
  if (!room) return { draft, id: null };
  const want = typeDef(tip).camera;
  // fara nume: interfata arata numele tipului in limba paginii (hardcoded-ui-strings-and-ro-data)
  const camere = room.isNew ? [...draft.camere, { id: room.id, tip: want && want !== '*' ? want : 'bucatarie' }] : draft.camere;
  const c = { ...newCabinet(tip), cameraId: room.id };
  return { draft: { ...draft, camere, corpuri: [...draft.corpuri, c] }, id: c.id };
}

// limitele ciornei vin din schema (@marketplace/shared, runda 1 2a: o singura sursa); peste ele salvarea e refuzata, deci
// adaugarile se opresc inainte
export { MAX_DRAFT_CABINETS, MAX_DRAFT_ROOMS };

export function duplicateCabinet(draft: QuotingDraft, id: string): { draft: QuotingDraft; id: string | null } {
  const i = draft.corpuri.findIndex((c) => c.id === id);
  if (i < 0 || draft.corpuri.length >= MAX_DRAFT_CABINETS) return { draft, id: null };
  // OR-5a: copia e a firmei, nu o piesa din cerere: fara sursa (altfel importul urmator ar crede ca piesa e deja in oferta,
  // iar anularea importului ar sterge si copia)
  const { sursa: _s, ...rest } = JSON.parse(JSON.stringify(draft.corpuri[i])) as DraftCabinet & { sursa?: unknown };
  const copy = { ...(rest as DraftCabinet), id: newId() };
  const corpuri = [...draft.corpuri.slice(0, i + 1), copy, ...draft.corpuri.slice(i + 1)];
  return { draft: { ...draft, corpuri }, id: copy.id };
}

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
