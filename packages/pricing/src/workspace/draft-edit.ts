import * as tipuri from '../legacy/tipuri-corpuri.js';
import { FURNITURE_TYPE_DEFS } from '../v2/furniture-types';
import { FURNITURE_SHAPES, isFurnitureShape } from '../v2/furniture-types';
import type { ConstructionRules } from '../v2/construction';
import { doorsForWidth, ownCabinet } from '../v2/own-cabinet';
import type { SceneRow } from '../v2/scene3d';

/* OR-4 → OR-7c — operatiile pure pe ciorna spatiului de lucru (tipurile de corp, zonele listei, corpul nou, editarea unui
   corp / a mai multor corpuri, stergerea, camerele golite). Mutate aici din frontend (lib/quoting/workspace-model.ts) in
   OR-7c, ca serverul (chatul AI pe 3D) sa aplice operatiile prin ACELEASI functii ca interfata; frontendul le reexporta cu
   tipurile lui (QuotingDraft). Tipurile de aici sunt structurale: pachetul motorului nu depinde de @marketplace/shared. */

/** limitele ciornei, aceleasi ca in schema din @marketplace/shared (un test din backend le compara) */
export const EDIT_MAX_DRAFT_CABINETS = 1_000;
export const EDIT_MAX_DRAFT_ROOMS = 50;
const MAX_DRAFT_CABINETS = EDIT_MAX_DRAFT_CABINETS;
const MAX_DRAFT_ROOMS = EDIT_MAX_DRAFT_ROOMS;

export interface EditZoneCell { frontMaterialId?: string; [k: string]: unknown }
export interface EditZones { columns: { widthMm?: number; cells: EditZoneCell[] }[] }
export interface DraftCabinet {
  id: string;
  tip: string;
  cameraId?: string;
  latime: number;
  inaltime: number;
  adancime: number;
  cantitate?: number;
  usi?: number;
  sertare?: number;
  polite?: number;
  fronts?: unknown[];
  zones?: EditZones;
  piesa?: Record<string, unknown>;
  produsId?: string | null;
  montaj?: boolean;
  oreMontaj?: number;
  sursa?: unknown;
  amplasare?: unknown[];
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
  [k: string]: unknown;
}
export interface EditRoom { id: string; tip: string; nume?: string; optiuni?: Record<string, unknown>; [k: string]: unknown }
export interface EditDraft { camere: EditRoom[]; corpuri: DraftCabinet[]; [k: string]: unknown }
type QuotingDraft = EditDraft;
type CabinetZone = SceneRow;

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

// aceleasi registre ca in index.ts (CABINET_TYPES = corpurile + piesele fara corp); importate direct, fara ciclu prin index
export const CABINET_TYPE_DEFS = { ...tipuri.TIPURI_CORPURI, ...FURNITURE_TYPE_DEFS } as unknown as Record<string, CabinetTypeDef>;
export const ROOM_TYPE_DEFS = tipuri.CAMERE_TIPURI as unknown as { tip: string; nume: string }[];

// optiunile de pozitie (tabul „Pozitie”), ca OPTIUNI_POZITIE din registrul motorului, plus `vazutaCa` (docs/23 §11): masca sau
// chiar laterala, cand corpul cere altceva decat regula firmei; lipseste din corpul nou
export const POSITION_OPTIONS = ['lateralaVazutaSt', 'lateralaVazutaDr', 'umplereSt', 'umplereDr', 'spateVazut', 'imbinare', 'vazutaCa'] as const;
// formele fara optiuni de pozitie (panou, front, masa si piesele fara corp — OR-P), ca optiuniPermise din registru
const NO_POSITION_SHAPES = new Set<string>(['front', 'panou', 'masa', ...FURNITURE_SHAPES]);
// campurile numerice ale unui corp (bucati), in afara dimensiunilor
export const COUNT_FIELDS = ['usi', 'sertare', 'polite'] as const;
export const OPTION_DEFAULTS = tipuri.OPTIUNI_IMPLICITE as unknown as Record<string, unknown>;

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
/* ------------------------------ corp nou ------------------------------ */
let seq = 0;
export function newId(prefix = 'c'): string {
  seq += 1;
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  const rnd = c?.randomUUID ? c.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10);
  return `${prefix}${rnd}${seq.toString(36)}`;
}

