'use client';

import type { InfoContentRef } from '@marketplace/shared';
import { Check, Info, Minus, Undo2, Wallet } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';

// Cum arata un raspuns: poza pe fond cald sus, cuvintele dedesubt, pe alb. Alesul are contur de nuc de 2px,
// bifa plina si fondul cuvintelor in nuc deschis — trei semne, nu doar o culoare.
const FACE = {
  on: 'shadow-[0_0_0_2px_hsl(var(--walnut))]',
  off: 'shadow-[0_0_0_1px_hsl(var(--border)),0_1px_2px_rgba(46,33,20,0.05)] hover:shadow-[0_0_0_1px_hsl(var(--border-2)),0_10px_24px_-12px_rgba(46,33,20,0.2)]',
};

// indicator de selectie (rotund = una, patrat = mai multe), in coltul din stanga sus
function Mark({ selected, multi }: { selected: boolean; multi?: boolean }) {
  return (
    <span
      className={cn(
        'pointer-events-none absolute left-2.5 top-2.5 grid h-[22px] w-[22px] place-items-center border-2 transition-colors',
        multi ? 'rounded-md' : 'rounded-full',
        selected ? 'border-walnut bg-walnut' : 'border-border-2 bg-surface/90',
      )}
    >
      {selected && <Check className="h-3.5 w-3.5 text-on-walnut" strokeWidth={3} />}
    </span>
  );
}

// (i): cercul se vede de 28px, tinta de atins are 44px
const INFO_TARGET =
  'absolute right-0 top-0 grid h-11 w-11 place-items-center rounded-full text-ink-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-walnut [&>span]:hover:bg-walnut-soft [&>span]:hover:text-walnut-deep';
const INFO_DOT = 'grid h-7 w-7 place-items-center rounded-full bg-surface/90 shadow-sm transition-colors';

