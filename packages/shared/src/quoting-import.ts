import { z } from 'zod';
import {
  DESK_PEDESTAL_W,
  PANEL_T,
  PIECE3D_KINDS,
  PIECE3D_RULES,
  configHasFronts,
  describePieceConfig,
  isPieceConfig3d,
  normalizePieceConfig,
  pieceBaseHeight,
  pieceConfig3dSchema,
  resolvePieceLayout,
  type Piece3dKind,
  type PieceConfig3d,
} from './questionnaire/piece3d/config';
import { TABLE_HEIGHT, bedFootprint } from './questionnaire/piece3d/furniture-config';

/* OR-5a (D-OR-19, D-OR-31, D-OR-32, D-OR-33): importul pieselor 3D ale clientului in proiectul de ofertare al preluarii.
   Maparea e PURA si DETERMINISTA (fara AI, fara ceas, fara id-uri aleatoare): aceeasi cerere da mereu aceleasi corpuri.
   Iesirea are doar campurile hotarate de import; backendul completeaza optiunile implicite ale tipului (din motor), id-urile
   finale, camera si lotul, apoi calculeaza pretul cu catalogul firmei. docs/19 §6.2 si §6.5 (formatul bucatariei). */

// ---------------------------------------------------------------------------------------------------------------------
// Semnele pe corp: „de verificat” (CHECK) si „alege” (CHOOSE)
// ---------------------------------------------------------------------------------------------------------------------
export const IMPORT_FLAG_CODES = [
  'decor', // decorul / materialul = implicitul firmei, in categoria aleasa de client (de verificat)
  'firmMaterial', // clientul vrea recomandarea firmei (de verificat)
  'front', // categoria clientului nu are implicit in catalogul firmei (alege)
  'plinth', // soclul firmei difera de al clientului (de verificat)
  'handle', // manerul = implicitul firmei (de verificat)
  'pistons', // clientul a cerut usi pe pistoane, fara sa spuna care (de verificat)
  'product', // produsul cumparat se alege din catalogul firmei (alege)
  'composite', // piesa a devenit mai multe corpuri (birou, lavoar, hol) — de verificat impartirea
  'appliance', // electrocasnic in bucatarie: nisa / frontul de verificat
  'kitchenPlan', // bucataria propusa (formatul 3D) — pozitiile de verificat
  'zonesDontFit', // dupa soclul firmei zonele nu mai incap: motorul lasa interiorul si fronturile in afara pretului (alege; pus de server dupa calcul)
  'ai', // OR-5: corpul a fost propus de AI (din schita firmei sau din cerere) — de verificat
  'proposal', // OR-8a (D-OR-33): bucataria propusa din raspunsuri (fara plan 3D) — „propunere — de verificat”
] as const;
export type ImportFlagCode = (typeof IMPORT_FLAG_CODES)[number];
export const IMPORT_CHOOSE_FLAGS: readonly ImportFlagCode[] = ['front', 'product', 'zonesDontFit'];
export const importFlagKind = (code: ImportFlagCode): 'CHECK' | 'CHOOSE' => (IMPORT_CHOOSE_FLAGS.includes(code) ? 'CHOOSE' : 'CHECK');

// ---------------------------------------------------------------------------------------------------------------------
// `sursa` pe corpul din ciorna (validata in quotingDraftSchema)
// ---------------------------------------------------------------------------------------------------------------------
export const IMPORT_SOURCE_KEY_RE = /^room:[A-Za-z0-9_-]{1,60}$/;
/** OR-5: cheia unui corp propus de AI: ai:<12 hex din citire>:<camera>-<perete>-<corp> */
export const AI_SOURCE_KEY_RE = /^ai:[0-9a-f]{12}:[0-9]{1,2}-[0-9]{1,2}-[0-9]{1,2}$/;
export const importSourceSchema = z
  .object({
    cheie: z.string().max(80).refine((k) => IMPORT_SOURCE_KEY_RE.test(k) || AI_SOURCE_KEY_RE.test(k), 'invalid source key'),
    lot: z.string().min(1).max(64),
    parte: z.string().min(1).max(32),
    semne: z.array(z.enum(IMPORT_FLAG_CODES)).max(IMPORT_FLAG_CODES.length).optional(),
    pozitie: z
      .object({
        perete: z.string().min(1).max(20),
        ordine: z.number().int().min(0).max(500),
        cotaMm: z.number().int().min(0).max(100_000).optional(),
        inaltimeMontajMm: z.number().int().min(0).max(10_000).optional(),
      })
      .strict()
      .optional(),
    culoare: z.string().max(40).optional(),
    // OR-5: ce a observat AI la corp (textul lui, scurt) si cat de sigur a fost — raman pe corp pana le sterge firma
    nota: z.string().max(600).optional(),
    incredere: z.enum(['mare', 'medie', 'mica']).optional(),
  })
  .strict();
export type ImportSource = z.infer<typeof importSourceSchema>;

