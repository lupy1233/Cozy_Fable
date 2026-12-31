import { draftEdit, planner3d, type ConstructionRules, type SceneCabinetInput, type ScenePlacement, type SceneRoom } from '@marketplace/pricing';
import { cabinetZonesSchema, type Chat3dAppliedOp, type Chat3dOp, type Chat3dRefusal, type QuotingDraft } from '@marketplace/shared';
import { maskFreeText } from '../../../common/privacy/contact-masking';

/* OR-7c (docs/20 §OR-7c) — aplicarea operatiilor chatului AI pe ciorna, pe server, prin ACELEASI functii ca planificatorul
   (`planner3d`: resolveMove / commitMove / commitAdd / applyPlannerChange) si ca lista (`draftEdit`: addCabinet,
   updateCabinet, removeCabinets, enableZonesPatch …). Functie pura: primeste ciorna si scena (calculul motorului), intoarce
   ciorna noua sau refuzul primei operatii care nu se poate aplica — atunci NIMIC din mesaj nu se aplica (ciorna primita
   ramane neatinsa). Dupa fiecare operatie scena se reface (o redimensionare schimba amprentele pentru urmatoarea mutare).

   Stanga / dreapta = privind peretele din camera (ca laturile corpului in planificator: dreapta = +X local al corpului). */

type AnyRec = Record<string, unknown>;
type Draft = QuotingDraft;
type Cabinet = draftEdit.DraftCabinet;

export interface ChatScene {
  rooms: readonly SceneRoom[];
  cabinets: readonly SceneCabinetInput[];
}
export interface ChatApplyDeps {
  /** scena ciornei (calculul motorului + asezarea); arunca daca motorul refuza ciorna. PR-1: calculul e in piscina de
      workeri, deci scena poate veni asincron */
  scene(draft: Draft): ChatScene | Promise<ChatScene>;
  /** PR-1: o eroare a serverului de calcul (piscina ocupata, timp depasit) nu e un refuz al ciornei: iese din aplicare */
  isUnavailable?(e: unknown): boolean;
  /** materialele firmei: id → grupa catalogului */
  materials: ReadonlyMap<string, string>;
  /** tipurile de corp pe care AI-ul le poate adauga */
  typeIds: ReadonlySet<string>;
  /** camera deschisa in 3D (pentru ADAUGA fara camera) */
  activeRoomId?: string | null;
  /** regulile de constructie ale firmei (docs/23 §11): cu ele porneste corpul nou si usile urmeaza latimea; fara ele, implicitele tipului */
  own?: ConstructionRules | null;
}
export type ChatApplyResult =
  | { ok: true; draft: Draft; applied: Chat3dAppliedOp[]; changed: boolean }
  | { ok: false; index: number; op: Chat3dOp['op']; reason: Chat3dRefusal; cabinetId: string | null };

class Refuse extends Error {
  constructor(readonly reason: Chat3dRefusal, readonly cabinetId: string | null = null) {
    super(reason);
  }
}

const rec = (v: unknown): AnyRec => (v && typeof v === 'object' && !Array.isArray(v) ? (v as AnyRec) : {});
const MATERIAL_FIELD = { CORP: 'palId', FRONT: 'palFrontId', BLAT: 'blatId' } as const;
const MATERIAL_GROUPS: Record<'CORP' | 'FRONT' | 'BLAT', readonly string[]> = { CORP: ['SHEET'], FRONT: ['SHEET', 'MDF_FINISHED'], BLAT: ['WORKTOP'] };
/** toleranta pozitiei cerute (magnetul planificatorului poate lipi muchia de un vecin aflat la cel mult atat) */
const POSITION_TOLERANCE_MM = planner3d.PLANNER_SNAP_MM;

/** numele afisat in chat: cel scris de firma (mascat) sau tipul */
export function cabinetLabel(c: AnyRec | undefined): string {
  if (!c) return '';
  const nume = typeof c.nume === 'string' ? maskFreeText(c.nume).trim().slice(0, 80) : '';
  return nume || String(draftEdit.typeDef(String(c.tip ?? '')).nume ?? c.tip ?? '');
}

