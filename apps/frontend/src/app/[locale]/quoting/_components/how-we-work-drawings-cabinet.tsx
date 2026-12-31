'use client';

import { PROBE } from './how-we-work-drawings-geometry';
import { C, Edge, Solid, spot, type Fill, type Sheet, type View } from './how-we-work-drawings-kit';

// Corpul de proba vazut in spatiu, din fata si putin din dreapta sus, cu piesa aleasa aprinsa. Cotele si felul in care se imbina
// placile vin din regulile firmei.
const { G, W } = PROBE;
export type CabinetPart = 'side' | 'bottom' | 'rail' | 'top' | 'topOver' | 'shelf' | 'divider' | 'plinth' | 'panel' | 'filler' | 'door';
export interface CabinetProps {
  v: View;
  s: Sheet;
  lit?: CabinetPart | null;
  top?: 'rail' | 'top' | 'topOver';
  with?: readonly CabinetPart[];
  h?: number;
  w?: number;
  /** muchiile din fata cu cant, aprinse */
  bands?: boolean;
}
export function Cabinet({ v, s, lit = null, top = 'rail', with: parts = [], h: H = s.k.sizes.baseH, w = W, bands = false }: CabinetProps) {
  const D = s.k.sizes.baseD, has = (p: CabinetPart) => parts.includes(p) || p === lit, on = (p: CabinetPart) => p === lit;
  const under = s.k.carcass.bottom === 'UNDER_SIDES', over = top === 'topOver', leg = s.k.legs.kitchenMm, foot = has('plinth');
  const from = under ? G : 0, sideH = H - from - (over ? G : 0), rail = s.k.carcass.railWidthMm, shelfY = Math.round(H * 0.5), inner = w - 2 * G, stop = has('divider') ? (inner - G) / 2 : inner;
  const board = (p: CabinetPart, box: readonly [number, number, number, number, number, number], fill: Fill = 'seen') => { const [x, y, z, bw, bh, d] = box; return <Solid v={v} x={x} y={y} z={z} w={bw} h={bh} d={d} fill={fill} on={on(p)} thin />; };
  const back = [spot(v, G, G, D), spot(v, w - G, G, D), spot(v, w - G, H - (top === 'rail' ? 0 : G), D), spot(v, G, H - (top === 'rail' ? 0 : G), D)].map((q) => q.join(',')).join(' ');
  return (
    <g>
      {foot && [60, w - 60].map((x) => <Solid key={x} v={v} x={x - 20} y={-leg} z={D - 120} w={40} h={leg} d={40} fill="metal" thin />)}
      {foot && board('plinth', [0, -leg, s.k.plinth.setbackKitchenMm, w, leg - s.k.plinth.shortMm, G], 'front')}
      {board('bottom', [under ? 0 : G, 0, 0, under ? w : inner, G, D])}
      {board('side', [0, from, 0, G, sideH, D])}
      <polygon points={back} fill={C.paper} stroke={C.line} strokeWidth={0.5} />
      {has('shelf') && board('shelf', [G, shelfY, s.k.shelves.frontMm, stop, G, D - s.k.shelves.frontMm])}
      {has('divider') && board('divider', [G + (inner - G) / 2, G, 0, G, H - 2 * G, D])}
      {has('divider') && has('shelf') && board('shelf', [G + (inner - G) / 2 + G, shelfY, s.k.shelves.frontMm, (inner - G) / 2, G, D - s.k.shelves.frontMm])}
      {top === 'rail' && board('rail', [G, H - G, D - rail, inner, G, rail])}
      {top === 'rail' && board('rail', [G, H - G, 0, inner, G, rail])}
      {top === 'top' && board('top', [G, H - G, 0, inner, G, D])}
      {board('side', [w - G, from, 0, G, sideH, D])}
      {over && board('topOver', [0, H - G, 0, w, G, D])}
      {has('panel') && board('panel', [w, 0, -G - s.k.panels.overFrontMm, G, H, D + G + s.k.panels.overFrontMm], 'front')}
      {has('filler') && board('filler', [w, 0, -G, 70, H, G], 'front')}
      {has('door') && board('door', [2, 2, -G, w - 4, H - 4, G], 'front')}
      {bands && (
        <>
          {([[[0, from, 0], [0, from + sideH, 0]], [[w - G / 2, from, 0], [w - G / 2, from + sideH, 0]], [[0, G / 2, 0], [w, G / 2, 0]], [[G, H - G / 2, 0], [w - G, H - G / 2, 0]], [[G, shelfY + G / 2, 0], [w - G, shelfY + G / 2, 0]]] as const).map(([a, b], i) => (
            <Edge key={i} v={v} from={i === 0 ? [G / 2, a[1], 0] : a} to={i === 0 ? [G / 2, b[1], 0] : b} width={3} />
          ))}
        </>
      )}
    </g>
  );
}
