'use client';

import { production, type ConstructionRules } from '@marketplace/pricing';
import { useLocale, useTranslations } from 'next-intl';
import { createContext, useContext, type ReactNode } from 'react';
import { numberText } from './settings-fields';

// „Cum lucrezi?”: piesele din care se fac desenele intrebarilor. Totul e SVG simplu, pe o foaie lata de 340 (la 340 px un scris
// de 12 are 12 px). Culorile vin doar din variabilele temei. Un text isi stie latimea (masurata pe fontul paginii), deci sta
// singur in foaie; o cota isi pune numarul pe linie cand are loc si langa ea cand nu are.
export const W = 340;
export const FONT = 12;
const EDGE = 3;

const tone = (name: string, alpha?: number) => `hsl(var(--${name})${alpha === undefined ? '' : ` / ${alpha}`})`;
export const C = {
  paper: tone('card'),
  cut: tone('brass', 0.42),            // placa taiata de planul desenului
  seen: tone('brass', 0.16),           // placa vazuta
  front: tone('brass', 0.72),          // decorul fronturilor
  line: tone('foreground', 0.6),
  faint: tone('foreground', 0.28),
  ink: tone('foreground', 0.9),
  muted: tone('foreground', 0.66),     // stins; legat de scris, ca muted-foreground se pierde pe lemn in tema inchisa
  glow: tone('card', 0.65),            // conturul moale al scrisului de pe o placa
  accent: tone('walnut'),
  lit: tone('walnut', 0.62),
  litSoft: tone('walnut', 0.12),
  metal: tone('muted-foreground', 0.4),
  metalLine: tone('foreground', 0.66),
  wall: tone('foreground', 0.09),
};
export type Fill = 'cut' | 'seen' | 'front' | 'paper' | 'metal' | 'lit' | 'none';
const fillOf = (f: Fill): string => (f === 'none' ? 'none' : C[f]);

export const clamp = (v: number, lo: number, hi: number): number => Math.min(Math.max(lo, hi), Math.max(lo, v));

/* ------------------------------ textul ------------------------------ */
/* latimea semnelor in fontul paginii (DM Sans, grosimea 600), in parti din marimea scrisului; masurata in browser */
const EM = new Map<string, number>();
for (const [w, chars] of [
  [0.25, " .,·:'"], [0.27, 'lijIÎî;'], [0.36, '1![]f"'], [0.41, '()r'], [0.44, '/tț„”'], [0.55, 'zsșJ?7x≤≥*'], [0.58, 'FLvk-Z+<=>×aăâ2E'], [0.6, 'gTȚyeScȘ'], [0.625, '3PnohY5R8'], [0.655, 'B69K4bdpqX'],
  [0.7, 'U–AVĂÂ0D_H'], [0.735, 'NC'], [0.79, 'GØOQ&'], [0.85, 'w½#'], [0.93, 'M%m'], [1.01, 'W→'],
] as const) for (const c of chars) EM.set(c, w);
export const widthOf = (text: string, size = FONT, mono = false): number => [...text].reduce((w, c) => w + (mono ? 0.605 : EM.get(c) ?? 0.7), 0) * size;

/** pana unde are voie scrisul, pe latime: foaia sau rama detaliului in care sta */
const Frame = createContext<readonly [number, number]>([EDGE, W - EDGE]);

export interface LabelProps {
  x: number;
  /** mijlocul textului pe inaltime */
  y: number;
  text: string;
  on?: boolean;
  anchor?: 'start' | 'middle' | 'end';
  ink?: boolean;
  mono?: boolean;
  size?: number;
  /** scris pe o placa: conturul care acopera linia de sub el e doar moale */
  flat?: boolean;
}
export function Label({ x, y, text, on = false, anchor = 'middle', ink = false, mono = false, size = FONT, flat = false }: LabelProps) {
  const w = widthOf(text, size, mono), pad = on ? 5 : 0, [min, max] = useContext(Frame);
  const from = anchor === 'middle' ? x - w / 2 : anchor === 'start' ? x + pad : x - w - pad;
  const left = clamp(from, min + pad, max - pad - w);
  return (
    <g data-on={on || undefined}>
      {on && <rect x={left - 5} y={y - size / 2 - 2.5} width={w + 10} height={size + 5} rx={4} fill={C.accent} />}
      <text
        x={anchor === 'middle' ? left + w / 2 : anchor === 'start' ? left : left + w} y={y + size * 0.36} textAnchor={anchor} fontSize={size} fontWeight={on ? 600 : 500} fill={on ? C.paper : ink ? C.ink : C.muted}
        {...(mono ? { fontFamily: 'var(--font-mono, monospace)' } : {})}
        {...(on ? {} : { stroke: flat ? C.glow : C.paper, strokeWidth: flat ? 3 : 3.5, strokeLinejoin: 'round' as const, paintOrder: 'stroke' })}
      >
        {text}
      </text>
    </g>
  );
}

