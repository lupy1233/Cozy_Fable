'use client';

import { edgeCut, production, type SceneVisuals } from '@marketplace/pricing';
import { useTranslations } from 'next-intl';
import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { ProductionIndex } from '@/lib/quoting/production-model';
import { Btn } from '../../../admin/_ui';
import { bandOf, useProductionText } from './bits';
import { decorOf } from './flow-pictures';
import { PrintCodes, PrintPage, PrintSheet, PrintTick } from './print-page';
import { CodeChips, NO_VISUALS, pending, PrintButton, StationFrame, useWhyNot } from './station-frame';
import type { StationProps } from './station-props';
import { Roll } from './station-order';

// docs/23 — statia „Cantuiește”: se alege cantul din masina (intai cel de 2 mm), apoi piesele lui, cele la fel pe un singur rand,
// in ordinea latimii. Desenul e cel de pe eticheta (production.edgePicture), iar lungimea fiecarei laturi e scrisa: la piesele
// aproape patrate desenul singur nu ajunge.

const PAGE = 150;
type Job = production.EdgeJob;
type Row = production.EdgeRow;
/* cantul e socotit la taiere? Cel subtire, la o masina care nu frezeaza muchia, nu e: piesa iese cu el mai mare */
const taken = (job: Job, { dto }: ProductionIndex): boolean => !!dto.construction?.bands.premillMm || edgeCut(job.band, dto.construction) !== 0;
// un cod sau o cota nu se rupe pe doua randuri
const whole = (text: ReactNode) => <span className="adm-pr-st-whole">{text}</span>;
const keyOf = (j: Pick<Job, 'band' | 'materialId' | 'materialName' | 'thickness'>): string => [j.band, j.materialId, j.materialName, j.thickness].join('|');

export function StationEdge(props: StationProps) {
  const { index, onOpenPart, visuals = NO_VISUALS } = props;
  const t = useTranslations('Quoting.production');
  const x = useProductionText();
  const page = useRef<HTMLDivElement>(null);
  const off = useWhyNot(props) !== null;
  const files = index.dto.rules.files;
  const jobs = useMemo(() => production.edgeJobs(index.dto.model, files, x.locale, index.dto.construction), [index, files, x.locale]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);
  // cantul ales poate disparea dupa o recalculare
  const job = jobs.find((j) => keyOf(j) === chosen) ?? jobs[0];
  const choose = (j: Job) => {
    setChosen(keyOf(j));
    setShown(PAGE);
  };
  const sum = (of: (j: Job) => number) => jobs.reduce((s, j) => s + of(j), 0);
  // o piesa cu ambele feluri de cant e in amandoua listele: aici se numara o data
  const pieces = index.dto.model.parts.reduce((s, p) => s + (Object.values(p.edges).some(Boolean) ? p.quantity : 0), 0);
  const metres = (m: number) => t('order.metres', { m: x.num(m) });
  const rest = job ? job.rows.length - shown : 0;
  return (
    <StationFrame
      {...props}
      ref={page}
      station="edge"
      facts={jobs.length ? [t('flow.pieces', { n: pieces }), t('flow.edges', { n: sum((j) => j.edges) }), t('flow.band', { m: x.num(sum((j) => j.metres), 0) })] : [t('edge.none')]}
      actions={jobs.length > 0 && <PrintButton main={pending(index) === null} disabled={off} />}
    >
      {job && (
        <div className="adm-pr-st-two" data-side="roll">
          <aside className="adm-pr-st-col adm-pr-st-sticky">
            <JobChoice jobs={jobs} current={job} visuals={visuals} onChoose={choose} />
            <section className="adm-pr-st-card adm-pr-st-facts" aria-label={t('edge.know')} data-testid="edge-facts">
              <p>{t(taken(job, index) ? 'edge.thick' : 'edge.thin', { band: x.num(bandOf(job)) })}</p>
              {!!index.dto.construction?.bands.premillMm && <p>{t('edge.premill', { mm: x.num(index.dto.construction.bands.premillMm) })}</p>}
              <p>{t(files.programSize === 'CUT' ? 'edge.cut' : 'edge.finished')}</p>
              <p>{t('edge.picture')}</p>
              <p>
                {t.rich('edge.shortest', { mm: x.mm(job.shortest.mm), code: job.shortest.partId, c: whole })}
                {job.narrowest.mm !== job.shortest.mm && <> {t.rich('edge.narrowest', { mm: x.mm(job.narrowest.mm), code: job.narrowest.partId, c: whole })}</>}
              </p>
            </section>
          </aside>
          <section className="adm-pr-st-card adm-pr-st-list" aria-labelledby="edge-job" data-testid="edge-list">
            <header className="adm-pr-st-cardhead">
              <h3 id="edge-job">
                {t('edge.band', { band: x.num(bandOf(job)) })} <span>{t('edge.for', { material: job.materialName })}</span>
              </h3>
              <p>{[metres(job.metres), t('flow.pieces', { n: job.pieces })].join(' · ')}</p>
            </header>
            <ul className="adm-pr-st-edges">
              {job.rows.slice(0, shown).map((r) => (
                <EdgeLine key={r.parts[0].id} row={r} job={job} index={index} color={decorOf(visuals, job.materialId)} onOpenPart={onOpenPart} />
              ))}
            </ul>
            {rest > 0 && (
              <Btn onClick={() => setShown((n) => n + PAGE)} data-testid="edge-more">
                {t('edge.more', { n: Math.min(PAGE, rest) })}
              </Btn>
            )}
          </section>
        </div>
      )}
      {jobs.length > 0 && !off && (
        <PrintPage shownIn={page} testId="edge-paper">
          {jobs.map((j) => (
            <EdgePaper key={keyOf(j)} job={j} index={index} />
          ))}
        </PrintPage>
      )}
    </StationFrame>
  );
}

