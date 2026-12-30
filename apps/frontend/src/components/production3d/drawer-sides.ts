import type { production } from '@marketplace/pricing';
import { unionBox, type Vec3, type ViewerBoard, type ViewerHardware, type ViewerModel } from './viewer-model';

/* Productie — ce se vede la sertare in afara placilor: glisierele ascunse de sub cutia din placa si lateralele metalice.
   Lateralele metalice ale sertarelor din sistem cumparat (tandembox). Vin gata facute cu glisiera, deci nu sunt
   placi si nu au gauri; fara ele sertarul deschis ar parea neterminat. Se deduc din fundul si din spatele cutiei si nu
   schimba nicio lista si niciun numar. */

/* cutia firmei pe glisiere ascunse are fundul din placa groasa; la glisierele cu bile fundul e subtire */
const THICK_BOTTOM_MM = 12;
/** glisiera sertarului din placa, cand e una ascunsa: marginea de jos a lateralei cutiei si dosul fundului, fata de axul glisierei
    („-20|-9”), ca forma ei sa se aseze dupa cutie; null = celelalte glisiere */
export function underBox({ item }: ViewerHardware, boards: readonly ViewerBoard[]): string | null {
  if (item.kind !== 'RUNNER' || item.drawer === undefined) return null;
  const own = boards.filter((b) => b.drawer === item.drawer && b.part.codeKey !== undefined);
  const floor = own.find((b) => b.part.kind === 'BOX_BOTTOM' && b.part.thickness >= THICK_BOTTOM_MM), side = own.find((b) => b.part.kind === 'BOX_SIDE');
  return floor && side ? [side, floor].map((b) => Math.round((b.box.min[1] - item.position[1]) * 10) / 10).join('|') : null;
}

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
