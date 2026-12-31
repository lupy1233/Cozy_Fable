import { BoxGeometry, Color, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Vector3, type BufferGeometry, type Material } from 'three';
import { boardTone, boardWoodOffset } from '@/components/configurator/piece3d/showroom-wood';
import { M } from './board-geometry';
import { createHardwareMaterial } from './materials';
import { axisIndex, axisSign, boardBox, boxCenter, joinBoxes, SPREAD, spreadOrigin, type AxisDir, type Box, type RoomBoard, type RoomFitting, type RoomModel, type Vec3 } from './room-boards';
import { roomFittingGeometry } from './room-fittings';
import { createRoomMaterial, type RoomMaterial } from './room-material';
import { pickBox, rayBox, type PickBox, type PickRay } from './room-pick';

/* Camera intreaga, desenata usor: o cutie de 1 × 1 × 1 instantiata pentru toate placile cu acelasi decor, deci cateva apeluri de
   desen la orice numar de corpuri. Clasa nu stie de React sau de paginile care o folosesc (Productie, oferta clientului,
   planificatorul): primeste un RoomModel (room-boards.ts, room-production.ts), spune unde e fiecare lucru si ce s-a apasat.
   Totul in milimetri; metri doar in matrice si in ce se da camerei de filmat. */

export interface RoomSceneLook {
  selected: number | null;
  hovered: number | null;
  /** ramane intreg doar corpul ales; celelalte devin transparente si nu mai fac umbra */
  isolate: boolean;
  /** culoarea data fiecarui corp (de pilda starea lui); null = decorul lui */
  tints?: readonly (string | null)[] | null;
  /** culoarea conturului (a paginii care il foloseste) */
  accent: string;
}
export const PLAIN_LOOK: RoomSceneLook = { selected: null, hovered: null, isolate: false, accent: '#8a5a3c' };

/** `apart` = cat s-au departat corpurile, `open` = cat si-au desfacut placile; amandoua 0…1 */
export interface RoomPose { apart: number; open: number }
const unit = (x: number) => Math.max(0, Math.min(1, x));
/** glisorul „Desfa camera” (0…1): in prima jumatate se departeaza corpurile, in a doua se desfac */
export const roomPose = (t: number): RoomPose => ({ apart: unit(t * 2), open: unit(t * 2 - 1) });

/** numarul unui corp si locurile unde se poate aseza (metri), in ordinea preferata */
export interface RoomLabel { cabinet: number; text: string; /** cate exemplare la fel sunt in camera */ copies: number; spots: Vec3[] }
/** locul in care intra corpul detaliat: grup cu pozitia (metri), rotirea in jurul lui Y si oglindirea lui */
export interface RoomSeat { position: Vec3; rotation: number; mirror: boolean }

type Part = { board: RoomBoard; base: Box; context: boolean };
interface Layer { look: string; parts: Part[]; mesh: InstancedMesh; material: RoomMaterial }
interface Rack { items: RoomFitting[]; mesh: InstancedMesh }
const TINT = 0.94;
const X = new Vector3(), Y = new Vector3(), Z = new Vector3(), matrix = new Matrix4();

const attributes = (n: number) => ({
  iSize: new InstancedBufferAttribute(new Float32Array(n * 3), 3), iLook: new InstancedBufferAttribute(new Float32Array(n * 4), 4),
  iGap: new InstancedBufferAttribute(new Float32Array(n * 4), 4), iTint: new InstancedBufferAttribute(new Float32Array(n * 4), 4),
});
function boxes(n: number, material: Material, solid: boolean): InstancedMesh {
  const geometry = new BoxGeometry(1, 1, 1), own = attributes(n);
  geometry.deleteAttribute('uv');
  for (const [name, a] of Object.entries(own)) geometry.setAttribute(name, a.setUsage(DynamicDrawUsage));
  const mesh = new InstancedMesh(geometry, material, n);
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.castShadow = mesh.receiveShadow = solid;
  return mesh;
}
/* un numar sta pe un front al corpului, intai pe cel mai mare; un corp deschis il tine pe fata lui */
const LABEL_OUT = 12;
function labelSpots(box: Box, facing: AxisDir, fronts: readonly Part[]): Vec3[] {
  const faces = fronts.filter(({ board: b }) => axisIndex(b.front!) !== 1).sort(({ board: a }, { board: b }) => b.size[0] * b.size[1] - a.size[0] * a.size[1]).map((p) => ({ box: p.base, dir: p.board.front! }));
  return (faces.length ? faces : [{ box, dir: facing }]).flatMap(({ box: { min, max }, dir }) => {
    const n = axisIndex(dir), side = n === 0 ? 2 : 0, out = axisSign(dir);
    return [0.55, 0.8, 0.3].map((up): Vec3 => {
      const p: Vec3 = [0, min[1] + (max[1] - min[1]) * up, 0];
      p[n] = (out > 0 ? max[n] : min[n]) + out * LABEL_OUT;
      p[side] = (min[side] + max[side]) / 2;
      return p;
    });
  });
}
const set = (v: Vector3, d: AxisDir, length: number) => v.set(0, 0, 0).setComponent(axisIndex(d), axisSign(d) * length);

