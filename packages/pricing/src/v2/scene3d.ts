/* OR-7a (docs/20 §OR-7a): scena 3D a proiectului, determinista, din aceleasi cifre ca pretul.
   - Fiecare corp vine cu desenul lui (layoutFromResult: piesele platite, in mm, origine la mijlocul corpului pe X, podea la
     y = 0, fata la z = +D/2) si cu locul lui: `amplasare` (scris la inghetare / de planificator), altfel `pozitie` (peretele,
     ordinea si cota din import / AI), altfel asezarea automata pe camera (lista proiectului, de la stanga la dreapta).
   - Camera: X la dreapta, Y in sus, Z spre privitor (ca three.js), mm. Primul perete e peretele din spate (de la x = 0 spre
     +X, interiorul spre +Z); al doilea se lipeste la capatul cu coltul (implicit dreapta), al treilea la celalalt capat.
     Cota de pe un perete se masoara de la capatul lui de pornire: stanga la primul perete, coltul la ceilalti (ca formatul
     kitchen3d: corpurile peretelui B incep dupa bratul coltului). Peretii de la al patrulea incolo devin siruri libere.
   - Corpul de colt are bratul al doilea pe +X (layoutFromResult); cand coltul sta la capatul stang al peretelui se oglindeste.
   - Piesele fara corp (pat, masa, canapea …) stau libere in fata peretilor, in ordinea listei.
   - Rotatiile sunt multipli de 90°, deci piesele raman paralele cu axele: w / d se schimba intre ele la 90° si 270°.
   - Camera desenata de client in Studio 3D aduce si golurile peretilor (usi, ferestre, prize) si culorile ei (`goluri`, `culori`
     pe camera): trec neschimbate in scena; camerele fara ele raman exact ca inainte (campurile lipsesc).
   Testat: fiecare piesa platita apare o data (Σ buc × cantitate), aceleasi pozitii la acelasi proiect, colturile cu brate
   inegale, cotele din kitchen3d si ordinea ca in desenul frontal 2D (placeAlongWall e folosit si de desen). */

import { cabinetExtras } from '../production/engine-result';
import { CEILING_MM, hangingMm, hungLevel, WALL_MOUNT_DEFAULT_MM } from './construction';
import { layoutFromResult, type CabinetLayout, type EngineCabinetResult } from './layout';
import { isFurnitureShape } from './furniture-types';

export type SceneRotation = 0 | 90 | 180 | 270;
export type SceneRow = 'base' | 'wall' | 'tall' | 'panel' | 'furniture';

/** Locul unei bucati in camera: originea desenului corpului (mijloc pe X, podea, mijloc pe Z), rotita in jurul lui Y. */
export interface ScenePlacement { x: number; y: number; z: number; rot: SceneRotation; mirror?: boolean }

export interface SceneWallInput { id: string; x0: number; z0: number; x1: number; z1: number; heightMm?: number }

export interface ScenePanelInput {
  role: string; mat: string; materialId: string | null;
  x: number; y: number; z: number; w: number; h: number; d: number;
  /** oglinda: se vede argintie si lucioasa, nu sticla prin care se vede (vezi markMirrors) */
  mirrorGlass?: true;
}

export interface SceneCabinetInput {
  id: string;
  name: string;
  roomId: string;
  quantity: number;
  row: SceneRow;
  corner?: boolean;
  layout: { width: number; height: number; depth: number; approximate?: boolean; panels: readonly ScenePanelInput[] };
  /** la cat de podea atarna la firma lui un corp suspendat caruia nu i s-a scris inaltimea (lipsa = WALL_MOUNT_DEFAULT_MM) */
  mountMm?: number;
  /** latimea, inaltimea si adancimea din calcul (mm), ca in oferta: fara soclu, laturi vazute si umpleri */
  size?: [number, number, number];
  pozitie?: { perete: string; ordine: number; cotaMm?: number; inaltimeMontajMm?: number } | null;
  amplasare?: readonly ScenePlacement[] | null;
}

/** Un gol din peretele camerei: `offset` = de la capatul de pornire al peretelui (x0, z0) la marginea lui, `sill` = de la podea, mm.
 *  Priza (OUTLET) nu taie peretele: sta pe el. */
export type SceneOpeningKind = 'DOOR' | 'DOOR_DOUBLE' | 'WINDOW' | 'WINDOW_WIDE' | 'OUTLET';
export interface SceneOpening { wall: string; kind: SceneOpeningKind; offset: number; width: number; height: number; sill: number }
/** culorile alese de client pentru camera (hex) si modelul podelei (lipsa = culoare plata) */
export type SceneFloorPattern = 'PARCHET' | 'SPIC' | 'GRESIE';
export interface SceneRoomColors { wall: string; floor: string; pattern?: SceneFloorPattern }

export interface SceneRoomInput { id: string; name: string; pereti?: readonly SceneWallInput[] | null; openings?: readonly SceneOpening[] | null; colors?: SceneRoomColors | null }

export interface SceneWall { id: string; x0: number; z0: number; x1: number; z1: number; height: number }
/** `size` lipseste la colt: cele doua latimi ale lui nu incap in trei marimi */
export interface SceneItem { cabinetId: string; copy: number; nr: number; name: string; wall: string | null; placement: ScenePlacement; approximate: boolean; size?: [number, number, number] }
export interface ScenePanel { item: number; role: string; mat: string; materialId: string | null; x: number; y: number; z: number; w: number; h: number; d: number; mirrorGlass?: true }
export interface SceneBounds { min: [number, number, number]; max: [number, number, number] }
export interface SceneRoom { id: string; name: string; walls: SceneWall[]; items: SceneItem[]; panels: ScenePanel[]; bounds: SceneBounds; approximate: boolean; openings?: SceneOpening[]; colors?: SceneRoomColors }

