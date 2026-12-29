import { buildInteriorDetails, buildPanels, buildStaticHandles, pieceElevation, type Panel3d } from '@marketplace/shared';
import { Color } from 'three';
import { finishSpecForConfig, type FinishSpec } from '@/components/configurator/piece3d/finishes';
import { createShowroomBatches, createShowroomPanelGeometry } from '@/components/configurator/piece3d/showroom-batches';
import { boardGrainOffset } from '@/components/configurator/piece3d/showroom-grain';
import { WOOD_TILE_M } from '@/components/configurator/piece3d/showroom-wood';
import { surfaceOf } from '@/components/studio/piece-mesh';
import type { ArLook, ArMesh, ArModel } from './ar-model';
import type { ArPiece, StudioArScene } from './ar-what';
import { AR_LIMITS } from './limits';

/* „Vezi in camera ta” pentru client — mobila din Studio, la marimea ei adevarata. Aceleasi panouri, forme si culori ca in imaginea
   din pagina (buildPanels, createShowroomPanelGeometry, surfaceOf), cu usile inchise. Peretii, podeaua, ferestrele si usile
   desenate nu ies: camera omului le are pe ale ei. Rezultatul e un ArModel, ca la Productie: metri, pe podea, cu mijlocul in
   origine, cate o plasa pe aspect. Fara nume si fara id-uri: fisierul se poate trimite mai departe. */

export type StudioWhat = { studio: StudioArScene; only?: string | null } | { piece: ArPiece };

/** cat de amanuntit: de la cel mai frumos la cel mai usor */
export interface StudioDetail { /** perne, asternut, picioare: cu toate fetele de pe ecran sau cu cele din planul casei */ fine: boolean; /** suporturi de polita, umerase, capete de bara */ small: boolean; /** muchiile placilor rotunjite */ round: boolean }
export const STUDIO_DETAILS: readonly StudioDetail[] = [
  { fine: true, small: true, round: true },
  { fine: false, small: true, round: true },
  { fine: false, small: false, round: true },
  { fine: false, small: false, round: false },
];

/* locurile la a zecea parte de milimetru, ca in fisier: testele vad exact ce primeste telefonul */
const at4 = (x: number): number => Math.round(x * 1e4) / 1e4;
const FRONTS: ReadonlySet<Panel3d['role']> = new Set(['DRAWER_FRONT', 'DOOR_FRONT', 'TILT_FRONT', 'SLIDING_FRONT']);
type Box = { min: readonly number[]; max: readonly number[] };
const boxOf = (p: Panel3d): Box => ({ min: [p.x - p.w / 2, p.y - p.h / 2, p.z - p.d / 2], max: [p.x + p.w / 2, p.y + p.h / 2, p.z + p.d / 2] });
/* incotro priveste un front: in fata, iar la sertarele patului in lateral */
const facing = (p: Panel3d): { axis: 0 | 2; sign: number } => (p.w < p.d ? { axis: 0, sign: p.x < 0 ? -1 : 1 } : { axis: 2, sign: 1 });

/* ------------------------------ ce se vede ------------------------------ */
/* ce nu se vede cu usile inchise nu pleaca pe telefon: politele si barele din spatele fronturilor, iar la pat cutiile si sinele
   sertarelor, de sub saltea. Cuierul si lavoarul raman intregi: sunt deschise in lateral sau in spate, iar omul le da ocol */
function inSight(panels: readonly Panel3d[]): Panel3d[] {
  const shut = new Set<string>(), bed = panels.some((p) => p.shape === 'BED_DUVET');
  for (const { role, col, zone } of panels) if (FRONTS.has(role) && col !== undefined) shut.add(role === 'SLIDING_FRONT' ? `${col}` : `${col}/${zone}`);
  return panels.filter((p) => (p.role === 'SHELF' || p.role === 'ROD' ? !shut.has(`${p.col}`) && !shut.has(`${p.col}/${p.zone}`) : !bed || FRONTS.has(p.role) || !(p.motion || p.surface === 'METAL')));
}