/** ce rola e in masina: o alegere, ca un singur fel de piese sa fie pe ecran */
function JobChoice({ jobs, current, visuals, onChoose }: { jobs: readonly Job[]; current: Job; visuals: SceneVisuals; onChoose: (j: Job) => void }) {
  const t = useTranslations('Quoting.production');
  const x = useProductionText();
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (i + step + jobs.length) % jobs.length;
    onChoose(jobs[next]);
    (e.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus();
  };
  return (
    <div role="radiogroup" aria-label={t('edge.choose')} className="adm-pr-st-jobs" data-testid="edge-jobs">
      {jobs.map((j, i) => (
        <button key={keyOf(j)} type="button" role="radio" aria-checked={j === current} tabIndex={j === current ? 0 : -1} onClick={() => onChoose(j)} onKeyDown={(e) => onKeyDown(e, i)}>
          <Roll band={j.band} color={decorOf(visuals, j.materialId)} />
          <span>
            <b>{t('edge.band', { band: x.num(bandOf(j)) })}</b>
            <span>{t('edge.for', { material: j.materialName })}</span>
            <small>{[t('order.metres', { m: x.num(j.metres) }), t('flow.pieces', { n: j.pieces })].join(' · ')}</small>
          </span>
        </button>
      ))}
    </div>
  );
}

const nameOf = (x: ReturnType<typeof useProductionText>, r: Pick<Row, 'name' | 'kind'>): string => x.partName({ name: r.name, kind: r.kind });
/* cota de la taiere, ca omul sa recunoasca piesa venita de la circular; la o piesa care nu se taie inca ar fi citita ca o comanda */
const comes = (index: ProductionIndex, r: Row): boolean => (r.cutLength !== r.length || r.cutWidth !== r.width) && r.parts.some((p) => !index.cutMark(p.id));

