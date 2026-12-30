'use client';

import { production } from '@marketplace/pricing';
import { ArrowDownToLine, ArrowLeft, Check, ChevronLeft, ChevronRight, CircleCheck, CircleX, CornerUpRight, EqualNot, Keyboard, TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useMediaQuery } from '@/components/ui/use-media-query';
import { boardPlan, boardsOf, findOnBoards, markedPart, momentOf, nextStopOf, type BoardAt, type BoardPlan, type CutCard, type MarkedPart } from '@/lib/quoting/cut-cards';
import type { Part, ProductionIndex } from '@/lib/quoting/production-model';
import { findByCode } from '@/lib/quoting/production-find';
import { cn } from '@/lib/utils';
import type { ProductionStep } from '@/stores/quoting-workspace-store';
import { SelectInput } from '../../../admin/_ui';
import { bandOf, moveFocus, useProductionText } from './bits';
import { BoardThumb, CutBoard } from './cut-board';
import { MachineMode, askFullScreen } from './machine-mode';
import { Coded, DraftLine, KeysDialog, PlayerBar, STILL, onPlayerKey, useAutoplay, useMm, useNextFocus, useSwipe, useWide, type PlayerMove } from './player-parts';

// docs/23 — debitarea „Pe rând”: o taietura odata, in ordinea planului. Cardul spune mereu in aceeasi ordine din ce se taie,
// masura (de la muchie pana la panza), ce iese si ce ramane. O piesa care nu se taie ca in plan opreste masura: se vede
// motivul, iar cota din plan ramane scrisa mic. O placa cu astfel de piese incepe cu lista lor. Nimic nu se bifeaza si
// nimic nu se blocheaza: „Înainte” merge mereu.

/** peste atatea placi lista arata doar numerele: mii de dreptunghiuri mici nu ajuta pe nimeni */
const THUMBS_MAX = 60;

export interface CutPlayerProps {
  index: ProductionIndex;
  stale: boolean;
  place: ProductionStep | null;
  onPlace: (place: { material: string; sheet: number; n: number }) => void;
  /** inapoi la „Tot planul” (telefon) */
  onWhole: () => void;
  lead: ReactNode;
  focusNext: boolean;
}

