'use client';

import { production } from '@marketplace/pricing';
import { Box, CircleX, Maximize2, TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import type { Part, ProductionIndex } from '@/lib/quoting/production-model';
import { cn } from '@/lib/utils';
import { PartDrawing, Segmented, useProductionText, type Highlight, type ProductionText } from './bits';

// docs/23 — o piesa: cotele, desenul fiecarei asezari pe masa (programul 1 sau 2) si, in fila Găurire, tabelul gaurilor.
// Un rand din tabel si gaurile lui de pe desen se aprind impreuna (si in 3D, cand fila Corpuri e deschisa).

// desenul mic, de langa 3D: placa intreaga incape si pe un ecran de laptop (768 px)
const SMALL_BOARD_PX = () => (window.innerHeight < 850 ? 130 : 165);

/* cotele unui rand, adunate dupa cota comuna: „Y 37: X 64, 96”; la muchii si inaltimea fata de fata de jos */
export function holePositions(row: production.HoleRow, num: ProductionText['num']): string[] {
  const list = (values: number[]) => [...values].sort((a, b) => a - b).map((v) => num(v)).join(', ');
  const group = (key: (p: production.HoleRow['points'][number]) => number, value: (p: production.HoleRow['points'][number]) => number) => {
    const m = new Map<number, number[]>();
    for (const p of row.points) m.set(key(p), [...(m.get(key(p)) ?? []), value(p)]);
    return [...m.entries()].sort((a, b) => a[0] - b[0]);
  };
  if (row.face !== 'SUS') {
    const vertical = row.face === 'STANGA' || row.face === 'DREAPTA';
    return group((p) => p.z ?? 0, (p) => (vertical ? p.y : p.x)).map(([z, v]) => `${vertical ? 'Y' : 'X'} ${list(v)}; Z ${num(z)}`);
  }
  const byX = group((p) => p.x, (p) => p.y);
  const byY = group((p) => p.y, (p) => p.x);
  return byX.length < byY.length ? byX.map(([x, v]) => `X ${num(x)}: Y ${list(v)}`) : byY.map(([y, v]) => `Y ${num(y)}: X ${list(v)}`);
}

export function PartDetail({
  index,
  part,
  side,
  onSide,
  highlight,
  onHighlight,
  large = false,
  onShow3d,
  onOpenLarge,
}: {
  index: ProductionIndex;
  part: Part;
  side: 1 | 2;
  onSide: (side: 1 | 2) => void;
  highlight: Highlight | null;
  onHighlight: (h: Highlight | null) => void;
  /** fila Găurire: desenul mare si tabelul gaurilor */
  large?: boolean;
  onShow3d?: () => void;
  onOpenLarge?: () => void;
}) {
  const t = useTranslations('Quoting.production');
  const x = useProductionText();
  const programs = index.programsOf(part.id);
  const program = programs[side - 1] ?? programs[0] ?? null;
  const issues = index.issuesOfPart(part.id).filter((i) => i.severity !== 'INFO');
  const rows = large && program ? production.holeTable(program) : [];
  const partSide = x.partSide(part);
  return (
    <div className="flex min-w-0 flex-col gap-2" data-testid="part-detail" data-part={part.id}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="min-w-0 flex-1 truncate text-ui font-semibold">
          <span className="font-mono">{part.id}</span> {x.partName(part)}
          {partSide && <span className="font-normal text-muted-foreground">, {partSide}</span>}
        </h3>
        {programs.length > 1 && (
          <Segmented
            label={t('drawing.program')}
            value={program?.side ?? 1}
            options={programs.map((p) => ({ value: p.side, label: t('drawing.side', { n: p.side }) }))}
            onChange={(v) => onSide(v as 1 | 2)}
            testId="part-program"
          />
        )}
        {onShow3d && (
          <Button type="button" size="sm" variant="outline" className="h-7 px-2" onClick={onShow3d} data-testid="part-show3d">
            <Box className="h-4 w-4" aria-hidden />
            {t('drawing.show3d')}
          </Button>
        )}
        {onOpenLarge && program && (
          <Button type="button" size="sm" variant="ghost" className="h-7 px-2" onClick={onOpenLarge} data-testid="part-open-large">
            <Maximize2 className="h-4 w-4" aria-hidden />
            {t('drawing.open')}
          </Button>
        )}
      </div>

      {issues.length > 0 && (
        <ul className="flex flex-col gap-1 text-meta" data-testid="part-issues">
          {issues.map((i, k) => (
            <li key={k} className={cn('flex items-start gap-1.5', i.severity === 'ERROR' ? 'text-crimson' : 'text-foreground')}>
              {i.severity === 'ERROR' ? <CircleX className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden /> : <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber" aria-hidden />}
              <span>{x.issue(i, index)}</span>
            </li>
          ))}
        </ul>
      )}

      {!program && <p className="text-ui text-muted-foreground" data-testid="part-no-program">{t('drawing.noProgram')}</p>}
      {part.frames.length > 0 || program ? (
        <PartDrawing index={index} part={part} program={program} highlight={highlight} onPick={program ? onHighlight : undefined} maxBoardPx={large ? 460 : SMALL_BOARD_PX()} />
      ) : null}

      {rows.length > 0 && (
        <div className="min-w-0">
          <h4 className="mb-1 text-ui font-semibold">{t('drilling.holesTitle')}</h4>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs" data-testid="hole-table">
              <thead>
                <tr className="border-b border-border text-left text-micro uppercase tracking-[0.06em] text-muted-foreground">
                  <th className="py-1 pr-2 font-medium">{t('drilling.table.mark')}</th>
                  <th className="py-1 pr-2 font-medium">{t('drilling.table.purpose')}</th>
                  <th className="py-1 pr-2 text-right font-medium">{t('drilling.table.d')}</th>
                  <th className="py-1 pr-2 text-right font-medium">{t('drilling.table.depth')}</th>
                  <th className="py-1 pr-2 text-right font-medium">{t('drilling.table.count')}</th>
                  <th className="py-1 font-medium">{t('drilling.table.at')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const on = highlight?.partId === part.id && highlight.purpose === r.purpose;
                  const pick = () => onHighlight(on ? null : { partId: part.id, purpose: r.purpose });
                  return (
                    <tr key={r.mark} onClick={pick} className={cn('cursor-pointer border-b border-border/60 align-top last:border-0', on ? 'bg-walnut-soft' : 'hover:bg-secondary')}>
                      <td className="py-1 pr-2">
                        <button
                          type="button"
                          aria-pressed={on}
                          className="min-w-6 rounded font-mono font-semibold text-walnut focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut"
                          onClick={(e) => {
                            e.stopPropagation();
                            pick();
                          }}
                          aria-label={t('drilling.table.show', { mark: r.mark, purpose: t(`purposes.${r.purpose}`) })}
                          data-testid={`hole-row-${r.mark}`}
                        >
                          {r.mark}
                        </button>
                      </td>
                      <td className="py-1 pr-2">
                        {t(`purposes.${r.purpose}`)}
                        <span className="block text-meta text-muted-foreground">{t(`drilling.faces.${r.face}`)}</span>
                      </td>
                      <td className="py-1 pr-2 text-right font-mono tabular-nums">{x.num(r.d)}</td>
                      <td className="py-1 pr-2 text-right font-mono tabular-nums">{r.through ? t('drilling.table.through') : x.num(r.depth)}</td>
                      <td className="py-1 pr-2 text-right font-mono tabular-nums">{r.points.length}</td>
                      <td className="py-1 font-mono tabular-nums">
                        {holePositions(r, x.num).map((line, k) => (
                          <span key={k} className="block">
                            {line}
                          </span>
                        ))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-1.5 text-meta text-muted-foreground">
            {t('drilling.origin')}
            {program && program.sides === 2 && program.flip ? ` ${t(`drawing.flip${program.flip}`)}` : ''}
          </p>
        </div>
      )}
    </div>
  );
}
