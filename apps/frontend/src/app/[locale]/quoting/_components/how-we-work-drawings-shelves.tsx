'use client';

import { deepest, fixedOrder, PROBE } from './how-we-work-drawings-geometry';
import { CamCorner, EuroCorner, Lying, Upright, type Corner } from './how-we-work-drawings-joints';
import { Board, Bore, C, Choice, clamp, columns, Dim, Floor, Hole, Label, Lens, Screw, W, widthOf, type Box, type Scene, type Sheet } from './how-we-work-drawings-kit';

// Politele: cat stau retrase, randurile de gauri, cat pot fi de late, cate sunt fixe si cum se prind cele fixe.
const { G } = PROBE;
const RAFIX = 20, RAFIX_AXIS = 9.5, BOLT = 5;

export function shelfSetbackScene(s: Sheet): Scene {
  const front = 'construction.shelves.frontMm', rear = 'construction.shelves.rearMm', side = 'construction.shelves.sideMm', back = s.on(rear);
  const k = Math.min(0.2, 122 / s.k.sizes.baseD), z = 6, x = 14, y = 24, w = PROBE.W * k, d = s.k.sizes.baseD * k, t = G * k;
  /* coltul marit: in fata sau in spate, dupa cota pe care se lucreaza; laterala din dreapta */
  const lens: Box = [178, 10, 158, 156], ix = 286, play = s.mm(side) * z, edge = back ? 46 : 132, gap = Math.min(s.mm(back ? rear : front) * z, 78);
  const from: Box = back ? [x + w - 14, y - 7, 18, 18] : [x + w - 14, y + d - 12, 18, 18];
  return {
    height: 196,
    alt: s.t('alt.shelves.setbackMm', { front: s.text(front), rear: s.text(rear), side: s.text(side) }),
    body: (
      <>
        <Board x={x} y={y - 2} w={w} h={2.5} fill="paper" thin />
        <Board x={x + t} y={y + s.mm(rear) * k} w={w - 2 * t} h={d - (s.mm(rear) + s.mm(front)) * k} fill="seen" />
        <Board x={x} y={y} w={t} h={d} fill="cut" /><Board x={x + w - t} y={y} w={t} h={d} fill="cut" />
        <Label x={x + w / 2} y={y + d / 2} text={s.t('words.shelf')} flat />
        <Label x={x + w / 2 - 14} y={y + d + 14} text={s.t('words.front')} />
        <Label x={x + w / 2 - 14} y={y + d + 40} text={s.t('words.fromAbove')} size={11} />
        <Lens from={from} to={lens} note={s.t('zoom', { n: s.fmt(Math.round(z / k)) })}>
          {back && <Board x={170} y={edge - 16} w={ix + 60 - 170} h={16} fill="paper" />}
          <Board x={160} y={back ? edge + gap : -20} w={ix - play - 160} h={back ? 200 : edge - gap + 20} fill="seen" />
          <Board x={ix} y={back ? edge : -20} w={80} h={back ? 200 : edge + 20} fill="cut" />
          {!back && <line x1={170} y1={edge} x2={ix} y2={edge} stroke={C.muted} strokeWidth={0.9} strokeDasharray="5 3" />}
          <Label x={216} y={back ? 148 : 30} text={s.t('words.shelf')} flat />
          <Label x={311} y={back ? 148 : 30} text={s.t('words.side')} flat size={11} />
          {!back && <Label x={232} y={edge + 16} text={s.t('words.frontOfCabinet')} size={11} />}
          {back && <Label x={232} y={edge - 26} text={s.t('words.back')} size={11} />}
          <Dim axis="y" a={back ? edge : edge - gap} b={back ? edge + gap : edge} at={208} text={s.text(back ? rear : front)} on={s.on(back ? rear : front)} />
          <Dim axis="x" a={ix - play} b={ix} at={back ? 128 : 62} text={s.text(side)} on={s.on(side)} side="before" />
        </Lens>
      </>
    ),
  };
}
export function shelfRowsScene(s: Sheet): Scene {
  const front = 'shelves.frontMm', rear = 'shelves.rearMm', D = s.k.sizes.baseD, k = Math.min(284 / D, 0.62), x = 28, y = 22, h = 132, mid = y + 72, step = 32 * k, extra = s.r.shelves.extraPositions, mode = s.r.shelves.holes;
  const n = mode === 'EXACT' ? 0 : mode === 'ROWS' ? 3 : Math.min(3, extra), rows = Array.from({ length: 2 * n + 1 }, (_, i) => mid + (i - n) * step), a = Math.min(s.mm(front), D / 2 - 20), b = Math.min(s.mm(rear), D / 2 - 20);
  const xs = [x + a * k, x + (D - b) * k], name = s.t('words.shelf');
  /* numele politei sta intre randuri; daca nu incape, in golul cel mai lat, ca sa nu cada peste gauri */
  const gaps = [[xs[0]!, xs[1]!], [x, xs[0]!], [xs[1]!, x + D * k]] as const, room = widthOf(name) + 12, [l, r] = gaps[0][1] - gaps[0][0] >= room ? gaps[0] : gaps.reduce((best, g) => (g[1] - g[0] > best[1] - best[0] ? g : best));
  return {
    height: 204,
    alt: s.t('alt.shelves.rowMm', { front: s.text(front), rear: s.text(rear), count: rows.length }),
    body: (
      <>
        <Label x={x} y={10} text={s.t('words.front')} anchor="start" />
        <Label x={x + D * k} y={10} text={s.t('words.rear')} anchor="end" />
        <Board x={x} y={y} w={D * k} h={h} torn="tb" fill="seen" />
        {/* polita sta pe gaura din mijloc */}
        <Board x={x + s.k.shelves.frontMm * k} y={mid - 3.4 - G * k} w={(D - s.k.shelves.frontMm - s.k.shelves.rearMm) * k} h={G * k} fill="front" />
        <Label x={(l + r) / 2} y={mid - 3.4 - G * k - 11} text={name} flat />
        {xs.map((cx, i) => rows.map((cy) => <Hole key={`${i}${cy}`} x={cx} y={cy} r={3} on={s.on(i ? rear : front)} />))}
        <Dim axis="x" a={x} b={xs[0]!} at={y + h + 19} from={[y + h, rows[rows.length - 1]! + 4]} text={s.text(front)} on={s.on(front)} side="after" />
        <Dim axis="x" a={xs[1]!} b={x + D * k} at={y + h + 19} from={[rows[rows.length - 1]! + 4, y + h]} text={s.text(rear)} on={s.on(rear)} side="before" />
        <Label x={x + (D * k) / 2} y={195} text={s.t('words.sideInside')} size={11} />
      </>
    ),
  };
}

