import { panelLook, production, SCENE_NEUTRAL_COLORS, toRoom, type ScenePlacement, type SceneRoom, type SceneVisuals } from '@marketplace/pricing';
import { GLOSS_ROUGHNESS } from '@/components/configurator/piece3d/showroom-gloss';
import { boardLook } from './materials';
import { explodeOffset, explodeStep } from './pose';
import {
  axisDir, axisIndex, BASE, BASE_LOOK, boardBox, crossDir, frontMoves, joinBoxes, markJoints, neutralBase, noGaps, WORKTOP_LIFT,
  type AxisDir, type RoomBoard, type RoomCabinet, type RoomFitting, type RoomLook, type RoomModel, type Vec3,
} from './room-boards';
import { buildViewerModel, isFront, type ViewerModel } from './viewer-model';

/* Productie — camera intreaga din placile adevarate: fiecare corp al modelului, asezat unde sta in oferta (`SceneRoom` da doar
   locurile si ce nu e in productie: blatul, electrocasnicele). Corpul oglindit (coltul de la capatul stang) isi schimba doar
   semnul pe latime: o cutie e simetrica, deci placile raman drepte, niciodata intoarse pe dos. */

const place = (p: ScenePlacement, v: Vec3): Vec3 => toRoom(p, v[0], v[1], v[2]);
/* aceeasi rotire si oglindire, fara deplasare: pentru directii */
const still = (p: ScenePlacement): ScenePlacement => ({ ...p, x: 0, y: 0, z: 0 });
const turns = new Map<string, Record<AxisDir, AxisDir>>();
/** directiile corpului, vazute in camera (sunt doar opt asezari posibile, deci se tin minte) */
export function turnsOf(p: ScenePlacement): Record<AxisDir, AxisDir> {
  const key = `${p.rot}|${p.mirror ? 1 : 0}`, ready = turns.get(key);
  if (ready) return ready;
  const made = Object.fromEntries((['+X', '-X', '+Y', '-Y', '+Z', '-Z'] as const).map((d) => { const v = place(still(p), production.axisVector(d)), i = v.findIndex((x) => Math.abs(x) > 0.5); return [d, axisDir(i, v[i])]; })) as Record<AxisDir, AxisDir>;
  turns.set(key, made);
  return made;
}
const lookKey = (l: RoomLook) => `${l.color}|${l.roughness}|${l.grain ? 1 : 0}|${l.glass ? 1 : 0}|${l.metal ? 1 : 0}|${l.mirror ? 1 : 0}`;

/* laturile mari ale unei cutii: intai cea lunga */
const longFirst = (n: 0 | 1 | 2, size: Vec3): [number, number] => { const [i, j] = [0, 1, 2].filter((k) => k !== n); return size[i] >= size[j] ? [i, j] : [j, i]; };

