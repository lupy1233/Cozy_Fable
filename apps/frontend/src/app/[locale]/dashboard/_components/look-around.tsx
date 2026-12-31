'use client';

import type { InspirationPhotoDto, RoomType } from '@marketplace/shared';
import { useTranslations } from 'next-intl';
import { useId, type ReactNode } from 'react';
import { INSPIRATION_ROOM_TYPES } from '@/components/configurator/inspiration-room-types';
import { PhotoCollage } from '@/components/media/photo-collage';
import { pictureSlot } from '@/components/media/picture-slot';
import { SafeRender } from '@/components/media/render-picture';
import { coverRooms, RoomCover, roomSource } from '@/components/media/room-cover';
import { useInspiration } from '@/hooks/use-inspiration';
import { Link } from '@/i18n/routing';
import { cn } from '@/lib/utils';

// Ce poate face clientul fara nicio graba: idei pentru camera lui si Studio 3D („Cât aștepți”), iar pentru contul nou,
// cele sapte camere din Caietul de idei.

export function HomeSection({ title, href, link, children }: { title: ReactNode; href?: string; link?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <div className="mb-3 flex min-h-11 items-center justify-between gap-4 sm:mb-4">
        <h2 id={id} className="section-title min-w-0">
          {title}
        </h2>
        {href && (
          <Link href={href} className="quiet-link shrink-0 text-sm">
            {link}
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

function LookTile({ href, picture, title, hint }: { href: string; picture: ReactNode; title: string; hint: string }) {
  return (
    <li className="flex min-w-0">
      <Link href={href} className="lift-card flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl bg-surface shadow sm:flex-row">
        <span className={cn(pictureSlot, 'block aspect-[3/2] sm:aspect-auto sm:min-h-[176px] sm:w-1/2 sm:shrink-0')}>{picture}</span>
        <span className="flex min-w-0 flex-col gap-0.5 p-3 sm:justify-center sm:gap-1.5 sm:p-6">
          <span className="text-lead font-semibold sm:font-serif sm:text-xl sm:font-normal sm:leading-tight">{title}</span>
          <span className="text-pretty text-ui text-muted-foreground sm:text-sm">{hint}</span>
        </span>
      </Link>
    </li>
  );
}

const withPicture = (photos: InspirationPhotoDto[] | undefined) => (Array.isArray(photos) ? photos.filter((p) => p.imageUrl) : []);

export function LookAround({ title, roomTypes }: { title: string; roomTypes: readonly RoomType[] }) {
  const t = useTranslations('Dashboard.home');
  const tn = useTranslations('Nav');
  const ti = useTranslations('Inspiration');
  // intai idei pentru camera cererii; daca acolo nu e inca nicio poza, din tot Caietul (altfel legatura ar duce la o pagina goala)
  const wanted = coverRooms(roomTypes).find((r) => INSPIRATION_ROOM_TYPES.includes(r));
  const sameRoom = useInspiration({ roomType: wanted }, !!wanted);
  const matching = withPicture(sameRoom.data).filter((p) => p.roomType === wanted);
  const room = matching.length > 0 ? wanted : undefined;
  const any = useInspiration({}, !wanted || (sameRoom.isFetched && !room));
  const photos = room ? matching : withPicture(any.data);
  const settling = (!!wanted && sameRoom.isPending) || (!room && any.isPending);
  return (
    <HomeSection title={title} href="/inspiration/boards" link={ti('myBoards')}>
      <ul className="grid grid-cols-2 gap-3 sm:gap-4 lg:gap-5">
        <LookTile
          href={room ? `/inspiration?type=${room}` : '/inspiration'}
          title={tn('inspiration')}
          hint={t('ideasHint')}
          picture={
            settling ? null : (
              // lucrari adevarate ale firmelor: trei pe ecranul lat, una pe telefon
              <PhotoCollage
                photos={photos.map((p) => ({ url: p.imageUrl, title: '' }))}
                className="max-sm:grid-cols-1 max-sm:grid-rows-1 max-sm:[&>span:nth-child(n+2)]:hidden"
                fallback={<RoomCover roomTypes={['LIVING']} size="card" ratio="fill" single sizes="(max-width: 639px) 50vw, 280px" />}
              />
            )
          }
        />
        <LookTile
          href="/studio"
          title={tn('studio')}
          hint={t('studioHint')}
          picture={
            <SafeRender
              name="studio-phone"
              alt=""
              sizes="(max-width: 639px) 50vw, 280px"
              // doar camera din mijlocul ecranului, fara butoanele si marginile aplicatiei
              className="lift-photo scale-[1.08] object-[50%_46%]"
              fallback={<RoomCover roomTypes={['LIVING']} size="card" ratio="fill" single />}
            />
          }
        />
      </ul>
    </HomeSection>
  );
}

/** Cele sapte camere ale Caietului de idei, ca o pagina de album: o poza mare (bucataria) si sase mici langa ea */
export function RoomAlbum() {
  const t = useTranslations('Dashboard.home');
  const tc = useTranslations('Configurator.rooms.type');
  const source = roomSource(INSPIRATION_ROOM_TYPES);
  return (
    <HomeSection title={t('ideasByRoom')} href="/inspiration" link={t('ideasAll')}>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4 md:grid-cols-5 lg:gap-5">
        {INSPIRATION_ROOM_TYPES.map((room, i) => (
          <li key={room} className={cn(i === 0 && 'col-span-2 md:row-span-2')}>
            <Link
              href={`/inspiration?type=${room}`}
              className={cn(
                'lift-card relative block overflow-hidden rounded-xl shadow',
                i === 0 ? 'h-[200px] sm:h-[150px] md:h-full' : 'h-[124px] sm:h-[150px] md:h-[132px] lg:h-[150px]',
              )}
            >
              <RoomCover
                roomTypes={[room]}
                size="card"
                ratio="fill"
                source={source}
                single
                sizes={i === 0 ? '(max-width: 639px) 100vw, 430px' : '(max-width: 639px) 50vw, 206px'}
                className="rounded-none"
              />
              {/* numele sta pe hartie, nu direct pe poza */}
              <span className="absolute bottom-2.5 left-2.5 max-w-[calc(100%-20px)] truncate rounded-full bg-surface/95 px-3 py-1 text-sm font-medium shadow-sm">
                {tc(room).split(' / ')[0]}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </HomeSection>
  );
}
