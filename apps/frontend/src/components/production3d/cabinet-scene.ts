import { production, type SceneVisuals } from '@marketplace/pricing';
import {
  Box3, BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, DynamicDrawUsage, Float32BufferAttribute, Group, InstancedMesh, LineBasicMaterial, LineSegments, Matrix4, Mesh,
  MeshBasicMaterial, TorusGeometry, Vector3, type Plane,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { boardTone, boardWoodOffset } from '@/components/configurator/piece3d/showroom-wood';
import type { BoardStage, StepView } from './assembly-view';
import { createBoardGeometry, M, type BoardGeometry } from './board-geometry';
import { drawerSides, underBox } from './drawer-sides';
import { hardwareBasis, hardwareGeometry, pairedReach, shapesOf, underBasis, type HardwareShape } from './hardware-geometry';
import { GROUP_COLORS, groupOfHardware, groupOfPurpose, type GroupId } from './legend';
import {
  boardLook, createBoardMaterial, createBoreMaterial, createHardwareMaterial, DoubleSide, FrontSide, partTint, setSurface, twinBoardMaterial, type BoardMaterial, type BoreMaterial, type ColorMode,
  type HardwareMaterial,
} from './materials';
import { frontJoints, jointStrips, type FrontJoint, type JointStrip } from './joints';
import { boresOf, highlighted, matesOf, type BoreAt, type Mate } from './mates';
import type { PickTarget } from './picking';
import { boardMatrix, explodeOffset, explodeScale, explodeStep, frameMatrix, motionMatrix, type ExplodeStep } from './pose';
import { partShades } from './shade';
import { isFront, type Vec3, type ViewerBoard, type ViewerHardware, type ViewerModel } from './viewer-model';

/* Productie — corpul din scena: o plasa pe placa (cel mult cateva zeci), feroneria in loturi instantiate, liniile de montaj.
   React ii spune doar ce sa arate (setLook) si cum sta (setPose); obiectele three nu trec prin React. */

export interface SceneLook {
  mode: ColorMode;
  visuals?: SceneVisuals;
  selectedPartId: string | null;
  hoveredPartId: string | null;
  isolate: boolean;
  /** grupele oprite din legenda (doar in modul „Prelucrari”) */
  hidden: ReadonlySet<GroupId>;
}
export interface HighlightRequest { partId: string; jointId?: string; purpose?: production.HolePurpose }
/** `twins` = materialele celorlalte exemplare ale unui front: aceleasi, dar cu fibra si rosturile lor */
interface PartAssets { geometry: BoardGeometry; bores: BufferGeometry | null; material: BoardMaterial; twins: BoardMaterial[]; order: number }
/** `solid` = face umbra (nici estompata, nici sticla) */
interface BoardNode { board: ViewerBoard; mesh: Mesh; bores: Mesh | null; frame: Matrix4; step: ExplodeStep; solid: boolean }
interface Batch { shape: HardwareShape; group: GroupId; indicative: boolean; items: { hw: ViewerHardware; base: Matrix4; carrier: number }[]; mesh: InstancedMesh; material: HardwareMaterial }

const ACCENT = '#e2662e';
const HIDDEN = new Matrix4().makeScale(0, 0, 0);
const LINK_MAX = 0.075;
/* rostul dintre fronturi se stinge repede cand unul se deschide sau corpul se desface: nu mai e un gol intunecat */
const JOINT_OPEN = 12, JOINT_APART = 25;
const boxCorners = ({ min, max }: Box3): Vector3[] => [0, 1, 2, 3, 4, 5, 6, 7].map((i) => new Vector3(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z));
/* montajul: cat stau departate placile de pe masa, la pasul care le pune doar feroneria */
const BENCH_SPREAD = 0.4;
const spreadOf = (stage: BoardStage, progress: number): number => (stage === 'COMING' ? 1 - progress : stage === 'BENCH' ? BENCH_SPREAD : 0);
/* muchiile unei placi ca bare subtiri: placa pasului se vede clar, iar materialul ei ramane cum e */
function edgeFrame(size: readonly [number, number, number], bar: number): BufferGeometry {
  const bars = [0, 1, 2].flatMap((axis) => [0, 1, 2, 3].map((k) => {
    const [a, b] = [0, 1, 2].filter((i) => i !== axis), dims = [bar, bar, bar], at = [0, 0, 0];
    dims[axis] = size[axis] + bar;
    at[axis] = size[axis] / 2;
    at[a] = k & 1 ? size[a] : 0;
    at[b] = k & 2 ? size[b] : 0;
    return new BoxGeometry(dims[0], dims[1], dims[2]).translate(at[0], at[1], at[2]).scale(M, M, M);
  }));
  const all = mergeGeometries(bars, false)!;
  bars.forEach((g) => g.dispose());
  return all;
}
const PURPOSES: GroupId[] = [...production.HOLE_PURPOSES.map(groupOfPurpose), 'GROOVE'];

export class CabinetScene {
  readonly root = new Group();
  readonly targets: PickTarget[];
  /** cutia corpului in pozitia de acum (metri) */
  readonly bounds = new Box3();
  readonly triangles: number;
  private readonly assets = new Map<string, PartAssets>();
  private readonly nodes: BoardNode[];
  private readonly boreMaterial: BoreMaterial = createBoreMaterial(PURPOSES);
  private readonly batches: Batch[] = [];
  private readonly links: { plate: number; cup: number; plateBase: Matrix4; cupBase: Matrix4 }[] = [];
  private readonly boreList: BoreAt[];
  private readonly mates: Mate[];
  private readonly lines: LineSegments<BufferGeometry, LineBasicMaterial>;
  private readonly offsets: Vec3[];
  private readonly joints: FrontJoint[];
  /** fundul inchis al rosturilor dintre fronturi (doar in imaginea cu materiale) */
  private readonly strips: { list: JointStrip[]; mesh: InstancedMesh; material: MeshBasicMaterial } | null = null;
  private outlines: LineSegments[] = [];
  private outlined: string | null = null;
  private readonly outlineMaterial = new LineBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.4, depthTest: false });
  private pulses: Mesh[] = [];
  private readonly pulseMaterial = new MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.8, depthTest: false });
  /* montajul pas cu pas; null = corpul intreg. `progress` = cat au ajuns la loc placile pasului (0…1) */
  private view: StepView | null = null;
  private progress = 1;
  private frames: Mesh[] = [];
  private readonly frameMaterial = new MeshBasicMaterial({ color: ACCENT, toneMapped: false });
  /* aceleasi muchii prin celelalte placi, abia vazute: spatele se pune in spatele corpului */
  private readonly behindMaterial = new MeshBasicMaterial({ color: ACCENT, toneMapped: false, transparent: true, opacity: 0.22, depthTest: false, depthWrite: false });
  private look: SceneLook | null = null;
  private explode = 0;
  private open: readonly number[] = [];
  private lift = 0;
  private plane: Plane | null = null;

  constructor(readonly model: ViewerModel) {
    const shades = partShades(model);
    model.parts.forEach((part, order) => {
      if (!part.frames.length) return;
      const geometry = createBoardGeometry(part);
      let bores: BufferGeometry | null = null;
      if (geometry.boreCount) {
        /* aceleasi varfuri, doar coada cu gaurile: modul „Prelucrari” le deseneaza separat, colorate */
        bores = new BufferGeometry();
        for (const name of ['position', 'normal', 'aFace', 'aInfo']) bores.setAttribute(name, geometry.geometry.getAttribute(name));
        bores.setDrawRange(geometry.boreStart, geometry.boreCount);
        bores.boundingSphere = geometry.geometry.boundingSphere;
      }
      const material = createBoardMaterial();
      material.userData.uniforms.uOffset.value.set(...boardWoodOffset(order));
      const shade = shades.get(part.id), u = material.userData.uniforms;
      if (shade) { u.uShadeA.value.set(...shade.a); u.uShadeB.value.set(...shade.b); u.uDeep.value.set(...shade.deep); u.uInside.value.set(...shade.inside); }
      this.assets.set(part.id, { geometry, bores, material, twins: [], order });
    });
    this.nodes = model.boards.map((board) => {
      const a = this.assets.get(board.part.id)!;
      let material = a.material;
      if (board.instance > 0 && isFront(board.part.kind)) {
        /* doua usi la fel nu sunt taiate din acelasi loc al placii */
        material = twinBoardMaterial(a.material);
        material.userData.uniforms.uOffset.value.set(...boardWoodOffset(a.order, board.instance));
        a.twins.push(material);
      }
      const mesh = new Mesh(a.geometry.geometry, material);
      mesh.matrixAutoUpdate = false;
      mesh.name = board.part.id;
      const bores = a.bores ? new Mesh(a.bores, this.boreMaterial) : null;
      if (bores) { bores.visible = false; mesh.add(bores); }
      this.root.add(mesh);
      return { board, mesh, bores, frame: frameMatrix(board.frame), step: explodeStep(board, model), solid: true };
    });
    this.joints = frontJoints(model.boards);
    const list = jointStrips(model.boards, this.joints);
    if (list.length) {
      const material = new MeshBasicMaterial(), mesh = new InstancedMesh(new BoxGeometry(M, M, M), material, list.length);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      this.root.add(mesh);
      this.strips = { list, mesh, material };
    }
    this.targets = this.nodes.map((n) => ({ board: n.board, inverse: new Matrix4() }));
    this.offsets = this.nodes.map(() => [0, 0, 0]);
    this.boreList = boresOf(model);
    this.mates = matesOf(model, this.boreList);
    this.buildHardware();
    const positions = new BufferAttribute(new Float32Array(this.mates.length * 6), 3).setUsage(DynamicDrawUsage);
    this.lines = new LineSegments(new BufferGeometry().setAttribute('position', positions), new LineBasicMaterial({ color: '#8a6f55', transparent: true, opacity: 0.55, depthWrite: false }));
    this.lines.frustumCulled = false;
    this.lines.visible = false;
    this.root.add(this.lines);
    this.triangles = this.nodes.reduce((s, n) => s + this.assets.get(n.board.part.id)!.geometry.triangles, 0)
      + this.batches.reduce((s, b) => s + (b.mesh.geometry.getAttribute('position').count / 3) * b.items.length, 0);
    this.setPose(0, model.motions.map(() => 0));
  }

  /* ------------------------------ feroneria ------------------------------ */
  private buildHardware(): void {
    const { model } = this, groups = new Map<string, { shape: HardwareShape; item: production.HardwareItem; variant?: string; list: Batch['items'] }>();
    for (const hw of model.hardware) {
      const board = hw.board >= 0 ? model.boards[hw.board] : null, under = underBox(hw, model.boards), base = under ? underBasis(hw) : hardwareBasis(hw, board, this.boreList), variant = under ?? pairedReach(hw, this.boreList) ?? hw.item.variant;
      for (const shape of shapesOf(hw.item.kind, !!under)) {
        const key = [shape, Math.round(hw.item.size ?? 0), variant ?? '', hw.item.drilled === false ? 0 : 1].join('|');
        let g = groups.get(key);
        if (!g) { g = { shape, item: hw.item, variant, list: [] }; groups.set(key, g); }
        g.list.push({ hw, base, carrier: shape === 'RUNNER_IN' || shape === 'UNDER_IN' ? this.boxSideOf(hw) : hw.board });
      }
      if (hw.item.kind === 'HINGE') {
        const plate = model.hardware.find((x) => x.item.kind === 'HINGE_PLATE' && x.item.jointId === hw.item.jointId);
        if (plate && plate.board >= 0 && hw.board >= 0) this.links.push({ plate: plate.board, cup: hw.board, plateBase: hardwareBasis(plate, model.boards[plate.board]), cupBase: base });
      }
    }
    for (const { shape, item, variant, list } of groups.values()) this.addBatch(shape, item, list, hardwareGeometry(shape, item.size ?? 0, variant));
    this.buildDrawerSides();
    if (this.links.length) {
      const first = model.hardware.find((h) => h.item.kind === 'HINGE')!;
      this.addBatch('HINGE_LINK', { ...first.item, drilled: true }, this.links.map(() => ({ hw: first, base: new Matrix4(), carrier: -1 })), hardwareGeometry('HINGE_LINK'));
    }
  }
  /* lateralele metalice ale sertarelor cumparate: se misca si apar odata cu glisiera lor */
  private buildDrawerSides(): void {
    const by = new Map<string, { hw: ViewerHardware; list: Batch['items']; size: [number, number] }>();
    for (const s of drawerSides(this.model)) {
      const hw = this.model.hardware.find((h) => h.item.kind === 'RUNNER' && h.item.drawer === s.drawer && Math.sign(h.item.position[0] - s.center[0]) === s.side)
        ?? this.model.hardware.find((h) => h.item.kind === 'RUNNER' && h.item.drawer === s.drawer);
      if (!hw) continue;
      const key = `${s.length}|${s.height}`, g = by.get(key) ?? { hw, list: [], size: [s.length, s.height] };
      by.set(key, g);
      g.list.push({ hw, base: new Matrix4().makeTranslation(s.center[0] * M, s.center[1] * M, s.center[2] * M), carrier: s.carrier });
    }
    for (const { hw, list, size } of by.values()) this.addBatch('DRAWER_SIDE', { ...hw.item, drilled: false }, list, hardwareGeometry('DRAWER_SIDE', size[0], String(size[1])), 'DRAWER_SIDE');
  }
  private addBatch(shape: HardwareShape, item: production.HardwareItem, items: Batch['items'], geometry: BufferGeometry, group: GroupId = groupOfHardware(item.kind)): void {
    const material = createHardwareMaterial(group), mesh = new InstancedMesh(geometry, material, items.length);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    this.root.add(mesh);
    this.batches.push({ shape, group, indicative: item.drilled === false, items, mesh, material });
  }
  /* profilul din interior al glisierei sta pe laterala cutiei: cea mai apropiata pe latime */
  private boxSideOf(hw: ViewerHardware): number {
    const x = hw.item.position[0], own = this.model.boards.filter((b) => b.drawer !== null && b.drawer === hw.item.drawer);
    const sides = own.filter((b) => b.part.kind === 'BOX_SIDE').sort((a, b) => Math.abs((a.box.min[0] + a.box.max[0]) / 2 - x) - Math.abs((b.box.min[0] + b.box.max[0]) / 2 - x));
    return (sides[0] ?? own[0])?.index ?? hw.board;
  }

  /* ------------------------------ asezarea ------------------------------ */
  setPose(explode: number, open: readonly number[]): void {
    this.explode = explode;
    this.open = open;
    const pose = this.poseOf(explode, open);
    pose.matrices.forEach((m, i) => { this.nodes[i].mesh.matrix.copy(m); this.nodes[i].mesh.matrixWorldNeedsUpdate = true; this.targets[i].inverse.copy(m).invert(); });
    pose.offsets.forEach((o, i) => { this.offsets[i] = o; });
    this.lift = pose.lift;
    this.bounds.copy(pose.bounds);
    this.shadeAll();
    this.castAll();
    this.poseJoints();
    this.poseHardware(this.legDrop);
    this.poseLines();
  }
  /** colturile tuturor placilor intr-o pozitie ceruta, fara sa mute corpul (incadrarea camerei inainte de animatie) */
  cornersAt(explode: number, open: readonly number[]): Vector3[] {
    const { matrices } = this.poseOf(explode, open, null);
    const corners = matrices.flatMap((m, i) => this.cornersOf(i, m));
    if (this.model.cabinet.plinth > 0 && !this.model.cabinet.suspended) { const { W, D } = this.model.cabinet; corners.push(new Vector3((W / 2) * M, 0, (D / 2) * M), new Vector3((-W / 2) * M, 0, (D / 2) * M)); }
    return corners;
  }
  private cornersOf(node: number, matrix: Matrix4): Vector3[] {
    return boxCorners(this.assets.get(this.nodes[node].board.part.id)!.geometry.geometry.boundingBox!).map((p) => p.applyMatrix4(matrix));
  }
  /** incadrarea montajului, aceeasi la toti pasii: corpul intreg si placile departate de pe masa */
  cornersOfSteps(views: readonly StepView[], closed: readonly number[]): Vector3[] {
    const bench = views.find((v) => v.stages.includes('BENCH')), whole = this.cornersAt(0, closed);
    return bench ? [...whole, ...this.poseOf(0, closed, bench, 1).matrices.flatMap((m, i) => (bench.stages[i] === 'BENCH' ? this.cornersOf(i, m) : []))] : whole;
  }

  /* ------------------------------ montajul pas cu pas ------------------------------ */
  setSteps(view: StepView | null, progress: number): void {
    if (view === this.view && progress === this.progress) return;
    const changed = view !== this.view;
    this.view = view;
    this.progress = progress;
    if (changed) {
      this.nodes.forEach((n, i) => { n.mesh.visible = !view || view.stages[i] !== 'HIDDEN'; });
      this.frameStep();
      if (this.look) this.setLook(this.look);
    }
    this.setPose(this.explode, this.open);
  }
  /* placile pasului de acum, cu muchiile colorate */
  private frameStep(): void {
    for (const f of this.frames) { f.removeFromParent(); f.geometry.dispose(); }
    this.frames = [];
    const { view, model } = this, { W, H, D } = model.cabinet, bar = Math.max(2.5, Math.min(7, Math.max(W, H, D) * 0.0035));
    if (view) this.nodes.forEach((n, i) => {
      if (view.stages[i] !== 'COMING') return;
      const { length, width, thickness } = n.board.part, geometry = edgeFrame([length, width, thickness], bar);
      const mesh = new Mesh(geometry, this.frameMaterial), behind = new Mesh(geometry, this.behindMaterial);
      behind.renderOrder = 9;
      n.mesh.add(mesh, behind);
      this.frames.push(mesh, behind);
    });
  }
  /** placile care se vad acum: doar ele se pot alege, isi arata numarul si ascund ceva */
  get visibleTargets(): readonly PickTarget[] {
    const { view, targets } = this;
    return view ? targets.filter((_, i) => view.stages[i] !== 'HIDDEN') : targets;
  }
  /* la montaj se vad doar piesele puse pana acum, pe placi care sunt aici */
  private away(hw: ViewerHardware): number { return this.view ? (this.view.fresh.has(hw.index) ? 1 - this.progress : 0) : this.explode; }
  private absent(batch: Batch, i: number): boolean {
    const { view } = this;
    if (!view) return false;
    const here = (board: number) => board < 0 || view.stages[board] !== 'HIDDEN';
    if (batch.shape === 'HINGE_LINK') return !here(this.links[i].plate) || !here(this.links[i].cup);
    const { hw, carrier } = batch.items[i];
    return !view.shown.has(hw.index) || !here(carrier);
  }

  /** din ce parte se vad usile: la corpul de colt golul lui e intr-o parte, altfel s-ar vedea spatele */
  get openSide(): 1 | -1 {
    const { cabinet, motions, boards } = this.model;
    if (cabinet.shape !== 'colt' || !motions.length) return 1;
    const x = motions.flatMap((m) => m.boards).map((i) => (boards[i].box.min[0] + boards[i].box.max[0]) / 2);
    return x.reduce((s, v) => s + v, 0) / Math.max(1, x.length) < 0 ? -1 : 1;
  }
  /** corpul fara usi si sertare: vederea „interior” */
  get carcassCorners(): Vector3[] {
    const { W, H, D, plinth } = this.model.cabinet;
    return boxCorners(new Box3(new Vector3(-W / 2, plinth, -D / 2).multiplyScalar(M), new Vector3(W / 2, plinth + H, D / 2).multiplyScalar(M)));
  }
  private get legDrop(): number { return explodeScale(this.model).down * 0.35; }
  private poseOf(explode: number, open: readonly number[], view: StepView | null = this.view, progress = this.progress): { matrices: Matrix4[]; offsets: Vec3[]; lift: number; bounds: Box3 } {
    const { nodes, model, legDrop } = this, offsets = nodes.map((n, i) => explodeOffset(n.step, view ? spreadOf(view.stages[i], progress) : explode));
    /* la montaj carcasa sta pe jos pana i se pun picioarele */
    let low = view ? Infinity : 0;
    nodes.forEach((n, i) => { if (!view || view.stages[i] !== 'HIDDEN') low = Math.min(low, n.board.box.min[1] + offsets[i][1] - Math.min(0, n.board.box.min[1])); });
    for (const h of model.hardware) {
      if (h.item.kind !== 'LEG' || h.board < 0 || (view && !view.shown.has(h.index))) continue;
      low = Math.min(low, h.item.position[1] - (h.item.size ?? 0) + offsets[h.board][1] - legDrop * (view ? (view.fresh.has(h.index) ? 1 - progress : 0) : explode));
    }
    /* fundul si picioarele coboara fata de rest, dar podeaua ramane podea: urca tot corpul */
    const lift = Number.isFinite(low) ? -low : 0, bounds = new Box3(), box = new Box3();
    const matrices = nodes.map((n, i) => {
      const m = model.motions[n.board.motion], matrix = boardMatrix(n.frame, m ? motionMatrix(m, open[m.index] ?? 0) : null, offsets[i], lift);
      if (!view || view.stages[i] !== 'HIDDEN') bounds.union(box.copy(this.assets.get(n.board.part.id)!.geometry.geometry.boundingBox!).applyMatrix4(matrix));
      return matrix;
    });
    if ((model.cabinet.plinth > 0 && !model.cabinet.suspended) || bounds.isEmpty()) bounds.expandByPoint(new Vector3(0, 0, 0));
    return { matrices, offsets, lift, bounds };
  }
  /* placile din partea taiata de sectiune nu mai lasa umbra pe podea */
  private castAll(): void {
    for (const n of this.nodes) {
      const box = this.plane ? boxCorners(this.assets.get(n.board.part.id)!.geometry.geometry.boundingBox!) : [];
      n.mesh.castShadow = n.solid && (!this.plane || box.some((p) => this.plane!.distanceToPoint(p.applyMatrix4(n.mesh.matrix)) > 0));
    }
  }
  /* umbra din colturi tine de corpul montat: se stinge la primii pasi ai desfacerii si in modul „Prelucrari” */
  private shadeAll(): void {
    const k = this.look?.mode === 'MACHINING' || this.view ? 0 : Math.max(0, 1 - this.explode * 7);
    for (const a of this.assets.values()) a.material.userData.uniforms.uShade.value = k;
  }

  /* un rost e intunecat cat timp amandoua fronturile sunt la locul lor */
  private poseJoints(): void {
    const { nodes, view, open, model } = this, shut = (i: number) => Math.max(0, 1 - (open[model.boards[i].motion] ?? 0) * JOINT_OPEN), here = (i: number) => !view || view.stages[i] === 'PLACED';
    const closed = Math.max(0, 1 - this.explode * JOINT_APART);
    for (const { board } of this.joints) (nodes[board].mesh.material as BoardMaterial).userData.uniforms.uGap.value.set(0, 0, 0, 0);
    for (const { board, edge, next } of this.joints) {
      const k = here(board) && here(next) ? closed * shut(board) * shut(next) : 0;
      (nodes[board].mesh.material as BoardMaterial).userData.uniforms.uGap.value.setComponent(edge, k);
    }
    this.strips?.list.forEach(({ boards: [a, b], at, size }, i) => {
      const dark = here(a) && here(b) && closed * shut(a) * shut(b) > 0.5;
      this.strips!.mesh.setMatrixAt(i, dark ? new Matrix4().makeTranslation(at[0] * M, (at[1] + this.lift) * M, at[2] * M).scale(new Vector3(...size)) : HIDDEN);
    });
    if (this.strips) this.strips.mesh.instanceMatrix.needsUpdate = true;
  }

  private carried(carrier: number, base: Matrix4, half = 1): Matrix4 {
    const b = carrier >= 0 ? this.model.boards[carrier] : null, m = b ? this.model.motions[b.motion] : undefined;
    return boardMatrix(base, m ? motionMatrix(m, (this.open[m.index] ?? 0) * half) : null, b ? this.offsets[carrier] : [0, 0, 0], this.lift);
  }
  private poseHardware(legDrop: number): void {
    const { look, model } = this, only = look?.isolate ? look.selectedPartId : null;
    for (const batch of this.batches) {
      batch.items.forEach((it, i) => {
        let matrix: Matrix4;
        if (batch.shape === 'HINGE_LINK') matrix = this.linkMatrix(this.links[i]) ?? HIDDEN;
        else if (batch.shape === 'RUNNER_MID') {
          const m = model.motions[it.hw.motion], side = it.hw.board >= 0 ? this.offsets[it.hw.board] : ([0, 0, 0] as Vec3);
          matrix = boardMatrix(it.base, m ? motionMatrix(m, (this.open[m.index] ?? 0) * 0.5) : null, side, this.lift);
        } else if (batch.shape === 'LEG') matrix = this.carried(it.carrier, it.base).premultiply(new Matrix4().makeTranslation(0, -legDrop * this.away(it.hw) * M, 0));
        else if (batch.shape === 'RAIL') matrix = boardMatrix(it.base, null, [0, 0, (model.cabinet.D / 2) * this.away(it.hw)], this.lift);
        else matrix = this.carried(it.carrier, it.base);
        const cup = batch.shape === 'HINGE_LINK' ? this.links[i].cup : it.carrier;
        if ((only && (cup < 0 || model.boards[cup].part.id !== only)) || this.absent(batch, i)) matrix = HIDDEN;
        batch.mesh.setMatrixAt(i, matrix);
      });
      batch.mesh.instanceMatrix.needsUpdate = true;
    }
  }
  /* bratul balamalei ajunge pana in fata corpului; de acolo legatura merge la cupa, oriunde e usa */
  private linkMatrix(link: CabinetScene['links'][number]): Matrix4 | null {
    const plate = this.carried(link.plate, link.plateBase), cup = this.carried(link.cup, link.cupBase);
    const from = new Vector3(28 * M, 0, -7 * M).applyMatrix4(plate), to = new Vector3(0, 0, -1 * M).applyMatrix4(cup), z = to.clone().sub(from), length = z.length();
    if (length < 1e-4 || length > LINK_MAX) return null;
    z.normalize();
    const y = new Vector3().setFromMatrixColumn(plate, 1).normalize(), x = new Vector3().crossVectors(y, z);
    if (x.lengthSq() < 1e-6) return null;
    x.normalize();
    return new Matrix4().makeBasis(x, new Vector3().crossVectors(z, x), z).scale(new Vector3(1, 1, length)).setPosition(from);
  }
  private poseLines(): void {
    const { lines, mates, explode, look } = this;
    lines.visible = explode > 0.06 && mates.length > 0 && !look?.isolate;
    if (!lines.visible) return;
    const at = lines.geometry.getAttribute('position') as BufferAttribute, p = new Vector3();
    mates.forEach((m, i) => [m.a, m.b].forEach((x, k) => { p.set(x.local[0], x.local[1], x.local[2]).applyMatrix4(this.nodes[x.board].mesh.matrix); at.setXYZ(i * 2 + k, p.x, p.y, p.z); }));
    at.needsUpdate = true;
    lines.material.opacity = Math.min(0.6, (explode - 0.06) * 1.2);
  }

  /* ------------------------------ infatisarea ------------------------------ */
  setLook(look: SceneLook): void {
    const before = this.look;
    this.look = look;
    const xray = look.mode === 'MACHINING', cut = !!this.plane;
    for (const part of this.model.parts) {
      const a = this.assets.get(part.id);
      if (!a) continue;
      const u = a.material.userData.uniforms, l = boardLook(part, look.visuals), selected = part.id === look.selectedPartId, ghost = look.isolate && !!look.selectedPartId && !selected;
      const clear = xray || ghost || l.glass, photo = look.mode === 'MATERIAL' && !cut && !ghost;
      a.material.color.set(xray ? '#d9cdb9' : look.mode === 'PARTS' ? partTint(a.order) : l.color);
      a.material.roughness = xray ? 0.8 : look.mode === 'PARTS' ? 0.62 : l.roughness;
      u.uCore.value.set(l.core);
      /* spatele de PFL e alb doar spre interior; dosul lui e fibra bruta */
      u.uRawBack.value = part.mat === 'pfl' && look.mode === 'MATERIAL' ? 1 : 0;
      u.uGrain.value = look.mode === 'MATERIAL' && l.grain ? 1 : 0;
      u.uTone.value = look.mode === 'MATERIAL' ? boardTone(a.order + 1, l.grain) : 1;
      /* liniile desenului tehnic: in „Prelucrari”, „Piese”, in sectiune si pe placile estompate */
      u.uInk.value = photo ? 0 : 1;
      u.uGlass.value = l.glass && !xray && !ghost ? 1 : 0;
      if (ghost) u.uAlpha.value.set(0.12, 0.34); else if (xray) u.uAlpha.value.set(0.15, 0.85); else if (l.glass) u.uAlpha.value.set(0.3, 0.8); else u.uAlpha.value.set(1, 1);
      u.uLine.value.set(selected ? 1.8 : xray ? 1 : 0.8, xray ? 0.75 : 0.5);
      u.uState.value = selected ? 2 : part.id === look.hoveredPartId ? 1 : 0;
      u.uBores.value = clear && !l.glass ? 0 : 1;
      /* hasura doar pe placile groase: PFL-ul de 3 mm ar parea intrerupt */
      u.uCut.value = cut && !clear ? (part.thickness > 8 ? 2 : 1) : 0;
      for (const m of [a.material, ...a.twins]) { m.roughness = a.material.roughness; setSurface(m, clear, cut || xray ? DoubleSide : FrontSide); }
    }
    for (const n of this.nodes) {
      const ghost = look.isolate && !!look.selectedPartId && n.board.part.id !== look.selectedPartId, glass = boardLook(n.board.part, look.visuals).glass;
      n.solid = !ghost && !glass;
      n.mesh.receiveShadow = !xray && !ghost && !glass;
      n.mesh.renderOrder = ghost ? 4 : xray || glass ? 3 : 0;
      if (n.bores) n.bores.visible = xray && !ghost;
    }
    if (this.strips) {
      const { mesh, list } = this.strips;
      mesh.visible = look.mode === 'MATERIAL' && !cut && !(look.isolate && look.selectedPartId);
      list.forEach(({ boards }, i) => mesh.setColorAt(i, new Color(boardLook(this.model.boards[boards[0]].part, look.visuals).color).multiplyScalar(0.16)));
      mesh.instanceColor!.needsUpdate = true;
    }
    this.boreMaterial.userData.uniforms.uShown.value = PURPOSES.map((g) => (look.hidden.has(g) ? 0 : 1));
    for (const b of this.batches) {
      const u = b.material.userData.uniforms;
      b.mesh.visible = !xray || !look.hidden.has(b.group);
      /* la montaj, feroneria pasului are aceeasi culoare ca muchiile placilor lui; in „Prelucrari” raman culorile legendei */
      const now = !xray && !!this.view && b.items.some((it) => this.view!.fresh.has(it.hw.index));
      u.uTint.value.set(now ? ACCENT : GROUP_COLORS[b.group]);
      u.uTintMix.value = xray ? 1 : now ? 0.9 : 0;
      /* loc orientativ: mai deschis si transparent, doar in „Prelucrari”, langa legenda care o spune; altfel metalul arata ca metalul */
      u.uPale.value = b.indicative && !now && xray ? 0.22 : 0;
      u.uCutMetal.value = cut ? 1 : 0;
      setSurface(b.material, xray && b.indicative, cut ? DoubleSide : FrontSide);
      b.material.opacity = xray && b.indicative ? 0.66 : 1;
      b.mesh.castShadow = !xray;
      b.mesh.receiveShadow = !xray;
      b.mesh.renderOrder = xray && b.indicative ? 2 : 0;
    }
    this.shadeAll();
    this.castAll();
    this.setOutline(look.selectedPartId);
    if (!before || before.isolate !== look.isolate || before.selectedPartId !== look.selectedPartId) { this.poseHardware(this.legDrop); this.poseLines(); }
  }

  /* conturul piesei alese se vede si prin celelalte placi */
  private setOutline(partId: string | null): void {
    if (partId === this.outlined) return;
    this.outlined = partId;
    for (const o of this.outlines) { o.removeFromParent(); o.geometry.dispose(); }
    this.outlines = [];
    if (!partId) return;
    for (const n of this.nodes) {
      if (n.board.part.id !== partId) continue;
      const { length, width, thickness } = n.board.part, c = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [(i & 1) * length * M, ((i >> 1) & 1) * width * M, ((i >> 2) & 1) * thickness * M]);
      const pairs = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
      const line = new LineSegments(new BufferGeometry().setAttribute('position', new Float32BufferAttribute(pairs.flatMap(([a, b]) => [...c[a], ...c[b]]), 3)), this.outlineMaterial);
      line.renderOrder = 10;
      n.mesh.add(line);
      this.outlines.push(line);
    }
  }

  setHighlight(want: HighlightRequest | null): void {
    for (const p of this.pulses) { p.removeFromParent(); p.geometry.dispose(); }
    this.pulses = [];
    if (!want) return;
    const by = new Map<number, BufferGeometry[]>();
    for (const b of highlighted(this.boreList, want)) {
      const normal = production.worldToLocal({ ...b.board.frame, origin: [0, 0, 0] }, production.axisVector(production.faceNormal(b.board.frame, b.hole.face)));
      const mouth = production.facePointLocal(b.board.part, b.hole.face, b.hole.p, b.hole.q), depth = b.hole.through ? b.board.part.thickness : b.hole.depth;
      const place = new Matrix4().lookAt(new Vector3(...normal), new Vector3(), Math.abs(normal[1]) > 0.5 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0)).setPosition(mouth[0], mouth[1], mouth[2]);
      const plug = new CylinderGeometry(b.hole.d / 2 + 0.4, b.hole.d / 2 + 0.4, depth, 24).rotateX(Math.PI / 2).translate(0, 0, -depth / 2);
      const ring = new TorusGeometry(b.hole.d / 2 + 4, 1.3, 8, 32);
      const list = by.get(b.board.index) ?? [];
      list.push(...[plug, ring].map((g) => { const flat = g.toNonIndexed(); g.dispose(); flat.deleteAttribute('uv'); return flat.applyMatrix4(place).scale(M, M, M); }));
      by.set(b.board.index, list);
    }
    for (const [index, list] of by) {
      const geometry = mergeGeometries(list, false);
      list.forEach((g) => g.dispose());
      if (!geometry) continue;
      const mesh = new Mesh(geometry, this.pulseMaterial);
      mesh.renderOrder = 11;
      this.nodes[index].mesh.add(mesh);
      this.pulses.push(mesh);
    }
  }
  /** bataia gaurilor aratate; `phase` 0…1 */
  setPulse(phase: number): void { this.pulseMaterial.opacity = 0.42 + 0.5 * (0.5 + 0.5 * Math.cos(phase * Math.PI * 2)); }
  get hasHighlight(): boolean { return this.pulses.length > 0; }

  /* ------------------------------ sectiunea ------------------------------ */
  setSection(plane: Plane | null): void {
    const changed = !!plane !== !!this.plane;
    this.plane = plane;
    const planes = plane ? [plane] : null;
    const materials = [...[...this.assets.values()].flatMap((a) => [a.material, ...a.twins]), this.boreMaterial, this.lines.material, this.outlineMaterial, this.pulseMaterial, ...this.batches.map((b) => b.material)];
    for (const m of materials) { m.clippingPlanes = planes; m.clipShadows = true; if (changed) m.needsUpdate = true; }
    if (changed && this.look) this.setLook(this.look);
    else this.castAll();
  }
  get section(): Plane | null { return this.plane; }

  matrixOf(board: number): Matrix4 { return this.nodes[board].mesh.matrix; }

  /* doar resursele placii video: three le reface singur daca scena se mai deseneaza (efectele dublate din dezvoltare) */
  dispose(): void {
    for (const o of [...this.outlines, ...this.pulses, ...this.frames]) o.geometry.dispose();
    for (const a of this.assets.values()) { a.geometry.geometry.dispose(); a.bores?.dispose(); for (const m of [a.material, ...a.twins]) m.dispose(); }
    for (const b of this.batches) { b.mesh.geometry.dispose(); b.material.dispose(); b.mesh.dispose(); }
    if (this.strips) { const { mesh, material } = this.strips; mesh.geometry.dispose(); material.dispose(); mesh.dispose(); }
    this.lines.geometry.dispose();
    this.lines.material.dispose();
    this.boreMaterial.dispose();
    this.outlineMaterial.dispose();
    this.pulseMaterial.dispose();
    this.frameMaterial.dispose();
    this.behindMaterial.dispose();
  }
}
