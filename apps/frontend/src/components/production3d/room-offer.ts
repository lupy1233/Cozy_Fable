import type { SceneViewMaterial, SceneViewRoom } from '@marketplace/pricing';
import {
  axisDir, axisIndex, BASE, BASE_LOOK, boxAt, crossDir, frontMoves, joinBoxes, markJoints, neutralBase, noGaps, WORKTOP_LIFT,
  type AxisDir, type Box, type FrontMove, type RoomBoard, type RoomCabinet, type RoomLook, type RoomModel, type Vec3,
} from './room-boards';

/* Camera ofertei, din vederea compacta `SceneView` pe care o primeste si clientul: placi, culori, numere si nume, fara piese,
   gauri, manere sau picioare. Marimile sunt cele din oferta si nu se schimba niciodata aici; asezarea se corecteaza doar unde
   se vede ca e gresita (`settleRoom`): corpul de colt si fronturile de electrocasnice. */

type Panel = SceneViewRoom['panels'][number];
type Kind = SceneViewMaterial['kind'];
const at = (p: Panel): Vec3 => [p.b[0], p.b[1], p.b[2]];
const sizeOf = (p: Panel): Vec3 => [p.b[3], p.b[4], p.b[5]];
const boxOf = (p: Panel): Box => boxAt(at(p), sizeOf(p));
/* axa grosimii: latura cea mai mica */
const thin = (p: Panel): 0 | 1 | 2 => { const [w, h, d] = sizeOf(p); return h <= w && h <= d ? 1 : w <= d ? 0 : 2; };
const kindOf = (materials: readonly SceneViewMaterial[]) => (p: Panel): Kind => materials[p.m]?.kind ?? 'PAL';
const area = (b: Box) => (b.max[0] - b.min[0]) * (b.max[2] - b.min[2]);
/* placile orizontale cele mai de jos ale corpului: fundul (la colt, cele doua brate) */
function bottomsOf(body: readonly Panel[]): Box[] {
  const flat = body.filter((p) => !p.f && thin(p) === 1), low = Math.min(...flat.map((p) => p.b[1]));
  return flat.filter((p) => p.b[1] - low < 1).map(boxOf).sort((a, b) => area(b) - area(a));
}
/* placa plintei din fata, pe axa fronturilor: cea mai apropiata de ele */
function plinthOf(body: readonly Panel[], n: number): Panel | null {
  const low = bottomsOf(body)[0]?.min[1] ?? 0, front = body.find((p) => p.f && thin(p) === n);
  const all = body.filter((p) => { const b = boxOf(p); return !p.f && thin(p) === n && b.min[1] < 5 && b.max[1] < low + 30; });
  return front ? all.sort((p, q) => Math.abs(p.b[n] - front.b[n]) - Math.abs(q.b[n] - front.b[n]))[0] ?? null : null;
}
function byItem(panels: readonly Panel[]): Map<number, Panel[]> {
  const out = new Map<number, Panel[]>();
  for (const p of panels) { const list = out.get(p.i); if (list) list.push(p); else out.set(p.i, [p]); }
  return out;
}

/* In ofertele trimise inainte de docs/23 corpul de colt vine cu amandoua usile pe aceeasi fata si cu a doua laterala lipita de
   perete. Fiecare usa isi inchide bratul ei, iar laterala inchide capatul bratului. Daca forma nu e exact aceasta, nu se atinge
   nimic. Panourile de capat si umplerile nu fac parte din corp: stau in afara lui sau in planul usilor. */
