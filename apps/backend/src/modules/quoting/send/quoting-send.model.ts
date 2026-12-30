import { CABINET_TYPES, WALL_MOUNT_DEFAULT_MM, hungLevel, isFurnitureShape, layoutFromResult, placeAlongWall, production, readZones, scenePlacements, zoneCount, type CabinetLayout, type CabinetZones, type ScenePlacement, type ZoneCell } from '@marketplace/pricing';
import {
  MAX_QUOTING_SEND_DESCRIPTION,
  maskContactInfo,
  type QuoteVatMode,
  type QuotingRoomSplitReason,
  type QuotingSendPriceOption,
  type QuotingSendRoomShare,
  type QuotingVatBlockReason,
} from '@marketplace/shared';
import { esc, lei, offerDocumentModel, page, roDate, type OfferDocumentInput } from '../documents/quoting-documents.html';
import { sceneOf } from '../scene/quoting-scene.model';

/* OR-6 — modelul pur al trimiterii (docs/19 §7.2, docs/20 §OR-6). Fara baza, fara Chrome: se testeaza direct.
   Reguli:
    - pretul vine DOAR din versiunea inghetata (netTotal / finalTotal), in regimul de TVA si moneda alese;
    - clientul nu primeste costuri, adaosuri, lei de manopera sau suruburi: liniile se aleg din `offerDocumentModel`
      (allow-list, pretul de vanzare), iar etichetele cu suruburi / dibluri se scot;
    - datele de contact nu intra in textele generate: numele scrise de firma trec prin mascarea de contacte;
    - blocul firmei din detaliu = cel din PDF-ul ofertei platformei (nume, CUI, nr. Reg. Com., adresa; D-OR-14). */

type AnyRec = Record<string, unknown>;
const rec = (v: unknown): AnyRec => (v && typeof v === 'object' && !Array.isArray(v) ? (v as AnyRec) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown): number => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const str = (v: unknown): string => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));
export const round2 = (v: number): number => Math.round((v + Number.EPSILON) * 100) / 100;
// textele firmei (nume de corpuri, camere, linii extra) fara date de contact (pana la PL-2, D-OR-34)
const clean = (v: unknown): string => maskContactInfo(str(v)).trim();
// PLAN §4: suruburile (si diblurile) nu ajung niciodata la client, nici ca eticheta
const SCREWS_RE = /[șş]urub|surub|holz|screw|diblu|dibluri|\bdibl/i;

/* ------------------------------------------------------------ pretul si TVA ------------------------------------------------------------ */

export interface FrozenTotals {
  netTotal: number;
  finalTotal: number;
  eurRonRate: number;
}

// cota din reguli (fractie, 0,21) vs cota platformei (procent, 21): egale la 0,01 %
export const sameVatRate = (rulesFraction: number, platformPercent: number): boolean => Math.abs(rulesFraction * 100 - platformPercent) < 0.005;

/** Regimurile de TVA, cu pretul fiecaruia si motivul cand nu e permis. */
export function priceOptions(t: FrozenTotals, isVatPayer: boolean, rulesVatFraction: number, platformVatPercent: number): QuotingSendPriceOption[] {
  const same = sameVatRate(rulesVatFraction, platformVatPercent);
  const eur = (ron: number) => (t.eurRonRate > 0 ? round2(ron / t.eurRonRate) : 0);
  const row = (vatMode: QuoteVatMode, ron: number, reason: QuotingVatBlockReason | null): QuotingSendPriceOption => ({
    vatMode,
    allowed: reason === null,
    reason,
    priceRon: round2(ron),
    priceEur: eur(ron),
  });
  const vatReason: QuotingVatBlockReason | null = !isVatPayer ? 'NOT_VAT_PAYER' : same ? null : 'RATE_DIFFERS';
  return [
    row('VAT_INCLUDED', t.finalTotal, vatReason),
    row('VAT_EXCLUDED', t.netTotal, vatReason),
    // firma neplatitoare: pretul fara TVA (motorul a pus TVA pe net; clientul primeste doar netul)
    row('NOT_VAT_PAYER', t.netTotal, isVatPayer ? 'VAT_PAYER' : null),
  ];
}

export function priceFor(options: QuotingSendPriceOption[], vatMode: QuoteVatMode, currency: 'RON' | 'EUR'): number | null {
  const o = options.find((x) => x.vatMode === vatMode);
  if (!o || !o.allowed) return null;
  return currency === 'EUR' ? o.priceEur : o.priceRon;
}

/* ------------------------------------------------------------ campurile ------------------------------------------------------------ */

/** Termenul din manopera A (zilele de lucru ale echipei + aprovizionarea, rezultatul inghetat), in zile lucratoare. */
export function deliveryDays(result: unknown): number | null {
  const d = Math.round(num(rec(rec(result).livrare).zileTotal));
  return d >= 1 ? Math.min(d, 520) : null;
}

export function includes(result: unknown): { transport: boolean; assembly: boolean } {
  const r = rec(result);
  return { transport: num(r.transport) > 0, assembly: num(r.montaj) > 0 };
}

/* ------------------------------------------------------------ camerele cererii ------------------------------------------------------------ */

export interface RequestRoomRef {
  id: string;
  roomType: string;
}

const linkedRoom = (corp: AnyRec): string | null => {
  const key = str(rec(corp.sursa).cheie);
  return key.startsWith('room:') ? key.slice(5) : null;
};

