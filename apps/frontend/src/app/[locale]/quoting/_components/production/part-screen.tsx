'use client';

import { production } from '@marketplace/pricing';
import { Box, ChevronLeft, ChevronRight, CircleX, FlipHorizontal2, LayoutPanelLeft, Maximize2, RefreshCw, TriangleAlert, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { sheetsOfPart } from '@/lib/quoting/production-flow';
import type { Part, ProductionIndex } from '@/lib/quoting/production-model';
import { Btn } from '../../../admin/_ui';
import { bandOf, PartDrawing, Segmented, useProductionText } from './bits';
import type { PageSize } from './flow-tab';
import type { OpenPart } from './part-search';
import { useWhere } from './player-parts';

// docs/23 — ecranul „O piesă”: raspunsul la „ce e placa asta?”, cu litere citite de la un metru. Codul, cotele, cantul spus in
// cuvinte cu lungimea lui, gaurile pe feluri, perechea in oglinda, piesele de care se prinde si placile pe care sta. O piesa cu
// erori sau cu alta cota decat in plan spune asta prima si nu isi arata cota de taiere ca buna.

/** inchide, campul de cautare (pe telefon) si mersul prin lista din care vine piesa */
export function PartBar({ size, open, field, onMove, onClose }: { size: PageSize; open: OpenPart | null; field?: ReactNode; onMove: (partId: string) => void; onClose: () => void }) {
  const t = useTranslations('Quoting.production');
  const at = open ? open.ids.indexOf(open.partId) : -1;
  const total = open?.ids.length ?? 0;
  const go = (step: number) => open && onMove(open.ids[(at + step + total) % total]);
  const close = t(open ? 'part.close' : 'find.close');
  return (
    <div className="adm-pr-pt-bar">
      <Btn variant="link" className="adm-pr-pt-x" onClick={onClose} aria-label={close} title={close} data-testid="part-screen-close">
        <X size={20} aria-hidden />
        {size !== 'S' && close}
      </Btn>
      {field}
      {open && (
        <div className="adm-pr-pt-walk">
          {size !== 'S' && total > 1 && (
            <span>
              {t('part.at', { n: at + 1, total })} {t(`part.${open.of.word}`, open.of.word === 'ofRow' ? { code: open.of.name } : { no: open.of.name })}
            </span>
          )}
          <Btn aria-label={t('part.prev')} title={t('part.prev')} disabled={total < 2} onClick={() => go(-1)} data-testid="part-screen-prev">
            <ChevronLeft size={20} aria-hidden />
          </Btn>
          <Btn aria-label={t('part.next')} title={t('part.next')} disabled={total < 2} onClick={() => go(1)} data-testid="part-screen-next">
            <ChevronRight size={20} aria-hidden />
          </Btn>
        </div>
      )}
    </div>
  );
}

export function PartScreen({ index, open, size, stale, bar, onMove, onSide, onShow3d, onDrawing, onBoard }: {
  index: ProductionIndex;
  open: OpenPart;
  size: PageSize;
  /** se recalculeaza: piesa de pe ecran e din calculul dinainte */
  stale: boolean;
  bar?: ReactNode;
  onMove: (partId: string) => void;
  onSide: (side: 1 | 2) => void;
  onShow3d: (partId: string) => void;
  /** desenul mare, in „Găurire” */
  onDrawing: (partId: string, side: 1 | 2) => void;
  onBoard: (partId: string) => void;
}) {
  const t = useTranslations('Quoting.production');
  const x = useProductionText();
  const where = useWhere();
  const root = useRef<HTMLElement>(null);
  // la fiecare piesa noua, focusul vine aici doar daca s-a pierdut (butonul apasat a disparut cu piesa dinainte). Campul de
  // cautare si sagetile din bara il pastreaza: urmatorul cod sau urmatoarea piesa sunt la aceeasi tasta
  useEffect(() => {
    const at = document.activeElement;
    if (at instanceof HTMLInputElement || at?.closest('.adm-pr-pt-bar') || (at !== root.current && root.current?.contains(at))) return;
    root.current?.focus({ preventScroll: true });
  }, [open.partId]);
  const part = index.parts.get(open.partId);
  const facts = useMemo(() => (part ? factsOf(index, part, x.locale) : null), [index, part, x.locale]);
  if (!part || !facts) return null;
  const { sides, pair, joins, boards } = facts;
  const cabinet = index.cabinets.get(part.cabinetId);
  const programs = index.programsOf(part.id);
  const program = programs[open.side - 1] ?? programs[0] ?? null;
  const rows = program ? production.holeTable(program) : [];
  const partSide = x.partSide(part);
  const stops = index.cutIssues(part.id);
  const blocked = index.cutMark(part.id) === 'ERROR';
  const other = index.cutMark(part.id) === 'WARN';
  const safe = !blocked && !other;
  const notes = index.issuesOfPart(part.id).filter((i) => i.severity !== 'INFO' && !stops.includes(i));
  const sizeText = `${x.size(part.length, part.width)} × ${x.mm(part.thickness)}`;
  // fata 1 sta ca pe eticheta; la fata 2 placa e intoarsa, deci si desenul
  const turned = program?.side === 2;
  const picture: production.EdgePicture = turned && program ? { ...facts.picture, bands: production.programPartEdges(program, part.edges), words: production.edgeWords(part, program, x.locale), faceUp: program.faceUp, up: production.faceUpLabel(part, program.faceUp, x.locale) } : facts.picture;
  const label = <LabelPicture picture={picture} label={`${turned ? t('drawing.side', { n: 2 }) : t('part.lies')}: ${t('part.faceUp', { face: picture.up })}`} />;
  return (
    <section ref={root} tabIndex={-1} className="adm-pr-pt" aria-label={t('part.label', { code: part.id })} data-testid="part-screen" data-part={part.id}>
      {bar}
      <div className="adm-pr-pt-body" key={part.id}>
        {size !== 'S' && (
          <div className="adm-pr-pt-drawing">
            {/* desenul mare scrie „De tăiat …”: la o piesa oprita sau cu alta cota se arata doar cum sta pe masa */}
            {safe ? <PartDrawing index={index} part={part} program={program} maxBoardPx={size === 'L' ? 400 : 300} /> : label}
          </div>
        )}
        <div className="adm-pr-pt-text">
          <header>
            <h2>
              <span className="adm-pr-pt-code">{part.id}</span>
              <span className="adm-pr-pt-name">
                {x.partName(part)}
                {partSide && `, ${partSide}`}
              </span>
            </h2>
            <span className="adm-pr-pt-count">{t('part.pieces', { n: part.quantity })}</span>
            {cabinet && <p>{[`${cabinet.no} ${x.cabinetName(cabinet)}`, cabinet.roomName].filter(Boolean).join(' · ')}</p>}
          </header>

          {stale && (
            <p role="status" className="adm-pr-pt-stale">
              <RefreshCw size={16} aria-hidden />
              {t('recalculating')}
            </p>
          )}
          {(blocked || other) && (
            <div className="adm-pr-pt-stop" data-tone={blocked ? 'bad' : 'warn'} role="note" data-testid="part-screen-stop">
              {blocked ? <CircleX size={20} aria-hidden /> : <TriangleAlert size={20} aria-hidden />}
              <div>
                <b>{t(blocked ? 'part.stop' : 'part.otherwise')}</b>
                {stops.map((i, k) => (
                  <p key={k}>{x.issue(i, index)}</p>
                ))}
              </div>
            </div>
          )}

          <div className="adm-pr-pt-sizes">
            {size === 'S' && label}
            <dl>
              <dt>{t('part.finished')}</dt>
              <dd>{sizeText}</dd>
              {/* cota de taiere se arata doar cand e buna: la o piesa oprita sau cu alta cota ar fi citita ca o comanda */}
              {safe && (
                <>
                  <dt>{t('part.cut')}</dt>
                  <dd data-testid="part-screen-cut" data-other={part.cutLength !== part.length || part.cutWidth !== part.width || undefined}>
                    {x.size(part.cutLength, part.cutWidth)}
                  </dd>
                </>
              )}
            </dl>
          </div>

          <Block title={t('part.edge')}>
            {sides.length === 4 && sides.every((s) => s.band === sides[0].band) ? (
              <ul className="adm-pr-pt-edges">
                <li data-thick={sides[0].band === '2' || undefined}>{t('part.edgeAll', { band: x.mm(bandOf(sides[0])) })}</li>
              </ul>
            ) : sides.length ? (
              <ul className="adm-pr-pt-edges">
                {sides.map((s) => (
                  <li key={s.at} data-thick={s.band === '2' || undefined}>
                    {s.word ? t('part.edgeOnWord', { band: x.mm(bandOf(s)), length: x.mm(s.mm), word: s.word.toLocaleLowerCase(x.locale) }) : t('part.edgeOn', { band: x.mm(bandOf(s)), length: x.mm(s.mm) })}
                  </li>
                ))}
              </ul>
            ) : (
              <p>{t('part.noEdge')}</p>
            )}
          </Block>

          {!blocked && !index.held(part.id) && (
            <Block title={t('part.holes')} side={programs.length > 1 && (
              <Segmented label={t('drawing.program')} value={program?.side ?? 1} options={programs.map((p) => ({ value: p.side, label: t('drawing.side', { n: p.side }) }))} onChange={(v) => onSide(v as 1 | 2)} testId="part-screen-side" />
            )}>
              {rows.length ? (
                <>
                  {sides.length > 0 && <p>{t(index.dto.rules.files.programSize === 'CUT' ? 'part.drillFirst' : 'part.edgeFirst')}</p>}
                  <p className="adm-pr-pt-up">{t('part.faceUp', { face: picture.up })}</p>
                  <table className="adm-pr-pt-holes">
                    <tbody>
                      {rows.map((r) => (
                        <tr key={r.mark}>
                          <th scope="row">{r.points.length} ×</th>
                          <td>Ø{x.mm(r.d)}</td>
                          <td>{r.through ? t('part.through') : t('part.depth', { mm: x.mm(r.depth) })}</td>
                          <td>
                            {x.purpose(r, part)}
                            {/* muchia se spune pe numele ei: „stânga mesei” e adesea muchia DREAPTA a piesei */}
                            {program && r.face !== 'SUS' && <small>{where(part, program, r.face)}</small>}
                            {r.below && <small>{t('drilling.below')}</small>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {program && program.sides === 2 && program.flip && <p>{t(`drawing.flip${program.flip}`)}</p>}
                </>
              ) : (
                <p>{t('part.noHoles')}</p>
              )}
            </Block>
          )}

          {pair && (
            <div className="adm-pr-pt-pair">
              <FlipHorizontal2 size={20} aria-hidden />
              <div>
                <b>{t('part.mirror', { code: pair.id })}</b>
                <p>{t('part.mirrorHint')}</p>
              </div>
              <Btn onClick={() => onMove(pair.id)} data-testid="part-screen-pair">
                {pair.id}
              </Btn>
            </div>
          )}

          {joins.length > 0 && (
            <Block title={t('part.joins')}>
              <div className="adm-pr-pt-chips" data-testid="part-screen-joins">
                {joins.map((p) => (
                  <button key={p.id} type="button" className="adm-pr-ck-place" onClick={() => onMove(p.id)} title={x.partName(p)}>
                    {p.id}
                  </button>
                ))}
              </div>
            </Block>
          )}

          <Block title={t('part.boards')}>
            {boards.length ? boards.map((b) => <p key={b.materialId}>{t('part.board', { material: index.dto.model.materials.find((m) => m.id === b.materialId)?.name ?? part.materialName, n: b.boards, list: b.numbers.join(',\u00a0') })}</p>) : <p>{t('part.noBoard')}</p>}
          </Block>

          {notes.length > 0 && (
            <ul className="adm-pr-pt-notes">
              {notes.map((i, k) => (
                <li key={k}>
                  <TriangleAlert size={17} aria-hidden />
                  <span>{x.issue(i, index)}</span>
                </li>
              ))}
            </ul>
          )}

          <div className="adm-pr-pt-actions">
            <Btn onClick={() => onShow3d(part.id)} data-testid="part-screen-3d">
              <Box size={18} aria-hidden />
              {t('drawing.show3d')}
            </Btn>
            {boards.length > 0 && (
              <Btn onClick={() => onBoard(part.id)} data-testid="part-screen-board">
                <LayoutPanelLeft size={18} aria-hidden />
                {t('checks.do.board')}
              </Btn>
            )}
            {/* desenul mare e pentru gaurit: o piesa oprita sau cu alta cota de taiere nu il ofera de aici */}
            {program && !blocked && !index.held(part.id) && (
              <Btn onClick={() => onDrawing(part.id, program.side)} data-testid="part-screen-drawing">
                <Maximize2 size={18} aria-hidden />
                {t('part.drawing')}
              </Btn>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

/** ce nu se schimba cu fata aleasa: asezarea de pe eticheta, laturile cu cant, perechea, piesele de care se prinde, placile */
function factsOf(index: ProductionIndex, part: Part, locale: production.DrawingLocale) {
  const picture = production.edgePicture(part, index.dto.rules.files, !index.blockers(part.id).length, locale);
  const own = new Set(part.ops.flatMap((o) => (o.kind === 'HOLE' && o.jointId ? [o.jointId] : [])));
  return {
    picture,
    sides: production.edgeSides(picture, index.dto.construction),
    pair: production.mirrorPairOf(index.dto.model, part),
    joins: index.partsOf(part.cabinetId).filter((p) => p.id !== part.id && p.ops.some((o) => o.kind === 'HOLE' && !!o.jointId && own.has(o.jointId))),
    boards: sheetsOfPart(index, part.id),
  };
}

function Block({ title, side, children }: { title: string; side?: ReactNode; children: ReactNode }) {
  return (
    <section className="adm-pr-pt-block">
      <div>
        <h3>{title}</h3>
        {side}
      </div>
      {children}
    </section>
  );
}

/** placa cum sta pe masa, ca pe eticheta: cantul gros sau subtire pe laturile lui, cuvintele pe margini */
function LabelPicture({ picture: p, label }: { picture: production.EdgePicture; label: string }) {
  const W = 176;
  const H = 128;
  const k = Math.min(112 / p.lx, 84 / p.ly);
  // o fasie de 80 mm pe 2 m ar fi o linie: se vede macar cat sa se deosebeasca laturile
  const w = Math.max(26, p.lx * k);
  const h = Math.max(26, p.ly * k);
  const x0 = (W - w) / 2;
  const y0 = (H - h) / 2;
  const line = (side: keyof typeof p.bands, x1: number, y1: number, x2: number, y2: number) => p.bands[side] && <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="var(--adm-action)" strokeWidth={p.bands[side] === '2' ? 6 : 3} />;
  const word = (side: keyof typeof p.bands, x: number, y: number, turn = 0) => p.words[side] && (
    <text x={x} y={y} textAnchor="middle" fontSize={11} fontWeight={650} fill="var(--adm-ink)" transform={turn ? `rotate(${turn} ${x} ${y})` : undefined}>
      {p.words[side]}
    </text>
  );
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className="adm-pr-pt-label">
      <rect x={x0} y={y0} width={w} height={h} fill="var(--adm-ivory)" stroke="var(--adm-ink)" strokeWidth={1.2} />
      {line('TOP', x0, y0, x0 + w, y0)}
      {line('BOTTOM', x0, y0 + h, x0 + w, y0 + h)}
      {line('LEFT', x0, y0, x0, y0 + h)}
      {line('RIGHT', x0 + w, y0, x0 + w, y0 + h)}
      {word('TOP', W / 2, y0 - 8)}
      {word('BOTTOM', W / 2, y0 + h + 17)}
      {word('LEFT', x0 - 9, H / 2, -90)}
      {word('RIGHT', x0 + w + 9, H / 2, 90)}
    </svg>
  );
}
