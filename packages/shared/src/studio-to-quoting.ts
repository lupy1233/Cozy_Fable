import { planForRoom, type ImportCabinetSpec, type ImportFirmDefaults, type ImportPartOffset, type ImportPiecePlan } from './quoting-import';
import { ROOM_FLOOR_PATTERNS, type QuotingRoomColors, type QuotingRoomOpening, type QuotingRoomWall, type QuotingScenePlacement } from './quoting.schemas';
import {
  openingSize,
  studioDraftDataSchema,
  type StudioDraftData,
  type StudioOpening,
  type StudioPiece,
  type StudioPlacement,
  type StudioRoom,
  type StudioScene,
  type StudioWall,
} from './studio.schemas';

/* Camera desenata in Studio 3D → camera din proiectul de ofertare: peretii, golurile, culorile si locul fiecarui corp.
   PURA si determinista; aceeasi mapare pentru importul din cerere si pentru „Trimite în Ofertare”.
   - Studio: metri, originea in mijlocul podelei, N = −z (spate), S = +z, W = −x, E = +x; piesa e asezata cu mijlocul ei.
   - Ofertare: mm, originea in coltul din spate-stanga, X la dreapta, Z spre privitor; corpul e asezat cu mijlocul lui.
   Axele si sensul rotatiei sunt aceleasi (ca in three.js), deci se muta doar originea si unitatea.
   Peretii merg in sensul acelor de ceasornic vazuti de sus, incepand cu cel din spate: privind un perete din camera, capatul lui
   de pornire e in stanga. Asa citeste scena din @marketplace/pricing cotele (primul perete = spatele, al doilea = dreapta). */

export const STUDIO_WALL_IDS: Record<StudioWall, string> = { N: 'A', E: 'B', S: 'C', W: 'D' };

/* culorile paletei din Studio (apps/frontend/src/components/studio/palette.ts; testul studio-room.test.ts le compara) */
export const STUDIO_WALL_COLOR_HEX: Readonly<Record<string, string>> = {
  VAR: '#efe9df', CREM: '#e6dcc6', SALVIE: '#b3c0af', TERACOTA: '#c98f6b', ALBASTRU: '#8fa3b5', GRI: '#bcb8b0',
};
export const STUDIO_FLOOR_COLOR_HEX: Readonly<Record<string, string>> = {
  STEJAR: '#c29a6e', NUC: '#8a6544', FAG: '#d8c096', TRAVERTIN: '#d9cfbc', BETON: '#a7a39b',
};
const HEX = /^#[0-9a-f]{6}$/i;
/** culoarea unui id de paleta; un id necunoscut = prima culoare, ca in Studio (o culoare scrisa direct ramane) */
const hexOf = (table: Readonly<Record<string, string>>, id: string, fallback: string): string =>
  Object.hasOwn(table, id) ? table[id] : HEX.test(id) ? id.toLowerCase() : fallback;

/** zecimi de milimetru, fara −0 (ca scena din motor) */
const r1 = (v: number): number => Math.round(v * 10) / 10 || 0;
const mm = (m: number): number => Math.round(m * 1000);

export interface StudioRoomPlan {
  pereti: QuotingRoomWall[];
  goluri?: QuotingRoomOpening[];
  culori: QuotingRoomColors;
}

/** Peretii, golurile si culorile camerei; `goluri` lipseste cand camera nu are nici unul. */
export function studioRoomPlan(room: StudioRoom, openings: readonly StudioOpening[] = []): StudioRoomPlan {
  const W = mm(room.widthM);
  const D = mm(room.depthM);
  const heightMm = mm(room.wallHeightM);
  const wall = (id: StudioWall, x0: number, z0: number, x1: number, z1: number): QuotingRoomWall => ({ id: STUDIO_WALL_IDS[id], x0, z0, x1, z1, heightMm });
  // podeaua din Studio e „culoare” sau „culoare:model”
  const [floor, pattern] = room.floorColor.split(':');
  const model = ROOM_FLOOR_PATTERNS.find((p) => p === pattern);
  const goluri = openings.map((o): QuotingRoomOpening => {
    const size = openingSize(o);
    const length = o.wall === 'N' || o.wall === 'S' ? W : D;
    // `offset` e pe axa lumii: la peretii din fata si din stanga capatul de pornire e la coordonata mare
    const center = length / 2 + (o.wall === 'N' || o.wall === 'E' ? 1 : -1) * o.offset * 1000;
    const width = mm(size.w);
    return {
      id: o.id, perete: STUDIO_WALL_IDS[o.wall], fel: o.kind,
      cotaMm: r1(Math.min(Math.max(0, length - width), Math.max(0, center - width / 2))),
      latimeMm: width, inaltimeMm: mm(size.h), parapetMm: mm(size.sill),
    };
  });
  return {
    pereti: [wall('N', 0, 0, W, 0), wall('E', W, 0, W, D), wall('S', W, D, 0, D), wall('W', 0, D, 0, 0)],
    ...(goluri.length ? { goluri } : {}),
    culori: {
      pereti: hexOf(STUDIO_WALL_COLOR_HEX, room.wallColor, STUDIO_WALL_COLOR_HEX.VAR),
      podea: hexOf(STUDIO_FLOOR_COLOR_HEX, floor, STUDIO_FLOOR_COLOR_HEX.STEJAR),
      ...(model ? { model } : {}),
    },
  };
}