/* ------------------------------ cotele ------------------------------ */
export interface DimProps {
  axis: 'x' | 'y';
  a: number;
  b: number;
  /** unde sta linia cotei */
  at: number;
  /** de unde pornesc liniile ajutatoare; lipseste = fara ele */
  from?: number | readonly [number, number];
  text: string;
  on?: boolean;
  /** partea pe care sta numarul cand nu are loc pe linie */
  side?: 'before' | 'after';
  /** numarul langa linie chiar daca ar avea loc pe ea */
  beside?: boolean;
  /** cota fara loc pe linie isi pune numarul dedesubt / deasupra ei, la mijloc */
  under?: boolean;
  over?: boolean;
}
export function Dim({ axis, a, b, at, from, text, on = false, side = 'after', beside = false, under = false, over = false }: DimProps) {
  const lo = Math.min(a, b), hi = Math.max(a, b), gap = hi - lo, across = axis === 'x', [min, max] = useContext(Frame);
  const w = widthOf(text) + (on ? 10 : 0), room = across ? w + 14 : FONT + 14, inline = !beside && gap >= room, tight = gap < 13;
  const color = on ? C.accent : C.muted, thick = on ? 1.7 : 1, tail = tight ? 9 : 0;
  const pt = (along: number, off: number): string => (across ? `${along},${off}` : `${off},${along}`);
  const seg = (p1: number, o1: number, p2: number, o2: number, key: string, width: number) => {
    const [x1, y1] = pt(p1, o1).split(','), [x2, y2] = pt(p2, o2).split(',');
    return <line key={key} x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth={width} />;
  };
  /* varful sagetii la capat; sub 13 px sagetile stau in afara si arata spre interior */
  const tip = (p: number, dir: 1 | -1, key: string) => <polygon key={key} points={`${pt(p, at)} ${pt(p + dir * 5.5, at - 2.4)} ${pt(p + dir * 5.5, at + 2.4)}`} fill={color} />;
  const starts = from === undefined ? null : typeof from === 'number' ? [from, from] : from;
  let label: ReactNode;
  if (inline) label = across ? <Label x={(lo + hi) / 2} y={at} text={text} on={on} /> : <Label x={at} y={(lo + hi) / 2} text={text} on={on} />;
  else if (under || over) label = across ? <Label x={(lo + hi) / 2} y={at + (under ? 15 : -13)} text={text} on={on} /> : <Label x={at} y={under ? hi + tail + 13 : lo - tail - 12} text={text} on={on} />;
  else if (across) {
    const after = side === 'after' ? hi + tail + 5 + w <= max || lo - tail - 5 - w < min : lo - tail - 5 - w < min;
    label = <Label x={after ? hi + tail + 5 : lo - tail - 5} y={at} text={text} on={on} anchor={after ? 'start' : 'end'} />;
  } else {
    const after = side === 'after' ? at + 6 + w <= max || at - 6 - w < min : at - 6 - w < min;
    label = <Label x={after ? at + 6 : at - 6} y={(lo + hi) / 2} text={text} on={on} anchor={after ? 'start' : 'end'} />;
  }
  return (
    <g data-dim={text} data-lit={on || undefined}>
      {starts && [lo, hi].map((p, i) => { const s = starts[(a <= b ? i : 1 - i) as 0 | 1], dir = at >= s ? 1 : -1; return Math.abs(at - s) > 3 ? seg(p, s + 1.5 * dir, p, at + 3.5 * dir, `e${i}`, 0.7) : null; })}
      {seg(lo - tail, at, hi + tail, at, 'l', thick)}
      {gap > 0.4 && tip(lo, tight ? -1 : 1, 'a')}
      {gap > 0.4 && tip(hi, tight ? 1 : -1, 'b')}
      {label}
    </g>
  );
}

