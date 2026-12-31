'use client';

import { production } from '@marketplace/pricing';
import { Box, CircleX, Maximize2, TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Fragment, type ReactNode } from 'react';
import type { Part, ProductionIndex } from '@/lib/quoting/production-model';
import { PartDrawing, Segmented, useProductionText, type Highlight, type ProductionText } from './bits';
import { useProgramTell } from './drill-tell';
import { MeasuredFrom, useMm, useWhere } from './player-parts';
import './players.css';

// docs/23 — o piesa: cotele, desenul fiecarei asezari pe masa (programul 1 sau 2) si, in fila Găurire, tabelul gaurilor.
// Un rand din tabel si gaurile lui de pe desen se aprind impreuna (si in 3D, cand fila Corpuri e deschisa).

// desenul mic, de langa 3D: placa intreaga incape si pe un ecran de laptop (768 px)
const SMALL_BOARD_PX = () => (window.innerHeight < 850 ? 130 : 165);
// desenul mare: cu tot cu cotele de jos deasupra marginii ecranului, iar tabelul gaurilor se ghiceste sub el. Motorul scrie cu
// litere de la 9 px: desenul se cere mai ingust si se arata de 1,34 ori mai mare (.adm-pr-pl-drawn), deci cea mai mica are 12 px
const LARGE_BOARD_PX = () => Math.min(460, Math.max(240, window.innerHeight - 560)) / (window.innerWidth >= 480 ? 1.34 : 1);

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
  lead,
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
  /** la capatul randului de titlu: alegerea vederii */
  lead?: ReactNode;
  onShow3d?: () => void;
  onOpenLarge?: () => void;
}) {
  const t = useTranslations('Quoting.production');
  const x = useProductionText();
  const mm = useMm();
  const where = useWhere();
  const tell = useProgramTell();
  // piesa care se taie la alta cota decat in plan: intai ce e de facut (avertizarea e a corpului), nu desenul placii din plan
  const held = index.held(part.id);
  const programs = held ? [] : index.programsOf(part.id);
  const program = programs[side - 1] ?? programs[0] ?? null;
  const issues = [...new Set([...index.issuesOfPart(part.id), ...(held ? index.cutIssues(part.id) : [])])].filter((i) => i.severity !== 'INFO');
  const rows = large && program ? production.holeTable(program) : [];
  const work = rows.length > 0 && program ? production.programWork(part, program, index.dto.model, index.dto.rules) : [];
  const told = tell(work);
  const axes = (['X', 'Y', 'Z'] as const).filter((axis) => axis !== 'Z' || rows.some((r) => r.face !== 'SUS'));
  const partSide = x.partSide(part);
  const hasBand = Object.values(part.edges).some((b) => b !== '');
  // sub tabel: intoarsa placii si daca se gaureste inainte sau dupa cant
  const after = [program?.sides === 2 && program.flip && t(`drawing.flip${program.flip}`), hasBand && t(index.dto.rules.files.programSize === 'CUT' ? 'drill.drillFirst' : 'drill.bandFirst')].filter((s): s is string => !!s);
  return (
    <div className="adm-pr-pl-part" data-testid="part-detail" data-part={part.id} data-large={large || undefined}>
      <div className="adm-pr-pl-parthead">
        <h3>
          <b>{part.id}</b> {x.partName(part)}
          {partSide && <span>, {partSide}</span>}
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
          <button type="button" className="adm-btn adm-pr-pl-small" onClick={onShow3d} data-testid="part-show3d">
            <Box aria-hidden />
            {t('drawing.show3d')}
          </button>
        )}
        {onOpenLarge && program && (
          <button type="button" className="adm-btn adm-pr-pl-small" onClick={onOpenLarge} data-testid="part-open-large">
            <Maximize2 aria-hidden />
            {t('drawing.open')}
          </button>
        )}
        {lead}
      </div>

      {issues.length > 0 && (
        <ul className="adm-pr-pl-issues" data-testid="part-issues">
          {issues.map((i, k) => (
            <li key={k} data-severity={i.severity}>
              {i.severity === 'ERROR' ? <CircleX aria-hidden /> : <TriangleAlert aria-hidden />}
              <span>{x.issue(i, index)}</span>
            </li>
          ))}
        </ul>
      )}

      {!program && (!held || part.ops.length > 0) && <p className="adm-pr-pl-quiet" data-testid="part-no-program">{t(held ? 'drawing.held' : 'drawing.noProgram')}</p>}
      {!held && (part.frames.length > 0 || program) ? (
        <PartDrawing index={index} part={part} program={program} highlight={highlight} onPick={program ? onHighlight : undefined} maxBoardPx={large ? LARGE_BOARD_PX() : SMALL_BOARD_PX()} className={large ? 'adm-pr-pl-drawn' : undefined} />
      ) : null}

      {rows.length > 0 && (
        <div className="adm-pr-pl-holes">
          <h4>{t('drilling.holesTitle')}</h4>
          {/* de la ce muchii pleaca X si Y din tabel: aceleasi cuvinte ca la „Pe rând” si ca pe fisa */}
          <p className="adm-pr-pl-quiet" data-testid="hole-from">
            {t('drilling.origin')}
            {axes.map((axis, k) => (
              <Fragment key={axis}>
                {' '}
                <span className="adm-pr-pl-axis">
                  <MeasuredFrom axis={axis} work={work[0]} />
                  {k < axes.length - 1 ? ';' : '.'}
                </span>
              </Fragment>
            ))}
          </p>
          <div className="adm-pr-pl-wideonly">
            <table data-testid="hole-table">
              <thead>
                <tr>
                  <th>{t('drilling.table.mark')}</th>
                  <th>{t('drilling.table.purpose')}</th>
                  <th data-num>{t('drilling.table.d')}</th>
                  <th data-num>{t('drilling.table.depth')}</th>
                  <th data-num>{t('drilling.table.count')}</th>
                  <th>{t('drilling.table.at')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const on = highlight?.partId === part.id && highlight.purpose === r.purpose;
                  const pick = () => onHighlight(on ? null : { partId: part.id, purpose: r.purpose });
                  return (
                    <tr key={r.mark} onClick={pick} data-on={on || undefined}>
                      <td>
                        <button
                          type="button"
                          aria-pressed={on}
                          className="adm-pr-pl-mark"
                          onClick={(e) => {
                            e.stopPropagation();
                            pick();
                          }}
                          aria-label={t('drilling.table.show', { mark: r.mark, purpose: x.purpose(r, part) })}
                          data-testid={`hole-row-${r.mark}`}
                        >
                          {r.mark}
                        </button>
                      </td>
                      <td>
                        {x.purpose(r, part)}
                        <span>{(program && where(part, program, r.face)) ?? t(r.below ? 'drilling.below' : 'drilling.faces.SUS')}</span>
                      </td>
                      <td data-num>{mm(r.d)}</td>
                      <td data-num>{r.through ? t('drilling.table.through') : mm(r.depth)}</td>
                      <td data-num>{r.points.length}</td>
                      <td data-at>
                        {holePositions(r, mm).map((line, k) => (
                          <span key={k}>{line}</span>
                        ))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {told.length > 0 && (
            <ul className="adm-pr-pl-tell" aria-label={t('drill.tell.label')} data-testid="hole-notes">
              {told.map(({ text, marks }) => (
                <li key={text}>
                  {marks.length > 0 && <b>{marks.join(', ')}: </b>}
                  {text}
                </li>
              ))}
            </ul>
          )}
          {after.length > 0 && <p className="adm-pr-pl-quiet">{after.join(' ')}</p>}
        </div>
      )}
    </div>
  );
}
