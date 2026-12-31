import { hangingMm, ownPlaceMm } from '../v2/construction';
import { WALL_MOUNT_DEFAULT_MM, scenePlacements, toRoom,
  type SceneCabinetInput, type ScenePlacement, type SceneRoom, type SceneRotation, type SceneRow, type SceneWallInput,
} from '../v2/scene3d';
import { CABINET_TYPE_DEFS as CABINET_TYPES, allowedOptions, zoneOf, type EditDraft } from './draft-edit';

/* OR-7c: mutat aici din frontend (lib/quoting/planner.ts), ca serverul (chatul AI pe 3D) sa aplice mutarile, adaugarile si
   laturile prin ACELEASI functii ca planificatorul; frontendul il reexporta. */
type QuotingDraft = EditDraft;
/** amprenta Studio (x, z = mijlocul; hx, hz = jumatatile; yMin / yMax = inaltimea), ca in @marketplace/shared */
export interface PlannerFootprint { x: number; z: number; hx: number; hz: number; id?: string; yMin?: number; yMax?: number }
type StudioFootprint = PlannerFootprint;
const STUDIO_EPS = 1e-7;
/** aceeasi regula ca `studioFootprintsOverlap` din @marketplace/shared (Studio): in plan si pe inaltime; un test din backend le compara */
export function plannerFootprintsOverlap(a: PlannerFootprint, b: PlannerFootprint): boolean {
  const vertical = (a.yMin ?? 0) < (b.yMax ?? Infinity) - STUDIO_EPS && (b.yMin ?? 0) < (a.yMax ?? Infinity) - STUDIO_EPS;
  return vertical && Math.abs(a.x - b.x) < a.hx + b.hx - STUDIO_EPS && Math.abs(a.z - b.z) < a.hz + b.hz - STUDIO_EPS;
}
const studioFootprintsOverlap = plannerFootprintsOverlap;

/* OR-7b (docs/20 §OR-7b) — geometria pura a planificatorului 3D. Totul in mm, in coordonatele camerei din OR-7a (X la
   dreapta, Y in sus, Z spre privitor; rotatiile sunt multipli de 90°, deci amprentele raman dreptunghiuri paralele cu axele).
   - Amprenta unei bucati = carcasa desenata (piesele layoutului FARA panourile de capat si umplerile: altfel un panou aparut
     ar schimba singur starea laturii); bucatile fara calcul (adaugate acum) au amprenta din dimensiunile ciornei.
   - Se muta doar corpurile de perete (jos / sus / coloane, adancime ≥ 60 mm), de-a lungul peretelui; coltul ramane pe peretele
     lui. Magnetul lipeste muchiile la vecini si la capetele peretelui; suprapunerea e refuzata (verificarea finala:
     `studioFootprintsOverlap`, aceeasi regula ca in Studio — in plan si pe inaltime).
   - Laturile (panou de capat / umplere / lipit) si perechile alaturate se calculeaza din amprente; editarea scrie doar laturile
     a caror stare s-a schimbat (alegerea manuala din panou ramane cat timp geometria laturii nu se schimba). */

export const PLANNER_SNAP_MM = 60;
export const PLANNER_TOUCH_MM = 5;
/** sub atat, golul ramane rost (fara umplere si fara panou de capat): frontul masinii de vase are 596 in locul de 600 */
export const PLANNER_JOINT_MM = 10;
export const PLANNER_FILLER_MAX_MM = 150; // ca `latimeMaxUmplere` implicit din motor (fillerMaxMm)
export const PLANNER_PAIR_MIN_MM = 100;
export const PLANNER_KEY_STEP_MM = 10;
export const PLANNER_KEY_STEP_BIG_MM = 100;
const THIN_MM = 60;
const ON_WALL_MM = 5;
const FREE_END_MM = 3000; // cat poate iesi un corp peste capatul liber al unui perete (peretele se lungeste)
const OVERLAP_EPS = 0.5;
const SIDE_ROLES = new Set(['END_PANEL', 'FILLER']);

export interface Box { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number }
export interface PlannerItem {
  /** pozitia in `room.items` (aceeasi cu `i` din vederea compacta); -1 = bucata fara calcul inca */
  index: number;
  key: string;
  cabinetId: string;
  copy: number;
  row: SceneRow;
  corner: boolean;
  /** bucata cu carcasa (jos / sus / coloana, nu panou subtire, nu piesa fara corp): numara la perechi */
  carcass: boolean;
  /** se poate muta pe perete */
  movable: boolean;
  /** panourile de capat / umplerile se scriu singure (tip cu optiunile de pozitie, cantitatea 1, fara colt) */
  autoSides: boolean;
  placement: ScenePlacement;
  /** amprenta in coordonatele corpului (inainte de asezare) */
  local: Box;
  box: Box;
  /** piesa subtire (front de electrocasnic incorporat) aflata in amprenta unui corp: cheia corpului; se muta cu el si nu e suprapunere */
  host?: string;
}
export interface PlannerWall { id: string; x0: number; z0: number; x1: number; z1: number; height: number; rot: SceneRotation; axis: 'x' | 'z' }
/** `mountMm` = inaltimea la care firma prinde corpurile de deasupra blatului (lipsa = cea obisnuita) */
export interface PlannerRoom { roomId: string; items: PlannerItem[]; walls: PlannerWall[]; mountMm?: number }

type AnyRec = Record<string, unknown>;
const rec = (v: unknown): AnyRec => (v && typeof v === 'object' && !Array.isArray(v) ? (v as AnyRec) : {});
const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const COS: Record<SceneRotation, number> = { 0: 1, 90: 0, 180: -1, 270: 0 };
const SIN: Record<SceneRotation, number> = { 0: 0, 90: 1, 180: 0, 270: -1 };
export const itemKey = (cabinetId: string, copy: number) => `${cabinetId}:${copy}`;

/* ------------------------------ amprentele ------------------------------ */
export function placeBox(local: Box, p: ScenePlacement): Box {
  const pts = [[local.minX, local.minZ], [local.maxX, local.minZ], [local.minX, local.maxZ], [local.maxX, local.maxZ]].map(([x, z]) => toRoom(p, x, 0, z));
  return {
    minX: Math.min(...pts.map((q) => q[0])), maxX: Math.max(...pts.map((q) => q[0])),
    minY: p.y + local.minY, maxY: p.y + local.maxY,
    minZ: Math.min(...pts.map((q) => q[2])), maxZ: Math.max(...pts.map((q) => q[2])),
  };
}