/* ------------------------------ geometria: perete, stanga / dreapta ------------------------------ */
/** directia „dreapta” privind peretele, pe axa lui (+1 = spre coordonata mai mare) */
export function rightSign(w: planner3d.PlannerWall): 1 | -1 {
  const { nx, nz } = planner3d.normalOf(w.rot);
  const comp = w.axis === 'x' ? nz : -nx;
  return comp >= 0 ? 1 : -1;
}
const wallSpan = (w: planner3d.PlannerWall): [number, number] => (w.axis === 'x' ? [Math.min(w.x0, w.x1), Math.max(w.x0, w.x1)] : [Math.min(w.z0, w.z1), Math.max(w.z0, w.z1)]);
const along = (b: planner3d.Box, axis: 'x' | 'z'): [number, number] => (axis === 'x' ? [b.minX, b.maxX] : [b.minZ, b.maxZ]);
const wallLine = (w: planner3d.PlannerWall) => (w.axis === 'x' ? w.z0 : w.x0);

/** punctul (mijlocul dorit al corpului) pe peretele `w`, la `center` de-a lungul lui, in fata peretelui */
function pointOn(w: planner3d.PlannerWall, center: number, depth: number): { x: number; z: number } {
  const { nx, nz } = planner3d.normalOf(w.rot);
  const off = wallLine(w) + (w.axis === 'x' ? nz : nx) * (depth / 2);
  return w.axis === 'x' ? { x: center, z: off } : { x: off, z: center };
}

interface Target {
  wall: planner3d.PlannerWall;
  /** mijlocul dorit de-a lungul peretelui */
  center: number;
  /** cum se cauta locul: 'key' = pe peretele de acum, fara magnet si fara sarit; 'drag' = ca tragerea */
  mode: 'key' | 'drag';
  /** doar peretele cerut: orice loc liber pe el e bun (fara toleranta fata de `center`) */
  anywhere?: boolean;
}

/** tinta unei mutari (MUTA / pozitia la ADAUGA): null = operatia nu cere un loc anume */
function targetOf(pr: planner3d.PlannerRoom, it: planner3d.PlannerItem, op: Chat3dOp): Target | null {
  const width = it.local.maxX - it.local.minX;
  const own = planner3d.wallOfItem(pr, it);
  if (op.langaCorpId) {
    const ref = pr.items.find((i) => i.cabinetId === op.langaCorpId && i.copy === 0);
    if (!ref) throw new Refuse('CABINET_NOT_FOUND', op.langaCorpId);
    const w = planner3d.wallOfItem(pr, ref);
    if (!w) throw new Refuse('NOT_MOVABLE', op.langaCorpId);
    const s = rightSign(w);
    const [a, b] = along(ref.box, w.axis);
    // DREAPTA: corpul incepe la fata dreapta a vecinului (privind peretele); STANGA: se termina la fata lui stanga
    const right = op.latura !== 'STANGA';
    const center = right ? (s > 0 ? b + width / 2 : a - width / 2) : (s > 0 ? a - width / 2 : b + width / 2);
    return { wall: w, center, mode: 'drag' };
  }
  if (op.distantaDeLaStangaMm >= 0) {
    const w = op.pereteId ? pr.walls.find((x) => x.id === op.pereteId) : own;
    if (!w) throw new Refuse(op.pereteId ? 'WALL_NOT_FOUND' : 'NOT_MOVABLE', it.cabinetId);
    const [lo, hi] = wallSpan(w);
    const d = op.distantaDeLaStangaMm;
    const center = rightSign(w) > 0 ? lo + d + width / 2 : hi - d - width / 2;
    return { wall: w, center, mode: 'drag' };
  }
  if (op.deplasareMm !== 0) {
    if (!own) throw new Refuse('NOT_MOVABLE', it.cabinetId);
    const [a, b] = along(it.box, own.axis);
    return { wall: own, center: (a + b) / 2 + rightSign(own) * op.deplasareMm, mode: 'key' };
  }
  if (op.pereteId) {
    // doar peretele: primul loc liber pe el (ca tragerea), de la capatul stang
    const w = pr.walls.find((x) => x.id === op.pereteId);
    if (!w) throw new Refuse('WALL_NOT_FOUND', it.cabinetId);
    const [lo, hi] = wallSpan(w);
    return { wall: w, center: rightSign(w) > 0 ? lo + width / 2 : hi - width / 2, mode: 'drag', anywhere: true };
  }
  return null;
}

