'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useMemo, type ReactNode } from 'react';
import { sampleSize } from '../rules/how-we-work/_components/sample-cabinet';
import { BOARD_MM, autoValue, type QuoteJoinery, type RulePath, type Rules, type TabRules } from './production-rules-model';
import { distinct, holesOf, placesOf, sampleCabinet, type SampleFace, type SampleHole } from './production-rules-sample';
import { numberText } from './settings-fields';

// Productie — desenele care explica regulile de gaurire. Locul gaurilor vine din corpurile de proba (acelasi motor ca
// proiectele); sectiunile (adancimi, diametre) sunt la scara, din valorile regulilor. Cota campului pe care se lucreaza se
// aprinde. O cota foarte mare se opreste la marginea desenului, dar numarul scris ramane cel ales.
const C = {
  board: 'hsl(var(--surface-3))',
  boardSoft: 'hsl(var(--surface-2))',
  line: 'hsl(var(--foreground) / 0.45)',
  faint: 'hsl(var(--foreground) / 0.2)',
  hole: 'hsl(var(--card))',
  ink: 'hsl(var(--foreground) / 0.8)',
  muted: 'hsl(var(--muted-foreground))',
  accent: 'hsl(var(--walnut))',
  onAccent: 'hsl(var(--on-walnut))',
  metal: 'hsl(var(--brass) / 0.45)',
  wood: 'hsl(var(--brass) / 0.75)',
};
const WIDTH = 380;
const FONT = 11;
// latimea textului, aproximata pe semne (fontul paginii): atat cat sa stea cota pe linie si fondul sub text
const widthOf = (text: string) => [...text].reduce((w, c) => w + (/[\s.,:;·()|il]/.test(c) ? 3.1 : /[0-9Ø×]/.test(c) ? 6.4 : /[A-ZĂÂÎȘȚmw]/.test(c) ? 8 : 5.8), 0);

/* ------------------------------ piesele desenului ------------------------------ */
function Label({ x, y, text, on = false, anchor = 'middle', muted = true }: { x: number; y: number; text: string; on?: boolean; anchor?: 'start' | 'middle' | 'end'; muted?: boolean }) {
  const w = widthOf(text) + 10;
  const left = anchor === 'middle' ? x - w / 2 : anchor === 'start' ? x - 5 : x - w + 5;
  return (
    <g>
      {on && <rect x={left} y={y - FONT} width={w} height={FONT + 5} rx={4} fill={C.accent} />}
      <text
        x={x}
        y={y}
        textAnchor={anchor}
        fontSize={FONT}
        fontWeight={on ? 600 : 400}
        fill={on ? C.onAccent : muted ? C.muted : C.ink}
        {...(on ? {} : { stroke: 'hsl(var(--card))', strokeWidth: 3, paintOrder: 'stroke' })}
      >
        {text}
      </text>
    </g>
  );
}

// linia de cota: de la a la b, desenata la `at`, cu liniile ajutatoare pornind de la `from`
function Dim({ axis, a, b, at, from, text, on = false, side = 'after' }: { axis: 'x' | 'y'; a: number; b: number; at: number; from: number; text: string; on?: boolean; side?: 'after' | 'before' }) {
  const lo = Math.min(a, b), hi = Math.max(a, b), away = at >= from ? 1 : -1;
  const color = on ? C.accent : C.muted, width = on ? 1.6 : 0.9;
  const line = (p1: number, q1: number, p2: number, q2: number, key: string, w = width) =>
    axis === 'x' ? <line key={key} x1={p1} y1={q1} x2={p2} y2={q2} stroke={color} strokeWidth={w} /> : <line key={key} x1={q1} y1={p1} x2={q2} y2={p2} stroke={color} strokeWidth={w} />;
  const fits = axis === 'x' && hi - lo > widthOf(text) + 4;
  let label: ReactNode;
  if (axis === 'x') {
    label = fits ? <Label x={(lo + hi) / 2} y={at - 4} text={text} on={on} /> : <Label x={side === 'after' ? hi + 7 : lo - 7} y={at + 4} text={text} on={on} anchor={side === 'after' ? 'start' : 'end'} />;
  } else {
    label = <Label x={side === 'after' ? at + 8 : at - 8} y={(lo + hi) / 2 + 4} text={text} on={on} anchor={side === 'after' ? 'start' : 'end'} />;
  }
  return (
    <g>
      {[lo, hi].map((p, i) => line(p, from + 2 * away, p, at + 4 * away, `e${i}`, 0.6))}
      {line(lo, at, hi, at, 'l')}
      {[lo, hi].map((p, i) => line(p - 3, at + 3, p + 3, at - 3, `t${i}`, 1.2))}
      {label}
    </g>
  );
}

function Hole({ x, y, r, on = false, fill = C.hole }: { x: number; y: number; r: number; on?: boolean; fill?: string }) {
  return <circle cx={x} cy={y} r={r} fill={on ? C.accent : fill} stroke={on ? C.accent : C.ink} strokeWidth={1.1} />;
}
function Board({ x, y, w, h, soft = false, dashed = false }: { x: number; y: number; w: number; h: number; soft?: boolean; dashed?: boolean }) {
  return <rect x={x} y={y} width={Math.max(0, w)} height={Math.max(0, h)} fill={dashed ? 'none' : soft ? C.boardSoft : C.board} stroke={C.line} strokeWidth={1} strokeDasharray={dashed ? '4 3' : undefined} />;
}
function Bore({ x, y, w, h, on = false }: { x: number; y: number; w: number; h: number; on?: boolean }) {
  return <rect x={x} y={y} width={Math.max(0, w)} height={Math.max(0, h)} fill={C.hole} stroke={on ? C.accent : C.ink} strokeWidth={on ? 1.8 : 1.1} />;
}
// marginea rupta: placa continua dincolo de desen
function Torn({ x1, x2, y }: { x1: number; x2: number; y: number }) {
  const n = Math.max(2, Math.round((x2 - x1) / 9));
  const points = Array.from({ length: n + 1 }, (_, i) => `${x1 + ((x2 - x1) * i) / n},${y + (i % 2 ? 2.5 : -2.5)}`).join(' ');
  return <polyline points={points} fill="none" stroke={C.line} strokeWidth={1} />;
}

export interface DrawingProps {
  tab: TabRules;
  active: RulePath | null;
}
function useDraw(active: RulePath | null) {
  const t = useTranslations('Quoting.rulesPage.production.draw');
  const how = useTranslations('Quoting.howWeWork');
  const locale = useLocale();
  return {
    t,
    // corpul de proba, scris ca pe pagina intrebarilor
    size: how('size', sampleSize('base')),
    fmt: (v: number) => numberText(Math.round(v * 100) / 100, locale),
    is: (...paths: RulePath[]) => active !== null && paths.includes(active),
  };
}
function Picture({ height, label, children, caption }: { height: number; label: string; children: ReactNode; caption?: string }) {
  return (
    <figure className="m-0">
      <svg viewBox={`0 0 ${WIDTH} ${height}`} className="block h-auto w-full max-w-[440px]" role="img" aria-label={label} data-testid="rules-drawing">
        {children}
      </svg>
      {caption && <figcaption className="mt-1.5 text-meta text-muted-foreground">{caption}</figcaption>}
    </figure>
  );
}