function settleCorner(body: readonly Panel[]): Map<Panel, Panel> | null {
  const fronts = body.filter((p) => p.f), floor = bottomsOf(body);
  if (floor.length !== 2 || fronts.length !== 2) return null;
  const [main, arm] = floor, touches = (i: 0 | 2) => Math.abs(arm.min[i] - main.max[i]) <= 1 || Math.abs(arm.max[i] - main.min[i]) <= 1;
  if (touches(2) === touches(0)) return null;
  /* c = axa pe care iese bratul, a = axa primului brat; `out` si `free` = sensul in care ramane loc liber */
  const c = touches(2) ? 2 : 0, a = c === 2 ? 0 : 2, out = arm.min[c] >= main.max[c] - 1 ? 1 : -1;
  const free = main.max[a] - arm.max[a] > arm.min[a] - main.min[a] ? 1 : -1, edge = (b: Box, i: 0 | 2, sign: number) => (sign > 0 ? b.max[i] : b.min[i]);
  const near = joinBoxes(floor), own = body.filter((p) => !p.f && Math.abs(p.b[c] - fronts[0].b[c]) > 10 && ([a, c] as const).every((i) => p.b[i] > near.min[i] - 20 && p.b[i] < near.max[i] + 20));
  const shell = joinBoxes(own.map(boxOf)), wall = edge(shell, a, -free), inner = { a: edge(arm, a, free), c: edge(main, c, out) };
  const uprights = own.filter((p) => p.b[4] > 200 && Math.min(p.b[3], p.b[5]) >= 10);
  const stray = uprights.find((p) => thin(p) === a && Math.abs(edge(boxOf(p), a, -free) - wall) <= 1);
  const closed = uprights.some((p) => thin(p) === c && Math.abs(edge(boxOf(p), c, out) - edge(shell, c, out)) <= 1);
  const [f, g] = fronts, offset = Math.abs(f.b[c] - inner.c), wide = (p: Panel) => p.b[a + 3];
  if (!stray || closed || thin(f) !== c || thin(g) !== c || Math.abs(f.b[c] - g.b[c]) > 1 || offset > 20) return null;
  const end = { a: edge(shell, a, free), c: edge(arm, c, out) + out * wide(stray) }, room = { a: Math.abs(end.a - inner.a), c: Math.abs(end.c - inner.c) };
  const straight = Math.abs(wide(f) - room.a) + Math.abs(wide(g) - room.c) <= Math.abs(wide(g) - room.a) + Math.abs(wide(f) - room.c), [first, turned] = straight ? [f, g] : [g, f];
  if (wide(first) > room.a + 30 || wide(turned) > room.c + 30) return null;
  const put = (p: Panel, ax: number, cx: number, flip: boolean): Panel => {
    const b: Panel['b'] = [...p.b];
    b[a] = ax; b[c] = cx;
    if (flip) { b[3] = p.b[5]; b[5] = p.b[3]; }
    return { ...p, b };
  };
  return new Map([
    [first, put(first, end.a - free * (2 + wide(first) / 2), first.b[c], false)],
    [turned, put(turned, inner.a + free * offset, end.c - out * (2 + wide(turned) / 2), true)],
    [stray, put(stray, wall + (free * stray.b[c + 3]) / 2, edge(arm, c, out) + (out * wide(stray)) / 2, true)],
  ]);
}

/** camera cu asezarea corectata; `moves` = randurile mutate cu totul (dupa indicele din `items`) */
export interface SettledRoom { room: SceneViewRoom; moves: ReadonlyMap<number, FrontMove> }
export function settleRoom(room: SceneViewRoom, materials: readonly SceneViewMaterial[]): SettledRoom {
  const kind = kindOf(materials), groups = byItem(room.panels), changed = new Map<Panel, Panel>(), moves = new Map<number, FrontMove>(), ids = [...groups.keys()];
  const bodies = ids.map((i) => groups.get(i)!.filter((p) => kind(p) !== 'WORKTOP'));
  for (const body of bodies) settleCorner(body)?.forEach((to, from) => changed.set(from, to));
  const rows = bodies.map((body) => {
    const shell = body.filter((p) => !p.f).map(boxOf);
    return { shell: shell.length ? joinBoxes(shell) : null, base: bottomsOf(body)[0]?.min[1] ?? null, fronts: body.filter((p) => p.f).map((p) => changed.get(p) ?? p).map((p) => ({ box: boxOf(p), n: thin(p) })) };
  });
  frontMoves(rows).forEach((to, k) => {
    if (!to) return;
    const { move } = to;
    moves.set(ids[k], { ...to, by: ids[to.by] });
    for (const p of groups.get(ids[k])!) changed.set(p, { ...p, b: [p.b[0] + move[0], p.b[1] + move[1], p.b[2] + move[2], p.b[3], p.b[4], p.b[5]] });
  });
  return { room: changed.size ? { ...room, panels: room.panels.map((p) => changed.get(p) ?? p) } : room, moves };
}

/* placa din cutia ei: fibra merge in lungul ei, iar la fronturi mereu de jos in sus, ca la debitare */
function boardOf(p: Panel, cabinet: number, look: string, order: number, lift: number, front: AxisDir | null): RoomBoard {
  const n = thin(p), s = sizeOf(p), [i, j] = [0, 1, 2].filter((k) => k !== n), u = p.f && n !== 1 ? 1 : s[i] >= s[j] ? i : j, v = i === u ? j : i;
  const ud = axisDir(u, 1), vd = axisDir(v, 1);
  return { cabinet, look, size: [s[u], s[v], s[n]], at: at(p), u: ud, v: vd, n: crossDir(ud, vd), front, gap: noGaps(), seam: noGaps(), away: [0, 0, 0], lift, order, copy: 0 };
}
/* fundul sta intre laterale: soclul merge pana la marginea corpului, ca intre corpurile alaturate sa nu ramana fante */
function toEdge(b: Box, hull: Box): Box {
  const min: Vec3 = [...b.min], max: Vec3 = [...b.max];
  for (const i of [0, 2]) { if (Math.abs(hull.min[i] - min[i]) <= 25) min[i] = hull.min[i]; if (Math.abs(hull.max[i] - max[i]) <= 25) max[i] = hull.max[i]; }
  return { min, max };
}
/* dinspre peretele cel mai apropiat spre camera */
function offWall(n: 0 | 2, value: number, { walls, bounds }: SceneViewRoom): AxisDir {
  const lines = walls.map((w) => (n === 0 ? [w.x0, w.x1] : [w.z0, w.z1])).filter(([a, b]) => Math.abs(a - b) <= 1).map(([a]) => a);
  const near = lines.sort((a, b) => Math.abs(a - value) - Math.abs(b - value))[0];
  return axisDir(n, near === undefined ? 1 : value - near || (bounds.min[n] + bounds.max[n]) / 2 - near);
}
/* incotro priveste un front: de la mijlocul corpului spre el; fara corp, dinspre perete */
function frontDir(p: Panel, hull: Box | null, room: SceneViewRoom): AxisDir {
  const n = thin(p);
  return n === 1 ? '+Y' : hull ? axisDir(n, p.b[n] - (hull.min[n] + hull.max[n]) / 2) : offWall(n, p.b[n], room);
}
/* incotro priveste corpul: partea celor mai multe fronturi; fara fronturi, latura lunga e in fata */
function facingOf(fronts: readonly AxisDir[], box: Box, room: SceneViewRoom): AxisDir {
  const votes = new Map<AxisDir, number>();
  for (const d of fronts) if (axisIndex(d) !== 1) votes.set(d, (votes.get(d) ?? 0) + 1);
  const n = box.max[0] - box.min[0] >= box.max[2] - box.min[2] ? 2 : 0;
  return [...votes].sort((x, y) => y[1] - x[1])[0]?.[0] ?? offWall(n, (box.min[n] + box.max[n]) / 2, room);
}

