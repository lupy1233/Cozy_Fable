'use client';

import type { PartnerDto } from '@marketplace/shared';
import { useFormatter, useTranslations } from 'next-intl';
import { useId } from 'react';
import { PhotoCollage } from '@/components/media/photo-collage';
import { pictureSlot } from '@/components/media/picture-slot';
import { buttonVariants } from '@/components/ui/button';
import { StatusPill } from '@/components/ui/status-pill';
import { cn } from '@/lib/utils';

export type Work = { id: string; title: string; imageUrl: string };
/** lucrarile care se pot arata: doar cele cu fotografie */
export const worksOf = (partner: PartnerDto): Work[] =>
  partner.portfolio.flatMap((item, i) => (item.imageUrl ? [{ id: `${partner.id}-${i}`, title: item.title, imageUrl: item.imageUrl }] : []));

/** oras si judet identice (Bucuresti, Bucuresti) → o singura data */
export const placeOf = (partner: PartnerDto) => (partner.city === partner.county ? partner.city : `${partner.city}, ${partner.county}`);

// O firma: fotografiile lucrarilor ei, apoi cine e. Initiala, pe o placa de hartie prinsa de coltul pozei, e semnul ei
// (nu avem sigle in lista publica). Tot cardul e butonul „Vezi lucrările”; o firma fara poze nu are ce deschide.
export function PartnerCard({ partner, onOpen }: { partner: PartnerDto; onOpen: () => void }) {
  const t = useTranslations('Partners');
  const ti = useTranslations('Inspiration');
  const format = useFormatter();
  const nameId = useId();
  const works = worksOf(partner);
  const initial = partner.name.trim().charAt(0).toUpperCase();
  const made = [...new Set(works.map((w) => w.title.trim()).filter(Boolean))].join(', ');
  // fara poze: initiala mare; cu poze care nu se incarca, doar atat spune: firma are lucrari
  const plate = (
    <span className="picture-ground flex flex-col items-center justify-center gap-2 px-8 text-center">
      {works.length === 0 && (
        <span aria-hidden className="font-serif text-5xl leading-none text-walnut sm:text-6xl">
          {initial}
        </span>
      )}
      <span className="text-ui text-ink-2">{works.length === 0 ? t('noPhotos') : ti('imageUnavailable')}</span>
    </span>
  );

  return (
    <li
      aria-labelledby={nameId}
      className={cn('relative flex min-w-0 flex-col rounded-xl bg-surface shadow', works.length > 0 && 'lift-card')}
    >
      <div className={cn(pictureSlot, 'rounded-t-xl', works.length > 0 ? 'aspect-[3/2]' : 'aspect-[5/2] sm:aspect-[3/2]')}>
        <PhotoCollage photos={works.map((w) => ({ url: w.imageUrl, title: '' }))} fallback={plate} />
      </div>
      <div className="relative flex min-w-0 flex-1 flex-col p-4 sm:p-5">
        {works.length > 0 && (
          <span
            aria-hidden
            className="absolute -top-7 left-4 grid size-14 place-items-center rounded-lg border border-border bg-surface font-serif text-2xl text-walnut shadow-sheet sm:left-5"
          >
            {initial}
          </span>
        )}
        <div className="flex justify-end">
          <StatusPill tone="good">{t('verifiedPill')}</StatusPill>
        </div>
        <h2 id={nameId} className="heading-section mt-1.5 line-clamp-2 break-words">
          {partner.name}
        </h2>
        <p className="mt-1 text-sm text-ink-2">{placeOf(partner)}</p>
        <p className="text-ui text-muted-foreground">
          {t('memberSince', { date: format.dateTime(new Date(partner.memberSince), { year: 'numeric', month: 'long' }) })}
        </p>
        {made && <p className="mt-2.5 line-clamp-2 text-ui text-muted-foreground">{made}</p>}
        {works.length > 0 && (
          <div className="mt-auto pt-4">
            <button
              type="button"
              onClick={onOpen}
              aria-describedby={nameId}
              className={cn(buttonVariants({ variant: 'outline', size: 'lg' }), 'w-full after:absolute after:inset-0 after:rounded-xl')}
            >
              {t('seeWork', { count: works.length })}
            </button>
          </div>
        )}
      </div>
    </li>
  );
}