/**
 * Impartirea pretului pe camerele cererii (docs/19 §7.2): proportional cu subtotalurile corpurilor pe camera cererii
 * (legatura e pe corp: `sursa.cheie = room:<RequestRoom.id>`), rotunjit la ban, restul la camera cea mai mare.
 * Lipseste cand un corp nu e legat, cand o camera a cererii nu are nimic (pret 0) sau cererea n-are camere.
 */
export function roomSplit(
  draft: { corpuri?: unknown[] },
  result: unknown,
  rooms: RequestRoomRef[],
  price: number,
): { available: boolean; reason: QuotingRoomSplitReason | null; rooms: QuotingSendRoomShare[] } {
  const none = (reason: QuotingRoomSplitReason) => ({ available: false, reason, rooms: [] as QuotingSendRoomShare[] });
  if (!rooms.length) return none('NO_REQUEST_ROOMS');
  const byId = new Map(arr(draft.corpuri).map(rec).map((c) => [str(c.id), c] as const));
  const known = new Set(rooms.map((r) => r.id));
  const weights = new Map<string, number>(rooms.map((r) => [r.id, 0]));
  const rezultate = arr(rec(result).rezultate).map(rec);
  if (!rezultate.length) return none('UNLINKED_CABINETS');
  for (const x of rezultate) {
    const id = str(rec(x.corp).id);
    const room = linkedRoom(byId.get(id) ?? rec(x.corp));
    if (!room || !known.has(room)) return none('UNLINKED_CABINETS');
    const q = Math.max(1, Math.round(num(x.q) || 1));
    weights.set(room, (weights.get(room) ?? 0) + num(rec(rec(x.r).costuri).vanzare) * q);
  }
  const total = [...weights.values()].reduce((s, w) => s + w, 0);
  if (!(total > 0) || [...weights.values()].some((w) => !(w > 0))) return none('ROOM_WITHOUT_PRICE');
  const shares = rooms.map((r) => ({ requestRoomId: r.id, roomType: r.roomType, price: round2((price * (weights.get(r.id) ?? 0)) / total) }));
  // restul (rotunjirea) la camera cea mai mare, ca suma sa fie exact pretul, la ban
  const rest = round2(price - shares.reduce((s, x) => s + x.price, 0));
  if (rest !== 0) {
    const big = shares.reduce((a, b) => (b.price > a.price ? b : a));
    big.price = round2(big.price + rest);
  }
  if (shares.some((s) => !(s.price > 0))) return none('ROOM_WITHOUT_PRICE');
  return { available: true, reason: null, rooms: shares };
}

/* ------------------------------------------------------------ textele pieselor ------------------------------------------------------------ */

// un compartiment in cuvinte (ca rezumatul din lista corpurilor, OR-Z)
function cellWords(cell: ZoneCell): string {
  const n = zoneCount(cell);
  if (cell.type === 'DRAWERS') return `${n} ${n === 1 ? 'sertar' : 'sertare'}`;
  const inside = cell.fill === 'HANGING' ? 'bară de haine' : cell.fill === 'SHOE_RACK' ? 'pantofar' : cell.fill === 'SHELVES' && n > 0 ? `${n} ${n === 1 ? 'poliță' : 'polițe'}` : null;
  if (cell.type === 'FLAP') return inside ? `clapetă (${inside})` : 'clapetă';
  if (cell.type === 'DOOR') return inside ? `ușă (${inside})` : 'ușă';
  return inside ? `deschis (${inside})` : 'deschis';
}

export function zonesText(z: CabinetZones | null): string | null {
  if (!z || !z.columns.length) return null;
  const cols = z.columns.map((c) => c.cells.map(cellWords).join(' + '));
  return cols.length === 1 ? `Compartimente: ${cols[0]}` : `${cols.length} coloane: ${cols.join(' · ')}`;
}

// OR-P: piesele fara corp, in cuvinte (doar alegerile clientului vizibile; nimic despre manopera sau feronerie)
export function furnitureText(tip: string, piesa: unknown): string | null {
  const p = rec(piesa);
  const bits: string[] = [];
  if (tip === 'mob_pat') {
    const storage = { NONE: '', LIFT_UP: 'ladă de depozitare cu ridicare', DRAWERS: 'sertare de depozitare' }[str(p.depozitare)] ?? '';
    if (storage) bits.push(storage);
    if (p.tablie) bits.push('tăblie');
    bits.push(str(p.baza) === 'SOMIERA' ? 'somieră' : 'bază cu lamele');
    if (p.tapitat) bits.push('tapițat');
  } else if (tip === 'mob_masa') {
    const shape = { RECTANGULAR: 'dreptunghiulară', ROUND: 'rotundă', EXTENDABLE: 'extensibilă' }[str(p.forma)];
    if (shape) bits.push(shape);
    if (num(p.picioare) > 0) bits.push(`${num(p.picioare)} picioare`);
  } else if (tip === 'mob_banca') {
    const style = { SIMPLE: '', WITH_STORAGE: 'cu spațiu de depozitare', WITH_SHOE_SPACE: 'cu loc pentru pantofi' }[str(p.stil)] ?? '';
    if (style) bits.push(style);
    if (p.tapitat) bits.push('tapițată');
  } else if (tip === 'mob_taburet') {
    if (num(p.picioare) > 0) bits.push(`${num(p.picioare)} picioare`);
  } else if (tip === 'mob_oglinda') {
    if (p.rama) bits.push('cu ramă');
  }
  return bits.length ? bits.join(', ') : null;
}