export class RoomScene {
  readonly root = new Group();
  readonly model: RoomModel;
  private readonly parts: Part[];
  /** placile fiecarui corp, cu blatul si soclul lui */
  private readonly byCabinet: Part[][];
  private readonly layers: Layer[];
  private readonly racks: Rack[];
  private readonly origin: [number, number];
  private readonly centers: Vec3[];
  /** mijlocul fiecarui rand care nu e corp (produsul cumparat; indice negativ): pleaca din loc intreg, ca un corp */
  private readonly loose = new Map<number, Vec3>();
  /** cutiile corpurilor si locurile numerelor, cu camera intreaga (mm); `now` = cutiile la desfacerea de acum */
  private readonly shells: Box[];
  private now: PickBox[] = [];
  private marks: RoomLabel[] | null = null;
  private readonly spots: Vec3[][];
  /** cat urca fiecare corp desfacut, ca fundul lui sa nu intre in podea */
  private readonly rises: number[];
  private readonly accent = new Color(PLAIN_LOOK.accent);
  private readonly copies: number[];
  private readonly hardware: Material | null;
  private pale: { mesh: InstancedMesh; material: RoomMaterial } | null = null;
  private look: RoomSceneLook = PLAIN_LOOK;
  private pose: RoomPose = { apart: 0, open: 0 };
  private detailed: number | null = null;

  constructor(model: RoomModel) {
    this.model = model;
    this.origin = spreadOrigin(model);
    this.centers = model.cabinets.map((c) => boxCenter(c.box));
    const count = new Map<string, number>();
    for (const c of model.cabinets) count.set(c.id, (count.get(c.id) ?? 0) + 1);
    this.copies = model.cabinets.map((c) => count.get(c.id)!);
    this.parts = [...model.boards.map((board) => ({ board, base: boardBox(board), context: false })), ...model.context.map((board) => ({ board, base: boardBox(board), context: true }))];
    this.byCabinet = model.cabinets.map(() => []);
    for (const p of this.parts) if (p.board.cabinet >= 0) this.byCabinet[p.board.cabinet].push(p);
    for (const id of new Set(this.parts.map((p) => p.board.cabinet))) if (id < 0) this.loose.set(id, boxCenter(joinBoxes(this.parts.filter((p) => p.board.cabinet === id).map((p) => p.base))));
    this.spots = model.cabinets.map((c, i) => labelSpots(c.box, c.facing, this.byCabinet[i].filter((p) => p.board.front)));
    this.shells = model.cabinets.map((c, i) => joinBoxes([c.box, ...this.byCabinet[i].map((p) => p.base)]));
    this.rises = model.cabinets.map(() => 0);
    for (const { board, base } of this.parts) if (board.cabinet >= 0) this.rises[board.cabinet] = Math.max(this.rises[board.cabinet], -(base.min[1] + board.away[1]));
    const by = new Map<string, Part[]>();
    for (const p of this.parts) { const list = by.get(p.board.look); if (list) list.push(p); else by.set(p.board.look, [p]); }
    this.layers = [...by].map(([look, parts]) => {
      const own = model.looks[look], material = createRoomMaterial(own, this.accent), mesh = boxes(parts.length, material, !own.glass);
      if (own.glass) mesh.renderOrder = 2;
      this.root.add(mesh);
      return { look, parts, mesh, material };
    });
    const kinds = new Map<string, RoomFitting[]>();
    for (const f of model.fittings) { const key = `${f.kind}|${f.size}`, list = kinds.get(key); if (list) list.push(f); else kinds.set(key, [f]); }
    this.hardware = kinds.size ? createHardwareMaterial('HANDLE') : null;
    this.racks = [...kinds.values()].map((items) => {
      const mesh = new InstancedMesh(roomFittingGeometry(items[0].kind, items[0].size), this.hardware!, items.length);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = true;
      this.root.add(mesh);
      return { items, mesh };
    });
    this.write();
  }

  setLook(look: RoomSceneLook): void { this.look = look; this.accent.set(look.accent); this.write(); }
  setPose(pose: RoomPose): void { this.pose = pose; this.write(); }
  /** corpul desenat in detaliu de apelant (CabinetScene intr-un grup la `seat`): cutiile si feroneria lui simpla se ascund */
  setDetailed(cabinet: number | null): void { if (cabinet !== this.detailed) { this.detailed = cabinet; this.write(); } }

