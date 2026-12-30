'use client';

import type { production } from '@marketplace/pricing';
import type { ReactNode } from 'react';
import { deepest, PROBE, RUNNER_MM, runnerHoles, runnerLength } from './how-we-work-drawings-geometry';
import { Board, Bore, C, Choice, clamp, columns, Dim, Hole, Label, Leader, Screw, W, widthOf, type Box, type Scene, type Sheet } from './how-we-work-drawings-kit';

// Sertarele: felul cutiei, glisiera si gaurile ei, lungimea glisierei, inaltimile lateralelor, jocurile cutiei, prinderea ei.
const { G } = PROBE;
type RuleKey = production.RuleKey;

/* sertarul din fata, in sectiune: laturile corpului, cutia si glisierele; schita, nu la scara */
function BoxSketch({ kind, x, y, w, on }: { kind: string; x: number; y: number; w: number; on: boolean }) {
  const t = 7, h = 96, metal = { fill: on ? C.lit : C.metal, stroke: on ? C.accent : C.metalLine, strokeWidth: 1.2 }, gap = kind === 'BALL' ? 7 : 4, a = x + t + gap, b = x + w - t - gap, top = y + 20, low = y + h - 14;
  const both = (left: (at: number, dir: 1 | -1) => ReactNode) => <>{left(x + t, 1)}{left(x + w - t, -1)}</>;
  return (
    <>
      <Board x={x} y={y} w={t} h={h} torn="tb" fill="seen" /><Board x={x + w - t} y={y} w={t} h={h} torn="tb" fill="seen" />
      {kind === 'METAL' ? (
        <>
          <Board x={a + 3} y={low - 9} w={b - a - 6} h={t} fill="cut" />
          {both((at, dir) => <path d={`M${at + dir * 4} ${top}h${dir * 4}V${low - 9}h${dir * 5}v9H${at + dir * 4}z`} {...metal} />)}
        </>
      ) : (
        <>
          <Board x={a} y={top} w={t} h={low - top} fill="cut" /><Board x={b - t} y={top} w={t} h={low - top} fill="cut" />
          {kind === 'HIDDEN' ? <Board x={a + t} y={low - 13} w={b - a - 2 * t} h={t} fill="cut" /> : <Board x={a} y={low} w={b - a} h={2.6} fill="cut" />}
          {kind === 'HIDDEN'
            ? both((at, dir) => <path d={`M${at} ${low - 15}h${dir * 2}V${low + 1.5}h${dir * 9}V${low - 5}h${dir * 9}v9H${at}z`} {...metal} />)
            : both((at, dir) => <rect x={dir > 0 ? at : at - 7} y={(top + low) / 2 - 9} width={7} height={18} rx={1.5} {...metal} />)}
        </>
      )}
    </>
  );
}
export function drawerKindScene(s: Sheet): Scene {
  const path = 'construction.drawers.box', chosen = s.pick(path);
  return {
    height: 178,
    alt: s.t('alt.drawers.kind', { answer: s.t(`words.drawerBox.${chosen}`) }),
    body: (['HIDDEN', 'BALL', 'METAL'] as const).map((kind, i) => {
      const box = columns(3, 3, 172)[i]!, on = kind === chosen, lit = on && s.on(path);
      return <Choice key={kind} box={box} name={s.t(`words.drawerBox.${kind}`)} chosen={on} lit={lit}><BoxSketch kind={kind} x={box[0] + 9} y={box[1] + 22} w={box[2] - 18} on={lit} /></Choice>;
    }),
  };
}

