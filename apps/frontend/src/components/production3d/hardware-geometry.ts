import { production } from '@marketplace/pricing';
import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute, Matrix4, SphereGeometry, TorusGeometry, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { M } from './board-geometry';
import { DRAWER_SIDE_MM } from './drawer-sides';
import { nearestBore, type BoreAt } from './mates';
import { vec } from './pose';
import type { ViewerBoard, ViewerHardware } from './viewer-model';

/* Productie — feroneria, cu forme simple care se recunosc: excentric cu crestatura, bolt filetat, confirmat, diblu, suport de
   polita, balama (cupa pe usa, brat pe latura), glisiera in trei profile, maner, picior, bara. Desenate in mm, in sistemul
   piesei: +Z = directia montajului, +X = reperul ei (vezi hardwareBasis); la sfarsit totul trece in metri. */

export type HardwareShape = 'CAM' | 'CAM_BOLT' | 'CONFIRMAT' | 'DOWEL' | 'SHELF_PIN' | 'HINGE' | 'HINGE_PLATE' | 'HINGE_LINK' | 'RUNNER_OUT' | 'RUNNER_MID' | 'RUNNER_IN' | 'UNDER_OUT' | 'UNDER_IN' | 'DRAWER_SIDE' | 'HANDLE' | 'LEG' | 'RAIL' | 'LIFT' | 'HANGER' | 'SEEN_JOINT' | 'RAFIX';

const ZINC = '#c3c7ca', STEEL = '#d2d5d8', DARK = '#43474b', BRASS = '#d1ab6e', BLACK = '#34312f', WOOD = '#c99c60', NICKEL = '#cfd2d4', YELLOW_ZINC = '#cbb987', DRAWER_GREY = '#9a9d9e';

type Part = { geometry: BufferGeometry; color: string; metal: number };
function join(parts: Part[]): BufferGeometry {
  const ready = parts.map(({ geometry, color, metal }) => {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    if (g !== geometry) geometry.dispose();
    const n = g.getAttribute('position').count, c = new Color(color);
    g.setAttribute('color', new Float32BufferAttribute(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat(), 3));
    g.setAttribute('aMetal', new Float32BufferAttribute(new Array<number>(n).fill(metal), 1));
    g.deleteAttribute('uv');
    g.clearGroups();
    return g;
  });
  const out = mergeGeometries(ready, false);
  ready.forEach((g) => g.dispose());
  if (!out) throw new Error('hardware geometry');
  out.scale(M, M, M);
  out.computeBoundingSphere();
  return out;
}

/* cilindru pe axa Z, de la z0 la z1 */
function rod(d: number, z0: number, z1: number, color: string, metal = 0.9, segments = 20, dEnd = d): Part {
  const g = new CylinderGeometry(dEnd / 2, d / 2, Math.abs(z1 - z0), segments);
  g.rotateX(Math.PI / 2);
  g.translate(0, 0, (z0 + z1) / 2);
  return { geometry: g, color, metal };
}
/* cutie data prin colturi */
function block(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: string, metal = 0.9): Part {
  const g = new BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0));
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return { geometry: g, color, metal };
}
/* corp cu muchiile rotunjite in planul XY (profil extrudat pe Z): bratul balamalei, talpa placutei */
function capsule(length: number, width: number, z0: number, z1: number, cx: number, color: string, metal = 0.9): Part[] {
  const r = width / 2, half = Math.max(0, length / 2 - r);
  const cap = (x: number) => { const p = rod(width, z0, z1, color, metal, 18); p.geometry.translate(x, 0, 0); return p; };
  return [block(cx - half, cx + half, -r, r, z0, z1, color, metal), cap(cx - half), cap(cx + half)];
}
const moved = (p: Part, x: number, y: number, z = 0): Part => { p.geometry.translate(x, y, z); return p; };
/* cilindru culcat, pe axa X, la inaltimea z */
const lying = (d: number, x0: number, x1: number, z: number, color: string): Part => { const p = rod(d, x0, x1, color, 0.9, 18); p.geometry.rotateY(Math.PI / 2); return moved(p, 0, 0, z); };
const within = (size: number, lo: number, hi: number, usual: number): number => (size >= lo && size <= hi ? size : usual);
/* cruce de surubelnita, putin deasupra suprafetei de la z */
const cross = (x: number, y: number, z: number, size: number, up: -1 | 1): Part[] => [
  block(x - size / 2, x + size / 2, y - size / 9, y + size / 9, z, z + 0.25 * up, DARK, 0.4),
  block(x - size / 9, x + size / 9, y - size / 2, y + size / 2, z, z + 0.25 * up, DARK, 0.4),
];
const threads = (d: number, z0: number, z1: number, step: number, color: string): Part[] => {
  const out: Part[] = [];
  for (let z = z0 + step / 2; z < z1; z += step) out.push(rod(d, z - step * 0.3, z + step * 0.3, color, 0.9, 14));
  return out;
};