/* ------------------------------ placile ------------------------------ */
type Point = readonly [number, number];
const zigzag = ([x1, y1]: Point, [x2, y2]: Point): Point[] => {
  const length = Math.hypot(x2 - x1, y2 - y1), n = Math.max(2, 2 * Math.round(length / 9)), nx = -(y2 - y1) / (length || 1), ny = (x2 - x1) / (length || 1);
  return Array.from({ length: n - 1 }, (_, i) => { const f = (i + 1) / n, off = i % 2 ? 2.2 : -2.2; return [x1 + (x2 - x1) * f + nx * off, y1 + (y2 - y1) * f + ny * off] as const; });
};
const points = (list: readonly Point[]): string => list.map(([x, y]) => `${Math.round(x * 100) / 100},${Math.round(y * 100) / 100}`).join(' ');

export interface BoardProps {
  x: number; y: number; w: number; h: number;
  fill?: Fill;
  on?: boolean;
  /** muchiile rupte (placa continua dincolo de desen): t, r, b, l */
  torn?: string;
  /** piesa care lipseste: doar conturul, intrerupt */
  ghost?: boolean;
  thin?: boolean;
}
export function Board({ x, y, w, h, fill = 'seen', on = false, torn = '', ghost = false, thin = false }: BoardProps) {
  const a: Point = [x, y], b: Point = [x + Math.max(0, w), y], c: Point = [b[0], y + Math.max(0, h)], d: Point = [x, c[1]];
  const outline = [a, ...(torn.includes('t') ? zigzag(a, b) : []), b, ...(torn.includes('r') ? zigzag(b, c) : []), c, ...(torn.includes('b') ? zigzag(c, d) : []), d, ...(torn.includes('l') ? zigzag(d, a) : [])];
  const p = points(outline);
  return (
    <>
      {!ghost && fill !== 'paper' && <polygon points={p} fill={C.paper} />}
      <polygon points={p} fill={ghost ? 'none' : on ? C.lit : fillOf(fill)} stroke={on ? C.accent : ghost ? C.muted : C.line} strokeWidth={on ? 1.5 : thin ? 0.7 : 1} strokeLinejoin="round" strokeDasharray={ghost ? '4 3' : undefined} />
    </>
  );
}
/* fibra lemnului: linii subtiri in lungul placii */
export function Grain({ x, y, w, h, down = false, step = 6 }: { x: number; y: number; w: number; h: number; down?: boolean; step?: number }) {
  const n = Math.max(0, Math.floor((down ? w : h) / step - 0.5));
  return <g stroke={C.faint} strokeWidth={0.8}>{Array.from({ length: n }, (_, i) => { const p = (i + 1) * step; return down ? <line key={i} x1={x + p} y1={y + 2} x2={x + p} y2={y + h - 2} /> : <line key={i} x1={x + 2} y1={y + p} x2={x + w - 2} y2={y + p} />; })}</g>;
}
export function Hole({ x, y, r, on = false }: { x: number; y: number; r: number; on?: boolean }) {
  return <circle cx={x} cy={y} r={r} fill={on ? C.accent : C.paper} stroke={on ? C.accent : C.ink} strokeWidth={1.2} />;
}
/* gaura vazuta in sectiune */
export function Bore({ x, y, w, h, on = false }: { x: number; y: number; w: number; h: number; on?: boolean }) {
  return <rect x={x} y={y} width={Math.max(0, w)} height={Math.max(0, h)} fill={C.paper} stroke={on ? C.accent : C.ink} strokeWidth={on ? 1.8 : 1.1} />;
}
/* suport, surub, semn: crucea unui loc fara gaura */
export function Cross({ x, y, r = 4, on = false }: { x: number; y: number; r?: number; on?: boolean }) {
  return <path d={`M${x - r} ${y}h${2 * r}M${x} ${y - r}v${2 * r}`} stroke={on ? C.accent : C.ink} strokeWidth={on ? 1.8 : 1.2} fill="none" />;
}
/* eurosurubul: capul la (x, y), varful la `length` mai departe in directia ceruta; marimile in pixeli */
export function Screw({ x, y, to, length, d, on = false }: { x: number; y: number; to: 'r' | 'l' | 'u' | 'd'; length: number; d: number; on?: boolean }) {
  const deg = { r: 0, d: 90, l: 180, u: 270 }[to], head = Math.min(d * 0.7, length / 5), neck = Math.min(length * 0.35, length - head), r = d / 2;
  const color = on ? C.accent : C.metalLine, turns = Math.max(2, Math.floor((length - neck) / Math.max(3, d * 0.55)));
  const body: Point[] = [[0, -d * 0.72], [head, -r * 0.72], [length - r, -r * 0.72], [length, 0], [length - r, r * 0.72], [head, r * 0.72], [0, d * 0.72]];
  return (
    <g transform={`translate(${x} ${y}) rotate(${deg})`}>
      <polygon points={points(body)} fill={C.paper} />
      <polygon points={points(body)} fill={on ? C.lit : C.metal} stroke={color} strokeWidth={0.9} strokeLinejoin="round" />
      {Array.from({ length: turns }, (_, i) => { const at = neck + ((length - neck - r) * i) / turns; return <line key={i} x1={at} y1={-r} x2={at + d * 0.3} y2={r} stroke={color} strokeWidth={0.9} />; })}
    </g>
  );
}

