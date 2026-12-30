'use client';

import { production } from '@marketplace/pricing';
import { deepest, hingePositions, PROBE } from './how-we-work-drawings-geometry';
import { Board, Bore, C, clamp, Cross, Dim, Floor, Hole, Label, Leader, Lens, W, type Scene, type Sheet } from './how-we-work-drawings-kit';

// Usile si fronturile: rosturile, cate usi, cat de mari, balamalele.
const { G } = PROBE;

export function gapScene(s: Sheet): Scene {
  const path = 'construction.fronts.gapMm', all = s.mm(path), side = all / 2, lit = s.on(path), k = Math.min(0.2, 152 / s.k.sizes.baseH), z = 8, x = 12, y = 16, w = PROBE.W * k, h = s.k.sizes.baseH * k, g = Math.max(0.7, side * k), cx = 256, top = 52;
  return {
    height: 196,
    alt: s.t('alt.fronts.gapMm', { value: s.text(path), between: s.fmt(s.num(path)) }),
    body: (
      <>
        <Board x={x} y={y} w={w} h={h} fill="cut" />
        <Board x={x + g} y={y + g} w={w / 2 - 2 * g} h={h - 2 * g} fill="front" /><Board x={x + w / 2 + g} y={y + g} w={w / 2 - 2 * g} h={h - 2 * g} fill="front" />
        {[-7, 5].map((d) => <rect key={d} x={x + w / 2 + d} y={y + h / 2 - 16} width={2} height={32} rx={1} fill={C.ink} />)}
        <Label x={x + w / 2} y={y + h + 14} text={s.t('words.doorsFront')} />
        <Lens from={[x + w / 2 - 9, y - 6, 18, 18]} to={[176, 10, 160, 158]} note={s.t('zoom', { n: s.fmt(Math.round(z / k)) })}>
          <Board x={150} y={top} w={220} h={200} fill="cut" />
          <Board x={150} y={top + side * z} w={cx - side * z - 150} h={200} fill="front" />
          <Board x={cx + side * z} y={top + side * z} w={150} h={200} fill="front" />
          <Label x={cx} y={24} text={s.t('words.cabinetEdge')} size={11} />
          <Label x={204} y={152} text={s.t('words.door')} flat ink /><Label x={308} y={152} text={s.t('words.door')} flat ink />
          <Dim axis="y" a={top} b={top + side * z} at={204} text={s.text(path)} on={lit} />
          <Dim axis="x" a={cx - side * z} b={cx + side * z} at={122} text={s.fmt(s.num(path))} />
        </Lens>
      </>
    ),
  };
}

export function oneDoorScene(s: Sheet): Scene {
  const path = 'construction.fronts.oneDoorUpToMm', most = s.mm(path), lit = s.on(path), k = Math.min(0.2, 300 / (2 * most + 60)), h = s.k.sizes.baseH * k, floor = 172, leg = 11, y = floor - leg - h;
  /* stanga: cel mai lat corp cu o usa; dreapta: unul putin mai lat primeste doua */
  const one = most * k, two = (most + 60) * k, x1 = 86 - one / 2, x2 = 254 - two / 2;
  const doors = (x: number, w: number, n: number) => Array.from({ length: n }, (_, i) => <Board key={`${x}${i}`} x={x + 1 + (i * w) / n} y={y + 1} w={w / n - 2} h={h - 2} fill="front" on={lit && n === 1} />);
  return {
    height: 218,
    alt: s.t('alt.fronts.oneDoorUpToMm', { value: s.text(path) }),
    body: (
      <>
        <Floor x1={3} x2={W - 3} y={floor} />
        {[[x1, one], [x2, two]].map(([x, w]) => <g key={x}>{[x! + 7, x! + w! - 11].map((p) => <Board key={p} x={p} y={floor - leg} w={4} h={leg} fill="metal" thin />)}<Board x={x!} y={y} w={w!} h={h} fill="cut" /></g>)}
        {doors(x1, one, 1)}{doors(x2, two, 2)}
        <rect x={x1 + one - 11} y={y + 12} width={2.4} height={26} rx={1} fill={C.ink} />
        {[-6.5, 4.1].map((d) => <rect key={d} x={x2 + two / 2 + d} y={y + 12} width={2.4} height={26} rx={1} fill={C.ink} />)}
        <Dim axis="x" a={x1} b={x1 + one} at={floor + 20} from={floor} text={s.t('words.upTo', { value: s.text(path) })} on={lit} under />
        <Dim axis="x" a={x2} b={x2 + two} at={floor + 20} from={floor} text={s.t('words.over', { value: s.text(path) })} under />
      </>
    ),
  };
}

