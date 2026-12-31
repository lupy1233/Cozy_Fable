'use client';

import { jointPositions, PROBE } from './how-we-work-drawings-geometry';
import { Arrow, Board, C, Choice, clamp, columns, Dim, fitted, Floor, Label, Lens, Screw, Solid, W, Wall, type Scene, type Sheet, type View } from './how-we-work-drawings-kit';

// Corpul: fundul, legatura, spatele, cotele unui corp nou.
const { G } = PROBE;

export function bottomScene(s: Sheet): Scene {
  const path = 'construction.carcass.bottom', chosen = s.pick(path), H = s.k.sizes.baseH;
  const one = { UNDER_SIDES: { side: H - G, bottom: PROBE.W }, BETWEEN_SIDES: { side: H, bottom: PROBE.W - 2 * G } };
  const body = (['UNDER_SIDES', 'BETWEEN_SIDES'] as const).map((kind, i) => {
    const [x, y, w, h] = columns(2, 3, 196)[i]!, under = kind === 'UNDER_SIDES', on = kind === chosen, lit = on && s.on(path);
    /* la scara 1: 18 mm = 18 px, cu mijlocul rupt */
    const L = x + 18, R = x + w - 18, top = y + 12, floor = y + 124, mid = (L + R) / 2, sideEnd = under ? floor - G : floor, a = under ? L : L + G, b = under ? R : R - G;
    return (
      <Choice key={kind} box={[x, y, w, h]} name={s.t(`words.bottom.${kind}`)} chosen={on} lit={lit}>
        <Board x={L} y={top} w={G} h={sideEnd - top} torn="t" fill="seen" />
        <Board x={R - G} y={top} w={G} h={sideEnd - top} torn="t" fill="seen" />
        <Board x={a} y={floor - G} w={mid - 5 - a} h={G} torn="r" fill="cut" on={lit} />
        <Board x={mid + 5} y={floor - G} w={b - mid - 5} h={G} torn="l" fill="cut" on={lit} />
        <Label x={L + G + 7} y={y + 40} text={s.t('words.side')} anchor="start" />
        <Label x={L + G + 7} y={y + 56} text={s.fmt(one[kind].side)} anchor="start" ink />
        <Dim axis="x" a={a} b={b} at={floor + 18} from={floor} text={s.fmt(one[kind].bottom)} on={lit} />
      </Choice>
    );
  });
  const now = one[chosen as keyof typeof one];
  return { height: 202, alt: s.t('alt.carcass.bottom', { answer: s.t(`words.bottom.${chosen}`), bottom: s.fmt(now.bottom), side: s.fmt(now.side) }), body };
}

export function railScene(s: Sheet): Scene {
  const width = 'construction.carcass.railWidthMm', end = 'construction.joints.railEndMm';
  const H = PROBE_H(s), D = PROBE_D(s), v: View = { x: 10, y: 176, s: fitted(0.17, [PROBE.W, H, D], 146, 166) }, rail = s.mm(width), lit = s.on(width);
  /* capatul din fata al legaturii, vazut de sus */
  const k = 0.8, x = 214, mid = 100, wide = rail * k, y1 = mid - wide / 2, y2 = mid + wide / 2, places = jointPositions(rail, s.mm(end), s.k.joints.maxStepMm);
  return {
    height: 202,
    alt: s.t('alt.carcass.railWidthMm', { value: s.text(width), end: s.text(end) }),
    body: (
      <>
        <Solid v={v} x={0} y={0} w={PROBE.W} h={G} d={D} />
        <Solid v={v} x={0} y={G} w={G} h={H - G} d={D} />
        <Solid v={v} x={G} y={H - G} z={D - rail} w={PROBE.W - 2 * G} h={G} d={rail} on={lit} fill="cut" />
        <Solid v={v} x={G} y={H - G} w={PROBE.W - 2 * G} h={G} d={rail} on={lit} fill="cut" />
        <Solid v={v} x={PROBE.W - G} y={G} w={G} h={H - G} d={D} />
        <Label x={v.x + 51} y={192} text={s.t('words.rails')} />

        <Board x={x} y={Math.min(y1, 60) - 14} w={G * k} h={Math.max(y2, 140) - Math.min(y1, 60) + 28} torn="tb" fill="seen" />
        <Board x={x + G * k} y={y1} w={66} h={wide} torn="r" fill="cut" on={lit} />
        {places.map((p) => <Screw key={p} x={x} y={y1 + p * k} to="r" length={40} d={5.6} on={s.on(end)} />)}
        <Dim axis="y" a={y1} b={y2} at={318} from={x + G * k + 66} text={s.text(width)} on={lit} />
        <Dim axis="y" a={y1} b={y1 + s.mm(end) * k} at={x - 16} from={x} text={s.text(end)} on={s.on(end)} side="before" />
        {/* pe o legatura ingusta al doilea surub nu mai are loc */}
        {places.length === 1 && <Label x={262} y={Math.max(y2, 140) + 24} text={s.t('words.oneScrew')} on={s.on(end)} size={11} />}
      </>
    ),
  };
}
const PROBE_H = (s: Sheet) => s.k.sizes.baseH;
const PROBE_D = (s: Sheet) => s.k.sizes.baseD;