/* ------------------------------ imbinarea placilor ------------------------------ */
type Section = 'cam' | 'confirmat' | 'dowel';
const CONFIRMAT_KEYS: RulePath[] = ['joinery.confirmatEndMm', 'joinery.confirmatFaceDiameterMm', 'joinery.confirmatEdgeDiameterMm', 'joinery.confirmatEdgeDepthMm'];
const DOWEL_KEYS: RulePath[] = ['joinery.dowels', 'joinery.dowelDiameterMm', 'joinery.dowelFaceDepthMm', 'joinery.dowelEdgeDepthMm'];
const CAM_KEYS: RulePath[] = [
  'joinery.grid', 'joinery.frontMm', 'joinery.rearMm', 'joinery.camDistanceMm', 'joinery.camFace', 'joinery.camDiameterMm', 'joinery.camDepthMm',
  'joinery.boltEdgeDiameterMm', 'joinery.boltFaceDiameterMm', 'joinery.boltFaceDepthMm',
];
// ce imbinare arata desenul: cea a campului pe care se lucreaza, altfel cea a firmei
function sectionOf(rules: Rules, joinery: QuoteJoinery, active: RulePath | null): Section {
  const j = rules.joinery;
  if (active && CONFIRMAT_KEYS.includes(active)) return 'confirmat';
  // cotele diblului se vad si cand diblurile sunt doar la cutia sertarului
  if (active && DOWEL_KEYS.includes(active) && (j.dowels !== 'NONE' || active !== 'joinery.dowels')) return 'dowel';
  if (active && CAM_KEYS.includes(active)) return 'cam';
  if (j.system === 'AUTO') return joinery === 'confirmat' ? 'confirmat' : 'cam';
  return j.system === 'CONFIRMAT' ? 'confirmat' : 'cam';
}

export function JoineryDrawing({ tab, active }: DrawingProps) {
  const { rules, joinery, construction } = tab;
  const { t, fmt, is, size } = useDraw(active);
  const j = rules.joinery;
  const section = sectionOf(rules, joinery, active);
  // randul de sus al desenului: conectorii imbinarii aratate (la „ca in oferta” pot fi amandoua)
  const shown: QuoteJoinery = section === 'confirmat' ? 'confirmat' : section === 'cam' ? 'demontabil' : j.system === 'AUTO' ? joinery : j.system === 'CONFIRMAT' ? 'confirmat' : 'demontabil';
  const sample = useMemo(() => sampleCabinet('base', tab, shown), [tab, shown]);
  const side = sample?.side ?? null;
  const depth = side?.w ?? 530, k = 320 / depth, x0 = 34, right = x0 + depth * k, rail = construction.carcass.railWidthMm;
  const at = (mm: number) => x0 + mm * k;
  const connectors = holesOf(side, 'CAM_BOLT_FACE', 'CONFIRMAT_FACE'), dowels = holesOf(side, 'DOWEL_FACE');
  const height = side?.h ?? 732;
  const upper = (h: SampleHole) => h.y < height / 2;
  // laterala poate sta pe fund: prinderile de jos se gauresc atunci in fund, nu in laterala
  const under = construction.carcass.bottom === 'UNDER_SIDES', left = holesOf(sample?.bottom, 'CAM_BOLT_FACE', 'CONFIRMAT_FACE').filter((h) => h.x < (sample?.bottom?.w ?? 0) / 2);
  const bottomRow = distinct(under ? left.map((h) => h.y) : connectors.filter((h) => !upper(h)).map((h) => h.x));
  const first = bottomRow[0] ?? null, last = bottomRow[bottomRow.length - 1] ?? null;
  const grid = shown === 'demontabil' && j.grid === 'SNAP32' && first !== null ? Array.from({ length: 40 }, (_, i) => first + 32 * i).filter((v) => v <= depth - 5) : [];
  const onFront = is('joinery.frontMm', 'joinery.confirmatEndMm', 'joinery.grid');
  return (
    <Picture height={326} label={t(shown === 'confirmat' ? 'alt.confirmat' : 'alt.joinery', { front: first === null ? '–' : fmt(first), back: last === null ? '–' : fmt(depth - last), cam: fmt(j.camDistanceMm) })} caption={t('caption', { size })}>
      {/* laterala din interior: sus traversele, jos fundul */}
      <Label x={x0} y={14} text={t('front')} anchor="start" />
      <Label x={(x0 + right) / 2} y={14} text={t('sideInside')} />
      <Label x={right} y={14} text={t('back')} anchor="end" />
      <Board x={x0} y={22} w={right - x0} h={40} soft />
      <Board x={at(0)} y={22} w={rail * k} h={22} dashed />
      <Board x={at(depth - rail)} y={22} w={rail * k} h={22} dashed />
      <Label x={(x0 + right) / 2} y={38} text={t('rails')} />
      <rect x={x0 - 4} y={59} width={right - x0 + 8} height={13} fill="hsl(var(--card))" />
      <Torn x1={x0} x2={right} y={61} />
      <Board x={x0} y={72} w={right - x0} h={under ? 24 : 46} soft />
      <rect x={x0 - 4} y={68} width={right - x0 + 8} height={6} fill="hsl(var(--card))" />
      <Torn x1={x0} x2={right} y={73} />
      <Board x={x0} y={96} w={right - x0} h={22} dashed={!under} />
      <Label x={(x0 + right) / 2} y={under ? 112 : 90} text={t('bottom')} />
      {dowels.map((h, i) => (
        <Hole key={`d${i}`} x={at(h.x)} y={upper(h) ? 33 : 107} r={3.4} on={is('joinery.dowels')} fill={C.wood} />
      ))}
      {connectors.map((h, i) => (
        <Hole key={`c${i}`} x={at(h.x)} y={upper(h) ? 33 : 107} r={4.6} on={is('joinery.system') || (onFront && !upper(h))} />
      ))}
      {/* prin fund, de jos in sus, in cantul lateralei */}
      {under && bottomRow.map((v) => <Bore key={v} x={at(v) - 2.4} y={84} w={4.8} h={34} on={is('joinery.system') || onFront} />)}
      {/* grila de 32 mm */}
      {grid.map((v) => (
        <line key={v} x1={at(v)} x2={at(v)} y1={118} y2={123} stroke={is('joinery.grid') ? C.accent : C.line} strokeWidth={is('joinery.grid') ? 1.6 : 1} />
      ))}
      {grid.length > 6 && <Dim axis="x" a={at(grid[5]!)} b={at(grid[6]!)} at={138} from={123} text="32" on={is('joinery.grid')} />}
      {first !== null && <Dim axis="x" a={x0} b={at(first)} at={138} from={118} text={fmt(first)} on={onFront} />}
      {last !== null && last !== first && <Dim axis="x" a={at(last)} b={right} at={138} from={118} text={fmt(depth - last)} on={onFront && (shown === 'confirmat' || j.grid === 'SYMMETRIC')} side="before" />}
      {shown === 'demontabil' && j.grid === 'SNAP32' && is('joinery.rearMm') && (
        <g>
          <rect x={right - Math.max(18, j.rearMm) * k} y={96} width={Math.max(18, j.rearMm) * k} height={22} fill={C.accent} fillOpacity={0.35} />
          <Dim axis="x" a={right - j.rearMm * k} b={right} at={157} from={118} text={t('atLeast', { value: fmt(j.rearMm) })} on side="before" />
        </g>
      )}

      {/* imbinarea in sectiune, la scara (3 unitati = 1 mm) */}
      <g transform="translate(0 8)">
        <Label x={x0} y={174} text={t(`section.${section}`)} anchor="start" muted={false} />
        <JointSection rules={rules} section={section} is={is} fmt={fmt} sideText={t('side')} bottomText={t(under ? 'rail' : 'bottomBoard')} />
      </g>
    </Picture>
  );
}

