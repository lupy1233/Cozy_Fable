import type { production } from '@marketplace/pricing';
import { drawerSides } from './drawer-sides';
import type { ViewerModel } from './viewer-model';

/* Productie — legenda prelucrarilor: gaurile si feroneria care fac aceeasi prindere au un singur rand, o culoare si un semn.
   Culoarea nu e singura diferenta: fiecare rand are semnul lui, iar in 3D piesele au forme diferite. */

export const GROUP_IDS = ['CAM', 'CONFIRMAT', 'SEEN_JOINT', 'RAFIX', 'DOWEL', 'SHELF_PIN', 'HINGE', 'RUNNER', 'DRAWER_SIDE', 'HANDLE', 'RAIL', 'LEG', 'LIFT', 'HANGER', 'MARK', 'GROOVE', 'OTHER'] as const;
export type GroupId = (typeof GROUP_IDS)[number];

export const GROUP_COLORS: Record<GroupId, string> = {
  CAM: '#d4501c', CONFIRMAT: '#7a3fa3', DOWEL: '#a56a1f', SHELF_PIN: '#0b857a', HINGE: '#2360c4', RUNNER: '#2c8a38', DRAWER_SIDE: '#7c8ea3', HANDLE: '#c02578',
  RAIL: '#4f6478', LEG: '#5a5148', LIFT: '#0089ad', HANGER: '#7d7a00', GROOVE: '#8a5a3c', OTHER: '#6f6f6f', SEEN_JOINT: '#8c1127', RAFIX: '#1a2f7a', MARK: '#1d1d1d',
};

const OF_PURPOSE: Record<production.HolePurpose, GroupId> = {
  CAM: 'CAM', CAM_BOLT_EDGE: 'CAM', CAM_BOLT_FACE: 'CAM', CONFIRMAT_FACE: 'CONFIRMAT', CONFIRMAT_EDGE: 'CONFIRMAT', DOWEL_FACE: 'DOWEL', DOWEL_EDGE: 'DOWEL',
  SHELF_PIN: 'SHELF_PIN', HINGE_CUP: 'HINGE', HINGE_SCREW: 'HINGE', HINGE_PLATE: 'HINGE', RUNNER: 'RUNNER', HANDLE: 'HANDLE', RAIL: 'RAIL', LEG: 'LEG',
  LIFT: 'LIFT', HANGER: 'HANGER', OTHER: 'OTHER', SEEN_CUP: 'SEEN_JOINT', SEEN_SCREW: 'SEEN_JOINT', RAFIX_HOUSING: 'RAFIX', RAFIX_BOLT: 'RAFIX', MARK: 'MARK',
};
const OF_HARDWARE: Record<production.HardwareKind, GroupId> = {
  CAM: 'CAM', CAM_BOLT: 'CAM', CONFIRMAT: 'CONFIRMAT', DOWEL: 'DOWEL', SHELF_PIN: 'SHELF_PIN', HINGE: 'HINGE', HINGE_PLATE: 'HINGE', RUNNER: 'RUNNER',
  HANDLE: 'HANDLE', LEG: 'LEG', RAIL: 'RAIL', LIFT: 'LIFT', HANGER: 'HANGER', SEEN_JOINT: 'SEEN_JOINT', RAFIX: 'RAFIX',
};
export const groupOfPurpose = (p: production.HolePurpose): GroupId => OF_PURPOSE[p] ?? 'OTHER';
export const groupOfHardware = (k: production.HardwareKind): GroupId => OF_HARDWARE[k] ?? 'OTHER';
export const groupOfOp = (o: production.MachiningOp): GroupId => (o.kind === 'GROOVE' ? 'GROOVE' : groupOfPurpose(o.purpose));

export interface LegendEntry {
  id: GroupId;
  color: string;
  /** gaurile (sau canalele) din tot corpul */
  bores: number;
  /** piesele de feronerie; perechile de aceeasi prindere (excentric + bolt, balama + placuta) se numara o data */
  pieces: number;
  /** piese al caror loc e orientativ: gaurile lor nu sunt in program */
  indicative: number;
}

/* a doua piesa a aceleiasi prinderi: nu se numara inca o data */
const SECOND: ReadonlySet<production.HardwareKind> = new Set(['CAM_BOLT', 'HINGE_PLATE']);

export function legendFor(model: Pick<ViewerModel, 'cabinet' | 'boards' | 'hardware'>): LegendEntry[] {
  const map = new Map<GroupId, LegendEntry>();
  const entry = (id: GroupId) => { let e = map.get(id); if (!e) { e = { id, color: GROUP_COLORS[id], bores: 0, pieces: 0, indicative: 0 }; map.set(id, e); } return e; };
  for (const b of model.boards) for (const o of b.part.ops) entry(groupOfOp(o)).bores += 1;
  for (const { item } of model.hardware) {
    const e = entry(groupOfHardware(item.kind));
    if (SECOND.has(item.kind)) continue;
    e.pieces += 1;
    if (item.drilled === false) e.indicative += 1;
  }
  /* laterala metalica vine cu sertarul cumparat: are rand in legenda, dar nu se numara (nu e o piesa a corpului) */
  if (drawerSides(model).length) entry('DRAWER_SIDE');
  return GROUP_IDS.map((id) => map.get(id)).filter((e): e is LegendEntry => !!e);
}
