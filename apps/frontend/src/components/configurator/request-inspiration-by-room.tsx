'use client';

import { ImageOff } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { InspirationPhotoDto, RequestInspirationPhotoDto, RoomType } from '@marketplace/shared';
import { Card } from '@/components/ui/card';
import { ContactSafeText } from '@/components/ui/contact-safe-text';
import { LoadingRegion, Skeleton } from '@/components/ui/skeleton';
import { useInspirationByIds } from '@/hooks/use-inspiration';
import { cn } from '@/lib/utils';

// E-client-34: pozele de inspiratie alese pe o cerere, GRUPATE pe camere, cu notita
// clientului. Inlocuieste banda veche de thumbnails pe detaliul clientului, al marketplace-ului
// (pre-claim, notite mascate) si pe fisa de lucru (post-claim). `rooms` are aceeasi ordine ca
// RoomSpecCard de pe pagina: numarul camerei = ancora #room-{index}. La client (audience) notita e „a ta”, camerele nu
// au numar, iar la o singura camera titlul ei nu se mai repeta.

type Audience = 'company' | 'client';

interface Entry {
  photo: RequestInspirationPhotoDto;
  info: InspirationPhotoDto | undefined;
}

function PhotoCard({ entry, audience }: { entry: Entry; audience: Audience }) {
  const t = useTranslations('Inspiration');
  const { info, photo } = entry;
  const forClient = audience === 'client';
  const small = forClient ? 'text-ui' : 'text-micro uppercase tracking-wide';
  return (
    <Card as="li" padding="none" className="flex flex-col overflow-hidden">
      {info ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={info.imageUrl ?? ''} alt={info.title} loading="lazy" className="aspect-[4/3] w-full object-cover" />
      ) : (
        <div className="grid aspect-[4/3] w-full place-items-center bg-surface-2 text-muted-foreground">
          <span className="flex flex-col items-center gap-1 text-xs">
            <ImageOff className="h-5 w-5" aria-hidden />
            {t('imageUnavailable')}
          </span>
        </div>
      )}
      {info && (
        <span className={cn('block', forClient ? 'px-4 py-3 text-sm font-medium leading-snug' : 'truncate px-3 py-2 text-meta')}>
          {info.title}
          <span className={cn('block truncate font-normal text-muted-foreground', small, forClient && 'mt-0.5')}>{info.company.name}</span>
        </span>
      )}
      {photo.note && (
        <blockquote className={cn('mb-3 border-l-2 border-walnut/40 text-sm', forClient ? 'mx-4 pl-3' : 'mx-3 pl-2')}>
          <span className={cn('block text-muted-foreground', small)}>{t(forClient ? 'noteLabel' : 'clientNote')}</span>
          <ContactSafeText text={photo.note} />
        </blockquote>
      )}
    </Card>
  );
}

function PhotoList({ entries, audience }: { entries: Entry[]; audience: Audience }) {
  // la client pozele umplu randul: una, doua sau patru stau cate doua
  const pairs = audience === 'client' && (entries.length <= 2 || entries.length === 4);
  return (
    <ul className={cn('grid gap-3 sm:grid-cols-2', !pairs && 'lg:grid-cols-3')}>
      {entries.map((entry) => (
        <PhotoCard key={entry.photo.photoId} entry={entry} audience={audience} />
      ))}
    </ul>
  );
}

export function RequestInspirationByRoom({
  photos,
  rooms,
  audience = 'company',
}: {
  photos: RequestInspirationPhotoDto[];
  rooms: { id: string; roomType: RoomType }[];
  // cine citeste: firma (piata, fisa de lucru) sau clientul (pagina cererii lui)
  audience?: Audience;
}) {
  const t = useTranslations('Inspiration');
  const tc = useTranslations('Configurator');
  const query = useInspirationByIds(photos.map((p) => p.photoId));

  if (photos.length === 0) return null;

  if (query.isPending) {
    return (
      <section className="flex flex-col gap-2" aria-labelledby="request-inspiration-heading">
        <h2 id="request-inspiration-heading" className="font-serif text-xl">
          {t('requestSection')}
        </h2>
        <LoadingRegion className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: Math.min(photos.length, 3) }, (_, i) => (
            <Skeleton key={i} className="aspect-[4/3] w-full rounded-xl" />
          ))}
        </LoadingRegion>
      </section>
    );
  }

  const byId = new Map((query.data ?? []).map((p) => [p.id, p]));
  // poza retrasa din galerie: ramane doar daca are notita (ca sa nu se piarda ce a scris clientul)
  const entries: Entry[] = photos
    .map((photo) => ({ photo, info: byId.get(photo.photoId) }))
    .filter((e) => e.info !== undefined || !!e.photo.note);
  if (entries.length === 0) return null;

  const roomIndex = new Map(rooms.map((r, i) => [r.id, i]));
  const byRoom = rooms.map(() => [] as Entry[]);
  const general: Entry[] = [];
  for (const e of entries) {
    const idx = e.photo.requestRoomId ? roomIndex.get(e.photo.requestRoomId) : undefined;
    if (idx === undefined) general.push(e);
    else byRoom[idx].push(e);
  }
  const forClient = audience === 'client';
  const grouped = byRoom.some((list) => list.length > 0) && !(forClient && rooms.length === 1);

  return (
    <section className="flex flex-col gap-3" aria-labelledby="request-inspiration-heading">
      <h2 id="request-inspiration-heading" className="font-serif text-xl">
        {t('requestSection')}
      </h2>
      {/* cereri vechi / nicio poza legata de camera: o singura lista, fara titluri de grup */}
      {!grouped && <PhotoList entries={[...byRoom.flat(), ...general]} audience={audience} />}
      {grouped &&
        byRoom.map((list, i) =>
          list.length === 0 ? null : (
            <div key={rooms[i].id} className="flex flex-col gap-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-medium">
                  {forClient
                    ? tc(`rooms.type.${rooms[i].roomType}`)
                    : t('requestRoomHeading', { index: i + 1, room: tc(`rooms.type.${rooms[i].roomType}`) })}
                </h3>
                <a href={`#room-${i + 1}`} className={forClient ? 'quiet-link text-sm' : 'text-sm text-walnut underline-offset-2 hover:underline'}>
                  {t('seeRoom')}
                </a>
              </div>
              <PhotoList entries={list} audience={audience} />
            </div>
          ),
        )}
      {grouped && general.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="font-medium">{t('requestGeneral')}</h3>
          <PhotoList entries={general} audience={audience} />
        </div>
      )}
    </section>
  );
}
