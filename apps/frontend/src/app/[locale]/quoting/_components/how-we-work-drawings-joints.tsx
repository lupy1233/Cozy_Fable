'use client';

import { deepest, EURO_MM, euroDepth, jointPositions, PROBE } from './how-we-work-drawings-geometry';
import { Board, Bore, C, Choice, columns, Cross, Dim, Eye, Label, Leader, Screw, W, type Scene, type Sheet } from './how-we-work-drawings-kit';

// Prinderea placilor: surubul dintre doua placi, locul prinderilor, prinderea de la vedere.
const { G } = PROBE;
const SCREW = { d: 7, length: EURO_MM };       // eurosurubul 7 × 50
const CUP = 25, CUP_SCREW = 5;                 // prinderea care se desface: carcasa Ø25, surubul de 5

/* doua placi in sectiune: una in picioare, in stanga, si una culcata care se opreste in ea. `x` = fata din stanga, `y` = axul celei culcate */
export interface Corner { x: number; y: number; k: number; high: number; long: number }
export const Upright = ({ x, y, k, high, on }: Corner & { on?: boolean }) => <Board x={x} y={y - high / 2} w={G * k} h={high} torn="tb" fill="cut" on={on} />;
export const Lying = ({ x, y, k, long }: Corner) => <Board x={x + G * k} y={y - (G * k) / 2} w={long} h={G * k} torn="r" fill="cut" />;

export function EuroCorner({ c, on, cap = false }: { c: Corner; on: boolean; cap?: boolean }) {
  return (
    <>
      <Upright {...c} /><Lying {...c} />
      <Screw x={c.x} y={c.y} to="r" length={SCREW.length * c.k} d={SCREW.d * c.k} on={on} />
      {cap && <rect x={c.x - 4} y={c.y - 7 * c.k} width={4} height={14 * c.k} rx={1.5} fill={on ? C.accent : C.metal} stroke={on ? C.accent : C.metalLine} strokeWidth={1} />}
    </>
  );
}
export function CamCorner({ s, c, on }: { s: Sheet; c: Corner; on: boolean }) {
  const j = s.r.joinery, inner = c.x + G * c.k, cam = inner + j.camDistanceMm * c.k, half = (j.camDiameterMm * c.k) / 2, bottom = c.y + (G * c.k) / 2, bolt = 6 * c.k;
  return (
    <>
      <Upright {...c} /><Lying {...c} />
      <Bore x={inner} y={c.y - bolt / 2 - 1} w={cam - inner} h={bolt + 2} />
      <rect x={inner - j.boltFaceDepthMm * c.k} y={c.y - bolt / 2} width={cam - inner + j.boltFaceDepthMm * c.k} height={bolt} fill={on ? C.lit : C.metal} stroke={on ? C.accent : C.metalLine} strokeWidth={1} />
      <rect x={cam - half} y={c.y - half * 0.62} width={2 * half} height={bottom - c.y + half * 0.62} fill={C.paper} />
      <rect x={cam - half} y={c.y - half * 0.62} width={2 * half} height={bottom - c.y + half * 0.62} rx={2} fill={on ? C.lit : C.metal} stroke={on ? C.accent : C.metalLine} strokeWidth={1.4} />
      <Cross x={cam} y={bottom - 7} r={4.5} on={on} />
    </>
  );
}