export function biggestScene(s: Sheet): Scene {
  const wide = 'construction.fronts.maxDoorWidthMm', high = 'construction.fronts.maxDoorHeightMm', drawer = 'construction.drawers.maxWidthMm', k = 0.064, floor = 190, dw = s.mm(wide) * k, dh = s.mm(high) * k, x = 48, cw = s.mm(drawer) * k, cx = 222, ch = 52;
  const door = s.on(wide, high), man = 1750 * k, mx = 172;
  return {
    height: 222,
    alt: s.t('alt.fronts.biggest', { width: s.text(wide), height: s.text(high), drawer: s.text(drawer) }),
    body: (
      <>
        <Floor x1={20} x2={W - 6} y={floor} />
        <Board x={x} y={floor - dh} w={dw} h={dh} fill="front" on={door} />
        <rect x={x + dw - 6} y={floor - Math.min(dh * 0.5, 66)} width={2} height={20} rx={1} fill={C.ink} />
        {/* un om, ca masura */}
        <g fill={C.faint}><circle cx={mx} cy={floor - man + 7} r={7} /><path d={`M${mx - 11} ${floor - man + 22}q0 -5 5 -5h12q5 0 5 5v36h-4v${man - 58}h-6v-${man - 62}h-2v${man - 62}h-6v-${man - 58}h-4z`} /></g>
        <Board x={cx} y={floor - ch} w={cw} h={ch} fill="cut" />
        {[0, 1, 2].map((i) => <g key={i}><Board x={cx + 1} y={floor - ch + 1 + (i * (ch - 1)) / 3} w={cw - 2} h={(ch - 1) / 3 - 1.4} fill="front" on={i === 0 && s.on(drawer)} thin /><rect x={cx + cw / 2 - 7} y={floor - ch + 7 + (i * (ch - 1)) / 3} width={14} height={2} rx={1} fill={C.ink} /></g>)}
        <Dim axis="y" a={floor - dh} b={floor} at={24} from={x} text={s.text(high)} on={s.on(high)} />
        <Dim axis="x" a={x} b={x + dw} at={floor + 20} from={floor} text={s.text(wide)} on={s.on(wide)} />
        <Dim axis="x" a={cx} b={cx + cw} at={floor + 20} from={floor} text={s.text(drawer)} on={s.on(drawer)} />
        <Label x={cx + cw / 2} y={floor - ch - 14} text={s.t('words.drawer')} />
      </>
    ),
  };
}