// textul suplimentar al unui corp: zonele (doar cand au intrat in pret) sau alegerile piesei fara corp
function cabinetExtra(corp: AnyRec, r: AnyRec): string | null {
  if (isFurnitureShape(r.forma)) return furnitureText(str(corp.tip), corp.piesa);
  if (r.zoneAplicate === false) return null;
  return zonesText(readZones(corp.zones));
}

/* ------------------------------------------------------------ detaliul (liniile) ------------------------------------------------------------ */

export interface DetailRow {
  nr: number;
  name: string;
  sub: string;
  extra: string | null;
  dims: string;
  material: string;
  qty: string;
  unit: number;
  value: number;
}
export interface DetailGroup {
  title: string;
  rows: DetailRow[];
  subtotal: number;
}

/** OR-7a: `snapshot` = fotografia versiunii (aspectul materialelor pentru cadrele 3D); lipsa = culori neutre */
export type DetailSource = Pick<OfferDocumentInput, 'draft' | 'result'> & { snapshot?: unknown };

/** Grupele detaliului: din `offerDocumentModel` (pretul de vanzare, allow-list), cu zonele / piesele OR-P si fara suruburi. */
export function detailGroups(src: DetailSource): DetailGroup[] {
  const model = offerDocumentModel({
    company: { name: '' },
    header: {},
    rules: { validityDays: null, advancePercent: null, terms: null },
    project: { number: '', title: '' },
    version: { versionNo: 0, day: '2000-01-01' },
    vatRate: 0,
    draft: src.draft,
    result: src.result,
  });
  // liniile corpurilor, in aceeasi ordine ca in model (pe camera, apoi „Alte corpuri”), ca sa le punem zonele
  const camere = arr(src.draft.camere).map(rec);
  const roomIds = new Set(camere.map((c) => str(c.id)));
  const rezultate = arr(src.result.rezultate).map(rec);
  const byRoom = (id: string | null) => rezultate.filter((x) => (id === null ? !roomIds.has(str(rec(x.corp).cameraId)) : str(rec(x.corp).cameraId) === id));
  const draftById = new Map(arr(src.draft.corpuri).map(rec).map((c) => [str(c.id), c] as const));
  const cabinetQueue: AnyRec[] = [...camere.flatMap((c) => byRoom(str(c.id))), ...byRoom(null)];
  let cursor = 0;
  let nr = 0;
  return model.groups.map((g) => {
    const rows: DetailRow[] = [];
    // liniile de suruburi nu apar cu cantitatea lor, dar valoarea ramane in grupa (subtotalurile se leaga de total)
    let hidden = 0;
    for (const r of g.rows) {
      // corpurile vin in ordinea din model; un rand „Elemente comune” sau o linie extra nu are numele corpului urmator
      const isCabinet = cursor < cabinetQueue.length && sameCabinet(cabinetQueue[cursor], r.name);
      let extra: string | null = null;
      if (isCabinet) {
        const x = cabinetQueue[cursor++];
        const corp = draftById.get(str(rec(x.corp).id)) ?? rec(x.corp);
        extra = cabinetExtra(corp, rec(x.r));
      }
      const sub = r.sub
        .split(' · ')
        .filter((t) => t && !SCREWS_RE.test(t))
        .join(' · ');
      // doar liniile care nu sunt corpuri (un corp numit „... dibluri” ramane corp)
      if (!isCabinet && SCREWS_RE.test(r.name)) {
        hidden += r.value;
        continue;
      }
      rows.push({ nr: ++nr, name: clean(r.name), sub: clean(sub), extra, dims: r.dims, material: clean(r.material), qty: r.qty, unit: r.unit, value: r.value });
    }
    if (hidden > 0) rows.push({ nr: ++nr, name: 'Accesorii de montaj', sub: '', extra: null, dims: '—', material: '—', qty: '1', unit: round2(hidden), value: round2(hidden) });
    return { title: clean(g.title), rows, subtotal: round2(rows.reduce((s, x) => s + x.value, 0)) };
  }).filter((g) => g.rows.length);
}

// randul modelului vine din acelasi corp (numele corpului sau numele tipului)
function sameCabinet(x: AnyRec, name: string): boolean {
  const corp = rec(x.corp);
  const typeName = str(rec((CABINET_TYPES as AnyRec)[str(corp.tip)]).nume) || str(corp.tip);
  return name === (str(corp.nume) || typeName);
}

/* ------------------------------------------------------------ descrierea ------------------------------------------------------------ */

