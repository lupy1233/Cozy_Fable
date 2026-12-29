'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Link } from '@/i18n/routing';
import { Photo } from '@/components/media/photo';
import { INSPIRATION_PINS } from '@/lib/inspiration';
import { cn } from '@/lib/utils';
import styles from './real-furniture.module.css';
import { LandingSection, SECTION_LEAD, SECTION_TITLE } from './section';

type Print = { id: string; shape: 'tall' | 'wide'; width: number; height: number; small: readonly number[]; focus?: string };

// Cele patru care stau bine impreuna: alb, negru cu alama, greige, stejar. Toate patru vin mici pe telefon (biblioteca
// roz-verde are doar originalul de 480 KB). `small` = variantele mai mici pe care le are deja gazda pozelor (fisier-p-500 ...).
const PRINTS: readonly Print[] = [
  { id: 'kitchen-island-chevron', shape: 'tall', width: 962, height: 1442, small: [500, 800] },
  { id: 'kitchen-black-gold', shape: 'wide', width: 1029, height: 722, small: [] },
  { id: 'living-stone-tv', shape: 'wide', width: 1333, height: 889, small: [500, 800, 1080] },
  { id: 'dressing-walkin-oak', shape: 'tall', width: 940, height: 1409, small: [500, 800] },
];

// latimea adevarata a pozei in print, fara margini: un telefon cu ecran de 3x ia tot varianta de 500px, nu pe cea de 800
const SIZES = '(min-width: 1152px) 330px, (min-width: 640px) calc(33vw - 44px), calc(50vw - 34px)';

/** „poza.png 962w” plus „poza-p-500.png 500w” si celelalte variante mici ale gazdei */
export function srcSet(src: string, { width, small }: Pick<Print, 'width' | 'small'>): string {
  const at = src.lastIndexOf('.');
  return [...small.map((w) => `${src.slice(0, at)}-p-${w}${src.slice(at)} ${w}w`), `${src} ${width}w`].join(', ');
}

// si pozele duc la idei, dar in pagina e un singur link: suprafata lui trece peste printuri
const OVER_PRINTS = "after:absolute after:inset-x-0 after:bottom-0 after:top-28 after:content-['']";

// „Inspiratie din proiecte reale”: singurul loc din pagina cu fotografii, nu cu imagini 3D. id="idei"
// Pozele stau pe alta gazda (lib/inspiration.ts). Daca una nu vine, printul ramane cu numele lui; daca nu vine
// niciuna, dispare sectiunea intreaga, nu raman rame goale.
export function RealFurniture() {
  const t = useTranslations('LandingV2.real');
  const [failed, setFailed] = useState<readonly string[]>([]);
  if (failed.length === PRINTS.length) return null;
  return (
    <LandingSection id="idei" labelledBy="real-title" top="none" bottom="none" className="scroll-mt-28" wrapClassName="relative">
      <div className="sm:flex sm:items-end sm:justify-between sm:gap-10">
        <div>
          <h2 id="real-title" className={SECTION_TITLE}>
            {t('title')}
          </h2>
          <p className={cn(SECTION_LEAD, 'mt-1.5 lg:mt-3')}>{t('body')}</p>
        </div>
        <Link href="/inspiration" className={cn('quiet-link -mb-2.5 hidden shrink-0 text-base sm:inline-flex', OVER_PRINTS)}>
          {t('cta')}
        </Link>
      </div>
      <div className={cn('mt-6 lg:mt-10', styles.prints)}>
        {PRINTS.map((print) => {
          const src = INSPIRATION_PINS.find((pin) => pin.id === print.id)?.img;
          if (!src) return null;
          return (
            <figure key={print.id} className={cn(styles.print, styles[print.shape])}>
              <div className={styles.image}>
                <Photo
                  src={src}
                  srcSet={srcSet(src, print)}
                  sizes={SIZES}
                  width={print.width}
                  height={print.height}
                  loading="lazy"
                  decoding="async"
                  alt=""
                  onFail={() => setFailed((before) => (before.includes(print.id) ? before : [...before, print.id]))}
                />
              </div>
              <figcaption className={styles.caption}>{t(`pins.${print.id}`)}</figcaption>
            </figure>
          );
        })}
      </div>
      <Link href="/inspiration" className={cn('quiet-link mt-3 text-base sm:hidden', OVER_PRINTS)}>
        {t('cta')}
      </Link>
    </LandingSection>
  );
}