function localBoxOf(cab: SceneCabinetInput): Box | null {
  const ps = cab.layout.panels.filter((q) => !SIDE_ROLES.has(q.role) && q.w > 0 && q.h > 0 && q.d > 0);
  if (!ps.length) return null;
  // pe latime, cel mult latimea corpului: usile bifold ale coltului ies din ea in desenul aproximativ (OR-7a), iar corpul vecin
  // e lipit de carcasa, nu de usi
  const half = cab.layout.width > 0 ? cab.layout.width / 2 : Infinity;
  // coltul: pana unde ajung spatele si placile lui, ca magnetul si locurile salvate inainte sa ramana la fel (latura, foaia si
  // blatul de la capatul bratului 2 trec cu cel mult 4 mm)
  const arm = cab.corner ? ps.filter((q) => q.role !== 'DOOR' && q.role !== 'WORKTOP' && !(q.role === 'SIDE' && q.d < THIN_MM)) : ps;
  return {
    minX: Math.max(-half, Math.min(...ps.map((q) => q.x - q.w / 2))), maxX: Math.min(half, Math.max(...ps.map((q) => q.x + q.w / 2))),
    minY: Math.min(...ps.map((q) => q.y - q.h / 2)), maxY: Math.max(...ps.map((q) => q.y + q.h / 2)),
    minZ: Math.min(...ps.map((q) => q.z - q.d / 2)), maxZ: Math.max(...arm.map((q) => q.z + q.d / 2)),
  };
}

/** amprenta din ciorna (bucata fara calcul): latimea, adancimea, inaltimea (+ soclul la corpurile de pe podea) */
export function draftBox(corp: AnyRec, row: SceneRow): Box {
  const w = Math.max(1, num(corp.latime, 600));
  const d = Math.max(1, num(corp.adancime, 560));
  const h = Math.max(1, num(corp.inaltime, 720)) + (row === 'wall' ? 0 : 100);
  return { minX: -w / 2, maxX: w / 2, minY: 0, maxY: h, minZ: -d / 2, maxZ: d / 2 };
}

const isCarcassRow = (row: SceneRow) => row === 'base' || row === 'wall' || row === 'tall';

function makeItem(base: Omit<PlannerItem, 'box' | 'carcass' | 'movable' | 'autoSides'>, quantity: number, tip: string): PlannerItem {
  const depth = base.local.maxZ - base.local.minZ;
  const carcass = isCarcassRow(base.row) && depth >= THIN_MM;
  return {
    ...base,
    box: placeBox(base.local, base.placement),
    carcass,
    movable: carcass,
    autoSides: carcass && !base.corner && quantity === 1 && allowedOptions(tip).includes('lateralaVazutaSt'),
  };
}

/* ------------------------------ peretii ------------------------------ */
const ROT_OF_NORMAL = (nx: number, nz: number): SceneRotation => (nz > 0.5 ? 0 : nx > 0.5 ? 90 : nz < -0.5 ? 180 : 270);
export const normalOf = (rot: SceneRotation) => ({ nx: SIN[rot], nz: COS[rot] });

function wallsOf(room: SceneRoom, items: readonly PlannerItem[]): PlannerWall[] {
  const cx = (room.bounds.min[0] + room.bounds.max[0]) / 2;
  const cz = (room.bounds.min[2] + room.bounds.max[2]) / 2;
  const out: PlannerWall[] = [];
  for (const w of room.walls) {
    const alongX = Math.abs(w.z1 - w.z0) < 1 && Math.abs(w.x1 - w.x0) >= 1;
    const alongZ = Math.abs(w.x1 - w.x0) < 1 && Math.abs(w.z1 - w.z0) >= 1;
    if (!alongX && !alongZ) continue; // peretii oblici nu primesc corpuri
    const line = alongX ? w.z0 : w.x0;
    const lo = alongX ? Math.min(w.x0, w.x1) : Math.min(w.z0, w.z1);
    const hi = alongX ? Math.max(w.x0, w.x1) : Math.max(w.z0, w.z1);
    // partea interioara: unde stau lipite corpurile (spatele pe linia peretelui), altfel spre centrul camerei
    let plus = 0, minus = 0;
    for (const it of items) {
      const [a0, a1] = alongX ? [it.box.minX, it.box.maxX] : [it.box.minZ, it.box.maxZ];
      if (Math.min(a1, hi) - Math.max(a0, lo) <= 0) continue;
      const [b0, b1] = alongX ? [it.box.minZ, it.box.maxZ] : [it.box.minX, it.box.maxX];
      if (Math.abs(b0 - line) <= ON_WALL_MM) plus++;
      else if (Math.abs(b1 - line) <= ON_WALL_MM) minus++;
    }
    const sign = plus !== minus ? (plus > minus ? 1 : -1) : ((alongX ? cz : cx) >= line ? 1 : -1);
    const rot = alongX ? ROT_OF_NORMAL(0, sign) : ROT_OF_NORMAL(sign, 0);
    out.push({ id: w.id, x0: w.x0, z0: w.z0, x1: w.x1, z1: w.z1, height: w.height, rot, axis: alongX ? 'x' : 'z' });
  }
  return out;
}

const wallLine = (w: PlannerWall) => (w.axis === 'x' ? w.z0 : w.x0);
const wallSpan = (w: PlannerWall): [number, number] => (w.axis === 'x' ? [Math.min(w.x0, w.x1), Math.max(w.x0, w.x1)] : [Math.min(w.z0, w.z1), Math.max(w.z0, w.z1)]);
const along = (b: Box, axis: 'x' | 'z'): [number, number] => (axis === 'x' ? [b.minX, b.maxX] : [b.minZ, b.maxZ]);
const across = (b: Box, axis: 'x' | 'z'): [number, number] => (axis === 'x' ? [b.minZ, b.maxZ] : [b.minX, b.maxX]);
const overlapLen = (a: [number, number], b: [number, number]) => Math.min(a[1], b[1]) - Math.max(a[0], b[0]);
const vOverlap = (a: Box, b: Box) => Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);

