'use client';

import type { production } from '@marketplace/pricing';
import { DOOR_AIR, PROBE } from './how-we-work-drawings-geometry';
import { Arrow, Board, C, Choice, columns, Dim, Eye, fitted, Floor, Label, Solid, spot, W, Wall, type Box, type Scene, type Sheet, type View } from './how-we-work-drawings-kit';

// Corpurile late si laturile care se vad: peretele de la mijloc, placa de sus, laterala la vedere, masca laterala, masca de perete.
const { G } = PROBE;

export function middleFromScene(s: Sheet): Scene {
  const path = 'construction.carcass.middleFromMm', lit = s.on(path), k = 0.1, t = 4, h = s.k.sizes.baseH * k, most = s.mm(path) * k, under = most < 90 ? 15 : 0, second = 10 + h + 32 + under;
  const cabinet = (y: number, w: number, middle: boolean) => {
    const x = W / 2 - w / 2, shelf = y + h * 0.5, stops = middle ? [[x + t, W / 2 - t / 2], [W / 2 + t / 2, x + w - t]] : [[x + t, x + w - t]];
    return (
      <>
        <Board x={x} y={y} w={w} h={h} fill="paper" />
        <Board x={x} y={y} w={t} h={h - t} fill="seen" /><Board x={x + w - t} y={y} w={t} h={h - t} fill="seen" />
        <Board x={x + t} y={y} w={w - 2 * t} h={t} fill="seen" /><Board x={x} y={y + h - t} w={w} h={t} fill="seen" />
        {stops.map(([a, b]) => <Board key={a} x={a!} y={shelf} w={b! - a!} h={t} fill="seen" />)}
        {middle && <Board x={W / 2 - t / 2} y={y + t} w={t} h={h - 2 * t} fill="cut" on={lit} />}
      </>
    );
  };
  return {
    height: second + h + 26 + under,
    alt: s.t('alt.carcass.middleFromMm', { value: s.text(path) }),
    body: (
      <>
        {cabinet(10, most - 6, false)}
        <Dim axis="x" a={W / 2 - most / 2 + 3} b={W / 2 + most / 2 - 3} at={10 + h + 16} from={10 + h} text={s.t('words.below', { value: s.text(path) })} under />
        {cabinet(second, most, true)}
        <Dim axis="x" a={W / 2 - most / 2} b={W / 2 + most / 2} at={second + h + 16} from={second + h} text={s.t('words.startingAt', { value: s.text(path) })} on={lit} under />
      </>
    ),
  };
}

