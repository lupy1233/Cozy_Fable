import type { production, SceneRoom, SceneVisuals } from '@marketplace/pricing';
import { GLASS, METALS } from '@/components/configurator/piece3d/showroom-gloss';
import { boardWoodOffset, WOOD_TILE_M } from '@/components/configurator/piece3d/showroom-wood';
import { axisIndex, axisSign, crossDir, type RoomBoard, type RoomFitting, type RoomLook, type RoomModel, type Vec3 } from '@/components/production3d/room-boards';
import { roomFittingGeometry } from '@/components/production3d/room-fittings';
import { fromProduction } from '@/components/production3d/room-production';
import { reachesFloor } from './ar-what';
import { AR_LIMITS } from './limits';
import { atOnce } from './slices';

/* „Vezi in camera ta” — mobila pentru Quick Look (iPhone, iPad), din acelasi model ca imaginea 3D din pagina (RoomModel): firma il
   are din productie (`fromProduction`), oferta clientului l-ar da din `fromOffer`. Aici ies doar numere, fara WebGL si fara three
   in rezultat: in metri, asezate pe podea, cu mijlocul in origine, cate o singura plasa pe aspect.

   Fisierul pleaca usor mai departe (Quick Look are buton de trimis), deci nu poarta nume, numere de corpuri, coduri de catalog
   sau gauri: doar forme si culori. */

const M = 0.001;

export interface ArLook { /** hex sRGB, ca in catalog */ color: string; roughness: number; metal: number; opacity: number; /** cu fibra lemnului (o imagine) */ grain: boolean }
export interface ArMesh { look: ArLook; /** x, y, z … in metri */ points: number[]; normals: number[]; /** s, t … doar unde e fibra */ uvs: number[] | null; /** cate trei varfuri, vazute din afara in sens invers acelor */ faces: number[] }
export interface ArModel {
  meshes: ArMesh[];
  /** latimea, inaltimea si adancimea cu tot cu manere, in metri; cand totul atarna pe pereti, inaltimea se masoara de la podea */
  size: Vec3;
  /** cat s-a scazut din locul din camera ca mijlocul sa ajunga in origine (metri), inainte ca mobila sa fie intoarsa spre om (front.ts) */
  shift: Vec3;
  triangles: number;
}

/** cat de amanuntit: de la cel mai frumos la cel mai usor. Camerele obisnuite incap toate in primul */
export interface ArDetail { /** ce placi au muchia rotunjita (44 de triunghiuri in loc de 12) */ round: 'ALL' | 'FRONTS' | 'NONE'; joints: boolean; fittings: 'FULL' | 'PLAIN' | 'NONE' }
export const AR_DETAILS: readonly ArDetail[] = [
  { round: 'ALL', joints: true, fittings: 'FULL' },
  { round: 'FRONTS', joints: true, fittings: 'PLAIN' },
  { round: 'NONE', joints: true, fittings: 'PLAIN' },
  { round: 'NONE', joints: false, fittings: 'NONE' },
];
export { AR_LIMITS };

/* ------------------------------ aspecte ------------------------------ */
const ROUND = 0.0012;
/* rostul dintre fronturi e in umbra: o fasie inchisa, putin mai in spate decat fata lor. Fronturile lipite (in oferta clientului
   rostul e de 0,2 mm) o au mai aproape de fata, in santul dintre cele doua muchii rotunjite; altfel linia dintre usi ar disparea */
const JOINT: ArLook = { color: '#2e2620', roughness: 1, metal: 0, opacity: 1, grain: false }, jointDepth = (half: number): number => (half < 0.0005 ? 0.0004 : 0.0015);
const BRASS: ArLook = { color: METALS.BRASS.color, roughness: METALS.BRASS.roughness, metal: 0.9, opacity: 1, grain: false };
const BLACK: ArLook = { color: '#34312f', roughness: 0.6, metal: 0, opacity: 1, grain: false };
const lookOf = (l: RoomLook): ArLook => ({ color: l.color, roughness: l.glass ? GLASS.roughness : l.roughness, metal: l.metal ? 0.75 : 0, opacity: l.glass ? 0.26 : 1, grain: l.grain && !l.glass });
const newMesh = (look: ArLook): ArMesh => ({ look, points: [], normals: [], uvs: look.grain ? [] : null, faces: [] });

