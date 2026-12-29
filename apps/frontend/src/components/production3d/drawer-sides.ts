import type { production } from '@marketplace/pricing';
import { unionBox, type Vec3, type ViewerModel } from './viewer-model';

/* Productie — lateralele metalice ale sertarelor din sistem cumparat (tandembox). Vin gata facute cu glisiera, deci nu sunt
   placi si nu au gauri; fara ele sertarul deschis ar parea neterminat. Se deduc din fundul si din spatele cutiei si nu
   schimba nicio lista si niciun numar. */

/* grosimea obisnuita a peretelui dublu */
export const DRAWER_SIDE_MM = 13;
export interface DrawerSide { drawer: number; side: -1 | 1; center: Vec3; height: number; length: number; /** placa impreuna cu care se misca */ carrier: number }

/** inalta cat spatele cutiei, lunga cat fundul ei */
export function drawerSides(model: Pick<ViewerModel, 'cabinet' | 'boards'>): DrawerSide[] {
  return model.cabinet.drawers.flatMap((d) => {
    if (d.system !== 'BOX_SYSTEM') return [];
    const own = model.boards.filter((b) => b.drawer === d.index), of = (kind: production.BoardKind) => own.filter((b) => b.part.kind === kind);
    const bottom = of('BOX_BOTTOM')[0], back = of('BOX_BACK')[0];
    if (!bottom || !back || of('BOX_SIDE').length) return [];
    const box = unionBox([bottom.box, back.box]), length = Math.round(bottom.box.max[2] - bottom.box.min[2]), height = Math.round(box.max[1] - box.min[1]);
    return ([-1, 1] as const).map((side): DrawerSide => ({
      drawer: d.index, side, height, length, carrier: bottom.index,
      center: [side < 0 ? bottom.box.min[0] - DRAWER_SIDE_MM / 2 : bottom.box.max[0] + DRAWER_SIDE_MM / 2, (box.min[1] + box.max[1]) / 2, (bottom.box.min[2] + bottom.box.max[2]) / 2],
    }));
  });
}
