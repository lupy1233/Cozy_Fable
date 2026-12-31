'use client';

import { production } from '@marketplace/pricing';
import { Box, CircleX, Scissors, TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from '@/i18n/routing';
import { boardsOf, findOnBoards } from '@/lib/quoting/cut-cards';
import { boardNo, type CutMark, type Part, type ProductionIndex } from '@/lib/quoting/production-model';
import { Btn, CheckField, Empty, SelectInput } from '../../../admin/_ui';
import { useProductionText, useWidth } from './bits';
import { drawCuts, dropSmallTexts, markPieces, withoutName } from './cut-marks';
import { CutPlayer, useBands } from './cut-player';
import { ViewSwitch, useMm, usePlace, useWide } from './player-parts';

// docs/23 — fila „Debitare”, in doua feluri. „Tot planul”: pe fiecare material, cate placi si cum se taie; placile la fel sunt
// desenate o data („× 3”), iar apasarea unei piese (pe desen sau in lista de sub placa) ii arata datele. „Pe rând”
// (cut-player.tsx): cate o taietura, ca la fierastrau. Piesele care nu se taie asa cum sunt desenate (o eroare, alta cota)
// sunt hasurate, numarate deasupra planului, iar motivul sta pe fisa piesei.

// desenele puse din prima pentru un material; restul la cerere
const PAGE = 12;
const LETTERS = 11 / 13.7;

type View = 'plan' | 'step';
type MaterialPlan = production.CutMaterialPlan;
type Sheet = production.CutSheet;
/** bucatile hasurate de pe placile unui material (o placa taiata de trei ori la fel = de trei ori piesele ei) */
const markedPieces = (index: ProductionIndex, m: MaterialPlan): number => m.sheets.reduce((s, sheet) => s + sheet.repeat * sheet.pieces.filter((p) => index.cutMark(p.partId)).length, 0);

export interface CuttingTabProps {
  index: ProductionIndex;
  stale: boolean;
  part: Part | null;
  onPart: (id: string | null) => void;
  onShow3d: (partId: string) => void;
  onOpenFiles: () => void;
  onOpenChecks: () => void;
  canEditRules: boolean;
  narrow: boolean;
}

export function CuttingTab({ index, stale, part, onPart, onShow3d, onOpenFiles, onOpenChecks, canEditRules, narrow }: CuttingTabProps) {
  const t = useTranslations('Quoting.production.cutting');
  const tAll = useTranslations('Quoting.production');
  const x = useProductionText();
  const mm = useMm();
  const { model, plan } = index.dto;
  const [root, size] = useWide<HTMLDivElement>();
  const [materialId, setMaterialId] = useState('');
  const [showCuts, setShowCuts] = useState(false);
  // cate placi se vad; alt material = iar primele
  const [more, setMore] = useState({ of: '', n: PAGE });
  const place = usePlace('cut', index.dto.fingerprint);
  // vederea aleasa prin apasare (sau din alta parte a paginii) pune focusul pe „Înainte”; cu sagetile, focusul ramane pe alegere
  const [byClick, setByClick] = useState(false);
  useEffect(() => {
    if (place.outside) setByClick(true);
  }, [place.outside]);
  const names = useMemo(() => new Map(model.materials.map((m) => [m.id, m])), [model]);
  const materials = plan.materials;
  // piesa aleasa in alta fila deschide materialul ei; altfel materialul ales, altfel primul
  const wanted = part && !materials.some((m) => m.materialId === materialId) ? part.materialId : materialId;
  const selected = materials.find((m) => m.materialId === wanted) ?? materials[0] ?? null;
  const limit = more.of === selected?.materialId ? more.n : PAGE;
  // materialele care nu se taie din placa: se cer gata taiate, la cotele finite
  const readyMade = useMemo(() => model.parts.filter((p) => p.materialId !== null && names.get(p.materialId)?.sheet === null), [model, names]);
  const marked = useMemo(() => new Map(plan.materials.map((m) => [m.materialId, markedPieces(index, m)])), [index, plan]);
  const canStep = useMemo(() => materials.some((m) => m.sheets.some((s) => s.cuts.length > 0)), [materials]);
  const view: View = place.open && canStep ? 'step' : 'plan';
  // din „Pe rând” inapoi in plan: la placa la care era omul
  const seen = useRef<number | null>(null);
  useEffect(() => {
    if (view !== 'plan' || seen.current === null) return;
    root.current?.querySelector(`[data-sheet="${seen.current}"]`)?.scrollIntoView?.({ block: 'start' });
    seen.current = null;
  }, [view, root]);

  if (!materials.length) {
    return (
      <div ref={root} className="adm-pr-pl-fill adm-pr-pl-scroll adm-pr-pl-noplan">
        <Empty title={t('none')}>
          <p>{t('noneHint')}</p>
          <Btn onClick={onOpenFiles}>{tAll('tabs.files')}</Btn>
        </Empty>
        {readyMade.length > 0 && <ReadyMade index={index} parts={readyMade} />}
      </div>
    );
  }

  const nameOf = (id: string) => names.get(id)?.name ?? id;
  const openBoard = (material: string, sheet: number, n = 0) => {
    setByClick(true);
    place.go({ material, sheet, n });
  };
  const setView = (to: View, click: boolean) => {
    setByClick(click);
    if (to === 'step') {
      // placa piesei alese, altfel prima placa a materialului deschis; mereu de la inceputul ei
      const sheet = selected?.sheets.find((s) => part && s.pieces.some((p) => p.partId === part.id)) ?? selected?.sheets[0];
      return place.go({ ...(selected && sheet ? { material: selected.materialId, sheet: sheet.index } : {}), n: 0 });
    }
    const last = place.at;
    if (last?.material && last.sheet !== undefined) {
      setMaterialId(last.material);
      setMore({ of: last.material, n: Math.max(PAGE, last.sheet) });
      seen.current = last.sheet;
    }
    place.close();
  };
  const viewSwitch = canStep && (
    <ViewSwitch<View>
      label={tAll('cut.view.label')}
      value={view}
      options={[
        { value: 'plan', label: tAll('cut.view.plan') },
        { value: 'step', label: tAll('cut.view.step') },
      ]}
      onChange={setView}
      testId="cutting-view"
    />
  );
  if (view === 'step') {
    return (
      <div ref={root} className="adm-pr-pl-fill" data-testid="production-cutting" data-view="step">
        <CutPlayer index={index} stale={stale} place={place.at} onPlace={place.go} onWhole={() => setView('plan', true)} lead={viewSwitch} focusNext={byClick} />
      </div>
    );
  }

  const stats = (m: MaterialPlan) => [
    t('boards', { n: m.sheetCount }),
    t('usage', { pct: x.percent(m.usage) }),
    t('cutLength', { m: x.num(m.cutLengthM) }),
    t('offcuts', { n: m.sheets.reduce((s, sheet) => s + sheet.offcuts.length * sheet.repeat, 0) }),
  ];
  const chosen = part && selected?.sheets.some((s) => s.pieces.some((p) => p.partId === part.id)) ? part : null;
  // de la o piesa la taietura care o scoate
  const showCut = (id: string) => {
    const boards = boardsOf(index);
    const hit = findOnBoards(index, boards, Math.max(0, boards.findIndex((b) => b.materialId === selected?.materialId)), id);
    if (hit) openBoard(boards[hit.board].materialId, boards[hit.board].sheet.index, hit.at);
  };
  const info = chosen && selected && <PieceInfo index={index} plan={selected} part={chosen} onShow3d={onShow3d} onCut={canStep ? showCut : undefined} />;
  // pe o tableta nu incap trei coloane: datele piesei stau sub placa ei, ca pe telefon
  const inline = narrow || size !== 'L';
  const markedHere = selected ? (marked.get(selected.materialId) ?? 0) : 0;
  const markedLine = markedHere > 0 && (
    <p className="adm-pr-pl-marked" data-testid="cutting-marked">
      <TriangleAlert aria-hidden />
      <span>
        {t.rich('marked', {
          n: markedHere,
          link: (text) => (
            <button type="button" onClick={onOpenChecks} className="adm-pr-pl-link">
              {text}
            </button>
          ),
        })}
      </span>
    </p>
  );
  const pick = (id: string) => {
    setMaterialId(id);
    onPart(null);
  };

  const side = (
    <div className="adm-pr-pl-side">
      {selected && selected.unplaced.length > 0 && (
        <section className="adm-pr-pl-nofit" role="alert" data-testid="cutting-unplaced">
          <h3>{t('unplaced')}</h3>
          <p>{t('unplacedHint')}</p>
          <ul>
            {selected.unplaced.map((u) => {
              const p = index.parts.get(u.partId);
              return (
                <li key={u.partId}>
                  <button type="button" className="adm-pr-pl-link" onClick={() => onShow3d(u.partId)}>
                    {u.partId}
                  </button>
                  {p ? ` ${x.partName(p)}, ${mm(p.cutLength)} × ${mm(p.cutWidth)} mm` : ''} × {u.count}
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <section aria-label={t('settings')} data-testid="cutting-settings">
        <h3>{t('settings')}</h3>
        <dl className="adm-pr-pl-pairs" data-short>
          <dt>{t('kerf')}</dt>
          <dd>{mm(plan.settings.kerfMm)} mm</dd>
          <dt>{t('margin')}</dt>
          <dd>{mm(plan.settings.marginMm)} mm</dd>
          <dt>{t('minOffcut')}</dt>
          <dd>{mm(plan.settings.minOffcutMm)} mm</dd>
        </dl>
        <p className="adm-pr-pl-quiet">
          {t('settingsWhere')}{' '}
          {canEditRules && (
            <Link href="/quoting/rules?tab=advanced" className="adm-pr-pl-link">
              {t('settingsLink')}
            </Link>
          )}
        </p>
      </section>
      {readyMade.length > 0 && <ReadyMade index={index} parts={readyMade} />}
    </div>
  );

  const sheets = selected && (
    <div className="adm-pr-pl-sheets" data-stale={stale || undefined} data-testid="cutting-sheets">
      {selected.sheets.slice(0, limit).map((s) => (
        <SheetView
          key={`${selected.materialId}-${s.index}`}
          index={index}
          plan={selected}
          sheet={s}
          selectedPart={chosen?.id ?? null}
          showCuts={showCuts}
          onPart={onPart}
          onStep={s.cuts.length > 0 ? () => openBoard(selected.materialId, s.index) : undefined}
          info={inline ? info : null}
          material={nameOf(selected.materialId)}
        />
      ))}
      {selected.sheets.length > limit && (
        <div className="adm-pr-pl-more">
          <Btn onClick={() => setMore({ of: selected.materialId, n: limit + PAGE })}>{t('more', { n: Math.min(PAGE, selected.sheets.length - limit) })}</Btn>
        </div>
      )}
      {!selected.sheets.length && <p className="adm-pr-pl-quiet">{t('noSheets')}</p>}
    </div>
  );
  const cutsField = <CheckField checked={showCuts} onChange={(e) => setShowCuts(e.target.checked)} label={t('cuts')} data-testid="cutting-show-cuts" />;
  const statsLine = selected && (
    <span className="adm-pr-pl-stats" data-testid="cutting-stats">
      {stats(selected).join(' · ')}
    </span>
  );
  const sizes = <p className="adm-pr-pl-quiet">{t(index.dto.construction ? 'ownSizes' : 'sizes')}</p>;

  if (narrow) {
    return (
      <div ref={root} className="adm-pr-pl-plan adm-pr-pl-scroll adm-pr-pl-narrow" data-testid="production-cutting" data-view="plan">
        {viewSwitch}
        <SelectInput value={selected?.materialId ?? ''} onChange={(e) => pick(e.target.value)} aria-label={t('materials')} data-testid="cutting-material">
          {materials.map((m) => (
            <option key={m.materialId} value={m.materialId}>
              {nameOf(m.materialId)}
            </option>
          ))}
        </SelectInput>
        {statsLine}
        {markedLine}
        {cutsField}
        {sheets}
        {sizes}
        {side}
      </div>
    );
  }
  return (
    <div ref={root} className="adm-pr-pl-plan" data-testid="production-cutting" data-view="plan" data-size={size}>
      <header className="adm-pr-pl-planhead">
        <h3 className="adm-pr-pl-title">
          <b>{selected ? nameOf(selected.materialId) : ''}</b>
          {statsLine}
        </h3>
        {cutsField}
        {viewSwitch}
      </header>
      <div className="adm-pr-pl-cols">
        <div>
          <div role="radiogroup" aria-label={t('materials')} className="adm-pr-pl-mats">
            {materials.map((m, i) => {
              const on = m.materialId === selected?.materialId;
              return (
                <button
                  key={m.materialId}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  tabIndex={on ? 0 : -1}
                  onClick={() => pick(m.materialId)}
                  onKeyDown={(e) => {
                    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
                    if (!step) return;
                    e.preventDefault();
                    const to = (i + step + materials.length) % materials.length;
                    pick(materials[to].materialId);
                    e.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role="radio"]')[to]?.focus();
                  }}
                  data-testid="cutting-material"
                  className="adm-pr-pl-mat"
                >
                  <span className="adm-pr-pl-matname">
                    <b title={nameOf(m.materialId)}>{nameOf(m.materialId)}</b>
                    <span title={t('usageHint')}>{x.percent(m.usage)}</span>
                  </span>
                  <span className="adm-pr-pl-meter" aria-hidden>
                    <i style={{ transform: `scaleX(${Math.min(1, Math.max(0, m.usage))})` }} />
                  </span>
                  <span className="adm-pr-pl-soft">
                    {t('boards', { n: m.sheetCount })} · {t('pieces', { n: m.pieceCount })}
                  </span>
                  {m.unplaced.length > 0 && <span className="adm-pr-pl-badtext">{t('unplaced')}</span>}
                  {!!marked.get(m.materialId) && (
                    <span className="adm-pr-pl-tocheck" data-testid="cutting-material-marked">
                      <TriangleAlert aria-hidden />
                      {t('toCheck', { n: marked.get(m.materialId) ?? 0 })}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          {side}
        </div>
        {/* alt material = alt plan: de la inceputul lui, nu de unde ramasese derulat cel dinainte */}
        <div key={selected?.materialId} data-testid="cutting-plan">
          {markedLine}
          {sheets}
          {sizes}
        </div>
        {!inline && <div data-testid="cutting-piece">{info ?? <p className="adm-pr-pl-quiet">{t('choose')}</p>}</div>}
      </div>
    </div>
  );
}

/* ------------------------------ o placa ------------------------------ */
function SheetView({ index, plan, sheet, selectedPart, showCuts, onPart, onStep, info, material }: { index: ProductionIndex; plan: MaterialPlan; sheet: Sheet; selectedPart: string | null; showCuts: boolean; onPart: (id: string | null) => void; onStep?: () => void; info: ReactNode; material: string }) {
  const t = useTranslations('Quoting.production.cutting');
  const tCut = useTranslations('Quoting.production.cut');
  const x = useProductionText();
  const mm = useMm();
  // latimea figurii, nu a desenului: desenul are o latime maxima si nu s-ar mai face niciodata mai mare
  const [box, width] = useWidth<HTMLElement>(720);
  const [open, setOpen] = useState(false);
  // hasurile sunt chemate dupa id, iar id-ul e al intregii pagini
  const markKey = `cut${useId().replace(/\W/g, '')}`;
  const own = selectedPart && sheet.pieces.some((p) => p.partId === selectedPart) ? selectedPart : null;
  // numarul de pe etichete, nu a cata asezare e: placile taiate la fel se numara si ele („Plăcile 4–5”)
  const which = { n: boardNo(plan, sheet), many: sheet.repeat };
  // placa intreaga incape pe ecran: latimea se opreste cand inaltimea ar trece de ce ramane sub bara si titlu
  const shown = Math.min(width, Math.round((window.innerHeight * 0.58 * sheet.length) / sheet.width));
  const svg = useMemo(() => {
    const names = x.locale === 'ro' ? {} : { partNames: (id: string, name: string) => { const p = index.parts.get(id); return p ? x.partName(p) : name; } };
    // motorul scrie cu litere de 11 px la latimea ceruta: o cerem mai mica, ca pe ecran codul sa aiba peste 13 px, iar cota 12
    const drawn = withoutName(production.cutSheetSvg(index.dto.model, plan, sheet, { widthPx: shown * LETTERS, theme: 'screen', highlightPartId: own, locale: x.locale, ...names }));
    // un pixel de ecran in mm de placa, socotit ca in desen (marginile lui iau vreo 6 % din latime)
    const px = (sheet.length * 1.06) / Math.max(200, shown);
    const marked = markPieces(dropSmallTexts(drawn, px), index.cutMark, px, markKey);
    return showCuts ? drawCuts(marked, sheet, px) : marked;
  }, [index, plan, sheet, shown, own, showCuts, x, markKey]);
  // aceeasi piesa de mai multe ori pe placa = un singur buton in lista
  const counted = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of sheet.pieces) m.set(p.partId, (m.get(p.partId) ?? 0) + 1);
    return [...m.entries()];
  }, [sheet]);
  return (
    <figure ref={box} className="adm-pr-pl-figure" data-testid="cutting-sheet" data-sheet={sheet.index}>
      <figcaption>
        <span>
          <b>
            {t('sheet', which)}
            {sheet.repeat > 1 && <em> {t('repeat', { n: sheet.repeat })}</em>}
          </b>
          <span className="adm-pr-pl-soft">
            {t('sheetSize', { l: mm(sheet.length), w: mm(sheet.width) })} · {t('usage', { pct: x.percent(sheet.usage) })} · {t('pieces', { n: sheet.pieces.length })}
            {sheet.offcuts.length > 0 && ` · ${t('offcuts', { n: sheet.offcuts.length })}`}
          </span>
        </span>
        {onStep && (
          <button type="button" className="adm-pr-pl-textbtn" onClick={onStep} aria-label={`${tCut('open')}: ${tCut('boardOpen', { ...which, material })}`} data-testid="cutting-open-steps">
            <Scissors aria-hidden />
            {tCut('open')}
          </button>
        )}
      </figcaption>
      <div
        className="adm-pr-pl-drawing"
        style={{ maxWidth: shown }}
        role="group"
        aria-label={t('sheetLabel', { ...which, material, pieces: sheet.pieces.length })}
        onClick={(e) => {
          const id = (e.target as Element).closest<SVGElement>('[data-part]')?.dataset.part ?? null;
          onPart(id && id === selectedPart ? null : id);
        }}
        // SVG-ul vine din pachetul nostru, care curata textele
        dangerouslySetInnerHTML={{ __html: svg }}
      />
      {own && info && <div className="adm-pr-pl-under">{info}</div>}
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="adm-pr-pl-textbtn" data-testid="cutting-pieces-toggle">
        {t('pieceList', { n: sheet.pieces.length })}
        {counted.length !== sheet.pieces.length && `, ${t('codes', { n: counted.length })}`}
      </button>
      {open && (
        <ul className="adm-pr-pl-codes" data-testid="cutting-pieces">
          {counted.map(([id, n]) => {
            const p = index.parts.get(id);
            const mark = index.cutMark(id);
            return (
              <li key={id}>
                <button
                  type="button"
                  aria-pressed={id === selectedPart}
                  onClick={() => onPart(id === selectedPart ? null : id)}
                  title={[p ? x.partName(p) : id, mark ? t(`mark${mark}`) : p && `${mm(p.cutLength)} × ${mm(p.cutWidth)} mm`].filter(Boolean).join(', ')}
                  className="adm-pr-pl-codebtn"
                >
                  {mark && <MarkIcon mark={mark} />}
                  {id}
                  {n > 1 && <small>×{n}</small>}
                  {mark && <span className="sr-only">, {t(`mark${mark}`)}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </figure>
  );
}

function MarkIcon({ mark }: { mark: CutMark }) {
  const Icon = mark === 'ERROR' ? CircleX : TriangleAlert;
  return <Icon className={mark === 'ERROR' ? 'adm-pr-pl-badsign' : 'adm-pr-pl-warnsign'} aria-hidden />;
}

/* ------------------------------ piesa aleasa ------------------------------ */
function PieceInfo({ index, plan, part, onShow3d, onCut }: { index: ProductionIndex; plan: MaterialPlan; part: Part; onShow3d: (partId: string) => void; onCut?: (partId: string) => void }) {
  const t = useTranslations('Quoting.production');
  const x = useProductionText();
  const mm = useMm();
  const bands = useBands(index)(part);
  const why = index.cutIssues(part.id);
  const at = plan.sheets.filter((s) => s.pieces.some((p) => p.partId === part.id));
  const rotated = at.some((s) => s.pieces.some((p) => p.partId === part.id && p.rotated));
  const partSide = x.partSide(part);
  return (
    <section className="adm-pr-pl-info" aria-label={t('cutting.selected', { code: part.id })} data-testid="cutting-piece-info" data-part={part.id}>
      <h3>
        <b>{part.id}</b> {x.partName(part)}
        {partSide && <span>, {partSide}</span>}
      </h3>
      {why.length > 0 && (
        <ul className="adm-pr-pl-issues" data-testid="cutting-piece-why">
          {why.map((i, k) => (
            <li key={k} data-severity={i.severity} data-code={i.code}>
              <MarkIcon mark={i.severity === 'ERROR' ? 'ERROR' : 'WARN'} />
              <span>{x.issue(i, index)}</span>
            </li>
          ))}
        </ul>
      )}
      <dl className="adm-pr-pl-pairs">
        {/* la o piesa oprita sau cu alta cota decat in plan, cota de taiere ar fi citita ca o comanda */}
        {!index.cutMark(part.id) && (
          <>
            <dt>{t('parts.cut')}</dt>
            <dd>
              {mm(part.cutLength)} × {mm(part.cutWidth)} mm
            </dd>
          </>
        )}
        <dt>{t('parts.finished')}</dt>
        <dd>
          {mm(part.length)} × {mm(part.width)} mm
        </dd>
        <dt>{t('parts.pieces')}</dt>
        <dd>{part.quantity}</dd>
        <dt>{t('parts.edges')}</dt>
        <dd>{bands.length ? bands.map((b) => <span key={b}>{b}</span>) : t('parts.noEdges')}</dd>
      </dl>
      <p className="adm-pr-pl-quiet">
        {t('cutting.onSheets', { list: at.map((s) => boardNo(plan, s)).join(', ') })}
        {rotated ? ` · ${t('cutting.rotated')}` : ''}
      </p>
      <div className="adm-pr-pl-actions">
        {onCut && (
          <Btn onClick={() => onCut(part.id)} className="adm-pr-pl-small" data-testid="cutting-show-cut">
            <Scissors aria-hidden />
            {t('cut.show')}
          </Btn>
        )}
        <Btn onClick={() => onShow3d(part.id)} className="adm-pr-pl-small" data-testid="cutting-show3d">
          <Box aria-hidden />
          {t('drawing.show3d')}
        </Btn>
      </div>
    </section>
  );
}

// se cer la cotele scrise aici, deci si aici se spune care nu sunt bune asa
function ReadyMade({ index, parts }: { index: ProductionIndex; parts: Part[] }) {
  const t = useTranslations('Quoting.production.cutting');
  const mm = useMm();
  const byMaterial = new Map<string, Part[]>();
  for (const p of parts) byMaterial.set(p.materialName, [...(byMaterial.get(p.materialName) ?? []), p]);
  return (
    <section aria-label={t('notFromSheet')} data-testid="cutting-ready-made">
      <h3>{t('notFromSheet')}</h3>
      <p className="adm-pr-pl-quiet">{t('notFromSheetHint')}</p>
      {[...byMaterial.entries()].map(([name, list]) => (
        <div key={name} className="adm-pr-pl-readylist">
          <p title={name}>{name}</p>
          <ul>
            {list.map((p) => {
              const mark = index.cutMark(p.id);
              return (
                <li key={p.id}>
                  <span className="adm-pr-pl-readyrow">
                    <span>{p.id}</span>
                    <span>
                      {mm(p.length)} × {mm(p.width)} × {p.quantity}
                    </span>
                  </span>
                  {mark && (
                    <span className="adm-pr-pl-tocheck" data-testid="cutting-ready-mark">
                      <MarkIcon mark={mark} />
                      {t(`mark${mark}`)}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}
