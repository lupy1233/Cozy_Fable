'use client';

import type { RoomType } from '@marketplace/shared';
import { ArrowRight, Images, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, type MouseEvent } from 'react';
import { PictureCard } from '@/components/media/picture-card';
import { SafeRender } from '@/components/media/render-picture';
import { PictureChip, RoomCover, roomSource } from '@/components/media/room-cover';
import { Link, useRouter } from '@/i18n/routing';
import { cn } from '@/lib/utils';
import { ROOM_FILTERS, shortRoom } from './idea-filters';

// Caietul fara nicio fotografie publicata (asa e la inceput): o spune, apoi lasa omul sa plece de la camera lui.
// Cele sapte camere sunt imagini de exemplu, cu eticheta; una aleasa intra in cererea noua, ca pe prima pagina.

const FORM = '/requests/new';

export function NothingPublished({ first, mayRequest }: { first: RoomType | null; mayRequest: boolean }) {
  const t = useTranslations('Inspiration.none');
  const tc = useTranslations('Configurator.rooms.type');
  const tx = useTranslations('Requests.cover');
  const router = useRouter();
  const [leaving, setLeaving] = useState<RoomType | null>(null);

  const lead = first ?? ROOM_FILTERS[0];
  const rooms = [lead, ...ROOM_FILTERS.filter((r) => r !== lead)];
  const source = roomSource(ROOM_FILTERS);

  const start = async (e: MouseEvent, room: RoomType) => {
    // fila noua, fereastra noua: legatura obisnuita
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (leaving) return;
    setLeaving(room);
    try {
      // o cerere inceputa nu se atinge: atunci formularul intreaba de ea, ca de obicei
      const { handOverRooms } = await import('../../_components/landing/room-handover');
      await handOverRooms([room]);
    } catch {
      // camera nu a putut fi trecuta: formularul se deschide gol
    }
    router.push(FORM);
  };

  return (
    <div className="flex flex-col gap-10 sm:gap-14">
      <section aria-labelledby="none-title">
        <div className="mb-4 sm:mb-5">
          <h2 id="none-title" className="section-title">
            {t('title')}
          </h2>
          {mayRequest && <p className="page-lead mt-1.5">{t('body')}</p>}
        </div>
        <ul className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-5">
          {rooms.map((room, i) => {
            const name = shortRoom(tc(room));
            const picture = (
              <>
                <RoomCover
                  roomTypes={[room]}
                  size={i === 0 ? 'hero' : 'card'}
                  ratio="fill"
                  source={source}
                  single
                  priority={i === 0}
                  sizes={i === 0 ? '(max-width: 767px) 100vw, 542px' : i > 4 ? '(max-width: 767px) 50vw, 542px' : '(max-width: 767px) 50vw, 261px'}
                  className="rounded-none"
                />
                {i === 0 && source === 'auto' && <PictureChip className="absolute left-3 top-3">{tx('example')}</PictureChip>}
                {/* numele sta pe hartie, nu direct pe poza */}
                <span
                  className={cn(
                    'absolute bottom-0 left-0 flex max-w-[calc(100%-12px)] items-center gap-2 rounded-tr-xl bg-surface font-serif',
                    i === 0 ? 'py-3 pl-4 pr-5 text-xl md:pl-5 md:text-2xl' : 'py-2 pl-3 pr-3.5 text-base md:pl-4 md:text-lg',
                  )}
                >
                  <span className="truncate">{name}</span>
                  {mayRequest &&
                    (leaving === room ? (
                      <Loader2 aria-hidden className="size-4 shrink-0 animate-spin text-walnut" />
                    ) : (
                      <ArrowRight aria-hidden className="size-4 shrink-0 text-walnut" />
                    ))}
                </span>
              </>
            );
            const look = cn(
              'relative block overflow-hidden rounded-xl bg-surface-3 shadow',
              i === 0 ? 'h-[232px] md:h-full md:min-h-[360px]' : i > 4 ? 'h-[136px] md:h-[220px]' : 'h-[136px] md:h-[190px]',
            );
            return (
              <li key={room} className={cn(i === 0 && 'col-span-2 md:row-span-2', i > 4 && 'md:col-span-2')}>
                {mayRequest ? (
                  <Link
                    href={FORM}
                    aria-label={t('start', { room: name })}
                    aria-busy={leaving === room || undefined}
                    onClick={(e) => void start(e, room)}
                    className={cn(look, 'lift-card outline-none focus-visible:ring-2 focus-visible:ring-walnut focus-visible:ring-offset-2 focus-visible:ring-offset-background')}
                  >
                    {picture}
                  </Link>
                ) : (
                  <div className={look}>{picture}</div>
                )}
              </li>
            );
          })}
        </ul>
        {mayRequest && (
          <p className="mt-5 flex items-start gap-3 text-pretty text-sm text-ink-2 sm:items-center">
            <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-walnut-soft text-walnut">
              <Images className="size-5" />
            </span>
            <span>
              <span className="font-semibold">{t('ownTitle')}</span> {t('ownBody')}
            </span>
          </p>
        )}
      </section>

      <ul className="grid gap-4 sm:grid-cols-2 lg:gap-5">
        <PictureCard
          as="li"
          href="/studio"
          title={t('studioTitle')}
          line={t('studioBody')}
          pictureClassName="aspect-[2/1]"
          picture={
            <SafeRender
              name="studio-phone"
              alt=""
              sizes="(max-width: 639px) 100vw, 542px"
              // doar camera din mijlocul ecranului, fara butoanele aplicatiei
              className="lift-photo scale-[1.08] object-[50%_47%]"
              fallback={<RoomCover roomTypes={['LIVING']} size="card" ratio="fill" single />}
            />
          }
        />
        <PictureCard
          as="li"
          href="/sketch-guide"
          title={t('guideTitle')}
          line={t('guideBody')}
          pictureClassName="aspect-[2/1]"
          picture={
            <SafeRender
              name="kitchen-sketch"
              alt=""
              sizes="(max-width: 639px) 100vw, 542px"
              className="lift-photo"
              fallback={<RoomCover roomTypes={['KITCHEN']} size="card" ratio="fill" single />}
            />
          }
        />
      </ul>
    </div>
  );
}
