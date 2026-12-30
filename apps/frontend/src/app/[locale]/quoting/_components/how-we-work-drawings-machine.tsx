'use client';

import type { ReactNode } from 'react';
import { PROBE } from './how-we-work-drawings-geometry';
import { Arrow, Board, Bore, C, Choice, columns, Dim, Hole, Label, Lens, W, widthOf, type Scene, type Sheet } from './how-we-work-drawings-kit';

// Utilajele: cea mai mica si cea mai mare piesa, burghiele, adancimile, programele MPR, ambele fete dintr-o trecere.
const { G } = PROBE;

/* burghiul vazut din lateral; (x, y) = varful lui */
function Bit({ x, y, d, length, to, on = false }: { x: number; y: number; d: number; length: number; to: 'u' | 'd' | 'l' | 'r'; on?: boolean }) {
  const deg = { u: 0, r: 90, d: 180, l: 270 }[to], r = d / 2, color = on ? C.accent : C.metalLine, body = `M0 0L${r} ${r * 0.8}V${length}H${-r}V${r * 0.8}z`, turns = Math.max(1, Math.floor((length * 0.65 - r) / Math.max(5, d * 0.7)));
  return (
    <g transform={`translate(${x} ${y}) rotate(${deg})`}>
      <path d={body} fill={C.paper} /><path d={body} fill={on ? C.lit : C.metal} stroke={color} strokeWidth={1} strokeLinejoin="round" />
      {Array.from({ length: turns }, (_, i) => { const at = r + 2 + ((length * 0.65 - r) * i) / turns; return <line key={i} x1={-r} y1={at + d * 0.35} x2={r} y2={at} stroke={color} strokeWidth={0.9} />; })}
      <rect x={-r - 3} y={length} width={d + 6} height={7} rx={1.5} fill={on ? C.lit : C.metal} stroke={color} strokeWidth={1} />
    </g>
  );
}

const Round = ({ x, y, r, text, at, on }: { x: number; y: number; r: number; text: string; at: number; on: boolean }) => <g data-lit={on || undefined}><Hole x={x} y={y} r={r} on={on} /><Label x={x} y={at} text={text} ink={on} size={11} /></g>;

/* semnul fiecarui utilaj, intr-un patrat de 28 cu centrul in (0, 0) */
const SIGNS: Record<'saw' | 'bander' | 'drill', ReactNode> = {
  saw: (
    <g>
      <polygon points={Array.from({ length: 28 }, (_, i) => { const a = (i * Math.PI) / 14, r = i % 2 ? 10.5 : 14; return `${(Math.cos(a) * r).toFixed(1)},${(Math.sin(a + (i % 2 ? 0 : 0.1)) * r).toFixed(1)}`; }).join(' ')} fill={C.metal} stroke={C.metalLine} strokeWidth={1} strokeLinejoin="round" />
      <circle r={3} fill={C.paper} stroke={C.metalLine} strokeWidth={1} />
    </g>
  ),
  bander: (
    <g fill="none" stroke={C.metalLine}>
      <circle cx={-3} cy={-3} r={10} strokeWidth={5} opacity={0.55} /><circle cx={-3} cy={-3} r={12.5} strokeWidth={1} /><circle cx={-3} cy={-3} r={7.5} strokeWidth={1} />
      <path d="M-3 9.6H16" strokeWidth={2.4} /><rect x={2} y={10.8} width={14} height={4} fill={C.cut} strokeWidth={0.8} />
    </g>
  ),
  drill: <Bit x={0} y={13} d={8} length={20} to="d" />,
};
export function minPartScene(s: Sheet): Scene {
  const all = [['saw', 'machine.cutLengthMm', 'machine.cutWidthMm'], ['bander', 'machine.bandLengthMm', 'machine.bandWidthMm'], ['drill', 'machine.minLengthMm', 'machine.minWidthMm']] as const;
  const active = all.find(([, l, w]) => s.on(l, w)) ?? all[0], k = Math.min(0.44, 64 / Math.max(1, ...all.map(([, l]) => s.mm(l))), 48 / Math.max(1, ...all.map(([, , w]) => s.mm(w))));
  return {
    height: 160,
    alt: s.t('alt.machine.minPartMm', { machine: s.t(`words.machine.${active[0]}`), length: s.text(active[1]), width: s.text(active[2]) }),
    body: all.map(([kind, length, width], i) => {
      const cx = 50 + i * 108, on = s.on(length, width), l = s.mm(length) * k, w = s.mm(width) * k, x = cx - l / 2 - (on ? 14 : 0), y = 70;
      return (
        <g key={kind}>
          <g transform={`translate(${cx} 20)`}>{SIGNS[kind]}</g>
          <Label x={cx} y={48} text={s.t(`words.machine.${kind}`)} ink={on} size={11} />
          <Board x={x} y={y} w={Math.max(l, 1)} h={Math.max(w, 1)} fill="cut" on={on} />
          {on ? (
            <>
              <Dim axis="x" a={x} b={x + l} at={y + w + 17} from={y + w} text={s.text(length)} on={s.on(length)} under />
              <Dim axis="y" a={y} b={y + w} at={x + l + 9} from={x + l} text={s.text(width)} on={s.on(width)} beside />
            </>
          ) : <Label x={cx} y={y + w + 14} text={`${s.text(length)} × ${s.text(width)}`} size={11} />}
        </g>
      );
    }),
  };
}