/* ------------------------------ rosturile fronturilor ------------------------------ */
/* Telefonul nu face umbra intre usa si corp, iar fara linia inchisa usile s-ar topi intr-o singura placa. In spatele fiecarui front
   sta o fata in umbra culorii lui (`shade` din lumina), pana la vecinul din fiecare parte; frontul o acopera, afara de rost. */
const SEAM = { depth: 0.002, reach: 0.02, step: 0.005, shade: 0.25 };
interface Seam { front: Panel3d; axis: 0 | 2; sign: number; at: number; u: readonly [number, number]; y: readonly [number, number] }
function seamsOf(panels: readonly Panel3d[]): Seam[] {
  const all = panels.map((panel) => ({ panel, box: boxOf(panel), front: FRONTS.has(panel.role) })), out: Seam[] = [];
  for (const { panel, box } of all.filter((a) => a.front)) {
    const { axis, sign } = facing(panel), u = axis === 2 ? 0 : 2, at = (sign > 0 ? box.max[axis] : box.min[axis]) - sign * SEAM.depth;
    /* pana la vecin; intre doua fronturi, fiecare isi ia jumatatea */
    const reach = (k: number, up: boolean): number => {
      const side = k === 1 ? u : 1;
      let gap = Infinity;
      for (const q of all) {
        if (q.panel === panel || Math.min(q.box.max[side], box.max[side]) - Math.max(q.box.min[side], box.min[side]) < 0.01 || q.box.min[axis] > at || q.box.max[axis] < at) continue;
        const free = up ? q.box.min[k] - box.max[k] : box.min[k] - q.box.max[k];
        if (free > -5e-4 && free <= SEAM.reach) gap = Math.min(gap, Math.max(0, q.front ? free / 2 : free));
      }
      return gap === Infinity ? 0 : gap;
    };
    const [left, right, low, high] = [reach(u, false), reach(u, true), reach(1, false), reach(1, true)];
    if (left + right + low + high > 0) out.push({ front: panel, axis, sign, at, u: [box.min[u] - left, box.max[u] + right], y: [box.min[1] - low, box.max[1] + high] });
    /* usa glisanta din fata isi lasa linia pe cea din spate */
    if (panel.role === 'SLIDING_FRONT') for (const q of all) {
      if (q.panel.role !== 'SLIDING_FRONT' || q.box.max[2] >= box.min[2]) continue;
      const y = [Math.max(box.min[1], q.box.min[1]), Math.min(box.max[1], q.box.max[1])] as const, behind = q.box.max[2] + 0.0004;
      for (const [edge, way] of [[box.min[0], -1], [box.max[0], 1]]) if (edge > q.box.min[0] && edge < q.box.max[0]) out.push({ front: panel, axis: 2, sign: 1, at: behind, u: way > 0 ? [edge, edge + SEAM.step] : [edge - SEAM.step, edge], y });
    }
  }
  return out;
}

