'use client';

import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import type { StepView } from './assembly-view';
import { chip } from './chip';

/* textele tuturor pasilor stau in aceeasi celula si se vede doar cel de acum: bara are mereu inaltimea celui mai lung, deci
   scena de deasupra nu se redimensioneaza la fiecare pas. Cititorul de ecran are textul lui, mai jos */
function Stack({ items, index, className, cell }: { items: ReactNode[]; index: number; className: string; cell?: string }) {
  return (
    <div aria-hidden className={cn('grid min-w-0', className)}>
      {items.map((x, i) => <div key={i} className={cn('min-w-0 [grid-area:1/1]', cell, i !== index && 'invisible')} data-current={i === index || undefined}>{x}</div>)}
    </div>
  );
}

/* Productie — bara montajului pas cu pas: inainte / inapoi, numele pasului, piesele si feroneria lui, ce trebuie stiut */
export function StepBar({ no, views, index, compact, onGo, onClose }: { no: string; views: readonly StepView[]; index: number; compact: boolean; onGo: (index: number) => void; onClose: () => void }) {
  const t = useTranslations('Production3d.steps'), id = useId();
  const next = useRef<HTMLButtonElement>(null);
  /* sagetile merg din prima: butonul „Pasul urmator” primeste focusul la intrare */
  useEffect(() => { next.current?.focus({ preventScroll: true }); }, []);
  const go = (to: number) => { if (to >= 0 && to < views.length) onGo(to); };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return;
    e.preventDefault();
    go(index + (e.key === 'ArrowRight' ? 1 : -1));
  };
  const texts = views.map(({ step, pieces, boards }, i) => ({
    count: t('count', { n: i + 1, total: views.length }),
    title: t(`titles.${step.title}`),
    /* glisierele se cumpara si se pun perechi */
    parts: [pieces.length ? t('pieces', { count: boards, list: pieces.join(', ') }) : '', step.hardware.map((h) => t(`hardware.${h.kind}`, { count: h.kind === 'RUNNER' ? Math.ceil(h.count / 2) : h.count })).join(', ')].filter(Boolean).join(' · '),
    notes: step.notes.map((n) => t(`notes.${n}`)).join(' '),
  }));
  const now = texts[index], first = index === 0, last = index === views.length - 1;
  /* la capete butonul ramane cu focus (nu „disabled”), altfel sagetile n-ar mai merge */
  const step = (to: number, off: boolean) => ({ type: 'button' as const, 'aria-disabled': off || undefined, onClick: () => go(to), className: cn(chip(false, compact), 'shrink-0', off && 'cursor-not-allowed opacity-45 hover:bg-surface') });
  return (
    <div role="group" aria-label={t('label', { no })} onKeyDown={onKeyDown} data-testid="production3d-steps-bar" className={cn('flex items-center gap-x-3 gap-y-1.5 border-t border-border bg-surface px-2 py-1.5 text-xs', compact && 'flex-wrap gap-x-1.5')}>
      <div className={cn('flex items-center gap-1.5', compact && 'min-w-0 flex-1')}>
        <button {...step(index - 1, first)} aria-label={t('previous')} title={t('previous')} data-testid="production3d-step-previous"><ChevronLeft aria-hidden /></button>
        {compact
          ? <Stack index={index} className="flex-1 text-center leading-tight" cell="self-center" items={texts.map((x) => <><span className="block tabular-nums text-muted-foreground">{x.count}</span><span className="block font-semibold">{x.title}</span></>)} />
          : <span aria-hidden className="min-w-24 text-center font-medium tabular-nums">{now.count}</span>}
        <button ref={next} {...step(index + 1, last)} aria-label={t('next')} title={t('next')} aria-describedby={id} data-testid="production3d-step-next"><ChevronRight aria-hidden /></button>
      </div>
      <Stack index={index} className={cn('leading-snug', compact ? 'order-last w-full' : 'flex-1')} cell={compact ? undefined : 'self-center'} items={texts.map((x) => (
        <>
          {(!compact || x.parts) && <p>{!compact && <span className="font-semibold">{x.title}</span>}{!compact && x.parts && ' · '}<span className="text-muted-foreground">{x.parts}</span></p>}
          {x.notes && <p>{x.notes}</p>}
        </>
      ))} />
      <p id={id} className="sr-only" aria-live="polite" aria-atomic="true">{[`${now.count}: ${now.title}`, now.parts, now.notes].filter(Boolean).join('. ')}</p>
      <button type="button" className={cn(chip(false, compact), 'shrink-0')} onClick={onClose} aria-label={t('close')} title={t('close')} data-testid="production3d-steps-close"><X aria-hidden /></button>
    </div>
  );
}