/** peretele pe care sta bucata: paralel cu fata ei, cu spatele pe linia lui */
export function wallOfItem(pr: PlannerRoom, it: PlannerItem): PlannerWall | null {
  for (const w of pr.walls) {
    if (w.rot !== it.placement.rot) continue;
    const back = w.axis === 'x' ? (w.rot === 0 ? it.box.minZ : it.box.maxZ) : (w.rot === 90 ? it.box.minX : it.box.maxX);
    if (Math.abs(back - wallLine(w)) > ON_WALL_MM) continue;
    // si dincolo de capatul liber (peretele se lungeste pana la el la scriere)
    if (overlapLen(along(it.box, w.axis), wallLimits(pr, w)) <= 0) continue;
    return w;
  }
  return null;
}

/** capetele peretelui: cel lipit de alt perete e o limita (coltul), cel liber se poate depasi (peretele se lungeste) */
function wallLimits(pr: PlannerRoom, w: PlannerWall): [number, number] {
  const [lo, hi] = wallSpan(w);
  // un perete perpendicular a carui linie trece prin capat, iar capatul e pe segmentul lui
  const touches = (u: number) => pr.walls.some((o) => {
    if (o === w || o.axis === w.axis) return false;
    const [a, b] = wallSpan(o);
    return Math.abs(wallLine(o) - u) <= ON_WALL_MM && wallLine(w) >= a - ON_WALL_MM && wallLine(w) <= b + ON_WALL_MM;
  });
  return [touches(lo) ? lo : lo - FREE_END_MM, touches(hi) ? hi : hi + FREE_END_MM];
}

/* ------------------------------ camera planificatorului ------------------------------ */
/** Camera planificatorului: bucatile scenei (cu amprenta carcasei) + bucatile fara calcul care au deja loc in ciorna. */
export function plannerRoom(room: SceneRoom, cabinets: readonly SceneCabinetInput[], draft: { corpuri?: unknown }): PlannerRoom {
  const byId = new Map(cabinets.map((c) => [c.id, c] as const));
  const corpById = new Map((Array.isArray(draft.corpuri) ? draft.corpuri : []).map(rec).map((c) => [String(c.id ?? ''), c] as const));
  const items: PlannerItem[] = [];
  room.items.forEach((it, index) => {
    const cab = byId.get(it.cabinetId);
    const corp = corpById.get(it.cabinetId) ?? {};
    if (!cab) return;
    const local0 = localBoxOf(cab);
    if (!local0) return;
    // amprenta locala neoglindita: oglindirea (coltul de la stanga) o aplica asezarea (toRoom), ca la piese
    items.push(makeItem({ index, key: itemKey(it.cabinetId, it.copy), cabinetId: it.cabinetId, copy: it.copy, row: cab.row, corner: Boolean(cab.corner), placement: it.placement, local: local0 }, cab.quantity, String(corp.tip ?? '')));
  });
  // corpurile fara calcul (inca) dar cu loc in ciorna: obstacole din dimensiunile ciornei
  const seen = new Set(room.items.map((it) => it.cabinetId));
  for (const corp of corpById.values()) {
    const id = String(corp.id ?? '');
    if (seen.has(id) || corp.cameraId !== room.id || !Array.isArray(corp.amplasare)) continue;
    const row = placedRow(String(corp.tip ?? ''));
    (corp.amplasare as ScenePlacement[]).forEach((p, copy) => {
      if (!p || typeof p !== 'object') return;
      items.push(makeItem({ index: -1, key: itemKey(id, copy), cabinetId: id, copy, row, corner: isCornerTip(String(corp.tip ?? '')), placement: p, local: draftBox(corp, row) }, Math.max(1, num(corp.cantitate, 1)), String(corp.tip ?? '')));
    });
  }
  attachHosts(items, (it) => corpById.get(it.cabinetId)?.tip === 'bir_birou');
  /* masca de lavoar si dulapul cu oglinda au locul lor pe perete, deci nu spun nimic despre celelalte */
  const mountMm = cabinets.find((c) => c.mountMm && ownPlaceMm(String(corpById.get(c.id)?.tip), 0) === null)?.mountMm;
  const pr: PlannerRoom = { roomId: room.id, items, walls: [], ...(mountMm ? { mountMm } : {}) };
  pr.walls = wallsOf(room, items);
  return pr;
}

/** piesele fara carcasa cuprinse in plan in amprenta unui corp cu carcasa, la aceeasi inaltime: frontul frigiderului in coloana lui (frontul coboara si peste soclu) */
function attachHosts(items: PlannerItem[], isDesk: (it: PlannerItem) => boolean) {
  const inside = (a: Box, b: Box) =>
    a.minX >= b.minX - ON_WALL_MM && a.maxX <= b.maxX + ON_WALL_MM && a.minZ >= b.minZ - ON_WALL_MM && a.maxZ <= b.maxZ + ON_WALL_MM && vOverlap(a, b) > OVERLAP_EPS;
  for (const it of items) {
    if (it.carcass) continue;
    const h = items.find((o) => o.carcass && o.key !== it.key && inside(it.box, o.box));
    if (h) it.host = h.key;
  }
  // casetierele de sub blatul biroului (camera desenata in Studio) stau in amprenta lui, deci tin de el
  for (const it of items) if (it.carcass && !isDesk(it)) it.host = items.find((o) => isDesk(o) && inside(it.box, o.box))?.key;
}

/** a si b nu se pot suprapune una peste alta: piesa prinsa si corpul ei (sau doua piese prinse de acelasi corp) */
const joined = (a: PlannerItem, b: PlannerItem) => a.host === b.key || b.host === a.key || (!!a.host && a.host === b.host);

/** locurile pieselor prinse de `key` cand corpul trece de la `from` la `to` (aceeasi miscare rigida) */
export function attachedMoves(pr: PlannerRoom, key: string, from: ScenePlacement, to: ScenePlacement): Map<string, ScenePlacement> {
  const out = new Map<string, ScenePlacement>();
  const dr = (((to.rot - from.rot) % 360) + 360) % 360 as SceneRotation;
  const c = COS[dr], sn = SIN[dr];
  for (const it of pr.items) {
    if (it.host !== key) continue;
    const vx = it.placement.x - from.x, vz = it.placement.z - from.z;
    out.set(it.key, {
      ...it.placement,
      x: round1(to.x + vx * c + vz * sn),
      y: it.placement.y + (to.y - from.y),
      z: round1(to.z - vx * sn + vz * c),
      rot: ((((it.placement.rot + dr) % 360) + 360) % 360) as SceneRotation,
    });
  }
  return out;
}

