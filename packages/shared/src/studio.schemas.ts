import { z } from 'zod';
import { studioHouseSchema, houseConnectionValid, houseLayoutErrors, syncHouseRooms, type StudioHouse } from './studio-house';
import {
  PIECE3D_KINDS,
  pieceConfig3dSchema,
  normalizePieceConfig,
  type Piece3dKind,
  type PieceConfig3d,
} from './questionnaire/piece3d';

// Studio 3D ("modul Sims", cerinta PO 2026-08-02) — modelul de date al
// drafturilor salvate in cont: biblioteca de piese + camerele (scene) cu
// asezari si goluri. Sursa UNICA de constante si validare pentru frontend
// (stores/studio-store) si backend (modules/studio); datele sunt JSON in
// studio_drafts.data, validate identic cu configuratorul (pieceConfig3dSchema).

// peretii camerei: N = spate (-z), S = fata (+z), W = stanga (-x), E = dreapta (+x)
export const STUDIO_WALLS = ['N', 'E', 'S', 'W'] as const;
export type StudioWall = (typeof STUDIO_WALLS)[number];

// OUTLET (priza) nu taie peretele — sta montata PE el (cutout: false)
export const STUDIO_OPENING_KINDS = [
  'DOOR',
  'DOOR_DOUBLE',
  'WINDOW',
  'WINDOW_WIDE',
  'OUTLET',
] as const;
export type StudioOpeningKind = (typeof STUDIO_OPENING_KINDS)[number];

// gabaritele IMPLICITE ale variantelor (latime × inaltime, cota de la podea)
export const OPENING_SPECS: Record<
  StudioOpeningKind,
  { w: number; h: number; sill: number; cutout: boolean }
> = {
  DOOR: { w: 0.9, h: 2.05, sill: 0, cutout: true },
  DOOR_DOUBLE: { w: 1.5, h: 2.05, sill: 0, cutout: true },
  WINDOW: { w: 1.2, h: 1.3, sill: 0.9, cutout: true },
  WINDOW_WIDE: { w: 2.0, h: 1.4, sill: 0.8, cutout: true },
  OUTLET: { w: 0.15, h: 0.09, sill: 0.3, cutout: false },
};

// intervalele in care fiecare varianta se poate redimensiona (cerinta PO:
// usi/ferestre pe dimensiuni proprii); min === max inseamna ne-ajustabil
interface DimRange {
  min: number;
  max: number;
}
export const OPENING_DIM_LIMITS: Record<
  StudioOpeningKind,
  { w: DimRange; h: DimRange; sill: DimRange }
> = {
  DOOR: { w: { min: 0.6, max: 1.2 }, h: { min: 1.9, max: 2.4 }, sill: { min: 0, max: 0 } },
  DOOR_DOUBLE: { w: { min: 1.1, max: 2.4 }, h: { min: 1.9, max: 2.4 }, sill: { min: 0, max: 0 } },
  WINDOW: { w: { min: 0.4, max: 2.4 }, h: { min: 0.4, max: 2.2 }, sill: { min: 0.1, max: 1.6 } },
  WINDOW_WIDE: { w: { min: 1.2, max: 3.4 }, h: { min: 0.4, max: 2.2 }, sill: { min: 0.1, max: 1.6 } },
  OUTLET: { w: { min: 0.15, max: 0.15 }, h: { min: 0.09, max: 0.09 }, sill: { min: 0.1, max: 1.5 } },
};

export const STUDIO_ROTATIONS = [0, 90, 180, 270] as const;
export type StudioRotation = (typeof STUDIO_ROTATIONS)[number];

export const STUDIO_ROOM_LIMITS = {
  width: { min: 2, max: 8 },
  depth: { min: 2, max: 8 },
  wallHeight: { min: 2.2, max: 3.2 },
} as const;

