'use client';

import { edgeCut, type production } from '@marketplace/pricing';
import { Cabinet, type CabinetPart } from './how-we-work-drawings-cabinet';
import { bandedEdges, PROBE, type EdgeKey } from './how-we-work-drawings-geometry';
import { Board, C, Dim, Edge, fitted, Label, Leader, Lens, Solid, spot, type Scene, type Sheet, type View } from './how-we-work-drawings-kit';

// Cantul: cat e de gros pe corp si pe fronturi, cat ia freza din muchie, ce muchii il primesc.
const { G } = PROBE;

/* muchia unei placi de 18, marita: placa, cantul lipit pe ea, grosimea lui */
function thicknessScene(s: Sheet, path: production.RuleKey, front: boolean): Scene {
  const k = 7, mm = s.mm(path), t = mm * k, lit = s.on(path), H = s.k.sizes.baseH, v: View = { x: 10, y: 172, s: fitted(0.16, [PROBE.W, H, s.k.sizes.baseD], 136, 164) }, x = 250, cy = 82, half = (G * k) / 2;
  const [ex, ey] = spot(v, PROBE.W - (front ? 2 : G / 2), H * (front ? 0.57 : 0.67), front ? -G : 0);
  const door = [[2, 2, -G], [PROBE.W - 2, 2, -G], [PROBE.W - 2, H - 2, -G], [2, H - 2, -G]] as const;
  return {
    height: 202,
    alt: s.t(front ? 'alt.bands.frontMm' : 'alt.bands.bodyMm', { value: s.text(path) }),
    body: (
      <>
        <Cabinet v={v} s={s} with={front ? ['door'] : ['shelf']} bands={!front} />
        {front && door.map((a, i) => <Edge key={i} v={v} from={a} to={door[(i + 1) % 4]!} width={3} />)}
        <Label x={v.x + 48} y={191} text={s.t(front ? 'words.door' : 'words.body')} />
        <Lens from={[ex - 7, ey - 7, 14, 14]} to={[180, 8, 154, 172]}>
          <Board x={x} y={cy - half} w={120} h={2 * half} fill="cut" torn="r" />
          <Board x={x - t} y={cy - half} w={t} h={2 * half} on={lit} fill="front" />
          <Label x={x + 42} y={cy} text={s.t('words.chipboard')} flat />
          <Label x={206} y={26} text={s.t('words.band')} on={lit} />
          <Leader x1={210} y1={36} x2={x - t / 2} y2={48} on={lit} />
          <Dim axis="x" a={x - t} b={x} at={cy + half + 17} from={cy + half} text={s.text(path)} on={lit} side="before" />
        </Lens>
        <Label x={257} y={191} text={s.t('words.edgeSection')} size={11} />
      </>
    ),
  };
}
export const bodyBandScene = (s: Sheet): Scene => thicknessScene(s, 'construction.bands.thinMm', false);
export const frontBandScene = (s: Sheet): Scene => thicknessScene(s, 'construction.bands.thickMm', true);

/* capatul unei placi in trei pasi: taiat, frezat, cantuit; linia intrerupta e cota finita */
export function premillScene(s: Sheet): Scene {
  const path = 'construction.bands.premillMm', k = 11, mill = s.mm(path) * k, thin = s.num('construction.bands.thinMm'), band = thin * k, lit = s.on(path), cut = edgeCut('0.4', { ...s.k, bands: { ...s.k.bands, thinMm: thin, premillMm: s.mm(path) } });
  const X = 238, raw = X - band, sawn = X - cut * k, rows = [30, 92, 154], tall = 34, left = 92;
  return {
    height: 202,
    alt: s.t('alt.bands.premillMm', { value: s.text(path), band: s.fmt(thin) }),
    body: (
      <>
        {(['sawn', 'milled', 'banded'] as const).map((step, i) => (
          <g key={step}>
            <Label x={10} y={rows[i]! + tall / 2 - 8} text={`${i + 1}`} anchor="start" ink />
            <Label x={10} y={rows[i]! + tall / 2 + 7} text={s.t(`words.steps.${step}`)} anchor="start" />
            <Board x={left} y={rows[i]!} w={(i === 0 ? sawn : raw) - left} h={tall} fill="cut" torn="l" />
          </g>
        ))}
        {mill > 0 && <rect x={raw} y={rows[1]} width={mill} height={tall} fill={lit ? C.lit : C.faint} stroke={lit ? C.accent : C.muted} strokeDasharray="3 2" strokeWidth={1.2} />}
        {/* freza */}
        <g stroke={C.metalLine} strokeWidth={1.1} opacity={mill > 0 ? 1 : 0.35}>
          <circle cx={Math.max(raw + mill, raw) + 21} cy={rows[1]! + tall / 2} r={16} fill={C.metal} />
          {Array.from({ length: 8 }, (_, i) => { const a = (i * Math.PI) / 4, cx = Math.max(raw + mill, raw) + 21, cy = rows[1]! + tall / 2; return <line key={i} x1={cx + Math.cos(a) * 10} y1={cy + Math.sin(a) * 10} x2={cx + Math.cos(a + 0.25) * 19} y2={cy + Math.sin(a + 0.25) * 19} />; })}
        </g>
        <Board x={raw} y={rows[2]!} w={band} h={tall} fill="front" />
        <line x1={X} y1={18} x2={X} y2={196} stroke={C.ink} strokeWidth={1} strokeDasharray="5 3" />
        <Label x={X + 8} y={12} text={s.t('words.finished')} anchor="start" size={11} />
        <Dim axis="x" a={raw} b={raw + mill} at={rows[1]! - 11} from={rows[1]} text={s.text(path)} on={lit} side="before" />
        <Dim axis="x" a={raw} b={X} at={rows[2]! - 11} from={rows[2]} text={s.fmt(thin)} side="before" />
      </>
    ),
  };
}