/** randul unui tip fara calcul (zona listei, aceeasi regula ca grupele listei) */
export const rowOfTip = (tip: string): SceneRow => zoneOf({ tip });
/** randul in care sta in camera: masca si oglinda suspendate sunt la „jos” in lista, dar atarna pe perete (ca in sceneInputFromPriced) */
export const placedRow = (tip: string): SceneRow => { const row = rowOfTip(tip); return isCarcassRow(row) && rec((CABINET_TYPES as unknown as AnyRec)[tip]).suspendat === true ? 'wall' : row; };
/** tipul de colt (forma 'colt'), ca in scena 3D: fara capete automate si ramane pe peretele lui */
export const isCornerTip = (tip: string): boolean => rec((CABINET_TYPES as unknown as AnyRec)[tip]).forma === 'colt';

/* ------------------------------ mutarea ------------------------------ */
export interface MoveResult { placement: ScenePlacement; wallId: string; snapped: boolean }

function placementOnWall(it: PlannerItem, w: PlannerWall, center: number): ScenePlacement {
  const rot = it.corner ? it.placement.rot : w.rot;
  const { nx, nz } = normalOf(rot);
  // spatele (minZ local) pe linia peretelui; mijlocul amprentei (nu originea: coltul e nesimetric pe X) pe `center`
  const v = -it.local.minZ;
  const mid = (it.local.minX + it.local.maxX) / 2;
  // axa X a corpului in camera (oglindita la coltul de la stanga)
  const flip = it.placement.mirror ? -1 : 1;
  const ax = { x: COS[rot] * flip, z: -SIN[rot] * flip };
  const line = wallLine(w);
  const base = w.axis === 'x' ? { x: center, z: line } : { x: line, z: center };
  return {
    x: round1(base.x + nx * v - ax.x * mid),
    y: it.placement.y,
    z: round1(base.z + nz * v - ax.z * mid),
    rot,
    ...(it.placement.mirror ? { mirror: true } : {}),
  };
}
const round1 = (v: number) => {
  const r = Math.round(v * 10) / 10;
  return Object.is(r, -0) ? 0 : r;
};

const toFootprint = (b: Box, id?: string): StudioFootprint => ({
  id, x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2,
  hx: Math.max(0, (b.maxX - b.minX) / 2 - OVERLAP_EPS), hz: Math.max(0, (b.maxZ - b.minZ) / 2 - OVERLAP_EPS),
  yMin: b.minY + OVERLAP_EPS, yMax: b.maxY - OVERLAP_EPS,
});

/** suprapunerea cu alte bucati (regula Studio: in plan si pe inaltime) */
export function overlapsOthers(pr: PlannerRoom, key: string, box: Box): boolean {
  const me = toFootprint(box, key);
  const self = pr.items.find((i) => i.key === key);
  return pr.items.some((o) => o.key !== key && !(self && joined(self, o)) && studioFootprintsOverlap(me, toFootprint(o.box, o.key)));
}

/** bucatile care se suprapun acum (ciorne vechi, corpuri adaugate din lista intr-o camera planificata) */
export function overlappingKeys(pr: PlannerRoom): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i < pr.items.length; i++) {
    for (let j = i + 1; j < pr.items.length; j++) {
      if (joined(pr.items[i], pr.items[j])) continue;
      if (studioFootprintsOverlap(toFootprint(pr.items[i].box), toFootprint(pr.items[j].box))) {
        out.add(pr.items[i].key);
        out.add(pr.items[j].key);
      }
    }
  }
  return out;
}

/** intervalele ocupate de-a lungul peretelui `w` de celelalte bucati din banda corpului (adancime si inaltime) */
function blockers(pr: PlannerRoom, it: PlannerItem, w: PlannerWall, band: Box): [number, number][] {
  const out: [number, number][] = [];
  for (const o of pr.items) {
    if (o.key === it.key || joined(it, o)) continue;
    if (vOverlap(o.box, band) <= OVERLAP_EPS) continue;
    if (overlapLen(across(o.box, w.axis), across(band, w.axis)) <= OVERLAP_EPS) continue;
    out.push(along(o.box, w.axis));
  }
  return out.sort((a, b) => a[0] - b[0]);
}

/**
 * Locul bucatii `key` mutate pe perete. `target` = mijlocul dorit (coordonata camerei pe care o da tragerea); `mode`:
 *  - 'drag': peretele cel mai apropiat de `point` (coltul ramane pe al lui), magnetul, apoi locul liber cel mai apropiat;
 *  - 'key': acelasi perete, fara magnet, fara sarit peste vecini (se opreste lipit).
 * null = nu se poate (bucata nemutabila, niciun loc liber).
 */
export function resolveMove(pr: PlannerRoom, key: string, point: { x: number; z: number }, mode: 'drag' | 'key' = 'drag'): MoveResult | null {
  const it = pr.items.find((i) => i.key === key);
  if (!it || !it.movable) return null;
  const own = wallOfItem(pr, it);
  let w = own;
  if (mode === 'drag' && !it.corner) {
    // `point` = mijlocul dorit al corpului: pe peretele potrivit mijlocul sta la jumatate de adancime de linie
    const half = (it.local.maxZ - it.local.minZ) / 2;
    let best = Infinity;
    for (const c of pr.walls) {
      const [lo, hi] = wallLimits(pr, c);
      const a = c.axis === 'x' ? point.x : point.z;
      const b = c.axis === 'x' ? point.z : point.x;
      const da = a < lo ? lo - a : a > hi ? a - hi : 0;
      // spre interior conteaza distanta pana la linie; in spatele peretelui (afara) se penalizeaza
      const { nx, nz } = normalOf(c.rot);
      const inward = (b - wallLine(c)) * (c.axis === 'x' ? nz : nx);
      // peretele de acum are un mic avantaj (fara salturi la colt)
      const dist = Math.hypot(da, inward - half) + (inward < -50 ? 5000 : 0) - (c === own ? 100 : 0);
      if (dist < best - 1e-6) { best = dist; w = c; }
    }
  }
  if (!w) return null;
  const width = it.local.maxX - it.local.minX;
  const want = (w.axis === 'x' ? point.x : point.z) - width / 2;
  const [lo, hi] = wallLimits(pr, w);
  // amprenta bucatii pe peretele ales (pentru banda de adancime si inaltime)
  const probe = placeBox(it.local, placementOnWall(it, w, want + width / 2));
  const blocks = blockers(pr, it, w, probe);
  let s = Math.min(Math.max(want, lo), hi - width);
  let snapped = false;
  if (mode === 'drag') {
    const edges = [lo, hi - width, ...blocks.flatMap(([a, b]) => [b, a - width])].filter((e) => e >= lo - 1e-6 && e <= hi - width + 1e-6);
    let bestD = PLANNER_SNAP_MM + 1e-6;
    for (const e of edges) {
      const d = Math.abs(e - s);
      if (d <= bestD) { bestD = d; s = e; snapped = true; }
    }
  }
  const free = (x: number) => blocks.every(([a, b]) => x + width <= a + OVERLAP_EPS || x >= b - OVERLAP_EPS);
  if (!free(s)) {
    if (mode === 'key') {
      // fara sarit: se opreste lipit de primul obstacol din drum (de la locul de acum)
      const [cur0] = along(it.box, w.axis);
      const dir = Math.sign(s - cur0);
      if (dir > 0) s = Math.min(s, ...blocks.filter(([a]) => a >= cur0 + width - OVERLAP_EPS).map(([a]) => a - width));
      else s = Math.max(s, ...blocks.filter(([, b]) => b <= cur0 + OVERLAP_EPS).map(([, b]) => b));
      if (!free(s)) return null;
    } else {
      // locul liber cel mai apropiat: golurile dintre obstacole in care incape
      const gaps: [number, number][] = [];
      let from = lo;
      for (const [a, b] of blocks) {
        if (a > from) gaps.push([from, a]);
        from = Math.max(from, b);
      }
      if (hi > from) gaps.push([from, hi]);
      let best: number | null = null;
      for (const [g0, g1] of gaps) {
        if (g1 - g0 < width - OVERLAP_EPS) continue;
        const x = Math.min(Math.max(s, g0), g1 - width);
        if (best === null || Math.abs(x - s) < Math.abs(best - s)) best = x;
      }
      if (best === null) return null;
      s = best;
      snapped = true;
    }
  }
  const placement = placementOnWall(it, w, s + width / 2);
  if (overlapsOthers(pr, it.key, placeBox(it.local, placement))) return null;
  return { placement, wallId: w.id, snapped };
}