function JointSection({ rules, section, is, fmt, sideText, bottomText }: { rules: Rules; section: Section; is: (...p: RulePath[]) => boolean; fmt: (v: number) => string; sideText: string; bottomText: string }) {
  const j = rules.joinery, S = 3;
  const sx = 46, face = sx + BOARD_MM * S, top = 212, under = top + BOARD_MM * S, mid = (top + under) / 2;
  const end = WIDTH - 14, clampX = (x: number) => Math.min(x, end - 8);
  const boards = (
    <>
      <Board x={sx} y={184} w={BOARD_MM * S} h={under - 184} />
      <Board x={face} y={top} w={end - face} h={under - top} />
      <Torn x1={sx} x2={face} y={184} />
      <Label x={sx + 27} y={204} text={sideText} />
      <Label x={end - 6} y={top + 14} text={bottomText} anchor="end" />
    </>
  );
  if (section === 'confirmat') {
    const d1 = j.confirmatFaceDiameterMm * S, d2 = j.confirmatEdgeDiameterMm * S;
    // surubul de 50: canalul nu poate fi mai scurt decat varful lui (regula motorului)
    const depth = Math.max(j.confirmatEdgeDepthMm, 50 - BOARD_MM + 1);
    return (
      <g>
        {boards}
        <Bore x={sx} y={mid - d1 / 2} w={face - sx} h={d1} on={is('joinery.confirmatFaceDiameterMm')} />
        <Bore x={face} y={mid - d2 / 2} w={clampX(face + depth * S) - face} h={d2} on={is('joinery.confirmatEdgeDiameterMm', 'joinery.confirmatEdgeDepthMm')} />
        <path d={`M${sx},${mid - 13} L${sx + 9},${mid - 8} L${face},${mid - 8} L${face},${mid - 5} L${sx + 141},${mid - 5} L${sx + 150},${mid} L${sx + 141},${mid + 5} L${face},${mid + 5} L${face},${mid + 8} L${sx + 9},${mid + 8} L${sx},${mid + 13} Z`} fill={C.metal} stroke={C.line} strokeWidth={0.8} />
        <Label x={sx - 6} y={mid + 4} text={`Ø${fmt(j.confirmatFaceDiameterMm)}`} on={is('joinery.confirmatFaceDiameterMm')} anchor="end" />
        <Label x={clampX(face + depth * S) + 8} y={mid + 4} text={`Ø${fmt(j.confirmatEdgeDiameterMm)}`} on={is('joinery.confirmatEdgeDiameterMm')} anchor="start" />
        <Dim axis="x" a={face} b={clampX(face + depth * S)} at={under + 18} from={under} text={fmt(depth)} on={is('joinery.confirmatEdgeDepthMm')} />
      </g>
    );
  }
  if (section === 'dowel') {
    const d = j.dowelDiameterMm * S, a = Math.min(j.dowelFaceDepthMm, BOARD_MM - 3), b = j.dowelEdgeDepthMm;
    const on = is('joinery.dowels');
    return (
      <g>
        {boards}
        <Bore x={face - a * S} y={mid - d / 2} w={a * S} h={d} on={is('joinery.dowelFaceDepthMm', 'joinery.dowelDiameterMm')} />
        <Bore x={face} y={mid - d / 2} w={b * S} h={d} on={is('joinery.dowelEdgeDepthMm', 'joinery.dowelDiameterMm')} />
        <rect x={face - (a - 1) * S} y={mid - d / 2 + 1.5} width={Math.max(6, (a + b - 2) * S)} height={d - 3} rx={4} fill={C.wood} stroke={on ? C.accent : C.line} strokeWidth={on ? 1.8 : 0.8} />
        <Label x={sx - 6} y={mid + 4} text={`Ø${fmt(j.dowelDiameterMm)}`} on={is('joinery.dowelDiameterMm')} anchor="end" />
        <Dim axis="x" a={face - a * S} b={face} at={under + 18} from={under} text={fmt(j.dowelFaceDepthMm)} on={is('joinery.dowelFaceDepthMm')} />
        <Dim axis="x" a={face} b={face + b * S} at={under + 18} from={under} text={fmt(b)} on={is('joinery.dowelEdgeDepthMm')} />
      </g>
    );
  }
  const inside = j.camFace === 'INSIDE';
  const cx = face + j.camDistanceMm * S, r = (j.camDiameterMm * S) / 2;
  const camDepth = j.camDepthMm ?? autoValue(rules, 'joinery.camDepthMm');
  const drawn = Math.min(camDepth, BOARD_MM - 2) * S;
  const mouth = inside ? top : under, out = inside ? -1 : 1;
  const bolt = Math.min(j.boltFaceDepthMm, BOARD_MM - 3) * S, channel = j.boltEdgeDiameterMm * S, hole = j.boltFaceDiameterMm * S;
  const onDepth = is('joinery.camDepthMm');
  return (
    <g>
      {boards}
      <Bore x={face - bolt} y={mid - hole / 2} w={bolt} h={hole} on={is('joinery.boltFaceDiameterMm', 'joinery.boltFaceDepthMm')} />
      <Bore x={face} y={mid - channel / 2} w={cx - face} h={channel} on={is('joinery.boltEdgeDiameterMm')} />
      <rect x={face - bolt + 2} y={mid - 4} width={bolt + Math.max(0, cx - face - r + 6) - 2} height={8} rx={2} fill={C.metal} stroke={C.line} strokeWidth={0.8} />
      <Bore x={cx - r} y={inside ? top : under - drawn} w={2 * r} h={drawn} on={is('joinery.camDiameterMm', 'joinery.camFace', 'joinery.camDepthMm')} />
      <circle cx={cx} cy={mid} r={2.2} fill={C.ink} />
      <line x1={cx} x2={cx} y1={top - 6} y2={under + 6} stroke={C.line} strokeWidth={0.8} strokeDasharray="6 2 1 2" />
      <Label x={sx - 6} y={mid + 4} text={`Ø${fmt(j.boltFaceDiameterMm)}`} on={is('joinery.boltFaceDiameterMm')} anchor="end" />
      {is('joinery.boltFaceDepthMm') && <Dim axis="x" a={face - bolt} b={face} at={under + 18} from={mid + hole / 2} text={fmt(j.boltFaceDepthMm)} on />}
      <Label x={(face + Math.max(face + 20, cx - r)) / 2} y={inside ? under - 6 : top + 11} text={`Ø${fmt(j.boltEdgeDiameterMm)}`} on={is('joinery.boltEdgeDiameterMm')} />
      <Dim axis="x" a={face} b={cx} at={mouth + out * 18} from={mouth} text={fmt(j.camDistanceMm)} on={is('joinery.camDistanceMm')} />
      <Dim axis="x" a={cx - r} b={cx + r} at={mouth + out * (inside ? 34 : 36)} from={mouth} text={`Ø${fmt(j.camDiameterMm)}`} on={is('joinery.camDiameterMm')} />
      <Dim axis="y" a={mouth} b={mouth - out * drawn} at={cx + r + 14} from={cx + r} text={fmt(camDepth)} on={onDepth} />
    </g>
  );
}