// ---------------------------------------------------------------------------------------------------------------------
// D-OR-33: formatul unei bucatarii 3D (corpuri jos / sus / coloane pe pereti, colt, electrocasnice)
// Sprintul PL-4 (bucataria in Studio 3D) scrie acest format in `answers.kitchen3d` al camerei KITCHEN; importul il
// citeste fara cod nou. Cotele in mm; inaltimea unui corp = a carcasei (fara soclu si blat), ca in ofertare.
// ---------------------------------------------------------------------------------------------------------------------
export const KITCHEN3D_LEVELS = ['BASE', 'WALL', 'TALL'] as const;
export const KITCHEN3D_UNIT_KINDS = [
  'DOORS', // jos: usi + polite; sus: usi
  'DRAWERS', // jos: sertare
  'OPEN', // polite fara fronturi
  'SINK', // jos: chiuveta
  'CORNER', // jos: corp de colt (latime pe peretele lui + bratul pe peretele vecin)
  'OVEN', // jos: cuptor sub blat; coloana: cuptor in coloana
  'DISHWASHER', // jos: masina de vase incorporata (doar frontul)
  'FRIDGE', // coloana: frigider incorporat (coloana + frontul)
  'HOOD', // sus: corpul hotei
  'FLAP', // sus: clapeta pe pistoane
  'PANTRY', // coloana de depozitare
  'FILLER', // umplere
] as const;
export type Kitchen3dLevel = (typeof KITCHEN3D_LEVELS)[number];
export type Kitchen3dUnitKind = (typeof KITCHEN3D_UNIT_KINDS)[number];
export const KITCHEN3D_MAX_WALLS = 6;
export const KITCHEN3D_MAX_UNITS = 80;
const kmm = z.number().int().min(1).max(20_000);
const kId = z.string().regex(/^[A-Za-z0-9_-]{1,20}$/);
// ce combinatii de nivel si fel exista (restul e refuzat de schema)
export const KITCHEN3D_KINDS_BY_LEVEL: Record<Kitchen3dLevel, readonly Kitchen3dUnitKind[]> = {
  BASE: ['DOORS', 'DRAWERS', 'OPEN', 'SINK', 'CORNER', 'OVEN', 'DISHWASHER', 'FILLER'],
  WALL: ['DOORS', 'OPEN', 'HOOD', 'FLAP', 'FILLER'],
  TALL: ['PANTRY', 'OVEN', 'FRIDGE', 'FILLER'],
};
export const kitchen3dUnitSchema = z
  .object({
    id: kId,
    wall: kId,
    level: z.enum(KITCHEN3D_LEVELS),
    kind: z.enum(KITCHEN3D_UNIT_KINDS),
    // cota de la capatul din stanga al peretelui
    offsetMm: z.number().int().min(0).max(20_000),
    widthMm: kmm,
    heightMm: kmm.optional(),
    depthMm: kmm.optional(),
    // corpurile suspendate: cota fata de podea a marginii de jos
    mountingHeightMm: z.number().int().min(0).max(5_000).optional(),
    doors: z.number().int().min(0).max(4).optional(),
    drawers: z.number().int().min(1).max(6).optional(),
    shelves: z.number().int().min(0).max(8).optional(),
    // CORNER: peretele vecin si bratul pe el
    corner: z.object({ otherWall: kId, armMm: kmm }).strict().optional(),
  })
  .strict();
export const kitchen3dSchema = z
  .object({
    version: z.literal(1),
    walls: z.array(z.object({ id: kId, lengthMm: kmm, heightMm: kmm.optional() }).strict()).min(1).max(KITCHEN3D_MAX_WALLS),
    units: z.array(kitchen3dUnitSchema).min(1).max(KITCHEN3D_MAX_UNITS),
    frontStyle: z.enum(['PUSH', 'HANDLE']).optional(),
  })
  .strict()
  .superRefine((k, ctx) => {
    const walls = new Set(k.walls.map((w) => w.id));
    if (walls.size !== k.walls.length) ctx.addIssue({ code: 'custom', path: ['walls'], message: 'duplicate wall id' });
    const ids = new Set<string>();
    k.units.forEach((u, i) => {
      if (ids.has(u.id)) ctx.addIssue({ code: 'custom', path: ['units', i, 'id'], message: 'duplicate unit id' });
      ids.add(u.id);
      if (!walls.has(u.wall)) ctx.addIssue({ code: 'custom', path: ['units', i, 'wall'], message: 'unknown wall' });
      if (!KITCHEN3D_KINDS_BY_LEVEL[u.level].includes(u.kind)) ctx.addIssue({ code: 'custom', path: ['units', i, 'kind'], message: 'kind not allowed on level' });
      if (u.kind === 'CORNER' && (!u.corner || !walls.has(u.corner.otherWall) || u.corner.otherWall === u.wall)) {
        ctx.addIssue({ code: 'custom', path: ['units', i, 'corner'], message: 'corner needs another wall' });
      }
      if (u.kind !== 'CORNER' && u.corner) ctx.addIssue({ code: 'custom', path: ['units', i, 'corner'], message: 'only corner units have an arm' });
      const wall = k.walls.find((w) => w.id === u.wall);
      if (wall && u.offsetMm + u.widthMm > wall.lengthMm + 1) ctx.addIssue({ code: 'custom', path: ['units', i, 'widthMm'], message: 'unit exceeds wall' });
      // coltul sta la un capat al peretelui lui, iar bratul incape pe peretele vecin
      if (u.kind === 'CORNER' && u.corner && wall) {
        const other = k.walls.find((w) => w.id === u.corner!.otherWall);
        if (u.offsetMm > 1 && u.offsetMm + u.widthMm < wall.lengthMm - 1) ctx.addIssue({ code: 'custom', path: ['units', i, 'offsetMm'], message: 'corner must sit at a wall end' });
        if (other && u.corner.armMm > other.lengthMm + 1) ctx.addIssue({ code: 'custom', path: ['units', i, 'corner', 'armMm'], message: 'corner arm exceeds the other wall' });
      }
    });
  });
export type Kitchen3d = z.infer<typeof kitchen3dSchema>;
export type Kitchen3dUnit = z.infer<typeof kitchen3dUnitSchema>;

// ---------------------------------------------------------------------------------------------------------------------
// Intrarile si iesirile maparii
// ---------------------------------------------------------------------------------------------------------------------
/** Ce pune maparea la o bucatarie unde clientul nu a dat cota sau numarul de usi. */
export interface ImportKitchenDefaults {
  baseHeightMm: number;
  baseDepthMm: number;
  wallHeightMm: number;
  wallDepthMm: number;
  tallHeightMm: number;
  tallDepthMm: number;
  frontGapMm: number;
  ovenNicheMm: number;
  /** usile unui corp nou; regula firmei sta doar in motorul de pret, deci vine ca functie */
  doorsFor: (type: string, widthMm: number) => number;
}
const PLATFORM_KITCHEN: ImportKitchenDefaults = {
  baseHeightMm: 742, baseDepthMm: 560, wallHeightMm: 720, wallDepthMm: 320, tallHeightMm: 2140, tallDepthMm: 560, frontGapMm: 4, ovenNicheMm: 600,
  doorsFor: (_type, widthMm) => (widthMm > 600 ? 2 : 1),
};

/** Grupa catalogului (CATALOG_ITEM_GROUPS) in care e articolul implicit al firmei; null = fara implicit. */
export interface ImportFirmDefaults {
  plinthHeightMm: number;
  plinthHeightKitchenMm: number | null;
  frontDefaultGroup: string | null;
  carcassDefaultGroup: string | null;
  /** cotele cu care porneste firma un corp nou (docs/23 §11); lipsa = ale platformei, ca la estimarea cererii */
  kitchen?: ImportKitchenDefaults;
}

/** O camera a cererii, cum o vede membrul pe fisa de lucru. */
export interface ImportRoomInput {
  id: string;
  roomType: string;
  answers: Record<string, unknown> | null;
}

/** OR-8a (D-OR-33): `kitchenAnswers` = bucataria propusa din raspunsuri (fara `kitchen3d`), marcata „propunere — de verificat” */
export type ImportOrigin = 'piece3d' | 'kitchen3d' | 'kitchenAnswers';

