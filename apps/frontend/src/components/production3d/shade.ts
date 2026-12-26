import { production } from '@marketplace/pricing';
import type { Vec3, ViewerModel } from './viewer-model';

/* Productie — umbra din colturi: pe ce laturi ale fetelor mari mai sta o placa, la corpul montat, si cat de adanc in corp e
   fata. Se calculeaza o data, din cutiile placilor; shaderul doar inchide putin culoarea. La desfacere se stinge. */

export type Four = [number, number, number, number];
export interface PartShade {
  /** cat din latura e lipita de alta placa (u = 0, u = L, v = 0, v = W), pentru fata A si fata B */
  a: Four;
  b: Four;
  /** adancimea in corp a unui punct (u, v in mm): 0 la spate, 1 in fata; deep[0]·u + deep[1]·v + deep[2] */
  deep: Vec3;
  /** 1 = fata (A, B) priveste in interiorul corpului */
  inside: [number, number];
}

/* cat dincolo de latura se cauta vecinul: aproape (spatele are doar 3 mm) si putin mai departe (rostul politei) */
const REACH = [1.5, 8];
const STEPS = [0.12, 0.31, 0.5, 0.69, 0.88];

export function partShades(model: ViewerModel): Map<string, PartShade> {
  const out = new Map<string, PartShade>(), { W, H, D, plinth } = model.cabinet;
  for (const board of model.boards) {
    if (out.has(board.part.id)) continue;
    const { length: L, width: B, thickness: T } = board.part, { frame } = board;
    /* o usa sau un sertar se departeaza de corp: umbra lor nu ramane lipita; piesele aceluiasi sertar stau mereu impreuna */
    const others = model.boards.filter((o) => o !== board && o.motion === board.motion && o.drawer === board.drawer);
    const covered = (u: number, v: number, w: number): boolean => {
      const p = production.localToWorld(frame, [u, v, w]);
      return others.some((o) => [0, 1, 2].every((i) => p[i] >= o.box.min[i] - 1 && p[i] <= o.box.max[i] + 1));
    };
    const share = (at: (reach: number, s: number) => [number, number], w: number): number => STEPS.filter((s) => REACH.some((r) => covered(...at(r, s), w))).length / STEPS.length;
    const sides = (w: number): Four => [share((r, s) => [-r, s * B], w), share((r, s) => [L + r, s * B], w), share((r, s) => [s * L, -r], w), share((r, s) => [s * L, B + r], w)];
    const inside = (w: number): number => {
      if (board.motion >= 0) return 0;
      const p = production.localToWorld(frame, [L / 2, B / 2, w]);
      return Math.abs(p[0]) < W / 2 && p[1] > plinth && p[1] < plinth + H && Math.abs(p[2]) < D / 2 ? 1 : 0;
    };
    const uz = production.axisVector(frame.u)[2], vz = production.axisVector(frame.v)[2], nz = production.axisVector(frame.n)[2];
    out.set(board.part.id, { a: sides(T + 12), b: sides(-12), deep: [uz / D, vz / D, (frame.origin[2] + (nz * T) / 2 + D / 2) / D], inside: [inside(T + 15), inside(-15)] });
  }
  return out;
}