/* ------------------------------ polite ------------------------------ */
export function ShelvesDrawing({ tab, active }: DrawingProps) {
  const { t, fmt, is, size } = useDraw(active);
  const s = tab.rules.shelves;
  const sample = useMemo(() => sampleCabinet('base', tab), [tab]);
  const side = sample?.side ?? null, shelf = sample?.shelf ?? null;
  const k = 0.52, x0 = 40, depth = side?.w ?? 530, right = x0 + depth * k;
  const middle = shelf?.y ?? 371, from = middle - 208, y0 = 30;
  const X = (mm: number) => x0 + mm * k, Y = (mm: number) => y0 + (mm - from) * k;
  const tall = 390 * k;
  const pins = holesOf(side, 'SHELF_PIN');
  const columns = distinct(pins.map((h) => h.x)), rows = distinct(pins.map((h) => h.y));
  const inView = pins.filter((h) => Y(h.y) > y0 + 3 && Y(h.y) < y0 + tall - 3);
  const front = columns[0] ?? null, { rearRow } = placesOf(sample);
  const lastRows = rows.filter((v) => Y(v) > y0 + 3 && Y(v) < y0 + tall - 3).slice(-2);
  const nominal = middle + s.supportOffsetMm;
  const onRows = is('shelves.extraPositions', 'shelves.holes');
  // detaliul suportului, la scara (3 unitati = 1 mm)
  const S = 3, dx = 96, dTop = 266, axis = dTop + 62, face = dx + BOARD_MM * S;
  const holeDepth = Math.min(s.depthMm, BOARD_MM - 3) * S, d = s.diameterMm * S, under = axis - s.supportOffsetMm * S;
  return (
    <Picture height={370} label={t('alt.shelves', { front: front === null ? '–' : fmt(front), back: rearRow === null ? '–' : fmt(rearRow), rows: rows.length })} caption={t('caption', { size })}>
      <Label x={x0 - 6} y={y0 + 18} text={t('front')} anchor="end" />
      <Label x={right + 6} y={y0 + 18} text={t('back')} anchor="start" />
      <Board x={x0} y={y0} w={right - x0} h={tall} soft />
      <Torn x1={x0} x2={right} y={y0} />
      <Torn x1={x0} x2={right} y={y0 + tall} />
      {/* grila porneste de la cota aleasa; randul adevarat e primul de sub polita */}
      {s.holes !== 'NONE' && <line x1={X(s.frontMm)} x2={X(s.frontMm)} y1={y0} y2={y0 + tall} stroke={is('shelves.frontMm') ? C.accent : C.faint} strokeWidth={1} strokeDasharray="4 3" />}
      {shelf && <Board x={X(shelf.front)} y={Y(shelf.y - BOARD_MM)} w={(depth - shelf.front) * k} h={BOARD_MM * k} />}
      <Label x={X(depth * 0.5)} y={Y(middle - BOARD_MM) - 5} text={t('shelf')} />
      {inView.map((h, i) => (
        <Hole key={i} x={X(h.x)} y={Y(h.y)} r={3} on={onRows && (is('shelves.holes') || s.extraPositions === 0 || Math.abs(h.y - nominal) > 1)} />
      ))}
      {s.holes === 'NONE' && <Label x={X(depth / 2)} y={Y(middle) + 26} text={t('noHoles')} on={is('shelves.holes')} />}
      {s.holes !== 'NONE' && <Dim axis="x" a={x0} b={X(s.frontMm)} at={y0 - 12} from={y0} text={fmt(s.frontMm)} on={is('shelves.frontMm')} />}
      {front !== null && front !== s.frontMm && <Dim axis="x" a={x0} b={X(front)} at={y0 + tall + 14} from={y0 + tall} text={fmt(front)} on={is('shelves.frontMm')} />}
      {rearRow !== null && <Dim axis="x" a={X(depth - rearRow)} b={right} at={y0 + tall + 14} from={y0 + tall} text={fmt(rearRow)} on={is('shelves.rearMm')} />}
      {lastRows.length > 1 && <Dim axis="y" a={Y(lastRows[0]!)} b={Y(lastRows[1]!)} at={right + 12} from={right} text="32" on={onRows} />}

      {s.holes !== 'NONE' && (
        <g>
          <Board x={dx} y={dTop} w={BOARD_MM * S} h={98} />
          <Torn x1={dx} x2={face} y={dTop} />
          <Torn x1={dx} x2={face} y={dTop + 98} />
          <Board x={face + 2} y={under - BOARD_MM * S} w={150} h={BOARD_MM * S} />
          <Bore x={face - holeDepth} y={axis - d / 2} w={holeDepth} h={d} on={is('shelves.diameterMm', 'shelves.depthMm')} />
          <rect x={face - Math.min(holeDepth, 24)} y={axis - Math.min(d, 15) / 2} width={Math.min(holeDepth, 24) + 24} height={Math.min(d, 15)} rx={2} fill={C.metal} stroke={C.line} strokeWidth={0.8} />
          <line x1={face - holeDepth - 6} x2={face + 66} y1={axis} y2={axis} stroke={C.line} strokeWidth={0.8} strokeDasharray="6 2 1 2" />
          <Label x={face + 100} y={under - 22} text={t('shelf')} />
          <Label x={dx - 6} y={axis + 4} text={`Ø${fmt(s.diameterMm)}`} on={is('shelves.diameterMm')} anchor="end" />
          <Dim axis="x" a={face - holeDepth} b={face} at={axis + d / 2 + 20} from={axis + d / 2} text={fmt(s.depthMm)} on={is('shelves.depthMm')} side="before" />
          <Dim axis="y" a={under} b={axis} at={face + 66} from={face + 48} text={fmt(s.supportOffsetMm)} on={is('shelves.supportOffsetMm')} />
        </g>
      )}
    </Picture>
  );
}