/** Un corp propus: doar campurile hotarate de import (backendul completeaza restul din tipul motorului). */
export interface ImportCabinetSpec {
  parte: string;
  tip: string;
  nume: string;
  latime: number;
  inaltime: number;
  adancime: number;
  latime2?: number;
  cantitate: number;
  usi: number;
  sertare: number;
  polite: number;
  bara: boolean;
  zones?: { columns: { widthMm?: number; cells: ImportZoneCell[] }[] };
  piesa?: Record<string, unknown>;
  produsId?: null;
  optiuni: Record<string, unknown>;
  semne: ImportFlagCode[];
  pozitie?: ImportSource['pozitie'];
  culoare?: string;
  /** locul fiecarei bucati fata de piesa clientului (mijlocul ei, la podea, fata spre +Z), in mm; lipsa = chiar mijlocul piesei.
   *  Doar pentru asezarea in camera (studio-to-quoting); nu ajunge in ciorna. */
  offsets?: ImportPartOffset[];
}
export interface ImportPartOffset {
  x: number;
  y: number;
  z: number;
}
export interface ImportZoneCell {
  type: 'OPEN' | 'DOOR' | 'DRAWERS';
  fill?: 'SHELVES' | 'HANGING';
  count?: number;
  heightMm?: number;
  doorLeaves?: 1 | 2;
}

export type ImportPieceProblem = 'TOO_COMPLEX' | 'INVALID';

export interface ImportPiecePlan {
  key: string;
  roomId: string;
  origin: ImportOrigin;
  /** Piece3dKind pentru piese, 'KITCHEN' pentru bucatarie */
  kind: Piece3dKind | 'KITCHEN';
  /** numele piesei (RO, din registrul configuratorului; fara text liber al clientului) */
  title: string;
  /** tipul camerei de ofertare propuse (tipurile motorului: dormitor, living, hol, baie, birou, bucatarie) */
  roomKind: string;
  fingerprint: string;
  /** descrierea configuratiei pentru firma (RO), ca pe fisa de lucru */
  description: string;
  cabinets: ImportCabinetSpec[];
  problem: ImportPieceProblem | null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Amprenta sursei (ce a ales clientul), nu a iesirii: o schimbare a maparii nu marcheaza piesele ca schimbate
// ---------------------------------------------------------------------------------------------------------------------
export function stableStringify(v: unknown): string {
  if (v === undefined) return 'null';
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`)
    .join(',')}}`;
}
function fnv1a(text: string, seed: number): string {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}
export function importFingerprint(v: unknown): string {
  const s = stableStringify(v);
  return fnv1a(s, 0x811c9dc5) + fnv1a(s, 0x01234567);
}

// raspunsurile camerei care schimba corpurile (restul — note, buget — nu)
// (bucataria: materialul fronturilor de jos / de sus si alegerea „separat”, citite de cabinetsForKitchen)
const RELEVANT_ANSWERS = ['config3d', 'material', 'count', 'liftUpDoors', 'kitchen3d', 'frontMaterialBase', 'frontMaterialWall', 'separateFrontMaterials'] as const;
export function sourceFingerprint(room: ImportRoomInput): string {
  const a = room.answers ?? {};
  const picked: Record<string, unknown> = { roomType: room.roomType };
  for (const k of RELEVANT_ANSWERS) if (a[k] !== undefined) picked[k] = a[k];
  return importFingerprint(picked);
}

export const importSourceKey = (roomId: string): string => `room:${roomId}`;

// ---------------------------------------------------------------------------------------------------------------------
// Ajutoare
// ---------------------------------------------------------------------------------------------------------------------
const mm = (m: number): number => Math.max(1, Math.round(m * 1000));
/** inaltimea de montaj in mm (0 = pe podea) */
const mountMm = (config: PieceConfig3d): number => Math.round((config.mountingHeightM ?? 0) * 1000);
const PIECE_ROOM_PREFIX = 'PIECE_';

/** Tipul piesei dintr-o camera `PIECE_<tip>`; null pentru alte camere. */
export function pieceKindOfRoom(roomType: string): Piece3dKind | null {
  if (!roomType.startsWith(PIECE_ROOM_PREFIX)) return null;
  const kind = roomType.slice(PIECE_ROOM_PREFIX.length);
  return (PIECE3D_KINDS as readonly string[]).includes(kind) ? (kind as Piece3dKind) : null;
}

const ROOM_KIND_BY_PIECE: Record<Piece3dKind, string> = {
  WARDROBE: 'dormitor', DRESSER: 'dormitor', NIGHTSTAND: 'dormitor', BED: 'dormitor',
  BOOKCASE: 'living', TV_UNIT: 'living', SIDEBOARD: 'living', WALL_CABINET: 'living', TABLE: 'living',
  SOFA: 'living', ARMCHAIR: 'living', OTTOMAN: 'living',
  SHOE_CABINET: 'hol', ENTRYWAY: 'hol', BENCH: 'hol',
  DESK: 'birou',
  BATHROOM_VANITY: 'baie',
};
// ordinea de departajare cand o scena are tot atatea piese din doua tipuri de camera
const ROOM_KIND_ORDER = ['bucatarie', 'dormitor', 'living', 'hol', 'birou', 'baie', 'dressing'];

/** Tipul camerei de ofertare dedus din piesele ei (cel mai frecvent; la egalitate, ordinea fixa). */
export function roomKindForPieces(kinds: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const k of kinds) counts.set(k, (counts.get(k) ?? 0) + 1);
  let best = 'living';
  let bestN = 0;
  for (const k of ROOM_KIND_ORDER) {
    const n = counts.get(k) ?? 0;
    if (n > bestN) { best = k; bestN = n; }
  }
  return best;
}

// categoria frontului din raspunsul `material` al camerei (valorile din finish-sets.ts / enums Material)
type MaterialChoice = { kind: 'group'; group: 'SHEET' | 'MDF_FINISHED' } | { kind: 'firm' } | { kind: 'other' } | { kind: 'none' };
export function materialChoiceOf(material: unknown): MaterialChoice {
  if (material === undefined || material === null || material === 'FIRM_DECIDES') return { kind: 'firm' };
  if (material === 'NO_FRONTS') return { kind: 'none' };
  if (material === 'PAL') return { kind: 'group', group: 'SHEET' };
  if (typeof material === 'string' && (material === 'MDF' || material.startsWith('MDF_'))) return { kind: 'group', group: 'MDF_FINISHED' };
  return { kind: 'other' };
}
function materialFlags(material: unknown, defaultGroup: string | null): ImportFlagCode[] {
  const c = materialChoiceOf(material);
  if (c.kind === 'none') return [];
  if (c.kind === 'firm') return ['firmMaterial'];
  if (c.kind === 'group' && defaultGroup === c.group) return ['decor'];
  return ['front'];
}

