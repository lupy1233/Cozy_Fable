'use client';

import { production } from '@marketplace/pricing';
import { deepest, legCount, PROBE } from './how-we-work-drawings-geometry';
import { Board, Bore, C, Choice, columns, Cross, Dim, Eye, Floor, Grain, Hole, Label, Leader, Lens, Solid, W, Wall, type Box, type Scene, type Sheet, type View } from './how-we-work-drawings-kit';

// Picioarele si plinta: inaltimea lor, gaurile placutei, locul sub fund, plinta (material, joc, retragere, intoarcere, lungimi).
const { G } = PROBE;
/* placuta presata: patru gauri Ø10, la 64 una de alta; mijlocul lor cade cu 13 mai inauntru decat axul piciorului */
const PLATE = { d: 10, side: 64 };
/* plinta de parchet, cea obisnuita: doar ca sa se vada peste ce trece corpul */
const SKIRTING = { h: 70, d: 15 };

/* piciorul reglabil: talpa, tija, placuta; `x` = axul lui */
function Leg({ x, top, floor, k, on = false }: { x: number; top: number; floor: number; k: number; on?: boolean }) {
  const h = floor - top, foot = Math.min(5, h * 0.2), plate = Math.min(3.5, h * 0.15);
  return (
    <>
      <Board x={x - 15 * k} y={top + plate} w={30 * k} h={Math.max(0, h - foot - plate)} fill="metal" on={on} thin />
      <Board x={x - 38 * k} y={top} w={76 * k} h={plate} fill="metal" on={on} thin />
      <Board x={x - 26 * k} y={floor - foot} w={52 * k} h={foot} fill="metal" on={on} thin />
    </>
  );
}

function legScene(s: Sheet, path: production.RuleKey, kitchen: boolean): Scene {
  const mm = s.mm(path), lit = s.on(path), k = 0.55, floor = 196, top = floor - mm * k, x = 176, sk = 0.055, sFloor = 196, sx = 30;
  const D = (kitchen ? s.k.sizes.baseD : s.k.sizes.wardrobeD) * sk, H = (kitchen ? s.k.sizes.baseH : 2320) * sk, foot = mm * sk, sTop = sFloor - foot;
  const from: Box = [sx - 5, sFloor - Math.max(foot, 7) - 9, D + 14, Math.max(foot, 7) + 12];
  /* in celelalte camere: plinta casei, la perete; peste un picior mai inalt decat ea corpul ajunge la perete, altfel se opreste in ea */
  const wall = 328, skirting = Math.min(SKIRTING.h * k, floor), deep = (kitchen ? W : mm >= SKIRTING.h ? wall : wall - SKIRTING.d * k) - (x - 14);
  return {
    height: kitchen ? 214 : 232,
    alt: s.t(kitchen ? 'alt.legs.kitchenMm' : 'alt.legs.otherMm', { value: s.text(path) }),
    body: (
      <>
        {/* corpul intreg, din lateral */}
        <Wall x={sx + D + 3} y1={kitchen ? sTop - H - 2 : 60} y2={sFloor} />
        <Floor x1={6} x2={sx + D + 3} y={sFloor} />
        {[sx + 7, sx + D - 7].map((p) => <Board key={p} x={p - 1.5} y={sTop} w={3} h={foot} fill="metal" on={lit} thin />)}
        <Board x={sx} y={sTop - H} w={D} h={H} fill="seen" />
        <Board x={sx - 2.6} y={sTop - H} w={2} h={H} fill="front" thin />
        {kitchen && <Board x={sx - 4} y={sTop - H - 2.6} w={D + 6} h={2.6} fill="cut" thin />}
        <Label x={sx + D / 2 - 2} y={sTop - H - (kitchen ? 16 : 12)} text={s.t(kitchen ? 'words.kitchen' : 'words.wardrobe')} size={11} />
        <Lens from={from} to={[132, 8, 204, 200]}>
          <Floor x1={120} x2={W} y={floor} />
          {!kitchen && <><Wall x={wall} y1={0} y2={floor} /><Board x={wall - SKIRTING.d * k} y={floor - skirting} w={SKIRTING.d * k} h={skirting} fill="metal" thin /></>}
          <Board x={x - 26} y={-20} w={G * k} h={top - G * k + 20} fill="front" />
          <Board x={x - 14} y={-20} w={deep} h={top - G * k + 20} fill="seen" />
          <Board x={x - 14} y={top - G * k} w={deep} h={G * k} fill="cut" />
          <Leg x={x + 32} top={top} floor={floor} k={k} on={lit} />
          <Dim axis="y" a={top} b={floor} at={282} text={s.text(path)} on={lit} side={kitchen ? 'after' : 'before'} />
          <Label x={264} y={top - G * k - 16} text={s.t('words.cabinetBottom')} size={11} flat />
        </Lens>
        {!kitchen && <><Leader x1={306} y1={215} x2={wall - (SKIRTING.d * k) / 2} y2={floor - 8} /><Label x={W - 4} y={223} text={s.t('words.skirting')} anchor="end" size={11} /></>}
      </>
    ),
  };
}
export const kitchenLegScene = (s: Sheet): Scene => legScene(s, 'construction.legs.kitchenMm', true);
export const otherLegScene = (s: Sheet): Scene => legScene(s, 'construction.legs.otherMm', false);