/* polita sub greutate: cu cat e mai lata, cu atat se lasa mai mult la mijloc */
export function shelfSpanScene(s: Sheet): Scene {
  const rows = [['clothes', 'construction.shelves.maxSpanMm'], ['dishes', 'construction.shelves.maxSpanKitchenMm'], ['books', 'construction.shelves.maxSpanBooksMm']] as const, k = 0.15, x = 92;
  return {
    height: 210,
    alt: s.t('alt.shelves.maxSpanMm', { clothes: s.text(rows[0][1]), dishes: s.text(rows[1][1]), books: s.text(rows[2][1]) }),
    body: rows.map(([kind, path], i) => {
      const lit = s.on(path), w = s.mm(path) * k, y = 44 + i * 67, sag = clamp(w * w * 0.0002, 1, 7.5), color = lit ? C.accent : C.line;
      const things = Math.max(1, Math.floor((w - 8) / 25)), pad = (w - things * 25) / 2;
      return (
        <g key={kind}>
          <Label x={8} y={y - 8} text={s.t(`words.${kind}`)} anchor="start" ink={lit} />
          {[x - 5, x + w].map((p) => <Board key={p} x={p} y={y - 30} w={5} h={40} fill="seen" thin />)}
          {Array.from({ length: things }, (_, n) => {
            const cx = x + pad + n * 25 + 12.5, u = (cx - x) / w, base = y + sag * 4 * u * (1 - u);
            return kind === 'clothes' ? <g key={n}>{[0, 1, 2].map((m) => <rect key={m} x={cx - 9.5} y={base - 6 - m * 6} width={19} height={5.4} rx={2.4} fill={C.seen} stroke={C.line} strokeWidth={0.8} />)}</g>
              : kind === 'dishes' ? <g key={n}>{[0, 1, 2, 3].map((m) => <path key={m} d={`M${cx - 9.5} ${base - 3.2 - m * 3.4}h19l-4 2.8h-11z`} fill={C.paper} stroke={C.line} strokeWidth={0.8} />)}</g>
                : <g key={n}>{[0, 1, 2, 3].map((m) => <rect key={m} x={cx - 11.5 + m * 5.6} y={base - 19 - (m % 2) * 4} width={5} height={19 + (m % 2) * 4} fill={m % 2 ? C.cut : C.seen} stroke={C.line} strokeWidth={0.8} />)}</g>;
          })}
          <path d={`M${x} ${y}Q${x + w / 2} ${y + 2 * sag} ${x + w} ${y}v4.5Q${x + w / 2} ${y + 2 * sag + 4.5} ${x} ${y + 4.5}z`} fill={C.paper} />
          <path d={`M${x} ${y}Q${x + w / 2} ${y + 2 * sag} ${x + w} ${y}v4.5Q${x + w / 2} ${y + 2 * sag + 4.5} ${x} ${y + 4.5}z`} fill={lit ? C.lit : C.front} stroke={color} strokeWidth={1.2} strokeLinejoin="round" />
          <Dim axis="x" a={x} b={x + w} at={y + 23} from={y + 9} text={s.text(path)} on={lit} />
        </g>
      );
    }),
  };
}