const uniq = <T>(xs: T[]): T[] => [...new Set(xs)];
const NO_COUNTS = { usi: 0, sertare: 0, polite: 0, bara: false } as const;

// ---------------------------------------------------------------------------------------------------------------------
// Zonele: configuratorul (metri, coloane × zone de sus in jos) → zonele motorului (mm, aceeasi ordine)
// ---------------------------------------------------------------------------------------------------------------------
/** usa dubla peste 65 cm de coloana (acelasi prag ca in configurator, pieceConfigTotals / model.ts) */
export const IMPORT_DOUBLE_DOOR_MIN_M = 0.65;
export const IMPORT_MAX_ZONE_TOTAL = 50;

export function zonesFromPieceConfig(kind: Piece3dKind, config: PieceConfig3d): NonNullable<ImportCabinetSpec['zones']> {
  const layout = resolvePieceLayout(kind, config);
  const sliding = config.doorMode === 'SLIDING';
  const columns = config.columns.map((col, ci) => {
    const colW = layout[ci]?.width ?? 0;
    const cells: ImportZoneCell[] = col.zones.map((z) => {
      const type: ImportZoneCell['type'] = z.type === 'DRAWERS' || z.type === 'TILT_OUT' ? 'DRAWERS' : z.type === 'DOOR' && !sliding ? 'DOOR' : 'OPEN';
      const cell: ImportZoneCell = { type };
      let fill: ImportZoneCell['fill'] = z.fill === 'SHELVES' || z.fill === 'HANGING' ? z.fill : z.type === 'SHELVES' ? 'SHELVES' : z.type === 'HANGING' ? 'HANGING' : undefined;
      let count: number | undefined;
      if (type === 'DRAWERS') count = Math.max(1, z.count ?? 1);
      else if (fill) count = Math.max(fill === 'HANGING' ? 1 : 0, z.count ?? 1);
      else if (z.type === 'DOOR' && (z.count ?? 0) > 0) { fill = 'SHELVES'; count = z.count; } // forma veche: usa cu polite
      if (fill) cell.fill = fill;
      if (count !== undefined) cell.count = count;
      if (z.heightM !== undefined) cell.heightMm = mm(z.heightM);
      if (type === 'DOOR') cell.doorLeaves = colW > IMPORT_DOUBLE_DOOR_MIN_M ? 2 : 1;
      return cell;
    });
    // cel putin un compartiment liber pe coloana: soclul firmei poate schimba inaltimea carcasei
    if (cells.length && cells.every((c) => c.heightMm !== undefined)) {
      let k = 0;
      cells.forEach((c, i) => { if ((c.heightMm ?? 0) >= (cells[k].heightMm ?? 0)) k = i; });
      delete cells[k].heightMm;
    }
    const out: { widthMm?: number; cells: ImportZoneCell[] } = { cells };
    if (col.widthM !== undefined) out.widthMm = mm(col.widthM);
    return out;
  });
  if (columns.length && columns.every((c) => c.widthMm !== undefined)) delete columns[columns.length - 1].widthMm;
  return { columns };
}

export function zonesTotalOf(zones: NonNullable<ImportCabinetSpec['zones']>): number {
  let total = 0;
  for (const col of zones.columns) for (const c of col.cells) total += (c.count ?? 0) + (c.type === 'DOOR' ? (c.doorLeaves ?? 1) : 0);
  return total;
}

// ---------------------------------------------------------------------------------------------------------------------
// Maparea unei piese 3D (config3d)
// ---------------------------------------------------------------------------------------------------------------------
interface PieceCtx {
  kind: Piece3dKind;
  config: PieceConfig3d;
  answers: Record<string, unknown>;
  firm: ImportFirmDefaults;
}

// tipul motorului pentru piesele cu coloane (un corp cu zone, D-OR-31)
const ZONED_TYPE: Partial<Record<Piece3dKind, string>> = {
  WARDROBE: 'dor_dulap',
  BOOKCASE: 'liv_biblioteca',
  TV_UNIT: 'liv_comoda_tv',
  SHOE_CABINET: 'hol_pantofar',
  DRESSER: 'dor_comoda',
  NIGHTSTAND: 'dor_noptiera',
  SIDEBOARD: 'corp_baza',
  WALL_CABINET: 'corp_suspendat',
};
const PRODUCT_TYPE: Partial<Record<Piece3dKind, string>> = {
  SOFA: 'prod_canapea',
  ARMCHAIR: 'prod_fotoliu',
  OTTOMAN: 'prod_taburet_tapitat',
};

function baseOf(p: PieceCtx): { soclu: 'picioare' | 'plinta' | 'fara'; clientBaseMm: number } {
  const rules = PIECE3D_RULES[p.kind];
  if (p.config.legs === true && rules.legsOption) return { soclu: 'picioare', clientBaseMm: mm(pieceBaseHeight(p.kind, p.config)) };
  if (rules.hasPlinth) return { soclu: 'plinta', clientBaseMm: mm(pieceBaseHeight(p.kind, p.config)) };
  return { soclu: 'fara', clientBaseMm: 0 };
}

function openingOf(p: PieceCtx): { optiuni: Record<string, unknown>; flags: ImportFlagCode[] } {
  if (!configHasFronts(p.kind, p.config)) return { optiuni: {}, flags: [] };
  const flags: ImportFlagCode[] = [];
  let optiuni: Record<string, unknown> = {};
  if (p.config.doorMode !== 'SLIDING') {
    if (p.config.frontStyle === 'HANDLE') { optiuni = { deschidere: 'balamale' }; flags.push('handle'); }
    else optiuni = { deschidere: 'push' };
  } else if (p.config.frontStyle === 'HANDLE') flags.push('handle');
  if (p.answers.liftUpDoors === true) flags.push('pistons');
  return { optiuni, flags };
}

function colorOf(config: PieceConfig3d): string | undefined {
  if (config.finish === 'CUSTOM') return config.customColor && /^#[0-9a-f]{6}$/i.test(config.customColor) ? config.customColor.toLowerCase() : 'CUSTOM';
  return config.finish;
}