/* glisiera ascunsa: marginea de jos a lateralei cutiei si dosul fundului, fata de axul ei, mm (varianta formei, din underBox) */
const underOf = (variant: string): [number, number] => { const [low, floor] = variant.split('|').map(Number); return Number.isFinite(low) && Number.isFinite(floor) ? [low, floor] : [-20, -9]; };

/* cotele prinderilor, ca in regulile de pornire: axul surubului fata de carcasa si al boltului fata de dosul politei. Firma poate avea
   altele, deci varianta formei e distanta adevarata pana la gaura pereche (pairedReach) */
const SEEN_SCREW_AT_MM = 8.5, RAFIX_BOLT_AT_MM = 9.5;

export function hardwareGeometry(shape: HardwareShape, size = 0, variant = ''): BufferGeometry {
  switch (shape) {
    case 'CAM': {
      const d = size || 15;
      return join([rod(d - 0.6, 0.4, 12.4, ZINC, 0.9, 30), rod(d - 3.2, 0.15, 0.45, '#aeb2b6', 0.9, 30), ...cross(0, 0, 0.15, d * 0.56, -1),
        block(d * 0.3, d * 0.44, -0.9, 0.9, 0.12, -0.1, DARK, 0.4)]);
    }
    case 'CAM_BOLT': {
      const L = Math.max(24, size || 34);
      return join([rod(4.4, -11, 0, BRASS, 0.9, 14), ...threads(6, -10.6, -0.6, 2.4, BRASS), rod(7.4, 0, 1.6, STEEL, 0.9, 20), rod(6.4, 1.6, L - 8, STEEL), rod(3.8, L - 8, L - 4, STEEL), rod(6.6, L - 4, L + 1.5, STEEL)]);
    }
    case 'CONFIRMAT': {
      const L = size || 50;
      return join([rod(10, 0.1, 1.2, YELLOW_ZINC), rod(10, 1.2, 4.2, YELLOW_ZINC, 0.9, 20, 7), rod(4.2, 0.05, 0.12, DARK, 0.4, 6), rod(7, 4.2, 16, YELLOW_ZINC), rod(4.8, 16, L - 4, YELLOW_ZINC), ...threads(6.8, 16, L - 4, 3, YELLOW_ZINC), rod(4.8, L - 4, L, YELLOW_ZINC, 0.9, 14, 1)]);
    }
    case 'DOWEL': {
      const L = size || 30, z0 = -L * 0.38, z1 = L * 0.62;
      return join([rod(6.4, z0, z0 + 1.6, WOOD, 0, 16, 7.8), rod(7.8, z0 + 1.6, z1 - 1.6, WOOD, 0, 16), rod(7.8, z1 - 1.6, z1, WOOD, 0, 16, 6.4)]);
    }
    /* prinderea care se desface: carcasa in fata placii vazute, surubul langa ea, in capatul placii vecine. +X = de la carcasa spre surub */
    case 'SEEN_JOINT': {
      const d = within(size, 15, 40, 25), at = Number(variant) || SEEN_SCREW_AT_MM;
      return join([rod(d - 0.6, 0.35, 12, ZINC, 0.9, 32), rod(d - 4, 0.1, 0.4, '#aeb2b6', 0.9, 28), ...cross(-d * 0.2, 0, 0.1, 7, -1), moved(rod(9, -0.5, 4, STEEL, 0.9, 18), at, 0),
        moved(rod(3.9, -30, -0.5, YELLOW_ZINC, 0.9, 14), at, 0), ...threads(5, -30, -1, 3, YELLOW_ZINC).map((p) => moved(p, at, 0)), moved(rod(1, -33, -30, YELLOW_ZINC, 0.9, 14, 3.9), at, 0)]);
    }
    /* Rafix: carcasa in polita fixa (+Z = in ea), boltul in laterala, la mijlocul grosimii politei. +X = spre laterala */
    case 'RAFIX': {
      const d = within(size, 15, 30, 20), end = d / 2 - 0.5, far = Math.max(end, Number(variant) || end) + 13;
      return join([rod(2 * end - 0.4, 0.3, 13.6, ZINC, 0.9, 30), rod(2 * end - 4, 0.1, 0.35, '#aeb2b6', 0.9, 26), ...cross(0, 0, 0.1, 9, -1), lying(8, end - 4, end, RAFIX_BOLT_AT_MM, STEEL), lying(4.8, end, far, RAFIX_BOLT_AT_MM, STEEL)]);
    }
    case 'SHELF_PIN': return join([rod((size || 5) - 0.2, -1, 9, NICKEL, 0.95, 16), rod(9, -2, -0.05, NICKEL, 0.95, 18), rod(6.4, -9, -2, NICKEL, 0.95, 16, 7)]);
    case 'HINGE': {
      const d = size || 35;
      /* +X = dinspre muchia cu balamale spre mijlocul usii; +Z = in usa */
      return join([rod(d - 0.4, 0, 11.6, ZINC, 0.9, 36), rod(d + 3, -1.4, 0, NICKEL, 0.95, 36), block(-3, 15.5, -26.5, 26.5, -1.4, 0, NICKEL, 0.95), rod(d - 7, -1.6, -1.35, '#6c7176', 0.7, 30),
        moved(rod(7, -2.8, -1.4, STEEL, 0.9, 16), 9.5, 22.5), moved(rod(7, -2.8, -1.4, STEEL, 0.9, 16), 9.5, -22.5), ...cross(9.5, 22.5, -2.8, 4.4, -1), ...cross(9.5, -22.5, -2.8, 4.4, -1)]);
    }
    case 'HINGE_PLATE': {
      /* +X = spre fata corpului; bratul sta pe placuta, spre interior (−Z) */
      return join([...capsule(22, 14, -2.6, 0, 0, ZINC), block(-7, 7, -25, 25, -2.6, 0, ZINC), moved(rod(8, -3.6, -2.4, STEEL, 0.9, 16), 0, 16), moved(rod(8, -3.6, -2.4, STEEL, 0.9, 16), 0, -16),
        ...cross(0, 16, -3.6, 5, -1), ...cross(0, -16, -3.6, 5, -1), ...capsule(68, 15, -11.5, -2.6, -4, NICKEL, 0.95), moved(rod(7, -12.4, -11.4, STEEL, 0.9, 16), 8, 0), moved(rod(7, -12.4, -11.4, STEEL, 0.9, 16), -22, 0),
        ...cross(8, 0, -12.4, 4.4, -1), ...cross(-22, 0, -12.4, 4.4, -1)]);
    }
    /* legatura dintre brat si cupa: lungimea 1 pe Z, se intinde intre capete */
    case 'HINGE_LINK': return join([block(-2.6, 2.6, -5.5, 5.5, 0, 1000, '#b4b8bc', 0.9)]);
    case 'RUNNER_OUT': return join([block(-size / 2, size / 2, -22.5, 22.5, -1.4, 0, ZINC), block(-size / 2, size / 2, 20.6, 22.5, -8, 0, ZINC), block(-size / 2, size / 2, -22.5, -20.6, -8, 0, ZINC),
      ...[-0.4, 0, 0.4].map((k) => moved(rod(6, -1.8, -1.2, DARK, 0.4, 12), size * k, 0))]);
    case 'RUNNER_MID': return join([block(-size / 2 + 4, size / 2 - 4, -17.5, 17.5, -7.6, -6.2, '#b2b6ba'), block(-size / 2 + 4, size / 2 - 4, 15.8, 17.5, -7.6, -2.4, '#b2b6ba'), block(-size / 2 + 4, size / 2 - 4, -17.5, -15.8, -7.6, -2.4, '#b2b6ba')]);
    case 'RUNNER_IN': return join([block(-size / 2 + 2, size / 2, -11.5, 11.5, -12.7, -11.2, STEEL), block(-size / 2 + 2, size / 2, 10, 11.5, -12.7, -8, STEEL), block(-size / 2 + 2, size / 2, -11.5, -10, -12.7, -8, STEEL), block(size / 2 - 5, size / 2 + 1, -12.5, 12.5, -12.7, -8, BLACK, 0)]);
    /* glisiera ascunsa, sub cutia din placa (+Y = in sus, −Z = spre interior): partea fixa sta pe laterala corpului si trece pe sub
       marginea cutiei, iar cea care pleaca odata cu sertarul umple locul de sub fund, intre lateralele cutiei */
    case 'UNDER_OUT': {
      const y = underOf(variant)[0] - 4;
      return join([block(-size / 2, size / 2, y - 1.5, 9, -1.6, 0, ZINC), block(-size / 2, size / 2, y - 1.5, y, -46, 0, ZINC), block(-size / 2, size / 2, y, y + 5, -46, -44.6, ZINC),
        ...[-0.4, 0, 0.4].map((k) => moved(rod(6, -2, -1.4, DARK, 0.4, 12), size * k, 0))]);
    }
    case 'UNDER_IN': {
      const [low, floor] = underOf(variant);
      return join([block(-size / 2 + 2, size / 2 - 2, low - 3, floor - 0.3, -42.5, -27, STEEL)]);
    }
    /* laterala metalica a sertarului (sistem cumparat): perete dublu, muchia de sus tesita. Y = inaltimea (varianta), Z = lungimea */
    case 'DRAWER_SIDE': {
      const h = Math.max(40, Number(variant) || 100), t = DRAWER_SIDE_MM, L = Math.max(100, size);
      const top = new CylinderGeometry(t / 2, t / 2, L, 14, 1, false, 0, Math.PI);
      top.rotateX(Math.PI / 2); top.rotateZ(Math.PI / 2); top.scale(1, 0.55, 1); top.translate(0, h / 2 - t * 0.275, 0);
      return join([block(-t / 2, t / 2, -h / 2, h / 2 - t * 0.275, -L / 2, L / 2, DRAWER_GREY, 0.12), { geometry: top, color: DRAWER_GREY, metal: 0.12 }]);
    }
    case 'HANDLE': {
      if (variant === 'KNOB' || !size) {
        const top = new SphereGeometry(14, 28, 14); top.scale(0.6, 1, 1); top.translate(21, 0, 0);
        const stem = new CylinderGeometry(5, 7, 16, 20); stem.rotateZ(-Math.PI / 2); stem.translate(8, 0, 0);
        return join([{ geometry: top, color: BRASS, metal: 0.85 }, { geometry: stem, color: BRASS, metal: 0.85 }]);
      }
      const post = (z: number): Part => { const g = new CylinderGeometry(4.2, 5.4, 28, 18); g.rotateZ(-Math.PI / 2); g.translate(14, 0, z); return { geometry: g, color: BRASS, metal: 0.85 }; };
      const grip = rod(11, -size / 2 - 14, size / 2 + 14, BRASS, 0.85, 22), ends = [-1, 1].map((s) => { const g = new SphereGeometry(5.5, 18, 10); g.scale(1, 1, 0.45); g.translate(0, 0, s * (size / 2 + 14)); return { geometry: g, color: BRASS, metal: 0.85 }; });
      return join([moved(grip, 30, 0), ...ends.map((e) => moved(e, 30, 0)), post(-size / 2), post(size / 2)]);
    }
    case 'LEG': {
      const h = Math.max(20, size || 100), foot = Math.min(10, h * 0.2);
      const ring = new TorusGeometry(24, 2, 8, 30); ring.translate(0, 0, -h + foot);
      return join([rod(62, -4, 0, BLACK, 0, 30), rod(34, -h * 0.55, -4, BLACK, 0, 24, 40), rod(26, -h + foot, -h * 0.55, '#4a4643', 0, 24), rod(50, -h, -h + foot, BLACK, 0, 30, 44), { geometry: ring, color: BLACK, metal: 0 }]);
    }
    case 'RAIL': {
      const L = size || 400;
      const tube = rod(26, -L / 2 + 2, L / 2 - 2, NICKEL, 1, 28); tube.geometry.scale(0.6, 1.15, 1);
      const ends = [-1, 1].map((s) => { const e = rod(40, (s * L) / 2, s * (L / 2 - 12), ZINC, 0.9, 28); e.geometry.scale(0.7, 1.1, 1); return e; });
      return join([tube, ...ends]);
    }
    case 'LIFT': return join([block(-60, 60, -20, 20, -14, 0, ZINC), rod(10, -60, -14, STEEL)]);
    default: return join([block(-25, 25, -20, 20, -16, 0, ZINC)]);
  }
}