/** locul pentru tinta: acelasi perete si (cu magnetul) aproape de pozitia ceruta; altfel refuz */
function resolveTarget(pr: planner3d.PlannerRoom, it: planner3d.PlannerItem, t: Target): ScenePlacement {
  if (!it.movable) throw new Refuse('NOT_MOVABLE', it.cabinetId);
  const depth = it.local.maxZ - it.local.minZ;
  const res = planner3d.resolveMove(pr, it.key, pointOn(t.wall, t.center, depth), t.mode);
  if (!res) throw new Refuse('NO_ROOM_ON_WALL', it.cabinetId);
  if (res.wallId !== t.wall.id) throw new Refuse(it.corner ? 'NOT_MOVABLE' : 'NO_ROOM_ON_WALL', it.cabinetId);
  const box = planner3d.placeBox(it.local, res.placement);
  const [a, b] = along(box, t.wall.axis);
  const tol = t.mode === 'key' ? 1 : POSITION_TOLERANCE_MM;
  // locul gasit e departe de cel cerut: un vecin il ocupa (tragerea ar sari peste el, mutarea fina s-ar opri lipita)
  if (!t.anywhere && Math.abs((a + b) / 2 - t.center) > tol) throw new Refuse('OVERLAP', it.cabinetId);
  return res.placement;
}

/** doar peretele cerut: primul loc liber in lungimea lui, de la capatul stang (privind peretele) */
function freeSpot(pr: planner3d.PlannerRoom, it: planner3d.PlannerItem, w: planner3d.PlannerWall): ScenePlacement {
  if (!it.movable) throw new Refuse('NOT_MOVABLE', it.cabinetId);
  if (it.corner && planner3d.wallOfItem(pr, it)?.id !== w.id) throw new Refuse('NOT_MOVABLE', it.cabinetId);
  const p = planner3d.freeSpotOnWall(pr, it.key, w.id, rightSign(w) > 0 ? 'lo' : 'hi');
  if (!p) throw new Refuse('NO_ROOM_ON_WALL', it.cabinetId);
  return p;
}

/* ------------------------------ starea camerei ------------------------------ */
async function stateFor(deps: ChatApplyDeps, draft: Draft, roomId: string | undefined): Promise<{ st: planner3d.PlannerState | null; scene: ChatScene }> {
  let scene: ChatScene;
  try {
    scene = await deps.scene(draft);
  } catch (e) {
    if (deps.isUnavailable?.(e)) throw e;
    throw new Refuse('PRICING_FAILED');
  }
  const st = roomId ? planner3d.plannerState(scene, draft, roomId) : null;
  return { st, scene };
}

const roomPlanned = (draft: Draft, roomId: string) => draft.corpuri.some((c) => c.cameraId === roomId && Array.isArray(c.amplasare) && c.amplasare.length > 0);

/** dupa o schimbare de geometrie (stergere, redimensionare) intr-o camera planificata: laturile si perechile refacute */
async function resettle(deps: ChatApplyDeps, before: planner3d.PlannerState, draft: Draft, roomId: string, changed: ReadonlySet<string>): Promise<Draft> {
  if (!roomPlanned(draft, roomId)) return draft;
  const { st } = await stateFor(deps, draft, roomId);
  if (!st) return draft;
  // o bucata schimbata care se suprapune acum (si nu se suprapunea inainte) → refuz
  const was = planner3d.overlappingKeys(before.pr);
  for (const k of planner3d.overlappingKeys(st.pr)) {
    const [id] = planner3d.splitKey(k);
    if (changed.has(id) && !was.has(k)) throw new Refuse('OVERLAP', id);
  }
  const prev: planner3d.PlannerRoom = { ...before.pr, items: before.pr.items.filter((i) => !before.settled.has(i.key)) };
  const added = new Set([...st.settled.keys()].map((k) => planner3d.splitKey(k)[0]));
  return planner3d.applyPlannerChange(draft, prev, st.pr, { moves: st.settled, added }, st.room) as Draft;
}

/* ------------------------------ operatiile ------------------------------ */
function findCabinet(draft: Draft, id: string): Cabinet {
  const c = draft.corpuri.find((x) => x.id === id) as Cabinet | undefined;
  if (!c) throw new Refuse('CABINET_NOT_FOUND', id || null);
  return c;
}

async function moveOp(deps: ChatApplyDeps, draft: Draft, op: Chat3dOp): Promise<Draft> {
  const c = findCabinet(draft, op.corpId);
  const roomId = c.cameraId;
  const { st } = await stateFor(deps, draft, roomId);
  const key = planner3d.itemKey(c.id, op.bucata);
  const it = st?.pr.items.find((i) => i.key === key);
  if (!st || !it) throw new Refuse('NOT_MOVABLE', c.id);
  const t = targetOf(st.pr, it, op);
  if (!t) throw new Refuse('NOTHING_TO_CHANGE', c.id);
  const placement = t.anywhere ? freeSpot(st.pr, it, t.wall) : resolveTarget(st.pr, it, t);
  const next = planner3d.commitMove(draft, st, key, placement) as Draft | null;
  if (!next) throw new Refuse('OVERLAP', c.id);
  return next;
}