export { hungLevel, typeMountMm, WALL_MOUNT_DEFAULT_MM, wallMountMm } from './construction';
export const SCENE_WALL_HEIGHT_MM = CEILING_MM;
const FREE_GAP_MM = 400;            // intre piesele libere
const FREE_FRONT_MM = 900;          // de la fata corpurilor de jos pana la piesele libere
const THIN_MM = 60;                 // fronturile de sine statatoare (masina de vase, frigider) stau in fata randului
const NO_WALL = '-';

/* ---------------------------------------------------------------------------------------------------------------- */
/* Asezarea pe un perete (si in desenul frontal 2D): randul de jos si randul de sus, de la stanga la dreapta.        */
/* ---------------------------------------------------------------------------------------------------------------- */
export interface WallRowItem {
  width: number; row: 'base' | 'wall' | 'tall'; xMm: number | null; mountMm: number | null;
  /** randul al carui loc il tine, cand nu e al lui: masca de lavoar atarna, dar sta intre corpurile de jos */
  level?: 'base' | 'wall' | 'tall';
}

/** x0 (mm de la capatul de pornire) si y0 (podea sau montajul suspendatului) pentru fiecare corp, in ordinea data.
 *  Fara cote: suspendatele au cursorul lor, coloanele ocupa ambele randuri (nu se suprapun). Cu cote pe toate: cotele. */
export function placeAlongWall(items: readonly WallRowItem[], start = { base: 0, wall: 0 }): { x0: number; y0: number }[] {
  const useCota = items.length > 0 && items.every((it) => it.xMm !== null);
  let xBase = start.base;
  let xWall = start.wall;
  return items.map((it) => {
    const w = Math.max(1, it.width), level = it.level ?? it.row, y0 = it.row === 'wall' ? it.mountMm ?? WALL_MOUNT_DEFAULT_MM : 0;
    if (level === 'wall') {
      const x0 = useCota ? (it.xMm as number) : xWall;
      xWall = x0 + w;
      return { x0, y0 };
    }
    const x0 = useCota ? (it.xMm as number) : level === 'tall' ? Math.max(xBase, xWall) : xBase;
    xBase = x0 + w;
    if (level === 'tall' && !useCota) xWall = Math.max(xWall, xBase);
    return { x0, y0 };
  });
}

/* ---------------------------------------------------------------------------------------------------------------- */
/* transformari                                                                                                      */
/* ---------------------------------------------------------------------------------------------------------------- */
const COS: Record<SceneRotation, number> = { 0: 1, 90: 0, 180: -1, 270: 0 };
const SIN: Record<SceneRotation, number> = { 0: 0, 90: 1, 180: 0, 270: -1 };

/** punct local (mm) → camera */
export function toRoom(p: ScenePlacement, x: number, y: number, z: number): [number, number, number] {
  const lx = p.mirror ? -x : x;
  const c = COS[p.rot], s = SIN[p.rot];
  return [p.x + lx * c + z * s, p.y + y, p.z - lx * s + z * c];
}

function placePanel(p: ScenePlacement, q: ScenePanelInput): Omit<ScenePanel, 'item'> {
  const [x, y, z] = toRoom(p, q.x, q.y, q.z);
  const turned = p.rot === 90 || p.rot === 270;
  return { role: q.role, mat: q.mat, materialId: q.materialId, x, y, z, w: turned ? q.d : q.w, h: q.h, d: turned ? q.w : q.d, ...(q.mirrorGlass ? { mirrorGlass: true as const } : {}) };
}

const round = (v: number) => Math.round(v * 10) / 10;
const clean = (v: number) => (Object.is(round(v), -0) ? 0 : round(v));

/* ---------------------------------------------------------------------------------------------------------------- */
/* peretii unei camere                                                                                               */
/* ---------------------------------------------------------------------------------------------------------------- */
interface Slot { cab: SceneCabinetInput; copy: number }
interface WallFrame { id: string; ox: number; oz: number; dx: number; dz: number; rot: SceneRotation; length: number }

const naturalCompare = (a: string, b: string) => a.localeCompare(b, 'ro', { numeric: true, sensitivity: 'base' });

/** Panourile subtiri (front de masina de vase, de frigider) stau in fata randului, nu lipite de perete. */
const isThin = (c: SceneCabinetInput) => c.layout.depth > 0 && c.layout.depth < THIN_MM;
/* cu regulile firmei, piesa fara corp mai inalta decat randul de jos (fronturile frigiderului, masca de capat, umplerea) tine si locul de sus:
   altfel suspendatele intra in ea */
const rowOnWall = (c: SceneCabinetInput): 'base' | 'wall' | 'tall' =>
  (c.row === 'wall' ? 'wall' : c.row === 'tall' || (c.row === 'panel' && c.mountMm !== undefined && hungLevel(0, c.layout.height) === 'tall') ? 'tall' : 'base');
const cotaOf = (c: SceneCabinetInput, copy: number): number | null => {
  const v = c.pozitie?.cotaMm;
  return typeof v === 'number' && Number.isFinite(v) ? v + copy * c.layout.width : null;
};
/* inaltimea scrisa de om ramane cum a scris-o; cea din regulile firmei tine corpul sub tavan */
const mountOf = (c: SceneCabinetInput, wallMm: number): number | null => {
  const v = c.pozitie?.inaltimeMontajMm;
  return typeof v === 'number' && Number.isFinite(v) ? v : c.mountMm !== undefined ? hangingMm(c.mountMm, c.layout.height, wallMm) : null;
};

interface PlacedOnWall { slot: Slot; x0: number; y0: number; level: 'base' | 'wall' | 'tall' }