/** mutarea cu tastatura: `delta` mm de-a lungul peretelui bucatii (pozitiv = spre capatul de la x / z mai mare) */
export function nudge(pr: PlannerRoom, key: string, delta: number): MoveResult | null {
  const it = pr.items.find((i) => i.key === key);
  if (!it || !it.movable) return null;
  const w = wallOfItem(pr, it);
  if (!w) return null;
  const [a, b] = along(it.box, w.axis);
  const mid = (a + b) / 2 + delta;
  const [c0, c1] = across(it.box, w.axis);
  return resolveMove(pr, key, w.axis === 'x' ? { x: mid, z: (c0 + c1) / 2 } : { x: (c0 + c1) / 2, z: mid }, 'key');
}

/** camera cu locurile schimbate (amprentele refacute) */
export function withPlacements(pr: PlannerRoom, moves: ReadonlyMap<string, ScenePlacement>): PlannerRoom {
  return { ...pr, items: pr.items.map((it) => (moves.has(it.key) ? { ...it, placement: moves.get(it.key)!, box: placeBox(it.local, moves.get(it.key)!) } : it)) };
}

/* ------------------------------ laturile si perechile ------------------------------ */
export type SideState = { kind: 'touch' } | { kind: 'filler'; mm: number } | { kind: 'free' };
export interface SidesOf { left: SideState; right: SideState }

/** starea fiecarei laturi (stanga / dreapta, privind corpul din fata) a bucatilor cu carcasa */
export function deriveSides(pr: PlannerRoom): Map<string, SidesOf> {
  const out = new Map<string, SidesOf>();
  const order = new Map(pr.items.map((it, i) => [it.key, i] as const));
  for (const it of pr.items) {
    if (!it.carcass) continue;
    const rot = it.placement.rot;
    const flip = it.placement.mirror ? -1 : 1;
    // axa X a corpului in camera
    const ax = { x: COS[rot] * flip, z: -SIN[rot] * flip };
    const axis: 'x' | 'z' = Math.abs(ax.x) > 0.5 ? 'x' : 'z';
    const sgn = axis === 'x' ? Math.sign(ax.x) : Math.sign(ax.z);
    const [a0, a1] = along(it.box, axis);
    const cross = across(it.box, axis);
    const side = (dir: 1 | -1): SideState => {
      const face = dir > 0 ? a1 : a0;
      let best = Infinity;
      let byItem: PlannerItem | null = null;
      for (const o of pr.items) {
        if (o.key === it.key || !o.carcass && o.row === 'furniture') continue;
        if (vOverlap(o.box, it.box) <= OVERLAP_EPS) continue;
        if (overlapLen(across(o.box, axis), cross) <= OVERLAP_EPS) continue;
        const [b0, b1] = along(o.box, axis);
        const gap = dir > 0 ? b0 - face : face - b1;
        if (gap < -PLANNER_TOUCH_MM) continue;
        if (gap < best) { best = gap; byItem = o; }
      }
      for (const w of pr.walls) {
        if (w.axis === axis) continue; // doar peretii perpendiculari pe axa laturii
        if (overlapLen(wallSpan(w), cross) <= OVERLAP_EPS) continue;
        const gap = dir > 0 ? wallLine(w) - face : face - wallLine(w);
        if (gap < -PLANNER_TOUCH_MM) continue;
        if (gap < best) { best = gap; byItem = null; }
      }
      if (best <= PLANNER_JOINT_MM) return { kind: 'touch' };
      if (best <= PLANNER_FILLER_MAX_MM) {
        // golul dintre doua corpuri primeste o singura umplere: a bucatii care vine prima in lista camerei
        // (doar daca vecinul isi scrie singur laturile: coltul / corpul cu mai multe bucati nu poarta umplerea)
        if (byItem && byItem.carcass && byItem.autoSides && (order.get(byItem.key) ?? 0) < (order.get(it.key) ?? 0)) return { kind: 'touch' };
        return { kind: 'filler', mm: Math.round(best) };
      }
      return { kind: 'free' };
    };
    // dreapta = +X local; in camera: directia `sgn` pe axa
    const right = side(sgn > 0 ? 1 : -1);
    const left = side(sgn > 0 ? -1 : 1);
    out.set(it.key, { left, right });
  }
  return out;
}