/* corpul suspendat din lateral, cu usa ridicata de piston */
function LiftCabinet({ s, x, y }: { s: Sheet; x: number; y: number }) {
  const k = Math.min(0.15, 54 / s.k.sizes.wallD), d = s.k.sizes.wallD * k, h = 360 * k, angle = 24;
  return (
    <>
      <Wall x={x + d + 1} y1={y - 26} y2={y + h + 14} />
      <Board x={x} y={y} w={d} h={h} fill="seen" />
      <g transform={`rotate(${180 - angle} ${x} ${y})`}><Board x={x} y={y} w={4} h={h} fill="front" /></g>
      <line x1={x + d * 0.35} y1={y + h * 0.42} x2={x - Math.sin((angle * Math.PI) / 180) * h * 0.45} y2={y - Math.cos((angle * Math.PI) / 180) * h * 0.45} stroke={C.metalLine} strokeWidth={2.2} strokeLinecap="round" />
    </>
  );
}
function Chest({ x, y, w = 74, h = 56 }: { x: number; y: number; w?: number; h?: number }) {
  return (
    <>
      {[x + 5, x + w - 9].map((p) => <Board key={p} x={p} y={y + h} w={4} h={6} fill="metal" thin />)}
      <Board x={x} y={y} w={w} h={h} fill="seen" />
      {[0, 1, 2].map((i) => <g key={i}><Board x={x + 2} y={y + 3 + (i * (h - 4)) / 3} w={w - 4} h={(h - 4) / 3 - 1.6} fill="front" thin /><rect x={x + w / 2 - 8} y={y + 8 + (i * (h - 4)) / 3} width={16} height={2} rx={1} fill={C.ink} /></g>)}
      <Floor x1={x - 8} x2={x + w + 8} y={y + h + 6} />
    </>
  );
}
export function topPlaceScene(s: Sheet): Scene {
  const lift = 'construction.carcass.liftTop', low = 'construction.carcass.lowTop', path = s.on(low) ? low : lift, chosen = s.pick(path), isLow = path === low;
  return {
    height: 200,
    alt: s.t(isLow ? 'alt.carcass.lowTop' : 'alt.carcass.liftTop', { answer: s.t(`words.topPlace.${chosen}`) }),
    body: (
      <>
        <Label x={W / 2} y={11} text={s.t(isLow ? 'words.lowCabinet' : 'words.liftCabinet')} ink />
        {isLow ? <><Eye x={49} y={48} to="d" /><Chest x={12} y={84} /></> : <LiftCabinet s={s} x={36} y={96} />}
        {(['OVER_SIDES', 'BETWEEN_SIDES'] as const).map((kind, i) => {
          /* coltul de sus al corpului, din fata, la scara 1, cu mijlocul rupt */
          const [x, y, w, h]: Box = [104 + i * 119, 24, 114, 172], over = kind === 'OVER_SIDES', on = kind === chosen, lit = on && s.on(path);
          const L = x + 10, R = x + w - 10, top = y + 26, side = over ? top + G : top, a = over ? L : L + G, b = over ? R : R - G, mid = (L + R) / 2;
          return (
            <Choice key={kind} box={[x, y, w, h]} name={s.t(`words.topPlace.${kind}`)} chosen={on} lit={lit}>
              <Board x={L} y={side} w={G} h={y + 132 - side} torn="b" fill="seen" /><Board x={R - G} y={side} w={G} h={y + 132 - side} torn="b" fill="seen" />
              <Board x={a} y={top} w={mid - 4 - a} h={G} torn="r" fill="cut" on={lit} /><Board x={mid + 4} y={top} w={b - mid - 4} h={G} torn="l" fill="cut" on={lit} />
            </Choice>
          );
        })}
      </>
    ),
  };
}

export function visibleSideScene(s: Sheet): Scene {
  const path = 'construction.carcass.seenSide', chosen = s.pick(path);
  return {
    height: 206,
    alt: s.t('alt.carcass.visibleSide', { answer: s.t(`words.seenSide.${chosen}`) }),
    body: (
      <>
        <Label x={W / 2} y={11} text={s.t('words.hangingCabinets')} size={11} />
        {(['COVERS_BOTTOM', 'ON_BOTTOM'] as const).map((kind, i) => {
          const [x, y, w, h] = columns(2, 24, 178)[i]!, covers = kind === 'COVERS_BOTTOM', on = kind === chosen, lit = on && s.on(path), X = x + 62, low = y + 112;
          return (
            <Choice key={kind} box={[x, y, w, h]} name={s.t(`words.seenSide.${kind}`)} chosen={on} lit={lit}>
              <Board x={covers ? X + G : X} y={low - G} w={x + w - 9 - (covers ? X + G : X)} h={G} torn="r" fill="cut" />
              <Board x={X} y={y + 12} w={G} h={low - y - 12 - (covers ? 0 : G)} torn="t" fill="cut" on={lit} />
              {!covers && <path d={`M${X - 5} ${low - G}h10`} stroke={lit ? C.accent : C.ink} strokeWidth={2} />}
              <Eye x={x + 22} y={low - G} to="r" on={lit} />
              <Label x={x + w / 2} y={y + 137} text={s.t(covers ? 'words.jointHidden' : 'words.jointShows')} size={11} />
            </Choice>
          );
        })}
      </>
    ),
  };
}

