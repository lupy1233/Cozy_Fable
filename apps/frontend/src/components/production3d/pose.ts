import { production } from '@marketplace/pricing';
import { Matrix4, Vector3 } from 'three';
import { M } from './board-geometry';
import { isDrawerBox, isFront, type Vec3, type ViewerBoard, type ViewerModel, type ViewerMotion } from './viewer-model';

/* Productie — locul fiecarei placi in scena: cadrul ei (rotatie curata, niciodata oglindita), apoi deschiderea, apoi
   desfacerea. Desfacerea merge pe directia montajului: fata B a placii e cea din afara corpului, deci laturile ies lateral,
   capacul in sus, fundul in jos, spatele in spate si fronturile in fata, la orice forma de corp. */

export const vec = (d: production.AxisDir): Vector3 => new Vector3(...production.axisVector(d));

/** cadrul placii ca matrice (metri): coloanele sunt u, v, n */
export function frameMatrix(frame: production.PartFrame): Matrix4 {
  return new Matrix4().makeBasis(vec(frame.u), vec(frame.v), vec(frame.n)).setPosition(frame.origin[0] * M, frame.origin[1] * M, frame.origin[2] * M);
}

/** miscarea unui front la deschiderea `t` (0 inchis, 1 deschis) */
export function motionMatrix(m: Pick<ViewerMotion, 'type' | 'travel' | 'pivot' | 'angle'>, t: number): Matrix4 {
  if (m.type === 'SLIDE') return new Matrix4().makeTranslation(m.travel[0] * M * t, m.travel[1] * M * t, m.travel[2] * M * t);
  const a = ((m.angle * Math.PI) / 180) * t, [x, y, z] = m.pivot;
  const turn = m.type === 'ROTATE_X' ? new Matrix4().makeRotationX(a) : new Matrix4().makeRotationY(a);
  return new Matrix4().makeTranslation(x * M, y * M, z * M).multiply(turn).multiply(new Matrix4().makeTranslation(-x * M, -y * M, -z * M));
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const smooth = (x: number) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };

export interface ExplodeStep {
  /** deplasarea la 100 % (mm) */
  move: Vec3;
  /** a doua etapa, dupa ce sertarul a iesit intreg: piesele cutiei se despart */
  apart?: Vec3;
}

/** distantele desfacerii, dupa marimea corpului */
export function explodeScale(model: Pick<ViewerModel, 'cabinet'>): { out: number; up: number; down: number; back: number; front: number } {
  const { W, H, D } = model.cabinet, big = Math.max(W, H, D);
  return {
    out: clamp(0.3 * Math.max(W, D), 130, 420), up: clamp(0.2 * big, 110, 380), down: clamp(0.13 * big, 90, 240),
    back: clamp(0.55 * D, 110, 420), front: clamp(D + 90, 220, 800),
  };
}

const along = (d: production.AxisDir, by: number): Vec3 => { const v = production.axisVector(d); return [v[0] * by, v[1] * by, v[2] * by]; };