/** perechile de bucati cu carcasa lipite fata in fata (cel putin PLANNER_PAIR_MIN_MM in comun, la aceeasi inaltime) */
export function countPairs(pr: PlannerRoom): number {
  const cs = pr.items.filter((it) => it.carcass);
  let n = 0;
  for (let i = 0; i < cs.length; i++) {
    for (let j = i + 1; j < cs.length; j++) {
      const a = cs[i].box, b = cs[j].box;
      if (vOverlap(a, b) < PLANNER_PAIR_MIN_MM) continue;
      const gx = Math.max(a.minX - b.maxX, b.minX - a.maxX);
      const gz = Math.max(a.minZ - b.maxZ, b.minZ - a.maxZ);
      const ox = overlapLen([a.minX, a.maxX], [b.minX, b.maxX]);
      const oz = overlapLen([a.minZ, a.maxZ], [b.minZ, b.maxZ]);
      const touchX = gx >= -PLANNER_TOUCH_MM && gx <= PLANNER_JOINT_MM && oz >= PLANNER_PAIR_MIN_MM;
      const touchZ = gz >= -PLANNER_TOUCH_MM && gz <= PLANNER_JOINT_MM && ox >= PLANNER_PAIR_MIN_MM;
      if (touchX || touchZ) n++;
    }
  }
  return n;
}

export function sideSummary(pr: PlannerRoom): { endPanels: number; fillers: number; pairs: number } {
  let endPanels = 0, fillers = 0;
  for (const s of deriveSides(pr).values()) {
    for (const k of [s.left, s.right]) {
      if (k.kind === 'free') endPanels++;
      else if (k.kind === 'filler') fillers++;
    }
  }
  return { endPanels, fillers, pairs: countPairs(pr) };
}

const sameSide = (a: SideState | undefined, b: SideState) => !!a && a.kind === b.kind && (a.kind !== 'filler' || (b.kind === 'filler' && a.mm === b.mm));
const sideOptions = (s: SideState, suffix: 'St' | 'Dr'): Record<string, unknown> => ({
  [`lateralaVazuta${suffix}`]: s.kind === 'free',
  [`umplere${suffix}`]: s.kind === 'filler' ? s.mm : 0,
});

/* ------------------------------ editarea ciornei ------------------------------ */
export interface PlannerChange {
  /** locurile noi (cheie = corp:bucata) */
  moves: ReadonlyMap<string, ScenePlacement>;
  /** corpurile noi (adaugate acum): toate laturile lor se scriu */
  added?: ReadonlySet<string>;
}

/**
 * Editarea din 3D a camerei `before`, intr-un singur pas: locurile TUTUROR bucatilor camerei (prima editare face asezarea
 * automata fixa), peretii, locurile noi, laturile care si-au schimbat starea si perechile reale (`perechiVecine`).
 * `extra` = bucati noi (fara calcul) deja puse in `after`.
 */
export function applyPlannerChange(draft: QuotingDraft, before: PlannerRoom, after: PlannerRoom, change: PlannerChange, room: SceneRoom): QuotingDraft {
  const placements = scenePlacements([room]).cabinets;
  for (const it of after.items) {
    const list = placements.get(it.cabinetId) ?? [];
    list[it.copy] = it.placement;
    placements.set(it.cabinetId, list);
  }
  for (const [k, p] of change.moves) {
    const [id, copy] = splitKey(k);
    const list = placements.get(id) ?? [];
    list[copy] = p;
    placements.set(id, list);
  }
  const sb = deriveSides(before);
  const sa = deriveSides(after);
  const optionPatch = new Map<string, Record<string, unknown>>();
  for (const [k, s] of sa) {
    const it = after.items.find((i) => i.key === k);
    if (!it || !it.autoSides) continue;
    const old = sb.get(k);
    const isNew = change.added?.has(it.cabinetId) || !old;
    const patch: Record<string, unknown> = {};
    if (isNew || !sameSide(old?.left, s.left)) Object.assign(patch, sideOptions(s.left, 'St'));
    if (isNew || !sameSide(old?.right, s.right)) Object.assign(patch, sideOptions(s.right, 'Dr'));
    if (Object.keys(patch).length) optionPatch.set(it.cabinetId, patch);
  }
  const pairs = countPairs(after);
  const walls = grownWalls(after, room);
  const corpuri = draft.corpuri.map((c) => {
    const r = c as AnyRec;
    if (r.cameraId !== after.roomId) return c;
    const list = placements.get(c.id);
    const patch = optionPatch.get(c.id);
    if (!list && !patch) return c;
    const next: AnyRec = { ...r };
    if (list) {
      const q = Math.max(1, Math.floor(num(r.cantitate, 1)));
      const clean = list.slice(0, q).filter(Boolean);
      // toate bucatile au loc (lista continua); altfel restul se aseaza langa ultima (buildScene)
      if (clean.length) next.amplasare = clean.map((p) => ({ x: p.x, y: p.y, z: p.z, rot: p.rot, ...(p.mirror ? { mirror: true } : {}) }));
    }
    if (patch) next.optiuni = { ...rec(r.optiuni), ...patch };
    return next as typeof c;
  });
  const camere = draft.camere.map((cam) => {
    if (cam.id !== after.roomId) return cam;
    return { ...cam, pereti: walls, optiuni: { ...rec(cam.optiuni), perechiVecine: pairs } };
  });
  return { ...draft, camere, corpuri };
}

/** peretii camerei (toti, si cei oblici), cei drepti lungiti la capetele libere pana acopera bucatile de pe ei */
export function grownWalls(pr: PlannerRoom, room: SceneRoom): SceneWallInput[] {
  const grown = new Map(pr.walls.map((w) => [w.id, grow(pr, w)] as const));
  return room.walls.slice(0, 12).map((w) => grown.get(w.id) ?? { id: w.id, x0: w.x0, z0: w.z0, x1: w.x1, z1: w.z1, heightMm: Math.round(w.height) });
}

function grow(pr: PlannerRoom, w: PlannerWall): SceneWallInput {
  {
    let [lo, hi] = wallSpan(w);
    for (const it of pr.items) {
      if (wallOfItem(pr, it) !== w) continue;
      const [a, b] = along(it.box, w.axis);
      lo = Math.min(lo, a);
      hi = Math.max(hi, b);
    }
    const line = wallLine(w);
    const fwd = w.axis === 'x' ? w.x1 >= w.x0 : w.z1 >= w.z0;
    const [s, e] = fwd ? [lo, hi] : [hi, lo];
    const seg = w.axis === 'x' ? { x0: s, z0: line, x1: e, z1: line } : { x0: line, z0: s, x1: line, z1: e };
    return { id: w.id, x0: round1(seg.x0), z0: round1(seg.z0), x1: round1(seg.x1), z1: round1(seg.z1), heightMm: Math.round(w.height) };
  }
}