/* ------------------------------ o placa ------------------------------ */
const SIGNS = [-1, 1] as const;
/* varful fetei de pe axa `a`, in coltul dat de semne: fiecare colt al cutiei are trei, cate unul pe fata */
const corner = (a: number, su: number, sv: number, sn: number) => a * 8 + (su > 0 ? 1 : 0) + (sv > 0 ? 2 : 0) + (sn > 0 ? 4 : 0);
/* 6 fete, apoi 12 muchii si 8 colturi tesite; normalele raman ale fetelor, deci muchia tesita se vede rotunda. O singura data */
const FACES: number[] = [], EDGES: number[] = [];
for (let a = 0; a < 3; a++) {
  const b = (a + 1) % 3, c = (a + 2) % 3;
  const at = (axis: number, sa: number, sb: number, sc: number) => { const s = [0, 0, 0]; s[a] = sa; s[b] = sb; s[c] = sc; return corner(axis, s[0], s[1], s[2]); };
  for (const s of SIGNS) {
    const [p, q, r, o] = [at(a, s, -1, -1), at(a, s, 1, -1), at(a, s, 1, 1), at(a, s, -1, 1)];
    FACES.push(...(s > 0 ? [p, q, r, p, r, o] : [p, r, q, p, o, r]));
    for (const t of SIGNS) {
      /* muchia dintre fata de pe a si cea de pe b, in lungul lui c */
      const [k, l, m, n] = [at(a, s, t, -1), at(b, s, t, -1), at(b, s, t, 1), at(a, s, t, 1)];
      EDGES.push(...(s * t > 0 ? [k, l, m, k, m, n] : [k, m, l, k, n, m]));
    }
  }
}
for (const su of SIGNS) for (const sv of SIGNS) for (const sn of SIGNS) {
  const [p, q, r] = [corner(0, su, sv, sn), corner(1, su, sv, sn), corner(2, su, sv, sn)];
  EDGES.push(...(su * sv * sn > 0 ? [p, q, r] : [p, r, q]));
}

type Solid = Pick<RoomBoard, 'at' | 'size' | 'u' | 'v' | 'n' | 'front' | 'order' | 'copy'>;
function addBoard(out: ArMesh, b: Solid, round: number): void {
  const axes = [b.u, b.v, b.n], to = axes.map(axisIndex), sign = axes.map(axisSign), base = out.points.length / 3;
  const half = b.size.map((x) => (x * M) / 2), [l, w, t] = half, r = Math.min(round, l / 1.5, w / 1.5, t / 1.5), [ox, oy] = boardWoodOffset(b.order, b.copy), k = b.front && b.front !== b.n ? -1 : 1;
  const p = [0, 0, 0], point = [0, 0, 0], normal = [0, 0, 0];
  for (let a = 0; a < 3; a++) for (let bits = 0; bits < 8; bits++) {
    const s = [bits & 1 ? 1 : -1, bits & 2 ? 1 : -1, bits & 4 ? 1 : -1];
    normal[0] = normal[1] = normal[2] = 0;
    for (let i = 0; i < 3; i++) { p[i] = s[i] * (i === a ? half[i] : half[i] - r); point[to[i]] = b.at[to[i]] * M + sign[i] * p[i]; }
    normal[to[a]] = sign[a] * s[a];
    out.points.push(point[0], point[1], point[2]);
    out.normals.push(normal[0], normal[1], normal[2]);
    if (!out.uvs) continue;
    /* fibra merge in lungul placii, din acelasi loc al imaginii ca pe ecran; pe muchii se continua dinspre fata care se vede */
    const deep = t - k * p[2], across = a === 1 ? (s[1] > 0 ? 2 * w + deep : -deep) : p[1] + w, along = a === 0 ? (s[0] > 0 ? 2 * l + deep : -deep) : p[0] + l;
    out.uvs.push((across + ox) / WOOD_TILE_M[0], (along + oy) / WOOD_TILE_M[1]);
  }
  for (const i of FACES) out.faces.push(base + i);
  if (r > 0) for (const i of EDGES) out.faces.push(base + i);
}