const COS = { 0: 1, 90: 0, 180: -1, 270: 0 } as const;
const SIN = { 0: 0, 90: 1, 180: 0, 270: -1 } as const;
const PIECE_CENTRE: readonly ImportPartOffset[] = [{ x: 0, y: 0, z: 0 }];

/** Locul fiecarei bucati a unui corp importat, cand piesa clientului sta in camera ofertei la `pose` (mijlocul ei, mm). */
export function partPlacements(pose: Pick<QuotingScenePlacement, 'x' | 'z' | 'rot'>, spec: Pick<ImportCabinetSpec, 'offsets'>): QuotingScenePlacement[] {
  const c = COS[pose.rot];
  const s = SIN[pose.rot];
  return (spec.offsets ?? PIECE_CENTRE).map((o) => ({ x: r1(pose.x + o.x * c + o.z * s), y: r1(o.y), z: r1(pose.z - o.x * s + o.z * c), rot: pose.rot }));
}

/** La fel, din asezarea din Studio (metri, fata de mijlocul camerei). */
export function studioCabinetPlacements(room: Pick<StudioRoom, 'widthM' | 'depthM'>, placement: Pick<StudioPlacement, 'x' | 'z' | 'rotation'>, spec: Pick<ImportCabinetSpec, 'offsets'>): QuotingScenePlacement[] {
  return partPlacements({ x: placement.x * 1000 + mm(room.widthM) / 2, z: placement.z * 1000 + mm(room.depthM) / 2, rot: placement.rotation }, spec);
}

export interface StudioPiecePlan {
  placementId: string;
  /** maparea piesei in corpuri: aceeasi ca la import (planForRoom), cu `roomId` = id-ul asezarii din Studio */
  plan: ImportPiecePlan;
  /** locurile corpurilor, pe partea piesei (`parte`), cate unul pe bucata; gol = piesa e in afara camerei */
  amplasari: Record<string, QuotingScenePlacement[]>;
}
export interface StudioQuotingScene {
  room: StudioRoomPlan;
  pieces: StudioPiecePlan[];
}

/** Piesa atinge podeaua camerei (o ciorna editata de mana o poate avea la zeci de metri de ea). */
function touchesRoom(room: Pick<StudioRoom, 'widthM' | 'depthM'>, placement: Pick<StudioPlacement, 'x' | 'z' | 'rotation'>, main: Pick<ImportCabinetSpec, 'latime' | 'adancime'>): boolean {
  const [w, d] = placement.rotation % 180 ? [main.adancime, main.latime] : [main.latime, main.adancime];
  return Math.abs(placement.x) < (room.widthM + w / 1000) / 2 && Math.abs(placement.z) < (room.depthM + d / 1000) / 2;
}

/** Locurile tuturor corpurilor unui plan de import, dupa partea piesei; o piesa cu totul in afara camerei nu primeste loc
 *  (planificatorul ii gaseste unul). */
export function studioPlanPlacements(room: Pick<StudioRoom, 'widthM' | 'depthM'>, placement: Pick<StudioPlacement, 'x' | 'z' | 'rotation'>, plan: Pick<ImportPiecePlan, 'cabinets'>): Record<string, QuotingScenePlacement[]> {
  const [main] = plan.cabinets;
  if (!main || !touchesRoom(room, placement, main)) return {};
  return Object.fromEntries(plan.cabinets.map((spec) => [spec.parte, studioCabinetPlacements(room, placement, spec)]));
}

/** O camera din Studio cu piesele ei → camera, corpurile si locurile lor in proiectul de ofertare. */
export function studioSceneToQuoting(scene: StudioScene, pieces: Record<string, StudioPiece>, firm: ImportFirmDefaults): StudioQuotingScene {
  const out: StudioPiecePlan[] = [];
  for (const placement of scene.placements) {
    const piece = pieces[placement.pieceId];
    if (!piece) continue;
    // o noptiera asezata = o singura bucata (perechea sunt doua asezari), ca la trimiterea in cerere
    const answers: Record<string, unknown> = { config3d: piece.config, ...(piece.kind === 'NIGHTSTAND' ? { count: 'ONE' } : {}) };
    const plan = planForRoom({ id: placement.id, roomType: `PIECE_${piece.kind}`, answers }, firm);
    if (plan) out.push({ placementId: placement.id, plan, amplasari: studioPlanPlacements(scene.room, placement, plan) });
  }
  return { room: studioRoomPlan(scene.room, scene.openings), pieces: out };
}

/** Camera din proiect e chiar camera clientului: aceiasi pereti, oricare ar fi ordinea lor. */
export function sameRoomWalls(a: readonly QuotingRoomWall[] | undefined, b: readonly QuotingRoomWall[] | undefined): boolean {
  if (!a?.length || !b || a.length !== b.length) return false;
  const near = (p: number, q: number) => Math.abs(p - q) <= 1;
  return b.every((w) => a.some((v) => v.id === w.id && near(v.x0, w.x0) && near(v.z0, w.z0) && near(v.x1, w.x1) && near(v.z1, w.z1)));
}