export function backGapScene(s: Sheet): Scene {
  const path = 'construction.carcass.backShortMm', all = s.mm(path), gap = all / 2, lit = s.on(path), H = PROBE_H(s);
  /* corpul vazut din spate, la 0,2; coltul lui, la 8 */
  const k = Math.min(0.2, 154 / H), x = 32, y = 12, w = PROBE.W * k, h = H * k, inset = Math.max(1.4, gap * k), z = 8, cx = 268, cy = 62;
  return {
    height: 202,
    alt: s.t('alt.carcass.backGapMm', { value: s.text(path), width: s.fmt(PROBE.W - all), height: s.fmt(H - all) }),
    body: (
      <>
        <Board x={x} y={y} w={w} h={h} fill="cut" />
        <Board x={x + inset} y={y + inset} w={w - 2 * inset} h={h - 2 * inset} fill="seen" />
        <Label x={x + w / 2} y={y + h / 2} text={s.t('words.fromBehind')} />
        <Dim axis="y" a={y + inset} b={y + h - inset} at={15} from={x} text={s.fmt(H - all)} />
        <Dim axis="x" a={x + inset} b={x + w - inset} at={y + h + 18} from={y + h} text={s.fmt(PROBE.W - all)} />
        <Lens from={[x + w - 13, y - 5, 18, 18]} to={[180, 12, 154, 158]} note={s.t('zoom', { n: s.fmt(Math.round(z / k)) })}>
          <Board x={150} y={cy} w={cx - 150} h={200} fill="cut" />
          <Board x={150} y={cy + gap * z} w={cx - gap * z - 150} h={200} fill="seen" />
          {gap * z < 34 && <Label x={208} y={150} text={s.t('words.back')} />}
          <Dim axis="x" a={cx - gap * z} b={cx} at={cy - 16} from={[cy + gap * z, cy]} text={s.text(path)} on={lit} side="before" />
          <Dim axis="y" a={cy} b={cy + gap * z} at={cx + 16} from={[cx, cx - gap * z]} text={s.text(path)} on={lit} />
        </Lens>
      </>
    ),
  };
}