/* ------------------------------ locul: podea, perete, ochi ------------------------------ */
export function Floor({ x1, x2, y }: { x1: number; x2: number; y: number }) {
  const n = Math.floor((x2 - x1 - 4) / 9);
  return <path d={`M${x1} ${y}H${x2}${Array.from({ length: Math.max(0, n) }, (_, i) => `M${x1 + 8 + i * 9} ${y}l-5 6`).join('')}`} stroke={C.line} strokeWidth={1} fill="none" />;
}
/** peretele; `to` = partea pe care e zidul */
export function Wall({ x, y1, y2, to = 'r' }: { x: number; y1: number; y2: number; to?: 'r' | 'l' }) {
  const n = Math.floor((y2 - y1 - 4) / 9), dx = to === 'r' ? 6 : -6;
  return <path d={`M${x} ${y1}V${y2}${Array.from({ length: Math.max(0, n) }, (_, i) => `M${x} ${y1 + 8 + i * 9}l${dx} -5`).join('')}`} stroke={C.line} strokeWidth={1} fill="none" />;
}
/** de unde se uita omul: ochiul si directia privirii */
export function Eye({ x, y, to, on = false }: { x: number; y: number; to: 'r' | 'l' | 'u' | 'd'; on?: boolean }) {
  const deg = { r: 0, d: 90, l: 180, u: 270 }[to], color = on ? C.accent : C.ink;
  return (
    <g transform={`translate(${x} ${y})`} stroke={color} fill="none" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round">
      <path d="M-9 0Q0 -9.5 9 0Q0 9.5 -9 0z" fill={C.paper} />
      <circle cx={0} cy={0} r={3} fill={color} stroke="none" />
      <path d={to === 'r' || to === 'l' ? 'M13 0H19' : 'M9 0H16'} transform={`rotate(${deg})`} strokeDasharray="2.4 2.6" />
    </g>
  );
}
export function Arrow({ x1, y1, x2, y2, on = false }: { x1: number; y1: number; x2: number; y2: number; on?: boolean }) {
  const length = Math.hypot(x2 - x1, y2 - y1) || 1, ux = (x2 - x1) / length, uy = (y2 - y1) / length, color = on ? C.accent : C.muted;
  return (
    <g>
      <line x1={x1} y1={y1} x2={x2 - ux * 5} y2={y2 - uy * 5} stroke={color} strokeWidth={on ? 1.8 : 1.2} />
      <polygon points={points([[x2, y2], [x2 - ux * 7 - uy * 3.2, y2 - uy * 7 + ux * 3.2], [x2 - ux * 7 + uy * 3.2, y2 - uy * 7 - ux * 3.2]])} fill={color} />
    </g>
  );
}
/* linia de la un cuvant la locul lui */
export function Leader({ x1, y1, x2, y2, on = false }: { x1: number; y1: number; x2: number; y2: number; on?: boolean }) {
  return <g><line x1={x1} y1={y1} x2={x2} y2={y2} stroke={on ? C.accent : C.muted} strokeWidth={0.9} /><circle cx={x2} cy={y2} r={1.8} fill={on ? C.accent : C.muted} /></g>;
}