/* ------------------------------ balamale ------------------------------ */
const PATTERN = { P48_6: [48, 6], P45_95: [45, 9.5], P52_55: [52, 5.5] } as const;
export function HingesDrawing({ tab: { rules }, active }: DrawingProps) {
  const { t, fmt, is } = useDraw(active);
  const h = rules.hinges, S = 2.4;
  const centre = h.cupEdgeMm + h.cupDiameterMm / 2, cupDepth = h.cupDepthMm ?? autoValue(rules, 'hinges.cupDepthMm');
  // sectiune orizontala: laterala sus, usa in fata ei (jos)
  const sx = 40, face = sx + BOARD_MM * S, frontY = 160, doorY = frontY + 5, edge = face - 16 * S;
  const cupX = edge + h.cupEdgeMm * S, cupW = h.cupDiameterMm * S, cupH = Math.min(cupDepth, BOARD_MM - 2) * S;
  const plateY = frontY - Math.min(h.plateSetbackMm, 54) * S, plateH = Math.min(h.plateDiameterMm, 10) * S, plateD = Math.min(h.plateDepthMm, BOARD_MM - 3) * S;
  // spatele usii
  const E = 0.9, dx = 284, dTop = 28, cy = dTop + Math.min(h.endMm, 150) * E, cx = dx + centre * E;
  const pattern = h.screwPattern === 'NONE' ? null : PATTERN[h.screwPattern];
  const onScrews = is('hinges.screwPattern', 'hinges.screwDiameterMm', 'hinges.screwDepthMm');
  const onPlate = is('hinges.plate', 'hinges.plateDiameterMm', 'hinges.plateDepthMm');
  return (
    <Picture height={262} label={t('alt.hinges', { cup: fmt(h.cupDiameterMm), edge: fmt(h.cupEdgeMm), centre: fmt(centre), plate: fmt(h.plateSetbackMm), end: fmt(h.endMm) })} caption={t('hingeCaption')}>
      <Board x={sx} y={24} w={BOARD_MM * S} h={frontY - 24} />
      <Torn x1={sx} x2={face} y={24} />
      <Label x={sx + 21} y={18} text={t('side')} />
      <Board x={edge} y={doorY} w={236 - edge} h={BOARD_MM * S} />
      <Label x={230} y={doorY + 30} text={t('door')} anchor="end" />
      {/* bratul balamalei, orientativ */}
      <path d={`M${cupX + cupW / 2 - 14},${doorY} L${cupX + cupW / 2 - 14},${doorY - 12} L${face + 6},${plateY + 22} L${face + 6},${plateY - 18} L${face + 16},${plateY - 18} L${face + 16},${plateY + 22} L${cupX + cupW / 2 + 14},${doorY - 12} L${cupX + cupW / 2 + 14},${doorY} Z`} fill={C.metal} stroke={C.line} strokeWidth={0.8} />
      <rect x={face} y={plateY - 20} width={7} height={40} fill={C.metal} stroke={C.line} strokeWidth={0.8} />
      <Bore x={cupX} y={doorY} w={cupW} h={cupH} on={is('hinges.cupDiameterMm', 'hinges.cupDepthMm')} />
      {h.plate !== 'NONE' && <Bore x={face - plateD} y={plateY - plateH / 2} w={plateD} h={plateH} on={onPlate} />}
      {h.plate !== 'NONE' && <Label x={sx - 6} y={plateY + 4} text={`Ø${fmt(h.plateDiameterMm)}`} on={is('hinges.plateDiameterMm')} anchor="end" />}
      {h.plate !== 'NONE' && is('hinges.plateDepthMm') && <Dim axis="x" a={face - plateD} b={face} at={plateY - 26} from={plateY - plateH / 2} text={fmt(h.plateDepthMm)} on side="before" />}
      {h.plate !== 'NONE' && <Dim axis="y" a={plateY} b={frontY} at={face + 74} from={face + 18} text={fmt(h.plateSetbackMm)} on={is('hinges.plateSetbackMm')} />}
      <Dim axis="x" a={edge} b={cupX} at={doorY + BOARD_MM * S + 14} from={doorY + BOARD_MM * S} text={fmt(h.cupEdgeMm)} on={is('hinges.cupEdgeMm')} side="before" />
      <Dim axis="x" a={edge} b={cupX + cupW / 2} at={doorY + BOARD_MM * S + 34} from={doorY + BOARD_MM * S} text={fmt(centre)} on={is('hinges.cupEdgeMm')} />
      <Dim axis="x" a={cupX} b={cupX + cupW} at={doorY + BOARD_MM * S + 14} from={doorY + cupH} text={`Ø${fmt(h.cupDiameterMm)}`} on={is('hinges.cupDiameterMm')} />
      <Dim axis="y" a={doorY} b={doorY + cupH} at={cupX + cupW + 12} from={cupX + cupW} text={fmt(cupDepth)} on={is('hinges.cupDepthMm')} />

      <Label x={dx + 40} y={18} text={t('doorBack')} />
      <Board x={dx} y={dTop} w={80} h={176} />
      <Torn x1={dx} x2={dx + 80} y={dTop + 176} />
      <Hole x={cx} y={cy} r={(h.cupDiameterMm / 2) * E} on={false} />
      {pattern && [-1, 1].map((n) => <Hole key={n} x={cx + pattern[1] * E} y={cy + ((n * pattern[0]) / 2) * E} r={2.6} on={onScrews} />)}
      {pattern && <Label x={dx + 40} y={cy + (pattern[0] / 2) * E + 19} text={`${fmt(pattern[0])} × ${fmt(pattern[1])}`} on={onScrews} />}
      <Dim axis="y" a={dTop} b={cy} at={dx - 12} from={dx} text={fmt(h.endMm)} on={is('hinges.endMm')} side="before" />
    </Picture>
  );
}

/* ------------------------------ usi glisante ------------------------------ */
// sectiune prin corp, vazuta din lateral: adancimea e la scara, inaltimea nu (golul e de zeci de ori mai mare decat scaderea)
export function SlidingDrawing({ tab: { rules }, active }: DrawingProps) {
  const { t, fmt, is } = useDraw(active);
  const { heightDeductionMm: less, trackDepthMm } = rules.sliding;
  const x0 = 140, w = 210, k = w / 560, top = 54, bottom = 196, track = trackDepthMm * k;
  const spare = Math.min(40, Math.max(8, (less ?? 40) * 0.25)) / 2, thick = Math.min(18 * k, track / 2 - 1.5);
  const doorName = t('slidingDoor', { value: less === null ? '?' : fmt(less) });
  return (
    <Picture height={240} label={t('alt.sliding', { deduction: less === null ? t('slidingUnknown') : `${fmt(less)} mm`, depth: fmt(trackDepthMm) })} caption={t('slidingCaption')}>
      <Label x={x0} y={18} text={t('front')} anchor="start" />
      <Label x={x0 + w} y={34} text={t('top')} anchor="end" />
      <Board x={x0} y={top - 14} w={w} h={14} />
      <Board x={x0} y={bottom} w={w} h={14} />
      <Board x={x0 + track + 8} y={164} w={w - track - 8} h={8} soft />
      {[top, bottom - 4].map((y) => (
        <rect key={y} x={x0} y={y} width={track} height={4} fill={C.metal} stroke={C.line} strokeWidth={0.8} />
      ))}
      {[0, 1].map((lane) => (
        <Board key={lane} x={x0 + (track * (1 + 2 * lane)) / 4 - thick / 2} y={top + spare} w={thick} h={bottom - top - 2 * spare} />
      ))}
      <Label x={x0 + w - 8} y={158} text={t('shelf')} anchor="end" />
      <Label x={x0 + w} y={226} text={t('bottomBoard')} anchor="end" />
      <Dim axis="y" a={top + spare} b={bottom - spare} at={x0 - 22} from={x0} text={doorName} on={is('sliding.heightDeductionMm')} side="before" />
      <Dim axis="y" a={top} b={bottom} at={x0 + w + 14} from={x0 + w} text={t('opening')} side="before" />
      <Dim axis="x" a={x0} b={x0 + track} at={bottom + 26} from={bottom + 14} text={fmt(trackDepthMm)} on={is('sliding.trackDepthMm')} />
    </Picture>
  );
}