export function runnerScene(s: Sheet): Scene {
  const metal = s.k.drawers.box === 'METAL', path: RuleKey = s.on('runners.box') || (metal && !s.on('runners.ball')) ? 'runners.box' : 'runners.ball', model = s.pick(path), lit = s.on(path);
  const holes = runnerHoles(model, s.k.drawers.box), D = Math.max(s.k.sizes.baseD, RUNNER_MM + 20), k = 286 / D, x = 27, y = 28, h = 96, row = y + 52;
  return {
    height: 178,
    alt: holes ? s.t('alt.drawers.runner', { length: RUNNER_MM, list: holes.join(', ') }) : s.t('alt.drawers.template'),
    body: (
      <>
        <Label x={x} y={11} text={s.t('words.front')} anchor="start" /><Label x={x + D * k} y={11} text={s.t('words.rear')} anchor="end" />
        <Board x={x} y={y} w={D * k} h={h} torn="tb" fill="seen" />
        <Board x={x + 2} y={row - 9} w={RUNNER_MM * k} h={18} fill="metal" />
        <line x1={x + 8} y1={row + 4.5} x2={x + RUNNER_MM * k - 6} y2={row + 4.5} stroke={C.metalLine} strokeWidth={1} />
        {holes?.map((p) => <Hole key={p} x={x + p * k} y={row - 2} r={Math.min(3.6, 7.5 * k)} on={lit} />)}
        <Label x={x + (RUNNER_MM * k) / 2} y={row - 20} text={s.t('words.runnerOf', { value: RUNNER_MM })} flat />
        <Label x={W / 2} y={147} text={holes ? holes.join(' · ') : s.t('words.byTemplate')} on={lit} ink />
        <Label x={W / 2} y={167} text={s.t(holes ? 'words.fromFront' : 'words.noHoles')} size={11} />
      </>
    ),
  };
}

export function runnerHolesScene(s: Sheet): Scene {
  const dia = 'runners.diameterMm', depth = 'runners.depthMm', k = 6, x = 88, y = 14, h = 128, cy = y + h / 2, face = x + G * k, most = deepest('runner'), deep = Math.min(s.mm(depth), most) * k, d = s.mm(dia) * k, mark = s.mm(depth) <= 3;
  return {
    height: 192,
    alt: s.t(mark ? 'alt.drawers.mark' : 'alt.drawers.hole', { diameter: s.text(dia), depth: s.text(depth) }),
    body: (
      <>
        <Board x={x} y={y} w={G * k} h={h} torn="tb" fill="cut" />
        <Bore x={face - deep} y={cy - d / 2} w={deep} h={d} on={s.on(dia, depth)} />
        <Board x={face} y={y + 14} w={7} h={h - 28} fill="metal" />
        <g opacity={0.5}><Screw x={face + 15} y={cy} to="l" length={13 * k} d={3.6 * k * 0.8} /></g>
        <Dim axis="x" a={face - deep} b={face} at={y + h + 17} from={cy + d / 2} text={s.text(depth)} on={s.on(depth)} side="before" />
        <Dim axis="y" a={cy - d / 2} b={cy + d / 2} at={face + 40} from={face + 2} text={`Ø${s.text(dia)}`} on={s.on(dia)} beside />
        <Label x={x + 50} y={y + 18} text={s.t('words.cabinetSide')} flat size={11} />
        <Label x={face + 26} y={y + 22} text={s.t('words.runner')} anchor="start" />
        <Leader x1={face + 24} y1={y + 23} x2={face + 4} y2={y + 26} />
        <Label x={W / 2} y={180} text={s.t(mark ? 'words.onlyMark' : 'words.realHole')} ink />
        {s.mm(depth) > most && <Label x={W - 6} y={y + h + 17} text={s.t('words.drilledTo', { value: s.fmt(most) })} anchor="end" size={11} />}
      </>
    ),
  };
}