/* ------------------------------ rosturile dintre fronturi ------------------------------ */
/* jumatatea rostului pe fiecare latura (cealalta jumatate o umple vecinul), in metri; null = frontul nu are vecini */
function jointsOf(b: RoomBoard, beside: boolean): number[] | null {
  const gap = b.gap.map((g, e) => (Math.max(g, beside ? b.seam[e] : 0) * M) / 2);
  return b.front && gap.some((g) => g > 0) ? gap : null;
}
/** fasii inchise la culoare in rosturile din jurul frontului */
function addJoints(out: ArMesh, b: RoomBoard, gap: readonly number[]): void {
  const k = b.front === b.n ? 1 : -1, [l, w, t] = b.size.map((x) => (x * M) / 2), axes = [b.u, b.v, b.n], to = axes.map(axisIndex), sign = axes.map(axisSign);
  const u0 = -l - gap[0], u1 = l + gap[1], v0 = -w - gap[2], v1 = w + gap[3], under = 0.0015;
  const strip = (half: number, ua: number, ub: number, va: number, vb: number) => {
    const base = out.points.length / 3, z = k * (t - jointDepth(half));
    for (const [u, v] of [[ua, va], [ub, va], [ub, vb], [ua, vb]]) {
      const point = [0, 0, 0], normal = [0, 0, 0];
      [u, v, z].forEach((x, i) => { point[to[i]] = b.at[to[i]] * M + sign[i] * x; });
      normal[to[2]] = sign[2] * k;
      out.points.push(point[0], point[1], point[2]);
      out.normals.push(normal[0], normal[1], normal[2]);
    }
    out.faces.push(...(k > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]).map((i) => base + i));
  };
  if (gap[0] > 0) strip(gap[0], u0, -l + under, v0, v1);
  if (gap[1] > 0) strip(gap[1], l - under, u1, v0, v1);
  if (gap[2] > 0) strip(gap[2], -l + under, l - under, v0, -w + under);
  if (gap[3] > 0) strip(gap[3], -l + under, l - under, w - under, v1);
}

/* ------------------------------ manere si picioare ------------------------------ */
interface Shape { points: number[]; normals: number[]; faces: number[] }
/* cateva marimi in toata aplicatia: se construiesc o data pe pagina */
const shapes = new Map<string, Shape>();
/* forma din camera 3D, cu varfurile comune puse o singura data */
function shapeOf(kind: RoomFitting['kind'], size: number): Shape {
  const g = roomFittingGeometry(kind, size), p = g.getAttribute('position'), n = g.getAttribute('normal'), seen = new Map<string, number>(), out: Shape = { points: [], normals: [], faces: [] };
  for (let i = 0; i < p.count; i++) {
    const v = [p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i)], key = v.map((x) => Math.round(x * 1e5)).join();
    let at = seen.get(key);
    if (at === undefined) { at = seen.size; seen.set(key, at); out.points.push(v[0], v[1], v[2]); out.normals.push(v[3], v[4], v[5]); }
    out.faces.push(at);
  }
  g.dispose();
  return out;
}
function addFitting(out: ArMesh, f: RoomFitting, shape: Shape): void {
  const base = out.points.length / 3, axes = [f.x, f.y, f.z], to = axes.map(axisIndex), sign = axes.map(axisSign);
  const turn = (from: number[], into: number[], at: Vec3 | null) => {
    for (let i = 0; i < from.length; i += 3) {
      const v = [0, 0, 0];
      for (let k = 0; k < 3; k++) v[to[k]] = sign[k] * from[i + k] + (at ? at[to[k]] * M : 0);
      into.push(v[0], v[1], v[2]);
    }
  };
  turn(shape.points, out.points, f.at);
  turn(shape.normals, out.normals, null);
  for (const i of shape.faces) out.faces.push(base + i);
}
/* aceleasi locuri, ca niste cutii simple: bara manerului, butonul, piciorul */
function plainFitting(f: RoomFitting): Solid {
  const [from, size]: [Vec3, Vec3] = f.kind === 'LEG' ? [[0, 0, -f.size / 2], [34, 34, f.size]] : f.kind === 'KNOB' ? [[21, 0, 0], [12, 24, 24]] : [[30, 0, 0], [11, 11, f.size + 28]];
  const at: Vec3 = [...f.at];
  [f.x, f.y, f.z].forEach((d, i) => { at[axisIndex(d)] += axisSign(d) * from[i]; });
  return { at, size, u: f.x, v: f.y, n: crossDir(f.x, f.y), front: null, order: 0, copy: 0 };
}