export function splitKey(k: string): [string, number] {
  const i = k.lastIndexOf(':');
  return [k.slice(0, i), Number(k.slice(i + 1))];
}

/* ------------------------------ adaugarea ------------------------------ */
/**
 * Locul unei bucati noi (dimensiunile din ciorna): pe peretele `preferWall` (altfel pe fiecare perete, in ordine), in primul
 * loc liber de la `fromAlong` incolo (dupa corpul ales), apoi de la capat. null = nu incape nicaieri.
 */
export function placeNew(pr: PlannerRoom, local: Box, row: SceneRow, preferWall?: string | null, fromAlong?: number | null, tip = ''): ScenePlacement | null {
  const y = row !== 'wall' ? 0 : ownPlaceMm(tip, local.maxY - local.minY) ?? (pr.mountMm ? hangingMm(pr.mountMm, local.maxY - local.minY, pr.walls.length ? Math.min(...pr.walls.map((w) => w.height)) : undefined) : WALL_MOUNT_DEFAULT_MM);
  const probe: PlannerItem = makeItem({ index: -1, key: '__new__:0', cabinetId: '__new__', copy: 0, row, corner: false, placement: { x: 0, y, z: 0, rot: 0 }, local }, 1, '');
  const walls = preferWall ? [...pr.walls.filter((w) => w.id === preferWall), ...pr.walls.filter((w) => w.id !== preferWall)] : pr.walls;
  const width = local.maxX - local.minX;
  for (const w of walls) {
    const [lo0, hi0] = wallSpan(w);
    const [lo, hi] = wallLimits(pr, w);
    const tryAt = (s: number): ScenePlacement | null => {
      const p = placementOnWall(probe, w, s + width / 2);
      const box = placeBox(local, p);
      return overlapsOthers({ ...pr, items: pr.items }, probe.key, box) ? null : p;
    };
    const blocks = blockers(pr, probe, w, placeBox(local, placementOnWall(probe, w, lo0 + width / 2)));
    // candidatii: capetele peretelui si muchiile obstacolelor (lipit de ele), in ordinea de la `fromAlong`
    const cands = [lo0, ...blocks.map(([, b]) => b), hi0 - width, ...blocks.map(([a]) => a - width), hi0, lo0 - width]
      .filter((s) => s >= lo - 1e-6 && s + width <= hi + 1e-6);
    const start = w.id === preferWall && typeof fromAlong === 'number' ? fromAlong : -Infinity;
    const sorted = [...new Set(cands.map((s) => Math.round(s * 10) / 10))].sort((a, b) => {
      const ka = a >= start - 1e-6 ? 0 : 1, kb = b >= start - 1e-6 ? 0 : 1;
      return ka - kb || (ka === 0 ? a - b : b - a);
    });
    for (const s of sorted) {
      const p = tryAt(s);
      if (p) return p;
    }
  }
  return null;
}

/** OR-7c: primul loc liber pentru bucata `key` pe peretele `wallId`: intai in lungimea desenata a peretelui, cautat de
   la capatul `from`; daca peretele e plin, dupa un capat liber (peretele se lungeste, ca la tragere), cel mai aproape de
   el. Piesele prinse de bucata nu o opresc (se muta odata cu ea). null = nu incape. */
export function freeSpotOnWall(pr: PlannerRoom, key: string, wallId: string, from: 'lo' | 'hi'): ScenePlacement | null {
  const it = pr.items.find((i) => i.key === key);
  const w = pr.walls.find((x) => x.id === wallId);
  if (!it || !w) return null;
  const width = it.local.maxX - it.local.minX;
  const [lo0, hi0] = wallSpan(w);
  const [lo, hi] = wallLimits(pr, w);
  const blocks = blockers(pr, it, w, placeBox(it.local, placementOnWall(it, w, lo0 + width / 2)));
  const all = [...new Set([lo0, hi0, lo0 - width, hi0 - width, ...blocks.map(([, b]) => b), ...blocks.map(([a]) => a - width)].map((s) => Math.round(s * 10) / 10))]
    .filter((s) => s >= lo - 1e-6 && s + width <= hi + 1e-6);
  const inside = all.filter((s) => s >= lo0 - 1e-6 && s + width <= hi0 + 1e-6).sort((a, b) => (from === 'lo' ? a - b : b - a));
  const outside = all.filter((s) => !inside.includes(s)).sort((a, b) => Math.max(lo0 - a - width, a - hi0, 0) - Math.max(lo0 - b - width, b - hi0, 0) || a - b);
  for (const s of [...inside, ...outside]) {
    const p = placementOnWall(it, w, s + width / 2);
    if (!overlapsOthers(pr, key, placeBox(it.local, p))) return p;
  }
  return null;
}

/** marginea dinspre capatul de sfarsit al peretelui a bucatii (pentru „adauga dupa corpul ales”) */
export function alongEnd(pr: PlannerRoom, key: string): { wallId: string; end: number } | null {
  const it = pr.items.find((i) => i.key === key);
  if (!it) return null;
  const w = wallOfItem(pr, it);
  if (!w) return null;
  return { wallId: w.id, end: along(it.box, w.axis)[1] };
}

/* ------------------------------ pasii planificatorului (ce apeleaza interfata) ------------------------------ */
export interface PlannerScene { rooms: readonly SceneRoom[]; cabinets: readonly SceneCabinetInput[] }
export interface PlannerState {
  room: SceneRoom;
  /** camera cu bucatile neasezate (corp adaugat din lista intr-o camera planificata) puse deja in locuri libere */
  pr: PlannerRoom;
  /** locurile date bucatilor neasezate (se scriu la prima editare din 3D a camerei) */
  settled: Map<string, ScenePlacement>;
  /** bucatile fara loc liber nicaieri: raman unde le-a pus asezarea automata */
  unplaced: Set<string>;
  /** bucatile asa cum sunt desenate acum (inainte de locurile date celor neasezate): pentru alegerea cu mouse-ul */
  drawn: PlannerItem[];
}

const hasPlacement = (c: AnyRec) => Array.isArray(c.amplasare) && c.amplasare.length > 0;

/** Starea camerei `roomId`. Camera e „planificata” cand un corp are deja loc dat; corpurile ei fara loc (adaugate din lista)
 *  primesc locuri libere (aceeasi regula ca adaugarea din 3D), ca mutarile sa nu le traverseze. */