export function panelKindScene(s: Sheet): Scene {
  const path = 'construction.panels.seenSide', chosen = s.pick(path), H = s.k.sizes.baseH, D = s.k.sizes.baseD, B = PROBE.W, k = fitted(0.115, [B, H, D], 104, 106);
  return {
    height: 190,
    alt: s.t('alt.panels.kind', { answer: s.t(`words.panelKind.${chosen}`) }),
    body: (['PANEL', 'SIDE'] as const).map((kind, i) => {
      const box = columns(2, 3, 184)[i]!, on = kind === chosen, lit = on && s.on(path), v: View = { x: box[0] + (kind === 'PANEL' ? 10 : 26), y: box[1] + 138, s: k }, out = 26 / k, deep = D + G + s.k.panels.overFrontMm;
      return (
        <Choice key={kind} box={box} name={s.t(`words.panelKind.${kind}`)} chosen={on} lit={lit}>
          <Solid v={v} x={0} y={0} w={B} h={H} d={D} fill="seen" />
          {kind === 'SIDE' && <Solid v={v} x={B - G} y={0} w={G} h={H} d={D} fill="front" on={lit} />}
          <Solid v={v} x={2} y={2} z={-G} w={B - 4} h={H - 4} d={G} fill="front" />
          <rect x={v.x + (B - 60) * k} y={v.y - (H - 60) * k} width={2} height={20} rx={1} fill={C.ink} />
          {kind === 'PANEL' && (
            <>
              {[[H, -G], [0, -G], [H, D]].map(([Y, Z]) => { const p = spot(v, B, Y!, Z!), q = spot(v, B + out, Y!, Z!); return <line key={`${Y}${Z}`} x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} stroke={C.muted} strokeWidth={0.8} strokeDasharray="3 2.5" />; })}
              <Solid v={v} x={B + out} y={0} z={-G - s.k.panels.overFrontMm} w={G} h={H} d={deep} fill="front" on={lit} />
              <Arrow x1={v.x + (B + out) * k - 3} y1={v.y - H * k * 0.5} x2={v.x + B * k + 5} y2={v.y - H * k * 0.5} on={lit} />
            </>
          )}
        </Choice>
      );
    }),
  };
}