/* ------------------------------ corpul in spatiu ------------------------------ */
/* proiectie oblica: fata se vede la scara, adancimea pleaca spre dreapta sus. (x, y) = coltul din stanga jos al fetei */
export interface View { x: number; y: number; s: number }
const DEPTH_X = 0.42, DEPTH_Y = 0.27;
export const spot = (v: View, X: number, Y: number, Z: number): Point => [v.x + v.s * (X + Z * DEPTH_X), v.y - v.s * (Y + Z * DEPTH_Y)];
/** scara corpului din spatiu: cea obisnuita, iar la cotele mari cat sa incapa in locul lui */
export const fitted = (usual: number, [w, h, d]: readonly [number, number, number], wide: number, high: number): number => Math.min(usual, wide / (w + d * DEPTH_X), high / (h + d * DEPTH_Y));
export interface SolidProps { v: View; x: number; y: number; z?: number; w: number; h: number; d: number; fill?: Fill; on?: boolean; ghost?: boolean; /** fara conturul fetelor ascunse de alte piese */ thin?: boolean }
export function Solid({ v, x, y, z = 0, w, h, d, fill = 'seen', on = false, ghost = false, thin = false }: SolidProps) {
  const p = (X: number, Y: number, Z: number) => spot(v, X, Y, Z);
  const faces: { key: string; list: Point[]; shade: number }[] = [
    { key: 't', list: [p(x, y + h, z), p(x + w, y + h, z), p(x + w, y + h, z + d), p(x, y + h, z + d)], shade: 0.05 },
    { key: 'r', list: [p(x + w, y, z), p(x + w, y, z + d), p(x + w, y + h, z + d), p(x + w, y + h, z)], shade: 0.13 },
    { key: 'f', list: [p(x, y, z), p(x + w, y, z), p(x + w, y + h, z), p(x, y + h, z)], shade: 0 },
  ];
  return (
    <g strokeLinejoin="round">
      {faces.map(({ key, list, shade }) => (
        <g key={key}>
          {!ghost && <polygon points={points(list)} fill={C.paper} />}
          <polygon points={points(list)} fill={ghost ? 'none' : on ? C.lit : fillOf(fill)} stroke={on ? C.accent : ghost ? C.muted : C.line} strokeWidth={on ? 1.1 : thin ? 0.5 : 0.8} strokeDasharray={ghost ? '3 2.5' : undefined} />
          {!ghost && shade > 0 && <polygon points={points(list)} fill={tone('foreground', shade)} />}
        </g>
      ))}
    </g>
  );
}
export function Edge({ v, from, to, on = true, width = 2.6 }: { v: View; from: readonly [number, number, number]; to: readonly [number, number, number]; on?: boolean; width?: number }) {
  const a = spot(v, ...from), b = spot(v, ...to);
  return <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={on ? C.accent : C.line} strokeWidth={width} strokeLinecap="round" />;
}

/* ------------------------------ detaliul marit ------------------------------ */
export type Box = readonly [x: number, y: number, w: number, h: number];
/** o bucata din desenul mic, marita: ce trece de rama se taie */
export function Lens({ from, to, note, children }: { from: Box; to: Box; note?: string; children: ReactNode }) {
  const [fx, fy, fw, fh] = from, [x, y, w, h] = to;
  const right = x >= fx + fw, left = x + w <= fx, below = y >= fy + fh;
  const ties: [Point, Point][] = right ? [[[fx + fw, fy], [x, y]], [[fx + fw, fy + fh], [x, y + h]]] : left ? [[[fx, fy], [x + w, y]], [[fx, fy + fh], [x + w, y + h]]] : below ? [[[fx, fy + fh], [x, y]], [[fx + fw, fy + fh], [x + w, y]]] : [[[fx, fy], [x, y + h]], [[fx + fw, fy], [x + w, y + h]]];
  return (
    <g>
      <g stroke={C.muted} strokeWidth={0.8} fill="none">
        <rect x={fx} y={fy} width={fw} height={fh} rx={2} />
        {ties.map(([a, b], i) => <line key={i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} strokeDasharray="3 2.5" />)}
      </g>
      <rect x={x} y={y} width={w} height={h} rx={6} fill={C.paper} />
      <svg x={x} y={y} width={w} height={h} viewBox={`${x} ${y} ${w} ${h}`} data-lens=""><Frame.Provider value={[x + EDGE, x + w - EDGE]}>{children}</Frame.Provider></svg>
      <rect x={x} y={y} width={w} height={h} rx={6} fill="none" stroke={C.muted} strokeWidth={1} />
      {note && <Label x={x + w / 2} y={y + h + 9} text={note} size={11} />}
    </g>
  );
}

