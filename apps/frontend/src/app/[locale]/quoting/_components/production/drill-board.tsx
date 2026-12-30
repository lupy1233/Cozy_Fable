'use client';

import { production } from '@marketplace/pricing';
import { useTranslations } from 'next-intl';
import { useMemo } from 'react';
import { holeRuns, spreadOut, type DrillStep, type HoleRow } from '@/lib/quoting/drill-steps';
import type { Part, Program } from '@/lib/quoting/production-model';
import { useBox, useMm } from './player-parts';

// docs/23 — placa pe masa, vazuta de sus, exact cum sta in program: coltul din stanga jos e zero, latura de jos e spre om.
// Se aprind doar gaurile pasului de acum, cu cotele lor pe margine; celelalte raman conturate. Desenat in pixeli de ecran,
// ca literele sa fie la fel de mari pe telefon si pe tableta.

type Face = HoleRow['face'];
interface Tick { value: number; at: number; label: number }

/** cate etichete incap: toate, altfel capetele sirurilor la distante egale, altfel cat mai multe dintre ele. Numerele toate
    sunt pe card */
function fitTicks(values: readonly number[], place: (v: number) => number, gap: number, min: number, max: number): Tick[] {
  const sorted = [...new Set(values)].sort((a, b) => a - b);
  const ends = [...new Set(holeRuns(sorted).flatMap((r) => [r.from, r.to]))];
  const all = [sorted, ends].map((list) => [...list].sort((a, b) => place(a) - place(b))).find((list) => spreadOut(list.map(place), gap, min, max)) ?? [...ends].sort((a, b) => place(a) - place(b));
  for (let n = all.length; n > 0; n -= 1) {
    const some = n >= all.length ? all : n === 1 ? [all[0]] : Array.from({ length: n }, (_, i) => all[Math.round((i * (all.length - 1)) / (n - 1))]);
    const at = some.map(place);
    const labels = spreadOut(at, gap, min, max);
    if (labels) return some.map((value, i) => ({ value, at: at[i], label: labels[i] }));
  }
  return [];
}

/** cea mai mica distanta dintre doua gauri vecine ale unei grupe, in mm */
function pitchOf(points: HoleRow['points']): number {
  let least = Infinity;
  const spaces = (list: HoleRow['points'], along: 'x' | 'y', across: 'x' | 'y') => {
    const sorted = [...list].sort((a, b) => a[across] - b[across] || a[along] - b[along]);
    for (let i = 1; i < sorted.length; i += 1) if (sorted[i][across] === sorted[i - 1][across]) least = Math.min(least, sorted[i][along] - sorted[i - 1][along]);
  };
  spaces(points, 'x', 'y');
  spaces(points, 'y', 'x');
  return least;
}