type RoomPlanLike = { pereti?: readonly QuotingRoomWall[]; goluri?: readonly QuotingRoomOpening[]; culori?: QuotingRoomColors };

/** Camera e intreaga cum a desenat-o clientul: aceiasi pereti (si inaltimea lor), aceleasi goluri si culori. Ordinea nu conteaza,
 *  iar cotele se compara la 1 mm (planificatorul 3D rescrie peretii la fiecare mutare, rotunjiti). */
export function sameRoomPlan(a: RoomPlanLike | null | undefined, b: RoomPlanLike | null | undefined): boolean {
  if (!a || !b || !sameRoomWalls(a.pereti, b.pereti)) return false;
  const near = (p: number, q: number) => Math.abs(p - q) <= 1;
  const heights = (room: RoomPlanLike) => new Map((room.pereti ?? []).map((w) => [w.id, w.heightMm ?? 0]));
  const ha = heights(a);
  if ([...heights(b)].some(([id, h]) => !near(ha.get(id) ?? 0, h))) return false;
  const [ga, gb] = [a.goluri ?? [], b.goluri ?? []];
  const sameOpening = (p: QuotingRoomOpening, q: QuotingRoomOpening) =>
    p.id === q.id && p.perete === q.perete && p.fel === q.fel && near(p.cotaMm, q.cotaMm) && near(p.latimeMm, q.latimeMm) && near(p.inaltimeMm, q.inaltimeMm) && near(p.parapetMm, q.parapetMm);
  if (ga.length !== gb.length || !gb.every((q) => ga.some((p) => sameOpening(p, q)))) return false;
  const colors = (c: QuotingRoomColors | undefined) => [c?.pereti, c?.podea, c?.model].join('|').toLowerCase();
  return colors(a.culori) === colors(b.culori);
}

/** Bucatile stau in aceleasi locuri (la 1 mm), cu aceeasi rotire. */
export function samePlacements(a: readonly QuotingScenePlacement[] | null | undefined, b: readonly QuotingScenePlacement[] | null | undefined): boolean {
  if (!a?.length || !b || a.length !== b.length) return false;
  return a.every((p, i) => p.rot === b[i].rot && !p.mirror === !b[i].mirror && [p.x - b[i].x, p.y - b[i].y, p.z - b[i].z].every((d) => Math.abs(d) <= 1));
}

/** Mijlocul piesei din Studio, in cotele camerei din oferta (mm): nu depinde de marimea piesei si nici de setarile firmei. */
export function studioPiecePose(room: Pick<StudioRoom, 'widthM' | 'depthM'>, placement: Pick<StudioPlacement, 'x' | 'z' | 'rotation'>): Pick<QuotingScenePlacement, 'x' | 'z' | 'rot'> {
  return { x: r1(placement.x * 1000 + mm(room.widthM) / 2), z: r1(placement.z * 1000 + mm(room.depthM) / 2), rot: placement.rotation };
}

/* ------------------------------ „Trimite în Ofertare”: POST /quoting/projects/from-studio ------------------------------ */
/** Corpul cererii = un proiect Studio (aceeasi schema stricta si aceleasi limite ca ciornele din cont), doar cu camerele trimise. */
export const quotingFromStudioSchema = studioDraftDataSchema;

export interface QuotingFromStudioResultDto {
  /** id-ul proiectului nou (jurnalul de audit ia entitatea din campul id al raspunsului) */
  id: string;
  number: string;
  title: string;
  rooms: number;
  cabinets: number;
  /** piesele prea complicate pentru un corp de ofertare (peste limitele de compartimente): nu intra in proiect */
  skipped: number;
}

/** Titlul proiectului: numele camerei; la mai multe camere, numele lor pe rand. */
export function quotingTitleOfScenes(scenes: readonly Pick<StudioScene, 'name'>[], max = 200): string {
  const names = scenes.map((s) => s.name.trim()).filter(Boolean);
  let title = '';
  for (const n of names) {
    const next = title ? `${title}, ${n}` : n;
    if (next.length > max) break;
    title = next;
  }
  return title || 'Studio 3D';
}

/** Doar camerele alese si piesele folosite de ele; planul casei ramane in Studio (ofertarea are camere, nu casa intreaga). */
export function studioDataForQuoting(data: Pick<StudioDraftData, 'pieces' | 'scenes'>, sceneIds: readonly string[]): StudioDraftData | null {
  const scenes = data.scenes.filter((s) => sceneIds.includes(s.id) && s.placements.length > 0);
  if (!scenes.length) return null;
  const used = new Set(scenes.flatMap((s) => s.placements.map((p) => p.pieceId)));
  const pieces = Object.fromEntries(Object.entries(data.pieces).filter(([id]) => used.has(id)));
  return { version: 3, pieces, scenes, activeSceneId: scenes[0].id };
}