export const STUDIO_MAX_SCENES = 12;
export const STUDIO_MAX_PIECES = 60;
export const STUDIO_MAX_PLACEMENTS_PER_SCENE = 120;
export const STUDIO_MAX_OPENINGS_PER_SCENE = 24;
export const STUDIO_MAX_DRAFTS_PER_USER = 20;
export const MAX_STUDIO_DRAFT_NAME_LENGTH = 80;
// plafonul intregului JSON serializat (aparare de umplere a tabelei)
export const MAX_STUDIO_DRAFT_BYTES = 300_000;

export interface StudioPiece {
  id: string;
  name: string;
  kind: Piece3dKind;
  config: PieceConfig3d;
  updatedAt: number;
}

export interface StudioPlacement {
  id: string;
  pieceId: string;
  // centrul piesei in metri; originea camerei in centrul podelei
  x: number;
  z: number;
  rotation: StudioRotation;
}

export interface StudioOpening {
  id: string;
  wall: StudioWall;
  kind: StudioOpeningKind;
  // centrul golului fata de mijlocul peretelui, pe axa LUMII (x la N/S, z la E/W)
  offset: number;
  // dimensiuni PROPRII (m) — lipsa = implicitele variantei din OPENING_SPECS
  w?: number;
  h?: number;
  sill?: number;
}

// Dimensiunile EFECTIVE ale unui gol: override-urile taiate la limitele
// variantei, altfel implicitele — sursa unica pentru randare/coliziuni/UI.
export function openingSize(o: Pick<StudioOpening, 'kind' | 'w' | 'h' | 'sill'>): {
  w: number;
  h: number;
  sill: number;
  cutout: boolean;
} {
  const spec = OPENING_SPECS[o.kind];
  const lim = OPENING_DIM_LIMITS[o.kind];
  const clamp = (v: number | undefined, fallback: number, r: DimRange) =>
    v === undefined || !Number.isFinite(v) ? fallback : Math.min(r.max, Math.max(r.min, v));
  return {
    w: clamp(o.w, spec.w, lim.w),
    h: clamp(o.h, spec.h, lim.h),
    sill: clamp(o.sill, spec.sill, lim.sill),
    cutout: spec.cutout,
  };
}

export interface StudioRoom {
  widthM: number;
  depthM: number;
  wallHeightM: number;
  wallColor: string;
  floorColor: string;
}

export interface StudioScene {
  id: string;
  name: string;
  room: StudioRoom;
  placements: StudioPlacement[];
  openings: StudioOpening[];
}

// Snapshotul complet al studioului — forma din localStorage si din
// studio_drafts.data (versionata pentru migrari viitoare).
export interface StudioDraftData {
  version: 3;
  pieces: Record<string, StudioPiece>;
  scenes: StudioScene[];
  activeSceneId: string;
  house?: StudioHouse;
}

const idSchema = z.string().min(1).max(40);
// coordonate finite, generoase fata de camera maxima (clamp-ul real e in UI)
const coordSchema = z.number().finite().min(-20).max(20);

const studioPieceSchema: z.ZodType<StudioPiece> = z
  .object({
    id: idSchema,
    name: z.string().min(1).max(60),
    kind: z.enum(PIECE3D_KINDS),
    config: z.unknown(),
    updatedAt: z.number().int().nonnegative(),
  })
  .strict()
  .superRefine((piece, ctx) => {
    // configul piesei se valideaza cu ACEEASI schema ca answers.config3d
    const parsed = pieceConfig3dSchema(piece.kind).safeParse(piece.config);
    if (!parsed.success) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'invalid piece config', path: ['config'] });
    }
  }) as unknown as z.ZodType<StudioPiece>;

const studioRoomSchema: z.ZodType<StudioRoom> = z
  .object({
    widthM: z.number().min(STUDIO_ROOM_LIMITS.width.min).max(STUDIO_ROOM_LIMITS.width.max),
    depthM: z.number().min(STUDIO_ROOM_LIMITS.depth.min).max(STUDIO_ROOM_LIMITS.depth.max),
    wallHeightM: z
      .number()
      .min(STUDIO_ROOM_LIMITS.wallHeight.min)
      .max(STUDIO_ROOM_LIMITS.wallHeight.max),
    wallColor: z.string().max(20),
    floorColor: z.string().max(20),
  })
  .strict();