function EdgeLine({ row: r, job, index, color, onOpenPart }: { row: Row; job: Job; index: ProductionIndex; color: string; onOpenPart: StationProps['onOpenPart'] }) {
  const t = useTranslations('Quoting.production');
  const x = useProductionText();
  const other = r.others.length > 0 ? r.others[0].band : null;
  const marks = r.parts.map((p) => index.cutMark(p.id));
  const mark = marks.includes('ERROR') ? 'ERROR' : marks.includes('WARN') ? 'WARN' : null;
  return (
    <li data-testid="edge-row">
      <EdgeBoard picture={r.picture} band={job.band} color={color} label={r.sides.map((s) => sideText(x, s)).join(', ')} />
      <div className="adm-pr-st-edgename">
        <b>{nameOf(x, r)}</b>
        <CodeChips index={index} parts={r.parts} onOpenPart={onOpenPart} />
        {mark && <small data-mark={mark}>{t(mark === 'ERROR' ? 'part.stop' : 'part.otherwise')}</small>}
      </div>
      <p className="adm-pr-st-edgesize">
        <b>{x.size(r.length, r.width)}</b>
        {comes(index, r) && <small>{t('edge.comes', { size: x.size(r.cutLength, r.cutWidth) })}</small>}
      </p>
      <div className="adm-pr-st-sides">
        {r.sides.length === 4 && <span>{t('edge.around')}</span>}
        <ul>
          {(r.sides.length === 4 ? r.sides.filter((s) => s.at === 'BOTTOM' || s.at === 'LEFT') : r.sides).map((s) => (
            <li key={s.at}>
              <b>{r.sides.length === 4 ? `2 × ${x.mm(s.mm)}` : x.mm(s.mm)}</b>
              {r.sides.length < 4 && s.word && <span>{s.word}</span>}
            </li>
          ))}
        </ul>
        {other && <small>{t('edge.also', { band: x.num(Number(other)), list: r.others.map((s) => sideText(x, s)).join(', ') })}</small>}
      </div>
      <p className="adm-pr-st-edgecount">{t('part.pieces', { n: r.quantity })}</p>
    </li>
  );
}
// cota si latura ei nu se rup pe doua randuri
const sideText = (x: ReturnType<typeof useProductionText>, s: production.EdgeSide): string => (s.word ? `${x.mm(s.mm)}\u00a0(${s.word})` : x.mm(s.mm));

/* ------------------------------ placa cu cantul ei, ca pe eticheta ------------------------------ */
const BOX = 152;
const TALL = 72;
/** proportia e cea adevarata, stransa intre 0,3 si 0,9 (altfel o fasie ar fi o linie); cantul listei e gros, celalalt punctat.
 * Desenul se taie la cat are de aratat: o fasie nu cere randul inalt al unei placi patrate. */
export function EdgeBoard({ picture, band, color, label, paper = false }: { picture: production.EdgePicture; band: production.EdgeTotal['band']; color: string; label: string; paper?: boolean }) {
  const { lx, ly, bands, words } = picture;
  const ratio = Math.min(0.9, Math.max(0.3, Math.min(lx, ly) / Math.max(lx, ly)));
  const flat = lx >= ly;
  const k = Math.min(1, flat ? TALL / (104 * ratio) : 1);
  const W = flat ? 104 * k : TALL * ratio;
  const H = flat ? 104 * ratio * k : TALL;
  const x0 = (BOX - W) / 2;
  const letters = paper ? 15 : 12;
  const shown = (at: production.TableEdge): string => (bands[at] === band ? (words[at] ?? '') : '');
  // cuvintele de pe laturile scurte stau in picioare: pot fi mai lungi decat placa
  const upright = Math.max(shown('LEFT').length, shown('RIGHT').length) * letters * 0.76;
  const above = Math.max(shown('TOP') ? letters + 7 : 5, (upright - H) / 2 + 2);
  const below = Math.max(shown('BOTTOM') ? letters + 9 : 5, (upright - H) / 2 + 2);
  const ink = paper ? 'black' : 'var(--adm-action)';
  const line = (at: production.TableEdge, x1: number, y1: number, x2: number, y2: number) => {
    const own = bands[at];
    if (!own) return null;
    const thick = own === band ? (band === '2' ? 6 : 4) : 1.6;
    return <line key={at} x1={x1} y1={y1} x2={x2} y2={y2} stroke={ink} strokeWidth={thick} strokeDasharray={own === band ? undefined : '4 3'} />;
  };
  const word = (at: production.TableEdge, x: number, y: number, turn = false) =>
    shown(at) && (
      <text x={x} y={y} textAnchor="middle" fontSize={letters} fontWeight="600" fill={paper ? 'black' : 'var(--adm-ink)'} transform={turn ? `rotate(-90 ${x} ${y})` : undefined}>
        {shown(at)}
      </text>
    );
  return (
    <span className="adm-pr-st-edgepic">
      <svg viewBox={`0 ${-above} ${BOX} ${above + H + below}`} role="img" aria-label={label || undefined} aria-hidden={!label || undefined} focusable="false">
        <rect x={x0} y={0} width={W} height={H} fill={paper ? 'white' : color} stroke={paper ? 'black' : 'color-mix(in srgb, var(--adm-deep) 50%, transparent)'} strokeWidth="1" />
        {line('BOTTOM', x0 - 1, H, x0 + W + 1, H)}
        {line('TOP', x0 - 1, 0, x0 + W + 1, 0)}
        {line('LEFT', x0, -1, x0, H + 1)}
        {line('RIGHT', x0 + W, -1, x0 + W, H + 1)}
        {word('BOTTOM', BOX / 2, H + letters + 3)}
        {word('TOP', BOX / 2, -7)}
        {word('LEFT', x0 - 7, H / 2, true)}
        {word('RIGHT', x0 + W + letters + 3, H / 2, true)}
      </svg>
    </span>
  );
}