/** sirul `f` sta chiar pe linia unui perete dat al camerei */
const onGivenWall = (walls: readonly SceneWallInput[] | null | undefined, f: WallFrame): boolean => Boolean(walls?.some((w) => (f.dx
  ? Math.abs(w.z0 - f.oz) <= 1 && Math.abs(w.z1 - f.oz) <= 1
  : Math.abs(w.x0 - f.ox) <= 1 && Math.abs(w.x1 - f.ox) <= 1)));

/** golurile care incap pe peretii scenei (peretele sters sau scurtat intre timp: golul nu se mai deseneaza) */
function openingsOn(walls: readonly SceneWall[], openings: readonly SceneOpening[] | null | undefined): SceneOpening[] {
  return (openings ?? []).filter((o) => {
    const w = walls.find((x) => x.id === o.wall);
    return Boolean(w) && o.width > 0 && o.height > 0 && o.offset >= -1 && o.sill >= 0
      && o.offset + o.width <= Math.hypot(w!.x1 - w!.x0, w!.z1 - w!.z0) + 1 && o.sill + o.height <= w!.height + 1;
  }).map((o) => ({ wall: o.wall, kind: o.kind, offset: o.offset, width: o.width, height: o.height, sill: o.sill }));
}

function layoutWall(slots: Slot[], start: { base: number; wall: number }, wallMm: number): PlacedOnWall[] {
  const items = slots.map(({ cab, copy }) => {
    const row = rowOnWall(cab), mountMm = mountOf(cab, wallMm);
    /* doar cu regulile firmei: fara ele, atarnatele raman in randul lor, ca in imaginile trimise */
    return { width: cab.layout.width, row, xMm: cotaOf(cab, copy), mountMm, level: row === 'wall' && cab.mountMm !== undefined && mountMm !== null ? hungLevel(mountMm, cab.layout.height) : row };
  });
  const pos = placeAlongWall(items, start);
  return slots.map((slot, i) => ({ slot, ...pos[i], level: items[i].level }));
}

/* ---------------------------------------------------------------------------------------------------------------- */
/* scena                                                                                                             */
/* ---------------------------------------------------------------------------------------------------------------- */
/** Locurile tuturor bucatilor (aceeasi ordine ca `items` din scena), fara piese: pentru inghetare. */
export function buildScene(rooms: readonly SceneRoomInput[], cabinets: readonly SceneCabinetInput[]): SceneRoom[] {
  const copies = sceneCopies(cabinets);
  const known = new Set(rooms.map((r) => r.id));
  const groups: { room: SceneRoomInput; cabs: SceneCabinetInput[] }[] = rooms.map((room) => ({ room, cabs: cabinets.filter((c) => c.roomId === room.id) }));
  const loose = cabinets.filter((c) => !known.has(c.roomId));
  if (loose.length) groups.push({ room: { id: '', name: '' }, cabs: loose });
  return groups.filter((g) => g.cabs.length).map((g) => buildRoom(g.room, g.cabs, copies));
}

/** Cel mult atatea bucati desenate intr-o scena (toate camerele): schema permite 1.000 de corpuri x 1.000 de bucati, iar
 *  scena se construieste la inghetare, la ruta clientului si la cadrele trimise. Peste limita, fiecare corp primeste cel mult
 *  acelasi numar de bucati (cel mai mare care incape), iar camera e marcata aproximativa. */
export const SCENE_MAX_ITEMS = 1500;

/** Bucatile desenate pe corp: cantitatea, sau plafonul comun cand suma trece de SCENE_MAX_ITEMS (cel putin una pe corp). */
export function sceneCopies(cabinets: readonly SceneCabinetInput[]): Map<string, number> {
  const qty = cabinets.map((c) => Math.max(1, Math.floor(c.quantity) || 1));
  const total = (cap: number) => qty.reduce((s, q) => s + Math.min(q, cap), 0);
  let cap = Math.max(1, ...qty);
  if (total(cap) > SCENE_MAX_ITEMS) {
    let lo = 1, hi = cap;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (total(mid) <= SCENE_MAX_ITEMS) lo = mid; else hi = mid - 1;
    }
    cap = lo;
  }
  const out = new Map<string, number>();
  cabinets.forEach((c, i) => out.set(c.id, Math.min(qty[i], cap)));
  return out;
}