function dims(op: Chat3dOp): Partial<Pick<Cabinet, 'latime' | 'inaltime' | 'adancime'>> {
  const out: Partial<Pick<Cabinet, 'latime' | 'inaltime' | 'adancime'>> = {};
  if (op.latimeMm) out.latime = op.latimeMm;
  if (op.inaltimeMm) out.inaltime = op.inaltimeMm;
  if (op.adancimeMm) out.adancime = op.adancimeMm;
  return out;
}

async function addOp(deps: ChatApplyDeps, draft: Draft, op: Chat3dOp): Promise<{ draft: Draft; id: string }> {
  if (!op.tip || !deps.typeIds.has(op.tip) || !draftEdit.isKnownType(op.tip)) throw new Refuse('UNKNOWN_TYPE');
  const roomId = op.cameraId || deps.activeRoomId || draft.camere[0]?.id;
  const room = roomId ? draft.camere.find((r) => r.id === roomId) : undefined;
  if (roomId && !room && op.cameraId) throw new Refuse('ROOM_NOT_FOUND');
  if (room && !draftEdit.roomAccepts(room, op.tip)) throw new Refuse('ROOM_REJECTS_TYPE');
  if (draft.corpuri.length >= draftEdit.EDIT_MAX_DRAFT_CABINETS) throw new Refuse('DRAFT_LIMIT');
  const added = draftEdit.addCabinet(draft, op.tip, room?.id, deps.own);
  if (!added.id) throw new Refuse('DRAFT_LIMIT');
  const id = added.id;
  const nume = maskFreeText(op.nume).trim().slice(0, 120);
  let next = draftEdit.updateCabinet(added.draft, id, { ...dims(op), ...(nume ? { nume } : {}) }, deps.own) as Draft;
  const cab = findCabinet(next, id);
  const rid = cab.cameraId;
  if (!rid) return { draft: next, id };
  // pe perete, ca adaugarea din 3D (commitAdd): intr-un loc liber; apoi, daca s-a cerut un loc anume, mutarea acolo
  // ca in planificator (`add`): scena de dinainte (fara corpul nou), starea pe ciorna cu corpul nou
  const { scene } = await stateFor(deps, draft, undefined);
  const st = planner3d.plannerState(scene, next, rid);
  if (!st) return { draft: next, id };
  const placed = planner3d.commitAdd(next, st, id, op.langaCorpId ? planner3d.itemKey(op.langaCorpId, 0) : null) as Draft | null;
  if (!placed) throw new Refuse('NO_ROOM_ON_WALL', id);
  next = placed;
  if (op.langaCorpId || op.distantaDeLaStangaMm >= 0 || op.pereteId) {
    next = await moveOp(deps, next, { ...op, op: 'MUTA', corpId: id, bucata: 0, deplasareMm: 0 });
  }
  return { draft: next, id };
}

async function removeOp(deps: ChatApplyDeps, draft: Draft, op: Chat3dOp): Promise<Draft> {
  const c = findCabinet(draft, op.corpId);
  const roomId = c.cameraId;
  const before = roomId && roomPlanned(draft, roomId) ? (await stateFor(deps, draft, roomId)).st : null;
  const next = draftEdit.removeCabinets(draft, new Set([c.id])) as Draft;
  if (!before || !roomId || !next.camere.some((r) => r.id === roomId)) return next;
  return resettle(deps, before, next, roomId, new Set());
}

async function resizeOp(deps: ChatApplyDeps, draft: Draft, op: Chat3dOp): Promise<Draft> {
  const c = findCabinet(draft, op.corpId);
  const patch = dims(op);
  if (!Object.keys(patch).length) throw new Refuse('BAD_DIMENSIONS', c.id);
  if (Object.entries(patch).every(([k, v]) => (c as AnyRec)[k] === v)) throw new Refuse('NOTHING_TO_CHANGE', c.id);
  const roomId = c.cameraId;
  const before = roomId && roomPlanned(draft, roomId) ? (await stateFor(deps, draft, roomId)).st : null;
  let next = draftEdit.updateCabinet(draft, c.id, patch, deps.own) as Draft;
  if (!before || !roomId) return next;
  next = await keepBackAndLeft(deps, before, next, c.id, roomId);
  return resettle(deps, before, next, roomId, new Set([c.id]));
}