/** Descrierea generata (editabila pe ecran): pe camere si piese, fara preturi, costuri sau suruburi; ≤ 5000 de caractere. */
export function buildDescription(src: DetailSource, inc: { transport: boolean; assembly: boolean }, days: number | null): string {
  const groups = detailGroups(src);
  const lines: string[] = [];
  for (const g of groups) {
    lines.push(g.title);
    for (const r of g.rows) {
      const head = [r.name + (r.sub && !r.name.startsWith('Elemente comune') ? ` (${r.sub})` : ''), r.dims !== '—' ? r.dims : '', r.material !== '—' ? r.material : ''].filter(Boolean).join(' — ');
      // liniile extra au deja unitatea in cantitate („2 m²”)
      const qty = r.qty === '1' ? '' : /\s/.test(r.qty) ? ` — ${r.qty}` : ` — ${r.qty} buc`;
      lines.push(`• ${head}${qty}`);
      if (r.name.startsWith('Elemente comune') && r.sub) lines.push(`  ${r.sub}`);
      if (r.extra) lines.push(`  ${r.extra}`);
    }
    lines.push('');
  }
  const tail = [inc.transport ? 'Transportul este inclus.' : '', inc.assembly ? 'Montajul este inclus.' : '', days ? `Termen estimat de execuție: ${days} zile lucrătoare.` : '', 'Detaliul complet, cu dimensiunile și desenele, este în fișierele atașate.']
    .filter(Boolean)
    .join(' ');
  lines.push(tail);
  return clampText(lines.join('\n').replace(/\n{3,}/g, '\n\n').trim(), MAX_QUOTING_SEND_DESCRIPTION);
}

export function clampText(text: string, max: number): string {
  if (text.length <= max) return text;
  const more = '\n… (lista completă este în PDF-ul „Detaliu ofertă”)';
  const cut = text.slice(0, max - more.length);
  const lastBreak = cut.lastIndexOf('\n');
  return `${lastBreak > max / 2 ? cut.slice(0, lastBreak) : cut}${more}`;
}

/* ------------------------------------------------------------ desenele 2D ------------------------------------------------------------ */

export interface ElevationItem {
  nr: number;
  name: string;
  layout: CabinetLayout;
  wall: boolean; // suspendat (randul de sus)
  xMm: number | null; // cota pe perete (din import / AI), daca exista
  mountMm: number | null; // inaltimea de montaj a corpului suspendat (null = WALL_MOUNT_DEFAULT_MM)
  places?: ScenePlacement[]; // locurile bucatilor in 3D-ul versiunii; doar cand s-a calculat cu regulile firmei
}
export interface Elevation {
  key: string; // `<cameraId>` sau `<cameraId>~<perete>`
  title: string;
  items: ElevationItem[];
}


/** Vederile frontale: una pe camera, sau una pe perete cand toate corpurile camerei au peretele (import / AI). */
export function elevations(src: DetailSource): Elevation[] {
  const camere = arr(src.draft.camere).map(rec);
  const draftById = new Map(arr(src.draft.corpuri).map(rec).map((c) => [str(c.id), c] as const));
  const rezultate = arr(src.result.rezultate).map(rec);
  const roomIds = new Set(camere.map((c) => str(c.id)));
  // cu regulile firmei (docs/23 §11), fiecare bucata sta in desen unde sta in 3D-ul aceleiasi versiuni; versiunile de dinainte raman ca atunci
  const own = rezultate.some((x) => typeof rec(rec(x.r).constructie).montaj === 'number');
  const places = own ? scenePlacements(sceneOf(src.draft, src.result)).cabinets : null;
  const groups: { id: string; title: string }[] = [...camere.map((c) => ({ id: str(c.id), title: clean(c.nume) || 'Cameră' })), { id: '', title: 'Alte corpuri' }];
  const out: Elevation[] = [];
  let nr = 0;
  for (const g of groups) {
    const items = rezultate
      .filter((x) => (g.id ? str(rec(x.corp).cameraId) === g.id : !roomIds.has(str(rec(x.corp).cameraId))))
      .map((x) => {
        const corp = draftById.get(str(rec(x.corp).id)) ?? rec(x.corp);
        const r = rec(x.r);
        let layout: CabinetLayout | null = null;
        try {
          layout = layoutFromResult(r as unknown as Parameters<typeof layoutFromResult>[0], production.cabinetExtras(corp));
        } catch {
          layout = null;
        }
        const poz = rec(rec(corp.sursa).pozitie), at = (places?.get(str(corp.id)) ?? []).filter(Boolean);
        return {
          wallKey: str(poz.perete),
          order: Number.isFinite(Number(poz.ordine)) && poz.ordine !== undefined ? Number(poz.ordine) : null,
          item: layout && layout.panels.length
            ? {
                nr: ++nr,
                name: clean(corp.nume) || str(rec((CABINET_TYPES as AnyRec)[str(corp.tip)]).nume) || 'Corp',
                layout,
                wall: Boolean(r.suspendat),
                xMm: poz.cotaMm !== undefined && Number.isFinite(Number(poz.cotaMm)) ? Number(poz.cotaMm) : null,
                mountMm: at.length ? at[0].y : poz.inaltimeMontajMm !== undefined && Number.isFinite(Number(poz.inaltimeMontajMm)) ? Number(poz.inaltimeMontajMm) : null,
                ...(at.length ? { places: at } : {}),
              }
            : null,
        };
      })
      .filter((x): x is typeof x & { item: ElevationItem } => x.item !== null);
    if (!items.length) continue;
    const byWall = items.every((x) => x.wallKey) && (!places || onTheirWalls(items));
    if (byWall) {
      const walls = [...new Set(items.map((x) => x.wallKey))];
      for (const w of walls) {
        const list = items.filter((x) => x.wallKey === w).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
        out.push({ key: `${g.id || 'alte'}~${w}`, title: `${g.title}, peretele ${clean(w)}`, items: list.map((x) => x.item) });
      }
    } else {
      out.push({ key: g.id || 'alte', title: g.title, items: items.map((x) => x.item) });
    }
  }
  return out;
}