/* ------------------------------ glisiere ------------------------------ */
export function RunnersDrawing({ tab, active }: DrawingProps) {
  const { t, fmt, is, size } = useDraw(active);
  const tf = useTranslations('Quoting.rulesPage.production.fields.runners');
  const ball = useMemo(() => sampleCabinet('ballDrawers', tab), [tab]);
  const metal = useMemo(() => sampleCabinet('metalDrawers', tab), [tab]);
  const r = tab.rules.runners, k = 320 / (ball?.side.w ?? 530), x0 = 34;
  const row = (kind: 'ball' | 'box', y: number) => {
    const sample = kind === 'ball' ? ball : metal, option = kind === 'ball' ? r.ball : r.box, on = is(kind === 'ball' ? 'runners.ball' : 'runners.box');
    const holes = distinct(holesOf(sample?.side, 'RUNNER').map((h) => h.x)), length = sample?.runnerLength ?? 500;
    const none = option === 'TEMPLATE' || !holes.length;
    return (
      <g key={kind}>
        <Label x={x0} y={y} text={tf(`${kind}.label`)} anchor="start" muted={false} />
        <Board x={x0} y={y + 10} w={320} h={48} soft />
        <Torn x1={x0} x2={x0 + 320} y={y + 10} />
        <Torn x1={x0} x2={x0 + 320} y={y + 58} />
        <rect x={x0 + 2 * k} y={y + 25} width={length * k} height={18} rx={3} fill={none ? 'none' : C.metal} stroke={C.line} strokeWidth={1} strokeDasharray={none ? '4 3' : undefined} />
        {holes.map((v) => (
          <Hole key={v} x={x0 + v * k} y={y + 34} r={3.6} on={on || is('runners.diameterMm', 'runners.depthMm')} />
        ))}
        <Label x={x0} y={y + 76} text={none ? t('byTemplate') : t('runnerHoles', { list: holes.map(fmt).join(' · '), length: fmt(length) })} anchor="start" on={on} />
      </g>
    );
  };
  const drilled = r.ball !== 'TEMPLATE' || r.box !== 'TEMPLATE';
  return (
    <Picture height={216} label={t('alt.runners')} caption={t('caption', { size })}>
      <Label x={x0 + 320} y={16} text={t('side')} anchor="end" />
      {row('ball', 16)}
      {row('box', 118)}
      {drilled && <Label x={x0 + 320} y={194} text={t('size', { d: fmt(r.diameterMm), depth: fmt(r.depthMm) })} on={is('runners.diameterMm', 'runners.depthMm')} anchor="end" />}
    </Picture>
  );
}

/* ------------------------------ manere ------------------------------ */
function Front({ face, x, y, k, on, dashed }: { face: SampleFace; x: number; y: number; k: number; on: boolean; dashed: SampleHole[] }) {
  const holes = holesOf(face, 'HANDLE');
  const points = holes.length ? holes : dashed;
  const [a, b] = [points[0], points[points.length - 1]];
  return (
    <g>
      <Board x={x} y={y} w={face.w * k} h={face.h * k} />
      {a && b && a !== b && <line x1={x + a.x * k} y1={y + a.y * k} x2={x + b.x * k} y2={y + b.y * k} stroke={holes.length ? C.wood : C.line} strokeWidth={holes.length ? 5 : 1.2} strokeDasharray={holes.length ? undefined : '4 3'} strokeLinecap="round" />}
      {holes.map((h, i) => (
        <Hole key={i} x={x + h.x * k} y={y + h.y * k} r={2.8} on={on} />
      ))}
    </g>
  );
}
// usa de dulap, intreaga: manerul se masoara de la podea
function TallDoor({ tab, label, fmt, place }: { tab: TabRules; label: string; fmt: (v: number) => string; place: (x: number, y: number) => SampleHole }) {
  const sample = useMemo(() => sampleCabinet('wardrobe', tab), [tab]);
  const door = sample?.door, centre = sample?.handleAt ?? null, holes = holesOf(door, 'HANDLE').map((h) => h.y);
  if (!door || centre === null || !holes.length) return null;
  const k = 0.078, x = 84, floor = 236, fromTop = (Math.min(...holes) + Math.max(...holes)) / 2, under = centre - (door.h - fromTop);
  return (
    <g>
      <Label x={24} y={18} text={label} anchor="start" />
      <Front face={door} x={x} y={floor - (under + door.h) * k} k={k} on dashed={[place(door.w - 40, fromTop)]} />
      <line x1={24} x2={x + door.w * k + 34} y1={floor} y2={floor} stroke={C.ink} strokeWidth={2} />
      <Dim axis="y" a={floor - centre * k} b={floor} at={x - 16} from={x} text={fmt(centre)} on side="before" />
    </g>
  );
}
export function HandlesDrawing({ tab, active }: DrawingProps) {
  const { t, fmt, is } = useDraw(active);
  const h = tab.rules.handles, k = 0.25;
  const base = useMemo(() => sampleCabinet('base', tab), [tab]);
  const drawers = useMemo(() => sampleCabinet('ballDrawers', tab), [tab]);
  const door = base?.door ?? null, drawer = drawers?.drawerFront ?? null;
  const dx = 24, dy = 40, fx = 222, fy = 60;
  const doorHoles = holesOf(door, 'HANDLE').sort((a, b) => a.y - b.y), drawerHoles = holesOf(drawer, 'HANDLE');
  const on = is('handles.holes', 'handles.diameterMm');
  const place = (x: number, y: number): SampleHole => ({ x, y, d: 5, depth: BOARD_MM, through: true, purpose: 'HANDLE' });
  const none = h.holes === 'NONE';
  const first = doorHoles[0], last = doorHoles[doorHoles.length - 1], middle = drawerHoles[0];
  const tall = active === 'handles.tallCentreMm';
  return (
    <Picture height={252} label={t('alt.handles', { edge: fmt(h.doorEdgeMm), end: fmt(h.doorEndMm), spacing: fmt(h.spacingMm) })} caption={none ? t('handlesNone') : t('handlesCaption', { d: fmt(h.diameterMm) })}>
      {tall && <TallDoor tab={tab} label={t('tallDoor')} fmt={fmt} place={place} />}
      {!tall && <Label x={dx} y={18} text={t('baseDoor')} anchor="start" />}
      <Label x={fx} y={18} text={t('drawerFront')} anchor="start" />
      {door && !tall && <Front face={door} x={dx} y={dy} k={k} on={on} dashed={[place(door.w - 40, 50), place(door.w - 40, 178)]} />}
      {drawer && <Front face={drawer} x={fx} y={fy} k={k} on={on || is('handles.drawer')} dashed={[place(drawer.w / 2 - 64, drawer.h / 2), place(drawer.w / 2 + 64, drawer.h / 2)]} />}
      {/* manerul mai lung decat usa din exemplu: motorul nu pune gauri, deci nici desenul */}
      {door && !tall && !none && !first && <Label x={dx + (door.w * k) / 2} y={dy + door.h * k * 0.6} text={t('handleNoRoom')} on={is('handles.spacingMm', 'handles.doorEdgeMm', 'handles.doorEndMm', 'handles.holes')} />}
      {door && !tall && first && (
        <g>
          <Dim axis="x" a={dx + first.x * k} b={dx + door.w * k} at={dy - 10} from={dy + first.y * k} text={fmt(door.w - first.x)} on={is('handles.doorEdgeMm')} />
          <Dim axis="y" a={dy} b={dy + first.y * k} at={dx + door.w * k + 10} from={dx + door.w * k} text={fmt(first.y)} on={is('handles.doorEndMm')} />
          {last && last !== first && <Dim axis="y" a={dy + first.y * k} b={dy + last.y * k} at={dx + first.x * k - 14} from={dx + first.x * k} text={fmt(last.y - first.y)} on={is('handles.spacingMm')} side="before" />}
        </g>
      )}
      {drawer && middle && <Dim axis="y" a={fy} b={fy + middle.y * k} at={fx - 10} from={fx} text={fmt(middle.y)} on={is('handles.drawerTopMm') || is('handles.drawer')} side="before" />}
    </Picture>
  );
}