export function CutPlayer({ index, stale, place, onPlace, onWhole, lead, focusNext }: CutPlayerProps) {
  const t = useTranslations('Quoting.production');
  const mm = useMm();
  const [root, size] = useWide<HTMLElement>();
  const still = useMediaQuery(STILL);
  const [auto, setAuto] = useState(false);
  const [machine, setMachine] = useState(false);
  const [keys, setKeys] = useState(false);
  const nextRef = useNextFocus(focusNext, machine);
  const boards = useMemo(() => boardsOf(index), [index]);
  const names = useMemo(() => new Map(index.dto.model.materials.map((m) => [m.id, m.name])), [index]);
  const same = place?.fingerprint === index.dto.fingerprint;
  // dupa alt calcul ramane aceeasi placa, daca mai exista, de la inceputul ei
  const b = Math.max(0, boards.findIndex((x) => x.materialId === place?.material && x.sheet.index === place?.sheet));
  const board = boards[b] as BoardAt | undefined;
  const plan = useMemo(() => (board ? boardPlan(index, board.sheet) : null), [index, board]);
  const last = plan ? plan.cards.length - 1 : 0;
  const at = place && same ? Math.min(Math.max(0, place.n), last) : 0;
  const card = plan?.cards[at];

  const go = (n: number, to = b) => {
    const target = boards[to];
    if (!target) return;
    const cards = to === b ? plan?.cards.length : boardPlan(index, target.sheet)?.cards.length;
    onPlace({ material: target.materialId, sheet: target.sheet.index, n: Math.min(Math.max(0, n), Math.max(0, (cards ?? 1) - 1)) });
  };
  const next = () => (at < last ? go(at + 1) : b < boards.length - 1 && go(0, b + 1));
  const back = () => (at > 0 ? go(at - 1) : b > 0 && go(Infinity, b - 1));
  const openMachine = () => {
    setAuto(false);
    askFullScreen();
    setMachine(true);
  };
  const move = (m: PlayerMove) => {
    if (m !== 'auto') setAuto(false);
    if (m === 'next') next();
    else if (m === 'back') back();
    else if (m === 'nextPlace') b < boards.length - 1 && go(0, b + 1);
    else if (m === 'prevPlace') b > 0 && go(0, b - 1);
    else if (m === 'first') go(0);
    else if (m === 'last') go(Infinity);
    else if (m === 'auto') !still && size !== 'S' && setAuto((v) => !v);
    else if (m === 'machine') openMachine();
    else setKeys(true);
  };
  useAutoplay(auto && !machine, () => (at < last ? go(at + 1) : setAuto(false)), () => setAuto(false));
  const swipe = useSwipe((to) => move(to === 'next' ? 'nextPlace' : 'prevPlace'));
  const onCode = (text: string): boolean => {
    const found = findByCode(index, text);
    const partId = found?.kind === 'part' ? found.partId : found?.kind === 'row' ? found.partIds[0] : null;
    const hit = partId ? findOnBoards(index, boards, b, partId) : null;
    if (hit) go(hit.at, hit.board);
    return !!hit;
  };

  if (!board) return null;
  const { sheet } = board;
  const material = names.get(board.materialId) ?? board.materialId;
  const nameOf = (x: BoardAt) => t('cut.boardOf', { n: x.no, many: x.sheet.repeat, total: x.of });
  const boardName = nameOf(board);
  const following = boards[b + 1];
  const upNext = following ? t('cut.upNext', { board: nameOf(following), material: names.get(following.materialId) ?? following.materialId }) : t('cut.allDone');
  const count = card?.kind === 'CUT' ? (card.step.number === null ? t('cut.trim') : t('cut.count', { n: card.step.number, total: plan!.numbered })) : boardName;

  const view = (big: boolean) => (
    <>
      <div className="adm-pr-pl-touch" {...(big ? {} : swipe)}>
        <CutBoard key={`${board.materialId}-${sheet.index}`} sheet={sheet} no={board.no} moment={plan ? momentOf(plan, at) : NOTHING} markOf={index.cutMark} name={material} big={big} />
      </div>
      <div className="adm-pr-pl-aside">
        {!plan || !card ? (
          <div className="adm-pr-pl-card" data-testid="cut-card" data-kind="NONE">
            <p>{t('cut.noSteps')}</p>
          </div>
        ) : card.kind === 'OPEN' ? (
          <OpenCard index={index} plan={plan} sheet={sheet} title={boardName} />
        ) : card.kind === 'DONE' ? (
          <DoneCard plan={plan} sheet={sheet} upNext={upNext} title={boardName} />
        ) : (
          <CutCardView index={index} sheet={sheet} card={card} title={count} compact={!big && size === 'S'} />
        )}
        {!big && size === 'L' && plan && <PieceList index={index} sheet={sheet} plan={plan} at={at} onJump={(n) => go(n)} />}
      </div>
    </>
  );
  const atEnd = at >= last;
  const bar = (big: boolean) => (
    <PlayerBar
      nextRef={nextRef}
      onNext={() => move('next')}
      onBack={() => move('back')}
      nextLabel={t(atEnd && following ? 'cut.nextBoard' : 'player.next')}
      canNext={!atEnd || !!following}
      canBack={at > 0 || b > 0}
      done={last ? at / last : 1}
      auto={!big && !still && size !== 'S' && last > 0 ? { on: auto, toggle: () => move('auto') } : null}
      onMachine={big ? undefined : openMachine}
    />
  );
  const notices = (
    <>
      <DraftLine show={index.dto.source === 'DRAFT'} />
      {stale && <p className="adm-pr-pl-warn">{t('recalculating')}</p>}
      {place && !same && !stale && (
        <p className="adm-pr-pl-warn" role="status" data-testid="player-changed">
          {t('machine.changed')}
        </p>
      )}
    </>
  );
  const spoken = !card || card.kind === 'OPEN' ? boardName : card.kind === 'DONE' ? t('cut.done') : `${count}. ${card.stop.length ? stopTitle(index, card.stop, t) : card.step.stop === null ? '' : `${t('cut.measure')} ${mm(card.step.stop)} mm`}`;

  if (machine) {
    return (
      <MachineMode
        title={
          <>
            <b>{boardName}</b> <span className="adm-pr-pl-name">{material}</span>
          </>
        }
        count={card?.kind === 'CUT' ? count : ''}
        notices={notices}
        nextRef={nextRef}
        onExit={() => setMachine(false)}
        onMove={move}
        onCode={onCode}
      >
        <section className="adm-pr-pl-player adm-pr-pl-cut adm-pr-pl-big" aria-label={`${boardName}, ${material}`} data-testid="cut-player" data-material={board.materialId} data-sheet={sheet.index} data-at={at}>
          <div className="adm-pr-pl-main" data-stale={stale || undefined}>
            {view(true)}
          </div>
          {bar(true)}
          <p className="sr-only" aria-live="polite">{spoken}</p>
        </section>
      </MachineMode>
    );
  }
  const nav = size !== 'S' && <BoardNav index={index} boards={boards} at={b} names={names} compact={size === 'M'} onOpen={(to) => { setAuto(false); go(0, to); }} />;
  return (
    <section ref={root} className="adm-pr-pl-player adm-pr-pl-cut" aria-label={`${boardName}, ${material}`} data-testid="cut-player" data-material={board.materialId} data-sheet={sheet.index} data-at={at} data-size={size} onKeyDown={onPlayerKey(move)}>
      <header className="adm-pr-pl-top">
        {size === 'S' && (
          <button type="button" className="adm-pr-pl-icon" onClick={onWhole} aria-label={t('cut.view.plan')} title={t('cut.view.plan')} data-testid="player-whole">
            <ArrowLeft aria-hidden />
          </button>
        )}
        {size === 'M' ? (
          <>
            <SelectInput
              boxClassName="adm-pr-pl-material"
              value={board.materialId}
              aria-label={t('cutting.materials')}
              onChange={(e) => { setAuto(false); go(0, boards.findIndex((x) => x.materialId === e.target.value)); }}
              data-testid="cut-material"
            >
              {[...new Set(boards.map((x) => x.materialId))].map((id) => (
                <option key={id} value={id}>{names.get(id) ?? id}</option>
              ))}
            </SelectInput>
            {nav}
          </>
        ) : (
          <h3 className="adm-pr-pl-title">
            <b>{boardName}</b> <span className="adm-pr-pl-name">{material}</span>
          </h3>
        )}
        {size === 'L' && (
          <span className="adm-pr-pl-count">
            {sheet.repeat > 1 && `${t('cutting.repeat', { n: sheet.repeat })} · `}
            {t('cutting.pieces', { n: sheet.pieces.length })} · {t('cut.settings', { k: mm(index.dto.plan.settings.kerfMm), m: mm(index.dto.plan.settings.marginMm) })}
          </span>
        )}
        {size !== 'M' && (
          <span className="adm-pr-pl-steps">
            <button type="button" className="adm-pr-pl-icon" onClick={() => move('prevPlace')} aria-disabled={b === 0 || undefined} aria-label={t('player.prevBoard')} title={t('player.prevBoard')} data-testid="player-prev">
              <ChevronLeft aria-hidden />
            </button>
            <button type="button" className="adm-pr-pl-icon" onClick={() => move('nextPlace')} aria-disabled={!following || undefined} aria-label={t('cut.nextBoard')} title={t('cut.nextBoard')} data-testid="player-following">
              <ChevronRight aria-hidden />
            </button>
          </span>
        )}
        {size === 'L' && (
          <button type="button" className="adm-pr-pl-icon" onClick={() => setKeys(true)} aria-label={t('player.keys')} title={t('player.keys')} data-testid="player-help">
            <Keyboard aria-hidden />
          </button>
        )}
        {size !== 'S' && lead}
      </header>
      {notices}
      <div className="adm-pr-pl-main" data-stale={stale || undefined}>
        {size === 'L' && nav}
        {view(false)}
      </div>
      {bar(false)}
      <p className="sr-only" aria-live="polite">{auto ? '' : spoken}</p>
      <KeysDialog open={keys} onClose={() => setKeys(false)} auto={!still && size !== 'S'} />
    </section>
  );
}