function panelFloorScene(s: Sheet): Scene {
  const path = 'construction.panels.toFloor', chosen = s.yes(path), H = s.k.sizes.baseH, D = s.k.sizes.baseD, leg = s.k.legs.kitchenMm, k = Math.min(0.13, 124 / (H + leg), 118 / D);
  return {
    height: 190,
    alt: s.t('alt.panels.toFloor', { answer: s.t(`words.panelTo.${chosen ? 'floor' : 'cabinet'}`) }),
    body: ([false, true] as const).map((down, i) => {
      const box = columns(2, 3, 184)[i]!, on = down === chosen, lit = on && s.on(path), w = D * k, x = box[0] + box[2] / 2 - w / 2, floor = box[1] + 146, base = floor - leg * k, top = base - H * k, back = s.k.plinth.setbackKitchenMm * k;
      return (
        <Choice key={String(down)} box={box} name={s.t(`words.panelTo.${down ? 'floor' : 'cabinet'}`)} chosen={on} lit={lit}>
          <Floor x1={box[0] + 10} x2={box[0] + box[2] - 10} y={floor} />
          <Board x={x + back} y={base} w={w - back} h={floor - base} fill="front" thin />
          <Board x={x - 5} y={top} w={4} h={H * k} fill="front" />
          <Board x={x} y={top} w={w} h={(down ? floor : base) - top} fill="front" on={lit} />
          <Label x={x + w / 2} y={(top + base) / 2} text={s.t('words.panelShort')} flat ink={on} size={11} />
        </Choice>
      );
    }),
  };
}
export function panelSizeScene(s: Sheet): Scene {
  if (s.on('construction.panels.toFloor')) return panelFloorScene(s);
  /* coltul din fata, vazut de sus: laterala, usa la 3 mm de corp, masca lipita de laterala */
  const path: production.RuleKey = 'construction.panels.overFrontMm', over = s.mm(path), lit = s.on(path), z = 3, t = G * z, x = 96, y = 62, end = y + (G + Math.min(over, 27)) * z, door = y + DOOR_AIR * z, low = Math.max(end, door + t), past = Math.round((s.num(path) - DOOR_AIR) * 100) / 100;
  return {
    height: low + 42,
    alt: s.t('alt.panels.overFrontMm', { value: s.text(path), door: s.fmt(G) }),
    body: (
      <>
        <Board x={x + t} y={14} w={t} h={y - 14} torn="t" fill="cut" />
        <Board x={x + t + 1.5 * z} y={door} w={W - 8 - x - t - 1.5 * z} h={t} torn="r" fill="front" />
        <Board x={x} y={14} w={t} h={end - 14} torn="t" fill="front" on={lit} />
        <line x1={x - 34} y1={y} x2={x + t} y2={y} stroke={C.muted} strokeWidth={0.8} strokeDasharray="5 3" />
        <Label x={x + t / 2} y={34} text={s.t('words.panelShort')} flat size={11} ink />
        <Label x={x + t * 1.5} y={34} text={s.t('words.side')} flat size={11} />
        <Label x={x + t + 118} y={door + t / 2} text={s.t('words.door')} flat ink />
        <Dim axis="y" a={y} b={y + G * z} at={x - 28} from={[x, x]} text={s.fmt(G)} />
        <Dim axis="y" a={y + G * z} b={end} at={x - 28} from={[x, x]} text={s.text(path)} on={lit} side="before" />
        <Label x={W / 2 + 20} y={low + 24} text={past === 0 ? s.t('words.levelWithDoor') : s.t(past > 0 ? 'words.pastDoor' : 'words.shortOfDoor', { value: s.fmt(Math.abs(past)) })} ink />
      </>
    ),
  };
}

export function fillerScene(s: Sheet): Scene {
  const path = 'construction.panels.fillerExtraMm', extra = s.mm(path), lit = s.on(path), z = 1.2, y = 12, h = 132, x = 92, gap = 74, wall = x + gap, end = wall + extra * z;
  const crooked = `M${wall + 5} ${y - 6}C${wall + 11} ${y + 28} ${wall - 1} ${y + 44} ${wall + 1} ${y + 72}S${wall + 9} ${y + 112} ${wall + 3} ${y + h + 8}`;
  return {
    height: 208,
    alt: s.t('alt.fillers.extraMm', { value: s.text(path) }),
    body: (
      <>
        <Board x={8} y={y} w={x - 10} h={h} torn="ltb" fill="front" />
        <rect x={x - 12} y={y + 20} width={2.4} height={30} rx={1} fill={C.ink} />
        <Label x={44} y={y + h - 26} text={s.t('words.door')} flat ink />
        <path d={`${crooked}H${W - 6}V${y - 6}z`} fill={C.wall} />
        <Board x={x} y={y} w={gap} h={h} torn="tb" fill="cut" />
        {extra > 0 && <Board x={wall} y={y} w={end - wall} h={h} torn="tb" fill="cut" on={lit} />}
        <path d={crooked} stroke={C.ink} strokeWidth={1.8} fill="none" />
        <Label x={x + gap / 2} y={y + 36} text={s.t('words.fillerShort')} flat ink size={11} />
        <Label x={W - 12} y={y + h / 2} text={s.t('words.wall')} anchor="end" flat />
        <Dim axis="x" a={x} b={wall} at={y + h + 19} from={y + h} text={s.t('words.openGap')} />
        <Dim axis="x" a={wall} b={end} at={y + h + 19} from={y + h} text={`+ ${s.text(path)}`} on={lit} />
        <Label x={W / 2} y={196} text={s.t('words.cutToWall')} size={11} />
      </>
    ),
  };
}