function buildRoom(room: SceneRoomInput, cabs: SceneCabinetInput[], copies: Map<string, number>): SceneRoom {
  const items: SceneItem[] = [];
  const panels: ScenePanel[] = [];
  let approximate = false;
  let nr = 0;
  const add = (slot: Slot, placement: ScenePlacement, wall: string | null) => {
    const idx = items.length;
    const approx = Boolean(slot.cab.layout.approximate);
    approximate ||= approx;
    items.push({ cabinetId: slot.cab.id, copy: slot.copy, nr: 0, name: slot.cab.name, wall, placement: { ...placement, x: clean(placement.x), y: clean(placement.y), z: clean(placement.z) }, approximate: approx, ...(slot.cab.size && !slot.cab.corner ? { size: slot.cab.size } : {}) });
    for (const q of slot.cab.layout.panels) {
      if (!(q.w > 0 && q.h > 0 && q.d > 0)) continue;
      panels.push({ item: idx, ...placePanel(items[idx].placement, q) });
    }
  };

  // numarul de pe desen: ordinea listei, o data pe corp (bucatile aceluiasi corp au acelasi numar)
  const nrOf = new Map<string, number>();
  for (const c of cabs) if (!nrOf.has(c.id)) nrOf.set(c.id, ++nr);

  const slotsOf = (c: SceneCabinetInput): Slot[] => {
    const want = Math.max(1, Math.floor(c.quantity) || 1);
    const n = Math.min(want, copies.get(c.id) ?? want);
    if (n < want) approximate = true;
    return Array.from({ length: n }, (_, copy) => ({ cab: c, copy }));
  };
  const fixed: Slot[] = [];
  const onWalls = new Map<string, Slot[]>();
  const free: Slot[] = [];
  for (const c of cabs) {
    for (const slot of slotsOf(c)) {
      const given = c.amplasare?.[slot.copy] ?? null;
      if (given || (c.amplasare && c.amplasare.length && slot.copy >= c.amplasare.length)) { fixed.push(slot); continue; }
      if (c.row === 'furniture') { free.push(slot); continue; }
      const key = c.pozitie && c.pozitie.perete && c.pozitie.perete !== NO_WALL ? c.pozitie.perete : '~';
      if (!onWalls.has(key)) onWalls.set(key, []);
      onWalls.get(key)!.push(slot);
    }
  }
  // ordinea pe perete: `ordine` (stabil), ca in desenul 2D
  for (const list of onWalls.values()) {
    list.sort((a, b) => (a.cab.pozitie?.ordine ?? 0) - (b.cab.pozitie?.ordine ?? 0));
  }
  // peretii: cei din import / AI in ordine naturala (A, B / P1, P2), apoi corpurile fara perete
  const keys = [...onWalls.keys()].filter((k) => k !== '~').sort(naturalCompare);
  if (onWalls.has('~')) keys.push('~');

  const walls: SceneWall[] = [];
  const frames: WallFrame[] = [];
  const wallHeight = (id: string) => room.pereti?.find((w) => w.id === id)?.heightMm ?? SCENE_WALL_HEIGHT_MM;
  // corpurile fara un perete ales, intr-o camera desenata, stau sub cel mai scund perete al ei: aceeasi regula ca la gauri (production/model.ts)
  const ceilingOf = (id: string) => (room.pereti?.length && !room.pereti.some((w) => w.id === id) ? Math.min(...room.pereti.map((w) => wallHeight(w.id))) : wallHeight(id));
  let baseDepth0 = 0;
  let wallDepth0 = 0;
  let joint: 'left' | 'right' = 'right';
  // bratul coltului de la fiecare capat al primului perete (0 = fara colt acolo)
  let arm = { left: 0, right: 0 };
  keys.forEach((key, k) => {
    const slots = onWalls.get(key)!;
    // pornirea pe peretii lipiti de primul: dupa bratul coltului sau dupa adancimea randului de jos al primului perete
    // al doilea perete se lipeste la capatul `joint`, al treilea la celalalt; fiecare porneste dupa bratul coltului de la capatul lui
    const side: 'left' | 'right' = (k === 1) === (joint === 'left') ? 'left' : 'right';
    const start = k === 1 || k === 2 ? { base: arm[side] || baseDepth0, wall: wallDepth0 } : { base: 0, wall: 0 };
    const placed = layoutWall(slots, start, ceilingOf(key));
    const length = Math.max(1, ...placed.map((p) => p.x0 + p.slot.cab.layout.width));
    const rowDepth = Math.max(0, ...placed.filter((p) => p.level !== 'wall' && !isThin(p.slot.cab)).map((p) => p.slot.cab.layout.depth));
    let frame: WallFrame;
    if (k === 0) {
      frame = { id: key, ox: 0, oz: 0, dx: 1, dz: 0, rot: 0, length };
      baseDepth0 = rowDepth;
      wallDepth0 = Math.max(0, ...placed.filter((p) => p.level === 'wall').map((p) => p.slot.cab.layout.depth));
      const corners = placed.filter((p) => p.slot.cab.corner && rowOnWall(p.slot.cab) !== 'wall');
      const left = corners.find((p) => p.x0 <= 1);
      const right = corners.find((p) => p.x0 + p.slot.cab.layout.width >= length - 1);
      // un singur colt care ocupa tot peretele = coltul din dreapta (ca inainte de OR-7a revizie)
      joint = left && left !== right ? 'left' : 'right';
      // vecinul de pe celalalt perete sta lipit de carcasa bratului, ca pe acelasi perete: panoul de capat si umplerea nu il muta
      const armOf = (c: PlacedOnWall | undefined) => (c ? Math.max(0, ...c.slot.cab.layout.panels.filter((q) => q.role !== 'END_PANEL' && q.role !== 'FILLER').map((q) => q.z + q.d / 2)) + c.slot.cab.layout.depth / 2 : 0);
      arm = { left: armOf(left && left !== right ? left : undefined), right: armOf(right) };
    } else if (k === 1 || k === 2) {
      const atLeft = side === 'left';
      const w0 = frames[0];
      frame = atLeft ? { id: key, ox: 0, oz: 0, dx: 0, dz: 1, rot: 90, length } : { id: key, ox: w0.length, oz: 0, dx: 0, dz: 1, rot: 270, length };
    } else {
      // al patrulea perete si urmatoarele: siruri libere, paralele cu primul, in fata
      frame = { id: key, ox: 0, oz: baseDepth0 + FREE_FRONT_MM * (k - 2) + 600 * (k - 3), dx: 1, dz: 0, rot: 0, length };
      approximate = true;
    }
    frames.push(frame);
    const given = room.pereti?.find((w) => w.id === key);
    // camera clientului: corpurile inca neasezate se insira pe peretele din spate; nu se pune alt perete peste el (i-ar acoperi golurile)
    const covered = !given && Boolean(room.openings?.length || room.colors) && onGivenWall(room.pereti, frame);
    if (!covered) walls.push(given
      ? { id: key, x0: given.x0, z0: given.z0, x1: given.x1, z1: given.z1, height: wallHeight(key) }
      : { id: key, x0: frame.ox, z0: frame.oz, x1: frame.ox + frame.dx * length, z1: frame.oz + frame.dz * length, height: wallHeight(key) });
    for (const p of placed) {
      const cab = p.slot.cab;
      const D = cab.layout.depth;
      const u = p.x0 + cab.layout.width / 2;
      const inward = (isThin(cab) && rowOnWall(cab) !== 'wall' ? Math.max(D, rowDepth) - D : 0) + D / 2;
      // normala spre interior = fata corpului (local +Z) rotita: (sin, cos)
      const nx = SIN[frame.rot], nz = COS[frame.rot];
      // coltul de la capatul stang isi intoarce bratul spre peretele din stanga (si la bucataria in U, cu colt la ambele capete)
      const mirror = k === 0 && Boolean(cab.corner) && joint === 'left' && p.x0 <= 1 && p.x0 + cab.layout.width < length - 1;
      if (k === 0 && cab.corner && rowOnWall(cab) !== 'wall' && !(p.x0 <= 1 || p.x0 + cab.layout.width >= length - 1)) approximate = true;
      if (k > 0 && cab.corner) approximate = true;
      add(p.slot, { x: frame.ox + frame.dx * u + nx * inward, y: p.y0, z: frame.oz + frame.dz * u + nz * inward, rot: frame.rot, ...(mirror ? { mirror: true } : {}) }, key === '~' ? null : key);
    }
  });

  // peretii dati (inghetati) fara corpuri asezate acum pe ei raman in scena
  for (const w of room.pereti ?? []) {
    if (!walls.some((x) => x.id === w.id)) walls.push({ id: w.id, x0: w.x0, z0: w.z0, x1: w.x1, z1: w.z1, height: w.heightMm ?? SCENE_WALL_HEIGHT_MM });
  }

  // bucatile cu locul dat (inghetare / planificator); cele in plus fata de lista: langa ultima
  for (const slot of fixed) {
    const list = slot.cab.amplasare ?? [];
    const given = list[slot.copy];
    if (given) { add(slot, given, null); continue; }
    const last = list[list.length - 1];
    const k = slot.copy - list.length + 1;
    const step = slot.cab.layout.width * k;
    add(slot, { ...last, x: last.x + COS[last.rot] * step, z: last.z - SIN[last.rot] * step }, null);
  }

  // piesele fara corp: libere, in fata, in ordinea listei
  const front = Math.max(0, ...panels.filter((p) => p.y < 900).map((p) => p.z + p.d / 2));
  let x = Math.max(0, ...frames.filter((f) => f.rot === 90).map(() => baseDepth0)) + FREE_GAP_MM / 2;
  const zFree = (frames.length ? front : 0) + (frames.length ? FREE_FRONT_MM : 0);
  for (const slot of free) {
    const W = slot.cab.layout.width;
    add(slot, { x: x + W / 2, y: 0, z: zFree + slot.cab.layout.depth / 2, rot: 0 }, null);
    x += W + FREE_GAP_MM;
  }

  // ordinea finala = ordinea listei (si a bucatilor), oricum ar fi fost asezate: aceeasi scena inainte si dupa inghetare
  const cabIndex = new Map<string, number>();
  cabs.forEach((c, i) => { if (!cabIndex.has(c.id)) cabIndex.set(c.id, i); });
  const order = items.map((it, i) => i).sort((a, b) =>
    (cabIndex.get(items[a].cabinetId) ?? 0) - (cabIndex.get(items[b].cabinetId) ?? 0) || items[a].copy - items[b].copy);
  const newIndex = new Map(order.map((old, i) => [old, i] as const));
  const sortedItems = order.map((old) => items[old]);
  const sortedPanels = panels.map((p) => ({ ...p, item: newIndex.get(p.item)! })).sort((a, b) => a.item - b.item);
  for (const it of sortedItems) it.nr = nrOf.get(it.cabinetId) ?? 0;
  const bounds = boundsOf(sortedPanels, walls);
  const openings = openingsOn(walls, room.openings);
  return {
    id: room.id, name: room.name, walls, items: sortedItems, panels: sortedPanels, bounds, approximate,
    ...(openings.length ? { openings } : {}), ...(room.colors ? { colors: room.colors } : {}),
  };
}