export function hiddenJointScene(s: Sheet): Scene {
  if (s.on('joinery.dowels')) return dowelsScene(s);
  const path = 'construction.joints.screw', chosen = s.pick(path);
  return {
    height: 178,
    alt: s.t('alt.joints.hidden', { answer: s.t(`words.screw.${chosen}`) }),
    body: (['EURO', 'CAM'] as const).map((kind, i) => {
      const box = columns(2, 3, 172)[i]!, on = kind === chosen, lit = on && s.on(path), c: Corner = { x: box[0] + 14, y: 76, k: 1.9, high: 126, long: 98 };
      return <Choice key={kind} box={box} name={s.t(`words.screw.${kind}`)} chosen={on} lit={lit}>{kind === 'EURO' ? <EuroCorner c={c} on={lit} /> : <CamCorner s={s} c={c} on={lit} />}</Choice>;
    }),
  };
}
/* unde se pune si diblu: corpul din fata, cu imbinarile lui */
function dowelsScene(s: Sheet): Scene {
  const path = 'joinery.dowels', chosen = s.pick(path);
  return {
    height: 210,
    alt: s.t('alt.joints.dowels', { answer: s.t(`words.dowels.${chosen}`) }),
    body: (
      <>
        {(['NONE', 'RAILS', 'ALL'] as const).map((kind, i) => {
          const box = columns(3, 3, 176)[i]!, on = kind === chosen, lit = on && s.on(path), t = 9, x = box[0] + 15, w = box[2] - 30, y = 20, h = 104;
          const under = s.k.carcass.bottom === 'UNDER_SIDES', low = y + h - t / 2;
          /* un surub la fiecare imbinare, diblul langa el, deseme mai mare ca sa se vada */
          const mark = (cx: number, cy: number, down: boolean, dowel: boolean) => <rect key={`${cx}${cy}${dowel}`} x={down ? cx - (dowel ? 2.6 : 1) : cx - 9} y={down ? cy - 9 : cy - (dowel ? 2.6 : 1)} width={down ? (dowel ? 5.2 : 2) : 18} height={down ? 18 : dowel ? 5.2 : 2} rx={dowel ? 2 : 0} fill={dowel ? (lit ? C.accent : C.ink) : C.metalLine} />;
          const tops = [x + t, x + w - t], lows = under ? [x + t / 2, x + w - t / 2] : tops;
          return (
            <Choice key={kind} box={box} name={s.t(`words.dowels.${kind}`)} chosen={on} lit={lit}>
              <Board x={x} y={y} w={t} h={h - (under ? t : 0)} fill="cut" /><Board x={x + w - t} y={y} w={t} h={h - (under ? t : 0)} fill="cut" />
              <Board x={under ? x : x + t} y={y + h - t} w={under ? w : w - 2 * t} h={t} fill="cut" />
              <Board x={x + t} y={y} w={w - 2 * t} h={t} fill="cut" />
              {tops.map((cx) => mark(cx, y + 2, false, false))}
              {lows.map((cx, n) => (under ? mark(cx + (n ? 2.6 : -2.6), low - t / 2, true, false) : mark(cx, low + 2, false, false)))}
              {kind !== 'NONE' && tops.map((cx) => mark(cx, y + 6.4, false, true))}
              {kind === 'ALL' && lows.map((cx, n) => (under ? mark(cx + (n ? -1.6 : 1.6), low - t / 2, true, true) : mark(cx, low - 2, false, true)))}
            </Choice>
          );
        })}
        <rect x={78} y={193.5} width={18} height={5.2} rx={2} fill={C.ink} /><Label x={101} y={196} text={s.t('words.dowel')} anchor="start" size={11} />
        <rect x={204} y={195} width={18} height={2} fill={C.metalLine} /><Label x={227} y={196} text={s.t('words.screwWord')} anchor="start" size={11} />
      </>
    ),
  };
}

export function euroHolesScene(s: Sheet): Scene {
  const face = 'joinery.confirmatFaceDiameterMm', edge = 'joinery.confirmatEdgeDiameterMm', depth = 'joinery.confirmatEdgeDepthMm';
  /* la 3,2 px pe mm: tot ce se poate scrie are loc la scara */
  const k = 3.2, c: Corner = { x: 42, y: 84, k, high: 150, long: 230 }, inner = c.x + G * k, d1 = s.mm(face) * k, d2 = s.mm(edge) * k;
  const asked = s.mm(depth), least = euroDepth(0), deep = euroDepth(asked) * k;
  return {
    height: 178,
    alt: s.t('alt.joints.euroHoles', { face: s.text(face), edge: s.text(edge), depth: s.text(depth) }),
    body: (
      <>
        <Upright {...c} /><Lying {...c} />
        <Bore x={c.x} y={c.y - d1 / 2} w={G * k} h={d1} on={s.on(face)} />
        <Bore x={inner} y={c.y - d2 / 2} w={deep} h={d2} on={s.on(edge) || s.on(depth)} />
        <g opacity={0.45}><Screw x={c.x} y={c.y} to="r" length={SCREW.length * k} d={SCREW.d * k * 0.8} /></g>
        <Dim axis="y" a={c.y - d1 / 2} b={c.y + d1 / 2} at={20} from={c.x} text={`Ø${s.text(face)}`} on={s.on(face)} over />
        {inner + deep < 270
          ? <Dim axis="y" a={c.y - d2 / 2} b={c.y + d2 / 2} at={inner + deep + 14} from={inner + deep} text={`Ø${s.text(edge)}`} on={s.on(edge)} />
          : <><Leader x1={inner + 176} y1={c.y - 38} x2={inner + 186} y2={c.y - d2 / 2} on={s.on(edge)} /><Label x={inner + 174} y={c.y - 44} text={`Ø${s.text(edge)}`} on={s.on(edge)} /></>}
        <Dim axis="x" a={inner} b={inner + asked * k} at={c.y + (G * k) / 2 + 17} from={c.y + d2 / 2} text={s.text(depth)} on={s.on(depth)} />
        {asked < least && <Label x={W - 6} y={c.y + (G * k) / 2 + 40} text={s.t('words.drilledTo', { value: s.fmt(least) })} anchor="end" size={11} />}
        <Label x={c.x + (G * k) / 2} y={169} text={s.t('words.through')} size={11} />
        <Label x={inner + 90} y={20} text={s.t('words.intoEnd')} size={11} />
      </>
    ),
  };
}