/* un corp in reperul lui: se calculeaza o data, oricate exemplare sunt in camera */
type LocalBoard = Omit<RoomBoard, 'cabinet' | 'gap' | 'seam' | 'lift' | 'copy'> & { instance: number };
type LocalFitting = Omit<RoomFitting, 'cabinet'>;
interface Local { viewer: ViewerModel; boards: LocalBoard[]; fittings: LocalFitting[] }
function localOf(viewer: ViewerModel, visuals: SceneVisuals, look: (l: RoomLook) => string): Local {
  const order = new Map(viewer.parts.map((part, k) => [part.id, k + 2])), carcass = viewer.boards.filter((b) => !isFront(b.part.kind)), shell = joinBoxes(carcass.map((b) => b.box));
  const middle = (box: { min: Vec3; max: Vec3 }): Vec3 => [(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2, (box.min[2] + box.max[2]) / 2], core = middle(shell);
  const boards = viewer.boards.map((b): LocalBoard => {
    const { color, roughness, grain, glass } = boardLook(b.part, visuals), at = middle(b.box as { min: Vec3; max: Vec3 }), n = axisIndex(b.frame.n);
    /* incotro priveste frontul: de la mijlocul corpului spre el (la colt, usa bratului se uita in lateral) */
    const front = !isFront(b.part.kind) ? null : axisDir(n, n === 2 && !carcass.length ? 1 : at[n] - core[n]);
    return { look: look({ color, roughness, grain, glass, metal: false }), size: [b.part.length, b.part.width, b.part.thickness], at, u: b.frame.u, v: b.frame.v, n: b.frame.n, front, away: explodeOffset(explodeStep(b, viewer), 1), order: order.get(b.part.id) ?? 2, instance: b.instance, partId: b.part.id };
  });
  const fittings = viewer.hardware.flatMap(({ item, board }): LocalFitting[] => {
    if (item.kind !== 'HANDLE' && item.kind !== 'LEG') return [];
    const z = item.dir, on = board >= 0 ? viewer.boards[board] : null, out = item.kind === 'HANDLE' && on ? production.faceNormal(on.frame, 'B') : '+Z', x: AxisDir = out[1] !== z[1] ? out : z[1] === 'Y' ? '+X' : '+Y';
    return [{ kind: item.kind === 'LEG' ? 'LEG' : !item.size || item.variant === 'KNOB' ? 'KNOB' : 'HANDLE', size: item.size ?? 0, at: item.position, x, y: crossDir(z, x), z, board: board >= 0 ? board : null }];
  });
  return { viewer, boards, fittings };
}

/** `room` = camera din `buildScene` (ciorna sau versiunea inghetata): `item.cabinetId` este `ProductionCabinet.id`, `item.copy` al catelea exemplar */
export function fromProduction(model: production.ProductionModel, room: SceneRoom, visuals: SceneVisuals = {}): RoomModel {
  const looks: Record<string, RoomLook> = { [BASE_LOOK]: BASE }, cabinets: RoomCabinet[] = [], boards: RoomBoard[] = [], context: RoomBoard[] = [], fittings: RoomFitting[] = [];
  const add = (l: RoomLook): string => { const key = lookKey(l); looks[key] ??= l; return key; };
  const locals = new Map<string, Local | null>(), index = new Map<number, number>(), built: { viewer: ViewerModel; first: number }[] = [];
  room.items.forEach((item, i) => {
    let local = locals.get(item.cabinetId);
    if (local === undefined) {
      const viewer = buildViewerModel(model, item.cabinetId);
      locals.set(item.cabinetId, (local = viewer?.boards.length ? localOf(viewer, visuals, add) : null));
    }
    if (!local) return;
    const { cabinet: c } = local.viewer, p = item.placement, own = cabinets.length, first = boards.length, turn = turnsOf(p), way = still(p);
    index.set(i, own);
    built.push({ viewer: local.viewer, first });
    for (const { instance, ...b } of local.boards) {
      /* dupa oglindire u, v, n ar fi un reper intors: latimea isi schimba sensul, cutia ramane aceeasi */
      const u = turn[b.u], v = crossDir(u, turn[b.v]) === turn[b.n] ? turn[b.v] : production.opposite(turn[b.v]);
      boards.push({ ...b, cabinet: own, at: place(p, b.at), u, v, n: crossDir(u, v), front: b.front && turn[b.front], away: place(way, b.away), gap: noGaps(), seam: noGaps(), lift: 0, copy: instance + item.copy * 7 });
    }
    for (const f of local.fittings) { const x = turn[f.x], z = turn[f.z]; fittings.push({ ...f, cabinet: own, at: place(p, f.at), x, y: crossDir(z, x), z, board: f.board === null ? null : first + f.board }); }
    const hand = c.shape === 'colt' && p.mirror === true;
    cabinets.push({
      id: c.id, copy: item.copy, no: c.no, name: c.name, placement: p, box: joinBoxes(boards.slice(first).map(boardBox)), facing: turn['+Z'], size: [c.W, c.H, c.D],
      flags: [...(item.approximate || room.approximate ? ['APPROXIMATE' as const] : []), ...(hand ? ['CORNER_HAND' as const] : [])],
    });
  });
  /* frontul fara corp (masina de vase, frigider) vine in rand cu vecinii lui; soclul il primeste doar daca il are si vecinul (vezi mai jos) */
  const own = (k: number) => boards.slice(built[k].first, built[k + 1]?.first);
  frontMoves(cabinets.map((_, k) => {
    const list = own(k), shell = list.filter((b) => !b.front).map(boardBox), bottoms = list.filter((_, i) => built[k].viewer.boards[i].part.kind === 'BOTTOM').map((b) => boardBox(b).min[1]);
    return { shell: shell.length ? joinBoxes(shell) : null, base: bottoms.length ? Math.min(...bottoms) : null, fronts: list.filter((b) => b.front).map((b) => ({ box: boardBox(b), n: axisIndex(b.n) })) };
  })).forEach((to, k) => {
    if (!to) return;
    const { move } = to, c = cabinets[k], add3 = (v: Vec3): Vec3 => [v[0] + move[0], v[1] + move[1], v[2] + move[2]];
    for (const b of own(k)) b.at = add3(b.at);
    for (const f of fittings) if (f.cabinet === k) f.at = add3(f.at);
    c.box = { min: add3(c.box.min), max: add3(c.box.max) };
    if (c.placement) c.placement = { ...c.placement, x: c.placement.x + move[0], y: c.placement.y + move[1], z: c.placement.z + move[2] };
  });
  /* picioarele se vad; fara ele si fara plinta corpul ar pluti, deci primeste soclul neutru */
  built.forEach(({ viewer: { cabinet: c, boards: parts, hardware } }, k) => {
    if (c.suspended || hardware.some((h) => h.item.kind === 'LEG') || parts.some((b) => b.part.kind === 'PLINTH')) return;
    const list = own(k);
    context.push(...neutralBase(k, list.filter((_, i) => parts[i].part.kind === 'BOTTOM').map(boardBox), list.filter((b) => b.front).map((b) => ({ box: boardBox(b), n: axisIndex(b.n) }))));
  });
  /* ce nu e in productie ramane decor: blatul (urca la desfacere), picioarele mesei si sticla oglinzii (cumparate, deci numai in
     desen) si randurile fara model, intr-o culoare neutra, ca sa nu para de facut */
  room.panels.forEach((q, k) => {
    const cabinet = index.get(q.item), worktop = q.role === 'WORKTOP' || q.mat === 'blat', drawn = cabinet !== undefined && (q.role === 'LEG' || q.role === 'MIRROR');
    if (cabinet !== undefined && !worktop && !drawn) return;
    const l = panelLook(q, visuals), size: Vec3 = [q.w, q.h, q.d], n = size[1] <= size[0] && size[1] <= size[2] ? 1 : size[0] <= size[2] ? 0 : 2, [long, wide] = longFirst(n, size), u = axisDir(long, 1), v = axisDir(wide, 1);
    context.push({
      /* un rand fara corp in productie are numarul lui, negativ: camera il muta intreg la desfacere */
      cabinet: cabinet ?? -1 - q.item, look: add({ color: worktop || drawn ? l.color : SCENE_NEUTRAL_COLORS.PRODUCT, roughness: l.mirrorGlass ? GLOSS_ROUGHNESS.GLOSS : 0.6, grain: (worktop || drawn) && l.grain, glass: drawn && l.kind === 'GLASS' && !l.mirrorGlass, metal: false, mirror: !!l.mirrorGlass }),
      size: [size[long], size[wide], size[n]], at: [q.x, q.y, q.z], u, v, n: crossDir(u, v), front: null, gap: noGaps(), seam: noGaps(), away: [0, 0, 0], lift: worktop ? WORKTOP_LIFT : 0, order: k + 1, copy: 0,
    });
  });
  markJoints(boards);
  return { cabinets, boards, context, fittings, looks, walls: room.walls, bounds: room.bounds };
}
