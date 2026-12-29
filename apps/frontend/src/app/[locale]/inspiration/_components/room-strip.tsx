'use client';

import type { RoomType } from '@marketplace/shared';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, type ReactNode } from 'react';
import { RoomCover } from '@/components/media/room-cover';
import { cn } from '@/lib/utils';
import { ROOM_FILTERS, shortRoom } from './idea-filters';

// Filtrul principal, in poze: cele sapte camere si „Toate”. Un rand care se trage cu degetul pe telefon, opt placi pe
// ecranul lat. Pozele sunt mobilele decupate din formular (`source="form"`), nu camerele redate de noi: langa fotografiile
// adevarate ale firmelor, o camera redata ar parea si ea o lucrare facuta.
const ALL_ROOMS: RoomType[] = ['KITCHEN', 'LIVING', 'BEDROOM', 'DRESSING'];

export function RoomStrip({ value, onChange }: { value: RoomType | null; onChange: (room: RoomType | null) => void }) {
  const t = useTranslations('Inspiration');
  const tc = useTranslations('Configurator.rooms.type');
  const row = useRef<HTMLDivElement>(null);

  // venit cu o camera aleasa (de pe prima pagina, din panou): placa ei se vede fara sa tragi randul
  useEffect(() => {
    const box = row.current;
    const on = box?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!box || !on) return;
    const middle = on.offsetLeft - (box.clientWidth - on.offsetWidth) / 2;
    if (on.offsetLeft + on.offsetWidth > box.clientWidth) box.scrollLeft = middle;
  }, []);

  const tile = (key: string, active: boolean, label: string, picture: ReactNode, onClick: () => void) => (
    <button
      key={key}
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className="group flex w-[76px] shrink-0 flex-col items-stretch gap-1.5 rounded-xl text-center outline-none lg:w-auto"
    >
      <span
        className={cn(
          'relative block h-[72px] overflow-hidden rounded-xl bg-surface shadow-sm transition-shadow group-focus-visible:ring-2 group-focus-visible:ring-walnut group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-background lg:h-20',
          active ? 'ring-2 ring-walnut' : 'ring-1 ring-border-2 [@media(hover:hover)]:group-hover:ring-muted-2',
        )}
      >
        {picture}
      </span>
      {/* pe telefon numele lung („Dressing room”) trece pe doua randuri, nu se taie */}
      <span className={cn('text-xs lg:truncate lg:text-ui', active ? 'font-semibold text-walnut-deep' : 'text-muted-foreground')}>{label}</span>
    </button>
  );
  const cover = (room: RoomType, sizes: string) => (
    <RoomCover roomTypes={[room]} size="thumb" ratio="fill" source="form" single sizes={sizes} className="rounded-none" />
  );

  return (
    <div
      ref={row}
      role="group"
      aria-label={t('roomFilterLabel')}
      className="relative -mx-4 -my-1 flex gap-2.5 overflow-x-auto px-4 py-1 [scrollbar-width:none] sm:-mx-6 sm:px-6 lg:mx-0 lg:grid lg:grid-cols-8 lg:gap-3 lg:overflow-visible lg:px-0 [&::-webkit-scrollbar]:hidden"
    >
      {tile(
        'ALL',
        value === null,
        t('all'),
        <span aria-hidden className="grid h-full grid-cols-2 grid-rows-2 gap-px bg-border">
          {ALL_ROOMS.map((room) => (
            <span key={room} className="relative block min-h-0 overflow-hidden">
              {cover(room, '64px')}
            </span>
          ))}
        </span>,
        () => onChange(null),
      )}
      {ROOM_FILTERS.map((room) => tile(room, value === room, shortRoom(tc(room)), cover(room, '128px'), () => onChange(value === room ? null : room)))}
    </div>
  );
}