function zonedCabinet(p: PieceCtx, tip: string): ImportCabinetSpec {
  const { soclu, clientBaseMm } = baseOf(p);
  const firmPlinth = p.firm.plinthHeightMm;
  const totalH = mm(p.config.heightM);
  const inaltime = soclu === 'fara' ? totalH : Math.max(1, totalH - firmPlinth);
  const opening = openingOf(p);
  const semne: ImportFlagCode[] = [...opening.flags];
  if (soclu !== 'fara' && firmPlinth !== clientBaseMm) semne.push('plinth');
  const hasFronts = configHasFronts(p.kind, p.config);
  semne.push(...materialFlags(p.answers.material, hasFronts ? p.firm.frontDefaultGroup : p.firm.carcassDefaultGroup));
  const tipFinal = tip === 'dor_dulap' && p.config.doorMode === 'SLIDING' ? 'dor_dulap_glisant' : tip;
  const quantity = p.kind === 'NIGHTSTAND' && p.answers.count !== 'ONE' ? 2 : 1;
  return {
    parte: 'corp',
    tip: tipFinal,
    nume: PIECE3D_RULES[p.kind].itemName,
    latime: mm(p.config.widthM),
    inaltime,
    adancime: mm(p.config.depthM),
    cantitate: quantity,
    ...NO_COUNTS,
    zones: zonesFromPieceConfig(p.kind, p.config),
    optiuni: { ...opening.optiuni, soclu },
    semne: uniq(semne),
    ...(p.config.mountingHeightM !== undefined ? { pozitie: { perete: '-', ordine: 0, inaltimeMontajMm: mm(p.config.mountingHeightM) }, offsets: [{ x: 0, y: mountMm(p.config), z: 0 }] } : {}),
    culoare: colorOf(p.config),
  };
}

function deskCabinets(p: PieceCtx): ImportCabinetSpec[] {
  const W = mm(p.config.widthM);
  const H = mm(p.config.heightM);
  const D = mm(p.config.depthM);
  const mat = materialFlags(p.answers.material, p.firm.carcassDefaultGroup);
  const out: ImportCabinetSpec[] = [{
    parte: 'blat', tip: 'bir_birou', nume: PIECE3D_RULES.DESK.itemName, latime: W, inaltime: H, adancime: D, cantitate: 1,
    ...NO_COUNTS, optiuni: {}, semne: uniq(['composite', ...mat]), culoare: colorOf(p.config),
  }];
  const opening = openingOf(p);
  const baseMm = Math.round(pieceBaseHeight('DESK', p.config) * 1000);
  p.config.columns.slice(0, 2).forEach((col, i) => {
    const single: PieceConfig3d = { ...p.config, columns: [col] };
    out.push({
      parte: `casetiera${i + 1}`,
      tip: 'bir_corp_sertare',
      nume: 'Casetieră',
      latime: mm(DESK_PEDESTAL_W),
      inaltime: Math.max(1, H - mm(PANEL_T) - mm(pieceBaseHeight('DESK', p.config))),
      adancime: Math.max(1, D - 40),
      cantitate: 1,
      ...NO_COUNTS,
      zones: { columns: zonesFromPieceConfig('DESK', single).columns.map((c) => ({ cells: c.cells })) },
      optiuni: { ...opening.optiuni, soclu: 'fara' },
      semne: uniq(['composite', ...opening.flags, ...materialFlags(p.answers.material, configHasFronts('DESK', single) ? p.firm.frontDefaultGroup : p.firm.carcassDefaultGroup)]),
      culoare: colorOf(p.config),
      // sub blat, lipita de piciorul biroului: prima in stanga, a doua in dreapta (deskPedestalLayouts din model.ts)
      offsets: [{ x: (i === 0 ? -1 : 1) * (W / 2 - mm(PANEL_T) - mm(DESK_PEDESTAL_W) / 2), y: baseMm, z: 0 }],
    });
  });
  return out;
}

const VANITY_LEGS_MM = 120; // catalog-model: lavoarul pe podea sta pe 12 cm
function vanityCabinets(p: PieceCtx): ImportCabinetSpec[] {
  const v = p.config.vanity!;
  const W = mm(p.config.widthM);
  const H = mm(p.config.heightM);
  const D = mm(p.config.depthM);
  const units = v.basins === 'DOUBLE' ? 2 : 1;
  const floor = v.mounting === 'FLOOR';
  const firmPlinth = p.firm.plinthHeightMm;
  // ca in configurator (catalog-model): blatul cu cuva ocupa 14 cm deasupra corpului; pe podea, 12 cm de picioare
  const bodyTotal = Math.max(1, H - 140);
  const mount = mountMm(p.config);
  const inaltime = floor ? Math.max(1, bodyTotal - firmPlinth) : bodyTotal;
  const semne: ImportFlagCode[] = ['composite'];
  if (floor && firmPlinth !== VANITY_LEGS_MM) semne.push('plinth');
  const optiuni: Record<string, unknown> = { soclu: floor ? 'picioare' : 'fara' };
  if (v.storage === 'OPEN') optiuni.deschidere = 'fara';
  else if (v.handles === 'HANDLE') { optiuni.deschidere = 'balamale'; semne.push('handle'); }
  else optiuni.deschidere = 'push';
  if (v.storage !== 'OPEN') semne.push(...materialFlags(p.answers.material, p.firm.frontDefaultGroup));
  return [
    {
      parte: 'corp', tip: floor ? 'bai_masca' : 'bai_masca_suspendata', nume: PIECE3D_RULES.BATHROOM_VANITY.itemName,
      latime: W, inaltime, adancime: D, cantitate: 1,
      usi: v.storage === 'DOORS' ? units * 2 : 0, sertare: v.storage === 'DRAWERS' ? units * 2 : 0, polite: 0, bara: false,
      optiuni, semne: uniq(semne), culoare: colorOf(p.config),
      ...(!floor && p.config.mountingHeightM !== undefined ? { pozitie: { perete: '-', ordine: 0, inaltimeMontajMm: mm(p.config.mountingHeightM) } } : {}),
      ...(mount ? { offsets: [{ x: 0, y: mount, z: 0 }] } : {}),
    },
    {
      parte: 'lavoar', tip: 'prod_lavoar', nume: 'Lavoar', latime: Math.round(W / units), inaltime: 150, adancime: D, cantitate: units,
      ...NO_COUNTS, produsId: null, optiuni: {}, semne: ['product', 'composite'],
      // pe corp, cate unul pe jumatate la doua cuve
      offsets: Array.from({ length: units }, (_, i) => ({ x: -W / 2 + (W / units) * (i + 0.5), y: mount + bodyTotal, z: 0 })),
    },
  ];
}

