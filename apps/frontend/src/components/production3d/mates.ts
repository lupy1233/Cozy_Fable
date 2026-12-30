import { production } from '@marketplace/pricing';
import { M } from './board-geometry';
import type { Vec3, ViewerBoard, ViewerModel } from './viewer-model';

/* Productie — punctele care se intalnesc la montaj (canalul boltului cu gaura din latura, cupa balamalei cu placuta, polita cu
   suportul ei). Se gasesc din geometrie, nu din id-uri: exemplarele identice ale unei piese au o singura lista de gauri. */

export interface Anchor { board: number; /** punctul in sistemul placii, metri */ local: Vec3 }
export interface Mate { a: Anchor; b: Anchor }
/** o gaura a unui exemplar, cu gura ei in corp */
export interface BoreAt { board: ViewerBoard; op: number; hole: production.HoleOp; mouth: Vec3; bottom: Vec3 }

/* mm in sistemul corpului → metri in sistemul placii */
function worldToLocalMetres(frame: production.PartFrame, p: Vec3): Vec3 {
  const [u, v, w] = production.worldToLocal(frame, p);
  return [u * M, v * M, w * M];
}

const TOUCH = 2;
const near = (a: Vec3, b: Vec3, tol = TOUCH) => Math.abs(a[0] - b[0]) <= tol && Math.abs(a[1] - b[1]) <= tol && Math.abs(a[2] - b[2]) <= tol;

export function boresOf(model: Pick<ViewerModel, 'boards'>): BoreAt[] {
  const out: BoreAt[] = [];
  for (const board of model.boards) {
    const shape = { frame: board.frame, length: board.part.length, width: board.part.width, thickness: board.part.thickness };
    board.part.ops.forEach((hole, op) => {
      if (hole.kind !== 'HOLE') return;
      const { mouth, bottom } = production.holeInWorld(shape, hole);
      out.push({ board, op, hole, mouth, bottom });
    });
  }
  return out;
}

const EDGE_OF: Partial<Record<production.HolePurpose, production.HolePurpose>> = { CAM_BOLT_FACE: 'CAM_BOLT_EDGE', DOWEL_FACE: 'DOWEL_EDGE', CONFIRMAT_FACE: 'CONFIRMAT_EDGE' };
/* prinderile la care gaura din placa vecina nu sta gura la gura cu locasul: la cea care se desface surubul intra langa mijlocul carcasei,
   la Rafix boltul intra prin capatul politei. Tolerantele acopera cotele permise in reguli */
const POCKET_OF: Partial<Record<production.HolePurpose, production.HolePurpose>> = { SEEN_SCREW: 'SEEN_CUP', RAFIX_BOLT: 'RAFIX_HOUSING' };
const REACH_MM = 45;
const distance = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** gaura de felul cerut cea mai apropiata de un punct, pe alta placa decat `not` */
export function nearestBore(bores: readonly BoreAt[], purpose: production.HolePurpose, at: Vec3, not?: ViewerBoard): BoreAt | null {
  let best: BoreAt | null = null, reach = REACH_MM;
  for (const b of bores) {
    if (b.hole.purpose !== purpose || b.board === not) continue;
    const d = distance(b.mouth, at);
    if (d <= reach) { best = b; reach = d; }
  }
  return best;
}
/* locul in care gaura din fata intalneste muchia: la confirmat, partea cealalta a placii */
const contactOf = (b: BoreAt): Vec3 => (b.hole.purpose === 'CONFIRMAT_FACE' ? b.bottom : b.mouth);

export function matesOf(model: ViewerModel, bores = boresOf(model)): Mate[] {
  const out: Mate[] = [];
  const anchor = (board: ViewerBoard, p: Vec3): Anchor => ({ board: board.index, local: worldToLocalMetres(board.frame, p) });
  for (const face of bores) {
    /* linia leaga cele doua placi pe axul surubului (al boltului), nu de la mijlocul locasului */
    const pocket = POCKET_OF[face.hole.purpose], cup = pocket ? nearestBore(bores, pocket, face.mouth, face.board) : null;
    if (cup) out.push({ a: anchor(cup.board, face.mouth), b: anchor(face.board, face.mouth) });
    const want = EDGE_OF[face.hole.purpose];
    if (!want) continue;
    const at = contactOf(face), edge = bores.find((b) => b.hole.purpose === want && b.board !== face.board && near(b.mouth, at));
    if (edge) out.push({ a: anchor(face.board, at), b: anchor(edge.board, at) });
  }
  const items = model.hardware;
  for (const h of items) {
    if (h.item.kind === 'HINGE' && h.board >= 0) {
      const plate = items.find((x) => x.item.kind === 'HINGE_PLATE' && x.item.jointId === h.item.jointId);
      if (plate && plate.board >= 0) out.push({ a: anchor(model.boards[plate.board], plate.item.position), b: anchor(model.boards[h.board], h.item.position) });
    }
    if (h.item.kind === 'SHELF_PIN' && h.board >= 0) {
      const [x, y, z] = h.item.position;
      const shelf = model.boards.find((b) => b.part.kind === 'SHELF' && b.box.min[1] - y > -2 && b.box.min[1] - y < 8 && x > b.box.min[0] - 3 && x < b.box.max[0] + 3 && z > b.box.min[2] && z < b.box.max[2]);
      if (shelf) out.push({ a: anchor(model.boards[h.board], h.item.position), b: anchor(shelf, [x, shelf.box.min[1], z]) });
    }
  }
  return out;
}

/** gaurile aratate din desen sau din tabel: gaurile unei imbinari (cu perechile lor din celelalte placi) sau ale unui fel */
export function highlighted(bores: readonly BoreAt[], want: { partId: string; jointId?: string; purpose?: production.HolePurpose }): BoreAt[] {
  const own = bores.filter((b) => b.board.part.id === want.partId && (want.jointId === undefined || b.hole.jointId === want.jointId) && (want.purpose === undefined || b.hole.purpose === want.purpose));
  if (want.jointId === undefined) return own;
  /* perechile: aceeasi prindere pe placa vecina, la fiecare exemplar; balamaua se leaga prin id (cupa nu atinge placuta) */
  const paired = (o: BoreAt, b: BoreAt) => {
    const [bolt, cup] = POCKET_OF[o.hole.purpose] === b.hole.purpose ? [o, b] : POCKET_OF[b.hole.purpose] === o.hole.purpose ? [b, o] : [];
    return !!bolt && !!cup && nearestBore(bores, cup.hole.purpose, bolt.mouth, bolt.board) === cup;
  };
  const mates = bores.filter((b) => !own.includes(b) && ((b.hole.jointId === want.jointId && b.board.instance === 0) || own.some((o) => near(contactOf(o), contactOf(b)) || paired(o, b))));
  return want.purpose === undefined ? [...own, ...mates] : own;
}