interface HingeRow { maxHeightMm?: unknown; hinges?: unknown }
const some = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
export function hingeCountScene(s: Sheet): Scene {
  const path = 'construction.hinges.byHeight', raw = s.raw(path), known = s.k.hinges.byHeight, lit = s.on(path);
  /* cat timp se scrie in tabel, o inaltime sau un numar poate lipsi: usa ramane la locul ei, cu „–” in loc */
  const typed = ((Array.isArray(raw) ? raw : []) as HingeRow[]).filter((r) => r && typeof r === 'object').slice(0, 8), rows: readonly HingeRow[] = typed.length ? typed : known;
  const list = rows.map((r) => ({ open: r.maxHeightMm === null, mm: some(r.maxHeightMm), hinges: some(r.hinges) })), say = (n: number | null | undefined): string => (typeof n === 'number' ? s.fmt(n) : '–');
  const cell = (W - 6) / list.length, k = 0.048, floor = 176, w = Math.min(38, cell - 10);
  /* ultima treapta nu are capat: usa putin mai inalta decat treapta dinainte */
  const height = (i: number): number => list[i]!.mm ?? (i > 0 ? Math.min(2800, height(i - 1) + 300) : 800);
  const space = list.length > 6 ? '' : ' ';
  const name = (i: number): string => (!list[i]!.open ? `≤${space}${say(list[i]!.mm)}` : list.length === 1 ? s.t('words.anyHeight') : `>${space}${say(list[i - 1]?.mm)}`);
  return {
    height: 224,
    alt: s.t('alt.hinges.count', { list: list.map((r, i) => `${name(i)}: ${say(r.hinges)}`).join(', ') }),
    body: (
      <>
        {list.map((r, i) => {
          const h = clamp(height(i), 200, 3000) * k, cx = 3 + cell * (i + 0.5), x = cx - w / 2, y = floor - h, n = r.hinges === null ? 0 : clamp(Math.round(r.hinges), 1, 10);
          return (
            <g key={i}>
              <Board x={x} y={y} w={w} h={h} />
              {n > 0 && hingePositions(h / k, n, s.r.hinges.endMm).map((p) => <g key={p}><rect x={x - 3} y={y + p * k - 1.9} width={11} height={3.8} rx={1} fill={C.paper} stroke={lit ? C.accent : C.ink} strokeWidth={1} /><circle cx={x + 6} cy={y + p * k} r={2.6} fill={lit ? C.accent : C.ink} /></g>)}
              <Label x={cx} y={y - 10} text={name(i)} size={11} />
              <Label x={cx} y={floor + 14} text={say(r.hinges)} on={lit} ink />
            </g>
          );
        })}
        <line x1={3} y1={floor} x2={W - 3} y2={floor} stroke={C.line} strokeWidth={1} />
        <Label x={W / 2} y={floor + 36} text={s.t('words.hingesWord')} size={11} />
      </>
    ),
  };
}

export function hingeEndScene(s: Sheet): Scene {
  const path = 'hinges.endMm', k = 0.3, end = s.mm(path) * k, lit = s.on(path), x = 66, w = 170, right = x + w, top = 10, half = 88, low = top + 2 * half + 12, cup = (s.r.hinges.cupDiameterMm / 2) * k, off = (s.r.hinges.cupEdgeMm + s.r.hinges.cupDiameterMm / 2) * k;
  return {
    height: 214,
    alt: s.t('alt.hinges.endMm', { value: s.text(path) }),
    body: (
      <>
        <Board x={x} y={top} w={w} h={half} torn="b" />
        <Board x={x} y={low - half} w={w} h={half} torn="t" />
        <Label x={x + 72} y={top + 44} text={s.t('words.doorBehind')} flat ink />
        {[top + end, low - end].map((y, i) => (
          <g key={i}>
            <rect x={right - off} y={y - 4.5} width={off + 16} height={9} rx={2} fill={C.paper} stroke={C.ink} strokeWidth={1} />
            <Hole x={right - off} y={y} r={cup + 2.5} on={lit} />
          </g>
        ))}
        <Dim axis="y" a={top} b={top + end} at={right + 34} from={[right, right + 16]} text={s.text(path)} on={lit} />
        <Dim axis="y" a={low - end} b={low} at={right + 34} from={[right + 16, right]} text={s.text(path)} />
      </>
    ),
  };
}

/* spatele usii, marit: marginea in stanga, gaura mare a balamalei */
const cupOf = (s: Sheet) => { const d = s.num('hinges.cupDiameterMm' as production.RuleKey), edge = s.mm('hinges.cupEdgeMm'); return { d, edge, centre: edge + d / 2 }; };
export function cupScene(s: Sheet): Scene {
  const path = 'hinges.cupEdgeMm', { d, edge, centre } = cupOf(s), k = 3.1, x = 108, cy = 92, r = (d * k) / 2, cx = x + centre * k, lit = s.on(path);
  return {
    height: 204,
    alt: s.t('alt.hinges.cupCentreMm', { value: s.text(path), cup: s.fmt(d), edge: s.fmt(s.num(path)) }),
    body: (
      <>
        <Board x={14} y={52} w={46} h={84} />
        {[66, 122].map((y) => <Hole key={y} x={21} y={y} r={3} />)}
        <Label x={37} y={150} text={s.t('words.doorBehind')} size={11} />
        <Lens from={[12, 58, 18, 16]} to={[92, 6, 240, 172]}>
          <Board x={x} y={-20} w={300} h={260} />
          <Hole x={cx} y={cy} r={r} />
          <path d={`M${cx - 6} ${cy}h12M${cx} ${cy - 6}v12`} stroke={lit ? C.accent : C.ink} strokeWidth={1.4} />
          <Label x={cx} y={cy - 26} text={`Ø${s.fmt(d)}`} />
          <line x1={cx} y1={cy + 6} x2={cx} y2={166} stroke={lit ? C.accent : C.muted} strokeWidth={0.8} strokeDasharray="6 3" />
          <Dim axis="x" a={x} b={cx} at={162} text={s.text(path)} on={lit} />
          <Dim axis="x" a={x} b={x + edge * k} at={cy} text={s.fmt(s.num(path))} beside />
        </Lens>
        <Leader x1={x} y1={186} x2={x} y2={176} />
        <Label x={x - 6} y={194} text={s.t('words.doorEdge')} anchor="start" size={11} />
      </>
    ),
  };
}