/* laterala din profil pe fundul ei, cu suruburile de jos; `length` = adancimea corpului */
function JointRow({ s, y, length, k, dims, end, step }: { s: Sheet; y: number; length: number; k: number; dims: 'end' | 'step'; end: number; step: number }) {
  const x = 26, places = jointPositions(length, end, step), at = (mm: number) => x + mm * k, t = 9, lit = dims === 'end' ? s.on('construction.joints.endMm') : s.on('construction.joints.maxStepMm');
  return (
    <>
      <Board x={x} y={y} w={length * k} h={38} torn="t" fill="seen" />
      <Board x={x} y={y + 38} w={length * k} h={t} fill="cut" />
      {places.map((p) => <Screw key={p} x={at(p)} y={y + 38 + t} to="u" length={30} d={5.5} on={lit} />)}
    </>
  );
}
export function jointEndScene(s: Sheet): Scene {
  const path = 'construction.joints.endMm', D = s.k.sizes.baseD, k = 284 / D, end = s.mm(path), places = jointPositions(D, end, s.k.joints.maxStepMm), x = 26, y = 26, base = y + 47, last = places[places.length - 1]!;
  return {
    height: 132,
    alt: s.t('alt.joints.endMm', { value: s.text(path), count: places.length }),
    body: (
      <>
        <Label x={x} y={11} text={s.t('words.front')} anchor="start" />
        <Label x={x + D * k} y={11} text={s.t('words.rear')} anchor="end" />
        <JointRow s={s} y={y} length={D} k={k} dims="end" end={end} step={s.k.joints.maxStepMm} />
        <Dim axis="x" a={x} b={x + end * k} at={base + 18} from={base} text={s.text(path)} on={s.on(path)} side="after" />
        <Dim axis="x" a={x + last * k} b={x + D * k} at={base + 18} from={base} text={s.text(path)} side="before" />
        <Label x={x + ((places[0]! + (places[1] ?? D)) / 2) * k} y={y + 18} text={s.t('words.side')} flat />
        <Label x={W / 2} y={base + 44} text={s.t('words.fromSide')} size={11} />
      </>
    ),
  };
}
export function jointStepScene(s: Sheet): Scene {
  const path = 'construction.joints.maxStepMm', step = s.mm(path), end = s.k.joints.endMm, exact = 2 * end + step, more = exact + 50, k = 284 / more, x = 26, lit = s.on(path);
  /* sus: pana la cota ramane fara surub la mijloc; jos: corpul putin mai adanc primeste inca unul */
  const rows = [{ y: 8, length: exact }, { y: 104, length: more }];
  return {
    height: 192,
    alt: s.t('alt.joints.maxStepMm', { value: s.text(path) }),
    body: rows.map(({ y, length }, i) => {
      const places = jointPositions(length, end, step), base = y + 47;
      return (
        <g key={length}>
          <JointRow s={s} y={y} length={length} k={k} dims="step" end={end} step={step} />
          {i === 0 ? <Dim axis="x" a={x + places[0]! * k} b={x + places[1]! * k} at={base + 17} from={base} text={s.t('words.atMost', { value: s.text(path) })} on={lit} />
            : places.slice(1).map((p, n) => <Dim key={p} axis="x" a={x + places[n]! * k} b={x + p * k} at={base + 17} from={base} text={s.fmt(p - places[n]!)} />)}
        </g>
      );
    }),
  };
}