/* ------------------------------ forma unui panou ------------------------------ */
interface Shape { points: number[]; normals: number[]; /** pe varf: axele panoului de-a curmezisul si in lungul fibrei */ grain: number[]; faces: number[]; area: number }
/* fibra, ca in shaderul de pe ecran: fiecare triunghi o ia de pe fata pe care cade */
function grainAxes(axis: number, x: number, y: number, z: number): readonly [number, number] {
  if (axis === 0) return x > 0.8 ? [1, 2] : [y > z ? 2 : 1, 0];
  if (axis === 1) return y > 0.8 ? [0, 2] : [z > x ? 0 : 2, 1];
  return z > 0.8 ? [0, 1] : [y > x ? 0 : 1, 2];
}
/** forma de pe ecran, cu varfurile comune puse o singura data, fata de mijlocul panoului; `axis` = in lungul carei axe merge fibra */
function shapeOf(panel: Panel3d, simple: boolean, axis: number | null): Shape {
  const g = createShowroomPanelGeometry(panel, simple);
  /* bara e desenata in picioare, ca in createShowroomBatches */
  if (panel.role === 'ROD') g.rotateZ(Math.PI / 2);
  const p = g.getAttribute('position').array, n = g.getAttribute('normal').array, index = g.index?.array, count = index?.length ?? p.length / 3;
  const out: Shape = { points: [], normals: [], grain: [], faces: [], area: 0 }, seen = new Map<number | string, number>();
  for (let i = 0; i < count; i += 3) {
    const corners = index ? [index[i], index[i + 1], index[i + 2]] : [i, i + 1, i + 2], [a, b, c] = corners.map((k) => k * 3);
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const face = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx], twice = Math.hypot(face[0], face[1], face[2]);
    if (twice < 1e-12) continue;
    for (let k = 0; k < 3; k++) face[k] /= twice;
    out.area += twice / 2;
    const side = axis === null ? null : grainAxes(axis, Math.abs(face[0]), Math.abs(face[1]), Math.abs(face[2])), mark = side ? side[0] * 3 + side[1] : 0;
    for (const k of corners) {
      /* la o cuta stransa (tivul plapumei), normala netezita arata in partea cealalta si telefonul ar pune o pata inchisa: coltul ia normala fetei */
      const o = k * 3, bent = n[o] * face[0] + n[o + 1] * face[1] + n[o + 2] * face[2] <= 0, [nx, ny, nz] = bent ? face : [n[o], n[o + 1], n[o + 2]];
      const id = index && !bent ? k * 9 + mark : `${p[o]},${p[o + 1]},${p[o + 2]},${nx},${ny},${nz},${mark}`;
      let at = seen.get(id);
      if (at === undefined) {
        seen.set(id, (at = out.points.length / 3));
        out.points.push(p[o], p[o + 1], p[o + 2]);
        out.normals.push(nx, ny, nz);
        if (side) out.grain.push(side[0], side[1]);
      }
      out.faces.push(at);
    }
  }
  g.dispose();
  return out;
}

/* ------------------------------ o piesa, in coordonatele ei ------------------------------ */
interface Part { look: ArLook; points: number[]; normals: number[]; uvs: number[]; faces: number[]; /** m², pentru alegerea pozelor */ area: number }
const AXES = { X: 0, Y: 1, Z: 2 } as const;
/* piesele marunte si muchiile de pana la 5 mm arata la fel cu jumatate din fete */
const plain = (p: Panel3d): boolean => (p.shape ? p.shape === 'CYLINDER' && Math.max(p.w, p.h, p.d) < 0.05 : (p.radius ?? 0) <= 0.005 && p.role !== 'LEG' && p.role !== 'ROD');