export function drawerDepthScene(s: Sheet): Scene {
  const free = 'construction.drawers.clearanceMm', lengths = 'construction.drawers.lengthsMm', D = s.k.sizes.baseD, k = 270 / D, x = 40, y = 26, h = 76, room = s.mm(free), list = [...s.list(lengths)].sort((a, b) => b - a).slice(0, 12);
  const own = runnerLength(list, D, room), all = s.on(lengths), top = y + h + 44, row = 15, t = 7, back = x + D * k;
  return {
    height: all ? top + list.length * row + 8 : 160,
    alt: s.t('alt.drawers.backFreeMm', { depth: s.fmt(D), value: s.text(free), length: s.fmt(own), list: list.map((l) => s.fmt(l)).join(', ') }),
    body: (
      <>
        {/* sertarul vazut de sus, cu fata in stanga */}
        <Label x={x - 4} y={11} text={s.t('words.front')} anchor="start" /><Label x={back} y={11} text={s.t('words.rear')} anchor="end" />
        <rect x={back - Math.max(room * k, 0.8)} y={y + t} width={Math.max(room * k, 0.8)} height={h - 2 * t} fill={s.on(free) ? C.lit : C.faint} />
        <Board x={x} y={y} w={D * k} h={t} fill="cut" /><Board x={x} y={y + h - t} w={D * k} h={t} fill="cut" />
        <Board x={back} y={y} w={2.6} h={h} fill="paper" thin />
        <Board x={x - 11} y={y - 1} w={9} h={h + 2} fill="front" />
        <Board x={x} y={y + 14} w={Math.min(own, D) * k} h={h - 28} fill="seen" />
        {[y + t, y + h - t - 6].map((ry) => <Board key={ry} x={x} y={ry} w={Math.min(own, D) * k} h={6} fill="metal" thin on={all} />)}
        <Label x={x + 74} y={y + h / 2} text={s.t('words.drawer')} flat />
        <Dim axis="x" a={x} b={x + Math.min(own, D) * k} at={y + h + 18} from={y + h} text={s.t('words.runnerOf', { value: s.fmt(own) })} on={false} />
        <Dim axis="x" a={back - room * k} b={back} at={y + h / 2} text={s.text(free)} on={s.on(free)} side="before" />
        {all && <line x1={back - room * k} y1={y + h} x2={back - room * k} y2={top + list.length * row - 4} stroke={C.muted} strokeWidth={0.8} strokeDasharray="4 3" />}
        {all && list.map((l, i) => (
          <g key={i} opacity={l <= D - room ? 1 : 0.55}>
            <Board x={x} y={top + i * row - 2.5} w={Math.min(l * k, 260)} h={5} fill="metal" on={l === own} thin />
            <Label x={x + Math.min(l * k, 260) + 7} y={top + i * row} text={s.fmt(l)} anchor="start" on={l === own} ink={l <= D - room} size={11} />
          </g>
        ))}
        {!all && <Label x={W / 2} y={150} text={s.t('words.fromAbove')} size={11} />}
      </>
    ),
  };
}

export function sideHeightsScene(s: Sheet): Scene {
  const path = 'construction.drawers.sideHeightsMm', list = [...s.list(path)].sort((a, b) => a - b).slice(0, 8), lit = s.on(path), k = 0.27, floor = 172, cell = Math.min(84, (W - 8) / list.length), x0 = W / 2 - (cell * list.length) / 2;
  return {
    height: 200,
    alt: s.t('alt.drawers.sideHeightsMm', { list: list.map((h) => s.fmt(h)).join(', ') }),
    body: (
      <>
        {list.map((mm, i) => {
          /* cheia e locul: cat se scrie, lista poate avea de doua ori acelasi numar */
          const h = clamp(mm, 20, 500) * k, x = x0 + i * cell + 5, w = cell - 12, front = h + 11;
          return (
            <g key={i}>
              <Board x={x + 5} y={floor - h} w={w - 5} h={h} fill="cut" on={lit} />
              <Board x={x} y={floor - front + 4} w={4.5} h={front} fill="front" />
              <Label x={x + w / 2 + 2} y={floor - front - 6} text={s.fmt(mm)} on={lit} size={list.length > 6 ? 11 : 12} />
            </g>
          );
        })}
        <Label x={W / 2} y={190} text={s.t('words.boxSides')} size={11} />
      </>
    ),
  };
}