// ca in aplicatia veche (corpDin): dimensiunile tipului, bucatile implicite, optiunile implicite ale tipului. Cu regulile de
// constructie ale firmei (`own`): cotele, usile si cutia de sertar cu care porneste ea un corp nou
export function newCabinet(tip: string, id = newId(), own?: ConstructionRules | null): DraftCabinet {
  const def = typeDef(tip);
  const imp = def.implicite ?? {};
  const optiuni: Record<string, unknown> = {};
  for (const k of Object.keys(OPTION_DEFAULTS)) optiuni[k] = k in imp ? imp[k] : OPTION_DEFAULTS[k];
  const known = isKnownType(tip) ? tip : 'custom';
  const fresh = {
    id,
    tip: known,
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
  return own ? ownCabinet(fresh, known, own) : fresh;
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
function retype(prev: DraftCabinet, next: DraftCabinet, tip: string, explicit: ReadonlySet<string>, own?: ConstructionRules | null): DraftCabinet {
  const oldDef = typeDef(prev.tip);
  const def = typeDef(tip);
  const fresh = newCabinet(tip, prev.id, own);
  const freshRec = fresh as unknown as Record<string, unknown>;
  // cu regulile firmei, „implicitul tipului vechi” e si cu ce a pornit corpul la ea
  const started = own ? (newCabinet(prev.tip, prev.id, own) as unknown as Record<string, unknown>) : null;
  const startedOptions = (started?.optiuni ?? {}) as Record<string, unknown>;
  const allowed = new Set(allowedOptions(fresh.tip));
  const oldAllowed = new Set(allowedOptions(prev.tip));
  const had = next.optiuni ?? {};
  const explicitOptions = new Set(Object.keys(explicit.has('optiuni') ? (next.optiuni ?? {}) : {}));
  const optiuni: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fresh.optiuni ?? {})) {
    const changed = k in had && oldAllowed.has(k) && !same(had[k], optionDefault(oldDef, k)) && !(started && same(had[k], startedOptions[k]));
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
  for (const d of DIMS) if (!explicit.has(d) && (before[d] === oldDef.dims[d] || (started && before[d] === started[d]))) out[d] = fresh[d];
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
    if (meaning !== null && meaning === fieldMeaning(oldDef, k) && !same(old, fieldDefault(oldDef, k)) && !(started && same(old, started[k]))) continue;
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

function applyPatch(c: DraftCabinet, patch: CabinetPatch, own?: ConstructionRules | null): DraftCabinet {
  const { optiuni, ...rest } = patch;
  let next: DraftCabinet = { ...c, ...rest };
  if (optiuni) next.optiuni = { ...(c.optiuni ?? {}), ...optiuni };
  if ('palFrontId' in rest) {
    next = clearFrontOverrides(next);
    // „Ca la proiect” = fara material propriu
    if (!rest.palFrontId) delete next.palFrontId;
  }
  if ('palId' in rest && !rest.palId) delete next.palId;
  // locul din 3D e masurat in camera veche: mutat in alta camera, corpul primeste acolo un loc nou
  if ('cameraId' in rest && rest.cameraId !== c.cameraId && !('amplasare' in rest)) delete (next as { amplasare?: unknown }).amplasare;
  // OR-P: „Primul produs al rolului” = fara produs ales
  if ('produsId' in rest && !rest.produsId) delete next.produsId;
  // OR-Z: „Fără zone” = cheia scoasa (nu `zones: undefined` in ciorna)
  if ('zones' in rest && !rest.zones) delete next.zones;
  const tip = typeof rest.tip === 'string' ? rest.tip : undefined;
  const explicit = new Set(Object.keys(rest));
  if (optiuni) explicit.add('optiuni');
  if (tip && tip !== c.tip) return retype(c, next, tip, explicit, own);
  // regula firmei „o usa pana la …”: cat timp numarul de usi e cel dat de latime, urmeaza latimea noua
  if (own && typeof rest.latime === 'number' && !explicit.has('usi') && c.optiuni?.deschidere !== 'glisante') {
    const before = doorsForWidth(c.tip, c.latime, own), after = doorsForWidth(c.tip, rest.latime, own);
    if (before !== null && after !== null && c.usi === before) next.usi = after;
  }
  return next;
}

export function updateCabinet(draft: QuotingDraft, id: string, patch: CabinetPatch, own?: ConstructionRules | null): QuotingDraft {
  const corpuri = draft.corpuri.map((c) => (c.id === id ? applyPatch(c as DraftCabinet, patch, own) : c));
  // mutat in alta camera (selectul „Camera” din panou): camera ramasa fara corpuri urmeaza regula camerelor golite
  return { ...draft, camere: 'cameraId' in patch ? pruneEmptiedRooms(draft, corpuri) : draft.camere, corpuri };
}

// editarea in bloc: DOAR corpurile selectate se schimba (restul raman aceleasi obiecte). Optiunile se scriu doar pe
// tipurile care le au (bulk-opening-writes-disallowed-option); un corp la care nu se aplica nimic ramane neatins.
export function bulkUpdate(draft: QuotingDraft, ids: ReadonlySet<string>, patch: CabinetPatch, own?: ConstructionRules | null): QuotingDraft {
  if (!ids.size) return draft;
  const { optiuni, ...rest } = patch;
  const corpuri = draft.corpuri.map((c) => {
    if (!ids.has(c.id)) return c;
    const allowed = optiuni ? Object.fromEntries(Object.entries(optiuni).filter(([k]) => allowedOptions(c.tip).includes(k))) : undefined;
    const hasOwn = allowed && Object.keys(allowed).length > 0;
    if (!Object.keys(rest).length && !hasOwn) return c;
    return applyPatch(c as DraftCabinet, { ...rest, ...(hasOwn ? { optiuni: allowed } : {}) }, own);
  });
  return { ...draft, camere: 'cameraId' in rest ? pruneEmptiedRooms(draft, corpuri) : draft.camere, corpuri };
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
export function addCabinet(draft: QuotingDraft, tip: string, roomId?: string, own?: ConstructionRules | null): { draft: QuotingDraft; id: string | null } {
  const room = roomForNewCabinet(draft, tip, roomId);
  if (!room) return { draft, id: null };
  const want = typeDef(tip).camera;
  // fara nume: interfata arata numele tipului in limba paginii (hardcoded-ui-strings-and-ro-data)
  const camere = room.isNew ? [...draft.camere, { id: room.id, tip: want && want !== '*' ? want : 'bucatarie' }] : draft.camere;
  const c = { ...newCabinet(tip, undefined, own), cameraId: room.id };
  return { draft: { ...draft, camere, corpuri: [...draft.corpuri, c] }, id: c.id };
}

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


/* ------------------------------ zonele corpului (OR-Z): pornirea si oprirea ------------------------------ */
// campurile pe bucati golite la pornirea zonelor (pretul vine doar din zone)
export const LEGACY_FIELDS_CLEARED: CabinetPatch = { usi: 0, sertare: 0, polite: 0, bara: false, inaltimeUsi: 0 };

export function enableZonesPatch(c: DraftCabinet, zones: EditZones): CabinetPatch {
  const cleared: CabinetPatch = { ...LEGACY_FIELDS_CLEARED, zones };
  // fronturile pe bucati nu se citesc la un corp cu zone (din panou nu se pot sterge): pleaca odata cu pornirea
  if (Array.isArray(c.fronts) && c.fronts.length) cleared.fronts = undefined;
  // usile suprapuse si nisa nu se citesc la un corp cu zone
  const opt = c.optiuni ?? {};
  if (opt.usiStivuite || Number(opt.nisa ?? 0) > 0) cleared.optiuni = { usiStivuite: false, nisa: 0 };
  return cleared;
}

// „Fără zone”: corpul revine la bucatile implicite ale tipului (ca un corp nou), nu la o carcasa goala
export function disableZonesPatch(c: DraftCabinet, own?: ConstructionRules | null): CabinetPatch {
  const d = newCabinet(c.tip, undefined, own);
  const doors = own ? doorsForWidth(c.tip, c.latime, own) : null;
  if (doors !== null && (d.usi ?? 0) > 0) d.usi = doors;
  // nisa si usile suprapuse (golite la pornire) revin si ele la ale tipului
  return { zones: undefined, usi: d.usi, sertare: d.sertare, polite: d.polite, bara: Boolean(d.bara), inaltimeUsi: d.inaltimeUsi ?? 0, optiuni: { usiStivuite: d.optiuni?.usiStivuite ?? false, nisa: d.optiuni?.nisa ?? 0 } };
}