export const shapesOf = (kind: production.HardwareKind, under = false): HardwareShape[] => (kind === 'RUNNER' ? (under ? ['UNDER_OUT', 'UNDER_IN'] : ['RUNNER_OUT', 'RUNNER_MID', 'RUNNER_IN']) : [kind]);


/* muchia cea mai apropiata de un punct al placii: spre ea se uita crestatura excentricului */
function nearestEdge(b: ViewerBoard, p: production.Vec3): Vector3 {
  const [u, v] = production.worldToLocal(b.frame, p);
  const d: [number, production.EdgeId][] = [[u, 'W1'], [b.part.length - u, 'W2'], [v, 'L1'], [b.part.width - v, 'L2']];
  d.sort((x, y) => x[0] - y[0]);
  return vec(production.faceNormal(b.frame, d[0][1]));
}

const direction = (from: production.Vec3, to: production.Vec3): Vector3 => new Vector3(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
/* axa cea mai apropiata de o directie: +X, −X, +Y… */
const snapped = (d: Vector3): Vector3 => { const a = d.toArray(), i = a.reduce((best, x, k) => (Math.abs(x) > Math.abs(a[best]) ? k : best), 0); return new Vector3(...a.map((_, k) => (k === i ? Math.sign(a[i]) || 1 : 0))); };

/* prinderea din doua gauri: se aseaza dupa locasul ei, iar reperul se uita spre gaura din placa vecina */
function pairedAxes(kind: production.HardwareKind, at: production.Vec3, bores: readonly BoreAt[]): { x: Vector3; z: Vector3; from: production.Vec3; to: production.Vec3 } | null {
  const [pocket, mate]: production.HolePurpose[] = kind === 'SEEN_JOINT' ? ['SEEN_CUP', 'SEEN_SCREW'] : ['RAFIX_HOUSING', 'RAFIX_BOLT'];
  const cup = nearestBore(bores, pocket, at), other = cup && nearestBore(bores, mate, cup.mouth, cup.board);
  if (!cup || !other) return null;
  const z = snapped(direction(cup.mouth, cup.bottom)), x = snapped(kind === 'SEEN_JOINT' ? direction(cup.mouth, other.mouth) : direction(other.mouth, other.bottom));
  return Math.abs(x.dot(z)) > 0.5 ? null : { x, z, from: cup.mouth, to: other.mouth };
}
function pairedBasis(kind: production.HardwareKind, at: production.Vec3, bores: readonly BoreAt[]): Matrix4 | null {
  const pair = pairedAxes(kind, at, bores);
  if (!pair) return null;
  const { x, z, from } = pair;
  return new Matrix4().makeBasis(x, new Vector3().crossVectors(z, x), z).setPosition(from[0] * M, from[1] * M, from[2] * M);
}
/** prinderea din doua gauri: cat e de la locasul ei pana la gaura pereche, in milimetri (varianta formei); null = alta feronerie */
export function pairedReach({ item }: ViewerHardware, bores: readonly BoreAt[]): string | null {
  const pair = item.kind === 'SEEN_JOINT' || item.kind === 'RAFIX' ? pairedAxes(item.kind, item.position, bores) : null;
  return pair ? String(Math.round(10 * Math.abs(new Vector3(...pair.to).sub(new Vector3(...pair.from)).dot(pair.x))) / 10) : null;
}

/** locul glisierei ascunse: +Z = in laterala, +Y mereu in sus */
export function underBasis({ item }: ViewerHardware): Matrix4 {
  const z = vec(item.dir), y = new Vector3(0, 1, 0);
  return new Matrix4().makeBasis(new Vector3().crossVectors(y, z), y, z).setPosition(item.position[0] * M, item.position[1] * M, item.position[2] * M);
}
/** locul piesei in corp (metri): +Z = directia montajului, +X = reperul formei; `bores` = gaurile corpului, pentru prinderile din doua gauri */
export function hardwareBasis(h: ViewerHardware, board: ViewerBoard | null, bores: readonly BoreAt[] = []): Matrix4 {
  const { item } = h, z = vec(item.dir), front = new Vector3(0, 0, 1);
  const paired = item.kind === 'SEEN_JOINT' || item.kind === 'RAFIX' ? pairedBasis(item.kind, item.position, bores) : null;
  if (paired) return paired;
  let x = front;
  if ((item.kind === 'CAM' || item.kind === 'SEEN_JOINT' || item.kind === 'RAFIX') && board) x = nearestEdge(board, item.position);
  else if (item.kind === 'HINGE' && board) x = vec(board.part.hinge === 'TOP' ? board.frame.u : board.frame.v);
  else if (item.kind === 'HANDLE' && board) x = vec(production.faceNormal(board.frame, 'B'));
  if (Math.abs(x.dot(z)) > 0.5) x = Math.abs(z.y) > 0.5 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
  const y = new Vector3().crossVectors(z, x);
  return new Matrix4().makeBasis(x, y, z).setPosition(item.position[0] * M, item.position[1] * M, item.position[2] * M);
}