export function maxDrillScene(s: Sheet): Scene {
  const length = 'machine.maxLengthMm', width = 'machine.maxWidthMm', thick = 'machine.maxThicknessMm', k = Math.min(0.064, 174 / s.mm(length), 118 / s.mm(width)), x = 66, y = 22, w = s.mm(length) * k, h = s.mm(width) * k, z = 0.7, t = s.mm(thick) * z;
  return {
    height: 196,
    alt: s.t('alt.machine.maxDrillMm', { length: s.text(length), width: s.text(width), thickness: s.text(thick) }),
    body: (
      <>
        <Board x={x} y={y} w={w} h={h} fill="cut" on={s.on(length, width)} />
        {[[0.04, 0.12], [0.04, 0.5], [0.04, 0.88], [0.96, 0.12], [0.96, 0.5], [0.96, 0.88], [0.35, 0.3], [0.65, 0.3]].map(([a, b]) => <Hole key={`${a}${b}`} x={x + w * a!} y={y + h * b!} r={2} />)}
        {/* capatul placii, marit */}
        <Lens from={[x + w - 6, y + h * 0.5 - 7, 12, 14]} to={[252, 22, 84, 128]} note={s.t('zoom', { n: s.fmt(Math.round(z / k)) })}>
          <Board x={294 - t / 2} y={0} w={t} h={106} fill="cut" on={s.on(thick)} />
          <Dim axis="x" a={294 - t / 2} b={294 + t / 2} at={120} from={106} text={s.text(thick)} on={s.on(thick)} under />
        </Lens>
        <Dim axis="x" a={x} b={x + w} at={y + h + 19} from={y + h} text={s.text(length)} on={s.on(length)} />
        <Dim axis="y" a={y} b={y + h} at={24} from={x} text={s.text(width)} on={s.on(width)} />
      </>
    ),
  };
}

export function bitsScene(s: Sheet): Scene {
  const groups = [['face', 'machine.drills'], ['edge', 'machine.edgeDrills']] as const, limits = [1, 60] as const;
  const lists = groups.map(([, path]) => [...new Set(s.list(path))].sort((a, b) => a - b).slice(0, 24)), many = Math.max(...lists.map((l) => l.length)) > 12, k = many ? 0.5 : 1;
  let y = 8;
  const body = groups.map(([kind, path], g) => {
    const lit = s.on(path), rows: { d: number; r: number; x: number; w: number; text: string }[][] = [[]];
    let x = 8;
    for (const d of lists[g]!) {
      const r = Math.max(1.2, (Math.min(limits[1], Math.max(limits[0], d)) * k) / 2), text = s.fmt(d), w = Math.max(2 * r, widthOf(text) + 4) + 7;
      if (x + w > W - 6) { rows.push([]); x = 8; }
      rows[rows.length - 1]!.push({ d, r, x: x + w / 2, w, text });
      x += w;
    }
    const top = y, drawn = rows.map((row, n) => {
      const tall = Math.max(...row.map((b) => b.r)), cy = y + 22 + tall;
      y += 2 * tall + 26;
      return row.map((b) => <Round key={`${n}${b.d}`} x={b.x} y={cy} r={b.r} text={b.text} at={cy + tall + 11} on={lit} />);
    });
    y += 24;
    return <g key={kind}><Label x={8} y={top + 6} text={s.t(`words.bits.${kind}`)} anchor="start" ink={lit} size={11} />{drawn}</g>;
  });
  return { height: Math.ceil(y - 4), alt: s.t('alt.machine.bits', { face: lists[0]!.map(s.fmt).join('; '), edge: lists[1]!.map(s.fmt).join('; ') }), body };
}