export function noBackScene(s: Sheet): Scene {
  const items = [['sink', 'construction.carcass.sinkBack'], ['oven', 'construction.carcass.ovenBack']] as const;
  const body = items.map(([kind, path], i) => {
    const [x, y, w] = columns(2, 3, 196)[i]!, has = s.yes(path), lit = s.on(path), wall = x + w - 16;
    const right = wall - 12, left = right - 92, top = y + 38, foot = y + 156, bottom = foot - 14;
    return (
      <g key={kind}>
        <Label x={x + w / 2} y={y + 10} text={s.t(`words.${kind}`)} ink />
        <Wall x={wall} y1={y + 26} y2={foot} />
        <Floor x1={x + 8} x2={wall} y={foot} />
        {[left + 12, right - 14].map((p) => <Board key={p} x={p} y={bottom} w={5} h={14} fill="metal" thin />)}
        {/* sectiune din lateral: usa in stanga, peretele in dreapta */}
        <Board x={left} y={top} w={right - left} h={bottom - top} fill="paper" />
        <Board x={left} y={bottom - 4} w={right - left} h={4} fill="cut" />
        <Board x={left - 5} y={top + 1} w={4} h={bottom - top - 1} fill="front" />
        {kind === 'sink' ? (
          <>
            <Board x={left - 8} y={top - 6} w={wall - left + 8} h={6} fill="cut" />
            <path d={`M${left + 20} ${top - 6}v26q0 5 5 5h34q5 0 5 -5v-26`} fill={C.metal} stroke={C.metalLine} strokeWidth={1.2} />
            <path d={`M${left + 42} ${top + 25}v22q0 8 9 8t9 -8v-3h${wall - left - 60}`} fill="none" stroke={C.metalLine} strokeWidth={4} />
            <path d={`M${left + 74} ${top - 6}v-7q0 -5 -5 -5h-9`} fill="none" stroke={C.metalLine} strokeWidth={2.4} />
          </>
        ) : (
          <>
            <Board x={left + 4} y={top + 18} w={72} h={62} fill="metal" />
            <Board x={left - 7} y={top + 14} w={7} h={70} fill="metal" />
            {[0, 18, 36].map((d) => <Arrow key={d} x1={left + 80} y1={top + 30 + d} x2={wall - 3} y2={top + 26 + d} />)}
          </>
        )}
        <Board x={right - 3} y={top} w={3.4} h={bottom - top} fill="cut" on={lit && has} ghost={!has} />
        {!has && lit && <rect x={right - 5.5} y={top - 1} width={8.5} height={bottom - top + 2} rx={3} fill="none" stroke={C.accent} strokeWidth={1.6} strokeDasharray="4 3" />}
        <Label x={x + w / 2} y={y + 184} text={s.t(has ? 'words.withBack' : 'words.withoutBack')} on={lit} ink />
        <line x1={right - 1.5} y1={bottom + 2} x2={x + w / 2 + 22} y2={y + 174} stroke={lit ? C.accent : C.faint} strokeWidth={0.9} />
      </g>
    );
  });
  const say = (path: 'construction.carcass.sinkBack' | 'construction.carcass.ovenBack') => s.t(s.yes(path) ? 'words.withBack' : 'words.withoutBack');
  return { height: 202, alt: s.t('alt.carcass.noBack', { sink: say('construction.carcass.sinkBack'), oven: say('construction.carcass.ovenBack') }), body };
}