class PieceParts {
  readonly parts = new Map<string, Part>();
  private readonly looks = new Map<string, Part>();
  constructor(private readonly spec: FinishSpec, private readonly detail: StudioDetail, private readonly shapes: Map<string, Shape>) {}
  private partOf(look: ArLook): Part {
    const key = Object.values(look).join();
    let part = this.parts.get(key);
    if (!part) this.parts.set(key, (part = { look, points: [], normals: [], uvs: [], faces: [], area: 0 }));
    return part;
  }
  /* culoarea si luciul: regula ecranului, intrebata cu o cutie mica in rolul panoului */
  private part({ role, surface }: Panel3d): Part {
    const key = `${role}/${surface}`;
    let part = this.looks.get(key);
    if (part) return part;
    const [batch] = createShowroomBatches([{ role, surface, x: 0, y: 0, z: 0, w: 0.1, h: 0.1, d: 0.1, radius: 0 }], true, !!this.spec.grain), { color, roughness, metalness, kind } = surfaceOf(batch, this.spec);
    batch.geometry.dispose();
    this.looks.set(key, (part = this.partOf({ color, roughness, metal: metalness, opacity: 1, grain: kind === 1 })));
    return part;
  }
  add(panel: Panel3d): void {
    const { fine, round } = this.detail, part = this.part(panel), axis = part.look.grain ? AXES[panel.grainAxis ?? (panel.h > panel.w && panel.h > panel.d ? 'Y' : panel.d > panel.w ? 'Z' : 'X')] : null;
    const own: Panel3d = round || panel.shape ? panel : { ...panel, radius: 0 }, simple = !fine || plain(own);
    /* aceeasi forma (polite, usi, suporturi) se calculeaza o data; asternutul depinde si de locul lui pe pat */
    const key = JSON.stringify([{ ...own, x: 0, y: 0, z: own.shape?.startsWith('BED') ? own.z : 0, col: 0, zone: 0, hinge: 0, slide: 0, slideDx: 0, motion: 0, surface: 0, grainAxis: 0 }, simple, axis]);
    let shape = this.shapes.get(key);
    if (!shape) this.shapes.set(key, (shape = shapeOf(own, simple, axis)));
    const { points, normals, grain, faces, area } = shape, at = [panel.x, panel.y, panel.z], base = part.points.length / 3;
    for (let i = 0; i < points.length; i++) part.points.push(at4(points[i] + at[i % 3]));
    for (const v of normals) part.normals.push(v);
    if (axis !== null) {
      /* locul din imagine e cel de pe ecran; repetarile intregi se scad, ca cifrele sa ramana scurte */
      const from = boardGrainOffset(panel), whole = (k: number, tile: number) => Math.floor(from[k] / tile);
      for (let i = 0; i < grain.length; i++) { const k = grain[i], tile = WOOD_TILE_M[i % 2]; part.uvs.push((points[Math.floor(i / 2) * 3 + k] + from[k]) / tile - whole(k, tile)); }
    }
    for (const f of faces) part.faces.push(base + f);
    part.area += area;
  }
  seam({ front, axis, sign, at, u, y }: Seam): void {
    const color = `#${new Color(this.part(front).look.color).multiplyScalar(SEAM.shade).getHexString()}`, part = this.partOf({ color, roughness: 1, metal: 0, opacity: 1, grain: false }), base = part.points.length / 3;
    for (const [a, b] of [[u[0], y[0]], [u[1], y[0]], [u[1], y[1]], [u[0], y[1]]]) {
      part.points.push(...(axis === 2 ? [at4(a), at4(b), at4(at)] : [at4(at), at4(b), at4(a)]));
      part.normals.push(...(axis === 2 ? [0, 0, sign] : [sign, 0, 0]));
    }
    for (const f of (axis === 2) === sign > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) part.faces.push(base + f);
  }
}
function* partsOf({ kind, config }: ArPiece, detail: StudioDetail, shapes: Map<string, Shape>): Generator<void, Part[]> {
  const structure = inSight(buildPanels(config, kind)), piece = new PieceParts(finishSpecForConfig(config), detail, shapes);
  yield;
  for (const panel of [...structure, ...(detail.small ? buildInteriorDetails(structure) : []), ...buildStaticHandles(config, structure)]) { piece.add(panel); yield; }
  for (const seam of seamsOf(structure)) piece.seam(seam);
  yield;
  return [...piece.parts.values()];
}

/* ------------------------------ toata mobila ------------------------------ */
/* o piesa la locul ei; `turn` = sferturi de rotatie, `y` = inaltimea de montaj */
interface Spot extends ArPiece { x: number; y: number; z: number; turn: number }
function spotsOf(what: StudioWhat): Spot[] {
  /* singura, piesa se arata cu fata spre om, oricum ar fi intoarsa in camera; suspendata, singura, nu are ce cauta pe podea */
  const alone = (piece: ArPiece | undefined): Spot[] => (piece && pieceElevation(piece.config) === 0 ? [{ kind: piece.kind, config: piece.config, x: 0, y: 0, z: 0, turn: 0 }] : []);
  if ('piece' in what) return alone(what.piece);
  const { studio: { placements, pieces }, only = null } = what;
  if (only !== null) return alone(pieces[placements.find((p) => p.id === only)?.pieceId ?? '']);
  return placements.flatMap(({ pieceId, x, z, rotation }) => { const piece = pieces[pieceId]; return piece ? [{ kind: piece.kind, config: piece.config, x: at4(x), y: at4(pieceElevation(piece.config)), z: at4(z), turn: rotation / 90 }] : []; });
}

