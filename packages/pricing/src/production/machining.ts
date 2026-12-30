/* Productie: gaurile pe placi, cu regulile care le tin la distanta una de alta. O gaura se pune doar daca are loc: nu iese din
   placa, nu intra in alta gaura (nici din fata opusa) si, unde trebuie sa ramana accesibila, nu e acoperita de alta placa. */
import { axisIndex, axisSign, boxOf, faceNormal, faceSize, isEdge, opposite, pointOnFace, type Box3 } from './geometry';
import { START_PRODUCTION_RULES, type ProductionRules } from './rules';
import type { AxisDir, CabinetAssembly, FaceId, HardwareItem, HoleOp, IssueSeverity, PlacedBoard, ProductionIssue, Vec3 } from './types';

/* peretele minim dintre doua gauri care nu fac parte din aceeasi imbinare */
export const MIN_WALL_MM = 4;
/* toleranta la „se ating”: rosturile de asamblare sunt sub 1,2 mm */
export const TOUCH_MM = 1.2;

export interface PlacedHole { board: PlacedBoard; op: HoleOp }

/* cotele prinderilor care exista doar cu regulile de constructie. O versiune inghetata inaintea unui camp nu il are: conteaza pornirea */
type JointMm = 'seenDepthMm' | 'seenOffsetMm' | 'seenScrewDepthMm' | 'rafixDepthMm' | 'rafixDistanceMm' | 'boxCamDistanceMm' | 'boxCamDepthMm';
export const jointMm = (rules: ProductionRules, key: JointMm): number => rules.joinery[key] ?? (START_PRODUCTION_RULES.joinery[key] as number);
/* un locas deschis (Rafix) iese din placa doar prin capatul de langa el: centrul ramane in placa, iar celelalte margini se cer ca la orice gaura */
export function opensAtEnd(b: Pick<PlacedBoard, 'length'>, op: HoleOp): boolean {
  const r = op.d / 2;
  return op.open === true && op.purpose === 'RAFIX_HOUSING' && !isEdge(op.face) && op.p > 0 && op.p < b.length && (op.p >= r || op.p <= b.length - r);
}
export interface Cylinder { axis: 0 | 1 | 2; from: number; to: number; at: Vec3; r: number }

/* gaura ca cilindru in coordonatele placii (u, v, w) */
export function cylinderOf(b: Pick<PlacedBoard, 'length' | 'width' | 'thickness'>, op: HoleOp): Cylinder {
  const r = op.d / 2, L = b.length, W = b.width, T = b.thickness;
  switch (op.face) {
    case 'A': return { axis: 2, from: op.through ? 0 : T - op.depth, to: T, at: [op.p, op.q, 0], r };
    case 'B': return { axis: 2, from: 0, to: op.through ? T : op.depth, at: [op.p, op.q, 0], r };
    case 'L1': return { axis: 1, from: 0, to: op.depth, at: [op.p, 0, op.q], r };
    case 'L2': return { axis: 1, from: W - op.depth, to: W, at: [op.p, 0, op.q], r };
    case 'W1': return { axis: 0, from: 0, to: op.depth, at: [0, op.p, op.q], r };
    default: return { axis: 0, from: L - op.depth, to: L, at: [0, op.p, op.q], r };
  }
}
/* materialul dintre doua gauri: exact la axe paralele, acoperitor (pe cutiile lor) la axe perpendiculare; negativ = se intersecteaza */
export function wallBetween(a: Cylinder, b: Cylinder): number {
  if (a.axis === b.axis) {
    const others = ([0, 1, 2] as const).filter((i) => i !== a.axis);
    const radial = Math.hypot(a.at[others[0]] - b.at[others[0]], a.at[others[1]] - b.at[others[1]]) - a.r - b.r;
    const axial = Math.max(a.from - b.to, b.from - a.to);
    if (axial <= 0) return radial;
    return radial <= 0 ? axial : Math.hypot(radial, axial);
  }
  const range = (c: Cylinder, i: 0 | 1 | 2): [number, number] => (c.axis === i ? [c.from, c.to] : [c.at[i] - c.r, c.at[i] + c.r]);
  const gaps = ([0, 1, 2] as const).map((i) => { const x = range(a, i), y = range(b, i); return Math.max(x[0] - y[1], y[0] - x[1]); });
  const apart = gaps.filter((g) => g > 0);
  return apart.length ? Math.hypot(...apart) : Math.max(...gaps);
}

export class Machining {
  readonly issues: ProductionIssue[] = [];
  readonly hardware: HardwareItem[] = [];
  private joints = 0;
  private readonly boxes = new Map<string, Box3>();