function boundsOf(panels: readonly ScenePanel[], walls: readonly SceneWall[]): SceneBounds {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const p of panels) {
    min[0] = Math.min(min[0], p.x - p.w / 2); max[0] = Math.max(max[0], p.x + p.w / 2);
    min[1] = Math.min(min[1], p.y - p.h / 2); max[1] = Math.max(max[1], p.y + p.h / 2);
    min[2] = Math.min(min[2], p.z - p.d / 2); max[2] = Math.max(max[2], p.z + p.d / 2);
  }
  for (const w of walls) {
    min[0] = Math.min(min[0], w.x0, w.x1); max[0] = Math.max(max[0], w.x0, w.x1);
    min[2] = Math.min(min[2], w.z0, w.z1); max[2] = Math.max(max[2], w.z0, w.z1);
    min[1] = Math.min(min[1], 0); max[1] = Math.max(max[1], w.height);
  }
  if (!Number.isFinite(min[0])) return { min: [0, 0, 0], max: [0, 0, 0] };
  return { min, max };
}

/** Locurile de inghetat: pentru fiecare corp, lista locurilor bucatilor lui (in ordinea bucatilor), si peretii camerei. */
export function scenePlacements(scene: readonly SceneRoom[]): { cabinets: Map<string, ScenePlacement[]>; walls: Map<string, SceneWallInput[]> } {
  const cabinets = new Map<string, ScenePlacement[]>();
  const walls = new Map<string, SceneWallInput[]>();
  for (const room of scene) {
    for (const it of room.items) {
      const list = cabinets.get(it.cabinetId) ?? [];
      list[it.copy] = it.placement;
      cabinets.set(it.cabinetId, list);
    }
    if (room.id && room.walls.length) walls.set(room.id, room.walls.map((w) => ({ id: w.id, x0: w.x0, z0: w.z0, x1: w.x1, z1: w.z1, heightMm: w.height })));
  }
  return { cabinets, walls };
}