const COLORS = { corp: '#e9dcc6', front: '#d6bc93', sticla: '#cfe3ee', blat: '#b08a5a', pfl: '#efe7da', product: '#ded6ca' };
const FRONT_ROLES = new Set(['DOOR', 'DRAWER_FRONT', 'APPLIANCE_FRONT', 'FILLER', 'END_PANEL']);

/** Asezarea pe vedere: x0 (mm de la stanga) si y0 (de la podea) pentru fiecare corp. */
export function placeElevation(e: Elevation): { it: ElevationItem; x0: number; y0: number; mirror?: boolean }[] {
  if (as3d(e)) return placeAs3d(e.items);
  // asezarea: randul de jos (corpuri pe podea si coloane) si randul de sus (suspendate), de la stanga la dreapta — aceeasi
  // functie ca 3D-ul (placeAlongWall, OR-7a), ca desenul 2D si vederea 3D sa nu se contrazica
  // cu regulile firmei, masca de lavoar atarna sub blat: sta intre corpurile de jos si nu coboara randul de sus
  const levelOf = (it: ElevationItem) => (it.places && it.mountMm !== null ? hungLevel(it.mountMm, it.layout.height) : 'wall' as const);
  const mount = Math.min(...e.items.filter((it) => it.wall && levelOf(it) === 'wall').map((it) => it.mountMm ?? WALL_MOUNT_DEFAULT_MM), WALL_MOUNT_DEFAULT_MM);
  const pos = placeAlongWall(e.items.map((it) => ({
    width: it.layout.width,
    // fara cote: o coloana mai inalta decat montajul suspendatelor ocupa si randul de sus (nu se suprapun)
    row: it.wall ? 'wall' as const : Math.max(...it.layout.panels.map((q) => q.y + q.h / 2)) > mount ? 'tall' as const : 'base' as const,
    xMm: it.xMm,
    mountMm: it.mountMm,
    ...(it.wall ? { level: levelOf(it) } : {}),
  })));
  return e.items.map((it, i) => ({ it, x0: pos[i].x0, y0: pos[i].y0 }));
}

/** fiecare corp mai sta pe peretele scris in proiect? Mutat pe altul in planificator, camera se deseneaza intreaga, nu sub titlul peretelui vechi */
function onTheirWalls(items: { wallKey: string; item: ElevationItem }[]): boolean {
  const first = new Map<string, { rot: number; back: number }>();
  for (const { wallKey, item } of items) for (const at of item.places ?? []) {
    const [c, s] = TO_RIGHT[at.rot], back = at.x * s + at.z * c - item.layout.depth / 2, same = (w: { rot: number; back: number }) => w.rot === at.rot && Math.abs(w.back - back) <= SAME_WALL_MM;
    const own = first.get(wallKey);
    if (own ? !same(own) : [...first.values()].some(same)) return false;
    if (!own) first.set(wallKey, { rot: at.rot, back });
  }
  return true;
}
/** versiune calculata cu regulile firmei: desenul ei urmeaza 3D-ul. Peste MAX_DRAWN bucati intr-o vedere, fiecare corp se deseneaza o data, pe rand */
const as3d = (e: Elevation): boolean => e.items.every((it) => it.places?.length) && e.items.reduce((n, it) => n + it.places!.length, 0) <= MAX_DRAWN;
const SAME_WALL_MM = 800; // frontul masinii de vase sta in fata randului; o insula e mai departe de perete
const MAX_DRAWN = 40;
/** spre dreapta celui care priveste corpul din fata, dupa cum e intors */
const TO_RIGHT = { 0: [1, 0], 90: [0, 1], 180: [-1, 0], 270: [0, -1] } as const;
/** cat se intinde desenul corpului la stanga si la dreapta mijlocului lui: cu laturile vazute si umplerile, iar coltul din stanga intors ca in 3D */
const spanOf = (it: ElevationItem, mirror = false): [number, number] => {
  const m = mirror ? -1 : 1, ps = it.layout.panels;
  return [Math.min(...ps.map((q) => m * q.x - q.w / 2)), Math.max(...ps.map((q) => m * q.x + q.w / 2))];
};

/** Desenul = 3D-ul versiunii privit din camera, perete dupa perete, fara golurile dintre corpuri. Ce sta acolo unul peste altul (suspendatele
 *  peste baze, cuierul si oglinda peste bancheta, lavoarul pe masca, casetiera in birou) ramane asa si aici. */
