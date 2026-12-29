'use client';

import { production } from '@marketplace/pricing';
import { Check, CircleX, TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { memo, useId } from 'react';
import type { BoardMoment } from '@/lib/quoting/cut-cards';
import type { CutMark } from '@/lib/quoting/production-model';
import { cn } from '@/lib/utils';
import { useBox, useMm } from './player-parts';

// docs/23 — placa la un pas al taierii: bucata din maini luminata, restul stins, o singura linie groasa (taietura de acum,
// cu numarul ei din plan) si masura intre muchie si panza. Piesele iesite au un semn, cele care nu se taie ca in plan sunt
// hasurate la orice pas. Totul in pixeli de ecran: literele raman la fel de mari pe telefon si pe tableta. Aceeasi asezare
// ca desenul din „Tot planul”: lungimea pe orizontala, originea jos in stanga.

type Sheet = production.CutSheet;
type Rect = { x: number; y: number; l: number; w: number };

const MIN_TEXT = 12;
/** randul al doilea (cota piesei) e cu un pixel mai mic, dar tot de citit */
const second = (font: number) => Math.max(MIN_TEXT, font - 1);
const long = (s: string, font: number) => s.length * font * 0.57;

/** codul (si cota) in dreptunghiul piesei: drept, culcat, doar codul; sub 12 px nu se scrie nimic */
interface Label { lines: string[]; font: number; turned: boolean; w: number; h: number }
function fit(code: string, size: string, w: number, h: number, font: number): Label | null {
  for (const f of font > 13 ? [font, 13] : [font, MIN_TEXT]) {
    for (const lines of [[code, size], [code]]) {
      const across = Math.max(long(code, f), lines.length > 1 ? long(size, second(f)) : 0) + 8;
      const down = lines.length * f * 1.22 + 4;
      if (across <= w && down <= h) return { lines, font: f, turned: false, w: across, h: down };
      if (across <= h && down <= w) return { lines, font: f, turned: true, w: down, h: across };
    }
  }
  return null;
}

type Box = { x: number; y: number; w: number; h: number };
const touch = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
/** cat ocupa literele unui text pus in mijlocul unui dreptunghi */
function inkOf(lines: string[], label: Label, r: { x: number; y: number; width: number; height: number }): Box {
  const across = Math.max(...lines.map((l, i) => long(l, i ? second(label.font) : label.font)));
  const down = lines.length * label.font * 1.2 - label.font * 0.3;
  const [w, h] = label.turned ? [down, across] : [across, down];
  return { x: r.x + (r.width - w) / 2, y: r.y + (r.height - h) / 2, w, h };
}

/** marimea semnului din coltul din stanga sus: langa cod, niciodata peste el; 0 = nu are loc, ramane hasura sau umbra */
function signFit(label: Label | null, w: number, h: number, sizes: readonly number[]): number {
  const left = label ? (w - label.w) / 2 + 4 : w;
  const top = label ? (h - label.h) / 2 + 2 : h;
  return sizes.find((s) => s + 6 <= Math.max(left, top) && s + 5 <= Math.min(w, h)) ?? 0;
}

export function CutBoard({ sheet, no, moment, markOf, name, big = false }: { sheet: Sheet; /** numarul placii, ca pe etichete */ no: string; moment: BoardMoment; markOf: (partId: string) => CutMark | null; name: string; big?: boolean }) {
  const t = useTranslations('Quoting.production.cut');
  const mm = useMm();
  const id = `cutb${useId().replace(/\W/g, '')}`;
  const [ref, box] = useBox<HTMLDivElement>({ w: 640, h: 460 });
  const small = box.w < 460;
  // pe telefon placa e mica: raman linia si sageata, numerele le spune cardul
  const tight = box.h < 240 || (big && (small || box.h < 320));
  const font = big ? 18 : small ? 12 : 13;
  // linia taierii iese putin din placa, iar deasupra ei sta numarul: marginea de sus e exact cat le trebuie
  const over = tight ? 6 : small ? 7 : 11;
  const badge = big ? 17 : small ? 10 : 12;
  const above = over + 2 * badge + 2;
  const pad = tight ? { left: 14, right: 14, top: 11, bottom: 11 } : small ? { left: 34, right: 34, top: above, bottom: 28 } : { left: 48, right: above, top: above, bottom: 34 };
  const L = sheet.length;
  const W = sheet.width;
  const k = Math.max(0.01, Math.min((box.w - pad.left - pad.right) / L, (box.h - pad.top - pad.bottom) / W));
  const x0 = pad.left + (box.w - pad.left - pad.right - L * k) / 2;
  const y0 = pad.top + (box.h - pad.top - pad.bottom - W * k) / 2;
  const X = (x: number) => x0 + x * k;
  const Y = (y: number) => y0 + (W - y) * k;
  const px = (r: Rect) => ({ x: X(r.x), y: Y(r.y + r.w), width: r.l * k, height: r.w * k });

  const { card, freed, out, held } = moment;
  const step = card?.step ?? null;
  const stop = (card?.stop.length ?? 0) > 0;
  const cut = step && (() => {
    const thick = big ? 7 : 4;
    const r = badge;
    const [x1, x2] = [X(step.cut.from), X(step.cut.to)];
    const [y1, y2] = [Y(step.cut.to), Y(step.cut.from)];
    if (step.axis === 'X') {
      const y = Y(step.cut.at);
      const right = x2 + over + r + r <= box.w;
      return { rect: { x: x1 - over, y: y - thick / 2, width: x2 - x1 + 2 * over, height: thick }, at: [right ? x2 + over + r : x1 - over - r, y], r };
    }
    const x = X(step.cut.at);
    const up = y1 - over - 2 * r >= 0;
    return { rect: { x: x - thick / 2, y: y1 - over, width: thick, height: y2 - y1 + 2 * over }, at: [x, up ? y1 - over - r : y2 + over + r], r };
  })();
  // masura: de la muchia dinspre opritor pana la panza, langa bucata din maini
  const measure = step && step.stop !== null && !stop && (() => {
    const text = mm(step.stop);
    const wide = text.length * (font + 1) * 0.6 + 12;
    if (step.axis === 'X') {
      const [a, b] = [Y(step.cut.at), Y(step.hold.y)];
      const x = tight ? X(step.hold.x) - 8 : Math.max(wide / 2 + 2, X(step.hold.x) - (small ? 14 : 22));
      return { path: `M${x} ${a}V${b}M${x - 5} ${a}h10M${x - 5} ${b}h10`, x, y: (a + b) / 2, text, wide };
    }
    const [a, b] = [X(step.hold.x), X(step.cut.at)];
    const far = tight ? 6 : small ? 12 : 16;
    const y = Y(step.hold.y) + far + (tight ? 4 : font) <= box.h ? Y(step.hold.y) + far : Y(step.hold.y + step.hold.w) - far;
    return { path: `M${a} ${y}H${b}M${a} ${y - 5}v10M${b} ${y - 5}v10`, x: (a + b) / 2, y, text, wide };
  })();
  // ce sta peste desen la pasul acesta: numarul taierii si masura. Codul stins al unei piese vecine se ascunde sub ele, nu
  // ramane pe jumatate; piesa din maini isi pastreaza mereu codul
  const covers: Box[] = tight ? [] : [
    ...(cut && step?.number !== null ? [{ x: cut.at[0] - cut.r, y: cut.at[1] - cut.r, w: 2 * cut.r, h: 2 * cut.r }] : []),
    ...(measure ? [{ x: measure.x - measure.wide / 2, y: measure.y - (font + 7) / 2, w: measure.wide, h: font + 7 }] : []),
  ];

  return (
    <div ref={ref} className="adm-pr-pl-stage" data-testid="cut-board">
      <svg viewBox={`0 0 ${box.w} ${box.h}`} width={box.w} height={box.h} role="img" aria-label={t('picture', { n: no, many: sheet.repeat, material: name })}>
        <defs>
          <pattern id={`${id}-WARN`} width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <path d="M0 0V8" className="adm-pr-pl-hatch" />
          </pattern>
          <pattern id={`${id}-ERROR`} width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <path d="M0 0V8M0 0H8" className="adm-pr-pl-hatch adm-pr-pl-bad" />
          </pattern>
        </defs>
        <rect {...px({ x: 0, y: 0, l: L, w: W })} className="adm-pr-pl-sheet" />
        {sheet.offcuts.map((o, i) => {
          const r = px(o);
          const text = `${mm(o.l)} × ${mm(o.w)}`;
          const label = fit(text, '', r.width, r.height, font);
          return (
            <g key={i} className="adm-pr-pl-offcut">
              <rect {...r} />
              {label && !covers.some((c) => touch(c, inkOf([text], label, r))) && <Words x={r.x + r.width / 2} y={r.y + r.height / 2} lines={[text]} font={label.font} turned={label.turned} />}
            </g>
          );
        })}
        {sheet.pieces.map((p, i) => {
          const r = px(p);
          const state = out.has(i) ? 'out' : freed.has(i) ? 'freed' : held.has(i) || !step ? 'held' : 'wait';
          const mark = markOf(p.partId);
          const label = fit(p.partId, `${mm(p.l)} × ${mm(p.w)}`, r.width, r.height, font);
          const inHand = state === 'held' || state === 'out';
          const lines = label && inHand && !mark ? label.lines : [p.partId];
          const shown = label && (inHand || !covers.some((c) => touch(c, inkOf(lines, label, r))));
          const Sign = mark === 'ERROR' ? CircleX : TriangleAlert;
          const sign = mark || state === 'freed' ? signFit(label, r.width, r.height, big ? [24, 17, 13] : [16, 13]) : 0;
          return (
            <g key={i} className={`adm-pr-pl-piece adm-pr-pl-${state}`} data-piece={p.partId} data-state={state} data-mark={mark ?? undefined}>
              <rect {...r} className="adm-pr-pl-body" />
              {mark && <rect {...r} fill={`url(#${id}-${mark})`} />}
              {label && shown && <Words x={r.x + r.width / 2} y={r.y + r.height / 2} lines={lines} font={label.font} turned={label.turned} />}
              {mark && sign > 0 && <Sign x={r.x + 4} y={r.y + 4} width={sign} height={sign} className={cn('adm-pr-pl-sign', mark === 'ERROR' && 'adm-pr-pl-bad')} aria-hidden />}
              {state === 'freed' && !mark && sign > 0 && <Check x={r.x + 3} y={r.y + 3} width={sign} height={sign} className="adm-pr-pl-check" aria-hidden />}
            </g>
          );
        })}
        {!small && !step && (
          <g className="adm-pr-pl-dims" fontSize={font}>
            <text x={X(L / 2)} y={Y(0) + 20} textAnchor="middle" dominantBaseline="central">
              {mm(L)} mm
            </text>
            <text x={X(0) - 20} y={Y(W / 2)} textAnchor="middle" dominantBaseline="central" transform={`rotate(-90 ${X(0) - 20} ${Y(W / 2)})`}>
              {mm(W)} mm
            </text>
          </g>
        )}
        {step && <rect {...px(step.hold)} className="adm-pr-pl-hold" />}
        {cut && (
          <g className={cn('adm-pr-pl-cutline', stop && 'adm-pr-pl-nocut')}>
            <rect {...cut.rect} />
            {step.number !== null && !tight && (
              <g className="adm-pr-pl-no" style={{ transform: `translate(${cut.at[0]}px, ${cut.at[1]}px)` }}>
                <circle r={cut.r} />
                <text fontSize={big ? 17 : small ? 12 : 13} textAnchor="middle" dominantBaseline="central">
                  {step.number}
                </text>
              </g>
            )}
          </g>
        )}
        {measure && (
          <g key={step.index} className="adm-pr-pl-measure adm-pr-pl-appear" data-testid="cut-board-measure">
            <path d={measure.path} />
            {!tight && (
              <>
                <rect x={measure.x - measure.wide / 2} y={measure.y - (font + 7) / 2} width={measure.wide} height={font + 7} rx={6} />
                <text x={measure.x} y={measure.y} fontSize={font + 1} textAnchor="middle" dominantBaseline="central">
                  {measure.text}
                </text>
              </>
            )}
          </g>
        )}
      </svg>
    </div>
  );
}

function Words({ x, y, lines, font, turned }: { x: number; y: number; lines: string[]; font: number; turned: boolean }) {
  const gap = font * 1.2;
  return (
    <text textAnchor="middle" dominantBaseline="central" transform={turned ? `rotate(-90 ${x} ${y})` : undefined}>
      {lines.map((line, i) => (
        <tspan key={i} x={x} y={y + (i - (lines.length - 1) / 2) * gap} fontSize={i ? second(font) : font} className={i ? 'adm-pr-pl-sub' : undefined}>
          {line}
        </tspan>
      ))}
    </text>
  );
}

/** placa in mic, pentru lista: doar dreptunghiurile */
export const BoardThumb = memo(function BoardThumb({ sheet }: { sheet: Sheet }) {
  return (
    <svg viewBox={`-20 -20 ${sheet.length + 40} ${sheet.width + 40}`} aria-hidden className="adm-pr-pl-thumb">
      <rect width={sheet.length} height={sheet.width} className="adm-pr-pl-sheet" />
      {sheet.pieces.map((p, i) => (
        <rect key={i} x={p.x} y={sheet.width - p.y - p.w} width={p.l} height={p.w} />
      ))}
    </svg>
  );
});