export function hingeFixScene(s: Sheet): Scene {
  const kind = 'hinges.screwPattern', dia = 'hinges.screwDiameterMm', depth = 'hinges.screwDepthMm', chosen = s.pick(kind), pattern = chosen === 'NONE' ? null : production.HINGE_PATTERNS[chosen as keyof typeof production.HINGE_PATTERNS];
  const { d, centre } = cupOf(s), k = 2.1, x = 22, cy = 92, cx = x + centre * k, r = (d * k) / 2, at = pattern ?? production.HINGE_PATTERNS.P48_6, hx = cx + at.offset * k, hy = (at.spacing / 2) * k, hr = Math.max(1.6, (s.mm(dia) * k) / 2);
  const holes = s.on(kind, dia), sx = 226, deep = Math.min(s.mm(depth), deepest('hinge')) * k, bore = s.mm(dia) * k;
  return {
    height: 200,
    alt: s.t(pattern ? 'alt.hinges.fix' : 'alt.hinges.noHoles', { spacing: s.fmt(at.spacing), offset: s.fmt(at.offset), diameter: s.text(dia), depth: s.text(depth) }),
    body: (
      <>
        <Board x={x} y={10} w={178} h={164} torn="tbr" />
        <Hole x={cx} y={cy} r={r} />
        {[-1, 1].map((n) => (pattern ? <Hole key={n} x={hx} y={cy + n * hy} r={hr} on={holes} /> : <Cross key={n} x={hx} y={cy + n * hy} r={5} on={holes} />))}
        <Label x={cx} y={cy} text={`Ø${s.fmt(d)}`} />
        {pattern ? (
          <>
            <Dim axis="y" a={cy - hy} b={cy + hy} at={158} from={hx + hr} text={s.fmt(at.spacing)} on={s.on(kind)} />
            {/* cel mult patru cote: adancimea se scrie cand ea se intreaba, in locul distantei fata de centrul cupei */}
            {!s.on(depth) && (
              <>
                {[cx, hx].map((p) => <line key={p} x1={p} y1={p === cx ? cy + 10 : cy + hy + hr} x2={p} y2={182} stroke={C.muted} strokeWidth={0.7} strokeDasharray="5 3" />)}
                <Dim axis="x" a={cx} b={hx} at={186} text={s.fmt(at.offset)} on={s.on(kind)} />
              </>
            )}
            <Leader x1={hx + 30} y1={26} x2={hx + hr * 0.7} y2={cy - hy - hr * 0.7} on={s.on(dia)} />
            <Label x={hx + 32} y={24} text={`Ø${s.text(dia)}`} on={s.on(dia)} anchor="start" />
            {/* usa in sectiune, prin una din gaurile mici */}
            <Board x={sx} y={34} w={G * k} h={100} torn="tb" fill="cut" />
            <Bore x={sx} y={84 - bore / 2} w={deep} h={bore} on={s.on(depth)} />
            {s.on(depth) && <Dim axis="x" a={sx} b={sx + deep} at={152} from={84 + bore / 2} text={s.text(depth)} on />}
            <Label x={sx + (G * k) / 2} y={18} text={s.t('words.doorSection')} size={11} />
          </>
        ) : (
          <Label x={270} y={cy} text={s.t('words.noHoles')} on={s.on(kind)} />
        )}
      </>
    ),
  };
}
