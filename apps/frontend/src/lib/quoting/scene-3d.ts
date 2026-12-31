import {
  CABINET_TYPES, buildScene, markMirrors, readPlacements, readPozitie, readSceneRoom, sceneVisuals, sceneView,
  type SceneCabinetInput, type SceneRoomInput, type SceneRow, type SceneView, type SceneVisuals,
} from '@marketplace/pricing';
import type { QuotingCatalogItem, WorkspaceCabinetView } from './types';

/* OR-7a (docs/20 §OR-7a) — scena 3D a spatiului de lucru, din aceleasi vederi pe corp ca lista (ambele cai de calcul,
   D-OR-26: angajatul fara costuri primeste de la server doar geometria, fara lei). Asezarea si culorile se calculeaza la
   fel ca pe server (`buildScene` + `sceneView` din @marketplace/pricing), deci firma vede ce primeste clientul. */

type AnyRec = Record<string, unknown>;
const rec = (v: unknown): AnyRec => (v && typeof v === 'object' && !Array.isArray(v) ? (v as AnyRec) : {});
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const ROWS: readonly SceneRow[] = ['base', 'wall', 'tall', 'panel', 'furniture'];

/** numele corpului: cel scris de firma, altfel numele tipului (ca pe server) */
export function cabinetName(corp: AnyRec): string {
  return str(corp.nume).trim() || str(rec((CABINET_TYPES as AnyRec)[str(corp.tip)]).nume) || 'Corp';
}

/** OR-7b: intrarea scenei (camerele si corpurile cu desen), aceeasi pentru vedere si pentru planificator */
export function workspaceSceneInput(
  draft: { camere?: unknown; corpuri?: unknown },
  cabinets: readonly WorkspaceCabinetView[],
): { rooms: SceneRoomInput[]; cabinets: SceneCabinetInput[] } {
  const rooms: SceneRoomInput[] = (Array.isArray(draft.camere) ? draft.camere : []).map(rec).filter((c) => typeof c.id === 'string')
    .map((c) => readSceneRoom(c, str(c.nume).trim() || 'Cameră'));
  const byId = new Map((Array.isArray(draft.corpuri) ? draft.corpuri : []).map(rec).map((c) => [str(c.id), c] as const));
  const input: SceneCabinetInput[] = [];
  for (const v of cabinets) {
    const corp = byId.get(v.cabinetId);
    if (!corp || !v.layout || !v.layout.panels.length) continue;
    const def = rec((CABINET_TYPES as AnyRec)[str(corp.tip)]), zone = ROWS.includes(v.zone as SceneRow) ? (v.zone as SceneRow) : 'base';
    input.push({
      id: v.cabinetId,
      name: cabinetName(corp),
      roomId: str(corp.cameraId),
      quantity: Math.max(1, Math.floor(v.quantity || 1)),
      /* lista pune masca si oglinda suspendate la „jos”; pe perete stau unde le pune si serverul (sceneInputFromPriced) */
      row: def.suspendat === true && (zone === 'base' || zone === 'tall') ? 'wall' : zone,
      corner: str(def.forma) === 'colt',
      size: [v.layout.width, v.layout.height, v.layout.depth],
      layout: {
        width: v.layout.width,
        height: v.layout.height + (v.layout.base || 0),
        depth: v.layout.depth,
        approximate: v.layout.approximate,
        panels: markMirrors(corp.tip, v.layout.panels.map((p) => ({ role: p.role, mat: p.kind, materialId: p.materialId, x: p.x, y: p.y, z: p.z, w: p.w, h: p.h, d: p.d }))),
      },
      ...(v.layout.mountMm !== undefined ? { mountMm: v.layout.mountMm } : {}),
      pozitie: readPozitie(rec(corp.sursa).pozitie),
      amplasare: readPlacements(corp.amplasare),
    });
  }
  return { rooms, cabinets: input };
}

export function workspaceVisuals(catalog: readonly QuotingCatalogItem[]): SceneVisuals {
  return sceneVisuals(catalog.map((it) => ({ id: it.id, group: it.group, colorHex: it.colorHex, gloss: it.gloss, grain: it.grain })));
}

export function workspaceScene(
  draft: { camere?: unknown; corpuri?: unknown },
  cabinets: readonly WorkspaceCabinetView[],
  catalog: readonly QuotingCatalogItem[],
): SceneView {
  const { rooms, cabinets: input } = workspaceSceneInput(draft, cabinets);
  return sceneView(buildScene(rooms, input), workspaceVisuals(catalog));
}