  /** cat s-a mutat un corp, in mm */
  shiftOf(cabinet: number): Vec3 {
    const c = this.centers[cabinet] ?? this.loose.get(cabinet);
    if (!c) return [0, 0, 0];
    const k = SPREAD * this.pose.apart;
    return [(c[0] - this.origin[0]) * k, (this.rises[cabinet] ?? 0) * this.pose.open, (c[2] - this.origin[1]) * k];
  }
  seat(cabinet: number): RoomSeat | null {
    const p = this.model.cabinets[cabinet]?.placement;
    if (!p) return null;
    const s = this.shiftOf(cabinet);
    return { position: [(p.x + s[0]) * M, (p.y + s[1]) * M, (p.z + s[2]) * M], rotation: (p.rot * Math.PI) / 180, mirror: p.mirror === true };
  }
  private isPale(cabinet: number): boolean { return this.look.isolate && this.look.selected !== null && cabinet !== this.look.selected; }
  private moved({ board }: Pick<Part, 'board'>, shift: Vec3): Vec3 {
    const { apart, open } = this.pose;
    return [board.at[0] + shift[0] + board.away[0] * open, board.at[1] + shift[1] + board.away[1] * open + board.lift * apart, board.at[2] + shift[2] + board.away[2] * open];
  }

  private write(): void {
    const shifts = this.model.cabinets.map((_, i) => this.shiftOf(i)), none: Vec3 = [0, 0, 0], paled: Part[] = [], tint = new Color();
    this.marks = null;
    this.now = this.shells.map(({ min, max }, i) => { const [x, y, z] = shifts[i]; return { minX: min[0] + x, maxX: max[0] + x, minY: min[1] + y, maxY: max[1] + y, minZ: min[2] + z, maxZ: max[2] + z }; });
    const put = (mesh: InstancedMesh, k: number, p: Part, pale: boolean) => {
      const { board: b } = p, at = this.moved(p, shifts[b.cabinet] ?? this.shiftOf(b.cabinet)), g = mesh.geometry, [l, w, t] = b.size;
      matrix.makeBasis(set(X, b.u, l * M), set(Y, b.v, w * M), set(Z, b.n, t * M)).setPosition(at[0] * M, at[1] * M, at[2] * M);
      mesh.setMatrixAt(k, matrix);
      const grain = this.model.looks[b.look].grain, [ox, oy] = boardWoodOffset(b.order, b.copy), { selected, hovered, tints } = this.look;
      const state = p.context || pale ? 0 : b.cabinet === selected ? 2 : b.cabinet === hovered ? 1 : 0, color = p.context ? null : tints?.[b.cabinet];
      g.getAttribute('iSize').setXYZ(k, l, w, t);
      g.getAttribute('iLook').setXYZW(k, boardTone(b.order * 3 + b.copy, grain), ox, oy, state);
      const { gap, seam } = b, whole = !p.context && this.pose.open <= 0.04, beside = whole && this.pose.apart === 0 && !this.look.isolate;
      const rim = (e: 0 | 1 | 2 | 3) => (whole ? Math.max(gap[e], beside ? seam[e] : 0) : 0);
      g.getAttribute('iGap').setXYZW(k, rim(0), rim(1), rim(2), rim(3));
      if (color) tint.set(color);
      g.getAttribute('iTint').setXYZW(k, tint.r, tint.g, tint.b, color ? TINT : 0);
    };
    const done = (mesh: InstancedMesh, count: number) => {
      mesh.count = count;
      mesh.visible = count > 0;
      mesh.instanceMatrix.needsUpdate = true;
      for (const name of ['iSize', 'iLook', 'iGap', 'iTint']) { const a = mesh.geometry.getAttribute(name); if (a) a.needsUpdate = true; }
    };
    for (const layer of this.layers) {
      let k = 0;
      for (const p of layer.parts) {
        if (!p.context && p.board.cabinet === this.detailed) continue;
        if (this.isPale(p.board.cabinet)) paled.push(p); else put(layer.mesh, k++, p, false);
      }
      done(layer.mesh, k);
    }
    if (paled.length && !this.pale) {
      const material = createRoomMaterial({ color: '#efe8dc', roughness: 0.8, grain: false, glass: false, metal: false }, this.accent, true), mesh = boxes(this.parts.length, material, false);
      mesh.renderOrder = 3;
      this.root.add(mesh);
      this.pale = { mesh, material };
    }
    if (this.pale) { paled.forEach((p, k) => put(this.pale!.mesh, k, p, true)); done(this.pale.mesh, paled.length); }
    for (const { items, mesh } of this.racks) {
      let k = 0;
      for (const f of items) {
        if (f.cabinet === this.detailed || this.isPale(f.cabinet)) continue;
        const s = shifts[f.cabinet], away = f.board === null ? none : this.model.boards[f.board].away, open = this.pose.open;
        matrix.makeBasis(set(X, f.x, 1), set(Y, f.y, 1), set(Z, f.z, 1)).setPosition((f.at[0] + s[0] + away[0] * open) * M, (f.at[1] + s[1] + away[1] * open) * M, (f.at[2] + s[2] + away[2] * open) * M);
        mesh.setMatrixAt(k++, matrix);
      }
      done(mesh, k);
    }
  }

