'use client';

import { production } from '@marketplace/pricing';
import { ChevronLeft, ChevronRight, Maximize, Pause, PencilLine, Play } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject } from 'react';
import type { Part, Program } from '@/lib/quoting/production-model';
import { cn } from '@/lib/utils';
import { useQuotingWorkspace, type ProductionStep } from '@/stores/quoting-workspace-store';
import { AdminDialog } from '../../../admin/_ui';
import './players.css';

// docs/23 — bucatile comune ale celor doua playere („Pe rând” la debitare si la gaurire): alegerea vederii, bara de jos,
// tastele, glisarea cu degetul si marimea cutiei in care se deseneaza. Nimic nu se tine minte pe dispozitiv.

/** cotele in mm se scriu fara punct la mii: 2060, cum apar pe desen si pe ruleta */
export function useMm(): (n: number) => string {
  const comma = useLocale() !== 'en';
  return useCallback(
    (n) => {
      const text = String(Math.round(n * 10) / 10);
      return comma ? text.replace('.', ',') : text;
    },
    [comma],
  );
}

const CODE = /([A-Z]+\d*-\d+(?: ×\d+)?)/;
/** un text cu coduri de piese: codul nu se rupe niciodata la capat de rand („C4-” / „10”) */
export function Coded({ children }: { children: string }) {
  return (
    <>
      {children.split(CODE).map((bit, i) =>
        i % 2 ? (
          <span key={i} className="adm-pr-pl-nobreak">
            {bit}
          </span>
        ) : (
          bit
        ),
      )}
    </>
  );
}

const EDGE = { STANGA: 'LEFT', DREAPTA: 'RIGHT', MUCHIE_JOS: 'BOTTOM', MUCHIE_SUS: 'TOP' } as const;
/** muchia in care se gaureste, spusa cu numele ei din corp si cu partea unde sta acum pe masa: muchia „STÂNGA” poate fi in
    dreapta omului. null = gaura se da de sus */
export function useWhere(): (part: Part, program: Program, face: production.HoleRow['face']) => string | null {
  const t = useTranslations('Quoting.production.drill.edge');
  const locale = useLocale() === 'en' ? 'en' : 'ro';
  return (part, program, face) => (face === 'SUS' ? null : t(face, { edge: production.edgeWords(part, program, locale)[EDGE[face]] ?? 'none' }));
}

type Axis = 'X' | 'Y' | 'Z';
type Measured = Pick<production.WorkStep, 'left' | 'bottom'>;
/** latura placii de pe desen de la care pleaca o cota: X din stanga, Y dinspre om, Z de pe masa. Muchia „DREAPTA” poate sta in
    stanga omului: numele o spune, semnul arata unde e acum */
const SIDE = { X: 'M3 3.5v9', Y: 'M3 12.5h10', Z: 'M2 10.5h12' } as const;
const edgeOf = (axis: Axis, work?: Measured | null) => (axis === 'X' ? work?.left : axis === 'Y' ? work?.bottom : null) ?? null;
/** de la ce muchie se masoara o cota, cu numele din corp. Fara nume (exemplarele piesei stau diferit in corp), ramane partea
    dinspre om */
export function MeasuredFrom({ axis, work }: { axis: Axis; work?: Measured | null }) {
  const t = useTranslations('Quoting.production.drill');
  const edge = edgeOf(axis, work);
  return (
    <>
      <svg viewBox="0 0 16 16" className="adm-pr-pl-ruler" aria-hidden>
        <rect x={axis === 'Z' ? 2 : 3} y={axis === 'Z' ? 5.5 : 3.5} width={axis === 'Z' ? 12 : 10} height={axis === 'Z' ? 5 : 9} />
        <path d={SIDE[axis]} />
      </svg>
      {edge ? t.rich(`from.${edge}`, { axis, b: (c) => <b>{c}</b> }) : t(`axis.${axis}`)}
    </>
  );
}
/** aceleasi cuvinte, ca text simplu */
export function useMeasuredFrom(): (axis: Axis, work?: Measured | null) => string {
  const t = useTranslations('Quoting.production.drill');
  return (axis, work) => {
    const edge = edgeOf(axis, work);
    return edge ? t.markup(`from.${edge}`, { axis, b: (c) => c }) : t(`axis.${axis}`);
  };
}

