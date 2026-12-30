'use client';

import { production } from '@marketplace/pricing';
import { ArrowLeft, Box, ChevronLeft, ChevronRight, CircleX, FlipHorizontal2, FlipVertical2, Keyboard } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useMediaQuery } from '@/components/ui/use-media-query';
import { drillSteps, drillStepsOf, holeLines, holeRuns, lyingOf, type DrillStep } from '@/lib/quoting/drill-steps';
import type { Part, ProductionIndex } from '@/lib/quoting/production-model';
import { findByCode } from '@/lib/quoting/production-find';
import type { ProductionStep } from '@/stores/quoting-workspace-store';
import { SelectInput } from '../../../admin/_ui';
import { useProductionText } from './bits';
import { DrillBoard } from './drill-board';
import { useSpokenPlaces, useTell, type Work } from './drill-tell';
import { MachineMode, askFullScreen } from './machine-mode';
import { DraftLine, KeysDialog, MeasuredFrom, PlayerBar, onPlayerKey, useMm, useNextFocus, useSwipe, useWhere, type PlayerMove } from './player-parts';

// docs/23 — gaurirea „Pe rând”: o placa odata. Intai cum se pune pe masa, apoi cate o grupa de gauri la fel (burghiul,
// adancimea, cotele), iar la piesele cu doua fete, intoarsa placii. Piesele vin in ordinea listei din fila; una cu erori nu
// are niciun pas, doar motivul. Pasul se tine minte cat pagina e deschisa.

const upper = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
/** pe tableta lista pieselor face loc desenului (players.css): piesa se alege din titlu */
const NO_LIST = '(min-width: 1024px) and (max-width: 1279.98px)';
/** peste atatea gauri pe un rand, cotele la distante egale se spun ca un sir */
const SPELL_OUT = 6;

/* ------------------------------ ce se spune in cuvinte la o grupa de gauri ------------------------------ */
/** grupa pasului, cu cuvintele ei: de la ce muchii se masoara si ce trebuie stiut. Vin din acelasi rand al programului ca
    desenul si ca fisa tiparita (production/work.ts); aici nu se masoara nimic */
export const workOf = (index: ProductionIndex, part: Part, step: DrillStep | undefined): Work | null =>
  step?.kind === 'HOLES' ? (production.programWork(part, step.program, index.dto.model, index.dto.rules).find((w) => w.mark === step.row.mark) ?? null) : null;

export interface DrillPlayerProps {
  index: ProductionIndex;
  /** piesele de gaurit, in ordinea listei */
  queue: readonly Part[];
  part: Part;
  stale: boolean;
  place: ProductionStep | null;
  onPlace: (place: { partId: string; n: number }) => void;
  onPart: (partId: string) => void;
  onSide: (side: 1 | 2) => void;
  onShow3d: (partId: string) => void;
  /** telefon: inapoi la lista pieselor */
  onList?: () => void;
  /** se deschide „Modul la mașină” */
  onMachine?: () => void;
  /** alegerea vederii, cand nu are alt loc */
  lead?: ReactNode;
  focusNext: boolean;
}