function placeAs3d(items: ElevationItem[]): { it: ElevationItem; x0: number; y0: number; mirror?: boolean }[] {
  const pieces = items.flatMap((it) => it.places!.map((at) => {
    const [c, s] = TO_RIGHT[at.rot], { height, depth } = it.layout, [min, max] = spanOf(it, at.mirror);
    const mid = at.x * c - at.z * s, back = at.x * s + at.z * c - depth / 2;
    return { it, mirror: at.mirror, rot: at.rot, left: mid + min, right: mid + max, back, front: back + depth, low: at.y, top: at.y + height, x0: 0 };
  }));
  const walls: (typeof pieces)[] = [];
  for (const p of pieces) {
    // o masa pusa in fata dulapului nu se deseneaza peste el
    const before = (q: typeof p) => Math.min(p.right, q.right) - Math.max(p.left, q.left) > 2 && Math.min(p.top, q.top) - Math.max(p.low, q.low) > 2
      && Math.max(p.back, q.back) - Math.min(p.front, q.front) > 100;
    const wall = walls.find((list) => list[0].rot === p.rot && Math.abs(list[0].back - p.back) <= SAME_WALL_MM && !list.some(before));
    if (wall) wall.push(p); else walls.push([p]);
  }
  // cu cotele din planul clientului, golul dintre corpuri e real (locul unui aparat) si ramane
  const cota = walls.length === 1 && items.every((it) => it.xMm !== null) ? Math.min(...items.map((it) => it.xMm!)) : null;
  // golul dinaintea primului corp e locul coltului: la peretele din stanga (intors la 90) coltul e in dreapta, deci nu se lasa in stanga
  let to = walls[0]?.[0].rot === 90 ? 0 : cota ?? 0;
  for (const wall of walls) {
    let end: number | null = null, shift = 0;
    for (const p of [...wall].sort((a, b) => a.left - b.left)) {
      if (end === null || (cota === null && p.left > end)) shift = to - p.left;
      p.x0 = p.left + shift;
      end = Math.max(end ?? p.right, p.right);
      to = Math.max(to, p.right + shift);
    }
  }
  return pieces.map(({ it, x0, low, mirror }) => ({ it, x0, y0: low, mirror }));
}