/* ------------------------------ alegerea vederii ------------------------------ */
/** doua vederi ale aceluiasi lucru. `byClick` = apasat cu degetul sau cu mausul: atunci focusul poate merge pe „Înainte” */
export function ViewSwitch<T extends string>({ label, value, options, onChange, testId, className }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T, byClick: boolean) => void; testId: string; className?: string }) {
  return (
    <div role="radiogroup" aria-label={label} className={cn('adm-pr-pl-switch', className)} data-testid={testId}>
      {options.map((o, i) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          tabIndex={o.value === value ? 0 : -1}
          className="adm-pr-pl-opt"
          data-value={o.value}
          onClick={() => o.value !== value && onChange(o.value, true)}
          onKeyDown={(e) => {
            const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
            if (!step) return;
            e.preventDefault();
            const to = (i + step + options.length) % options.length;
            onChange(options[to].value, false);
            (e.currentTarget.parentElement?.children[to] as HTMLElement | undefined)?.focus();
          }}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------ marimea cutiei desenului ------------------------------ */
/** latimea si inaltimea in pixeli; un element ascuns (fila inchisa) isi pastreaza ultima marime */
export function useBox<T extends HTMLElement>(fallback: { w: number; h: number }): [RefObject<T | null>, { w: number; h: number }] {
  const ref = useRef<T>(null);
  const [box, setBox] = useState(fallback);
  // inainte de prima desenare: placa nu apare intai mica
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      const w = Math.floor(el.clientWidth);
      const h = Math.floor(el.clientHeight);
      if (w > 0 && h > 0) setBox((old) => (Math.abs(old.w - w) < 2 && Math.abs(old.h - h) < 2 ? old : { w, h }));
    };
    read();
    const seen = new ResizeObserver(read);
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  return [ref, box];
}

/* ------------------------------ tastele ------------------------------ */
export type PlayerMove = 'next' | 'back' | 'nextPlace' | 'prevPlace' | 'first' | 'last' | 'auto' | 'machine' | 'keys';
// filele, alegerile, campurile si glisoarele isi pastreaza sagetile
const OWN_ARROWS = 'input, textarea, select, [contenteditable="true"], [role="tab"], [role="radio"], [role="slider"], [role="menu"], [role="dialog"]';

/** tasta apasata intr-un player → miscarea; `modal` = modul la masina (radacina lui e chiar un dialog, iar literele ii raman
    cititorului de coduri) */
export function playerMove(e: Pick<globalThis.KeyboardEvent, 'key' | 'shiftKey' | 'altKey' | 'ctrlKey' | 'metaKey' | 'defaultPrevented' | 'target'>, modal = false): PlayerMove | null {
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return null;
  if (!modal && e.target instanceof Element && e.target.closest(OWN_ARROWS)) return null;
  if (e.key === 'ArrowRight') return e.shiftKey ? 'nextPlace' : 'next';
  if (e.key === 'ArrowLeft') return e.shiftKey ? 'prevPlace' : 'back';
  if (e.key === 'Home') return 'first';
  if (e.key === 'End') return 'last';
  if (modal) return null;
  if (e.key === '?') return 'keys';
  if (e.key === 'p' || e.key === 'P') return 'auto';
  if (e.key === 'f' || e.key === 'F') return 'machine';
  return null;
}
/** tastele merg doar cat focusul e in player */
export const onPlayerKey = (move: (m: PlayerMove) => void) => (e: KeyboardEvent<HTMLElement>) => {
  const m = playerMove(e.nativeEvent);
  if (!m) return;
  e.preventDefault();
  move(m);
};

export function KeysDialog({ open, onClose, auto }: { open: boolean; onClose: () => void; auto: boolean }) {
  const t = useTranslations('Quoting.production.player');
  const rows: [string[], string][] = [
    [['→', '←'], t('key.step')],
    [['Shift + →', 'Shift + ←'], t('key.place')],
    [['Home', 'End'], t('key.ends')],
    ...(auto ? ([[['P'], t('key.auto')]] as [string[], string][]) : []),
    [['F'], t('key.machine')],
    [['?'], t('key.help')],
  ];
  return (
    <AdminDialog open={open} onClose={onClose} title={t('keys')}>
      <dl className="adm-pr-pl-keys" data-testid="player-keys">
        {rows.map(([keys, what]) => (
          <div key={what}>
            <dt>
              {keys.map((k) => (
                <kbd key={k}>{k}</kbd>
              ))}
            </dt>
            <dd>{what}</dd>
          </div>
        ))}
      </dl>
    </AdminDialog>
  );
}

/* ------------------------------ glisarea cu degetul ------------------------------ */
const SWIPE = { along: 60, across: 30, edge: 24 };
/** glisare pe desen = alta placa. Marginea ecranului ramane a telefonului (inapoi), iar gestul in sus derulează */
export function useSwipe(onSwipe: (to: 'next' | 'back') => void) {
  const from = useRef<{ id: number; x: number; y: number } | null>(null);
  return {
    onPointerDown: (e: PointerEvent) => {
      const inside = e.clientX >= SWIPE.edge && e.clientX <= window.innerWidth - SWIPE.edge;
      from.current = e.pointerType !== 'mouse' && e.isPrimary && inside ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null;
    },
    onPointerUp: (e: PointerEvent) => {
      const start = from.current;
      from.current = null;
      if (!start || start.id !== e.pointerId) return;
      const dx = e.clientX - start.x;
      if (Math.abs(dx) >= SWIPE.along && Math.abs(e.clientY - start.y) < SWIPE.across) onSwipe(dx < 0 ? 'next' : 'back');
    },
    onPointerCancel: () => {
      from.current = null;
    },
  };
}

/* ------------------------------ focusul ------------------------------ */
/** la deschiderea prin apasare si la iesirea din modul la masina, focusul e pe „Înainte”: Space si Enter merg din prima.
    Pe un ecran scund, unde pagina se deruleaza, playerul intreg vine la vedere */
export function useNextFocus(onOpen: boolean, machine: boolean): RefObject<HTMLButtonElement | null> {
  const next = useRef<HTMLButtonElement>(null);
  const wasMachine = useRef(false);
  const focus = () => {
    next.current?.focus({ preventScroll: true });
    next.current?.closest('.adm-pr-pl-player')?.scrollIntoView?.({ block: 'nearest' });
  };
  useEffect(() => {
    if (onOpen) focus();
  }, [onOpen]);
  useEffect(() => {
    if (!machine && wasMachine.current) focus();
    wasMachine.current = machine;
  }, [machine]);
  return next;
}

/* ------------------------------ mersul singur ------------------------------ */
export const STILL = '(prefers-reduced-motion: reduce)';
/** un pas pe secunda cat `on`; se opreste singur la capat si cand fila browserului nu se vede */
export function useAutoplay(on: boolean, step: () => void, stop: () => void): void {
  const run = useRef({ step, stop });
  run.current = { step, stop };
  useEffect(() => {
    if (!on) return;
    const timer = window.setInterval(() => run.current.step(), 1000);
    const hidden = () => document.hidden && run.current.stop();
    document.addEventListener('visibilitychange', hidden);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', hidden);
    };
  }, [on]);
}

/* ------------------------------ bara de jos ------------------------------ */
export interface PlayerBarProps {
  nextRef?: RefObject<HTMLButtonElement | null>;
  onNext: () => void;
  onBack: () => void;
  nextLabel: string;
  canNext?: boolean;
  canBack?: boolean;
  /** cat s-a facut din placa (sau din piesa), 0 … 1 */
  done: number;
  auto?: { on: boolean; toggle: () => void } | null;
  onMachine?: () => void;
  children?: ReactNode;
}
/** „Înapoi” in stanga, „Înainte” cel mai mare; butoanele oprite raman la locul lor si isi pastreaza focusul */
export function PlayerBar({ nextRef, onNext, onBack, nextLabel, canNext = true, canBack = true, done, auto = null, onMachine, children }: PlayerBarProps) {
  const t = useTranslations('Quoting.production');
  return (
    <div className="adm-pr-pl-bar" data-testid="player-bar">
      <button type="button" className="adm-pr-pl-btn adm-pr-pl-back" onClick={() => canBack && onBack()} aria-label={t('player.back')} aria-disabled={!canBack || undefined} data-testid="player-back">
        <ChevronLeft aria-hidden />
        <span className="adm-pr-pl-word">{t('player.back')}</span>
      </button>
      <button ref={nextRef} type="button" className="adm-pr-pl-btn adm-pr-pl-next" onClick={() => canNext && onNext()} aria-disabled={!canNext || undefined} data-testid="player-next">
        <span>{nextLabel}</span>
        <ChevronRight aria-hidden />
      </button>
      {auto && (
        <button type="button" className="adm-pr-pl-btn adm-pr-pl-auto" onClick={auto.toggle} aria-pressed={auto.on} data-testid="player-auto">
          {auto.on ? <Pause aria-hidden /> : <Play aria-hidden />}
          <span>{t(auto.on ? 'player.stop' : 'player.auto')}</span>
        </button>
      )}
      <span className="adm-pr-pl-progress" aria-hidden data-testid="player-progress">
        <i style={{ transform: `scaleX(${Math.min(1, Math.max(0, done))})` }} />
      </span>
      {children}
      {onMachine && (
        <button type="button" className="adm-pr-pl-btn" onClick={onMachine} data-testid="player-machine" aria-label={t('machine.open')}>
          <Maximize aria-hidden />
          <span className="adm-pr-pl-word">{t('machine.open')}</span>
        </button>
      )}
    </div>
  );
}

/** se lucreaza si din ciorna, dar omul stie ca numerele se mai pot schimba */
export function DraftLine({ show }: { show: boolean }) {
  const t = useTranslations('Quoting.production.player');
  if (!show) return null;
  return (
    <p className="adm-pr-pl-draft" data-testid="player-draft">
      <PencilLine aria-hidden />
      <span>{t('draft')}</span>
    </p>
  );
}

/* ------------------------------ locul din player ------------------------------ */
type Place = Pick<ProductionStep, 'material' | 'sheet' | 'partId' | 'n'>;
/** unde a ramas omul in playerul acesta. Se tine in memorie (productionPlace.step), ca iesirea din „Producție” si
    intoarcerea sa nu il ia de la capat; alta parte a paginii (fluxul de lucru) poate deschide playerul la un loc anume.
    `outside` = locul cerut de acolo, o singura data */
export function usePlace(kind: 'cut' | 'drill', fingerprint: string) {
  const kept = useQuotingWorkspace((s) => s.productionPlace.step);
  const keep = useQuotingWorkspace((s) => s.setProductionPlace);
  const wanted = kept?.kind === kind ? kept : null;
  const [own, setOwn] = useState<ProductionStep | null>(wanted);
  const [outside, setOutside] = useState<ProductionStep | null>(wanted);
  const mine = useRef<ProductionStep | null>(null);
  useEffect(() => {
    if (!wanted || wanted === mine.current) return;
    mine.current = wanted;
    setOwn(wanted);
    setOutside(wanted);
  }, [wanted]);
  const go = useCallback(
    (place: Place) => {
      const next: ProductionStep = { ...place, kind, fingerprint };
      mine.current = next;
      setOwn(next);
      keep({ step: next });
    },
    [kind, fingerprint, keep],
  );
  const close = useCallback(() => {
    mine.current = null;
    setOwn(null);
    // locul celuilalt player ramane al lui
    if (useQuotingWorkspace.getState().productionPlace.step?.kind === kind) keep({ step: undefined });
  }, [kind, keep]);
  return { at: own, open: own !== null, outside, go, close };
}

/* ------------------------------ latimea playerului ------------------------------ */
export type PlayerSize = 'S' | 'M' | 'L';
const sizeOf = (w: number): PlayerSize => (w < 700 ? 'S' : w < 1200 ? 'M' : 'L');
/** marimea dupa cutia playerului, nu dupa ecran; se masoara inainte de prima desenare, ca nimic sa nu sara */
export function useWide<T extends HTMLElement>(): [RefObject<T | null>, PlayerSize] {
  const ref = useRef<T>(null);
  const [size, setSize] = useState<PlayerSize>('L');
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => el.clientWidth > 0 && setSize(sizeOf(el.clientWidth));
    read();
    const seen = new ResizeObserver(read);
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  return [ref, size];
}