/* ------------------------------ variantele una langa alta ------------------------------ */
/** cum arata fiecare raspuns; cel ales are chenar plin si nume aprins, celelalte raman sterse */
export function Choice({ box: [x, y, w, h], name, chosen, lit, children }: { box: Box; name: string; chosen: boolean; lit: boolean; children: ReactNode }) {
  const color = chosen ? (lit ? C.accent : C.ink) : C.faint;
  return (
    <g data-choice={chosen ? 'chosen' : 'other'}>
      <rect x={x} y={y} width={w} height={h} rx={7} fill={chosen && lit ? C.litSoft : 'none'} stroke={color} strokeWidth={chosen ? 1.8 : 1} />
      <g opacity={chosen ? 1 : 0.62}>{children}</g>
      <Label x={x + w / 2} y={y + h - 13} text={name} on={chosen && lit} ink={chosen} />
    </g>
  );
}
/** n coloane egale pe latimea foii */
export const columns = (n: number, y: number, h: number, gap = 8): Box[] => { const w = (W - 2 * EDGE - gap * (n - 1)) / n; return Array.from({ length: n }, (_, i) => [EDGE + i * (w + gap), y, w, h] as const); };

/* ------------------------------ foaia ------------------------------ */
export interface HowWeWorkDrawingProps {
  id: string;
  /** valoarea campului pe care se lucreaza, asa cum se pastreaza in date (rostul intreg, marginea gaurii); poate fi si gresita */
  value?: unknown;
  path?: production.RuleKey | null;
  rules: production.ProductionRules;
  construction: ConstructionRules;
}
type RuleKey = production.RuleKey;
const at = (o: unknown, path: string): unknown => path.split('.').reduce<unknown>((x, k) => (x && typeof x === 'object' ? (x as Record<string, unknown>)[k] : undefined), o);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function useSheet({ value, path = null, rules, construction }: HowWeWorkDrawingProps) {
  const t = useTranslations('Quoting.howWeWork.drawings');
  const locale = useLocale();
  const all = { ...rules, construction, lists: rules.lists ?? production.START_LIST_RULES, machine: rules.machine ?? production.START_MACHINE_RULES };
  const known = (p: RuleKey): unknown => at(all, p) ?? production.startValue(p);
  const raw = (p: RuleKey): unknown => (p === path && value !== undefined && value !== null && value !== '' ? value : known(p));
  const field = (p: RuleKey) => production.questionOf(p)?.fields.find((f) => f.path === p);
  /* numarul ales, chiar daca trece de limite */
  const num = (p: RuleKey): number => { const v = raw(p); return finite(v) ? v : finite(known(p)) ? (known(p) as number) : 0; };
  const fmt = (n: number): string => numberText(Math.round(n * 100) / 100, locale);
  return {
    t, fmt, path, k: construction, r: rules, lists: all.lists, machine: all.machine,
    on: (...paths: RuleKey[]): boolean => path !== null && paths.includes(path),
    num,
    /** aceeasi cota, oprita la limitele intrebarii: pentru desen */
    mm: (p: RuleKey, lo?: number, hi?: number): number => { const [min, max] = field(p)?.limits ?? [-Infinity, Infinity]; return clamp(num(p), lo ?? min, hi ?? max); },
    /** numarul scris pe cota, ca pe ecran: rostul pe o latura, centrul gaurii */
    text: (p: RuleKey): string => fmt(production.toShown(field(p) ?? {}, num(p), raw)),
    pick: <T extends string>(p: RuleKey): T => { const v = raw(p); return ((field(p)?.choices ?? []).includes(v as string) ? v : known(p)) as T; },
    yes: (p: RuleKey): boolean => { const v = raw(p); return typeof v === 'boolean' ? v : known(p) === true; },
    list: (p: RuleKey): number[] => { const v = raw(p), own = Array.isArray(v) ? v.filter(finite) : []; return own.length ? own : ((known(p) as number[]) ?? []); },
    raw,
  };
}
export type Sheet = ReturnType<typeof useSheet>;
/** un desen: cat e de inalt, ce spune cititorului de ecran si ce arata */
export interface Scene { height: number; alt: string; body: ReactNode }

export function Picture({ height, alt, body }: Scene) {
  return (
    <svg viewBox={`0 0 ${W} ${height}`} className="block h-auto w-full max-w-[30rem]" role="img" aria-label={alt} data-testid="how-we-work-drawing">
      {body}
    </svg>
  );
}