const RAFIX_LIFT_MM = 40;
/** directia si distanta pe care se desface o placa */
export function explodeStep(b: Pick<ViewerBoard, 'part' | 'frame' | 'drawer' | 'box' | 'motion'>, model: Pick<ViewerModel, 'cabinet' | 'boards'>): ExplodeStep {
  const s = explodeScale(model), { kind } = b.part, outside = production.opposite(b.frame.n), D = model.cabinet.D;
  if (b.drawer !== null && (isDrawerBox(kind) || kind === 'DRAWER_FRONT' || kind === 'PULLOUT_FRONT')) {
    /* sertarul iese intreg, apoi se desface; intre doua coloane, si deasupra usilor, piesele au loc doar cat rostul dintre ele */
    const right = production.axisVector(outside)[0] > 0, wall = right ? model.cabinet.W / 2 - b.box.max[0] : b.box.min[0] + model.cabinet.W / 2;
    const by = kind === 'BOX_SIDE' ? (wall > 60 ? 14 : 70) : kind === 'BOX_BOTTOM' ? (model.cabinet.doors.length ? 4 : 20) : kind === 'BOX_BACK' ? 60 : kind === 'BOX_FRONT' ? 70 : 190;
    return { move: [0, 0, s.front + 40], apart: along(outside, by) };
  }
  switch (kind) {
    case 'SIDE': case 'TABLE_LEG': case 'END_PANEL': return { move: along(outside, kind === 'END_PANEL' ? s.out * 1.5 : s.out) };
    case 'TOP': case 'RAIL': case 'TABLE_TOP': return { move: along(outside, s.up) };
    case 'BOTTOM': return { move: along(outside, s.down) };
    case 'BACK_PANEL': case 'BACK_BOARD': case 'TABLE_RAIL': return { move: along(outside, s.back) };
    case 'PLINTH': { const f = along(outside, s.front * 0.45); return { move: [f[0], -s.down * 1.35, f[2]] }; }
    /* in coltul in L cele doua bucati de polita s-ar taia in drum spre fata: urca */
    case 'SHELF': return { move: model.cabinet.shape === 'colt' ? [0, s.up / 2, 0] : [0, 0, D / 2] };
    /* polita prinsa cu Rafix se lasa de sus pe bolturi: vine din fata si putin de sus */
    case 'FIXED_SHELF': return { move: [0, b.part.ops.some((o) => o.kind === 'HOLE' && o.purpose === 'RAFIX_HOUSING') ? RAFIX_LIFT_MM : 0, D / 4] };
    case 'DIVIDER': return { move: [0, 0, 0] };
    case 'FILLER': return { move: along(outside, s.front * 0.7) };
    case 'FURNITURE': {
      /* piesele fara corp: de la mijloc spre afara, pe grosimea lor */
      const i = production.axisIndex(b.frame.n), all = model.boards.map((x) => (x.box.min[i] + x.box.max[i]) / 2);
      const mid = (Math.min(...all) + Math.max(...all)) / 2, half = Math.max(1, (Math.max(...all) - Math.min(...all)) / 2);
      const v: Vec3 = [0, 0, 0];
      v[i] = (((b.box.min[i] + b.box.max[i]) / 2 - mid) / half) * (i === 1 ? s.up : s.out);
      return { move: v };
    }
    default: {
      if (!isFront(kind) || model.boards.length < 2) return { move: [0, 0, 0] };
      /* usa franta a coltului: foile stau pe doua fete diferite si pleaca impreuna, pe diagonala, ca sa nu se taie */
      const sides = [...new Set(model.boards.filter((x) => x.motion >= 0 && x.motion === b.motion && isFront(x.part.kind)).map((x) => production.opposite(x.frame.n)))];
      if (sides.length < 2) return { move: along(outside, s.front) };
      return { move: sides.map((d) => along(d, s.front * 0.75)).reduce((v, a): Vec3 => [v[0] + a[0], v[1] + a[1], v[2] + a[2]]) };
    }
  }
}

/** deplasarea (mm) la desfacerea t (0…1) */
export function explodeOffset(step: ExplodeStep, t: number): Vec3 {
  if (!step.apart) return [step.move[0] * t, step.move[1] * t, step.move[2] * t];
  const a = smooth(t / 0.6), b = smooth((t - 0.5) / 0.5);
  return [step.move[0] * a + step.apart[0] * b, step.move[1] * a + step.apart[1] * b, step.move[2] * a + step.apart[2] * b];
}

/** matricea placii in scena: desfacere × deschidere × cadru; `lift` ridica tot, ca fundul sa nu intre in podea */
export function boardMatrix(frame: Matrix4, motion: Matrix4 | null, offset: Vec3, lift = 0): Matrix4 {
  const m = new Matrix4().makeTranslation(offset[0] * M, (offset[1] + lift) * M, offset[2] * M);
  if (motion) m.multiply(motion);
  return m.multiply(frame);
}