// PlayingCard — cardul de raspuns al configuratorului, in stil "carte de joc":
// fata = ilustratie + eticheta; butonul Info (dreapta-sus) arata detaliile,
// spatele = descriere, avantaje/dezavantaje si pret mediu (daca exista).
// Selectia se face doar pe fata; spatele are buton de revenire.
// Fetele pastreaza aceeasi latime; o rotatie la 90 de grade producea o dunga alba.
export function PlayingCard({
  selected,
  onSelect,
  multi,
  title,
  sub,
  visual,
  info,
  recommended,
  disabled,
  className,
}: {
  selected: boolean;
  onSelect: () => void;
  multi?: boolean;
  title: React.ReactNode;
  sub?: React.ReactNode;
  visual: React.ReactNode;
  info?: InfoContentRef;
  recommended?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const t = useTranslations('Configurator');
  const ct = useTranslations();
  const [flipped, setFlipped] = useState(false);
  const infoButton = useRef<HTMLButtonElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const previousFace = useRef(flipped);
  useLayoutEffect(() => {
    if (previousFace.current === flipped) return;
    previousFace.current = flipped;
    (flipped ? backButton : infoButton).current?.focus({ preventScroll: true });
  }, [flipped]);

  const has = (key: string) => ct.has(`Configurator.${key}`);
  const pros = (info?.prosKeys ?? []).filter(has);
  const cons = (info?.consKeys ?? []).filter(has);
  const showPrice = Boolean(info?.priceHintKey && has(info.priceHintKey));

  return (
    // j1: pe telefon cartonasele stau cate doua pe rand; inaltimea lor o da grila (--card-h), dupa cat text au
    <div data-choice-card className={cn('relative h-[var(--card-h,15rem)] rounded-xl bg-surface sm:h-72', disabled && 'pointer-events-none opacity-50', className)}>
      <div className="relative h-full w-full">
        {/* FATA */}
        {!flipped && (
          <div
            data-choice-face="front"
            className={cn(
              'absolute inset-0 flex flex-col overflow-hidden rounded-xl bg-surface transition-shadow animate-[choiceCardIn_150ms_ease-out] motion-reduce:animate-none',
              selected ? FACE.on : FACE.off,
            )}
          >
            <button
              type="button"
              disabled={disabled}
              onClick={onSelect}
              aria-pressed={selected}
              className="flex h-full w-full flex-col text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-walnut"
            >
              {/* poza ia tot locul ramas deasupra cuvintelor */}
              <span className={cn('picture-ground relative block min-h-0 w-full flex-1', selected ? 'text-walnut' : 'text-muted-foreground')}>
                <span className="absolute inset-x-3 bottom-1.5 top-3 sm:inset-x-6 sm:bottom-2.5 sm:top-5 [&_svg]:h-full [&_svg]:w-full">{visual}</span>
              </span>
              {/* pretul orientativ e decorativ aici (acelasi text e pe spate) */}
              <span className={cn('flex w-full flex-col gap-0.5 px-3 pb-3 pt-2.5 transition-colors sm:px-4 sm:pb-3.5', selected && 'bg-walnut-soft')}>
                <span className="text-sm font-semibold leading-snug">{title}</span>
                {sub && <span className={cn('text-xs', selected ? 'text-ink-2' : 'text-muted-foreground')}>{sub}</span>}
                {showPrice && (
                  <span aria-hidden className="pt-0.5 text-xs font-medium tabular-nums text-ink-2">
                    {t(info!.priceHintKey!)}
                  </span>
                )}
              </span>
            </button>

            <Mark selected={selected} multi={multi} />

            {recommended && (
              <span className="pointer-events-none absolute left-10 top-2.5 flex h-[22px] items-center rounded-full bg-sage-soft px-2 text-xs font-medium text-ink-2 shadow-sm">
                {t('info.recommended')}
              </span>
            )}

            {info && (
              <button
                ref={infoButton}
                type="button"
                onClick={() => setFlipped(true)}
                // m1 (etapa 12): numele spune a cui optiune e (ca la cartonasele mici)
                aria-label={typeof title === 'string' ? t('info.showInfoFor', { option: title }) : t('info.showInfo')}
                className={INFO_TARGET}
              >
                <span className={INFO_DOT}>
                  <Info aria-hidden className="h-4 w-4" />
                </span>
              </button>
            )}
          </div>
        )}

        {/* SPATE */}
        {info && flipped && (
          <div
            data-choice-face="details"
            className="absolute inset-0 flex flex-col overflow-hidden rounded-xl bg-surface shadow-[0_0_0_1px_hsl(var(--walnut)/0.45),0_10px_24px_-12px_rgba(46,33,20,0.2)] animate-[choiceCardIn_150ms_ease-out] motion-reduce:animate-none"
          >
            <div className="flex items-center justify-between gap-1 border-b border-border pl-3 sm:pl-4">
              <h4 className="py-1.5 text-sm font-semibold leading-snug">{has(info.titleKey) ? t(info.titleKey) : title}</h4>
              <button
                ref={backButton}
                type="button"
                onClick={() => setFlipped(false)}
                aria-label={t('info.hideInfo')}
                tabIndex={flipped ? 0 : -1}
                className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink-2 transition-colors hover:bg-walnut-soft hover:text-walnut-deep focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-walnut"
              >
                <Undo2 aria-hidden className="h-4 w-4" />
              </button>
            </div>
            {/* fara paragraful introductiv (feedback PO F3): doar pros/cons.
                Coloana cu "Fisa cererii" ingusteaza cardul, deci textul lung
                deruleaza in loc sa fie taiat */}
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-2 text-xs sm:px-4 sm:text-ui">
              <div className="flex min-h-full flex-col justify-center gap-1.5">
                {pros.map((k) => (
                  <span key={k} className="flex items-start gap-1.5">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sage" />
                    <span>{t(k)}</span>
                  </span>
                ))}
                {cons.map((k) => (
                  <span key={k} className="flex items-start gap-1.5">
                    <Minus className="mt-0.5 h-3.5 w-3.5 shrink-0 text-crimson" />
                    <span>{t(k)}</span>
                  </span>
                ))}
              </div>
            </div>
            {showPrice && (
              <div className="flex flex-col gap-0.5 bg-surface-2 px-3 py-2 text-xs sm:px-4">
                <div className="flex items-center gap-2">
                  <Wallet aria-hidden className="h-3.5 w-3.5 shrink-0 text-walnut max-sm:hidden" />
                  <span className="text-muted-foreground max-sm:sr-only">{t('info.avgPrice')}:</span>
                  <span className="font-medium tabular-nums">{t(info.priceHintKey!)}</span>
                </div>
                {/* c12-1: metrul liniar e explicat si pe spatele cartonasului (verificarea in browser) */}
                {/m liniar|linear metre/.test(t(info.priceHintKey!)) && (
                  <span data-linear-metre-note className="text-xs text-muted-foreground">
                    {t('info.linearMetreShort')}
                  </span>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// Cartonas compact cu poza pentru intrebarile secundare ale unui ecran (design
// 2026-11: fara pastile). Aceeasi informatie ca pastila de dinainte: eticheta,
// "Recomandat" si butonul Info, care deschide dialogul de detalii (cardul e prea
// mic pentru spatele cu avantaje). Numele accesibil al butonului ramane
// "eticheta [Recomandat]"; pretul e decorativ (il citeste dialogul de detalii).
export function CompactChoiceCard({
  selected,
  onSelect,
  multi,
  title,
  visual,
  recommended,
  price,
  onInfo,
  infoLabel,
}: {
  selected: boolean;
  onSelect: () => void;
  multi?: boolean;
  title: React.ReactNode;
  visual: React.ReactNode;
  recommended?: boolean;
  price?: string;
  onInfo?: () => void;
  infoLabel?: string;
}) {
  const t = useTranslations('Configurator');
  return (
    <div className={cn('relative flex overflow-hidden rounded-xl bg-surface transition-shadow', selected ? FACE.on : FACE.off)}>
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        className="flex min-h-36 w-full flex-col text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-walnut"
      >
        <span
          className={cn(
            'picture-ground flex h-24 w-full items-center justify-center px-3 pb-1.5 pt-3 [&_svg]:h-full [&_svg]:w-auto',
            selected ? 'text-walnut' : 'text-muted-foreground',
          )}
        >
          {visual}
        </span>
        <span className={cn('flex w-full flex-1 flex-col items-start gap-1 px-3 pb-3 pt-2.5 transition-colors', selected && 'bg-walnut-soft')}>
          <span className="text-sm font-semibold leading-snug">{title}</span>
          {recommended && (
            <span className="rounded-full bg-sage-soft px-2 py-0.5 text-xs font-medium text-ink-2">{t('info.recommended')}</span>
          )}
          {price && (
            <span aria-hidden className="text-xs font-medium tabular-nums text-ink-2">
              {price}
            </span>
          )}
        </span>
      </button>

      <Mark selected={selected} multi={multi} />

      {onInfo && (
        <button type="button" onClick={onInfo} aria-label={infoLabel ?? t('info.showInfo')} className={INFO_TARGET}>
          <span className={INFO_DOT}>
            <Info aria-hidden className="h-4 w-4" />
          </span>
        </button>
      )}
    </div>
  );
}
