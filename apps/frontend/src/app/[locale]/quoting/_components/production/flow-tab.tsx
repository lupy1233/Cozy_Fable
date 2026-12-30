'use client';

import type { SceneVisuals } from '@marketplace/pricing';
import { ChevronRight, CircleCheck, CircleX, Hand, TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { currentStation, decisionsOf, flowFacts, stationsOf, type Decision, type Station } from '@/lib/quoting/production-flow';
import type { ProductionIndex } from '@/lib/quoting/production-model';
import type { ProductionPlace, ProductionStation } from '@/stores/quoting-workspace-store';
import { Badge, Btn } from '../../../admin/_ui';
import { useProductionText } from './bits';
import { CalcFacts, FreezeButton, type CalcSource, type Freeze } from './calc-sheet';
import { decorOf, IsoPicture, StationPicture } from './flow-pictures';
import { StationDeliver } from './station-deliver';
import { StationEdge } from './station-edge';
import { StationOrder } from './station-order';
import type { StationProps } from './station-props';

// docs/23 — fila „Flux”: ordinea lucrului, de la verificare la livrare. Intai se hotaraste, apoi se ingheata versiunea, apoi
// se taie. Pagina are un singur buton principal, cel al statiei curente; celelalte statii se deschid oricand (sfat, nu lacat).
// Nimic nu se bifeaza si nu se salveaza: starea iese din calcul.

export type PageSize = 'S' | 'M' | 'L';
/** statiile care se deschid aici, cu sageata de intoarcere; celelalte patru sunt chiar filele paginii */
export const OWN_PAGES = { order: StationOrder, edge: StationEdge, deliver: StationDeliver } as const;
const hasPage = (id: ProductionStation | undefined): id is keyof typeof OWN_PAGES => !!id && id in OWN_PAGES;
const THUMBS = 20;
const STRIP_MAX = 48;

/** „C16”, „C4, C10”; peste patru corpuri, cate mai sunt */
export const shortList = (codes: readonly string[], max = 4): string => (codes.length > max ? `${codes.slice(0, max).join(', ')} +${codes.length - max}` : codes.join(', '));

export function FlowTab({
  index, active, stale, size, visuals, calc, freeze, place, solved, page, onStation, onBack, onCabinet,
}: {
  index: ProductionIndex;
  /** fila e cea de pe ecran: nota despre panoul de test e in pagina o singura data */
  active: boolean;
  stale: boolean;
  size: PageSize;
  visuals: SceneVisuals;
  calc: CalcSource;
  freeze: Freeze;
  place: ProductionPlace;
  /** ce s-a rezolvat de la calculul dinainte */
  solved: string | null;
  /** ce primesc paginile statiilor */
  page: Omit<StationProps, 'index' | 'onBack'>;
  onStation: (id: ProductionStation) => void;
  onBack: () => void;
  onCabinet: (cabinetId: string) => void;
}) {
  const t = useTranslations('Quoting.production');
  const stations = stationsOf(index);
  const now = currentStation(index, place.last);
  const open = decisionsOf(index).list.length > 0;
  const list = useRef<HTMLDivElement>(null);
  const opened = useRef<HTMLElement>(null);
  // randul apasat se ascunde cand se deschide pagina statiei: focusul merge in ea; inapoi, revine pe randul ei
  const wasIn = useRef(place.station);
  useEffect(() => {
    const from = wasIn.current;
    wasIn.current = place.station;
    if (from === place.station) return;
    if (!place.station) list.current?.querySelector<HTMLElement>(`[data-testid="flow-station-${from}"]`)?.focus();
    else if (!opened.current?.contains(document.activeElement)) opened.current?.focus({ preventScroll: true });
  }, [place.station]);

  const Page = hasPage(place.station) ? OWN_PAGES[place.station] : null;
  const row = (s: Station) => (s.id === now ? <CurrentStation key={s.id} station={s} index={index} size={size} stale={stale} visuals={visuals} freeze={freeze} again={place.last?.station === s.id} onStation={onStation} /> : <StationRow key={s.id} station={s} index={index} size={size} visuals={visuals} onStation={onStation} />);
  // starea comuna a celorlalte („După verificare”, „Din ciornă”, „Gata de lucru”) se spune o singura data, deasupra lor
  const after = t(`flow.state.${open ? 'WAIT' : index.dto.source === 'DRAFT' ? 'DRAFT' : 'READY'}`);
  const calcCard = (
    <section className="adm-pr-fl-card" aria-label={t('calc.title')} data-testid="flow-calc">
      <h3>{t('calc.title')}</h3>
      <p className="adm-pr-fl-bigcode">{index.dto.fingerprint}</p>
      <CalcFacts index={index} numbers={size !== 'L'} />
      {/* cat e ceva de hotarat, inghetarea ramane la indemana, dar nu e butonul principal */}
      {calc.source === 'draft' && open && <FreezeButton freeze={freeze} disabled={stale} testId="calc-freeze" />}
    </section>
  );
  const testNote = active && (
    <p className="adm-pr-fl-testnote" data-testid="production-test-panel">
      {t('testPanel')}
    </p>
  );
  return (
    <>
      {Page && (
        <section ref={opened} tabIndex={-1} className="adm-pr-fl-stationpage" aria-label={t(`flow.station.${place.station!}`)} data-testid={`flow-page-${place.station}`}>
          <Page index={index} onBack={onBack} {...page} visuals={visuals} freeze={freeze} />
        </section>
      )}
      <div className="adm-pr-fl-page" hidden={!!Page} ref={list} data-testid="production-flow" data-stale={stale || undefined}>
        <div className="adm-pr-fl-grid">
          <section className="adm-pr-fl-main" aria-labelledby="production-flow-title">
            <header className="adm-pr-fl-lead">
              <h2 id="production-flow-title">{t('flow.title')}</h2>
              <p>{t('flow.hint')}</p>
            </header>
            {solved && (
              <p className="adm-pr-ck-solved">
                <CircleCheck size={18} className="adm-oktext" aria-hidden />
                {t('checks.solved', { list: solved })}
              </p>
            )}
            <ol className="adm-pr-fl-path">{row(stations[0])}</ol>
            <p className="adm-pr-fl-after">{after}</p>
            <ol className="adm-pr-fl-path" start={2}>
              {stations.slice(1).map(row)}
            </ol>
          </section>
          <aside className="adm-pr-fl-side">
            {size === 'L' && <Cabinets index={index} onCabinet={onCabinet} />}
            {size !== 'S' && calcCard}
            {testNote}
          </aside>
        </div>
      </div>
    </>
  );
}

/* ------------------------------ ce scrie pe o statie ------------------------------ */
function useStationText(index: ProductionIndex, size: PageSize) {
  const t = useTranslations('Quoting.production');
  const x = useProductionText();
  return useMemo(() => {
    const f = flowFacts(index);
    const boards = f.boards === null ? null : t('counts.boards', { n: f.boards });
    const metres = (m: number) => x.num(m, m < 10 ? 1 : 0);
    const facts: Record<ProductionStation, (string | null)[]> = {
      check: [t('flow.clear'), index.totals.warnings ? t('flow.remarks', { n: index.totals.warnings }) : null],
      // oferta le poate numara altfel: aici se spune de unde e numarul. Pe telefon incape doar el (metrii de cant sunt la cantuire)
      order: size === 'S' && boards ? [t('flow.fromPlan', { boards })] : [boards && t('flow.fromPlan', { boards }), f.edge.edges ? t('flow.band', { m: metres(f.edge.metres) }) : null, f.readyMade ? t('flow.readyMade', { n: f.readyMade }) : null],
      cut: [boards, f.pieces ? t('counts.pieces', { n: f.pieces }) : null, f.cutLengthM ? t('flow.metres', { m: metres(f.cutLengthM) }) : null],
      edge: f.edge.edges ? [t('flow.pieces', { n: f.edge.pieces }), t('flow.edges', { n: f.edge.edges }), t('flow.band', { m: metres(f.edge.metres) })] : [],
      drill: f.drill.programs ? [t('flow.programs', { n: f.drill.programs }), t('flow.pieces', { n: f.drill.pieces })] : [],
      assemble: [t('counts.cabinets', { n: f.cabinets })],
      deliver: [t('flow.rooms', { n: f.rooms }), f.wall ? t('flow.wall', { n: f.wall }) : null, f.tall ? t('flow.tall', { n: f.tall }) : null],
    };
    // ce se face manual sau altfel, spus langa numere
    const by: Partial<Record<ProductionStation, string>> = {
      ...(f.otherwise ? { cut: t('flow.otherwise', { n: f.otherwise }) } : {}),
      ...(f.drill.left ? { drill: t('flow.left', { n: f.drill.left }) } : {}),
      ...(f.byHand ? { assemble: t('flow.byHand', { n: f.byHand }) } : {}),
    };
    return {
      name: (id: ProductionStation) => t(`flow.station.${id}`),
      facts: (id: ProductionStation) => facts[id].filter((v): v is string => !!v),
      by: (id: ProductionStation) => by[id] ?? null,
      action: (id: ProductionStation) => (id === 'check' ? t('flow.look') : t(`flow.do.${id}`)),
    };
  }, [index, size, t, x]);
}

/* ------------------------------ o statie obisnuita: un rand, tot randul e butonul ------------------------------ */
function StationRow({ station: s, index, size, visuals, onStation }: { station: Station; index: ProductionIndex; size: PageSize; visuals: SceneVisuals; onStation: (id: ProductionStation) => void }) {
  const t = useTranslations('Quoting.production.flow');
  const text = useStationText(index, size);
  const facts = text.facts(s.id);
  const by = text.by(s.id);
  const state = s.id === 'check' ? '' : t(`state.${s.state}`);
  return (
    <li className="adm-pr-fl-st" data-state={s.state}>
      <button type="button" onClick={() => onStation(s.id)} data-testid={`flow-station-${s.id}`} data-state={s.state}>
        <span className="adm-pr-fl-no" aria-hidden>
          {s.no}
        </span>
        <span className="adm-pr-fl-pic" aria-hidden>
          <StationPicture station={s.id} index={index} visuals={visuals} />
        </span>
        <span className="adm-pr-fl-sttext">
          <b>{text.name(s.id)}</b>
          <span>{(size === 'S' ? facts.slice(0, 2) : facts).join(' · ')}</span>
        </span>
        {/* starea comuna se vede o data, deasupra; cititorul de ecran o aude la fiecare statie. Aici se vede doar ce iese din rand:
            o parte se face manual, nu e nevoie, nimic de hotarat. Fara bifa la „gata de lucru”: ar parea lucru terminat */}
        <span className={s.state === 'PART' || s.state === 'NONE' || s.id === 'check' ? 'adm-pr-fl-ststate' : 'sr-only'}>
          {s.state === 'PART' && <Hand size={15} aria-hidden />}
          {s.id === 'check' && <CircleCheck size={17} className="adm-oktext" aria-hidden />}
          <span>{s.state === 'PART' && size === 'L' && by ? by : state}</span>
        </span>
        <span className="adm-pr-fl-go">
          {size !== 'S' && <span>{text.action(s.id)}</span>}
          <ChevronRight size={18} aria-hidden />
        </span>
      </button>
    </li>
  );
}

/* ------------------------------ statia curenta: cardul cu singurul buton principal ------------------------------ */
function CurrentStation({ station: s, index, size, stale, visuals, freeze, again, onStation }: { station: Station; index: ProductionIndex; size: PageSize; stale: boolean; visuals: SceneVisuals; freeze: Freeze; again: boolean; onStation: (id: ProductionStation) => void }) {
  const t = useTranslations('Quoting.production');
  const text = useStationText(index, size);
  const decisions = decisionsOf(index);
  const facts = text.facts(s.id);
  const by = text.by(s.id);
  const total = index.totals.boards ?? 0;
  // stanga: ce e de stiut; dreapta: ce inseamna pentru lucru si butonul (pe telefon, una sub alta)
  let body: ReactNode;
  let why: ReactNode;
  let actions: ReactNode;
  if (s.state === 'DECIDE') {
    body = (
      <ul className="adm-pr-fl-todo">
        {decisions.list.map((d) => (
          <DecisionLine key={d.topic} decision={d} long={size !== 'S'} />
        ))}
      </ul>
    );
    why = (
      <>
        {decisions.boards > 0 && total > 0 && (
          <div className="adm-pr-fl-holds">
            <BoardStrip index={index} visuals={visuals} held={decisions.held} />
            <p>{t('flow.holds', { d: decisions.list.length, b: decisions.boards, t: total })}</p>
          </div>
        )}
        <p className="adm-pr-fl-quiet">{t('flow.why')}</p>
      </>
    );
    actions = (
      <Btn variant="primary" onClick={() => onStation('check')} data-testid="flow-main">
        {t('flow.do.decide')}
      </Btn>
    );
  } else if (s.id === 'check') {
    // nimic de hotarat: din ciorna se ingheata; in doar citire se poate lucra din ultima versiune
    const other = freeze.latest !== null && (
      <Btn variant={freeze.why && !freeze.pending ? 'primary' : 'plain'} onClick={freeze.toLatest} data-testid="flow-use-version">
        {t('files.print.useVersion', { n: freeze.latest })}
      </Btn>
    );
    body = (
      <p className="adm-pr-fl-clear">
        <CircleCheck size={18} className="adm-oktext" aria-hidden />
        {facts.join(' ')}
      </p>
    );
    why = (
      <>
        <p className="adm-pr-fl-quiet">{t('flow.draft')}</p>
        {freeze.why && <p className="adm-pr-fl-quiet">{freeze.why}</p>}
      </>
    );
    actions = (
      <>
        {freeze.why && other ? other : <FreezeButton freeze={freeze} variant="primary" disabled={stale} testId="flow-main" />}
        {!freeze.why && other}
        <Btn variant="link" onClick={() => onStation('check')}>
          {t('flow.look')}
        </Btn>
      </>
    );
  } else {
    body = (
      <>
        <p className="adm-pr-fl-nowfacts">{facts.join(' · ')}</p>
        {by && (
          <p className="adm-pr-fl-clear" data-tone="warn">
            <Hand size={17} aria-hidden />
            {by}
          </p>
        )}
      </>
    );
    why = index.dto.versionNo !== null && <p className="adm-pr-fl-quiet">{t(index.dto.rulesSource === 'VERSION' ? 'flow.frozen' : 'flow.frozenBoards', { n: index.dto.versionNo })}</p>;
    actions = (
      <Btn variant="primary" onClick={() => onStation(s.id)} data-testid="flow-main">
        {again ? t('flow.do.continue', { what: text.name(s.id) }) : text.action(s.id)}
      </Btn>
    );
  }
  return (
    <li className="adm-pr-fl-st adm-pr-fl-now" data-state={s.state} data-testid={`flow-station-${s.id}`} tabIndex={-1}>
      <span className="adm-pr-fl-no" aria-hidden>
        {s.no}
      </span>
      <span className="adm-pr-fl-pic" aria-hidden>
        <StationPicture station={s.id} index={index} visuals={visuals} />
      </span>
      <div className="adm-pr-fl-nowtext">
        <div className="adm-pr-fl-nowhead">
          <h3>{text.name(s.id)}</h3>
          {s.state === 'DECIDE' ? <Badge tone="orange">{t('flow.state.DECIDE', { n: decisions.list.length })}</Badge> : <Badge tone={s.state === 'PART' ? 'orange' : 'green'}>{t(`flow.state.${s.state}`)}</Badge>}
        </div>
        {body}
      </div>
      <div className="adm-pr-fl-nowdo">
        {why}
        <div className="adm-pr-fl-actions">{actions}</div>
      </div>
    </li>
  );
}

function DecisionLine({ decision: d, long }: { decision: Decision; long: boolean }) {
  const t = useTranslations('Quoting.production');
  const first = d.lines[0];
  const bad = first.severity === 'ERROR';
  const Icon = bad ? CircleX : TriangleAlert;
  return (
    <li>
      <Icon size={17} className={bad ? 'adm-pr-fl-bad' : 'adm-pr-fl-warn'} aria-hidden />
      <span>
        <b>{d.cabinets.length ? t('checks.topicAt', { topic: t(`checks.topic.${d.topic}`), list: shortList(d.cabinets.map((c) => c.no)) }) : t(`checks.topic.${d.topic}`)}</b>
        {long && t.has(`issueTitles.${first.code}`) && <span>{t(`issueTitles.${first.code}`)}</span>}
      </span>
    </li>
  );
}

/** placile din plan, una langa alta; cele care asteapta o hotarare sunt colorate. Textul de sub ele spune acelasi lucru */
export function BoardStrip({ index, visuals, held }: { index: ProductionIndex; visuals: SceneVisuals; held: ReadonlySet<string> }) {
  const boards = index.dto.plan.materials.flatMap((m, k) => m.sheets.flatMap((s) => Array.from({ length: s.repeat }, () => ({ k, color: decorOf(visuals, m.materialId), held: s.pieces.some((p) => held.has(p.partId)) }))));
  // la proiectele mari randul ar avea sute de placi: raportul spune destul
  if (boards.length > STRIP_MAX) {
    const n = boards.filter((b) => b.held).length;
    return (
      <span className="adm-pr-fl-ratio" aria-hidden>
        <span style={{ width: `${(100 * n) / boards.length}%` }} />
      </span>
    );
  }
  return (
    <span className="adm-pr-fl-strip" aria-hidden>
      {boards.map((b, i) => (
        <span key={i} data-held={b.held || undefined} data-first={(i > 0 && boards[i - 1].k !== b.k) || undefined} style={b.held ? undefined : { background: b.color }} />
      ))}
    </span>
  );
}

/* ------------------------------ corpurile proiectului ------------------------------ */
function Cabinets({ index, onCabinet }: { index: ProductionIndex; onCabinet: (id: string) => void }) {
  const t = useTranslations('Quoting.production');
  const x = useProductionText();
  const all = index.dto.model.cabinets.filter((c) => index.stateOf(c.id) !== 'BOUGHT');
  const shown = all.length > THUMBS ? all.slice(0, THUMBS - 1) : all;
  const rest = all.length - shown.length;
  const held = decisionsOf(index);
  return (
    <section className="adm-pr-fl-card" aria-label={t('flow.project')} data-testid="flow-cabinets">
      <h3>{t('flow.project')}</h3>
      <ul className="adm-pr-fl-thumbs">
        {shown.map((c) => {
          const waits = held.list.some((d) => d.cabinets.includes(c));
          return (
            <li key={c.id}>
              <button type="button" onClick={() => onCabinet(c.id)} title={`${c.no} ${x.cabinetName(c)}`} data-waits={waits || undefined}>
                <IsoPicture index={index} cabinetId={c.id} held={held.held} height={200} />
                <span>
                  {c.no}
                  <span className="sr-only"> {x.cabinetName(c)}</span>
                </span>
              </button>
            </li>
          );
        })}
        {rest > 0 && (
          <li>
            <button type="button" className="adm-pr-fl-more" onClick={() => onCabinet(all[shown.length].id)}>
              {t('flow.allCabinets', { n: rest })}
            </button>
          </li>
        )}
      </ul>
    </section>
  );
}