export function plannerState(scene: PlannerScene, draft: { corpuri?: unknown }, roomId: string): PlannerState | null {
  const room = scene.rooms.find((r) => r.id === roomId);
  if (!room) return null;
  const corpuri = (Array.isArray(draft.corpuri) ? draft.corpuri : []).map(rec).filter((c) => c.cameraId === roomId);
  const planned = corpuri.some(hasPlacement);
  let pr = plannerRoom(room, scene.cabinets, draft);
  const drawn = pr.items;
  const settled = new Map<string, ScenePlacement>();
  const unplaced = new Set<string>();
  if (planned) {
    const loose = new Set(corpuri.filter((c) => !hasPlacement(c)).map((c) => String(c.id ?? '')));
    const pending = pr.items.filter((it) => loose.has(it.cabinetId));
    if (pending.length) {
      pr = { ...pr, items: pr.items.filter((it) => !loose.has(it.cabinetId)) };
      for (const it of pending) {
        const p = it.movable ? placeNew(pr, it.local, it.row, null, null, String(corpuri.find((c) => c.id === it.cabinetId)?.tip ?? '')) : null;
        if (!p) { unplaced.add(it.key); pr = { ...pr, items: [...pr.items, it] }; continue; }
        settled.set(it.key, p);
        pr = { ...pr, items: [...pr.items, { ...it, placement: p, box: placeBox(it.local, p) }] };
      }
    }
  }
  return { room, pr, settled, unplaced, drawn };
}

/** camera de dinainte, FARA bucatile asezate acum (st.settled): laturile vecinilor lor se compara cu starea fara ele, deci se
 *  rescriu (ex. golul inchis de un corp nou nu mai pastreaza panourile de capat ale vecinilor) */
const unsettled = (st: PlannerState): PlannerRoom => (st.settled.size ? { ...st.pr, items: st.pr.items.filter((it) => !st.settled.has(it.key)) } : st.pr);

/** mutarea unei bucati (locul dat de resolveMove / nudge): o singura editare a ciornei; null = refuzata (suprapunere) */
export function commitMove(draft: QuotingDraft, st: PlannerState, key: string, placement: ScenePlacement): QuotingDraft | null {
  const before = st.pr.items.find((i) => i.key === key);
  if (!before) return null;
  // piesele prinse (frontul frigiderului) se muta odata cu corpul
  const moves = new Map([[key, placement], ...attachedMoves(st.pr, key, before.placement, placement)]);
  const after = withPlacements(st.pr, moves);
  for (const k of moves.keys()) {
    const m = after.items.find((i) => i.key === k);
    if (!m || overlapsOthers(after, k, m.box)) return null;
  }
  const added = new Set([...st.settled.keys()].map((k) => splitKey(k)[0]));
  return applyPlannerChange(draft, unsettled(st), after, { moves: new Map([...st.settled, ...moves]), added }, st.room);
}

/** asezarea corpurilor neasezate (butonul „Așază corpurile noi”), fara alta mutare */
export function commitSettle(draft: QuotingDraft, st: PlannerState): QuotingDraft {
  const added = new Set([...st.settled.keys()].map((k) => splitKey(k)[0]));
  return applyPlannerChange(draft, unsettled(st), st.pr, { moves: st.settled, added }, st.room);
}

/** corpul nou `id` (deja in ciorna, in camera) pus pe perete: dupa corpul ales sau in primul loc liber; null = nu incape */
export function commitAdd(draft: QuotingDraft, st: PlannerState, id: string, afterKey?: string | null): QuotingDraft | null {
  const corp = draft.corpuri.find((c) => c.id === id) as AnyRec | undefined;
  if (!corp || corp.cameraId !== st.pr.roomId) return null;
  const row = placedRow(String(corp.tip ?? ''));
  const local = draftBox(corp, row);
  const near = afterKey ? alongEnd(st.pr, afterKey) : null;
  const p = placeNew(st.pr, local, row, near?.wallId ?? null, near?.end ?? null, String(corp.tip ?? ''));
  if (!p) return null;
  const item = makeItem({ index: -1, key: itemKey(id, 0), cabinetId: id, copy: 0, row, corner: isCornerTip(String(corp.tip ?? '')), placement: p, local }, 1, String(corp.tip ?? ''));
  const after: PlannerRoom = { ...st.pr, items: [...st.pr.items, item] };
  const added = new Set([id, ...[...st.settled.keys()].map((k) => splitKey(k)[0])]);
  return applyPlannerChange(draft, unsettled(st), after, { moves: new Map([...st.settled, [item.key, p]]), added }, st.room);
}

/* ------------------------------ perechile dupa editarile din lista ------------------------------ */
/** amprenta corpurilor unei camere care schimba perechile: corpurile, cantitatea, tipul, dimensiunile */
function roomSignature(d: QuotingDraft, roomId: string): string {
  return (Array.isArray(d.corpuri) ? d.corpuri : [])
    .map(rec)
    .filter((c) => c.cameraId === roomId)
    .map((c) => [c.id, c.cantitate, c.tip, c.latime, c.inaltime, c.adancime].map((v) => String(v ?? '')).join(':'))
    .sort()
    .join('|');
}

/**
 * Revizia OR-7b: `perechiVecine` se scrie doar din 3D. O editare din afara planificatorului (lista, panoul, sabloanele) care
 * schimba corpurile unei camere cu perechi scrise le sterge, ca motorul sa revina la estimarea lui (`corpuri − 1`) pana la
 * urmatoarea editare din 3D. Editarea din 3D rescrie camera (alt obiect), deci perechile ei raman.
 */
export function dropStalePairs(before: QuotingDraft, after: QuotingDraft): QuotingDraft {
  if (after === before || !Array.isArray(after.camere)) return after;
  let changed = false;
  const camere = after.camere.map((cam) => {
    const o = rec((cam as AnyRec).optiuni);
    if (typeof o.perechiVecine !== 'number') return cam;
    const old = (Array.isArray(before.camere) ? before.camere : []).find((c) => c.id === cam.id);
    if (old !== cam) return cam; // camera rescrisa de aceasta editare (planificatorul)
    if (roomSignature(before, cam.id) === roomSignature(after, cam.id)) return cam;
    changed = true;
    const rest = { ...o };
    delete rest.perechiVecine;
    return { ...cam, optiuni: rest };
  });
  return changed ? { ...after, camere } : after;
}
