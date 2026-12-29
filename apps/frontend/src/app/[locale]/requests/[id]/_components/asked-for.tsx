'use client';

import type { AttachmentDto, RequestRoomDto } from '@marketplace/shared';
import { ChevronDown } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { RoomSpecCard } from '@/components/configurator/room-spec-card';
import { cn } from '@/lib/utils';
import { askedTiles, PHONE_TILES, type AskedTile } from './asked-tiles';

// „Ce ai cerut”: plansa cu mostre a fiecarei camere, apoi (la cerere) fisa ei completa, aceeasi pe care o vad firmele.
// O camera fara poze (piesa 3D, proiectare cu plata, cerere veche) isi arata direct fisa, care ii spune si numele.
export function AskedFor({
  rooms,
  attachments,
  shownRoomId,
}: {
  rooms: RequestRoomDto[];
  attachments: AttachmentDto[];
  /** camera al carei model 3D e deja poza paginii: fisa ei nu il mai arata o data */
  shownRoomId?: string | null;
}) {
  const t = useTranslations('Requests');
  const tc = useTranslations('Configurator');
  if (rooms.length === 0) return null;
  return (
    <section aria-labelledby="request-rooms-title" className="flex flex-col gap-5">
      <div className="flex flex-col gap-3">
        <h2 id="request-rooms-title" className="section-title">
          {t('asked.title')}
        </h2>
        {rooms.length > 2 && (
          <nav aria-label={t('sectionRooms')} className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
            {rooms.map((room, i) => (
              <a
                key={room.id}
                href={`#room-${i + 1}`}
                className="inline-flex h-11 shrink-0 items-center rounded-full border border-border-2 bg-surface px-4 text-sm text-ink-2 transition-colors hover:border-walnut hover:text-walnut"
              >
                {tc(`rooms.type.${room.roomType}`)}
              </a>
            ))}
          </nav>
        )}
      </div>
      {rooms.map((room, i) => (
        <AskedRoom key={room.id} room={room} index={i + 1} many={rooms.length > 1} attachments={attachments} hideSnapshot={room.id === shownRoomId} />
      ))}
    </section>
  );
}

function AskedRoom({
  room,
  index,
  many,
  attachments,
  hideSnapshot,
}: {
  room: RequestRoomDto;
  index: number;
  many: boolean;
  attachments: AttachmentDto[];
  hideSnapshot: boolean;
}) {
  const t = useTranslations('Requests.asked');
  const tc = useTranslations('Configurator');
  const [open, setOpen] = useState(false);
  const sheetId = useId();
  const titleId = useId();
  const tiles = askedTiles(room, tc);

  if (tiles.length === 0) return <RoomSpecCard room={room} index={index} attachments={attachments} audience="client" hideSnapshot={hideSnapshot} />;

  return (
    <section id={`room-${index}`} aria-labelledby={titleId} className="flex scroll-mt-20 flex-col gap-3">
      <h3 id={titleId} className={many ? 'heading-section' : 'sr-only'}>
        {tc(`rooms.type.${room.roomType}`)}
      </h3>
      {/* randuri pline: patru poze stau mai bine doua cate doua decat trei si una */}
      <ul
        className={cn(
          'grid gap-x-2.5 gap-y-4 sm:grid-cols-4 sm:gap-x-3',
          [1, 2, 4].includes(tiles.length) ? 'grid-cols-2' : 'grid-cols-3',
          [5, 9, 10].includes(tiles.length) && 'md:grid-cols-5',
        )}
      >
        {tiles.map((tile, i) => (
          <Tile key={tile.key} tile={tile} className={i >= PHONE_TILES ? 'max-sm:hidden' : undefined} />
        ))}
      </ul>
      <button type="button" aria-expanded={open} aria-controls={sheetId} onClick={() => setOpen((v) => !v)} className="quiet-link self-start text-sm">
        {t(open ? 'less' : 'more')}
        <ChevronDown aria-hidden className={cn('size-4 transition-transform', open && 'rotate-180')} />
      </button>
      <div id={sheetId} hidden={!open}>
        {open && <RoomSpecCard room={room} index={index} attachments={attachments} audience="client" anchor={false} hideSnapshot={hideSnapshot} />}
      </div>
    </section>
  );
}

function Tile({ tile: { Picture, value, about }, className }: { tile: AskedTile; className?: string }) {
  return (
    <li className={cn('min-w-0', className)}>
      <span className="photo-frame picture-ground relative block aspect-[8/7] overflow-hidden rounded-lg p-2">
        <Picture />
      </span>
      <span className="mt-2 block text-ui leading-snug">
        <span className="block text-pretty break-words font-medium">{value}</span>
        {about && <span className="block text-pretty text-muted-foreground">{about}</span>}
      </span>
    </li>
  );
}