export function legHolesScene(s: Sheet): Scene {
  const kind = 'legs.holes', depth = 'legs.depthMm', drilled = s.pick(kind) === 'AXILO_PRESS', lit = s.on(kind), k = 1.35, cx = 92, cy = 88, half = (PLATE.side / 2) * k, r = (PLATE.d / 2) * k;
  const z = 3.4, sx = 212, sy = 58, most = deepest('leg'), deep = Math.min(s.mm(depth), most) * z, d = PLATE.d * z;
  return {
    height: 196,
    alt: s.t(drilled ? 'alt.legs.holes' : 'alt.legs.noHoles', { depth: s.text(depth) }),
    body: (
      <>
        <Board x={8} y={14} w={168} h={150} torn="tbr" fill="cut" />
        <rect x={cx - half - 13} y={cy - half - 13} width={2 * half + 26} height={2 * half + 26} rx={9} fill={C.metal} stroke={C.metalLine} strokeWidth={1} strokeDasharray={drilled ? undefined : '4 3'} />
        <circle cx={cx} cy={cy} r={19} fill={C.paper} stroke={C.metalLine} strokeWidth={1.2} />
        {[-1, 1].flatMap((a) => [-1, 1].map((b) => (drilled ? <Hole key={`${a}${b}`} x={cx + a * half} y={cy + b * half} r={r} on={lit || s.on(depth)} /> : <Cross key={`${a}${b}`} x={cx + a * half} y={cy + b * half} r={5} on={lit} />)))}
        <Label x={cx} y={180} text={s.t('words.bottomFromBelow')} size={11} />
        {drilled ? (
          <>
            {/* fundul in sectiune, cu gaura de jos in sus */}
            <Board x={sx} y={sy} w={104} h={G * z} torn="lr" fill="cut" />
            <Bore x={sx + 52 - d / 2} y={sy + G * z - deep} w={d} h={deep} on={s.on(depth)} />
            <Dim axis="y" a={sy + G * z - deep} b={sy + G * z} at={sx + 52 + d / 2 + 15} from={sx + 52 + d / 2} text={s.text(depth)} on={s.on(depth)} side="after" />
            <Dim axis="x" a={sx + 52 - d / 2} b={sx + 52 + d / 2} at={sy + G * z + 18} from={sy + G * z} text={`Ø${s.fmt(PLATE.d)}`} />
            <Label x={sx + 52} y={36} text={s.t('words.bottomSection')} size={11} />
            <Label x={sx + 52} y={164} text={s.t('words.fourHoles')} on={lit} ink />
            {s.mm(depth) > most && <Label x={sx + 52} y={184} text={s.t('words.drilledTo', { value: s.fmt(most) })} size={11} />}
          </>
        ) : <Label x={262} y={cy} text={s.t('words.noHoles')} on={lit} ink />}
      </>
    ),
  };
}

