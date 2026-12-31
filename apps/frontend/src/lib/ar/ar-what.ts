import { pieceElevation, type StudioPiece, type StudioPlacement } from '@marketplace/shared';
import type { production, SceneVisuals } from '@marketplace/pricing';
import type { RoomBoard, RoomFitting, RoomModel } from '@/components/production3d/room-boards';
import { isFront } from '@/components/production3d/front-kinds';

/* „Vezi in camera ta” — ce se arata si daca are sens. Fisier usor, fara three: butonul il incarca pe orice calculator, iar
   restul (ar-file.ts) vine doar pe un telefon care stie Quick Look. */

/** mobila asezata in Studio: obiectele memorate ale camerei active (`scene.placements`, `pieces`), comparate dupa identitate */
export interface StudioArScene { placements: readonly StudioPlacement[]; pieces: Record<string, StudioPiece> }
/** o piesa din configurator, fara camera (formularul cererii) */
export type ArPiece = Pick<StudioPiece, 'kind' | 'config'>;

export type ArWhat =
  /** toata camera, sau (cu `cabinet`) un singur corp din ea: indicele din `room.cabinets` */
  | { room: RoomModel; cabinet?: number | null }
  /** un corp in afara camerei (vederea Corp) */
  | { model: production.ProductionModel; cabinetId: string; visuals?: SceneVisuals }
  /** mobila din Studio: toata, asa cum e asezata, sau (cu `only`) o singura piesa: id-ul asezarii ei */
  | { studio: StudioArScene; only?: string | null }
  /** o piesa singura */
  | { piece: ArPiece };

/* mai sus de atat nu mai sta pe podea (picioarele si soclul ajung la 0–2 mm) */
const FLOOR_MM = 10;
/** ajunge ceva din ele la podea: o placa sau un picior */
export const reachesFloor = (boards: readonly RoomBoard[], fittings: readonly RoomFitting[]): boolean => Math.min(
  ...boards.map((b) => b.at[1] - (b.u[1] === 'Y' ? b.size[0] : b.v[1] === 'Y' ? b.size[1] : b.size[2]) / 2),
  ...fittings.map((f) => (f.kind === 'LEG' ? f.at[1] - f.size : Infinity)),
) <= FLOOR_MM;
/* picioarele mesei si sticla oglinzii se cumpara, deci productia nu le are: singure, din ea, ar iesi un blat pe podea */
const PARTLY_DRAWN = ['masa_libera', 'taburet', 'oglinda'];

/** Quick Look asaza lucrurile pe podea: un corp suspendat sau un front fara corp nu are ce cauta acolo singur */
export function standsOnFloor(what: ArWhat): boolean {
  if ('piece' in what) return pieceElevation(what.piece.config) === 0;
  if ('studio' in what) {
    /* toata mobila: ce e suspendat ramane la inaltimea lui (ar-studio.ts); o piesa singura trebuie sa stea pe podea */
    const { studio: { placements, pieces }, only = null } = what;
    return placements.some((p) => !!pieces[p.pieceId] && (only === null || (p.id === only && pieceElevation(pieces[p.pieceId].config) === 0)));
  }
  if ('model' in what) {
    const c = what.model.cabinets.find((x) => x.id === what.cabinetId);
    if (!c || c.suspended || PARTLY_DRAWN.includes(c.shape)) return false;
    const own = new Set(c.partIds);
    return what.model.parts.some((p) => p.cabinetId === c.id && own.has(p.id) && p.frames.length > 0 && !isFront(p.kind));
  }
  const { room, cabinet = null } = what;
  if (cabinet === null) return room.boards.length > 0;
  const mine = <T extends { cabinet: number }>(list: readonly T[]) => list.filter((x) => x.cabinet === cabinet), own = mine(room.boards);
  return own.some((b) => !b.front) && reachesFloor([...own, ...mine(room.context)], mine(room.fittings));
}