/** dupa o redimensionare intr-o camera planificata: spatele ramane pe perete si fata stanga (privind peretele) pe loc —
   amplasarea e mijlocul corpului, deci altfel spatele ar intra in perete / s-ar desprinde de el, iar o ingustare ar
   deschide doua goluri (doua umpleri) in loc de unul */
async function keepBackAndLeft(deps: ChatApplyDeps, before: planner3d.PlannerState, draft: Draft, id: string, roomId: string): Promise<Draft> {
  const { st } = await stateFor(deps, draft, roomId);
  const cab = draft.corpuri.find((x) => x.id === id) as AnyRec | undefined;
  if (!st || !cab || !Array.isArray(cab.amplasare)) return draft;
  const amplasare = [...(cab.amplasare as ScenePlacement[])];
  const moves = new Map<string, ScenePlacement>();
  for (const old of before.pr.items) {
    if (old.cabinetId !== id || old.corner || !amplasare[old.copy]) continue;
    const w = planner3d.wallOfItem(before.pr, old);
    const now = st.pr.items.find((i) => i.key === old.key);
    if (!w || !now) continue;
    const back = (b: planner3d.Box) => (w.axis === 'x' ? (w.rot === 0 ? b.minZ : b.maxZ) : (w.rot === 90 ? b.minX : b.maxX));
    const left = (b: planner3d.Box) => { const [a, z] = along(b, w.axis); return rightSign(w) > 0 ? a : z; };
    const dBack = back(old.box) - back(now.box);
    const dAlong = left(old.box) - left(now.box);
    if (Math.abs(dBack) < 0.5 && Math.abs(dAlong) < 0.5) continue;
    const p = amplasare[old.copy];
    const to = w.axis === 'x' ? { ...p, x: p.x + dAlong, z: p.z + dBack } : { ...p, x: p.x + dBack, z: p.z + dAlong };
    moves.set(old.key, to);
    // piesele prinse (frontul frigiderului in coloana) raman la fel fata de fata stanga si de fata din fata a corpului
    const front = (b: planner3d.Box) => (w.axis === 'x' ? (w.rot === 0 ? b.maxZ : b.minZ) : (w.rot === 90 ? b.maxX : b.minX));
    const dFront = front(now.box) + dBack - front(old.box);
    for (const a of before.pr.items) {
      if (a.host !== old.key) continue;
      const q = a.placement;
      moves.set(a.key, w.axis === 'x' ? { ...q, z: q.z + dFront } : { ...q, x: q.x + dFront });
    }
  }
  if (!moves.size) return draft;
  return {
    ...draft,
    corpuri: draft.corpuri.map((x) => {
      const own = [...moves].filter(([k]) => planner3d.splitKey(k)[0] === x.id);
      if (!own.length || !Array.isArray(x.amplasare)) return x;
      const list = [...(x.amplasare as ScenePlacement[])];
      for (const [k, q] of own) {
        const copy = Number(planner3d.splitKey(k)[1]);
        if (list[copy]) list[copy] = { x: q.x, y: q.y, z: q.z, rot: q.rot, ...(q.mirror ? { mirror: true } : {}) };
      }
      return { ...x, amplasare: list };
    }),
  } as Draft;
}

function materialOp(deps: ChatApplyDeps, draft: Draft, op: Chat3dOp): Draft {
  if (!op.rol) throw new Refuse('MATERIAL_WRONG_GROUP', op.corpId || null);
  if (op.materialId) {
    const group = deps.materials.get(op.materialId);
    if (!group) throw new Refuse('MATERIAL_NOT_FOUND', op.corpId || null);
    if (!MATERIAL_GROUPS[op.rol].includes(group)) throw new Refuse('MATERIAL_WRONG_GROUP', op.corpId || null);
  }
  const field = MATERIAL_FIELD[op.rol];
  if (!op.corpId) {
    // materialul proiectului (implicitul corpurilor fara material propriu)
    if (!op.materialId && op.rol !== 'BLAT') throw new Refuse('MATERIAL_NOT_FOUND');
    const materiale = { ...(draft.materiale ?? {}) } as Record<string, string | undefined>;
    if (op.materialId) materiale[field] = op.materialId;
    else delete materiale[field];
    if (materiale[field] === draft.materiale?.[field]) throw new Refuse('NOTHING_TO_CHANGE');
    return { ...draft, materiale };
  }
  const c = findCabinet(draft, op.corpId);
  if ((c as AnyRec)[field] === (op.materialId || undefined)) throw new Refuse('NOTHING_TO_CHANGE', c.id);
  // „Front” pe corp sterge suprascrierile pe front / compartiment (aceeasi regula ca in panou: applyPatch)
  return draftEdit.updateCabinet(draft, c.id, { [field]: op.materialId }) as Draft;
}