/* randul din fata sta in spatele plintei, ca ea sa se prinda de picioare; firma il poate scrie si altfel */
const frontRow = (s: Sheet, kitchen: boolean, setback: number): number => (kitchen ? s.r.legs.frontMm : s.r.legs.frontOtherMm) ?? setback + production.LEG_BEHIND_PLINTH_MM;
export function legPlaceScene(s: Sheet): Scene {
  const rear = 'legs.rearMm', side = 'legs.sideMm', row = frontRow(s, true, s.k.plinth.setbackKitchenMm), D = s.k.sizes.baseD, k = Math.min(0.36, 194 / D), x = 62, y = 22, w = PROBE.W * k, d = D * k, r = 9;
  const a = Math.min(s.mm(side), PROBE.W / 2 - 34) * k, b = Math.min(s.mm(rear), D - row - 60) * k, front = y + d - row * k, back = y + b;
  return {
    height: Math.round(y + d + 36),
    alt: s.t('alt.legs.place', { rear: s.text(rear), side: s.text(side), front: s.fmt(row) }),
    body: (
      <>
        <path d={`M${x - 14} ${y - 6}H${x + w + 14}${Array.from({ length: Math.floor((w + 22) / 9) }, (_, i) => `M${x - 8 + i * 9} ${y - 6}l5 -6`).join('')}`} stroke={C.line} strokeWidth={1} fill="none" />
        <Board x={x} y={y} w={w} h={d} fill="cut" />
        {[x + a, x + w - a].map((cx) => [back, front].map((cy) => <g key={`${cx}${cy}`}><circle cx={cx} cy={cy} r={r} fill={C.metal} stroke={cy === back || s.on(side) ? (s.on(rear, side) ? C.accent : C.metalLine) : C.metalLine} strokeWidth={1.6} /><Cross x={cx} y={cy} r={3} on={s.on(side) || (cy === back && s.on(rear))} /></g>))}
        <Label x={x + w / 2} y={y + d / 2} text={s.t('words.bottomFromBelow')} flat />
        <Label x={x + w + 20} y={y + 8} text={s.t('words.rear')} anchor="start" />
        <Label x={x + w + 20} y={y + d - 8} text={s.t('words.front')} anchor="start" />
        <Dim axis="y" a={y} b={back} at={34} from={[x, x + a - r]} text={s.text(rear)} on={s.on(rear)} side="before" />
        <Dim axis="y" a={front} b={y + d} at={34} from={[x + a - r, x]} text={s.fmt(row)} side="before" />
        <Dim axis="x" a={x} b={x + a} at={y + d + 20} from={[y + d, front + r]} text={s.text(side)} on={s.on(side)} />
      </>
    ),
  };
}

export function legCountScene(s: Sheet): Scene {
  const path = 'construction.legs.fourUpToMm', most = s.mm(path), lit = s.on(path), k = Math.min(0.16, 316 / (most + 100)), d = 74, r = 6;
  const plan = (y: number, W0: number, on: boolean, text: string) => {
    const w = W0 * k, x = W / 2 - w / 2, n = legCount(most, W0) / 2, xs = Array.from({ length: n }, (_, i) => x + 13 + (i * (w - 26)) / (n - 1));
    return (
      <g key={y}>
        <Board x={x} y={y} w={w} h={d} fill="cut" />
        {xs.map((cx, i) => [y + 14, y + d - 14].map((cy) => <circle key={`${cx}${cy}`} cx={cx} cy={cy} r={r} fill={n === 3 && i === 1 ? C.lit : C.metal} stroke={n === 3 && i === 1 ? C.accent : C.metalLine} strokeWidth={1.4} />))}
        <Label x={W / 2} y={y + d / 2} text={s.t('words.legsWord', { count: 2 * n })} flat ink />
        <Dim axis="x" a={x} b={x + w} at={y + d + 15} from={y + d} text={text} on={on} under />
      </g>
    );
  };
  return {
    height: 230,
    alt: s.t('alt.legs.count', { value: s.text(path) }),
    body: <>{plan(6, most, lit, s.t('words.upTo', { value: s.text(path) }))}{plan(122, most + 100, false, s.t('words.over', { value: s.text(path) }))}</>,
  };
}