/* ------------------------------ hartia: cate o pagina noua pe fiecare cant ------------------------------ */
function EdgePaper({ job, index }: { job: Job; index: ProductionIndex }) {
  const t = useTranslations('Quoting.production');
  const x = useProductionText();
  const files = index.dto.rules.files;
  return (
    <PrintSheet
      index={index}
      station={t('flow.station.edge')}
      heading={`${t('edge.band', { band: x.num(bandOf(job)) })} ${t('edge.for', { material: job.materialName })}`}
      facts={[t('order.metres', { m: x.num(job.metres) }), t('flow.edges', { n: job.edges }), t('flow.pieces', { n: job.pieces }), t(files.programSize === 'CUT' ? 'edge.cut' : 'edge.finished')]}
      columns={[
        { label: '✓', width: 6, align: 'center' },
        { label: t('parts.name'), width: 31 },
        { label: t('edge.drawing'), width: 16, align: 'center' },
        { label: t('edge.size'), width: 21 },
        { label: t('edge.sides'), width: 18 },
        { label: t('parts.pieces'), width: 8, align: 'right' },
      ]}
    >
      <tbody>
        {job.rows.map((r) => (
          <tr key={r.parts[0].id}>
            <td data-align="center">
              <PrintTick />
            </td>
            <td>
              <b>{nameOf(x, r)}</b>
              <PrintCodes parts={r.parts} marks={index} />
            </td>
            <td data-align="center">
              <EdgeBoard picture={r.picture} band={job.band} color="white" label="" paper />
            </td>
            <td>
              <b>{whole(x.size(r.length, r.width))}</b>
              {comes(index, r) && <small>{whole(t('edge.comes', { size: x.size(r.cutLength, r.cutWidth) }))}</small>}
            </td>
            <td>
              {r.sides.length === 4 ? (
                <>
                  {t('edge.around')}
                  <small>
                    {r.sides
                      .filter((s) => s.at === 'BOTTOM' || s.at === 'LEFT')
                      .map((s) => `2 × ${x.mm(s.mm)}`)
                      .join(', ')}
                  </small>
                </>
              ) : (
                r.sides.map((s) => <div key={s.at}>{sideText(x, s)}</div>)
              )}
              {r.others.length > 0 && <small>{t('edge.also', { band: x.num(bandOf(r.others[0])), list: r.others.map((s) => sideText(x, s)).join(', ') })}</small>}
            </td>
            <td data-align="right">
              <b>{r.quantity}</b>
            </td>
          </tr>
        ))}
      </tbody>
    </PrintSheet>
  );
}
