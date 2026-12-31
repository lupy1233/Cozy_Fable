import {
  buildScene, CABINET_TYPES, isFurnitureShape, readPlacements, readPozitie, sceneInputFromPriced, typeMountMm,
  type SceneCabinetInput, type ScenePanelInput, type SceneRoom, type SceneRoomInput, type SceneRow, type SceneViewRoom,
} from '@marketplace/pricing';
import { secondWallWidth, type Cabinet, type ProductionIndex } from './production-model';
import { cabinetName, workspaceSceneInput } from './scene-3d';
import type { WorkspaceCabinetView } from './types';

/* docs/23 — camera intreaga din Productie: raspunsul productiei nu spune unde sta fiecare corp. Locurile sunt cele din oferta
   (buildScene, ca la planificatorul 3D si la client), din aceeasi sursa ca modelul: ciorna cu ciorna, versiunea cu versiunea.
   Cine nu vede costurile primeste rezultatul unei versiuni fara desenul corpurilor: atunci marimile vin din productie (aceleasi
   cu ale desenului), iar locul il hotaraste aceeasi functie. Nimic de aici nu se intoarce in ciorna sau in fisiere. */

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : {});
const list = (v: unknown): Rec[] => (Array.isArray(v) ? v.map(rec) : []);
export interface RoomSource { camere?: unknown; corpuri?: unknown }

const TALL_MM = 1500;
function rowOf(c: Cabinet): SceneRow {
  const def = rec((CABINET_TYPES as Rec)[c.type]);
  if (isFurnitureShape(c.shape)) return 'furniture';
  if (c.shape === 'front' || c.shape === 'panou') return 'panel';
  if (c.suspended || def.superior === true) return 'wall';
  return Number(rec(def.dims).inaltime ?? c.H) > TALL_MM ? 'tall' : 'base';
}

/** corpul ca o cutie (la colt, doua): ajunge pentru locul lui si pentru marginile camerei; placile le are productia */
function fromSizes(corp: Rec, c: Cabinet, index: ProductionIndex): SceneCabinetInput {
  const height = c.H + c.plinth, arm = secondWallWidth(index, c) ?? 0;
  const box = (x: number, z: number, w: number, d: number): ScenePanelInput => ({ role: 'BODY', mat: 'corp', materialId: null, x, y: height / 2, z, w, h: height, d });
  return {
    id: c.id, name: cabinetName(corp), roomId: typeof corp.cameraId === 'string' ? corp.cameraId : '', quantity: c.quantity, row: rowOf(c), corner: c.shape === 'colt',
    layout: { width: c.W, height, depth: c.D, panels: [box(0, 0, c.W, c.D), ...(arm > c.D ? [box((c.W - c.D) / 2, (arm - c.D) / 2, c.D, arm)] : [])] },
    ...(index.dto.construction ? { mountMm: typeMountMm(c.type, c.H, index.dto.construction) } : {}),
    pozitie: readPozitie(rec(corp.sursa).pozitie),
    amplasare: readPlacements(corp.amplasare),
  };
}

function place(index: ProductionIndex, source: RoomSource, input: { rooms: SceneRoomInput[]; cabinets: SceneCabinetInput[] }): SceneRoom[] {
  const drawn = new Map(input.cabinets.map((c) => [c.id, c]));
  /* ordinea din ciorna hotaraste randul de pe perete, deci cele facute din marimi intra la locul lor */
  const missing = list(source.corpuri).some((corp) => index.cabinets.has(String(corp.id)) && !drawn.has(String(corp.id)));
  const cabinets = !missing ? input.cabinets : list(source.corpuri).flatMap((corp) => {
    const id = String(corp.id), made = index.cabinets.get(id), own = drawn.get(id);
    return own ? [own] : made ? [fromSizes(corp, made, index)] : [];
  });
  /* „orientativ” spune aici doar ceva despre loc: desenul din oferta al coltului e aproximativ, dar placile lui vin din productie */
  return buildScene(input.rooms, cabinets.map((c) => (c.layout.approximate ? { ...c, layout: { ...c.layout, approximate: false } } : c))).filter((r) => r.items.some((it) => shownInRoom(index, it.cabinetId)));
}

/** corpurile cu placi se deseneaza si se aleg; un produs cumparat (canapea, chiuveta) ramane decor */
export const shownInRoom = (index: ProductionIndex, cabinetId: string): boolean => index.partsOf(cabinetId).some((p) => p.frames.length > 0);

/** camerele ciornei de pe ecran; `views` = calculul de pret din spatiul de lucru (lipsa = marimile din productie) */
export const draftRooms = (index: ProductionIndex, draft: RoomSource, views: readonly WorkspaceCabinetView[]): SceneRoom[] => place(index, draft, workspaceSceneInput(draft, views));

/** camerele unei versiuni inghetate, din `GET /quoting/projects/:id/versions/:n` */
export const versionRooms = (index: ProductionIndex, data: unknown, result: unknown): SceneRoom[] => place(index, rec(data), sceneInputFromPriced(rec(data), rec(result), cabinetName));

/** corpurile unei camere, in ordinea in care le tine `RoomScene`: indicele din lista e indicele corpului din 3D */
export interface RoomEntry { cabinet: Cabinet; copy: number; flags: ('APPROXIMATE' | 'CORNER_HAND')[] }
export function roomEntries(index: ProductionIndex, room: SceneRoom): RoomEntry[] {
  return room.items.flatMap((it): RoomEntry[] => {
    const cabinet = index.cabinets.get(it.cabinetId);
    if (!cabinet || !shownInRoom(index, it.cabinetId)) return [];
    return [{ cabinet, copy: it.copy, flags: [...(it.approximate || room.approximate ? ['APPROXIMATE' as const] : []), ...(cabinet.shape === 'colt' && it.placement.mirror === true ? ['CORNER_HAND' as const] : [])] }];
  });
}

/* spatele de HDF se prinde in spatele laturilor, deci are fata chiar in planul peretelui: in golul cuptorului si la corpul izolat s-ar
   vedea amandoua, amestecate. Peretii desenati trec cu putin in spatele lui */
const WALL_BEHIND_MM = 4;
/** podeaua si peretii de desenat in jurul corpurilor din productie */
export function wallsBehindBacks(plan: SceneViewRoom): SceneViewRoom {
  const { min, max } = plan.bounds, out = (v: number, k: 0 | 2) => v + Math.sign(v - (min[k] + max[k]) / 2) * WALL_BEHIND_MM;
  return {
    ...plan,
    walls: plan.walls.map((w) => ({ ...w, x0: out(w.x0, 0), x1: out(w.x1, 0), z0: out(w.z0, 2), z1: out(w.z1, 2) })),
    bounds: { min: [out(min[0], 0), min[1], out(min[2], 2)], max: [out(max[0], 0), max[1], out(max[2], 2)] },
  };
}