/* ------------------------------ bara de haine si picioarele ------------------------------ */
export function RailsLegsDrawing({ tab, active }: DrawingProps) {
  const { rules } = tab;
  const { t, fmt, is } = useDraw(active);
  const wardrobe = useMemo(() => sampleCabinet('wardrobe', tab), [tab]);
  const base = useMemo(() => sampleCabinet('base', tab), [tab]);
  const pins = holesOf(wardrobe?.side, 'RAIL'), S = 1.3;
  const rx = 24, ry = 36, rcx = rx + 70, rcy = ry + 82;
  const railMid = pins.length ? pins.reduce((s, p) => s + p.y, 0) / pins.length : 0;
  // fundul vazut de dedesubt, coltul din fata stanga
  const lx = 216, ly = 36, L = 1.02;
  const legs = holesOf(base?.bottom, 'LEG').filter((p) => p.x < 120 && p.y < 200);
  const front = legs.length ? Math.min(...legs.map((p) => p.y)) - 38 : 37;
  const onRail = is('rails.holes', 'rails.diameterMm', 'rails.depthMm'), onLegs = is('legs.holes'), onDepth = is('legs.holes', 'legs.depthMm');
  const xs = distinct(legs.map((p) => p.x)), ys = distinct(legs.map((p) => p.y));
  // talpa, orientativ: in jurul celor patru gauri; fara gauri, cam in acelasi loc
  const plate = legs.length ? { x: (xs[0]! + xs[xs.length - 1]!) / 2, y: (ys[0]! + ys[ys.length - 1]!) / 2 - front } : { x: 52, y: 70 };
  // corpul intreg, tot de dedesubt: picioarele acolo unde le-a pus motorul; cota celorlalte camere se vede la dulap
  const whole = is('legs.frontOtherMm') ? wardrobe : base;
  const plan = whole?.legs ?? { W: 600, D: 530, at: [] }, { legFront, legRear, legSide } = placesOf(whole);
  const K = 0.25, px = 110, py = 238, pr = px + plan.W * K, pb = py + plan.D * K;
  const say = (v: number | null) => (v === null ? '–' : fmt(v));
  return (
    <Picture height={410} label={t('alt.railsLegs', { front: say(legFront), back: say(legRear), side: say(legSide) })} caption={t('railsCaption')}>
      <Label x={rx} y={18} text={t('railSupport')} anchor="start" />
      <Board x={rx} y={ry} w={140} h={160} soft />
      <Torn x1={rx} x2={rx + 140} y={ry} />
      <Torn x1={rx} x2={rx + 140} y={ry + 160} />
      <rect x={rcx - 11} y={rcy - 19} width={22} height={38} rx={11} fill={C.metal} stroke={C.line} strokeWidth={1} strokeDasharray={pins.length ? undefined : '4 3'} />
      {pins.map((p, i) => (
        <Hole key={i} x={rcx} y={rcy + (p.y - railMid) * S} r={4} on={onRail} />
      ))}
      {pins.length > 1 && <Dim axis="y" a={rcy - 16 * S} b={rcy + 16 * S} at={rcx + 34} from={rcx + 8} text="32" on={is('rails.holes')} />}
      <Label x={rx + 70} y={ry + 150} text={pins.length ? t('size', { d: fmt(rules.rails.diameterMm), depth: fmt(rules.rails.depthMm) }) : t('screwsOnly')} on={onRail} />

      <Label x={lx} y={18} text={t('legUnder')} anchor="start" />
      <Board x={lx} y={ly} w={140} h={160} soft />
      <Torn x1={lx} x2={lx + 140} y={ly + 160} />
      <Label x={lx + 70} y={ly + 15} text={t('front')} />
      <rect x={lx + (plate.x - 41) * L} y={ly + (plate.y - 41) * L} width={82 * L} height={82 * L} rx={12} fill="none" stroke={C.line} strokeWidth={1} strokeDasharray="4 3" />
      {legs.map((p, i) => (
        <Hole key={i} x={lx + p.x * L} y={ly + (p.y - front) * L} r={5 * L} on={onLegs} />
      ))}
      {xs.length > 1 && <Dim axis="x" a={lx + xs[0]! * L} b={lx + xs[1]! * L} at={ly + 132} from={ly + (ys[1]! - front) * L + 6} text={fmt(xs[1]! - xs[0]!)} on={onLegs} />}
      {ys.length > 1 && <Dim axis="y" a={ly + (ys[0]! - front) * L} b={ly + (ys[1]! - front) * L} at={lx + 106} from={lx + xs[1]! * L + 6} text={fmt(ys[1]! - ys[0]!)} on={onLegs} />}
      <Label x={lx + 70} y={ly + 150} text={legs.length ? t('size', { d: fmt(legs[0]!.d), depth: fmt(legs[0]!.depth) }) : t('screwsOnly')} on={onDepth} />

      <Label x={(px + pr) / 2} y={py - 10} text={t('legPlan')} />
      <Board x={px} y={py} w={pr - px} h={pb - py} soft />
      {[px, pr - BOARD_MM * K].map((x) => <Board key={x} x={x} y={py} w={BOARD_MM * K} h={pb - py} />)}
      <Label x={(px + pr) / 2} y={py + 15} text={t('front')} />
      {plan.at.map((p, i) => {
        const on = is('legs.sideMm') || (p.y < plan.D / 2 ? is('legs.frontMm', 'legs.frontOtherMm') : is('legs.rearMm'));
        return (
          <g key={i}>
            <circle cx={px + p.x * K} cy={py + p.y * K} r={9} fill={C.metal} stroke={on ? C.accent : C.line} strokeWidth={on ? 1.8 : 1} />
            <circle cx={px + p.x * K} cy={py + p.y * K} r={1.6} fill={C.ink} />
          </g>
        );
      })}
      {legFront !== null && <Dim axis="y" a={py} b={py + legFront * K} at={pr + 14} from={pr} text={fmt(legFront)} on={is('legs.frontMm', 'legs.frontOtherMm')} />}
      {legRear !== null && <Dim axis="y" a={pb - legRear * K} b={pb} at={pr + 14} from={pr} text={fmt(legRear)} on={is('legs.rearMm')} />}
      {legSide !== null && <Dim axis="x" a={px} b={px + legSide * K} at={pb + 19} from={pb} text={fmt(legSide)} on={is('legs.sideMm')} />}
    </Picture>
  );
}