/* ------------------------------ plinta ------------------------------ */
export function plinthKindScene(s: Sheet): Scene {
  const kitchen = 'construction.plinth.kitchen', other = 'construction.plinth.other', path = s.on(other) ? other : kitchen, chosen = s.pick(path), leg = s.k.legs[path === kitchen ? 'kitchenMm' : 'otherMm'];
  return {
    height: 196,
    alt: s.t(path === kitchen ? 'alt.plinth.kitchen' : 'alt.plinth.other', { answer: s.t(`words.plinth.${chosen}`) }),
    body: (
      <>
        <Label x={W / 2} y={12} text={s.t(path === kitchen ? 'words.inKitchen' : 'words.inOtherRooms')} ink />
        {(['FRONT', 'BODY', 'PVC'] as const).map((kind, i) => {
          const box = columns(3, 24, 168)[i]!, on = kind === chosen, lit = on && s.on(path), v: View = { x: box[0] + 9, y: 146, s: 0.17 }, high = 590 - leg, w = 400;
          return (
            <Choice key={kind} box={box} name={s.t(`words.plinth.${kind}`)} chosen={on} lit={lit}>
              <Solid v={v} x={0} y={0} z={s.k.plinth[path === kitchen ? 'setbackKitchenMm' : 'setbackOtherMm']} w={w} h={leg} d={18} fill={kind === 'FRONT' ? 'front' : kind === 'BODY' ? 'seen' : 'metal'} on={false} />
              {kind === 'PVC' && [0.3, 0.6, 0.85].map((f) => { const z = s.k.plinth[path === kitchen ? 'setbackKitchenMm' : 'setbackOtherMm'], a = v.x + v.s * z * 0.42, b = v.y - v.s * (leg * f + z * 0.27); return <line key={f} x1={a} y1={b} x2={a + w * v.s} y2={b} stroke={C.metalLine} strokeWidth={0.8} />; })}
              <Solid v={v} x={0} y={leg} w={w} h={high} d={300} fill="seen" />
              <Solid v={v} x={0} y={leg} z={-18} w={w} h={high} d={18} fill="front" />
              <rect x={v.x + w * v.s - 9} y={v.y - (leg + high - 40) * v.s} width={2} height={18} rx={1} fill={C.ink} />
            </Choice>
          );
        })}
      </>
    ),
  };
}

export function plinthShortScene(s: Sheet): Scene {
  const path = 'construction.plinth.shortMm', leg = s.k.legs.kitchenMm, short = s.mm(path), lit = s.on(path), k = 0.62, z = k * 4, floor = 186, top = floor - leg * k, x = 40, y0 = 42, set = Math.min(s.k.plinth.setbackKitchenMm, 75) * k, gap = short * z, px = 212;
  return {
    height: 206,
    alt: s.t('alt.plinth.shortMm', { value: s.text(path), leg: s.fmt(leg), plinth: s.fmt(leg - s.num(path)) }),
    body: (
      <>
        {/* partea de jos a corpului, din lateral: usa, fundul, plinta, piciorul */}
        <Floor x1={8} x2={172} y={floor} />
        <Board x={x - 13} y={8} w={G * k} h={top - 8} torn="t" fill="front" />
        <Board x={x} y={8} w={122} h={top - G * k - 8} torn="tr" fill="seen" />
        <Board x={x} y={top - G * k} w={122} h={G * k} torn="r" fill="cut" />
        <Leg x={x + set + production.LEG_BEHIND_PLINTH_MM * k} top={top} floor={floor} k={k} />
        <Board x={x + set} y={floor - (leg - short) * k} w={G * k} h={(leg - short) * k} fill="front" on={lit} />
        <Dim axis="y" a={floor - (leg - short) * k} b={floor} at={x + set - 24} from={x + set} text={s.fmt(leg - s.num(path))} />
        <Dim axis="y" a={top} b={floor} at={150} text={s.fmt(leg)} />
        <Lens from={[x + set - 5, top - 9, 21, 18]} to={[192, 8, 144, 96]} note={s.t('zoom', { n: s.fmt(Math.round(z / k)) })}>
          <Board x={150} y={-20} w={220} h={y0 + 20} fill="cut" />
          <Board x={px} y={y0 + gap} w={G * z} h={200} fill="front" on={lit} />
          <Label x={264} y={25} text={s.t('words.cabinetBottom')} flat />
          {gap < 36 && <Label x={px + (G * z) / 2} y={y0 + gap + 16} text={s.t('words.plinthWord')} flat ink />}
          <Dim axis="y" a={y0} b={y0 + gap} at={px + G * z + 14} from={[px + G * z, px + G * z]} text={s.text(path)} on={lit} beside />
        </Lens>
      </>
    ),
  };
}

