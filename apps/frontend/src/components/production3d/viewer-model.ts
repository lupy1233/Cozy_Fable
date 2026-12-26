import { production } from '@marketplace/pricing';

/* Productie (docs/23) — modelul vizualizatorului: placile, feroneria si miscarile UNUI corp, cu legaturile dintre ele
   (placa ↔ piesa ↔ miscare). Totul in milimetri, in sistemul corpului; scena trece in metri doar la matrice (pose.ts). */

export type Part = production.ProductionPart;
export type Vec3 = production.Vec3;

export interface ViewerBoard {
  index: number;
  key: string;
  part: Part;
  /** al catelea exemplar al piesei (indicele din part.frames) */
  instance: number;
  frame: production.PartFrame;
  box: production.Box3;
  /** indicele miscarii (usa / sertar) de care tine; -1 = nu se deschide */
  motion: number;
  drawer: number | null;
}

export interface ViewerMotion {
  index: number;
  key: string;
  type: production.FrontMotion['type'];
  travel: Vec3;
  pivot: Vec3;
  /** grade */
  angle: number;
  boards: number[];
  drawer: number | null;
  /** cat se deschide la „Deschide tot” (sertarele de sus mai putin, ca sa se vada toate); 0 = ramane inchis */
  share: number;
}

export interface ViewerHardware {
  index: number;
  item: production.HardwareItem;
  /** placa pe care sta; -1 = niciuna (bara de haine) */
  board: number;
  motion: number;
}

export interface ViewerModel {
  cabinet: production.ProductionCabinet;
  parts: Part[];
  partById: Map<string, Part>;
  boards: ViewerBoard[];
  boardByKey: Map<string, ViewerBoard>;
  motions: ViewerMotion[];
  hardware: ViewerHardware[];
  bounds: production.Box3;
}

const FRONT_KINDS: ReadonlySet<production.BoardKind> = new Set(['DOOR', 'SLIDING_DOOR', 'FLAP', 'DRAWER_FRONT', 'PULLOUT_FRONT', 'APPLIANCE_FRONT']);
export const isFront = (kind: production.BoardKind): boolean => FRONT_KINDS.has(kind);
const BOX_KINDS: ReadonlySet<production.BoardKind> = new Set(['BOX_SIDE', 'BOX_FRONT', 'BOX_BACK', 'BOX_BOTTOM']);
export const isDrawerBox = (kind: production.BoardKind): boolean => BOX_KINDS.has(kind);

export function unionBox(boxes: readonly production.Box3[]): production.Box3 {
  if (!boxes.length) return { min: [-300, 0, -300], max: [300, 600, 300] };
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const b of boxes) for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], b.min[i]); max[i] = Math.max(max[i], b.max[i]); }
  return { min, max };
}

/* usa glisanta care ar iesi din corp aluneca in partea cealalta */
function slideTravel(travel: Vec3, boards: ViewerBoard[], W: number): Vec3 {
  if (!travel[0] || !boards.length) return travel;
  const box = unionBox(boards.map((b) => b.box));
  const out = box.max[0] + travel[0] > W / 2 + 40 || box.min[0] + travel[0] < -W / 2 - 40;
  return out && Math.abs(travel[2]) < 1 && boards[0].part.kind === 'SLIDING_DOOR' ? [-travel[0], travel[1], travel[2]] : travel;
}

/* „Deschide tot”: sertarele aceleiasi coloane ies in trepte (cel de jos cel mai mult); din usile glisante doar una din doua */
function openShares(motions: ViewerMotion[], boards: ViewerBoard[], cabinet: production.ProductionCabinet): void {
  const columns = new Map<number, ViewerMotion[]>();
  for (const m of motions) {
    if (m.drawer === null) continue;
    const column = cabinet.drawers.find((d) => d.index === m.drawer)?.column ?? 0;
    columns.set(column, [...(columns.get(column) ?? []), m]);
  }
  for (const list of columns.values()) {
    if (list.length < 2) continue;
    const y = (m: ViewerMotion) => Math.min(...m.boards.map((b) => boards[b].box.min[1]));
    [...list].sort((a, b) => y(a) - y(b)).forEach((m, k) => { m.share = 1 - (k * 0.68) / (list.length - 1); });
  }
  const sliding = motions.filter((m) => boards[m.boards[0]]?.part.kind === 'SLIDING_DOOR');
  sliding.forEach((m, k) => { m.share = k % 2 === 0 && k + 1 < sliding.length ? 1 : 0; });
}

export function buildViewerModel(model: production.ProductionModel, cabinetId: string): ViewerModel | null {
  const cabinet = model.cabinets.find((c) => c.id === cabinetId);
  if (!cabinet) return null;
  const wanted = new Set(cabinet.partIds);
  const parts = model.parts.filter((p) => p.cabinetId === cabinet.id && wanted.has(p.id));
  const partById = new Map(parts.map((p) => [p.id, p]));

  const boards: ViewerBoard[] = [];
  const at = new Map<string, number>();
  for (const part of parts) {
    part.frames.forEach((frame, instance) => {
      at.set(`${part.id}|${instance}`, boards.length);
      boards.push({
        index: boards.length, key: part.boardKeys[instance] ?? `${part.id}|${instance}`, part, instance, frame,
        box: production.boxOf({ frame, length: part.length, width: part.width, thickness: part.thickness }), motion: -1, drawer: null,
      });
    });
  }

  const motions: ViewerMotion[] = cabinet.motions.map((m, index) => {
    const list = m.instances.map((i) => at.get(`${i.partId}|${i.frame}`)).filter((i): i is number => i !== undefined);
    const drawer = /^drawer-(\d+)$/.exec(m.key);
    const n = drawer ? Number(drawer[1]) : null;
    for (const i of list) { boards[i].motion = index; boards[i].drawer = n; }
    return {
      index, key: m.key, type: m.type, pivot: m.pivot ?? [0, 0, 0], angle: m.angle ?? 0, boards: list, drawer: n, share: 1,
      travel: slideTravel(m.travel ?? [0, 0, 0], list.map((i) => boards[i]), cabinet.W),
    };
  });
  openShares(motions, boards, cabinet);

  const boardByKey = new Map(boards.map((b) => [b.key, b]));
  const hardware: ViewerHardware[] = cabinet.hardware.map((item, index) => {
    const board = item.boardKey !== undefined ? boardByKey.get(item.boardKey) : undefined;
    /* glisiera sta pe latura, dar jumatatea ei iese cu sertarul: miscarea vine din numarul sertarului */
    const key = item.drawer !== undefined ? `drawer-${item.drawer}` : item.door !== undefined ? `door-${item.door}` : null;
    const own = key === null ? undefined : motions.find((m) => m.key === key);
    return { index, item, board: board?.index ?? -1, motion: own?.index ?? board?.motion ?? -1 };
  });
  return { cabinet, parts, partById, boards, boardByKey, motions, hardware, bounds: unionBox(boards.map((b) => b.box)) };
}