/* ------------------------------ tot modelul ------------------------------ */
export interface ArModelOptions { /** doar un corp al camerei, cu blatul si soclul lui */ cabinet?: number | null; detail?: ArDetail }
/* cate placi se pun intr-o felie de munca */
const BOARDS = 40;
/** null = nu e nimic de aratat sau cifrele nu sunt bune */
export function* arModelOf(room: RoomModel, { cabinet = null, detail = AR_DETAILS[0] }: ArModelOptions = {}): Generator<void, ArModel | null> {
  const mine = <T extends { cabinet: number }>(list: readonly T[]) => (cabinet === null ? list : list.filter((x) => x.cabinet === cabinet));
  const boards = mine(room.boards), context = mine(room.context), fittings = mine(room.fittings);
  if (!boards.length) return null;

  /* imaginile lemnului sunt putine: le iau decorurile cu suprafata cea mai mare, restul raman culoare plina (media fibrei) */
  const area = new Map<string, number>();
  for (const b of [...boards, ...context]) if (lookOf(room.looks[b.look]).grain) area.set(b.look, (area.get(b.look) ?? 0) + b.size[0] * b.size[1]);
  const pictured = new Set([...area].sort((a, b) => b[1] - a[1]).slice(0, AR_LIMITS.pictures).map(([look]) => look));

  const made = new Map<string, ArMesh>(), mesh = (key: string, look: () => ArLook): ArMesh => { let m = made.get(key); if (!m) made.set(key, (m = newMesh(look()))); return m; };
  for (const [i, b] of [...boards, ...context].entries()) {
    const look = room.looks[b.look], soft = detail.round === 'ALL' || (detail.round === 'FRONTS' && (b.front !== null || b.lift > 0));
    addBoard(mesh(b.look, () => ({ ...lookOf(look), grain: pictured.has(b.look) })), b, look.plain || !soft ? 0 : ROUND);
    if (i % BOARDS === BOARDS - 1) yield;
  }
  /* un corp scos din rand nu mai are vecini: raman doar rosturile lui */
  if (detail.joints) for (const b of boards) { const gap = jointsOf(b, cabinet === null); if (gap) addJoints(mesh('joint', () => JOINT), b, gap); }
  yield;
  if (detail.fittings !== 'NONE') {
    for (const [i, f] of fittings.entries()) {
      if (i % BOARDS === BOARDS - 1) yield;
      const out = f.kind === 'LEG' ? mesh('black', () => BLACK) : mesh('brass', () => BRASS);
      if (detail.fittings === 'PLAIN') { addBoard(out, plainFitting(f), 0); continue; }
      const key = `${f.kind}|${f.size}`;
      let shape = shapes.get(key);
      if (!shape) { shapes.set(key, (shape = shapeOf(f.kind, f.size))); yield; }
      addFitting(out, f, shape);
    }
  }

  yield;
  const meshes = [...made.values()], min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const { points } of meshes) for (let i = 0; i < points.length; i++) { const k = i % 3; if (points[i] < min[k]) min[k] = points[i]; if (points[i] > max[k]) max[k] = points[i]; }
  /* o camera in care totul atarna ramane la inaltimea ei, ca in Studio (ar-studio.ts): podeaua ei e la 0, nu la primul raft. Se
     hotaraste dupa placi si picioare, nu dupa ce s-a desenat: la nivelul cel mai simplu picioarele lipsesc */
  const hung = cabinet === null && !reachesFloor([...boards, ...context], fittings), floor = hung ? 0 : min[1];
  const size: Vec3 = [max[0] - min[0], max[1] - floor, max[2] - min[2]], shift: Vec3 = [(min[0] + max[0]) / 2, floor, (min[2] + max[2]) / 2];
  /* un numar gresit intr-o placa ar da un fisier pe care telefonul nu il deschide: atunci mai bine fara buton */
  if (!size.every((x) => Number.isFinite(x) && x > 0 && x < 40)) return null;
  /* semnul de 2 mm pe podea, sub mijloc, de la care telefonul masoara inaltimea */
  if (hung) {
    const [x, , z] = shift, mark = meshes[0], base = mark.points.length / 3, r = 0.001;
    mark.points.push(x - r, 0, z + r, x + r, 0, z + r, x + r, 0, z - r, x - r, 0, z - r);
    for (let i = 0; i < 4; i++) { mark.normals.push(0, 1, 0); mark.uvs?.push(0, 0); }
    mark.faces.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  for (const { points } of meshes) for (let i = 0; i < points.length; i++) { points[i] -= shift[i % 3]; if (!Number.isFinite(points[i])) return null; }
  return { meshes, size, shift, triangles: meshes.reduce((n, m) => n + m.faces.length / 3, 0) };
}

/** acelasi model, dintr-o bucata */
export const arModel = (room: RoomModel, options?: ArModelOptions): ArModel | null => atOnce(arModelOf(room, options));

/** un corp singur, din productie: aceleasi placi, manere si picioare ca in camera, fara vecini si fara blat */
export function cabinetRoom(model: production.ProductionModel, cabinetId: string, visuals: SceneVisuals = {}): RoomModel {
  const room: SceneRoom = {
    id: '', name: '', walls: [], panels: [], approximate: false, bounds: { min: [0, 0, 0], max: [0, 0, 0] },
    items: [{ cabinetId, copy: 0, nr: 1, name: '', wall: null, placement: { x: 0, y: 0, z: 0, rot: 0 }, approximate: false }],
  };
  return fromProduction(model, room, visuals);
}