function entrywayCabinets(p: PieceCtx): ImportCabinetSpec[] {
  const e = p.config.entryway!;
  const W = mm(p.config.widthM);
  const H = mm(p.config.heightM);
  const D = mm(p.config.depthM);
  const seat = 450; // ca in configurator (catalog-model: seatH 0,45 m; cutia de jos are 7 cm)
  const clientBase = 70;
  const firmPlinth = p.firm.plinthHeightMm;
  const n = Math.ceil(W / 600);
  const mirrorW = e.mirror === 'NONE' ? 0 : Math.round(W * 0.32);
  // oglinda la capatul ales de client, cuierul pe restul latimii; amandoua cu spatele pe perete, deasupra bancii
  const mirrorSide = e.mirror === 'LEFT' ? -1 : 1;
  const out: ImportCabinetSpec[] = [
    {
      parte: 'banca', tip: 'hol_pantofar', nume: 'Bancă cu pantofar', latime: W, inaltime: Math.max(1, seat - firmPlinth), adancime: D, cantitate: 1,
      usi: e.shoeStorage === 'DOORS' ? n : 0, sertare: 0, polite: 1, bara: false,
      optiuni: { soclu: 'plinta', deschidere: e.shoeStorage === 'DOORS' ? 'push' : 'fara' },
      semne: uniq(['composite', ...(firmPlinth !== clientBase ? (['plinth'] as ImportFlagCode[]) : []), ...materialFlags(p.answers.material, e.shoeStorage === 'DOORS' ? p.firm.frontDefaultGroup : p.firm.carcassDefaultGroup)]),
      culoare: colorOf(p.config),
    },
    {
      parte: 'cuier', tip: 'hol_cuier', nume: 'Cuier', latime: Math.max(1, W - mirrorW), inaltime: Math.max(1, H - seat), adancime: 18, cantitate: 1,
      // motorul citeste agatatorile cuierului din `polite` (campul de stocare, ca in aplicatia veche); polita de sus nu are camp
      usi: 0, sertare: 0, polite: e.hooks, bara: false, optiuni: {}, semne: ['composite'], culoare: colorOf(p.config),
      offsets: [{ x: mirrorW ? (-mirrorSide * mirrorW) / 2 : 0, y: seat, z: -D / 2 + 9 }],
    },
  ];
  if (mirrorW) {
    out.push({
      parte: 'oglinda', tip: 'mob_oglinda', nume: 'Oglindă', latime: mirrorW, inaltime: Math.max(1, H - seat - 140), adancime: 25, cantitate: 1,
      ...NO_COUNTS, piesa: { rama: true }, optiuni: {}, semne: ['composite'],
      offsets: [{ x: mirrorSide * (W / 2 - mirrorW / 2), y: seat + 70, z: -D / 2 + 12.5 }],
    });
  }
  return out;
}

function furnitureCabinet(p: PieceCtx): ImportCabinetSpec {
  const c = p.config;
  const mat = materialFlags(p.answers.material, p.firm.carcassDefaultGroup);
  const common = { parte: 'corp', cantitate: 1, ...NO_COUNTS, optiuni: {}, culoare: colorOf(c) };
  if (p.kind === 'BED' && c.bed) {
    const fp = bedFootprint(c.bed);
    return {
      ...common, tip: 'mob_pat', nume: PIECE3D_RULES.BED.itemName, latime: mm(fp.widthM), inaltime: mm(c.heightM), adancime: mm(fp.depthM),
      piesa: { depozitare: c.bed.storage, tablie: true, baza: 'LAMELE', tapitat: c.bed.upholstered }, semne: uniq(mat),
    };
  }
  if (p.kind === 'TABLE' && c.table) {
    const h = c.table.customHeightM ?? TABLE_HEIGHT[c.table.type];
    return {
      ...common, tip: 'mob_masa', nume: PIECE3D_RULES.TABLE.itemName, latime: mm(c.widthM), inaltime: mm(h), adancime: mm(c.depthM),
      piesa: { forma: c.table.shape, rama: true, picioare: 4 }, semne: uniq(mat),
    };
  }
  if (p.kind === 'BENCH' && c.bench) {
    return {
      ...common, tip: 'mob_banca', nume: PIECE3D_RULES.BENCH.itemName, latime: mm(c.widthM), inaltime: mm(c.bench.customHeightM ?? 0.45), adancime: mm(c.depthM),
      piesa: { stil: c.bench.style, tapitat: c.bench.upholsteredSeat }, semne: uniq(mat),
    };
  }
  const tip = PRODUCT_TYPE[p.kind];
  if (tip) {
    return { ...common, tip, nume: PIECE3D_RULES[p.kind].itemName, latime: mm(c.widthM), inaltime: mm(c.heightM), adancime: mm(c.depthM), produsId: null, semne: ['product'] };
  }
  throw new Error(`no furniture mapping for ${p.kind}`);
}

/** Corpurile unei piese 3D. Arunca doar pe un tip necunoscut (nu se intampla pentru PIECE3D_KINDS). */
export function cabinetsForPiece(kind: Piece3dKind, config: PieceConfig3d, answers: Record<string, unknown>, firm: ImportFirmDefaults): ImportCabinetSpec[] {
  const p: PieceCtx = { kind, config, answers, firm };
  const zoned = ZONED_TYPE[kind];
  if (zoned) return [zonedCabinet(p, zoned)];
  if (kind === 'DESK') return deskCabinets(p);
  if (kind === 'BATHROOM_VANITY' && config.vanity) return vanityCabinets(p);
  if (kind === 'ENTRYWAY' && config.entryway) return entrywayCabinets(p);
  return [furnitureCabinet(p)];
}