const studioPlacementSchema: z.ZodType<StudioPlacement> = z
  .object({
    id: idSchema,
    pieceId: idSchema,
    x: coordSchema,
    z: coordSchema,
    rotation: z
      .union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
  })
  .strict();

const studioOpeningSchema: z.ZodType<StudioOpening> = z
  .object({
    id: idSchema,
    wall: z.enum(STUDIO_WALLS),
    kind: z.enum(STUDIO_OPENING_KINDS),
    offset: coordSchema,
    w: z.number().finite().positive().max(4).optional(),
    h: z.number().finite().positive().max(3).optional(),
    sill: z.number().finite().min(0).max(2).optional(),
  })
  .strict()
  .superRefine((o, ctx) => {
    // dimensiunile proprii raman in intervalele variantei
    const lim = OPENING_DIM_LIMITS[o.kind];
    const bad = (field: string) =>
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'dimension out of range', path: [field] });
    if (o.w !== undefined && (o.w < lim.w.min - 1e-6 || o.w > lim.w.max + 1e-6)) bad('w');
    if (o.h !== undefined && (o.h < lim.h.min - 1e-6 || o.h > lim.h.max + 1e-6)) bad('h');
    if (o.sill !== undefined && (o.sill < lim.sill.min - 1e-6 || o.sill > lim.sill.max + 1e-6))
      bad('sill');
  }) as unknown as z.ZodType<StudioOpening>;

const studioSceneSchema: z.ZodType<StudioScene> = z
  .object({
    id: idSchema,
    name: z.string().min(1).max(60),
    room: studioRoomSchema,
    placements: z.array(studioPlacementSchema).max(STUDIO_MAX_PLACEMENTS_PER_SCENE),
    openings: z.array(studioOpeningSchema).max(STUDIO_MAX_OPENINGS_PER_SCENE),
  })
  .strict()
  .superRefine((scene, ctx) => {
    // golurile raman in perete: varful sub tavan, latimea in lungimea peretelui
    scene.openings.forEach((o, i) => {
      const size = openingSize(o);
      const wallLen = o.wall === 'N' || o.wall === 'S' ? scene.room.widthM : scene.room.depthM;
      if (size.sill + size.h > scene.room.wallHeightM + 1e-6 || size.w > wallLen + 1e-6) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'opening does not fit the wall',
          path: ['openings', i],
        });
      }
    });
  }) as unknown as z.ZodType<StudioScene>;

export const studioDraftDataSchema: z.ZodType<StudioDraftData> = z
  .object({
    version: z.literal(3),
    pieces: z.record(studioPieceSchema),
    scenes: z.array(studioSceneSchema).min(1).max(STUDIO_MAX_SCENES),
    activeSceneId: idSchema,
    house: studioHouseSchema.optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.house && houseLayoutErrors(data.house, data.scenes).length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'invalid house layout', path: ['house'] });
    }
    if (!data.scenes.some((s) => s.id === data.activeSceneId) || new Set(data.scenes.map((s) => s.id)).size !== data.scenes.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'invalid scene identities', path: ['scenes'] });
    }
    if (Object.keys(data.pieces).length > STUDIO_MAX_PIECES) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'too many pieces',
        path: ['pieces'],
      });
    }
    // asezarile arata spre piese existente (fara referinte agatate in DB)
    for (let i = 0; i < data.scenes.length; i++) {
      if (data.scenes[i].placements.some((p) => !data.pieces[p.pieceId])) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'placement references missing piece',
          path: ['scenes', i, 'placements'],
        });
      }
    }
  }) as unknown as z.ZodType<StudioDraftData>;

