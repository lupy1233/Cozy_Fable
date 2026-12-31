import { production } from '@marketplace/pricing';
import { isFront, type ViewerBoard } from './viewer-model';

/* Productie — rosturile dintre fronturi: doua usi vecine se vad ca doua usi fiindca intre ele e un gol intunecat. Se gasesc
   din cutiile placilor (nu sunt in model si nu adauga nimic la el). */

/* ordinea laturilor in uniforma uGap (si in masca de cant din aInfo) */
export const EDGE_ORDER = ['W1', 'W2', 'L1', 'L2'] as const;
/* doua fronturi mai apropiate de atat fac un rost; mai departe se vede ce e intre ele */
export const JOINT_MAX = 8;

type Box = Pick<production.Box3, 'min' | 'max'>;
/** cutia `other` sta langa `own`, in acelasi plan, in directia data (axa si sensul ei), la cel mult un rost distanta */
export function facesAcross(own: Box, other: Box, axis: number, up: boolean): boolean {
  const gap = up ? other.min[axis] - own.max[axis] : own.min[axis] - other.max[axis];
  return gap > -1 && gap <= JOINT_MAX && [0, 1, 2].every((i) => i === axis || Math.min(own.max[i], other.max[i]) - Math.max(own.min[i], other.min[i]) > 1);
}
/** doua foi in unghi drept (usa pliata a coltului) nu au un rost in planul lor, dar printre ele se vede corpul: cat trebuie prelungita
 *  prima (`own`, cu fata pe axa `n`) de-a lungul axei `across` ca sa ajunga in spatele celeilalte; null = nu se intalnesc in colt */
export function cornerReach(own: Box, other: Box, n: number, across: number): { up: boolean; reach: number } | null {
  const along = 3 - n - across, up = other.min[across] + other.max[across] > own.min[across] + own.max[across];
  const gap = up ? other.min[across] - own.max[across] : own.min[across] - other.max[across], step = Math.min(Math.abs(other.min[n] - own.max[n]), Math.abs(own.min[n] - other.max[n]));
  if (gap <= -1 || gap > JOINT_MAX || step > JOINT_MAX || Math.min(own.max[along], other.max[along]) - Math.max(own.min[along], other.min[along]) <= 1) return null;
  return { up, reach: up ? other.max[across] - own.max[across] : own.min[across] - other.min[across] };
}
export interface FrontJoint { board: number; /** indicele in EDGE_ORDER */ edge: number; /** frontul vecin */ next: number }
export function frontJoints(boards: readonly ViewerBoard[]): FrontJoint[] {
  const fronts = boards.filter((b) => isFront(b.part.kind));
  return fronts.flatMap((b) => EDGE_ORDER.flatMap((id, edge) => {
    const n = production.axisVector(production.faceNormal(b.frame, id)), axis = n.findIndex((x) => Math.abs(x) > 0.5);
    const next = fronts.find((o) => o !== b && facesAcross(b.box, o.box, axis, n[axis] > 0));
    return next ? [{ board: b.index, edge, next: next.index }] : [];
  }));
}

/* fundul inchis al rostului: privit drept din fata, printre doua usi s-ar vedea corpul alb din spate. Umple rostul, cu 2 mm in
   spatele fetei fronturilor, si exista doar cat timp amandoua sunt inchise */
const STRIP = { behind: 2, deep: 8 } as const;
export interface JointStrip { boards: [number, number]; /** mijlocul si marimile, in mm, cu corpul inchis */ at: [number, number, number]; size: [number, number, number] }
export function jointStrips(boards: readonly ViewerBoard[], joints: readonly FrontJoint[] = frontJoints(boards)): JointStrip[] {
  const axisOf = (v: readonly number[]) => v.findIndex((x) => Math.abs(x) > 0.5), outOf = (b: ViewerBoard) => production.axisVector(production.faceNormal(b.frame, 'B'));
  const strip = (own: ViewerBoard, other: ViewerBoard, across: number, from: number, to: number, face: number): JointStrip[] => {
    if (to - from < 0.3) return [];
    const out = outOf(own), n = axisOf(out), along = 3 - across - n, a = Math.max(own.box.min[along], other.box.min[along]), b = Math.min(own.box.max[along], other.box.max[along]);
    const at: JointStrip['at'] = [0, 0, 0], size: JointStrip['size'] = [0, 0, 0];
    at[across] = (from + to) / 2; size[across] = to - from;
    at[along] = (a + b) / 2; size[along] = b - a;
    at[n] = face - out[n] * (STRIP.behind + STRIP.deep / 2); size[n] = STRIP.deep;
    return [{ boards: [own.index, other.index], at, size }];
  };
  const flat = joints.filter((j) => j.board < j.next).flatMap(({ board, edge, next }) => {
    const own = boards[board], other = boards[next], across = axisOf(production.axisVector(production.faceNormal(own.frame, EDGE_ORDER[edge]))), out = outOf(own), n = axisOf(out);
    const [lo, hi] = own.box.min[across] < other.box.min[across] ? [own, other] : [other, own];
    return strip(own, other, across, lo.box.max[across], hi.box.min[across], out[n] > 0 ? Math.min(own.box.max[n], other.box.max[n]) : Math.max(own.box.min[n], other.box.min[n]));
  });
  const fronts = boards.filter((b) => isFront(b.part.kind));
  const corners = fronts.flatMap((own, i) => fronts.slice(i + 1).flatMap((other) => {
    const out = outOf(own), n = axisOf(out), across = axisOf(outOf(other)), meet = n === across ? null : cornerReach(own.box, other.box, n, across);
    if (!meet) return [];
    const edge = meet.up ? own.box.max[across] : own.box.min[across], end = edge + (meet.up ? 1 : -1) * (meet.reach - 1);
    return strip(own, other, across, Math.min(edge, end), Math.max(edge, end), out[n] > 0 ? own.box.max[n] : own.box.min[n]);
  }));
  return [...flat, ...corners];
}
