'use client';

import { production } from '@marketplace/pricing';
import { ChevronLeft, ChevronRight, Pause, Play, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import type { StepView } from './assembly-view';
import { chip } from './chip';

/* textele tuturor pasilor stau in aceeasi celula si se vede doar cel de acum: bara are mereu inaltimea celui mai lung, deci
   scena de deasupra nu se redimensioneaza la fiecare pas. Cititorul de ecran are textul lui, mai jos */
function Stack({ items, index, className }: { items: ReactNode[]; index: number; className: string }) {
  return (
    <div aria-hidden className={cn('p3-stack', className)}>
      {items.map((x, i) => <div key={i} data-current={i === index || undefined}>{x}</div>)}
    </div>
  );
}

/* pe telefon bara mananca din imagine: cel mult trei propozitii (o nota = o propozitie), alese de motor dupa greutate, siguranta intai */
const PHONE_NOTES = 3;

export interface StepBarProps {
  no: string;
  /** corp inalt; firma poate cere prinderea de perete si la unul mai scund, iar atunci nu i se spune „Corp inalt” */
  tall: boolean;
  /** corp facut dupa regulile de constructie ale firmei: confirmatul se numeste eurosurub 7 × 50 */
  own?: boolean;
  /** sertarele lui din placa stau pe glisiere ascunse */
  under?: boolean;
  formatMm: (v: number) => string;
  views: readonly StepView[];
  index: number;
  compact: boolean;
  /** pasii merg singuri, unul dupa altul; porneste doar la apasare */
  playing: boolean;
  onPlay: () => void;
  onGo: (index: number) => void;
  onClose: () => void;
}

/** celelalte cote ale unei note, una dupa alta: la colt, plinta din profil are cate o bucata pe brat */
const cutsOf = (params: Record<string, number> | undefined, formatMm: (v: number) => string): string => Object.entries(params ?? {}).flatMap(([key, v]) => (key === 'mm' ? [] : [formatMm(v)])).join(' + ');

/* Productie — bara montajului pas cu pas: inainte / inapoi, „Arata singur”, numele pasului, piesele si feroneria lui, ce trebuie stiut */
export function StepBar({ no, tall, own = false, under = false, formatMm, views, index, compact, playing, onPlay, onGo, onClose }: StepBarProps) {
  const t = useTranslations('Production3d.steps'), id = useId();
  const bar = useRef<HTMLDivElement>(null), next = useRef<HTMLButtonElement>(null);
  /* sagetile merg din prima: butonul „Pasul urmator” primeste focusul la intrare */
  useEffect(() => { next.current?.focus({ preventScroll: true }); }, []);
  /* pe un telefon scund sau tinut pe lat bara ar incepe sub marginea ecranului: pagina se deruleaza doar cat sa se vada toata */
  useEffect(() => { bar.current?.scrollIntoView?.({ block: 'nearest' }); }, [compact]);
  const go = (to: number) => { if (to >= 0 && to < views.length) onGo(to); };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return;
    e.preventDefault();
    go(index + (e.key === 'ArrowRight' ? 1 : -1));
  };
  const fitting = (kind: production.HardwareKind, count: number) => (own && kind === 'CONFIRMAT' ? t('own.hardware.CONFIRMAT', { count }) : under && kind === 'RUNNER' ? t('own.hardware.RUNNER', { count }) : t(`hardware.${kind}`, { count }));
  const texts = views.map(({ step, pieces, boards }, i) => ({
    count: t('count', { n: i + 1, total: views.length }),
    title: t(`titles.${step.title}`),
    /* glisierele se cumpara si se pun perechi */
    parts: [pieces.length ? t('pieces', { count: boards, list: pieces.join(', ') }) : '', step.hardware.map((h) => fitting(h.kind, h.kind === 'RUNNER' ? Math.ceil(h.count / 2) : h.count)).join(', ')].filter(Boolean).join(' · '),
    notes: (compact ? production.heaviestNotes(step.notes, PHONE_NOTES) : step.notes).map((n) => t(`notes.${n}`, { mm: formatMm(step.params?.[n]?.mm ?? 0), cut: cutsOf(step.params?.[n], formatMm), tall: tall ? 'yes' : 'no' })).join(' '),
  }));
  const now = texts[index], first = index === 0, last = index === views.length - 1;
  /* la capete butonul ramane cu focus (nu „disabled”), altfel sagetile n-ar mai merge */
  const step = (to: number, off: boolean) => ({ type: 'button' as const, 'aria-disabled': off || undefined, onClick: () => go(to), className: chip(false, compact) });
  const PlayIcon = playing ? Pause : Play, play = t(playing ? 'stop' : 'play');
  return (
    <div ref={bar} role="group" aria-label={t('label', { no })} onKeyDown={onKeyDown} data-testid="production3d-steps-bar" data-compact={compact || undefined} className="p3-steps">
      <span className="p3-steps-dots" aria-hidden>{views.map((_, i) => <i key={i} data-done={i <= index || undefined} />)}</span>
      <div className="p3-steps-walk">
        <button {...step(index - 1, first)} aria-label={t('previous')} title={t('previous')} data-testid="production3d-step-previous"><ChevronLeft aria-hidden /></button>
        {compact
          ? <Stack index={index} className="p3-steps-name" items={texts.map((x) => <><span>{x.count}</span><span>{x.title}</span></>)} />
          : <span aria-hidden className="p3-steps-count">{now.count}</span>}
        <button ref={next} {...step(index + 1, last)} aria-label={t('next')} title={t('next')} aria-describedby={id} data-testid="production3d-step-next"><ChevronRight aria-hidden /></button>
        <button type="button" className={chip(playing, compact)} onClick={onPlay} aria-label={play} title={play} data-testid="production3d-steps-play"><PlayIcon aria-hidden />{!compact && <span>{play}</span>}</button>
      </div>
      <Stack index={index} className="p3-steps-text" items={texts.map((x) => (
        <>
          {(!compact || x.parts) && <p>{!compact && <b>{x.title}</b>}{!compact && x.parts && ' · '}<span>{x.parts}</span></p>}
          {x.notes && <p>{x.notes}</p>}
        </>
      ))} />
      {/* cat merg singuri, pasii nu se mai citesc unul peste altul; la oprire se citeste cel de acum */}
      <p id={id} className="sr-only" aria-live={playing ? 'off' : 'polite'} aria-atomic="true">{[`${now.count}: ${now.title}`, now.parts, now.notes].filter(Boolean).join('. ')}</p>
      <button type="button" className={chip(false, compact)} onClick={onClose} aria-label={t('close')} title={t('close')} data-testid="production3d-steps-close"><X aria-hidden /></button>
    </div>
  );
}