export function DrillBoard({ part, program, step, rows, words, big = false }: { part: Part; program: Program; step: DrillStep; rows: readonly HoleRow[]; words: ReturnType<typeof production.edgeWords>; big?: boolean }) {
  const t = useTranslations('Quoting.production.drill');
  const mm = useMm();
  const [ref, box] = useBox<HTMLDivElement>({ w: 640, h: 420 });
  const bands = useMemo(() => production.programPartEdges(program, part.edges), [program, part]);
  const row = step.kind === 'HOLES' ? step.row : null;
  const groove = step.kind === 'GROOVE' ? step.groove : null;
  const placing = step.kind === 'PLACE';

  const font = big ? 17 : box.w < 460 ? 12 : 13;
  // pe telefon placa e mica: raman cuvintele muchiilor din stanga si dinspre om, cele de pe card
  const tight = box.h < 240 || (big && box.w < 460);
  const line = font + 5;
  const has = (face: Face) => rows.some((r) => r.face === face);
  // locul cotelor e cel cerut de cea mai lunga dintre ele, acelasi la toti pasii fetei: placa nu sare de la un pas la altul,
  // iar cuvantul muchiei nu atinge numerele
  const heights = [...rows.filter((r) => r.face !== 'MUCHIE_JOS' && r.face !== 'MUCHIE_SUS').flatMap((r) => r.points.map((p) => p.y)), ...program.grooves.flatMap((g) => [g.y0, g.y1])];
  const chain = Math.round(Math.max(3, ...heights.map((y) => mm(y).length)) * font * 0.6 + 13 + font * 0.45);
  const pad = { left: chain + line, right: (has('DREAPTA') ? chain : 8) + line, top: (has('MUCHIE_SUS') ? line + 8 : 8) + (tight ? 0 : line), bottom: tight ? line * 2 + 11 : line * 2 + 18 };
  const { lx, ly } = program;
  const k = Math.max(0.02, Math.min((box.w - pad.left - pad.right) / lx, (box.h - pad.top - pad.bottom) / ly, big ? 1.8 : 1.4));
  const x0 = pad.left + (box.w - pad.left - pad.right - lx * k) / 2;
  const y0 = pad.top + (box.h - pad.top - pad.bottom - ly * k) / 2;
  const X = (x: number) => x0 + x * k;
  const Y = (y: number) => y0 + (ly - y) * k;
  const left = X(0);
  const right = X(lx);
  const top = Y(ly);
  const bottom = Y(0);

  const upright = row?.face === 'STANGA' || row?.face === 'DREAPTA';
  const points = row?.points ?? (groove ? [{ x: groove.x0, y: groove.y0 }, { x: groove.x1, y: groove.y1 }] : []);
  const wide = Math.max(3, ...points.map((p) => mm(p.x).length)) * font * 0.58 + 7;
  const xs = upright ? [] : fitTicks(points.map((p) => p.x), X, wide, Math.max(wide / 2, left - pad.left * 0.4), Math.min(box.w - wide / 2, right + pad.right * 0.4));
  const ys = row?.face === 'MUCHIE_JOS' || row?.face === 'MUCHIE_SUS' ? [] : fitTicks(points.map((p) => p.y), Y, font * 1.35, top - 2, bottom + 2);
  const xSide = row?.face === 'MUCHIE_SUS' ? { from: top, to: top - 10, text: top - 10 - font * 0.55, sign: -1 } : { from: bottom, to: bottom + 10, text: bottom + 10 + font * 0.7, sign: 1 };
  const ySide = row?.face === 'DREAPTA' ? { from: right, to: right + 10, anchor: 'start' as const, sign: 1 } : { from: left, to: left - 10, anchor: 'end' as const, sign: -1 };

  // gaurile mici raman de vazut si de la un pas de masina, dar cele dintr-un sir nu se lipesc una de alta
  const pitch = new Map(rows.map((r) => [r.mark, pitchOf(r.points)]));
  const leastOf = (r: HoleRow, state: 'now' | 'done' | 'next') => Math.min((state === 'now' ? 4.5 : 3) * (big ? 1.6 : 1), Math.max(2.5, (pitch.get(r.mark) ?? Infinity) * k * 0.42));
  const drillHole = (r: HoleRow, p: HoleRow['points'][number], key: number, state: 'now' | 'done' | 'next') => {
    const least = leastOf(r, state);
    const cls = `adm-pr-pl-hole adm-pr-pl-${state}`;
    if (r.face === 'SUS') return <circle key={key} cx={X(p.x)} cy={Y(p.y)} r={Math.max(least, (r.d / 2) * k)} className={cls} strokeDasharray={r.below ? '3 2' : undefined} />;
    const long = Math.max(9, r.depth * k);
    const wide = Math.max(least * 1.33, r.d * k);
    const at = { STANGA: [left, Y(p.y) - wide / 2, long, wide], DREAPTA: [right - long, Y(p.y) - wide / 2, long, wide], MUCHIE_JOS: [X(p.x) - wide / 2, bottom - long, wide, long], MUCHIE_SUS: [X(p.x) - wide / 2, top, wide, long] }[r.face];
    return <rect key={key} x={at[0]} y={at[1]} width={at[2]} height={at[3]} rx={2} className={cls} />;
  };
  const at = row ? rows.findIndex((r) => r.mark === row.mark) : placing ? -1 : rows.length;
  const word = (text: string | undefined, x: number, y: number, turned = false, strong = false) =>
    text && (
      <text x={x} y={y} fontSize={strong ? font + 1 : font} className={strong ? 'adm-pr-pl-edgeword adm-pr-pl-strong' : 'adm-pr-pl-edgeword'} textAnchor="middle" dominantBaseline="central" transform={turned ? `rotate(-90 ${x} ${y})` : undefined}>
        {text}
      </text>
    );
  // cantul, desenat pe dinafara placii, ca pe eticheta: gros = 2 mm
  const band = (edge: keyof typeof bands) => {
    if (!bands[edge]) return null;
    const thick = bands[edge] === '2' ? 5 : 3;
    const o = thick / 2 + 1;
    const [ax, ay, bx, by] = { BOTTOM: [left, bottom + o, right, bottom + o], TOP: [left, top - o, right, top - o], LEFT: [left - o, top, left - o, bottom], RIGHT: [right + o, top, right + o, bottom] }[edge];
    return <line key={edge} x1={ax} y1={ay} x2={bx} y2={by} strokeWidth={thick} strokeLinecap="square" className="adm-pr-pl-band" />;
  };
  const turn = step.kind === 'PLACE' ? step.turn : null;
  const cx = (left + right) / 2;
  const cy = (top + bottom) / 2;
  // cuvantul scris in sus sta in dreptul mijlocului placii, dar intreg: pe un telefon scund mijlocul e prea aproape de margine
  const beside = (text = '') => Math.max(text.length * font * 0.35 + 2, Math.min(box.h - text.length * font * 0.35 - 2, cy));
  const reach = Math.min(90, (turn === 'LONG' ? bottom - top : right - left) * 0.32);

  return (
    <div ref={ref} className="adm-pr-pl-stage" data-testid="drill-board">
      <svg viewBox={`0 0 ${box.w} ${box.h}`} width={box.w} height={box.h} role="img" aria-label={t('picture', { code: part.id })} data-side={program.side}>
        <rect x={left} y={top} width={lx * k} height={ly * k} className="adm-pr-pl-board" />
        {(['BOTTOM', 'TOP', 'LEFT', 'RIGHT'] as const).map(band)}
        {program.grooves.map((g, i) => (
          <line key={i} x1={X(g.x0)} y1={Y(g.y0)} x2={X(g.x1)} y2={Y(g.y1)} strokeWidth={Math.max(3, g.width * k)} className={`adm-pr-pl-groove ${groove === g ? 'adm-pr-pl-now' : ''}`} />
        ))}
        {rows.map((r, i) => r.mark !== row?.mark && <g key={r.mark}>{r.points.map((p, n) => drillHole(r, p, n, i < at ? 'done' : 'next'))}</g>)}
        {/* cotele pasului: de la muchie pana la gaura */}
        <g className="adm-pr-pl-chain" fontSize={font}>
          {xs.map((v) => {
            const own = points.filter((p) => p.x === v.value).map((p) => Y(p.y));
            const reachTo = row?.face === 'MUCHIE_SUS' || row?.face === 'MUCHIE_JOS' ? xSide.from : Math.min(...own);
            return (
              <g key={v.value}>
                <path d={`M${v.at} ${reachTo}V${xSide.from}`} className="adm-pr-pl-guide" />
                <path d={`M${v.at} ${xSide.from}L${v.label} ${xSide.to}`} className="adm-pr-pl-tick" />
                <text x={v.label} y={xSide.text} textAnchor="middle" dominantBaseline="central">
                  {mm(v.value)}
                </text>
              </g>
            );
          })}
          {ys.map((v) => {
            const own = points.filter((p) => p.y === v.value).map((p) => X(p.x));
            const reachTo = upright ? ySide.from : Math.max(...own);
            return (
              <g key={v.value}>
                <path d={`M${reachTo} ${v.at}H${ySide.from}`} className="adm-pr-pl-guide" />
                <path d={`M${ySide.from} ${v.at}L${ySide.to} ${v.label}`} className="adm-pr-pl-tick" />
                <text x={ySide.to + ySide.sign * 3} y={v.label} textAnchor={ySide.anchor} dominantBaseline="central">
                  {mm(v.value)}
                </text>
              </g>
            );
          })}
        </g>
        {row && <g key={`now-${program.side}-${row.mark}`} className="adm-pr-pl-appear">{row.points.map((p, n) => drillHole(row, p, n, 'now'))}</g>}
        {/* coltul de la care se masoara */}
        <path d={`M${left} ${bottom - 22}V${bottom}H${left + 22}`} className="adm-pr-pl-origin" />
        <circle cx={left} cy={bottom} r={3.5} className="adm-pr-pl-origin adm-pr-pl-dot" />
        {placing && <line x1={left} y1={bottom} x2={right} y2={bottom} className="adm-pr-pl-near" />}
        {turn && (
          <g className="adm-pr-pl-turn">
            {turn === 'SHORT' ? (
              <>
                <path d={`M${cx} ${top + 6}V${bottom - 6}`} strokeDasharray="6 6" />
                <path d={`M${cx - reach} ${cy + 10}C${cx - reach} ${cy - 46} ${cx + reach} ${cy - 46} ${cx + reach} ${cy + 6}`} />
                <path d={`M${cx + reach - 11} ${cy - 5}L${cx + reach} ${cy + 8}L${cx + reach + 9} ${cy - 7}`} />
              </>
            ) : (
              <>
                <path d={`M${left + 6} ${cy}H${right - 6}`} strokeDasharray="6 6" />
                <path d={`M${cx - 10} ${cy + reach}C${cx + 46} ${cy + reach} ${cx + 46} ${cy - reach} ${cx - 6} ${cy - reach}`} />
                <path d={`M${cx + 5} ${cy - reach - 11}L${cx - 8} ${cy - reach}L${cx + 7} ${cy - reach + 9}`} />
              </>
            )}
          </g>
        )}
        {!tight && word(words.TOP, cx, top - pad.top + line * 0.7)}
        {word(words.LEFT, left - chain - line * 0.35, beside(words.LEFT), true, placing)}
        {!tight && word(words.RIGHT, right + pad.right - line * 0.55, beside(words.RIGHT), true)}
        {word([words.BOTTOM, t('you')].filter(Boolean).join(' · '), cx, bottom + pad.bottom - line * 0.6 - (tight ? 0 : 4), false, true)}
      </svg>
    </div>
  );
}