function CupCorner({ s, c, on, parts }: { s: Sheet; c: Corner; on: (part: 'cup' | 'screw') => boolean; parts?: boolean }) {
  const inner = c.x + G * c.k, deep = Math.min(s.mm('joinery.seenDepthMm'), deepest('cup')) * c.k, off = s.mm('joinery.seenOffsetMm') * c.k, r = (CUP * c.k) / 2, long = s.mm('joinery.seenScrewDepthMm') * c.k, th = CUP_SCREW * c.k;
  return (
    <>
      <Upright {...c} /><Lying {...c} />
      <Bore x={inner} y={c.y - th / 2} w={Math.min(long, c.long - 6)} h={th} on={on('screw') && parts} />
      <Bore x={inner - deep} y={c.y - off - r} w={deep} h={2 * r} on={on('cup')} />
      {/* piesa rotunda si surubul ei */}
      <rect x={inner - deep + 1.5} y={c.y - off - r + 2} width={deep - 1.5} height={2 * r - 4} rx={2} fill={on('cup') && !parts ? C.lit : C.metal} stroke={C.metalLine} strokeWidth={0.8} />
      <g opacity={parts ? 0.55 : 1}><Screw x={inner - deep * 0.6} y={c.y} to="r" length={Math.min(long + deep * 0.6 - 2, c.long + deep * 0.6 - 10)} d={th * 1.05} on={on('screw') && !parts} /></g>
    </>
  );
}
export function visibleJointScene(s: Sheet): Scene {
  const kind = 'joinery.seen', depth = 'joinery.seenDepthMm', offset = 'joinery.seenOffsetMm', long = 'joinery.seenScrewDepthMm', chosen = s.pick(kind);
  if (!s.on(depth, offset, long)) {
    return {
      height: 192,
      alt: s.t('alt.joints.visible', { answer: s.t(`words.seen.${chosen}`) }),
      body: (['CUP25', 'SAME'] as const).map((one, i) => {
        const box = columns(2, 3, 186)[i]!, on = one === chosen, lit = on && s.on(kind), c: Corner = { x: box[0] + 42, y: 88, k: 1.7, high: 128, long: 82 };
        return (
          <Choice key={one} box={box} name={s.t(`words.seen.${one}`)} chosen={on} lit={lit}>
            <Eye x={box[0] + 17} y={c.y} to="r" on={lit} />
            {one === 'SAME' ? <EuroCorner c={c} on={lit} cap /> : <CupCorner s={s} c={c} on={() => lit} />}
          </Choice>
        );
      }),
    };
  }
  const c: Corner = { x: 58, y: 124, k: 3.1, high: 236, long: 216 }, inner = c.x + G * c.k, most = deepest('cup'), deep = Math.min(s.mm(depth), most) * c.k, off = s.mm(offset) * c.k, top = c.y - off - (CUP * c.k) / 2;
  return {
    height: 246,
    alt: s.t('alt.joints.visibleSizes', { depth: s.text(depth), offset: s.text(offset), screw: s.text(long) }),
    body: (
      <>
        <Eye x={24} y={c.y + 62} to="r" />
        <CupCorner s={s} c={c} on={(part) => (part === 'screw' ? s.on(long) : s.on(depth, offset))} parts />
        <Label x={206} y={26} text={s.t('words.housing')} anchor="start" />
        <Leader x1={202} y1={26} x2={inner - 6} y2={c.y - off - 12} />
        <Dim axis="x" a={inner - deep} b={inner} at={top - 15} from={top} text={s.text(depth)} on={s.on(depth)} />
        {[c.y - off, c.y].map((y, i) => <line key={i} x1={36} y1={y} x2={inner + 12} y2={y} stroke={C.muted} strokeWidth={0.8} strokeDasharray="7 2 2 2" />)}
        <Dim axis="y" a={c.y - off} b={c.y} at={42} text={s.text(offset)} on={s.on(offset)} side="before" beside />
        <Dim axis="x" a={inner} b={inner + s.mm(long) * c.k} at={c.y + (G * c.k) / 2 + 17} from={c.y + 8} text={s.text(long)} on={s.on(long)} />
        {s.mm(depth) > most && <Label x={W - 6} y={214} text={s.t('words.drilledTo', { value: s.fmt(most) })} anchor="end" size={11} />}
      </>
    ),
  };
}