// ---------------------------------------------------------------------------------------------------------------------
// Maparea bucatariei 3D (D-OR-33)
// ---------------------------------------------------------------------------------------------------------------------
export function cabinetsForKitchen(kitchen: Kitchen3d, answers: Record<string, unknown>, firm: ImportFirmDefaults): ImportCabinetSpec[] {
  const plinth = firm.plinthHeightKitchenMm ?? firm.plinthHeightMm;
  const start = firm.kitchen ?? PLATFORM_KITCHEN;
  const handle = kitchen.frontStyle === 'HANDLE';
  const deschidere = handle ? 'balamale' : 'push';
  // fronturile de sus au materialul lor doar daca clientul a ales „separat”; coloanele urmeaza fronturile de jos
  const matBase = materialFlags(answers.frontMaterialBase ?? answers.material, firm.frontDefaultGroup);
  const matWall = answers.separateFrontMaterials === true && answers.frontMaterialWall !== undefined ? materialFlags(answers.frontMaterialWall, firm.frontDefaultGroup) : matBase;
  const order = new Map<string, number>();
  const units = [...kitchen.units].sort((a, b) => (a.wall === b.wall ? a.offsetMm - b.offsetMm : a.wall < b.wall ? -1 : 1));
  const out: ImportCabinetSpec[] = [];
  for (const u of units) {
    const n = order.get(`${u.wall}:${u.level}`) ?? 0;
    order.set(`${u.wall}:${u.level}`, n + 1);
    const pozitie = { perete: u.wall, ordine: n, cotaMm: u.offsetMm, ...(u.mountingHeightMm !== undefined ? { inaltimeMontajMm: u.mountingHeightMm } : {}) };
    const semne: ImportFlagCode[] = ['kitchenPlan'];
    const base = { cantitate: 1, ...NO_COUNTS, pozitie };
    const dims = (def: { h: number; d: number }) => ({ latime: u.widthMm, inaltime: u.heightMm ?? def.h, adancime: u.depthMm ?? def.d });
    const mat = u.level === 'WALL' ? matWall : matBase;
    const fronts = (extra: ImportFlagCode[] = []) => uniq([...semne, ...mat, ...(handle ? (['handle'] as ImportFlagCode[]) : []), ...extra]);
    const doors = (type: string) => u.doors ?? start.doorsFor(type, u.widthMm);
    if (u.kind === 'FILLER') {
      out.push({ ...base, parte: `u:${u.id}`, tip: 'panou_umplere', nume: 'Umplere', ...dims({ h: u.level === 'WALL' ? start.wallHeightMm : u.level === 'TALL' ? start.tallHeightMm : start.baseHeightMm, d: 18 }), optiuni: {}, semne: fronts() });
      continue;
    }
    if (u.level === 'BASE') {
      const soclu = { soclu: 'plinta' };
      const d = { h: start.baseHeightMm, d: start.baseDepthMm };
      if (u.kind === 'DOORS') out.push({ ...base, parte: `u:${u.id}`, tip: 'buc_baza', nume: 'Corp bază cu uși', ...dims(d), usi: doors('buc_baza'), polite: u.shelves ?? 1, optiuni: { ...soclu, deschidere }, semne: fronts() });
      else if (u.kind === 'DRAWERS') out.push({ ...base, parte: `u:${u.id}`, tip: 'buc_sertare', nume: 'Corp bază cu sertare', ...dims(d), sertare: u.drawers ?? 3, optiuni: { ...soclu, deschidere }, semne: fronts() });
      else if (u.kind === 'OPEN') out.push({ ...base, parte: `u:${u.id}`, tip: 'buc_baza', nume: 'Corp bază deschis', ...dims(d), polite: u.shelves ?? 1, optiuni: { ...soclu, deschidere: 'fara' }, semne: uniq([...semne]) });
      else if (u.kind === 'SINK') out.push({ ...base, parte: `u:${u.id}`, tip: 'buc_chiuveta', nume: 'Corp chiuvetă', ...dims(d), usi: doors('buc_chiuveta'), optiuni: { ...soclu, deschidere }, semne: fronts() });
      else if (u.kind === 'CORNER') out.push({ ...base, parte: `u:${u.id}`, tip: 'buc_colt', nume: 'Corp de colț', ...dims(d), latime2: u.corner!.armMm, usi: 2, polite: u.shelves ?? 1, optiuni: { ...soclu, deschidere }, semne: fronts() });
      else if (u.kind === 'OVEN') out.push({ ...base, parte: `u:${u.id}`, tip: 'buc_corp_cuptor', nume: 'Corp cuptor', ...dims(d), sertare: 1, optiuni: { ...soclu, deschidere }, semne: fronts(['appliance']) });
      else if (u.kind === 'DISHWASHER') out.push({ ...base, parte: `u:${u.id}`, tip: 'buc_front_masina_vase', nume: 'Front mașină de vase', latime: Math.max(1, u.widthMm - start.frontGapMm), inaltime: u.heightMm ?? start.baseHeightMm - start.frontGapMm, adancime: 18, usi: 1, optiuni: { deschidere }, semne: fronts(['appliance']) });
      continue;
    }
    if (u.level === 'WALL') {
      const d = { h: start.wallHeightMm, d: start.wallDepthMm };
      const soclu = { soclu: 'fara' };
      if (u.kind === 'DOORS') out.push({ ...base, parte: `u:${u.id}`, tip: 'buc_suspendat', nume: 'Corp suspendat cu uși', ...dims(d), usi: doors('buc_suspendat'), polite: u.shelves ?? 2, optiuni: { ...soclu, deschidere }, semne: fronts() });
      else if (u.kind === 'OPEN') out.push({ ...base, parte: `u:${u.id}`, tip: 'buc_suspendat', nume: 'Corp suspendat deschis', ...dims(d), polite: u.shelves ?? 2, optiuni: { ...soclu, deschidere: 'fara' }, semne: uniq([...semne]) });
      else if (u.kind === 'FLAP') out.push({ ...base, parte: `u:${u.id}`, tip: 'buc_suspendat_clapeta', nume: 'Corp suspendat cu clapetă', ...dims({ h: 360, d: start.wallDepthMm }), usi: 1, polite: u.shelves ?? 0, optiuni: { ...soclu, deschidere }, semne: fronts() });
      else if (u.kind === 'HOOD') out.push({ ...base, parte: `u:${u.id}`, tip: 'buc_hota', nume: 'Corp hotă', ...dims({ h: 360, d: start.wallDepthMm }), usi: 1, optiuni: { ...soclu, deschidere }, semne: fronts(['appliance']) });
      continue;
    }
    // TALL
    const d = { h: start.tallHeightMm, d: start.tallDepthMm };
    const soclu = { soclu: 'plinta' };
    if (u.kind === 'PANTRY') out.push({ ...base, parte: `u:${u.id}`, tip: 'buc_coloana', nume: 'Coloană', ...dims(d), usi: u.doors ?? 2, polite: u.shelves ?? 4, optiuni: { ...soclu, deschidere, /* nu e coloana de cuptor; fara regulile firmei raman numerele estimarii */ ...(firm.kitchen ? { nisa: 0 } : {}) }, semne: fronts() });
    else if (u.kind === 'OVEN') out.push({ ...base, parte: `u:${u.id}`, tip: 'buc_coloana', nume: 'Coloană cuptor', ...dims(d), usi: 2, polite: u.shelves ?? 2, optiuni: { ...soclu, deschidere, nisa: start.ovenNicheMm }, semne: fronts(['appliance']) });
    else if (u.kind === 'FRIDGE') {
      out.push({ ...base, parte: `u:${u.id}`, tip: 'buc_coloana_frigider', nume: 'Coloană frigider', ...dims(d), usi: 1, optiuni: { ...soclu, deschidere, nisa: 1780 }, semne: fronts(['appliance']) });
      out.push({ ...base, parte: `u:${u.id}:front`, tip: 'buc_front_frigider', nume: 'Front frigider', latime: Math.max(1, u.widthMm - start.frontGapMm), inaltime: firm.kitchen ? 1780 - start.frontGapMm : 1780, adancime: 18, usi: 2, optiuni: { deschidere }, semne: fronts(['appliance']) });
    }
  }
  // inaltimea totala nu e data: corpurile de jos / coloanele au carcasa data direct (fara soclu); semnul pentru soclu nu se pune
  void plinth;
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Planul complet al unei camere a cererii
// ---------------------------------------------------------------------------------------------------------------------
/** Planul de import pentru o camera; null = camera nu e sursa de import (fara config3d / kitchen3d). */
export function planForRoom(room: ImportRoomInput, firm: ImportFirmDefaults): ImportPiecePlan | null {
  const answers = room.answers ?? {};
  const key = importSourceKey(room.id);
  const fingerprint = sourceFingerprint(room);
  if (room.roomType === 'KITCHEN') {
    if (answers.kitchen3d === undefined) return null;
    const parsed = kitchen3dSchema.safeParse(answers.kitchen3d);
    const base = { key, roomId: room.id, origin: 'kitchen3d' as const, kind: 'KITCHEN' as const, title: 'Bucătărie', roomKind: 'bucatarie', fingerprint };
    if (!parsed.success) return { ...base, description: '', cabinets: [], problem: 'INVALID' };
    const cabinets = cabinetsForKitchen(parsed.data, answers, firm);
    return { ...base, description: `${parsed.data.units.length} corpuri pe ${parsed.data.walls.length} pereți`, cabinets, problem: cabinets.length ? null : 'INVALID' };
  }
  const kind = pieceKindOfRoom(room.roomType);
  if (!kind || !isPieceConfig3d(answers.config3d)) return null;
  const base = { key, roomId: room.id, origin: 'piece3d' as const, kind, title: PIECE3D_RULES[kind].itemName, roomKind: ROOM_KIND_BY_PIECE[kind], fingerprint };
  let config: PieceConfig3d;
  try {
    config = normalizePieceConfig(kind, answers.config3d);
  } catch {
    return { ...base, description: '', cabinets: [], problem: 'INVALID' };
  }
  if (!pieceConfig3dSchema(kind).safeParse(config).success) return { ...base, description: '', cabinets: [], problem: 'INVALID' };
  const cabinets = cabinetsForPiece(kind, config, answers, firm);
  const tooComplex = cabinets.some((c) => c.zones && zonesTotalOf(c.zones) > IMPORT_MAX_ZONE_TOTAL);
  return { ...base, description: describePieceConfig(kind, config), cabinets, problem: tooComplex ? 'TOO_COMPLEX' : null };
}

// ---------------------------------------------------------------------------------------------------------------------
// DTO-urile rutelor
// ---------------------------------------------------------------------------------------------------------------------
export const IMPORT_PIECE_STATUSES = ['NEW', 'ADDED', 'REMOVED_BY_FIRM', 'CHANGED', 'UNDONE', 'BLOCKED'] as const;
export type ImportPieceStatus = (typeof IMPORT_PIECE_STATUSES)[number];

export interface ImportPreviewCabinetDto {
  parte: string;
  tip: string;
  nume: string;
  latime: number;
  inaltime: number;
  adancime: number;
  cantitate: number;
  semne: ImportFlagCode[];
  zonesSummary: { columns: number; drawers: number; shelves: number; rails: number; doors: number } | null;
  /** vanzarea pe bucata × cantitate (lei); null cand pretul e de completat (produs neales) */
  sale: number | null;
}
export interface ImportPreviewPieceDto {
  key: string;
  kind: string;
  /** OR-8a: de unde vine piesa; `kitchenAnswers` = propunerea din raspunsuri („propunere — de verificat”) */
  origin: ImportOrigin;
  title: string;
  /** numele camerei de ofertare (scena Studio cum o vede membrul, sau null = „Piese din cerere”) */
  sceneName: string | null;
  description: string;
  status: ImportPieceStatus;
  problem: ImportPieceProblem | null;
  fingerprint: string;
  cabinets: ImportPreviewCabinetDto[];
  sale: number | null;
}
export interface ImportPreviewDto {
  projectId: string | null;
  requestVersion: number | null;
  pieces: ImportPreviewPieceDto[];
  /** suma vanzarii pieselor noi / schimbate (fara TVA, fara montaj si transport) */
  totalSale: number;
  /** camerele pe care clientul le-a schimbat in cerere dupa import, dar pe care firma le-a aranjat altfel: raman ale firmei
   *  (numele lor din proiect); lipsa = niciuna */
  roomChanged?: string[];
}

export const IMPORT_MAX_KEYS = 60;
export const quotingImportInputSchema = z
  .object({
    keys: z.array(z.string().regex(IMPORT_SOURCE_KEY_RE)).min(1).max(IMPORT_MAX_KEYS),
    fingerprints: z.record(z.string().regex(/^[0-9a-f]{16}$/)),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (new Set(v.keys).size !== v.keys.length) ctx.addIssue({ code: 'custom', path: ['keys'], message: 'duplicate keys' });
    for (const k of v.keys) if (!v.fingerprints[k]) ctx.addIssue({ code: 'custom', path: ['fingerprints', k], message: 'missing fingerprint' });
  });
export type QuotingImportInput = z.infer<typeof quotingImportInputSchema>;

export interface QuotingImportResultDto {
  // id = projectId: jurnalul de audit ia entitatea din campul id al raspunsului
  id: string;
  projectId: string;
  batchId: string | null;
  added: number;
  updated: number;
  cabinets: number;
  draftRevision: number;
  /** ca in ImportPreviewDto */
  roomChanged?: string[];
}

export interface QuotingRequestSourceDto {
  key: string;
  status: 'ADDED' | 'CHANGED' | 'REMOVED_BY_FIRM' | 'UNDONE' | 'GONE';
  batchId: string | null;
  cabinetIds: string[];
}
export interface QuotingRequestSourcesDto {
  claimSlotId: string | null;
  sources: QuotingRequestSourceDto[];
  batches: { batchId: string; cabinets: number }[];
  /** ca in ImportPreviewDto */
  roomChanged?: string[];
}