/* ------------------------------ lucrul de mana ------------------------------ */
// patru schite, cate una de regula. Nimic de aici nu vine din corpul de proba: sunt cuvinte pe fise, nu gauri
export function HandDrawing({ tab: { rules, start }, active }: DrawingProps) {
  const { t, fmt, is } = useDraw(active);
  const { countersinkMm, backScrewStepMm, wallFixFromMm, worktopFromBelow: below } = rules.hand ?? {};
  // null = firma a scris ca nu face asa: se deseneaza la fel ca regula nescrisa; corpul fara prindere de perete isi pierde coltarul
  const sink = countersinkMm ?? undefined, step = backScrewStepMm ?? undefined, wall = wallFixFromMm ?? start.hand?.wallFixFromMm ?? 1000, fixed = wallFixFromMm !== null;
  const S = 3, hole = rules.joinery.confirmatFaceDiameterMm * S;
  // confirmatul prin laterala: teserea e un con de 45 de grade
  const sx = 62, face = sx + BOARD_MM * S, mid = 82, head = Math.max(hole, (sink ?? 0) * S), cone = (head - hole) / 2;
  // spatele corpului, cu suruburi din colt in colt
  const k = 0.13, bx = 250, by = 34, bw = 596 * k, bh = 738 * k, edge = 10 * k;
  const along = (from: number, to: number) => (step === undefined ? [from, to] : [...Array.from({ length: Math.floor((to - from) / (step * k) - 0.2) + 1 }, (_, i) => from + i * step * k), to]);
  const screws = [...along(bx + edge, bx + bw - edge).flatMap((x) => [[x, by + edge], [x, by + bh - edge]]), ...along(by + edge, by + bh - edge).flatMap((y) => [[bx + edge, y], [bx + bw - edge, y]])] as [number, number][];
  // corpul langa perete
  const H = 0.036, floor = 284, wx = 40, high = wall * H;
  // blatul, traversa si surubul care urca din ea
  const tx = 214, ty = 206, screwX = tx + 70;
  return (
    <Picture height={296} label={t('alt.hand')} caption={t('handCaption')}>
      <Label x={14} y={16} text={t('countersink')} on={is('hand.countersinkMm')} anchor="start" />
      <Board x={sx} y={36} w={BOARD_MM * S} h={92} />
      <Board x={face} y={mid - 27} w={66} h={54} />
      <Torn x1={sx} x2={face} y={36} />
      <Torn x1={sx} x2={face} y={128} />
      <path d={`M${sx},${mid - head / 2} L${sx + cone},${mid - hole / 2} H${face} V${mid + hole / 2} H${sx + cone} L${sx},${mid + head / 2} Z`} fill={C.hole} stroke={is('hand.countersinkMm') ? C.accent : C.ink} strokeWidth={is('hand.countersinkMm') ? 1.8 : 1.1} />
      <Label x={sx - 6} y={mid + 4} text={sink === undefined ? '–' : `Ø${fmt(sink)}`} on={sink !== undefined && is('hand.countersinkMm')} anchor="end" />

      <Label x={214} y={16} text={t('backScrews')} on={is('hand.backScrewStepMm')} anchor="start" />
      <Board x={bx} y={by} w={bw} h={bh} soft />
      {screws.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={1.7} fill={is('hand.backScrewStepMm') ? C.accent : C.ink} />)}
      {step !== undefined && <Dim axis="y" a={by + edge} b={by + edge + step * k} at={bx + bw + 12} from={bx + bw} text={fmt(step)} on={is('hand.backScrewStepMm')} />}

      <Label x={14} y={170} text={t('wall')} on={is('hand.wallFixFromMm')} anchor="start" />
      <line x1={wx} x2={wx} y1={floor - 104} y2={floor} stroke={C.ink} strokeWidth={2} />
      <line x1={wx} x2={wx + 126} y1={floor} y2={floor} stroke={C.ink} strokeWidth={2} />
      <Board x={wx + 5} y={floor - high} w={46} h={high} soft />
      {fixed && <rect x={wx} y={floor - high + 3} width={11} height={5} fill={is('hand.wallFixFromMm') ? C.accent : C.metal} stroke={C.line} strokeWidth={0.8} />}
      {fixed ? <Dim axis="y" a={floor - high} b={floor} at={wx + 68} from={wx + 51} text={t('from', { value: fmt(wall) })} on={is('hand.wallFixFromMm')} /> : <Label x={wx + 60} y={floor - high / 2} text="–" anchor="start" />}

      <Label x={214} y={170} text={t('worktopScrew')} on={is('hand.worktopFromBelow')} anchor="start" />
      <Board x={tx} y={ty} w={148} h={24} />
      <Label x={tx + 24} y={ty + 16} text={t('worktop')} />
      <Board x={tx + 20} y={ty + 24} w={108} h={12} soft />
      <path d={`M${screwX - 5},${ty + 42} h10 l-3,-6 v-24 l-2,-4 l-2,4 v24 Z`} fill={below ? (is('hand.worktopFromBelow') ? C.accent : C.metal) : 'none'} stroke={C.line} strokeWidth={0.8} strokeDasharray={below ? undefined : '3 2'} />
      <Label x={tx + 74} y={ty + 62} text={t(below ? 'rail' : 'notWritten')} />
    </Picture>
  );
}

/* ------------------------------ fisierele pentru masina ------------------------------ */
export function FilesDrawing({ tab: { rules }, active }: DrawingProps) {
  const { t, is } = useDraw(active);
  const short = rules.files.flipAxis === 'SHORT', cut = rules.files.programSize === 'CUT';
  const onFlip = is('files.flipAxis'), color = onFlip ? C.accent : C.ink;
  const w = 124, h = 58, ax = 34, ay = 34;
  const bx = short ? ax + w + 34 : ax, by = short ? ay : ay + h + 30;
  // semnul din colt: triunghi cu unghiul drept in coltul (x, y), spre interiorul placii
  const corner = (x: number, y: number, right: 1 | -1, down: 1 | -1) => <path d={`M${x},${y} h${14 * right} L${x},${y + 14 * down} Z`} fill={color} />;
  // cota din program: cu sau fara cantul de 2 mm (desenat ingrosat)
  const px = short ? ax : 214, pw = short ? 282 : 140, py = short ? 168 : 90, band = 7;
  return (
    <Picture height={short ? 234 : 206} label={t(short ? 'alt.filesShort' : 'alt.filesLong')} caption={t('filesCaption')}>
      <Label x={ax} y={24} text={t('face1')} anchor="start" />
      <Board x={ax} y={ay} w={w} h={h} />
      {corner(ax + 5, ay + h - 5, 1, -1)}
      <Board x={bx} y={by} w={w} h={h} soft />
      {short ? (
        <g>
          <Label x={bx + w} y={24} text={t('face2')} anchor="end" on={onFlip} />
          {corner(bx + w - 5, by + h - 5, -1, -1)}
          <line x1={ax + w + 17} x2={ax + w + 17} y1={ay - 8} y2={ay + h + 8} stroke={color} strokeWidth={1.2} strokeDasharray="6 3 1 3" />
          <path d={`M${ax + w - 24},${ay + h + 12} Q${ax + w + 17},${ay + h + 38} ${bx + 22},${by + h + 14}`} fill="none" stroke={color} strokeWidth={1.6} />
          <path d={`M${bx + 27},${by + h + 10} l-3,10 l-7,-7 Z`} fill={color} />
        </g>
      ) : (
        <g>
          <Label x={bx} y={by + h + 17} text={t('face2')} anchor="start" on={onFlip} />
          {corner(bx + 5, by + 5, 1, 1)}
          <line x1={ax - 8} x2={ax + w + 8} y1={ay + h + 15} y2={ay + h + 15} stroke={color} strokeWidth={1.2} strokeDasharray="6 3 1 3" />
          <path d={`M${ax + w + 10},${ay + h - 22} Q${ax + w + 36},${ay + h + 15} ${ax + w + 13},${by + 20}`} fill="none" stroke={color} strokeWidth={1.6} />
          <path d={`M${ax + w + 9},${by + 25} l2,-10 l7,7 Z`} fill={color} />
        </g>
      )}
      <Label x={px} y={py - 8} text={t('edgeBand')} anchor="start" />
      <Board x={px} y={py} w={pw} h={26} />
      {[px, px + pw - band].map((x) => (
        <rect key={x} x={x} y={py} width={band} height={26} fill={C.wood} stroke={C.line} strokeWidth={0.8} fillOpacity={cut ? 0.3 : 1} />
      ))}
      <Dim axis="x" a={cut ? px + band : px} b={cut ? px + pw - band : px + pw} at={py + 48} from={py + 26} text={t(cut ? 'cutSize' : 'finishedSize')} on={is('files.programSize')} />
    </Picture>
  );
}