const BOX = { play: 'construction.drawers.playMm', row: 'construction.drawers.rowMm', below: 'construction.drawers.belowRowMm', lift: 'construction.drawers.bottomLiftMm', top: 'construction.drawers.topFreeMm' } as const;
export function boxSizesScene(s: Sheet): Scene {
  const k = 1.8, t = G * k, floor = 246, base = floor - t, lit = (...keys: (keyof typeof BOX)[]) => s.on(...keys.map((key) => BOX[key]));
  /* cotele foarte mari se opresc la marginea desenului */
  const gap = clamp((s.mm(BOX.play) / 2) * k, 2, 34), row = clamp(s.mm(BOX.row), 15, 50), low = clamp(row - s.mm(BOX.below), 4, 50), lift = s.mm(BOX.lift), topFree = Math.min(s.mm(BOX.top) * k, 34);
  const Y = (mm: number) => base - mm * k, a = 6, b = W - 6, inL = a + t, inR = b - t, boxL = inL + gap, boxR = inR - gap, tear = 74, mid = W / 2, topY = 34 + topFree;
  /* cel mult patru cote: cea pe care se lucreaza si cele de langa ea */
  const active = (Object.keys(BOX) as (keyof typeof BOX)[]).find((key) => lit(key)) ?? 'row', near: Record<keyof typeof BOX, (keyof typeof BOX)[]> = { play: ['play', 'row'], row: ['row', 'below', 'play'], below: ['row', 'below', 'lift'], lift: ['below', 'lift', 'row'], top: ['top', 'row', 'play'] }, show = near[active];
  /* totalul sta intre cele doua jocuri; un numar lung urca deasupra lor */
  const each = s.fmt(s.num(BOX.play) / 2), total = s.t('words.inTotal', { value: s.text(BOX.play) }), wide = widthOf(total) + 2 * widthOf(each) + 58 > boxR - boxL;
  return {
    height: 254,
    alt: s.t('alt.drawers.boxSizes', { play: s.text(BOX.play), row: s.text(BOX.row), below: s.text(BOX.below), lift: s.text(BOX.lift), top: s.text(BOX.top) }),
    body: (
      <>
        {lit('play') && [[inL, gap], [boxR, gap]].map(([x, w]) => <rect key={x} x={x} y={34} width={w} height={base - 34} fill={C.lit} />)}
        {lit('top') && <rect x={boxL} y={34} width={boxR - boxL} height={topFree} fill={C.lit} />}
        <Board x={a} y={12} w={t} h={base - 12 + t} torn="t" fill="seen" /><Board x={b - t} y={12} w={t} h={base - 12 + t} torn="t" fill="seen" />
        <Board x={inL} y={base} w={inR - inL} h={t} fill="cut" />
        {/* placa de deasupra sertarului */}
        <Board x={inL} y={12} w={inR - inL} h={22} fill="cut" />
        {[boxL, boxR - t].map((x) => <g key={x}><Board x={x} y={topY} w={t} h={tear - topY} torn="b" fill="cut" /><Board x={x} y={tear + 9} w={t} h={Y(low) - tear - 9} torn="t" fill="cut" on={lit('below')} /></g>)}
        <Board x={boxL + t} y={Y(low + lift + G)} w={boxR - boxL - 2 * t} h={t} fill="cut" on={lit('lift')} />
        {/* glisiera ascunsa: prinsa cu suruburi de laterala, pe sub cutie */}
        {[1, -1].map((dir) => {
          const at = dir > 0 ? inL : inR, under = Y(low) + 2, inside = gap + t + 4;
          return (
            <g key={dir}>
              <path d={`M${at} ${Y(row + 9)}h${dir * 2.4}V${under}h${dir * (inside - 2.4)}V${Y(low + lift)}h${dir * 22}V${under + 5}H${at}z`} fill={C.metal} stroke={C.metalLine} strokeWidth={1} />
              <Screw x={at + dir * 2.4} y={Y(row)} to={dir > 0 ? 'l' : 'r'} length={24} d={6} on={lit('row', 'below')} />
            </g>
          );
        })}
        {[inL + 3, inR - 3].map((x, i) => <line key={x} x1={x} y1={Y(row)} x2={i ? mid + 44 : mid - 66} y2={Y(row)} stroke={lit('row', 'below') ? C.accent : C.muted} strokeWidth={0.9} strokeDasharray="7 2 2 2" />)}
        {show.includes('row') && <Dim axis="y" a={Y(row)} b={base} at={mid - 58} text={s.text(BOX.row)} on={lit('row')} />}
        {show.includes('lift') && <Dim axis="y" a={Y(low + lift)} b={Y(low)} at={mid - 4} from={[mid - 4, boxR - t]} text={s.text(BOX.lift)} on={lit('lift')} beside side="before" />}
        {show.includes('below') && <Dim axis="y" a={Y(row)} b={Y(low)} at={mid + 36} from={[mid + 36, boxR - t]} text={s.text(BOX.below)} on={lit('below')} beside={(row - low) * k < 26} />}
        {show.includes('top') && <Dim axis="y" a={34} b={topY} at={mid} from={[mid, boxL + t]} text={s.text(BOX.top)} on={lit('top')} beside />}
        {show.includes('play') && [[inL, boxL], [boxR, inR]].map(([p, q], i) => <Dim key={p} axis="x" a={p!} b={q!} at={104} text={each} on={lit('play')} side={i ? 'before' : 'after'} beside />)}
        {lit('play') && <Label x={mid} y={wide ? 82 : 104} text={total} on />}
      </>
    ),
  };
}