/** null = nu e nimic de aratat sau cifrele nu sunt bune; 'HEAVY' = trece de limita telefonului in treapta asta */
export function* arStudioOf(what: StudioWhat, detail: StudioDetail = STUDIO_DETAILS[0]): Generator<void, ArModel | 'HEAVY' | null> {
  const spots = spotsOf(what);
  if (!spots.length) return null;
  /* aceeasi piesa, pusa de mai multe ori, se construieste o data */
  const built = new Map<ArPiece['config'], Part[]>(), shapes = new Map<string, Shape>();
  let triangles = 0;
  for (const spot of spots) {
    let parts = built.get(spot.config);
    if (!parts) built.set(spot.config, (parts = yield* partsOf(spot, detail, shapes)));
    triangles += parts.reduce((n, p) => n + p.faces.length / 3, 0);
    if (triangles > AR_LIMITS.triangles) return 'HEAVY';
  }

  /* imaginile lemnului sunt putine: le iau culorile cu suprafata cea mai mare, restul raman culoare plina (media fibrei) */
  const area = new Map<string, number>();
  for (const spot of spots) for (const { look, area: own } of built.get(spot.config)!) if (look.grain) area.set(look.color, (area.get(look.color) ?? 0) + own);
  const pictured = new Set([...area].sort((a, b) => b[1] - a[1]).slice(0, AR_LIMITS.pictures).map(([color]) => color));

  const made = new Map<string, ArMesh>(), min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const { config, x, y, z, turn } of spots) {
    /* sferturi de cerc: fara sinus, deci fara cifre stricate */
    const cos = [1, 0, -1, 0][turn], sin = [0, 1, 0, -1][turn];
    for (const { look: own, points, normals, uvs, faces } of built.get(config)!) {
      const look = { ...own, grain: own.grain && pictured.has(own.color) }, key = Object.values(look).join();
      let mesh = made.get(key);
      if (!mesh) made.set(key, (mesh = { look, points: [], normals: [], uvs: look.grain ? [] : null, faces: [] }));
      const base = mesh.points.length / 3;
      for (let i = 0; i < points.length; i += 3) {
        const at = [at4(points[i] * cos + points[i + 2] * sin + x), at4(points[i + 1] + y), at4(points[i + 2] * cos - points[i] * sin + z)];
        for (let k = 0; k < 3; k++) { mesh.points.push(at[k]); if (!(at[k] >= min[k])) min[k] = at[k]; if (!(at[k] <= max[k])) max[k] = at[k]; }
        mesh.normals.push(normals[i] * cos + normals[i + 2] * sin, normals[i + 1], normals[i + 2] * cos - normals[i] * sin);
      }
      if (mesh.uvs) for (const v of uvs) mesh.uvs.push(v);
      for (const f of faces) mesh.faces.push(base + f);
      yield;
    }
  }

  const meshes = [...made.values()], size: ArModel['size'] = [max[0] - min[0], max[1], max[2] - min[2]], shift: ArModel['shift'] = [at4((min[0] + max[0]) / 2), 0, at4((min[2] + max[2]) / 2)];
  /* un numar gresit ar da un fisier pe care telefonul nu il deschide: atunci mai bine fara buton */
  if (![...min, ...size].every(Number.isFinite) || size.some((v) => v <= 0 || v >= 40)) return null;
  /* totul atarna pe pereti: un semn de 2 mm pe podea, sub mijloc, ca inaltimea sa se masoare de la podea */
  if (min[1] > 0.001) {
    const [x, z] = [shift[0], shift[2]], mesh = meshes[0], base = mesh.points.length / 3, r = 0.001;
    mesh.points.push(x - r, 0, z + r, x + r, 0, z + r, x + r, 0, z - r, x - r, 0, z - r);
    for (let i = 0; i < 4; i++) { mesh.normals.push(0, 1, 0); mesh.uvs?.push(0, 0); }
    mesh.faces.push(base, base + 1, base + 2, base, base + 2, base + 3);
    triangles += 2;
  }
  for (const { points } of meshes) { for (let i = 0; i < points.length; i += 3) { points[i] -= shift[0]; points[i + 2] -= shift[2]; } yield; }
  return { meshes, size, shift, triangles };
}