const PARTS = ['side', 'bottom', 'rail', 'top', 'topOver', 'shelf', 'divider', 'plinth', 'panel', 'filler', 'drawerBox'] as const;
type Side = 'top' | 'bottom' | 'left' | 'right';
interface Flat { w: number; h: number; at: Record<EdgeKey, Side>; names: Record<EdgeKey, string> }
/* piesa desenata singura. Culcata, muchia din fata e jos; plinta, masca de perete si cutia de sertar stau ca la locul lor */
const LYING: Flat = { w: 116, h: 74, at: { l1: 'bottom', l2: 'top', w1: 'left', w2: 'right' }, names: { l1: 'front', l2: 'back', w1: 'end', w2: 'end' } };
const FLAT: Partial<Record<(typeof PARTS)[number], Flat>> = {
  rail: { ...LYING, h: 34 },
  plinth: { w: 116, h: 28, at: { l1: 'left', l2: 'right', w1: 'bottom', w2: 'top' }, names: { l1: 'end', l2: 'end', w1: 'down', w2: 'up' } },
  filler: { w: 28, h: 90, at: { l1: 'left', l2: 'right', w1: 'bottom', w2: 'top' }, names: { l1: 'toCabinet', l2: 'toWall', w1: 'end', w2: 'end' } },
  drawerBox: { ...LYING, h: 46, at: { l1: 'top', l2: 'bottom', w1: 'left', w2: 'right' }, names: { l1: 'up', l2: 'down', w1: 'end', w2: 'end' } },
};
export function bandPlacesScene(s: Sheet): Scene {
  const key = (s.path?.startsWith('construction.bands.') ? s.path.slice('construction.bands.'.length) : 'side') as (typeof PARTS)[number], part = PARTS.includes(key) ? key : 'side';
  const path = `construction.bands.${part}` as production.RuleKey, place = s.pick(path), lit = s.on(path), box = part === 'drawerBox';
  const covered = part === 'bottom' && s.k.carcass.bottom === 'BETWEEN_SIDES', standing = part === 'plinth', edges = bandedEdges(place, covered, standing), size = fitted(0.165, [PROBE.W + 70, s.k.sizes.baseH + (part === 'plinth' ? s.k.legs.kitchenMm : 0), s.k.sizes.baseD], 150, 172), v: View = { x: 10, y: part === 'plinth' ? 184 - s.k.legs.kitchenMm * size : 178, s: size };
  const { w, h, at, names } = FLAT[part] ?? LYING, cx = part === 'filler' ? 242 : 254, cy = 84, x = cx - w / 2, y = cy - h / 2, t = 5;
  const strips: Record<Side, readonly [number, number, number, number]> = { bottom: [x, y + h, w, t], top: [x, y - t, w, t], left: [x - t, y, t, h], right: [x + w, y, t, h] };
  const answer = s.t(`words.place.${box || standing ? `box.${place}` : place}`);
  return {
    height: 202,
    alt: s.t('alt.bands.where', { part: s.t(`words.part.${part}`), place: answer }),
    body: (
      <>
        {box ? <DrawerBox v={{ x: 14, y: 140, s: 0.2 }} /> : <Cabinet v={v} s={s} lit={part as CabinetPart} top={part === 'top' ? 'top' : part === 'topOver' ? 'topOver' : 'rail'} with={part === 'divider' ? ['shelf'] : []} />}
        <Label x={66} y={193} text={s.t(`words.part.${part}`)} ink />
        <Board x={x} y={y} w={w} h={h} fill="cut" />
        {(['l1', 'l2', 'w1', 'w2'] as const).map((edge) => {
          const side = at[edge], [sx, sy, sw, sh] = strips[side], name = s.t(`words.edge.${names[edge]}`), wide = names[edge] === 'end' && h < 40 && (side === 'left' || side === 'right');
          return (
            <g key={edge}>
              {edges[edge] && <rect x={sx} y={sy} width={sw} height={sh} fill={lit ? C.accent : C.ink} data-band={side} />}
              {side === 'top' && <Label x={cx} y={y - 15} text={name} ink={edges[edge]} />}
              {side === 'bottom' && <Label x={cx} y={y + h + 16} text={name} ink={edges[edge]} />}
              {side === 'left' && !wide && <Label x={w < 40 ? x - t - 5 : x + 7} y={cy} text={name} anchor={w < 40 ? 'end' : 'start'} ink={edges[edge]} flat={w >= 40} />}
              {side === 'right' && !wide && <Label x={w < 40 ? x + w + t + 5 : x + w - 7} y={cy} text={name} anchor={w < 40 ? 'start' : 'end'} ink={edges[edge]} flat={w >= 40} />}
            </g>
          );
        })}
        <Label x={cx} y={184} text={answer} on={lit} ink />
        {covered && <Label x={cx} y={162} text={s.t('words.endsCovered')} size={11} />}
      </>
    ),
  };
}
/* cutia de sertar goala: muchiile de sus se vad */
function DrawerBox({ v }: { v: View }) {
  const w = 500, d = 480, h = 180;
  return (
    <g>
      <Solid v={v} x={0} y={0} z={d - G} w={w} h={h} d={G} fill="cut" thin />
      <Solid v={v} x={0} y={0} w={G} h={h} d={d} on thin />
      <Solid v={v} x={G} y={20} w={w - 2 * G} h={G} d={d - G} thin />
      <Solid v={v} x={w - G} y={0} w={G} h={h} d={d} on thin />
      <Solid v={v} x={G} y={0} w={w - 2 * G} h={h} d={G} fill="cut" thin />
    </g>
  );
}