/* ---------------------------------------------------------------------------------------------------------------- */
/* materialele: culoarea, textura (fibra) si luciul din catalog; categoriile ca etichetele listei                     */
/* ---------------------------------------------------------------------------------------------------------------- */
export type SceneMaterialKind = 'PAL' | 'MDF' | 'GLASS' | 'WORKTOP' | 'BACK' | 'PRODUCT' | 'METAL';
export type SceneGloss = 'MATTE' | 'SATIN' | 'GLOSS';
export interface SceneVisual { color: string | null; gloss: SceneGloss | null; grain: boolean; kind: SceneMaterialKind }
export type SceneVisuals = Record<string, SceneVisual>;

/** Randul de catalog (vederea catalogului sau fotografia versiunii) → vizualul lui. */
export interface SceneCatalogRow { id: string; group?: string | null; colorHex?: string | null; gloss?: string | null; grain?: string | null }

const HEX = /^#[0-9a-f]{6}$/i;
const HEX3 = /^#[0-9a-f]{3}$/i;
export function normalizeHex(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (HEX.test(s)) return s.toLowerCase();
  if (HEX3.test(s)) return `#${s.slice(1).split('').map((c) => c + c).join('')}`.toLowerCase();
  return null;
}

/** Grupa de catalog → categoria (ca eticheta PAL / MDF / Sticla din lista, materialKindOf din spatiul de lucru) */
export function kindOfGroup(group: string | null | undefined): SceneMaterialKind {
  switch (group) {
    case 'MDF_FINISHED': return 'MDF';
    case 'GLASS': return 'GLASS';
    case 'WORKTOP': return 'WORKTOP';
    case 'PRODUCT': return 'PRODUCT';
    case 'HARDWARE': return 'METAL';
    default: return 'PAL';
  }
}

export function sceneVisuals(rows: readonly SceneCatalogRow[], kindOf?: (row: SceneCatalogRow) => SceneMaterialKind | null): SceneVisuals {
  const out: SceneVisuals = {};
  for (const r of rows) {
    if (!r.id) continue;
    const gloss = r.gloss === 'MATTE' || r.gloss === 'SATIN' || r.gloss === 'GLOSS' ? r.gloss : null;
    out[r.id] = {
      color: normalizeHex(r.colorHex),
      gloss,
      grain: r.grain === 'LENGTH' || r.grain === 'WIDTH',
      kind: (kindOf ? kindOf(r) : null) ?? kindOfGroup(r.group),
    };
  }
  return out;
}

/** Categoria unei piese: dupa materialul ei din catalog, altfel dupa felul piesei din motor. */
export function panelKind(p: Pick<ScenePanel, 'mat' | 'role' | 'materialId'>, visuals: SceneVisuals): SceneMaterialKind {
  if (p.mat === 'sticla' || p.role === 'MIRROR') return 'GLASS';
  if (p.mat === 'pfl') return 'BACK';
  if (p.mat === 'blat' || p.role === 'WORKTOP') return 'WORKTOP';
  if (p.role === 'PRODUCT') return 'PRODUCT';
  const v = p.materialId ? visuals[p.materialId] : undefined;
  if (v && (v.kind === 'MDF' || v.kind === 'PAL' || v.kind === 'GLASS')) return v.kind;
  return 'PAL';
}

/* corpul cu usi de oglinda: motorul le socoteste ca sticla, ca la vitrine, deci dupa material nu se deosebesc */
const MIRROR_DOOR_TYPES: ReadonlySet<string> = new Set(['bai_oglinda']);
/** Insemneaza oglinzile unui corp de tipul `tip`: sticla piesei „Oglinda” si usile dulapului cu oglinda. Doar aspectul, nu si pretul. */
export function markMirrors<T extends ScenePanelInput>(tip: unknown, panels: readonly T[]): T[] {
  const doors = MIRROR_DOOR_TYPES.has(String(tip));
  return panels.map((p) => (p.role === 'MIRROR' || (doors && p.mat === 'sticla') ? { ...p, mirrorGlass: true as const } : p));
}
/** argintiul oglinzii: catalogul are culoarea sticlei, nu a ei */
const MIRROR_COLOR = '#dbe5e9';

/** Culorile modului „colorat pe categorii” (aceleasi tonuri ca etichetele listei: PAL salvie, MDF nuc, sticla albastru). */
export const SCENE_CATEGORY_COLORS: Record<SceneMaterialKind, string> = {
  PAL: '#7f9a7a', MDF: '#8a5a3c', GLASS: '#6fa3c7', WORKTOP: '#c9b48f', BACK: '#d9d4c8', PRODUCT: '#a49c90', METAL: '#8e969c',
};
/** Culoarea neutra cand catalogul nu are culoarea materialului (nu o culoare inventata „reala”). */
export const SCENE_NEUTRAL_COLORS: Record<SceneMaterialKind, string> = {
  PAL: '#e6dfd2', MDF: '#ece6dc', GLASS: '#cfe3ee', WORKTOP: '#b9a586', BACK: '#efe9de', PRODUCT: '#d8d0c4', METAL: '#9aa1a6',
};