export function DrillPlayer({ index, queue, part, stale, place, onPlace, onPart, onSide, onShow3d, onList, onMachine, lead, focusNext }: DrillPlayerProps) {
  const t = useTranslations('Quoting.production');
  const x = useProductionText();
  const pick = useMediaQuery(NO_LIST);
  const [machine, setMachine] = useState(false);
  const [keys, setKeys] = useState(false);
  const nextRef = useNextFocus(focusNext, machine);
  const steps = useMemo(() => drillStepsOf(index, part.id), [index, part.id]);
  const same = place?.fingerprint === index.dto.fingerprint;
  // alt calcul: pasul vechi nu mai inseamna nimic, piesa se ia de la inceput
  const at = place && same && place.partId === part.id ? Math.min(place.n, Math.max(0, steps.length - 1)) : 0;
  const step = steps[at] as DrillStep | undefined;
  const i = queue.findIndex((p) => p.id === part.id);
  const before = i > 0 ? queue[i - 1] : null;
  const after = queue[i + 1] ?? null;

  const go = (n: number, to: Part = part) => {
    if (to.id !== part.id) onPart(to.id);
    const list = to.id === part.id ? steps : drillStepsOf(index, to.id);
    const k = Math.min(Math.max(0, n), Math.max(0, list.length - 1));
    onSide(list[k]?.side ?? 1);
    onPlace({ partId: to.id, n: k });
  };
  const last = at >= steps.length - 1;
  const next = () => (last ? after && go(0, after) : go(at + 1));
  const back = () => (at > 0 ? go(at - 1) : before && go(Infinity, before));
  const move = (m: PlayerMove) => {
    if (m === 'next') next();
    else if (m === 'back') back();
    else if (m === 'nextPlace') after && go(0, after);
    else if (m === 'prevPlace') before && go(0, before);
    else if (m === 'first') go(0);
    else if (m === 'last') go(Infinity);
    else if (m === 'machine') openMachine();
    else if (m === 'keys') setKeys(true);
  };
  const openMachine = () => {
    askFullScreen();
    setMachine(true);
    onMachine?.();
  };
  const onCode = (text: string): boolean => {
    const found = findByCode(index, text);
    const to = found?.kind === 'part' ? index.parts.get(found.partId) : undefined;
    if (!to || found?.kind !== 'part') return false;
    // eticheta fetei a doua duce la intoarcerea placii
    go(found.side === 2 ? Math.max(0, drillStepsOf(index, to.id).findIndex((s) => s.side === 2)) : 0, to);
    return true;
  };
  const swipe = useSwipe((to) => move(to === 'next' ? 'nextPlace' : 'prevPlace'));

  const where = useWhere();
  const tell = useTell();
  const work = useMemo(() => workOf(index, part, step), [index, part, step]);
  const told = tell(work);
  const mm = useMm();
  const places = useSpokenPlaces();
  const nameOf = (p: Part) => [x.partName(p), x.partSide(p)].filter(Boolean).join(', ');
  const name = nameOf(part);
  const heading = (
    <>
      <b>{part.id}</b> <span className="adm-pr-pl-name">{name}</span>
    </>
  );
  const view = (big: boolean) => (
    <div className="adm-pr-pl-main" data-stale={stale || undefined}>
      {step ? (
        <>
          <div className="adm-pr-pl-touch" {...(big ? {} : swipe)}>
            <DrillBoard part={part} program={step.program} step={step} rows={production.holeTable(step.program)} words={production.edgeWords(part, step.program, x.locale)} big={big} />
          </div>
          <div className="adm-pr-pl-aside">
            <DrillCard index={index} part={part} step={step} work={work} tell={told} at={at} of={steps.length} />
            {!big && steps.length > 2 && <StepList part={part} steps={steps} at={at} onJump={(n) => go(n)} />}
          </div>
        </>
      ) : (
        <NoSteps index={index} part={part} />
      )}
    </div>
  );
  const bar = (big: boolean) => (
    <PlayerBar
      nextRef={nextRef}
      onNext={next}
      onBack={back}
      nextLabel={t(last ? 'player.nextPart' : steps[at + 1]?.kind === 'HOLES' ? 'drill.next' : 'player.next')}
      canNext={!last || !!after}
      canBack={at > 0 || !!before}
      done={steps.length > 1 ? at / (steps.length - 1) : 1}
      onMachine={big ? undefined : openMachine}
    />
  );
  const notices = (
    <>
      <DraftLine show={index.dto.source === 'DRAFT'} />
      {stale && <p className="adm-pr-pl-warn">{t('recalculating')}</p>}
      {place && !same && !stale && (
        <p className="adm-pr-pl-warn" role="status" data-testid="player-changed">
          {t('drill.changed')}
        </p>
      )}
    </>
  );
  const spoken = step ? `${t('drill.step', { n: at + 1, total: steps.length })}. ${step.kind === 'PLACE' ? t(step.turn ? (step.turn === 'LONG' ? 'drill.turnLong' : 'drill.turnShort') : 'drill.place') : step.kind === 'HOLES' ? [step.row.mark, `Ø${mm(step.row.d)}`, step.row.through ? t('drill.through') : `${t('drill.deep')} ${mm(step.row.depth)} mm`, where(part, step.program, step.row.face), t('drill.count', { n: step.row.points.length })].filter(Boolean).join(', ') : t('drill.groove')}` : '';
  // cine nu vede ecranul afla tot ce scrie pe card: burghiul, de unde se masoara, cotele, apoi sfaturile
  const more = [...places(work), ...told];
  const said = more.length ? `${spoken}. ${more.join(' ')}` : spoken;

  if (machine) {
    return (
      <MachineMode title={heading} count={step ? t('drill.step', { n: at + 1, total: steps.length }) : ''} notices={notices} nextRef={nextRef} onExit={() => setMachine(false)} onMove={move} onCode={onCode}>
        <section className="adm-pr-pl-player adm-pr-pl-drill adm-pr-pl-big" aria-label={`${part.id} ${name}`} data-testid="drill-player" data-part={part.id} data-step={at}>
          {view(true)}
          {bar(true)}
          <p className="sr-only" aria-live="polite">{said}</p>
        </section>
      </MachineMode>
    );
  }
  return (
    <section className="adm-pr-pl-player adm-pr-pl-drill" aria-label={`${part.id} ${name}`} data-testid="drill-player" data-part={part.id} data-step={at} onKeyDown={onPlayerKey(move)}>
      <header className="adm-pr-pl-top">
        {onList && (
          <button type="button" className="adm-pr-pl-icon" onClick={onList} aria-label={t('drilling.back')} title={t('drilling.back')} data-testid="drilling-back">
            <ArrowLeft aria-hidden />
          </button>
        )}
        {pick && i >= 0 ? (
          <SelectInput
            boxClassName="adm-pr-pl-partpick"
            value={part.id}
            aria-label={t('drill.pick')}
            onChange={(e) => {
              const to = index.parts.get(e.target.value);
              if (to) go(0, to);
            }}
            data-testid="drill-pick"
          >
            {queue.map((p) => (
              <option key={p.id} value={p.id}>
                {p.id} {nameOf(p)}
              </option>
            ))}
          </SelectInput>
        ) : (
          <h3 className="adm-pr-pl-title">{heading}</h3>
        )}
        <span className="adm-pr-pl-count" data-testid="drill-count">
          {i >= 0 ? t('drill.partOf', { n: i + 1, total: queue.length }) : ''}
        </span>
        <span className="adm-pr-pl-steps">
          <button type="button" className="adm-pr-pl-icon" onClick={() => before && go(0, before)} aria-disabled={!before || undefined} aria-label={t('player.prevPart')} title={t('player.prevPart')} data-testid="player-prev">
            <ChevronLeft aria-hidden />
          </button>
          <button type="button" className="adm-pr-pl-icon" onClick={() => after && go(0, after)} aria-disabled={!after || undefined} aria-label={t('player.nextPart')} title={t('player.nextPart')} data-testid="player-following">
            <ChevronRight aria-hidden />
          </button>
        </span>
        <button type="button" className="adm-pr-pl-icon adm-pr-pl-wide" onClick={() => onShow3d(part.id)} aria-label={t('drawing.show3d')} title={t('drawing.show3d')} data-testid="player-show3d">
          <Box aria-hidden />
        </button>
        <button type="button" className="adm-pr-pl-icon adm-pr-pl-wide" onClick={() => setKeys(true)} aria-label={t('player.keys')} title={t('player.keys')} data-testid="player-help">
          <Keyboard aria-hidden />
        </button>
        {lead}
      </header>
      {notices}
      {view(false)}
      {bar(false)}
      <p className="sr-only" aria-live="polite">{said}</p>
      <KeysDialog open={keys} onClose={() => setKeys(false)} auto={false} />
    </section>
  );
}