function RafixCorner({ s, c, on, parts }: { s: Sheet; c: Corner; on: boolean; parts?: boolean }) {
  const inner = c.x + G * c.k, low = c.y + (G * c.k) / 2, centre = inner + s.mm('joinery.rafixDistanceMm') * c.k, r = (RAFIX * c.k) / 2, deep = Math.min(s.mm('joinery.rafixDepthMm'), deepest('rafix')) * c.k, axis = low - RAFIX_AXIS * c.k, left = Math.max(inner, centre - r), bolt = BOLT * c.k;
  return (
    <>
      <Upright {...c} /><Lying {...c} />
      <Bore x={left} y={low - deep} w={centre + r - left} h={deep} on={on} />
      <rect x={left + 1.5} y={low - deep + 2} width={centre + r - left - 3} height={deep - 2} rx={2} fill={on && !parts ? C.lit : C.metal} stroke={C.metalLine} strokeWidth={0.8} />
      <rect x={inner - 13 * c.k} y={axis - bolt / 2} width={13 * c.k + Math.min(centre - inner, 12 * c.k)} height={bolt} fill={C.metal} stroke={C.metalLine} strokeWidth={0.9} />
      {[0, 1, 2, 3].map((i) => <line key={i} x1={inner - (2 + i * 3) * c.k} y1={axis - bolt / 2} x2={inner - (3.4 + i * 3) * c.k} y2={axis + bolt / 2} stroke={C.metalLine} strokeWidth={0.8} />)}
      <circle cx={centre} cy={low} r={2.4} fill={C.metalLine} />
    </>
  );
}
export function fixedShelfScene(s: Sheet): Scene {
  const kind = 'joinery.fixedShelf', depth = 'joinery.rafixDepthMm', distance = 'joinery.rafixDistanceMm', chosen = s.pick(kind);
  if (!s.on(depth, distance)) {
    return {
      height: 178,
      alt: s.t('alt.shelves.fixed', { answer: s.t(`words.fixedShelf.${chosen}`) }),
      body: (['RAFIX20', 'SAME'] as const).map((one, i) => {
        const box = columns(2, 3, 172)[i]!, on = one === chosen, lit = on && s.on(kind), c: Corner = { x: box[0] + 14, y: 70, k: 1.9, high: 118, long: 98 };
        return <Choice key={one} box={box} name={s.t(`words.fixedShelf.${one}`)} chosen={on} lit={lit}>{one === 'RAFIX20' ? <RafixCorner s={s} c={c} on={lit} /> : s.k.joints.screw === 'EURO' ? <EuroCorner c={c} on={lit} /> : <CamCorner s={s} c={c} on={lit} />}</Choice>;
      }),
    };
  }
  const c: Corner = { x: 40, y: 74, k: 3.6, high: 128, long: 220 }, inner = c.x + G * c.k, low = c.y + (G * c.k) / 2, most = deepest('rafix'), deep = Math.min(s.mm(depth), most) * c.k, off = s.mm(distance) * c.k, r = (RAFIX * c.k) / 2;
  return {
    height: 178,
    alt: s.t('alt.shelves.fixedSizes', { depth: s.text(depth), distance: s.text(distance) }),
    body: (
      <>
        <RafixCorner s={s} c={c} on parts />
        <Dim axis="y" a={low - deep} b={low} at={Math.min(inner + off + r + 18, 306)} from={inner + off + r} text={s.text(depth)} on={s.on(depth)} />
        <line x1={inner + off} y1={low - deep - 6} x2={inner + off} y2={low + 24} stroke={C.muted} strokeWidth={0.8} strokeDasharray="7 2 2 2" />
        <Dim axis="x" a={inner} b={inner + off} at={low + 20} from={low} text={s.text(distance)} on={s.on(distance)} />
        <Label x={250} y={24} text={s.t('words.fixedShelfWord')} />
        <Label x={c.x + (G * c.k) / 2} y={153} text={s.t('words.side')} />
        {s.mm(depth) > most && <Label x={W - 6} y={168} text={s.t('words.drilledTo', { value: s.fmt(most) })} anchor="end" size={11} />}
      </>
    ),
  };
}