// Citire pura: datele istorice nu sunt inlocuite in loc.
export function readStudioDraftData(raw: unknown, allowIncompleteLayout = false): StudioDraftData {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid studio draft');
  const data = raw as Record<string, unknown>;
  if (data.version === 3) {
    if (allowIncompleteLayout && data.house) {
      const { house: rawHouse, ...rest } = data;
      const base = studioDraftDataSchema.parse(rest);
      const house = studioHouseSchema.parse(rawHouse);
      if (houseLayoutErrors(house, base.scenes).includes('ROOM_REFERENCES')) throw new Error('Invalid room references');
      return { ...base, house };
    }
    return studioDraftDataSchema.parse(raw);
  }
  if (data.version !== 2) throw new Error('Unsupported studio draft version');
  const pieces = data.pieces as Record<string, StudioPiece> | undefined;
  if (!pieces || typeof pieces !== 'object' || Array.isArray(pieces)) throw new Error('Invalid studio pieces');
  const migrated: Record<string, StudioPiece> = {};
  for (const [id, piece] of Object.entries(pieces)) {
    if (!piece || !PIECE3D_KINDS.includes(piece.kind)) throw new Error('Unsupported furniture kind');
    migrated[id] = { ...piece, config: normalizePieceConfig(piece.kind, piece.config) };
  }
  return studioDraftDataSchema.parse({ ...data, version: 3, pieces: migrated });
}