const NOTHING = { freed: new Set<number>(), out: new Set<number>(), held: new Set<number>(), card: null };
type T = ReturnType<typeof useTranslations<'Quoting.production'>>;
const listOf = (ids: readonly string[]): string => ids.join(', ');
/** „se taie altfel” doar cand toate piesele au cota buna stiuta; altfel „nu tăia încă” */
const stopTitle = (index: ProductionIndex, ids: readonly string[], t: T): string => t(ids.every((id) => markedPart(index, id).other) ? 'cut.notAsPlanned' : 'cut.stopPart', { code: listOf(ids) });

/* ------------------------------ lista placilor ------------------------------ */
function BoardNav({ index, boards, at, names, compact, onOpen }: { index: ProductionIndex; boards: readonly BoardAt[]; at: number; names: ReadonlyMap<string, string>; compact: boolean; onOpen: (to: number) => void }) {
  const t = useTranslations('Quoting.production');
  const box = useRef<HTMLDivElement>(null);
  const open = boards[at].materialId;
  const marks = useMemo(
    () =>
      boards.map(({ sheet }) => {
        const own = [...new Set(sheet.pieces.map((p) => p.partId))].filter((id) => index.cutMark(id));
        if (!own.length) return null;
        return own.some((id) => index.cutMark(id) === 'ERROR') ? 'ERROR' : own.every((id) => markedPart(index, id).other) ? 'OTHER' : 'WAIT';
      }),
    [index, boards],
  );
  useEffect(() => {
    box.current?.querySelector('[aria-checked="true"]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [at, compact]);
  const materials = [...new Set(boards.map((x) => x.materialId))].filter((id) => !compact || id === open);
  const thumbs = !compact && boards.length <= THUMBS_MAX;
  return (
    <div
      ref={box}
      role="radiogroup"
      aria-label={t('cut.boards')}
      className={cn('adm-pr-pl-boards', compact && 'adm-pr-pl-inline')}
      data-testid="cut-boards"
      onKeyDown={(e) => {
        const as = { ArrowRight: 'ArrowDown', ArrowLeft: 'ArrowUp' }[e.key];
        moveFocus(as ? ({ ...e, key: as, currentTarget: e.currentTarget, preventDefault: () => e.preventDefault() } as typeof e) : e, '[role="radio"]');
      }}
    >
      {materials.map((id) => (
        <Fragment key={id}>
          {!compact && (
            <p className="adm-pr-pl-group">
              <b title={names.get(id)}>{names.get(id) ?? id}</b>
              <span>{t('cutting.boards', { n: boards.filter((x) => x.materialId === id).reduce((n, x) => n + x.sheet.repeat, 0) })}</span>
            </p>
          )}
          <div className="adm-pr-pl-set">
            {boards.map((x, i) => {
              if (x.materialId !== id) return null;
              const mark = marks[i];
              const Sign = mark === 'ERROR' ? CircleX : mark === 'OTHER' ? EqualNot : TriangleAlert;
              const about = mark === 'ERROR' || mark === 'WAIT' ? t('cut.boardWaits') : mark === 'OTHER' ? t('cut.boardOther') : '';
              return (
                <button
                  key={x.sheet.index}
                  type="button"
                  role="radio"
                  aria-checked={i === at}
                  aria-label={[t('cut.boardOpen', { n: x.no, many: x.sheet.repeat, material: names.get(id) ?? id }), about].filter(Boolean).join(', ')}
                  title={about || undefined}
                  tabIndex={i === at ? 0 : -1}
                  onClick={() => onOpen(i)}
                  className="adm-pr-pl-boardbtn"
                  data-testid="cut-board-open"
                >
                  {thumbs && <BoardThumb sheet={x.sheet} />}
                  <b>{x.no}</b>
                  {x.sheet.repeat > 1 && <small>×{x.sheet.repeat}</small>}
                  {mark && <Sign aria-hidden className={mark === 'ERROR' ? 'adm-pr-pl-bad' : undefined} />}
                </button>
              );
            })}
          </div>
        </Fragment>
      ))}
    </div>
  );
}

/* ------------------------------ cardul unei taieturi ------------------------------ */
/** `compact` = telefonul tinut in mana: aceleasi lucruri, pe mai putine randuri */
function CutCardView({ index, sheet, card, title, compact }: { index: ProductionIndex; sheet: production.CutSheet; card: CutCard; title: string; compact: boolean }) {
  const t = useTranslations('Quoting.production');
  const mm = useMm();
  const { step } = card;
  const stopped = card.stop.length > 0;
  const kindOf = (phase: number) => (phase === 1 ? 'strip' : 'piece');
  // o piesa marcata care iese odata cu una buna nu are nici cote, nici drum mai departe: e scrisa la „nu se taie ca in plan”
  const out = step.off.flatMap((o) => (o.kind === 'PIECE' && !index.cutMark(sheet.pieces[o.piece].partId) ? [sheet.pieces[o.piece]] : []));
  // doua piese dintr-o taietura: nu mai ramane nimic de spus despre rest, iar pe telefon stau una langa alta
  const two = out.length > 1;
  const aside = step.rest.find((b) => b.measured);
  const stays = step.rest.find((b) => !b.measured);
  const keep = step.off.flatMap((o) => (o.kind === 'OFFCUT' ? [sheet.offcuts[o.offcut]] : []));
  const inside = counted(aside ? aside.pieces.map((i) => sheet.pieces[i].partId) : out.map((p) => p.partId));
  const phase = step.number === null ? null : t(step.phase === 1 ? 'cut.strip' : step.phase === 2 ? 'cut.piece' : 'cut.recut');
  const taken = card.take;
  const size = t('cut.from', { l: mm(step.hold.l), w: mm(step.hold.w) });
  const only = compact && out.length === 1 ? index.parts.get(out[0].partId) : undefined;
  const from = (
    <p className="adm-pr-pl-from">
      {!compact && <span>{size}</span>}
      {taken && <b>{taken.number === null ? t('cut.takeAside', { kind: kindOf(taken.phase) }) : t('cut.take', { kind: kindOf(taken.phase), n: taken.number })}</b>}
      {card.trims.length > 0 && <b>{t('cut.trimFirst', { mm: mm(index.dto.plan.settings.marginMm) })}</b>}
    </p>
  );
  const left = (
    <div className="adm-pr-pl-rest">
      {stays && <p>{t('cut.rest', { l: mm(stays.rect.l), w: mm(stays.rect.w) })}</p>}
      {keep.map((o, i) => (
        <p key={i} className="adm-pr-pl-keep">
          <ArrowDownToLine aria-hidden />
          {t('cut.keep', { l: mm(o.l), w: mm(o.w) })}
        </p>
      ))}
      {!stays && !keep.length && !aside && !two && <p>{t('cut.margin')}</p>}
      {only && <Goes index={index} part={only} />}
    </div>
  );
  const waits = card.waits.length > 0 && (
    <p className="adm-pr-pl-waits" data-testid="cut-waits">
      <TriangleAlert aria-hidden />
      <span>
        <Coded>{t('cut.waitsHere', { list: listOf(card.waits) })}</Coded>
      </span>
    </p>
  );
  const asideText = aside && (
    <div className="adm-pr-pl-yield">
      <p className="adm-pr-pl-put">{t(aside.next === step.index + 1 ? 'cut.stays' : 'cut.aside', { kind: kindOf(step.phase), l: mm(aside.rect.l), w: mm(aside.rect.w) })}</p>
      <p className="adm-pr-pl-soft">
        <Coded>{t('cut.inside', { list: inside })}</Coded>
      </p>
    </div>
  );

  if (stopped) {
    const marked = card.stop.map((id) => markedPart(index, id));
    const bad = marked.some((m) => index.cutMark(m.partId) === 'ERROR');
    return (
      <div className={cn('adm-pr-pl-card adm-pr-pl-stop', bad && 'adm-pr-pl-error')} data-testid="cut-card" data-kind="STOP">
        <CardHead title={title} phase={phase} from={compact ? size : undefined} />
        <p className="adm-pr-pl-do" data-testid="cut-stop">
          {bad ? <CircleX aria-hidden /> : <TriangleAlert aria-hidden />}
          <span>
            <Coded>{stopTitle(index, card.stop, t)}</Coded>
          </span>
        </p>
        <Reasons index={index} marked={marked} />
        {step.stop !== null && <p className="adm-pr-pl-planned" data-testid="cut-planned">{t('cut.planned', { mm: mm(step.stop) })}</p>}
        {from}
        {inside && (
          <p className="adm-pr-pl-soft">
            <Coded>{t('cut.inside', { list: inside })}</Coded>
          </p>
        )}
        {waits}
        {left}
      </div>
    );
  }
  return (
    <div className="adm-pr-pl-card" data-testid="cut-card" data-kind="CUT" data-two={two || undefined}>
      <CardHead title={title} phase={phase} from={compact ? size : undefined} />
      {from}
      {step.stop !== null && (
        <div className="adm-pr-pl-measured" data-testid="cut-measure">
          <span className="adm-pr-pl-label">{t('cut.measure')}</span>
          <strong key={step.index} className="adm-pr-pl-digits" data-short={mm(step.stop).length < 4 || undefined} data-long={mm(step.stop).length > 4 || undefined}>
            {mm(step.stop)}
            <small>mm</small>
          </strong>
          <span className="adm-pr-pl-hint">{card.same ? <b>{t('cut.same', card.same)}</b> : t('cut.measureHint')}</span>
        </div>
      )}
      {out.map((p, i) => {
        const part = index.parts.get(p.partId);
        return part ? <OutPiece key={i} index={index} part={part} piece={p} goes={!only} /> : null;
      })}
      {asideText}
      {waits}
      {left}
    </div>
  );
}

const counted = (ids: string[]): string => {
  const n = new Map<string, number>();
  for (const id of ids) n.set(id, (n.get(id) ?? 0) + 1);
  return [...n.entries()].map(([id, k]) => (k > 1 ? `${id} ×${k}` : id)).join(', ');
};
function CardHead({ title, phase, from }: { title: string; phase: string | null; from?: string }) {
  return (
    <div className="adm-pr-pl-cardhead">
      <h4 data-testid="cut-count">{title}</h4>
      {from ? <span>{from}</span> : phase && <span className="adm-badge">{phase}</span>}
    </div>
  );
}
function Goes({ index, part }: { index: ProductionIndex; part: Part }) {
  const t = useTranslations('Quoting.production.cut.next');
  return (
    <p className="adm-pr-pl-goes" data-testid="cut-goes">
      <CornerUpRight aria-hidden />
      {t(nextStopOf(index, part))}
    </p>
  );
}

/** motivele, fiecare o data, cu codurile pieselor lui */
function Reasons({ index, marked }: { index: ProductionIndex; marked: readonly MarkedPart[] }) {
  const x = useProductionText();
  const by = new Map<string, string[]>();
  for (const m of marked) for (const issue of m.issues) { const text = x.issue(issue, index); by.set(text, [...(by.get(text) ?? []), m.partId]); }
  return (
    <ul className="adm-pr-pl-why" data-testid="cut-why">
      {[...by.entries()].map(([text, ids]) => (
        <li key={text}>
          {marked.length > 1 && (
            <b>
              <Coded>{listOf([...new Set(ids)])}</Coded>:{' '}
            </b>
          )}
          {text}
        </li>
      ))}
    </ul>
  );
}

/** pe ce laturi vine cantul, cu numele si lungimea lor: „cant 2 mm pe FAȚĂ (742 mm)”. Aceleasi laturi ca pe eticheta */
export function useBands(index: ProductionIndex): (part: Part) => string[] {
  const t = useTranslations('Quoting.production.cut');
  const { locale } = useProductionText();
  const mm = useMm();
  return (part) => {
    const sides = production.edgeSides(production.edgePicture(part, index.dto.rules.files, !index.blockers(part.id).length, locale), index.dto.construction);
    return [...new Set(sides.map((s) => s.band))].map((band) => {
      const own = sides.filter((s) => s.band === band);
      if (own.length === 4) return t('bandAll', { mm: mm(bandOf(own[0])) });
      return t('band', { mm: mm(bandOf(own[0])), list: own.map((s) => (s.word ? `${s.word} (${mm(s.mm)} mm)` : t('bandSide', { mm: mm(s.mm) }))).join(', ') });
    });
  };
}

/** piesa care iese: codul, numele, pe ce laturi vine cantul si unde merge */
function OutPiece({ index, part, piece, goes = true }: { index: ProductionIndex; part: Part; piece: production.CutPlacement; goes?: boolean }) {
  const t = useTranslations('Quoting.production');
  const x = useProductionText();
  const mm = useMm();
  const bands = useBands(index)(part);
  const [l, w] = piece.rotated ? [part.cutWidth, part.cutLength] : [part.cutLength, part.cutWidth];
  const partSide = x.partSide(part);
  return (
    <div className="adm-pr-pl-yield" data-testid="cut-out" data-part={part.id}>
      <p className="adm-pr-pl-code2">
        <b>{t('cut.out', { code: part.id })}</b> <span>{mm(piece.l)} × {mm(piece.w)}</span>
      </p>
      <p className="adm-pr-pl-outname" data-bare={!bands.length || undefined}>
        {x.partName(part)}
        {partSide && `, ${partSide}`}
        {!bands.length && (
          <>
            {' · '}
            <span className="adm-pr-pl-nobreak">{t('parts.noEdges')}</span>
          </>
        )}
      </p>
      {(Math.abs(l - piece.l) > 0.01 || Math.abs(w - piece.w) > 0.01) && <p className="adm-pr-pl-soft">{t('cut.exact', { l: mm(l), w: mm(w) })}</p>}
      {bands.length > 0 && <p>{bands.join(' · ')}</p>}
      {goes && <Goes index={index} part={part} />}
    </div>
  );
}

/* ------------------------------ inceputul si sfarsitul placii ------------------------------ */
function OpenCard({ index, plan, sheet, title }: { index: ProductionIndex; plan: BoardPlan; sheet: production.CutSheet; title: string }) {
  const t = useTranslations('Quoting.production');
  const waits = plan.marked.filter((m) => !m.other);
  const others = plan.marked.filter((m) => m.other);
  // placa fara nicio taietura e chiar piesa; una marcata e deja in lista de sus, fara cote si fara drum mai departe
  const whole = !plan.steps.length && !plan.marked.length ? index.parts.get(sheet.pieces[0].partId) : undefined;
  return (
    <div className={cn('adm-pr-pl-card', plan.marked.length > 0 && 'adm-pr-pl-stop')} data-testid="cut-card" data-kind="OPEN">
      <CardHead title={title} phase={null} />
      <p className="adm-pr-pl-do">{t(plan.steps.length ? 'cut.start' : 'cut.whole')}</p>
      {sheet.repeat > 1 && <p className="adm-pr-pl-again">{t('cut.repeat', { n: sheet.repeat })}</p>}
      {[
        { list: waits, key: 'cut.waits' as const },
        { list: others, key: 'cut.others' as const },
      ].map(({ list, key }) =>
        list.length ? (
          <div key={key} data-testid={key === 'cut.waits' ? 'cut-open-waits' : 'cut-open-others'}>
            <p className="adm-pr-pl-waits">
              <TriangleAlert aria-hidden />
              <span>
                <Coded>{t(key, { list: listOf(list.map((m) => m.partId)) })}</Coded>
              </span>
            </p>
            <Reasons index={index} marked={list} />
          </div>
        ) : null,
      )}
      {whole && <OutPiece index={index} part={whole} piece={sheet.pieces[0]} />}
    </div>
  );
}

function DoneCard({ plan, sheet, upNext, title }: { plan: BoardPlan; sheet: production.CutSheet; upNext: string; title: string }) {
  const t = useTranslations('Quoting.production');
  const mm = useMm();
  // piesele marcate nu au iesit: nu se numara, se spun pe nume
  const marked = new Set(plan.marked.map((m) => m.partId));
  const out = sheet.pieces.filter((p) => !marked.has(p.partId)).length;
  return (
    <div className="adm-pr-pl-card adm-pr-pl-ready" data-testid="cut-card" data-kind="DONE">
      <CardHead title={title} phase={null} />
      <p className="adm-pr-pl-do">
        <CircleCheck aria-hidden />
        {t('cut.done')}
      </p>
      {out > 0 && <p>{t('cut.doneOut', { n: out })}</p>}
      {marked.size > 0 && (
        <p className="adm-pr-pl-waits" data-testid="cut-waits">
          <TriangleAlert aria-hidden />
          <span>
            <Coded>{t('cut.waitsHere', { list: listOf([...marked]) })}</Coded>
          </span>
        </p>
      )}
      {sheet.offcuts.map((o, i) => (
        <p key={i} className="adm-pr-pl-keep">
          <ArrowDownToLine aria-hidden />
          {t('cut.keep', { l: mm(o.l), w: mm(o.w) })}
        </p>
      ))}
      {sheet.repeat > 1 && <p className="adm-pr-pl-again">{t('cut.repeat', { n: sheet.repeat })}</p>}
      <p className="adm-pr-pl-soft">{upNext}</p>
    </div>
  );
}

/* ------------------------------ piesele placii, in ordinea in care ies ------------------------------ */
function PieceList({ index, sheet, plan, at, onJump }: { index: ProductionIndex; sheet: production.CutSheet; plan: BoardPlan; at: number; onJump: (at: number) => void }) {
  const t = useTranslations('Quoting.production');
  const x = useProductionText();
  const mm = useMm();
  const now = momentOf(plan, at);
  const rows = plan.cards.flatMap((c, n) => (c.kind === 'CUT' ? c.step.off.flatMap((o) => (o.kind === 'PIECE' ? [{ n, piece: o.piece }] : [])) : []));
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const box = list.current;
    const row = box?.querySelector<HTMLElement>('[data-state="out"]');
    if (box && row) box.scrollTo?.({ top: row.offsetTop - box.clientHeight / 2 });
  }, [at]);
  if (!rows.length) return null;
  return (
    <div className="adm-pr-pl-pieces">
      <h4>{t('cutting.pieceList', { n: rows.length })}</h4>
      <ul ref={list} data-testid="cut-pieces">
        {rows.map(({ n, piece }) => {
          const p = sheet.pieces[piece];
          const part = index.parts.get(p.partId);
          const state = now.out.has(piece) ? 'out' : now.freed.has(piece) ? 'freed' : 'wait';
          const mark = index.cutMark(p.partId);
          return (
            <li key={piece} data-state={state}>
              <button type="button" onClick={() => onJump(n)} className="adm-pr-pl-jump">
                <b>{p.partId}</b>
                <span>{part ? x.partName(part) : ''}</span>
                {mark ? mark === 'ERROR' ? <CircleX className="adm-pr-pl-bad" aria-hidden /> : <TriangleAlert aria-hidden /> : state === 'freed' ? <Check aria-hidden /> : <em>{mm(p.l)} × {mm(p.w)}</em>}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