/** Culoarea, luciul si fibra unei piese: din catalog cand exista, altfel neutra pe categorie; `byCategory` = modul pe categorii. */
export function panelLook(p: Pick<ScenePanel, 'mat' | 'role' | 'materialId' | 'mirrorGlass'>, visuals: SceneVisuals, byCategory = false): SceneViewMaterial {
  const kind = panelKind(p, visuals);
  if (byCategory) return { color: SCENE_CATEGORY_COLORS[kind], gloss: 'MATTE', grain: false, kind, fromCatalog: false };
  if (p.mirrorGlass) return { color: MIRROR_COLOR, gloss: 'GLOSS', grain: false, kind: 'GLASS', fromCatalog: false, mirrorGlass: true };
  const v = p.materialId ? visuals[p.materialId] : undefined;
  const gloss: SceneGloss = v?.gloss ?? (kind === 'GLASS' ? 'GLOSS' : 'MATTE');
  if (v?.color) return { color: v.color, gloss, grain: v.grain, kind, fromCatalog: true };
  return { color: SCENE_NEUTRAL_COLORS[kind], gloss, grain: Boolean(v?.grain), kind, fromCatalog: false };
}

/* ---------------------------------------------------------------------------------------------------------------- */
/* intrarea scenei din ciorna si rezultatul motorului (serverul si calculul local din browser)                       */
/* ---------------------------------------------------------------------------------------------------------------- */
type AnyRec = Record<string, unknown>;
const rec = (v: unknown): AnyRec => (v && typeof v === 'object' && !Array.isArray(v) ? (v as AnyRec) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const fin = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const ROTS: readonly number[] = [0, 90, 180, 270];

/** Randul motorului → randul pe perete (ca zona listei: superior → sus, coloane, panouri, mobilier). */
export function sceneRowOf(r: AnyRec): SceneRow {
  if (isFurnitureShape(r.forma)) return 'furniture';
  if (r.forma === 'front' || r.forma === 'panou') return 'panel';
  if (r.suspendat === true || r.zona === 'frontUpper') return 'wall';
  if (r.zona === 'frontTall') return 'tall';
  return 'base';
}

/** `amplasare` din ciorna (validata de schema; aici doar citita, ce nu e valid se ignora). */
export function readPlacements(v: unknown): ScenePlacement[] | null {
  const list = arr(v).map(rec).filter((p) => fin(p.x) !== null && fin(p.y) !== null && fin(p.z) !== null && ROTS.includes(Number(p.rot)));
  return list.length ? list.map((p) => ({ x: p.x as number, y: p.y as number, z: p.z as number, rot: Number(p.rot) as SceneRotation, ...(p.mirror === true ? { mirror: true } : {}) })) : null;
}

export function readWalls(v: unknown): SceneWallInput[] | null {
  const list = arr(v).map(rec).filter((w) => typeof w.id === 'string' && [w.x0, w.z0, w.x1, w.z1].every((n) => fin(n) !== null));
  return list.length ? list.map((w) => ({ id: w.id as string, x0: w.x0 as number, z0: w.z0 as number, x1: w.x1 as number, z1: w.z1 as number, ...(fin(w.heightMm) !== null ? { heightMm: w.heightMm as number } : {}) })) : null;
}

const OPENING_KINDS: readonly string[] = ['DOOR', 'DOOR_DOUBLE', 'WINDOW', 'WINDOW_WIDE', 'OUTLET'];
/** `goluri` din camera ciornei (validate de schema; ce nu e valid se ignora) */
export function readOpenings(v: unknown): SceneOpening[] | null {
  const list = arr(v).map(rec).filter((o) => typeof o.perete === 'string' && OPENING_KINDS.includes(String(o.fel)) && [o.cotaMm, o.latimeMm, o.inaltimeMm, o.parapetMm].every((n) => fin(n) !== null));
  return list.length ? list.map((o) => ({ wall: o.perete as string, kind: o.fel as SceneOpeningKind, offset: o.cotaMm as number, width: o.latimeMm as number, height: o.inaltimeMm as number, sill: o.parapetMm as number })) : null;
}

/** `culori` din camera ciornei */
export function readRoomColors(v: unknown): SceneRoomColors | null {
  const c = rec(v);
  const wall = normalizeHex(c.pereti), floor = normalizeHex(c.podea);
  const pattern = (['PARCHET', 'SPIC', 'GRESIE'] as const).find((p) => p === c.model);
  return wall && floor ? { wall, floor, ...(pattern ? { pattern } : {}) } : null;
}

/** Camera ciornei → camera scenei (serverul, clientul si spatiul de lucru citesc aceleasi campuri). */
export function readSceneRoom(c: AnyRec, name: string): SceneRoomInput {
  const openings = readOpenings(c.goluri), colors = readRoomColors(c.culori);
  return { id: c.id as string, name, pereti: readWalls(c.pereti), ...(openings ? { openings } : {}), ...(colors ? { colors } : {}) };
}

export function readPozitie(v: unknown): SceneCabinetInput['pozitie'] {
  const p = rec(v);
  if (typeof p.perete !== 'string' || !p.perete) return null;
  return {
    perete: p.perete, ordine: fin(p.ordine) ?? 0,
    ...(fin(p.cotaMm) !== null ? { cotaMm: p.cotaMm as number } : {}),
    ...(fin(p.inaltimeMontajMm) !== null ? { inaltimeMontajMm: p.inaltimeMontajMm as number } : {}),
  };
}

/** Ciorna (sau datele unei versiuni) + rezultatul motorului → intrarea scenei. Corpurile fara desen raman afara. */
export function sceneInputFromPriced(
  draft: { camere?: unknown; corpuri?: unknown },
  result: { rezultate?: unknown },
  nameOf: (corp: AnyRec) => string,
): { rooms: SceneRoomInput[]; cabinets: SceneCabinetInput[] } {
  const rooms: SceneRoomInput[] = arr(draft.camere).map(rec).filter((c) => typeof c.id === 'string')
    .map((c) => readSceneRoom(c, typeof c.nume === 'string' ? c.nume : ''));
  const byId = new Map(arr(draft.corpuri).map(rec).map((c) => [String(c.id ?? ''), c] as const));
  const cabinets: SceneCabinetInput[] = [];
  for (const row of arr(result.rezultate).map(rec)) {
    const corp0 = rec(row.corp);
    const corp = byId.get(String(corp0.id ?? '')) ?? corp0;
    const r = rec(row.r);
    let layout: CabinetLayout;
    try {
      layout = layoutFromResult(r as unknown as EngineCabinetResult, cabinetExtras(corp));
    } catch {
      continue;
    }
    if (!layout.panels.length) continue;
    const W = fin(r.W), H = fin(r.H), D = fin(r.D);
    cabinets.push({
      id: String(corp.id ?? ''),
      name: nameOf(corp),
      roomId: typeof corp.cameraId === 'string' ? corp.cameraId : '',
      quantity: Math.max(1, Math.floor(fin(row.q) ?? fin(corp.cantitate) ?? 1)),
      row: sceneRowOf(r),
      corner: r.forma === 'colt',
      layout: { width: layout.width, height: layout.height, depth: layout.depth, approximate: layout.approximate, panels: markMirrors(corp.tip, layout.panels) },
      ...(layout.mountMm !== undefined ? { mountMm: layout.mountMm } : {}),
      ...(W !== null && H !== null && D !== null ? { size: [W, H, D] as [number, number, number] } : {}),
      pozitie: readPozitie(rec(corp.sursa).pozitie),
      amplasare: readPlacements(corp.amplasare),
    });
  }
  return { rooms, cabinets };
}

/* ---------------------------------------------------------------------------------------------------------------- */
/* vederea compacta (lista alba): aceeasi forma pentru firma (din calculul local) si pentru client (de la server)     */
/* ---------------------------------------------------------------------------------------------------------------- */
export interface SceneViewMaterial { color: string; gloss: SceneGloss; grain: boolean; kind: SceneMaterialKind; fromCatalog: boolean; /** oglinda (`kind` ramane GLASS): opaca si lucioasa */ mirrorGlass?: true }
/** o piesa: i = numarul corpului in camera, m = materialul (index), f = fata (usa / sertar / front), b = [x,y,z,w,h,d] mm (centru + marimi) */
export interface SceneViewPanel { i: number; m: number; f: boolean; b: [number, number, number, number, number, number] }
export interface SceneViewRoom {
  name: string;
  walls: { x0: number; z0: number; x1: number; z1: number; height: number }[];
  /** numele curatat, marimea din oferta (mm, lipseste la colt); `hung` = nu sta pe podea (prins pe perete) */
  items: { nr: number; name: string; size?: [number, number, number]; hung?: true }[];
  panels: SceneViewPanel[];
  bounds: { min: [number, number, number]; max: [number, number, number] };
  approximate: boolean;
  /** golurile camerei clientului: w = indexul peretelui din `walls` */
  openings?: SceneViewOpening[];
  colors?: SceneRoomColors;
}
export interface SceneViewOpening { w: number; kind: SceneOpeningKind; offset: number; width: number; height: number; sill: number }
export interface SceneView { rooms: SceneViewRoom[]; materials: SceneViewMaterial[] }

const SCENE_FRONT_ROLES = new Set(['DOOR', 'DRAWER_FRONT', 'APPLIANCE_FRONT']);
const r0 = (v: number) => Math.round(v);

/** Scena → vederea compacta: doar geometria si aspectul materialelor (fara id-uri de material, surse sau preturi);
 *  materialele identice ca aspect se unesc. `nameOf` curata numele (serverul scoate datele de contact). */
export function sceneView(scene: readonly SceneRoom[], visuals: SceneVisuals, nameOf: (name: string, fallback: string) => string = (n, f) => n.trim() || f): SceneView {
  const materials: SceneViewMaterial[] = [];
  const index = new Map<string, number>();
  const materialOf = (p: ScenePanel): number => {
    const look = panelLook(p, visuals);
    const key = `${look.color}|${look.gloss}|${look.grain}|${look.kind}|${look.fromCatalog}|${look.mirrorGlass ?? false}`;
    let i = index.get(key);
    if (i === undefined) {
      i = materials.length;
      materials.push(look);
      index.set(key, i);
    }
    return i;
  };
  const rooms: SceneViewRoom[] = scene.map((room) => ({
    name: nameOf(room.name, 'Alte corpuri'),
    walls: room.walls.map((w) => ({ x0: r0(w.x0), z0: r0(w.z0), x1: r0(w.x1), z1: r0(w.z1), height: r0(w.height) })),
    items: room.items.map((it) => ({
      nr: it.nr, name: nameOf(it.name, 'Corp'),
      ...(it.size ? { size: it.size.map(r0) as [number, number, number] } : {}), ...(it.placement.y > 0 ? { hung: true as const } : {}),
    })),
    panels: room.panels.map((p) => ({ i: p.item, m: materialOf(p), f: SCENE_FRONT_ROLES.has(p.role), b: [r0(p.x), r0(p.y), r0(p.z), Math.max(1, r0(p.w)), Math.max(1, r0(p.h)), Math.max(1, r0(p.d))] as [number, number, number, number, number, number] })),
    bounds: { min: room.bounds.min.map(r0) as [number, number, number], max: room.bounds.max.map(r0) as [number, number, number] },
    approximate: room.approximate,
    ...(room.openings ? { openings: room.openings.map((o) => ({ w: room.walls.findIndex((w) => w.id === o.wall), kind: o.kind, offset: r0(o.offset), width: r0(o.width), height: r0(o.height), sill: r0(o.sill) })) } : {}),
    ...(room.colors ? { colors: { ...room.colors } } : {}),
  }));
  return { rooms, materials };
}