/** SVG-ul unei vederi frontale, cu cote (latimea fiecarui corp, latimea totala, inaltimea), in mm → px. */
export function elevationSvg(e: Elevation, widthPx = 1400): string {
  const placed = placeElevation(e);
  const boxes = placed.map((p) => {
    const ps = p.it.layout.panels;
    const [minX, maxX] = spanOf(p.it, p.mirror);
    const minY = Math.min(...ps.map((q) => q.y - q.h / 2));
    const maxY = Math.max(...ps.map((q) => q.y + q.h / 2));
    // bottom: jos-ul corpului desenat (deasupra picioarelor / soclului lasat liber)
    return { ...p, minX, maxX, top: p.y0 + maxY, bottom: p.y0 + minY, left: p.x0, right: p.x0 + (maxX - minX) };
  });
  // o piesa care sta in alta (casetiera in birou) se deseneaza dupa ea, iar numerele si cotele la urma, ca sa nu le acopere placile
  const own = as3d(e);
  const inside = new Set(boxes.filter((b) => own && boxes.some((o) => o !== b && o.left <= b.left + 1 && o.right >= b.right - 1 && o.bottom <= b.bottom + 1 && o.top >= b.top - 1)));
  if (inside.size) boxes.sort((a, b) => Number(inside.has(a)) - Number(inside.has(b)));
  const totalW = Math.max(...boxes.map((b) => b.right)) - Math.min(0, ...boxes.map((b) => b.left));
  const totalH = Math.max(...boxes.map((b) => b.top));
  const pad = Math.max(totalW, totalH) * 0.06;
  const dim = Math.max(totalW, totalH) * 0.05; // spatiul unei linii de cota
  const font = Math.max(totalW, totalH) * 0.022;
  const stroke = Math.max(totalW, totalH) / 700;
  const vbX = Math.min(0, ...boxes.map((b) => b.left)) - pad;
  const vbY = -totalH - pad - dim * 2;
  const vbW = totalW + pad * 2 + dim * 2;
  const vbH = totalH + pad * 2 + dim * 4;
  const heightPx = Math.max(200, Math.round((widthPx * vbH) / vbW));
  const n = (v: number) => (Math.round(v * 10) / 10).toString();
  const parts: string[] = [];
  const marks = own ? [] : parts;
  parts.push(`<rect x="${n(vbX)}" y="${n(vbY)}" width="${n(vbW)}" height="${n(vbH)}" fill="#ffffff"/>`);
  parts.push(`<line x1="${n(vbX + pad / 2)}" x2="${n(vbX + vbW - pad / 2)}" y1="0" y2="0" stroke="#6b7280" stroke-width="${n(stroke * 1.5)}"/>`);
  const widths: { x: number; y: number }[] = [];
  for (const b of boxes) {
    const order = [...b.it.layout.panels].filter((p) => p.mat !== 'pfl' || p.role === 'BACK').sort((a, c) => a.z + a.d / 2 - (c.z + c.d / 2));
    const shift = b.x0 - b.minX;
    for (const p of order) {
      const x = (b.mirror ? -p.x : p.x) - p.w / 2 + shift;
      const y = -(p.y + p.h / 2 + b.y0);
      const isFront = FRONT_ROLES.has(p.role) || p.mat === 'front' || p.mat === 'sticla';
      const fill = p.role === 'PRODUCT' ? COLORS.product : COLORS[p.mat] ?? COLORS.corp;
      parts.push(`<rect x="${n(x)}" y="${n(y)}" width="${n(p.w)}" height="${n(p.h)}" fill="${fill}" stroke="${isFront ? '#4b5563' : '#9ca3af'}" stroke-width="${n(stroke)}"/>`);
    }
    // numarul piesei (legenda sub desen) si cota latimii
    const cx = (b.left + b.right) / 2;
    const w = Math.round(b.right - b.left);
    const h = Math.round(b.top - b.bottom);
    const cy = -(b.bottom + h / 2);
    marks.push(`<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(font * 0.9)}" fill="#ffffff" stroke="#6d451f" stroke-width="${n(stroke)}"/>`);
    marks.push(`<text x="${n(cx)}" y="${n(cy + font * 0.35)}" font-size="${n(font)}" text-anchor="middle" fill="#6d451f">${b.it.nr}</text>`);
    // un singur corp: cotele lui sunt chiar cotele totale (nu se repeta)
    if (boxes.length === 1) continue;
    // latimea: sub podea; la ce atarna, deasupra lui sau, cand are ceva pe el (lavoarul, al doilea rand), dedesubt
    const under = own && b.y0 > 0 && boxes.some((o) => o.top > b.top && o.bottom > (b.top + b.bottom) / 2 && o.bottom < b.top + dim * 1.2 && o.left < b.right - 1 && o.right > b.left + 1);
    const yDim = under ? -b.bottom + dim * 0.6 : b.it.wall || b.y0 > 0 ? -(b.top) - dim * 0.6 : dim * 0.9;
    // frontul frigiderului (597) in coloana lui (600): doua cote una peste alta nu se citesc, ramane cea din afara
    if (!inside.has(b) || !widths.some((o) => Math.abs(o.x - cx) < font * 1.5 && Math.abs(o.y - yDim) < font)) marks.push(dimLine(b.left, b.right, yDim, `${w}`, font * 0.85, stroke));
    widths.push({ x: cx, y: yDim });
    // inaltimea fiecarui corp, in dreapta lui (text mic, vertical, pe fond alb ca sa se citeasca peste fronturi); la piesa din alta, in stanga
    const hx = inside.has(b) ? b.left + font * 0.55 : b.right - font * 0.55;
    const hy = cy;
    marks.push(`<rect x="${n(hx - font * 0.45)}" y="${n(hy - font * 1.3)}" width="${n(font * 0.9)}" height="${n(font * 2.6)}" fill="#ffffff" opacity="0.85"/>`);
    marks.push(`<text x="${n(hx)}" y="${n(hy + font * 0.27)}" font-size="${n(font * 0.75)}" text-anchor="middle" fill="#374151" transform="rotate(-90 ${n(hx)} ${n(hy)})">${h}</text>`);
  }
  if (marks !== parts) parts.push(...marks);
  // cota totala (jos) si inaltimea totala (dreapta)
  const left = Math.min(0, ...boxes.map((b) => b.left));
  const right = Math.max(...boxes.map((b) => b.right));
  parts.push(dimLine(left, right, dim * 2.4, `${Math.round(right - left)} mm`, font, stroke));
  const xh = right + dim * 1.2;
  parts.push(`<line x1="${n(xh)}" x2="${n(xh)}" y1="0" y2="${n(-totalH)}" stroke="#374151" stroke-width="${n(stroke)}"/>`);
  parts.push(`<text x="${n(xh + font * 1.1)}" y="${n(-totalH / 2)}" font-size="${n(font)}" text-anchor="middle" fill="#111827" transform="rotate(-90 ${n(xh + font * 1.1)} ${n(-totalH / 2)})">${Math.round(totalH)} mm</text>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(vbX)} ${n(vbY)} ${n(vbW)} ${n(vbH)}" width="${widthPx}" height="${heightPx}" font-family="Arial, sans-serif">${parts.join('')}</svg>`;
}

function dimLine(x1: number, x2: number, y: number, label: string, font: number, stroke: number): string {
  const n = (v: number) => (Math.round(v * 10) / 10).toString();
  const tick = font * 0.5;
  return `<g stroke="#374151" stroke-width="${n(stroke)}"><line x1="${n(x1)}" x2="${n(x2)}" y1="${n(y)}" y2="${n(y)}"/><line x1="${n(x1)}" x2="${n(x1)}" y1="${n(y - tick)}" y2="${n(y + tick)}"/><line x1="${n(x2)}" x2="${n(x2)}" y1="${n(y - tick)}" y2="${n(y + tick)}"/></g><text x="${n((x1 + x2) / 2)}" y="${n(y - font * 0.3)}" font-size="${n(font)}" text-anchor="middle" fill="#111827">${esc(label)}</text>`;
}

/** Legenda desenului (numarul → piesa), pentru PDF si pentru imagine. */
export function elevationLegend(e: Elevation): string {
  return e.items.map((it) => `${it.nr}. ${it.name}`).join(' · ');
}

/* ------------------------------------------------------------ PDF-ul „Detaliu oferta” ------------------------------------------------------------ */

export interface DetailHtmlInput extends DetailSource {
  company: { name: string; cui: string; regCom: string; address: string };
  request: { title: string; location: string };
  project: { number: string; versionNo: number; day: string };
  vatMode: QuoteVatMode;
  vatRatePercent: number;
  totals: { net: number; final: number; products: number; discount: number; installation: number; transport: number };
  currency: 'RON' | 'EUR';
  price: number; // pretul trimis (in moneda aleasa)
  eurRonRate: number;
  validityDays: number | null;
  drawings: { title: string; svg: string; legend: string }[];
}

/** Pagina detaliului: blocul firmei ca PDF-ul platformei (fara telefon / e-mail), liniile de vanzare, totalurile in regimul trimis. */
export function detailHtml(input: DetailHtmlInput): string {
  const groups = detailGroups(input);
  const t = input.totals;
  const rows = groups
    .map(
      (g) => `<tr><td colspan="7" class="room">${esc(g.title)}</td></tr>${g.rows
        .map(
          (r) => `<tr><td class="num">${r.nr}</td><td><b>${esc(r.name)}</b>${r.sub ? `<div class="hint">${esc(r.sub)}</div>` : ''}${r.extra ? `<div class="hint">${esc(r.extra)}</div>` : ''}</td><td>${esc(r.dims)}</td><td>${esc(r.material)}</td><td class="num">${esc(r.qty)}</td><td class="num">${lei(r.unit)}</td><td class="num">${lei(r.value)}</td></tr>`,
        )
        .join('')}<tr><td colspan="6" class="sub">Subtotal ${esc(g.title)}</td><td class="num sub">${lei(g.subtotal)}</td></tr>`,
    )
    .join('');
  const pct = Math.round(input.vatRatePercent * 100) / 100;
  const vatRows =
    input.vatMode === 'NOT_VAT_PAYER'
      ? `<tr class="grand"><td>TOTAL (firma nu este plătitoare de TVA)</td><td class="num" data-total="${t.net.toFixed(2)}">${lei(t.net)}</td></tr>`
      : input.vatMode === 'VAT_EXCLUDED'
        ? `<tr class="grand"><td>TOTAL FĂRĂ TVA</td><td class="num" data-total="${t.net.toFixed(2)}">${lei(t.net)}</td></tr><tr><td>TVA (${pct}%), se adaugă</td><td class="num">${lei(t.final - t.net)}</td></tr><tr><td>Total cu TVA</td><td class="num">${lei(t.final)}</td></tr>`
        : `<tr><td>TVA (${pct}%)</td><td class="num">${lei(t.final - t.net)}</td></tr><tr class="grand"><td>TOTAL CU TVA</td><td class="num" data-total="${t.final.toFixed(2)}">${lei(t.final)}</td></tr>`;
  const eurNote =
    input.currency === 'EUR'
      ? `<p class="hint">Prețul ofertei: <b>${new Intl.NumberFormat('ro-RO', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(input.price)} EUR</b>, la cursul 1 EUR = ${input.eurRonRate} RON din ziua versiunii. Valorile de mai sus sunt în lei.</p>`
      : '';
  const drawings = input.drawings
    .map((d) => `<section class="drawing"><h2>${esc(d.title)}</h2><div class="svg">${d.svg}</div><p class="hint">${esc(d.legend)}</p></section>`)
    .join('');
  const body = `
<div class="titlebar"><h1>Detaliu ofertă</h1><div class="meta">Nr. ${esc(input.project.number)} / v${input.project.versionNo}<br>Data: ${roDate(input.project.day)}${input.validityDays ? `<br>Valabilitate: ${input.validityDays} ${input.validityDays === 1 ? 'zi' : 'zile'}` : ''}</div></div>
<div class="box"><b>${esc(input.company.name)}</b><div class="hint">CUI ${esc(input.company.cui)} · ${esc(input.company.regCom)}</div><div class="hint">${esc(input.company.address)}</div></div>
<div class="box"><b>Proiect:</b> ${esc(input.request.title) || '—'}${input.request.location ? `<div class="hint">${esc(input.request.location)}</div>` : ''}</div>
<table class="lines"><thead><tr><th class="num">#</th><th>Produs</th><th>Dimensiuni</th><th>Material / finisaj</th><th class="num">Cant.</th><th class="num">Preț unitar</th><th class="num">Valoare</th></tr></thead>
<tbody>${rows || '<tr><td colspan="7">Nicio poziție în ofertă.</td></tr>'}</tbody></table>
<table class="totals">
<tr><td>Subtotal produse</td><td class="num">${lei(t.products)}</td></tr>
${t.discount > 0 ? `<tr><td>Discount</td><td class="num">−${lei(t.discount)}</td></tr>` : ''}
${t.installation ? `<tr><td>Montaj</td><td class="num">${lei(t.installation)}</td></tr>` : ''}
${t.transport ? `<tr><td>Transport</td><td class="num">${lei(t.transport)}</td></tr>` : ''}
${input.vatMode === 'VAT_INCLUDED' ? `<tr><td>Total fără TVA</td><td class="num">${lei(t.net)}</td></tr>` : ''}
${vatRows}
</table>
${eurNote}
${drawings}
<p class="hint foot">Document generat de platforma Cozy Home din versiunea ${input.project.versionNo} a ofertei firmei. Prețurile sunt prețuri de vânzare; dimensiunile sunt în milimetri (lățime × înălțime × adâncime).</p>`;
  return page(`Detaliu ofertă ${input.project.number}`, body, `
.titlebar { display: flex; justify-content: space-between; align-items: flex-end; margin: 0 0 8px; border-bottom: 2px solid #8a5a2b; padding-bottom: 6px; }
.meta { text-align: right; font-size: 9.5pt; }
.box { border: 1px solid #e5e7eb; border-radius: 6px; padding: 8px 10px; margin: 6px 0; }
.lines { margin-top: 10px; }
.lines td.room { font-weight: 600; background: #faf6f0; color: #6d451f; }
.lines td.sub { text-align: right; font-weight: 600; }
.lines tr { page-break-inside: avoid; }
.totals { width: 60%; margin: 12px 0 0 auto; }
.totals .grand td { font-size: 12pt; font-weight: 600; border-top: 2px solid #8a5a2b; }
.drawing { page-break-inside: avoid; margin-top: 14px; }
.drawing .svg svg { width: 100%; height: auto; max-height: 230mm; }
.foot { margin-top: 18px; }`);
}