/* coltul cutiei vazut de sus: laterala in stanga, fata cutiei intra in ea */
interface CornerAt { x: number; y: number; k: number; high: number; long: number }
function BoxCorner({ s, kind, c, on }: { s: Sheet; kind: string; c: CornerAt; on: boolean }) {
  const t = G * c.k, inner = c.x + t, low = c.y + t / 2, r = (s.r.joinery.camDiameterMm / 2) * c.k, cam = inner + Math.min(s.mm('joinery.boxCamDistanceMm') * c.k, c.long - r - 4), deep = Math.min(s.mm('joinery.boxCamDepthMm'), deepest('boxCam')) * c.k, bolt = 7 * c.k, metal = { fill: on ? C.lit : C.metal, stroke: on ? C.accent : C.metalLine, strokeWidth: 1.1 };
  return (
    <>
      <Board x={c.x} y={low - c.high} w={t} h={c.high} torn="t" fill="cut" /><Board x={inner} y={c.y - t / 2} w={c.long} h={t} torn="r" fill="cut" />
      {kind === 'CONFIRMAT' && <Screw x={c.x} y={c.y} to="r" length={Math.min(50 * c.k, t + c.long - 6)} d={7 * c.k} on={on} />}
      {kind === 'DOWEL' && <rect x={inner - 12 * c.k} y={c.y - 4 * c.k} width={Math.min(32 * c.k, 12 * c.k + c.long - 6)} height={8 * c.k} rx={2} fill={on ? C.accent : C.front} stroke={on ? C.accent : C.line} strokeWidth={1} />}
      {kind === 'MINIFIX' && (
        <>
          <rect x={inner - 12.5 * c.k} y={c.y - bolt / 2} width={cam - inner + 12.5 * c.k} height={bolt} {...metal} />
          <rect x={cam - r} y={low - deep} width={2 * r} height={deep} fill={C.paper} />
          <rect x={cam - r} y={low - deep} width={2 * r} height={deep} rx={1.5} {...metal} strokeWidth={1.4} />
        </>
      )}
    </>
  );
}
export function boxJointScene(s: Sheet): Scene {
  const kind = 'joinery.boxJoint', distance = 'joinery.boxCamDistanceMm', depth = 'joinery.boxCamDepthMm', chosen = s.pick(kind);
  if (!s.on(distance, depth)) {
    return {
      height: 160,
      alt: s.t('alt.drawers.boxJoint', { answer: s.t(`words.boxJoint.${chosen}`) }),
      body: (['NONE', 'CONFIRMAT', 'DOWEL', 'MINIFIX'] as const).map((one, i) => {
        const box: Box = columns(4, 3, 134, 6)[i]!, on = one === chosen, lit = on && s.on(kind);
        return <Choice key={one} box={box} name={s.t(`words.boxJoint.${one}`)} chosen={on} lit={lit}><BoxCorner s={s} kind={one} c={{ x: box[0] + 8, y: 84, k: 1.05, high: 70, long: 46 }} on={lit} /></Choice>;
      }).concat(<Label key="n" x={W / 2} y={150} text={s.t('words.boxCorner')} size={11} />),
    };
  }
  const c: CornerAt = { x: 24, y: 104, k: 3.2, high: 128, long: 252 }, t = G * c.k, inner = c.x + t, low = c.y + t / 2, most = deepest('boxCam'), deep = Math.min(s.mm(depth), most) * c.k, cam = inner + s.mm(distance) * c.k, r = (s.r.joinery.camDiameterMm / 2) * c.k;
  return {
    height: 190,
    alt: s.t('alt.drawers.boxCam', { distance: s.text(distance), depth: s.text(depth) }),
    body: (
      <>
        <BoxCorner s={s} kind="MINIFIX" c={c} on={false} />
        <line x1={cam} y1={low - deep - 8} x2={cam} y2={low + 26} stroke={C.muted} strokeWidth={0.8} strokeDasharray="7 2 2 2" />
        <Dim axis="x" a={inner} b={cam} at={low + 22} from={low} text={s.text(distance)} on={s.on(distance)} />
        <Dim axis="y" a={low - deep} b={low} at={cam + r + 16} from={cam + r} text={s.text(depth)} on={s.on(depth)} />
        <Label x={c.x + t + 10} y={28} text={s.t('words.boxSide')} anchor="start" /><Leader x1={c.x + t + 8} y1={28} x2={c.x + t / 2} y2={36} />
        <Label x={256} y={c.y - t / 2 - 14} text={s.t('words.boxFront')} />
        {s.mm(depth) > most && <Label x={W - 6} y={180} text={s.t('words.drilledTo', { value: s.fmt(most) })} anchor="end" size={11} />}
      </>
    ),
  };
}