  constructor(readonly a: CabinetAssembly, private readonly texts: Record<string, { severity: IssueSeverity; text: (p: Record<string, string | number>) => string }>) {}

  box(b: PlacedBoard): Box3 {
    let x = this.boxes.get(b.key);
    if (!x) { x = boxOf(b); this.boxes.set(b.key, x); }
    return x;
  }
  /* o polita mobila asezata pe randul de gauri cel mai apropiat */
  moveUp(b: PlacedBoard, dy: number): void {
    if (Math.abs(dy) < 1e-9) return;
    b.frame.origin[1] += dy;
    this.boxes.delete(b.key);
  }
  nextJoint(prefix = 'J'): string { this.joints += 1; return `${prefix}${this.joints}`; }

  issue(code: string, params: Record<string, string | number> = {}, board?: PlacedBoard): void {
    const t = this.texts[code];
    if (this.issues.some((i) => i.code === code && JSON.stringify(i.params ?? {}) === JSON.stringify(params))) return;
    this.issues.push({ code, severity: t.severity, ...(board ? { boardKey: board.key } : {}), ...(Object.keys(params).length ? { params } : {}), message: t.text(params) });
  }

  /* gaura intra in placa: marginea ei la minim `margin` de muchiile fetei, cu material in spate */
  inside(h: PlacedHole, margin: number): boolean {
    const size = faceSize(h.board, h.op.face), r = h.op.d / 2;
    const m = isEdge(h.op.face) ? 2 : margin;
    if (!opensAtEnd(h.board, h.op) && (h.op.p - r < margin - 1e-6 || h.op.p + r > size.p - margin + 1e-6)) return false;
    if (h.op.q - r < m - 1e-6 || h.op.q + r > size.q - m + 1e-6) return false;
    return h.op.through ? !isEdge(h.op.face) : h.op.depth <= size.depth - (isEdge(h.op.face) ? 5 : 2) + 1e-6;
  }

  /* gura gaurii (discul de raza r) e acoperita de alta placa lipita de fata? */
  covered(board: PlacedBoard, face: FaceId, world: Vec3, r: number, ignore: (b: PlacedBoard) => boolean = () => false): boolean {
    const n = faceNormal(board.frame, face), i = axisIndex(n), s = axisSign(n);
    return this.a.boards.some((x) => {
      if (x === board || x.approximate || ignore(x)) return false;
      const box = this.box(x);
      const plane = s > 0 ? box.min[i] : box.max[i];
      if (Math.abs(plane - world[i]) > TOUCH_MM) return false;
      return ([0, 1, 2] as const).every((k) => k === i || (world[k] + r > box.min[k] + 0.6 && world[k] - r < box.max[k] - 0.6));
    });
  }

  /* gaura pusa deja pe aceeasi placa, prea aproape de una noua */
  inTheWay(h: PlacedHole, wall = MIN_WALL_MM): HoleOp | undefined {
    const c = cylinderOf(h.board, h.op);
    return h.board.ops.find((o): o is HoleOp => o.kind === 'HOLE' && !(o.jointId && o.jointId === h.op.jointId) && wallBetween(c, cylinderOf(h.board, o)) < wall - 1e-6);
  }
  clear(h: PlacedHole, wall = MIN_WALL_MM): boolean { return !this.inTheWay(h, wall); }

  fits(set: PlacedHole[], margin = 4, wall = MIN_WALL_MM): boolean {
    return set.every((h) => this.inside(h, margin) && this.clear(h, wall));
  }
  add(set: PlacedHole[]): void { for (const h of set) h.board.ops.push(h.op); }
}

/* punctul de pe fata unei placi, din sistemul corpului */
export function holeAt(board: PlacedBoard, face: FaceId, world: Vec3, d: number, depth: number, purpose: HoleOp['purpose'], jointId?: string, through = false): PlacedHole {
  const { p, q } = pointOnFace(board.frame, face, world);
  const tidy = (x: number) => { const r = Math.round(x * 100) / 100; return r === 0 ? 0 : r; };
  return { board, op: { kind: 'HOLE', face, p: tidy(p), q: tidy(q), d, depth: through ? board.thickness : tidy(depth), ...(through ? { through: true } : {}), purpose, ...(jointId ? { jointId } : {}) } };
}
export const move = (p: Vec3, dir: AxisDir, by: number): Vec3 => { const o: Vec3 = [p[0], p[1], p[2]]; o[axisIndex(dir)] += axisSign(dir) * by; return o; };
export { opposite };