  /** unde se afla acum fiecare placa a unui corp (mm) */
  private placed(cabinet: number): PickBox[] {
    const shift = this.shiftOf(cabinet);
    return this.byCabinet[cabinet].map((p) => {
      const at = this.moved(p, shift), [x, y, z] = [at[0] - p.board.at[0], at[1] - p.board.at[1], at[2] - p.board.at[2]], { min, max } = p.base;
      return { minX: min[0] + x, maxX: max[0] + x, minY: min[1] + y, maxY: max[1] + y, minZ: min[2] + z, maxZ: max[2] + z };
    });
  }
  /** corpul de sub deget sau cursor; intai cele intregi, apoi cele date la o parte */
  pick(ray: PickRay): number | null {
    const all = this.model.cabinets.flatMap((_, cabinet) => this.placed(cabinet).map((box) => ({ cabinet, box })));
    return (pickBox(ray, all.filter((x) => !this.isPale(x.cabinet)), (x) => x.box) ?? pickBox(ray, all, (x) => x.box))?.item.cabinet ?? null;
  }
  /** cutia de acum a unui corp (mm), cu blatul si soclul lui */
  boxOf(cabinet: number): Box | null {
    if (!this.byCabinet[cabinet]?.length) return null;
    return joinBoxes(this.placed(cabinet).map((b) => ({ min: [b.minX, b.minY, b.minZ], max: [b.maxX, b.maxY, b.maxZ] })));
  }
  /** colturile a tot ce se vede (metri), de la podea in sus, pentru incadrarea camerei; `cabinet` = doar ale lui */
  points(cabinet: number | null = null): Vector3[] {
    const list = cabinet === null ? this.model.cabinets.map((_, i) => this.boxOf(i)) : [this.boxOf(cabinet)];
    return list.flatMap((b) => (b ? [b.min[0], b.max[0]].flatMap((x) => [b.min[1] < 400 ? 0 : b.min[1], b.max[1]].flatMap((y) => [b.min[2], b.max[2]].map((z) => new Vector3(x * M, y * M, z * M)))) : []));
  }
  /** numerele corpurilor si locurile unde pot sta. Cand unul ramane singur (`isolate`), doar numarul lui */
  labels(): readonly RoomLabel[] {
    return (this.marks ??= this.model.cabinets.flatMap((c, cabinet) => {
      if (this.isPale(cabinet)) return [];
      const s = this.shiftOf(cabinet);
      return [{ cabinet, text: c.no, copies: this.copies[cabinet], spots: this.spots[cabinet].map((p): Vec3 => [(p[0] + s[0]) * M, (p[1] + s[1]) * M, (p[2] + s[2]) * M]) }];
    }));
  }
  /** e alt corp in fata acestui punct (metri), privit din `eye`? Pe cutiile corpurilor: destul pentru un numar, si foarte ieftin */
  covered(cabinet: number, eye: Vec3, spot: Vec3): boolean {
    const way: Vec3 = [spot[0] - eye[0], spot[1] - eye[1], spot[2] - eye[2]], far = Math.hypot(...way) || 1, d: Vec3 = [way[0] / far, way[1] / far, way[2] / far], o: Vec3 = [eye[0] / M, eye[1] / M, eye[2] / M];
    return this.now.some((b, i) => {
      if (i === cabinet || this.isPale(i)) return false;
      const hit = rayBox(o, d, b);
      return hit !== null && hit < far / M - 20;
    });
  }

  /** elibereaza memoria placii video; obiectele raman bune (React isi poate monta din nou aceeasi scena) */
  dispose(): void {
    const drop = (mesh: InstancedMesh) => { (mesh.geometry as BufferGeometry).dispose(); mesh.dispose(); };
    for (const l of this.layers) { drop(l.mesh); l.material.dispose(); }
    for (const r of this.racks) drop(r.mesh);
    this.hardware?.dispose();
    if (this.pale) { drop(this.pale.mesh); this.pale.material.dispose(); }
  }
}