export function depthsScene(s: Sheet): Scene {
  const through = 'machine.throughMm', edge = 'machine.edgeDepthMm', a = 4, t = G * a, x = 16, y = 56, past = s.mm(through) * a, d = 8 * a * 0.8, b = 1.6, ex = 196, ey = 78, deep = s.mm(edge) * b, thick = G * b * 1.4;
  return {
    height: 184,
    alt: s.t('alt.machine.depths', { through: s.text(through), edge: s.text(edge) }),
    body: (
      <>
        {/* burghiul trece prin placa si iese putin pe dedesubt */}
        <Label x={76} y={11} text={s.t('words.throughHole')} ink={s.on(through)} size={11} />
        <Board x={x} y={y} w={120} h={t} torn="lr" fill="cut" />
        <rect x={x + 40 - d / 2} y={y} width={d} height={t} fill={C.paper} stroke={C.ink} strokeWidth={1.1} />
        <Bit x={x + 40} y={y + t + past} d={d - 3} length={t + past + 22} to="d" on={s.on(through)} />
        <Dim axis="y" a={y + t} b={y + t + past} at={x + 84} from={[x + 84, x + 40]} text={s.text(through)} on={s.on(through)} beside />
        <Label x={x + 88} y={y + t / 2} text={s.t('words.board')} flat size={11} />
        {/* gaura din capatul placii */}
        <Label x={262} y={11} text={s.t('words.edgeHole')} ink={s.on(edge)} size={11} />
        <Board x={ex} y={ey - thick / 2} w={W - 6 - ex} h={thick} torn="r" fill="cut" />
        <Bore x={ex} y={ey - 6.5} w={Math.min(deep, W - 14 - ex)} h={13} on={s.on(edge)} />
        <Bit x={ex + Math.min(deep, W - 14 - ex)} y={ey} d={10} length={Math.min(deep, W - 14 - ex) + 16} to="r" on={s.on(edge)} />
        <Dim axis="x" a={ex} b={ex + Math.min(deep, W - 14 - ex)} at={ey + thick / 2 + 20} from={ey + thick / 2} text={s.text(edge)} on={s.on(edge)} />
        <Label x={262} y={ey + thick / 2 + 44} text={s.t('words.atMostWord')} size={11} />
      </>
    ),
  };
}

export function dialectScene(s: Sheet): Scene {
  const path = 'machine.dialect', chosen = s.pick(path), l = s.fmt(s.k.sizes.baseH - (s.k.carcass.bottom === 'UNDER_SIDES' ? G : 0)), w = s.fmt(s.k.sizes.baseD), t = s.fmt(G);
  const lines = { STANDARD: [`LA="${l}"`, `BR="${w}"`, `DI="${t}"`], WEEKE: [`l="${l}"`, `w="${w}"`, `t="${t}"`, 'LA="l"', 'BR="w"', 'DI="t"'] } as const;
  return {
    height: 186,
    alt: s.t('alt.machine.dialect', { answer: s.t(`words.dialect.${chosen}`), length: l, width: w }),
    body: (['STANDARD', 'WEEKE'] as const).map((kind, i) => {
      const box = columns(2, 3, 180)[i]!, on = kind === chosen, lit = on && s.on(path), x = box[0] + 24, y = box[1] + 14;
      return (
        <Choice key={kind} box={box} name={s.t(`words.dialect.${kind}`)} chosen={on} lit={lit}>
          <path d={`M${x} ${y}h100l16 16v106h-116z`} fill={C.paper} stroke={lit ? C.accent : C.line} strokeWidth={1.2} strokeLinejoin="round" /><path d={`M${x + 100} ${y}v16h16`} fill="none" stroke={lit ? C.accent : C.line} strokeWidth={1} />
          {lines[kind].map((line, n) => <Label key={line} x={x + 12} y={y + (kind === 'WEEKE' ? 16 : 34) + n * (kind === 'WEEKE' ? 18 : 26)} text={line} mono anchor="start" size={kind === 'WEEKE' ? 11 : 12} ink={kind === 'STANDARD' || n < 3} flat />)}
        </Choice>
      );
    }),
  };
}