const SIZES = { baseH: 'construction.sizes.baseH', baseD: 'construction.sizes.baseD', wallH: 'construction.sizes.wallH', wallD: 'construction.sizes.wallD' } as const;
const DEEP = [['tall', 'construction.sizes.tallD', 2140], ['wardrobe', 'construction.sizes.wardrobeD', 2320], ['sliding', 'construction.sizes.slidingD', 2320], ['dressing', 'construction.sizes.dressingD', 2320], ['bath', 'construction.sizes.bathD', 600], ['shelves', 'construction.sizes.shelvesD', 1900]] as const;
export function newSizesScene(s: Sheet): Scene {
  const active = DEEP.find(([, path]) => s.on(path));
  return active ? depthsScene(s, active) : kitchenScene(s);
}
function kitchenScene(s: Sheet): Scene {
  /* bucataria din lateral, la 0,1: perete, blat, corp de jos, corp suspendat */
  const k = 0.1, floor = 246, wall = 214, leg = s.k.legs.kitchenMm * k, top = 24;
  const bh = s.mm(SIZES.baseH) * k, bd = s.mm(SIZES.baseD) * k, wd = s.mm(SIZES.wallD) * k, baseTop = floor - leg - bh, blat = 4;
  const wh = Math.min(s.mm(SIZES.wallH) * k, baseTop - blat - 24 - top), wallBottom = clamp(floor - 148, top + wh, baseTop - blat - 24), on = (key: keyof typeof SIZES) => s.on(SIZES[key]);
  return {
    height: 258,
    alt: s.t('alt.sizes.kitchen', { baseH: s.text(SIZES.baseH), baseD: s.text(SIZES.baseD), wallH: s.text(SIZES.wallH), wallD: s.text(SIZES.wallD) }),
    body: (
      <>
        <Wall x={wall} y1={3} y2={floor} />
        <Floor x1={70} x2={wall} y={floor} />
        {[wall - bd + 13, wall - 9].map((x) => <Board key={x} x={x} y={floor - leg} w={3} h={leg} fill="metal" thin />)}
        <Board x={wall - bd} y={baseTop} w={bd} h={bh} fill="seen" on={on('baseH') || on('baseD')} />
        <Board x={wall - bd - 3} y={baseTop + 1} w={2.4} h={bh - 1} fill="front" thin />
        <Board x={wall - Math.max(bd, 60) - 5} y={baseTop - blat} w={Math.max(bd, 60) + 5} h={blat} fill="cut" thin />
        <Board x={wall - wd} y={wallBottom - wh} w={wd} h={wh} fill="seen" on={on('wallH') || on('wallD')} />
        <Board x={wall - wd - 3} y={wallBottom - wh} w={2.4} h={wh} fill="front" thin />
        <Dim axis="y" a={baseTop} b={baseTop + bh} at={wall - bd - 26} from={wall - bd} text={s.text(SIZES.baseH)} on={on('baseH')} />
        <Dim axis="x" a={wall - bd} b={wall} at={baseTop - blat - 12} from={baseTop} text={s.text(SIZES.baseD)} on={on('baseD')} side="before" />
        <Dim axis="y" a={wallBottom - wh} b={wallBottom} at={wall - wd - 26} from={wall - wd} text={s.text(SIZES.wallH)} on={on('wallH')} side="before" />
        <Dim axis="x" a={wall - wd} b={wall} at={wallBottom - wh - 12} from={wallBottom - wh} text={s.text(SIZES.wallD)} on={on('wallD')} side="before" />
        <Label x={wall + 14} y={wallBottom - wh / 2} text={s.t('words.wallUnit')} anchor="start" ink={on('wallH') || on('wallD')} />
        <Label x={wall + 14} y={baseTop + bh / 2} text={s.t('words.baseUnit')} anchor="start" ink={on('baseH') || on('baseD')} />
      </>
    ),
  };
}
function depthsScene(s: Sheet, active: (typeof DEEP)[number]): Scene {
  const k = 0.08, floor = 230, cell = (W - 6) / DEEP.length;
  return {
    height: 256,
    alt: s.t('alt.sizes.depth', { what: s.t(`words.${active[0]}`), value: s.text(active[1]) }),
    body: (
      <>
        <Floor x1={3} x2={W - 3} y={floor} />
        {DEEP.map(([kind, path, high], i) => {
          const lit = s.on(path), d = Math.min(s.mm(path) * k, cell - 9), h = high * k, right = 3 + cell * (i + 1) - 5, x = right - d, base = kind === 'bath' ? floor - 30 : floor - 7, y = base - h;
          return (
            <g key={kind}>
              <line x1={right + 1} y1={38} x2={right + 1} y2={floor} stroke={C.faint} strokeWidth={1.4} />
              {kind !== 'bath' && [x + 5, right - 7].map((p) => <Board key={p} x={p} y={base} w={2.4} h={7} fill="metal" thin />)}
              <Board x={x} y={y} w={d} h={h} fill="seen" on={lit} />
              {(kind === 'tall' || kind === 'wardrobe' || kind === 'bath') && <Board x={x - 3} y={y} w={2.4} h={h} fill="front" thin />}
              {/* usile glisante stau in corp, una in spatele celeilalte */}
              {kind === 'sliding' && [1, 4.4].map((at) => <Board key={at} x={x + at} y={y + 3} w={2.2} h={h - 6} fill="front" thin />)}
              {kind === 'dressing' && <path d={`M${x + 3} ${y + 26}H${right - 3}M${(x + right) / 2} ${y + 26}l-9 9v52h18v-52z`} fill="none" stroke={C.line} strokeWidth={1.1} />}
              {kind === 'shelves' && [1, 2, 3, 4].map((n) => <line key={n} x1={x} y1={y + (h * n) / 5} x2={right} y2={y + (h * n) / 5} stroke={C.line} strokeWidth={1} />)}
              {kind === 'bath' && <path d={`M${x + 1} ${y}q1 -8 5 -8H${right - 5}q4 0 4 8z`} fill={C.paper} stroke={C.line} strokeWidth={1} />}
              {lit && <Dim axis="x" a={x} b={right} at={kind === 'bath' ? y - 21 : y - 12} from={kind === 'bath' ? y - 9 : y} text={s.text(path)} on over />}
              <Label x={3 + cell * (i + 0.5)} y={floor + 16} text={s.t(`words.${kind}`)} on={lit} size={lit ? 11.5 : 11} />
            </g>
          );
        })}
      </>
    ),
  };
}