/* polita din laterala: cea fixa e prinsa cu surub, cea mobila sta pe un buton */
function ShelfEnd({ x, y, fixed, on }: { x: number; y: number; fixed: boolean; on: boolean }) {
  const t = 14;
  return (
    <>
      <Board x={x} y={y - 26} w={t} h={52} torn="tb" fill="cut" />
      <Board x={x + t + (fixed ? 0 : 1)} y={y - t / 2} w={62} h={t} torn="r" fill="cut" on={fixed && on} />
      {fixed ? <Screw x={x} y={y} to="r" length={40} d={5.6} on={on} /> : <><rect x={x + t - 6} y={y + t / 2 + 0.6} width={14} height={4} rx={1.6} fill={C.metal} stroke={C.metalLine} strokeWidth={0.9} /></>}
    </>
  );
}
export function fixedCountScene(s: Sheet): Scene {
  const tall = 'construction.shelves.fixedTall', column = 'construction.shelves.fixedColumn', floor = 184, high = 158, t = 4;
  const cabinet = (kind: 'tall' | 'column') => {
    const path = kind === 'tall' ? tall : column, lit = s.on(path), n = Math.round(s.mm(path)), w = kind === 'tall' ? 62 : 52, x = kind === 'tall' ? 16 : W - 16 - w, top = floor - 8 - high;
    /* la coloana, aparatul sta intre doua polite fixe, numarate si ele; restul se iau din mijlocul celui mai inalt gol, ca in motor */
    const held = kind === 'column' ? [0.36, 0.64] : [], loose = kind === 'column' ? [0.12, 0.24, 0.76, 0.88] : [0.2, 0.4, 0.6, 0.8];
    const order = fixedOrder(held, loose), fixed = new Set(order.slice(0, Math.max(n, held.length))), counted = new Set(order.slice(0, n));
    return (
      <g key={kind}>
        {[x + 6, x + w - 10].map((p) => <Board key={p} x={p} y={floor - 8} w={4} h={8} fill="metal" thin />)}
        <Board x={x} y={top} w={w} h={high} fill="paper" />
        <Board x={x} y={top} w={t} h={high - t} fill="seen" thin /><Board x={x + w - t} y={top} w={t} h={high - t} fill="seen" thin />
        <Board x={x + t} y={top} w={w - 2 * t} h={t} fill="seen" thin /><Board x={x} y={floor - 8 - t} w={w} h={t} fill="seen" thin />
        {kind === 'column' && <><Board x={x + t + 2} y={top + high * 0.36 + t + 1} w={w - 2 * t - 4} h={high * 0.28 - t - 2} fill="metal" thin /><rect x={x + t + 7} y={top + high * 0.46} width={w - 2 * t - 14} height={high * 0.13} rx={2} fill={C.paper} stroke={C.metalLine} strokeWidth={0.9} /></>}
        {[...held, ...loose].map((f) => {
          const y = top + high * f, own = fixed.has(f), shown = lit && counted.has(f);
          return (
            <g key={f}>
              <Board x={x + t} y={y} w={w - 2 * t} h={t} fill={own ? 'cut' : 'seen'} on={shown} thin />
              {own ? [x - 1.5, x + w - t - 1.5].map((p) => <rect key={p} x={p} y={y + 0.8} width={t + 3} height={2.4} rx={0.8} fill={shown ? C.accent : C.ink} />) : [x + t + 2.6, x + w - t - 2.6].map((p) => <circle key={p} cx={p} cy={y + t + 1.7} r={1.4} fill={C.ink} />)}
            </g>
          );
        })}
        <Label x={x + w / 2} y={floor + 15} text={s.t(`words.${kind === 'tall' ? 'wardrobe' : 'column'}`)} />
        <Label x={x + w / 2} y={floor + 33} text={s.text(path)} on={lit} ink />
      </g>
    );
  };
  const lit = s.on(tall, column);
  return {
    height: 228,
    alt: s.t('alt.shelves.fixedCount', { tall: s.text(tall), column: s.text(column) }),
    body: (
      <>
        <Floor x1={6} x2={92} y={floor} /><Floor x1={W - 82} x2={W - 6} y={floor} />
        {cabinet('tall')}{cabinet('column')}
        <ShelfEnd x={126} y={56} fixed on={lit} /><Label x={168} y={16} text={s.t('words.fixedShelfWord')} ink={lit} />
        <ShelfEnd x={126} y={144} fixed={false} on={false} /><Label x={168} y={104} text={s.t('words.looseShelf')} />
      </>
    ),
  };
}