/** oferta → modelul camerei */
export function fromOffer({ room, moves }: SettledRoom, materials: readonly SceneViewMaterial[], lookOf: (m: SceneViewMaterial) => RoomLook): RoomModel {
  const looks: Record<string, RoomLook> = { [BASE_LOOK]: BASE }, kind = kindOf(materials), order = new Map(room.panels.map((p, i) => [p, i + 1]));
  materials.forEach((m, i) => { looks[String(i)] = lookOf(m); });
  const cabinets: RoomCabinet[] = [], boards: RoomBoard[] = [], context: RoomBoard[] = [];
  for (const [i, panels] of [...byItem(room.panels)].sort((x, y) => x[0] - y[0])) {
    const item = room.items[i];
    if (!item) continue;
    const cabinet = cabinets.length, body = panels.filter((p) => kind(p) !== 'WORKTOP'), shell = body.filter((p) => !p.f), faces = body.filter((p) => p.f), hull = shell.length ? joinBoxes(shell.map(boxOf)) : null, views: AxisDir[] = [];
    for (const p of panels) {
      const worktop = kind(p) === 'WORKTOP', front = p.f ? frontDir(p, hull, room) : null;
      if (front) views.push(front);
      (worktop ? context : boards).push(boardOf(p, cabinet, String(materials[p.m] ? p.m : 0), order.get(p)!, worktop ? WORKTOP_LIFT : 0, front));
    }
    const bottoms = bottomsOf(body), box = joinBoxes((body.length ? body : panels).map(boxOf)), facing = facingOf(views, box, room);
    /* marimea e cea scrisa in oferta: din placi nu se ghiceste (corpul fara fronturi, umplerea, laturile vazute). Coltul are doua
       latimi, iar frontul fara corp nu e un corp: raman fara */
    const size: Vec3 | null = hull ? item.size ?? null : null;
    cabinets.push({ id: String(i), copy: 0, no: String(item.nr), name: item.name, placement: null, box, facing, size, flags: room.approximate ? ['APPROXIMATE'] : [] });
    /* plinta din calcul tine locul soclului; corpul prins pe perete nu are nevoie de el, oricat de jos ar sta */
    const low = bottoms[0]?.min[1] ?? 0, plinth = body.some((p) => { const b = boxOf(p); return b.min[1] < 5 && b.max[1] < low + 30; });
    if (hull && bottoms.length && !plinth && !item.hung) context.push(...neutralBase(cabinet, bottoms.map((b) => toEdge(b, hull)), faces.map((p) => ({ box: boxOf(p), n: thin(p) }))));
    const to = moves.get(i), seat = to?.seat;
    if (to && seat) {
      /* plinta vecinului merge mai departe pe sub front; unde vecinul nu are plinta, soclul neutru */
      const n = thin(faces[0]), side = n === 0 ? 2 : 0, next = plinthOf(room.panels.filter((p) => p.i === to.by), n);
      if (next) {
        const b: Panel['b'] = [...next.b];
        b[side] = (seat.min[side] + seat.max[side]) / 2; b[side + 3] = seat.max[side] - seat.min[side];
        context.push(boardOf({ ...next, b }, cabinet, String(materials[next.m] ? next.m : 0), order.get(next)!, 0, null));
      } else context.push(...neutralBase(cabinet, [seat], faces.map((p) => ({ box: boxOf(p), n: thin(p) }))));
    }
  }
  markJoints(boards);
  return { cabinets, boards, context, fittings: [], looks, walls: room.walls, bounds: room.bounds };
}