function setbackScene(s: Sheet, path: production.RuleKey, kitchen: boolean): Scene {
  const mm = s.mm(path), lit = s.on(path), leg = kitchen ? s.k.legs.kitchenMm : s.k.legs.otherMm, k = Math.min(0.72, 104 / leg), floor = 186, top = floor - leg * k, x = 96, p = x + mm * k;
  const front = frontRow(s, kitchen, mm), behind = Math.max(0, Math.min(front, 290) - mm), axis = p + behind * k;
  return {
    height: 212,
    alt: s.t(kitchen ? 'alt.plinth.setbackKitchenMm' : 'alt.plinth.setbackOtherMm', { value: s.text(path), leg: s.fmt(front) }),
    body: (
      <>
        <Floor x1={12} x2={W - 12} y={floor} />
        <Board x={x - 15} y={44} w={G * k} h={top - 44} torn="t" fill="front" />
        <Board x={x} y={44} w={226} h={top - G * k - 44} torn="tr" fill="seen" />
        <Board x={x} y={top - G * k} w={226} h={G * k} torn="r" fill="cut" />
        <Leg x={axis} top={top} floor={floor} k={k} />
        <Board x={p} y={floor - (leg - s.k.plinth.shortMm) * k} w={G * k} h={(leg - s.k.plinth.shortMm) * k} fill="front" on={lit} />
        {kitchen && <path d={`M${34 + Math.min(0, p - 107)} ${floor - 1}c0 -9 3 -12 8 -13l2 -40h23l1 34c8 5 26 6 33 11c4 3 4 6 4 8z`} fill={C.faint} />}
        <line x1={x} y1={26} x2={x} y2={floor} stroke={C.muted} strokeWidth={0.8} strokeDasharray="5 3" />
        <Dim axis="x" a={x} b={p} at={24} from={[44, floor - leg * k + 4]} text={s.text(path)} on={lit} beside={mm * k < 40} side="before" />
        {behind > 12 && <Dim axis="x" a={p} b={axis} at={24} text={s.fmt(front - s.num(path))} />}
        <Label x={x - 20} y={60} text={s.t('words.door')} anchor="end" />
        <Label x={W - 24} y={top - G * k - 16} text={s.t('words.cabinetBottom')} anchor="end" flat size={11} />
        <Label x={Math.min(p + 6, 250)} y={floor + 15} text={s.t('words.plinthWord')} />
      </>
    ),
  };
}
export const kitchenSetbackScene = (s: Sheet): Scene => setbackScene(s, 'construction.plinth.setbackKitchenMm', true);
export const otherSetbackScene = (s: Sheet): Scene => setbackScene(s, 'construction.plinth.setbackOtherMm', false);

