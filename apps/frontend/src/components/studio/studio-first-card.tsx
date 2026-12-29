'use client';

import { Hand, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, type Ref } from 'react';
import { cn } from '@/lib/utils';

/* Prima vizita: nu o fereastra peste pagina, ci un cartonas sub camera model. Spune cele doua gesturi si se inchide singur la prima
   schimbare. Cine are cont isi gaseste aici desenele salvate (de exemplu camera facuta pe calculator, deschisa acum pe telefon). */

/* Pe un telefon scund, unde peste cartonas sta si „Vezi in camera ta”, cartonasul e cu un rand mai scurt: al doilea gest ramane doar
   pentru cititoarele de ecran (il arata oricum turul), iar camera desenata isi pastreaza locul. */
const SHORT = {
  line: 'max-lg:[@media(max-height:719.98px)]:group-has-[[data-ar-room]]/slot:sr-only',
  hand: 'max-lg:[@media(max-height:719.98px)]:group-has-[[data-ar-room]]/slot:size-8',
};

const line = 'inline-flex min-h-11 items-center justify-center rounded-md px-3 text-sm max-[359px]:px-2 max-[359px]:text-xs font-medium text-walnut-deep transition-colors hover:bg-walnut-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut';

export function StudioFirstCard({ ref, sample, signedIn, onEmpty, onDrafts, onTour, onClose, className }: {
  ref?: Ref<HTMLElement>;
  /** in camera e chiar camera model (nu un desen al omului) */
  sample: boolean;
  signedIn: boolean;
  onEmpty: () => void; onDrafts: () => void; onTour: () => void; onClose: () => void;
  className?: string;
}) {
  const t = useTranslations('Studio');
  const hand = useRef<HTMLSpanElement>(null), title = useId();
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    // mana arata gestul de cateva ori, apoi sta
    const play = hand.current?.animate?.([{ transform: 'translateX(-4px)' }, { transform: 'translateX(5px)' }, { transform: 'translateX(-4px)' }], { duration: 1600, iterations: 4, delay: 900, easing: 'ease-in-out' });
    return () => play?.cancel();
  }, []);
  return (
    <section ref={ref} aria-labelledby={title} data-testid="studio-first-card" className={cn('rounded-xl border border-border bg-surface/95 shadow-lg backdrop-blur-md motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2', className)}>
      <div className="relative flex items-center gap-3 py-2 pl-3 pr-3">
        <span aria-hidden className={cn('grid size-10 shrink-0 place-items-center rounded-full bg-walnut-soft text-walnut-deep max-[359px]:hidden', SHORT.hand)}>
          <span ref={hand}><Hand className="size-5" /></span>
        </span>
        <div className="min-w-0 flex-1 py-0.5">
          <h2 id={title} className="heading-card pr-9">
            <span className="[@media(pointer:coarse)]:hidden">{t('first.mouse')}</span>
            <span className="hidden [@media(pointer:coarse)]:inline">{t('first.touch')}</span>
          </h2>
          <p className={cn('mt-0.5 text-sm text-muted-foreground', SHORT.line)}>{t('first.orbit')}</p>
        </div>
        <button type="button" onClick={onClose} aria-label={t('tutorial.skipAll')} title={t('tutorial.skipAll')} className="absolute right-0.5 top-0.5 grid size-11 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut">
          <X aria-hidden className="size-5" />
        </button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-1 border-t border-border px-1 py-0.5">
        {sample ? <button type="button" onClick={onEmpty} className={line}>{t('first.empty')}</button> : <span />}
        {signedIn
          ? <button type="button" onClick={onDrafts} className={line}>{t('myDrafts')}</button>
          : <button type="button" onClick={onTour} className={line}>{t('first.tour')}</button>}
      </div>
    </section>
  );
}