/* placa in sectiune, cu gaurile de pe cele doua fete; `inside` = unde e fata dinauntru */
function Drilled({ x, y, w, h, inside }: { x: number; y: number; w: number; h: number; inside: 'u' | 'd' | null }) {
  return (
    <>
      <Board x={x} y={y} w={w} h={h} torn="lr" fill="cut" />
      {inside && <line x1={x + 1} y1={inside === 'u' ? y : y + h} x2={x + w - 1} y2={inside === 'u' ? y : y + h} stroke={C.accent} strokeWidth={3} />}
    </>
  );
}
export function passesScene(s: Sheet): Scene {
  const once = 'machine.onePass', down = 'machine.insideDown', path = s.on(down) ? down : once, chosen = s.yes(path);
  const key = path === once ? (chosen ? 'one' : 'two') : chosen ? 'down' : 'up';
  return {
    height: 192,
    alt: s.t(path === once ? 'alt.machine.onePass' : 'alt.machine.insideDown', { answer: s.t(`words.passes.${key}`) }),
    body: ([true, false] as const).map((yes, i) => {
      const box = columns(2, 3, 186)[i]!, on = yes === chosen, lit = on && s.on(path), x = box[0] + 14, w = box[2] - 28, mid = x + w / 2, y = box[1] + 58;
      return (
        <Choice key={String(yes)} box={box} name={s.t(`words.passes.${path === once ? (yes ? 'one' : 'two') : yes ? 'down' : 'up'}`)} chosen={on} lit={lit}>
          {path === once ? yes ? (
            <>
              <Drilled x={x} y={y} w={w} h={34} inside={null} />
              <Bore x={mid - 35} y={y} w={10} h={20} /><Bore x={mid + 25} y={y + 14} w={10} h={20} />
              <Bit x={mid - 30} y={y + 20} d={8} length={36} to="d" on={lit} /><Bit x={mid + 30} y={y + 14} d={8} length={36} to="u" on={lit} />
            </>
          ) : (
            <>
              <Drilled x={x} y={box[1] + 36} w={w} h={22} inside={null} />
              <Bore x={mid - 35} y={box[1] + 36} w={10} h={13} /><Bit x={mid - 30} y={box[1] + 49} d={8} length={24} to="d" on={lit} />
              <path d={`M${mid + 6} ${box[1] + 66}a9 9 0 1 1 -12 0`} fill="none" stroke={lit ? C.accent : C.ink} strokeWidth={1.6} /><Arrow x1={mid - 3} y1={box[1] + 69} x2={mid - 9} y2={box[1] + 62} on={lit} />
              <Drilled x={x} y={box[1] + 118} w={w} h={22} inside={null} />
              <Bore x={mid - 35} y={box[1] + 127} w={10} h={13} /><Bore x={mid + 25} y={box[1] + 118} w={10} h={13} /><Bit x={mid + 30} y={box[1] + 131} d={8} length={24} to="d" on={lit} />
            </>
          ) : (
            <>
              <Drilled x={x} y={y + 4} w={w} h={34} inside={yes ? 'd' : 'u'} />
              {[-42, 0, 42].map((dx) => <Bore key={dx} x={mid + dx - 4} y={yes ? y + 20 : y + 4} w={8} h={18} />)}
              <Label x={mid} y={yes ? y + 54 : y - 12} text={s.t('words.insideFace')} size={11} ink />
              <Board x={box[0] + 8} y={yes ? y + 66 : y + 42} w={box[2] - 16} h={7} fill="metal" thin />
            </>
          )}
        </Choice>
      );
    }),
  };
}