export function plinthReturnsScene(s: Sheet): Scene {
  const path = 'construction.plinth.returns', yes = s.yes(path), lit = s.on(path), leg = s.k.legs.kitchenMm, back = s.k.plinth.setbackKitchenMm, D = s.k.sizes.baseD, w = PROBE.W, low = leg - s.k.plinth.shortMm, high = 740 - leg;
  return {
    height: 206,
    alt: s.t(yes ? 'alt.plinth.returns' : 'alt.plinth.noReturn'),
    body: ([true, false] as const).map((turn, i) => {
      const box = columns(2, 3, 200)[i]!, on = turn === yes, v: View = { x: box[0] + 12, y: 156, s: 0.15 };
      return (
        <Choice key={String(turn)} box={box} name={s.t(turn ? 'words.returns' : 'words.noReturn')} chosen={on} lit={on && lit}>
          {!turn && [[w - 60, D - 110], [w - 60, back + production.LEG_BEHIND_PLINTH_MM - 20]].map(([x, z]) => <Solid key={z} v={v} x={x!} y={0} z={z} w={40} h={leg} d={40} fill="metal" thin />)}
          {turn && <Solid v={v} x={w - G} y={0} z={back + G} w={G} h={low} d={D - back - G} fill="front" on={on && lit} />}
          <Solid v={v} x={0} y={0} z={back} w={w} h={low} d={G} fill="front" />
          <Solid v={v} x={0} y={leg} w={w} h={high} d={D} fill="seen" />
          <Solid v={v} x={0} y={leg} z={-G} w={w} h={high} d={G} fill="front" />
          <rect x={v.x + 8} y={v.y - (leg + high - 40) * v.s} width={2} height={20} rx={1} fill={C.ink} />
          <Eye x={v.x + (w + 180) * v.s + 6} y={v.y - 8} to="l" on={on && lit} />
        </Choice>
      );
    }),
  };
}

export function plinthLengthsScene(s: Sheet): Scene {
  const wood = 'construction.plinth.maxWoodMm', plain = 'construction.plinth.maxPlainMm', sheet = { w: 2800, h: 2070 }, k = 0.054, y = 26, w = sheet.w * k, h = sheet.h * k, strip = 9;
  const x1 = 10, x2 = 178, a = Math.min(s.mm(wood), sheet.h) * k, b = Math.min(s.mm(plain), sheet.w) * k;
  return {
    height: 204,
    alt: s.t('alt.plinth.lengths', { wood: s.text(wood), plain: s.text(plain) }),
    body: (
      <>
        <Label x={x1 + w / 2} y={11} text={s.t('words.woodDecor')} ink={s.on(wood)} />
        <Label x={x2 + w / 2} y={11} text={s.t('words.plainDecor')} ink={s.on(plain)} />
        <Board x={x1} y={y} w={w} h={h} fill="seen" /><Grain x={x1} y={y} w={w} h={h} step={7} />
        <Board x={x2} y={y} w={w} h={h} fill="seen" />
        {/* la lemn fibra sta in picioare pe plinta, deci fasia se taie de-a latul placii */}
        <Board x={x1 + 30} y={y + h - a} w={strip} h={a} fill="front" on={s.on(wood)} /><Grain x={x1 + 30} y={y + h - a} w={strip} h={a} step={7} />
        <Board x={x2} y={y + 24} w={b} h={strip} fill="front" on={s.on(plain)} />
        <Dim axis="y" a={y + h - a} b={y + h} at={x1 + 66} from={x1 + 30 + strip} text={s.text(wood)} on={s.on(wood)} />
        <Dim axis="x" a={x2} b={x2 + b} at={y + 54} from={y + 24 + strip} text={s.text(plain)} on={s.on(plain)} />
        {/* plinta la locul ei */}
        <Board x={x1} y={158} w={w} h={15} fill="front" /><Grain x={x1} y={158} w={w} h={15} down step={8} />
        <Board x={x2} y={158} w={w} h={15} fill="front" />
        <Label x={W / 2} y={188} text={s.t('words.plinthInPlace')} size={11} />
      </>
    ),
  };
}