function zonesOp(deps: ChatApplyDeps, draft: Draft, op: Chat3dOp): Draft {
  const c = findCabinet(draft, op.corpId);
  if ((draftEdit.typeDef(c.tip).forma || 'standard') !== 'standard') throw new Refuse('ZONES_NOT_ALLOWED', c.id);
  if (!op.coloane.length) {
    if (!c.zones) throw new Refuse('NOTHING_TO_CHANGE', c.id);
    return draftEdit.updateCabinet(draft, c.id, draftEdit.disableZonesPatch(c, deps.own)) as Draft;
  }
  const zones = {
    columns: op.coloane.map((col) => ({
      ...(col.latimeMm ? { widthMm: col.latimeMm } : {}),
      cells: col.compartimente.map((z) => ({
        type: z.fel,
        ...(z.umplere ? { fill: z.umplere } : {}),
        ...(z.fel === 'DRAWERS' || z.umplere ? { count: z.numar } : {}),
        ...(z.inaltimeMm ? { heightMm: z.inaltimeMm } : {}),
        ...(z.fel === 'DOOR' && (z.foi === 1 || z.foi === 2) ? { doorLeaves: z.foi } : {}),
      })),
    })),
  };
  const parsed = cabinetZonesSchema.safeParse(zones);
  if (!parsed.success) throw new Refuse('ZONES_INVALID', c.id);
  return draftEdit.updateCabinet(draft, c.id, draftEdit.enableZonesPatch(c, parsed.data as draftEdit.EditZones)) as Draft;
}

/**
 * Aplica operatiile in ordine. Prima operatie care nu se poate aplica opreste tot: rezultatul spune care si de ce, iar
 * ciorna primita nu se schimba. `validate` = schema ciornei (aceeasi ca la salvare); `price` = calculul final.
 */
export async function applyChat3dOps(draft: Draft, ops: readonly Chat3dOp[], deps: ChatApplyDeps, validate: (d: Draft) => Draft): Promise<ChatApplyResult> {
  let cur = draft;
  const applied: Chat3dAppliedOp[] = [];
  for (let i = 0; i < ops.length; i++) {
    const op = ops[i];
    try {
      let cabinetId: string | null = op.corpId || null;
      let removedLabel = '';
      switch (op.op) {
        case 'MUTA':
          cur = await moveOp(deps, cur, op);
          break;
        case 'ADAUGA': {
          const r = await addOp(deps, cur, op);
          cur = r.draft;
          cabinetId = r.id;
          break;
        }
        case 'STERGE':
          removedLabel = cabinetLabel(findCabinet(cur, op.corpId) as AnyRec);
          cur = await removeOp(deps, cur, op);
          break;
        case 'REDIMENSIONEAZA':
          cur = await resizeOp(deps, cur, op);
          break;
        case 'MATERIAL':
          cur = materialOp(deps, cur, op);
          break;
        case 'ZONE':
          cur = zonesOp(deps, cur, op);
          break;
      }
      try {
        cur = validate(cur);
      } catch {
        throw new Refuse('DRAFT_INVALID', cabinetId);
      }
      const label = removedLabel || (cabinetId ? cabinetLabel(rec(cur.corpuri.find((c) => c.id === cabinetId))) : '');
      applied.push({ op: op.op, cabinetId, label });
    } catch (e) {
      if (e instanceof Refuse) return { ok: false, index: i, op: op.op, reason: e.reason, cabinetId: e.cabinetId ?? (op.corpId || null) };
      throw e;
    }
  }
  if (!ops.length) return { ok: true, draft, applied, changed: false };
  // calculul final: o ciorna pe care motorul o refuza nu ajunge la firma
  try {
    await deps.scene(cur);
  } catch (e) {
    if (deps.isUnavailable?.(e)) throw e;
    return { ok: false, index: ops.length - 1, op: ops[ops.length - 1].op, reason: 'PRICING_FAILED', cabinetId: null };
  }
  return { ok: true, draft: cur, applied, changed: true };
}