/* ------------------------------ cardul pasului ------------------------------ */
function DrillCard({ index, part, step, work, tell, at, of }: { index: ProductionIndex; part: Part; step: DrillStep; work: Work | null; tell: readonly string[]; at: number; of: number }) {
  const t = useTranslations('Quoting.production');
  const x = useProductionText();
  const mm = useMm();
  const { program } = step;
  const where = useWhere();
  const edge = step.kind === 'HOLES' ? where(part, program, step.row.face) : null;
  const lying = lyingOf(part, program, x.locale);
  const lines = step.kind === 'HOLES' ? holeLines(step.row).map((l) => ({ ...l, runs: l.values.length > SPELL_OUT ? holeRuns(l.values) : l.values.map((v) => ({ from: v, to: v, n: 1, step: null })) })) : [];
  // sirurile la fel se spun o singura data, sub cote
  const runs = lines.flatMap((l) => l.runs.filter((r) => r.step !== null));
  const every = runs.length > 1 && runs.every((r) => r.n === runs[0].n && r.step === runs[0].step) ? runs[0] : null;
  // aproape toate grupele au un singur rand de cote; cel lung se aseaza pe toata latimea cardului (players.css)
  const one = lines.length === 1 ? lines[0] : null;
  const long = !!one && runs.length + Math.ceil((one.runs.length - runs.length) / 4) > 2;
  const runText = (n: number, by: number) => `${t('drill.count', { n })}, ${t('drill.run', { step: mm(by) })}`;
  // inaltimea gaurilor din muchie: cand e jumatatea placii, se spune (nimeni nu imparte grosimea la doi in minte)
  const middle = (l: (typeof lines)[number]) => l.axis === 'Z' && l.at.every((z) => work?.heights.some((h) => h.middle && h.mm === z));
  const commons = (l: (typeof lines)[number]) => (
    <>
      {l.at.map((v) => <span key={v}>{mm(v)}</span>)}
      {middle(l) && <small>{t('drill.middle')}</small>}
    </>
  );
  const sizes = (l: (typeof lines)[number]) =>
    l.runs.map((r) =>
      r.step === null ? (
        <span key={r.from}>{mm(r.from)}</span>
      ) : (
        <span key={r.from} className="adm-pr-pl-run">
          {mm(r.from)} … {mm(r.to)}
          {!every && <small>{runText(r.n, r.step)}</small>}
        </span>
      ),
    );
  const Turn = step.kind === 'PLACE' && step.turn === 'LONG' ? FlipVertical2 : FlipHorizontal2;
  const hasBand = Object.values(part.edges).some((b) => b !== '');
  const pair = production.mirrorPairOf(index.dto.model, part);
  return (
    <div className="adm-pr-pl-card" data-testid="drill-card" data-kind={step.kind}>
      <div className="adm-pr-pl-cardhead">
        <h4>{t('drill.step', { n: at + 1, total: of })}</h4>
        {program.sides === 2 && <span className="adm-badge">{t('drawing.side', { n: program.side })}</span>}
      </div>
      {step.kind === 'PLACE' ? (
        <>
          <p className="adm-pr-pl-do">
            {step.turn && <Turn aria-hidden />}
            {t(step.turn ? (step.turn === 'LONG' ? 'drill.turnLong' : 'drill.turnShort') : 'drill.place')}
          </p>
          <ul className="adm-pr-pl-lie" data-testid="drill-lie">
            <li>{upper(t('drill.up', { face: lying.up }))}</li>
            <li>
              {lying.towards ? t('drill.towards', { edge: lying.towards }) : t('drill.sideTowards', { mm: mm(lying.side) })}
              {lying.left && <span>{`, ${t('drill.left', { left: lying.left })}`}</span>}
            </li>
          </ul>
          <ul className="adm-pr-pl-notes">
            <li>
              {mm(program.lx)} × {mm(program.ly)} × {mm(program.lz)} mm
              {part.quantity > 1 && ` · ${t('drill.copies', { n: part.quantity })}`}
            </li>
            {hasBand && step.turn === null && <li>{t(index.dto.rules.files.programSize === 'CUT' ? 'drill.drillFirst' : 'drill.bandFirst')}</li>}
            {pair && step.turn === null && <li>{t('drill.pair', { code: pair.id })}</li>}
            {step.turn === null && <li className="adm-pr-pl-roomy">{t('drill.order')}</li>}
          </ul>
        </>
      ) : step.kind === 'HOLES' ? (
        <>
          <p className="adm-pr-pl-what">
            <b className="adm-pr-pl-mark">{step.row.mark}</b>
            <span>{x.purpose(step.row, part)}</span>
            {!edge && <span className="adm-badge">{t(step.row.below ? 'drilling.below' : 'drilling.faces.SUS')}</span>}
          </p>
          {edge && (
            <p className="adm-pr-pl-where" data-testid="drill-where">
              {edge}
            </p>
          )}
          <dl className="adm-pr-pl-facts">
            <div>
              <dt>{t('drill.bit')}</dt>
              <dd data-testid="drill-bit">Ø{mm(step.row.d)}</dd>
            </div>
            <div>
              <dt>{t('drill.deep')}</dt>
              <dd data-testid="drill-depth">{step.row.through ? <em>{t('drill.through')}</em> : <>{mm(step.row.depth)}<small> mm</small></>}</dd>
            </div>
          </dl>
          <div className="adm-pr-pl-places">
            {one ? (
              <dl className="adm-pr-pl-at" data-long={long || undefined} data-testid="drill-at">
                <div>
                  <dt><MeasuredFrom axis={one.axis} work={work} /></dt>
                  <dd>{commons(one)}</dd>
                </div>
                <div>
                  <dt><MeasuredFrom axis={one.along} work={work} /></dt>
                  <dd>{sizes(one)}</dd>
                </div>
              </dl>
            ) : (
              <table className="adm-pr-pl-at" data-testid="drill-at">
                <thead>
                  <tr>
                    <th scope="col"><MeasuredFrom axis={lines[0].axis} work={work} /></th>
                    <th scope="col"><MeasuredFrom axis={lines[0].along} work={work} /></th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l) => (
                    <tr key={l.at.join()}>
                      <th scope="row">{commons(l)}</th>
                      <td>{sizes(l)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {every?.step && <p className="adm-pr-pl-every">{t('drill.each', { what: runText(every.n, every.step) })}</p>}
            <p className="adm-pr-pl-total">{t('drill.total', { n: step.row.points.length })}</p>
          </div>
          {tell.length > 0 && (
            <ul className="adm-pr-pl-tell" aria-label={t('drill.tell.label')} data-testid="drill-tell">
              {tell.map((line) => <li key={line}>{line}</li>)}
            </ul>
          )}
        </>
      ) : (
        <>
          <p className="adm-pr-pl-do">{t('drill.groove')}</p>
          <p className="adm-pr-pl-lie">{t('drill.grooveSize', { w: mm(step.groove.width), d: mm(step.groove.depth) })}</p>
          <p className="adm-pr-pl-notes">{t('drill.grooveFrom', { x0: mm(step.groove.x0), y0: mm(step.groove.y0), x1: mm(step.groove.x1), y1: mm(step.groove.y1) })}</p>
        </>
      )}
    </div>
  );
}

/** toti pasii placii, pe scurt: unde e omul si cat mai are. Doar pe ecran lat */
function StepList({ part, steps, at, onJump }: { part: Part; steps: readonly DrillStep[]; at: number; onJump: (at: number) => void }) {
  const t = useTranslations('Quoting.production');
  const x = useProductionText();
  const mm = useMm();
  const list = useRef<HTMLOListElement>(null);
  // sub un card lung raman la vedere putine randuri: cel de acum e mereu printre ele. Se misca doar lista, niciodata pagina
  useEffect(() => {
    const box = list.current;
    const row = box?.querySelector<HTMLElement>('[aria-current]');
    if (box && row) box.scrollTo?.({ top: row.offsetTop - (box.clientHeight - row.offsetHeight) / 2 });
  }, [steps, at]);
  return (
    <ol ref={list} className="adm-pr-pl-steplist" data-testid="drill-steps">
      {steps.map((s, i) => (
        <li key={i} data-done={i < at || undefined}>
          <button type="button" className="adm-pr-pl-jump" aria-current={i === at ? 'step' : undefined} onClick={() => onJump(i)}>
            <b>{i + 1}</b>
            <span>
              {s.kind === 'PLACE' ? t(s.turn ? (s.turn === 'LONG' ? 'drill.turnLong' : 'drill.turnShort') : 'drill.place') : s.kind === 'HOLES' ? `${s.row.mark} · Ø${mm(s.row.d)} · ${x.purpose(s.row, part)}` : t('drill.groove')}
            </span>
            {s.kind === 'HOLES' && <em>{t('drill.count', { n: s.row.points.length })}</em>}
          </button>
        </li>
      ))}
    </ol>
  );
}

/** piesa cu erori sau cu alta cota de taiere (niciun pas, doar motivul), ori fara gauri */
function NoSteps({ index, part }: { index: ProductionIndex; part: Part }) {
  const t = useTranslations('Quoting.production');
  const x = useProductionText();
  const held = index.held(part.id), why = held ? index.cutIssues(part.id) : index.blockers(part.id);
  if (!why.length) {
    return (
      <div className="adm-pr-pl-card adm-pr-pl-alone" data-testid="drill-card" data-kind="NONE">
        <p className="adm-pr-pl-do">{t('drawing.noProgram')}</p>
      </div>
    );
  }
  return (
    <div className="adm-pr-pl-card adm-pr-pl-alone adm-pr-pl-stop adm-pr-pl-error" data-testid="drill-card" data-kind="STOP">
      <p className="adm-pr-pl-do">
        <CircleX aria-hidden />
        {held && !part.ops.length ? t(index.cutMark(part.id) === 'ERROR' ? 'part.stop' : 'part.otherwise') : t('drill.blocked', { code: part.id })}
      </p>
      <ul className="adm-pr-pl-why">
        {why.map((issue, k) => (
          <li key={k}>{x.issue(issue, index)}</li>
        ))}
      </ul>
    </div>
  );
}

/** cate grupe de gauri are piesa, pe toate fetele ei: cat e de lucru la ea */
export const drillGroups = (index: ProductionIndex, partId: string): number => drillSteps(index.programsOf(partId)).filter((s) => s.kind !== 'PLACE').length;