// --- Repararea unei ciorne care nu mai trece de schema stricta ---------------------------------
// Ce s-a scos sau s-a schimbat, ca omul sa stie exact ce a pierdut. Apelantul pastreaza copia originala.
export interface StudioRepairReport {
  pieces: number;
  placements: number;
  openings: number;
  scenes: number;
  names: number;
  // cotele aduse in limite: camerele si golurile (cate una de fiecare camera / gol schimbat)
  sizes: number;
  // legaturile dintre camere (sau tot planul casei) nu au mai putut fi pastrate
  house: boolean;
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const NAME_MAX = 60;

function repairedName(value: unknown, fallback: string, report: StudioRepairReport): string {
  const name = typeof value === 'string' ? value : '';
  if (name.length > 0 && name.length <= NAME_MAX) return name;
  report.names++;
  let out = '';
  for (const letter of name) {
    if (out.length + letter.length > NAME_MAX) break;
    out += letter;
  }
  return out.trim() || fallback;
}
const clampTo = (v: unknown, range: DimRange, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(range.max, Math.max(range.min, v)) : fallback;
const differs = (raw: Record<string, unknown>, fixed: object): boolean => Object.entries(fixed).some(([key, v]) => raw[key] !== v);

// Pastreaza tot ce se poate citi si scoate doar ce depaseste limitele sau e stricat. Functie pura: nu schimba originalul.
// null = nu e o ciorna de Studio pe care sa o stim citi (alta versiune, alta forma).
export function repairStudioDraftData(raw: unknown): { data: StudioDraftData; report: StudioRepairReport } | null {
  if (!isRecord(raw) || (raw.version !== 2 && raw.version !== 3)) return null;
  if (!isRecord(raw.pieces) || !Array.isArray(raw.scenes) || raw.scenes.length === 0) return null;
  const report: StudioRepairReport = { pieces: 0, placements: 0, openings: 0, scenes: 0, names: 0, sizes: 0, house: false };
  const rawScenes = raw.scenes.filter(isRecord);

  const uses = new Map<unknown, number>();
  for (const scene of rawScenes) for (const p of Array.isArray(scene.placements) ? scene.placements : []) if (isRecord(p)) uses.set(p.pieceId, (uses.get(p.pieceId) ?? 0) + 1);
  const readable: StudioPiece[] = [];
  for (const [id, value] of Object.entries(raw.pieces)) {
    if (!isRecord(value) || !PIECE3D_KINDS.includes(value.kind as Piece3dKind)) { report.pieces++; continue; }
    const kind = value.kind as Piece3dKind;
    let config: PieceConfig3d;
    try { config = normalizePieceConfig(kind, value.config as PieceConfig3d); } catch { report.pieces++; continue; }
    const parsed = studioPieceSchema.safeParse({
      id, kind, config, name: repairedName(value.name, kind, report),
      updatedAt: typeof value.updatedAt === 'number' && Number.isFinite(value.updatedAt) ? Math.max(0, Math.trunc(value.updatedAt)) : 0,
    });
    if (parsed.success) readable.push(parsed.data); else report.pieces++;
  }
  // peste limita raman intai piesele asezate in camere, apoi cele mai noi
  const kept = [...readable].sort((a, b) => Number((uses.get(b.id) ?? 0) > 0) - Number((uses.get(a.id) ?? 0) > 0) || b.updatedAt - a.updatedAt).slice(0, STUDIO_MAX_PIECES);
  report.pieces += readable.length - kept.length;
  const keptIds = new Set(kept.map((p) => p.id));
  const pieces: Record<string, StudioPiece> = {};
  for (const piece of readable) if (keptIds.has(piece.id)) pieces[piece.id] = piece;

  const linked = new Set<unknown>();
  const rawConnections = isRecord(raw.house) && Array.isArray(raw.house.connections) ? raw.house.connections.filter(isRecord) : [];
  for (const c of rawConnections) linked.add(c.openingA).add(c.openingB);

  const sceneIds = new Set<string>();
  const scenes: StudioScene[] = [];
  rawScenes.forEach((scene, index) => {
    if (scenes.length >= STUDIO_MAX_SCENES) { report.scenes++; return; }
    let id = typeof scene.id === 'string' && idSchema.safeParse(scene.id).success ? scene.id : `room-${index + 1}`;
    if (sceneIds.has(id)) id = `room-${index + 1}-${sceneIds.size}`;
    sceneIds.add(id);
    const rawRoom = isRecord(scene.room) ? scene.room : {};
    const size = {
      widthM: clampTo(rawRoom.widthM, STUDIO_ROOM_LIMITS.width, 4.2),
      depthM: clampTo(rawRoom.depthM, STUDIO_ROOM_LIMITS.depth, 3.4),
      wallHeightM: clampTo(rawRoom.wallHeightM, STUDIO_ROOM_LIMITS.wallHeight, 2.6),
    };
    if (differs(rawRoom, size)) report.sizes++;
    const room: StudioRoom = {
      ...size,
      wallColor: typeof rawRoom.wallColor === 'string' ? rawRoom.wallColor.slice(0, 20) : 'VAR',
      floorColor: typeof rawRoom.floorColor === 'string' ? rawRoom.floorColor.slice(0, 20) : 'STEJAR',
    };
    const rawPlacements = Array.isArray(scene.placements) ? scene.placements : [];
    const placements = rawPlacements.flatMap((value) => {
      const parsed = studioPlacementSchema.safeParse(isRecord(value) ? { id: value.id, pieceId: value.pieceId, x: value.x, z: value.z, rotation: value.rotation } : value);
      return parsed.success && pieces[parsed.data.pieceId] ? [parsed.data] : [];
    }).slice(0, STUDIO_MAX_PLACEMENTS_PER_SCENE);
    report.placements += rawPlacements.length - placements.length;
    const rawOpenings = Array.isArray(scene.openings) ? scene.openings : [];
    const readableOpenings = rawOpenings.flatMap((value) => {
      if (!isRecord(value)) return [];
      const lim = OPENING_DIM_LIMITS[value.kind as StudioOpeningKind];
      if (!lim) return [];
      const dim = (key: 'w' | 'h' | 'sill') => (typeof value[key] === 'number' ? { [key]: clampTo(value[key], lim[key], lim[key].min) } : {});
      const parsed = studioOpeningSchema.safeParse({ id: value.id, wall: value.wall, kind: value.kind, offset: value.offset, ...dim('w'), ...dim('h'), ...dim('sill') });
      if (!parsed.success) return [];
      const size = openingSize(parsed.data);
      const wall = parsed.data.wall === 'N' || parsed.data.wall === 'S' ? room.widthM : room.depthM;
      return size.sill + size.h > room.wallHeightM + 1e-6 || size.w > wall + 1e-6 ? [] : [parsed.data];
    });
    // peste limita raman intai usile care leaga camerele, apoi primele puse
    const keep = new Set([...readableOpenings].sort((a, b) => Number(linked.has(b.id)) - Number(linked.has(a.id))).slice(0, STUDIO_MAX_OPENINGS_PER_SCENE));
    const openings = readableOpenings.filter((o) => keep.has(o));
    report.openings += rawOpenings.length - openings.length;
    const asDrawn = new Map(rawOpenings.filter(isRecord).map((o) => [o.id, o]));
    for (const o of openings) {
      const was = asDrawn.get(o.id);
      if (was && (['w', 'h', 'sill'] as const).some((key) => o[key] !== undefined && o[key] !== was[key])) report.sizes++;
    }
    scenes.push({ id, name: repairedName(scene.name, `Camera ${index + 1}`, report), room, placements, openings });
  });
  if (!scenes.length) return null;

  let house: StudioHouse | undefined;
  if (raw.house !== undefined) {
    const parsed = studioHouseSchema.safeParse(raw.house);
    if (parsed.success) {
      const synced = syncHouseRooms(parsed.data, scenes);
      house = { ...synced, connections: synced.connections.filter((c) => houseConnectionValid(c, synced, scenes)) };
      report.house = house.connections.length !== rawConnections.length;
    } else report.house = true;
  }
  const active = scenes.find((s) => s.id === raw.activeSceneId) ?? scenes[0];
  try {
    return { data: readStudioDraftData({ version: 3, pieces, scenes, activeSceneId: active.id, ...(house ? { house } : {}) }, true), report };
  } catch {
    return null;
  }
}

// DTO-urile endpointurilor /studio/drafts
export interface StudioDraftSummaryDto {
  id: string;
  name: string;
  updatedAt: string;
}

export interface StudioDraftDetailDto extends StudioDraftSummaryDto {
  data: StudioDraftData;
}

// --- Camera 3D atasata unei CERERI (feedback PO r3): clientul trimite scena
// din studio impreuna cu piesele, firmele o vad read-only in detaliul cererii
// (click pe piesa → viewerul de dimensiuni). O scena + doar piesele folosite.

export const REQUEST_STUDIO_SCENES_MAX = 12;

export interface RequestStudioSceneData {
  scene: StudioScene;
  pieces: Record<string, StudioPiece>;
  house?: StudioHouse;
  requestEntryIds?: Record<string, string>;
  requestEntryIdKind?: 'LOCAL' | 'PERSISTED';
}

export const requestStudioSceneDataSchema: z.ZodType<RequestStudioSceneData> = z
  .object({
    scene: studioSceneSchema,
    pieces: z.record(studioPieceSchema),
    house: studioHouseSchema.optional(),
    requestEntryIds: z.record(z.string().min(1).max(60)).optional(),
    requestEntryIdKind: z.enum(['LOCAL', 'PERSISTED']).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (Object.keys(data.pieces).length > STUDIO_MAX_PIECES) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'too many pieces', path: ['pieces'] });
    }
    if (data.scene.placements.some((p) => !data.pieces[p.pieceId])) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'placement references missing piece',
        path: ['scene', 'placements'],
      });
    }
  }) as unknown as z.ZodType<RequestStudioSceneData>;

export interface RequestStudioSceneDto {
  id: string;
  name: string;
  data: RequestStudioSceneData;
}

// Snapshoturile publicate anterior nu aveau versiune sau mapare spre cerere.
// Doar acestea primesc normalizarea istorica; payloadurile noi raman stricte.
export function readRequestStudioSceneData(raw: unknown): RequestStudioSceneData {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid studio scene');
  const data = raw as Record<string, unknown>;
  if ('requestEntryIds' in data || 'requestEntryIdKind' in data || 'house' in data) return requestStudioSceneDataSchema.parse(raw);
  const pieces = data.pieces as Record<string, StudioPiece> | undefined;
  if (!pieces || typeof pieces !== 'object' || Array.isArray(pieces)) throw new Error('Invalid studio pieces');
  const normalized: Record<string, StudioPiece> = {};
  for (const [id, piece] of Object.entries(pieces)) {
    if (!piece || !PIECE3D_KINDS.includes(piece.kind)) throw new Error('Unsupported furniture kind');
    normalized[id] = { ...piece, config: normalizePieceConfig(piece.kind, piece.config) };
  }
  return requestStudioSceneDataSchema.parse({ ...data, pieces: normalized });
}
