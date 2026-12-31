import type { RoomType } from '@marketplace/shared';
import { useTranslations } from 'next-intl';
import type { ComponentProps } from 'react';
import { RoomCover, roomRender, roomSource } from '@/components/media/room-cover';
import { RenderPicture } from '@/components/media/render-picture';
import { RoomChoice } from './room-choice';

// Ordinea din casa: sus dormitorul, dressingul, biroul si baia, jos holul, bucataria si livingul.
export const HOUSE_ROOMS = ['BEDROOM', 'DRESSING', 'OFFICE', 'BATHROOM', 'HALLWAY', 'KITCHEN', 'LIVING'] as const satisfies readonly RoomType[];

// latimea imaginii 3:2 care umple caseta (nu a casetei): in camerele inguste conteaza inaltimea
const WIDEST: readonly RoomType[] = ['KITCHEN', 'LIVING'];
const SIZES = (type: RoomType) => (WIDEST.includes(type) ? '(min-width: 768px) 400px, 52vw' : '(min-width: 768px) 355px, 50vw');

// Alegerea camerelor pe prima pagina: casa siglei, deschisa. Cele alese intra in cerere (room-links.tsx). Imaginile sunt
// toate din motorul nostru sau toate din formular, niciodata amestecate.
export function RoomPicker(classes: Omit<ComponentProps<typeof RoomChoice>, 'rooms'>) {
  const t = useTranslations('Configurator.rooms.type');
  const source = roomSource(HOUSE_ROOMS);

  const rooms = HOUSE_ROOMS.map((type) => {
    const render = source === 'auto' ? roomRender(type) : null;
    return {
      type,
      // „Hol / Intrare” nu incape sub o camera ingusta
      name: t(type).split(' / ')[0],
      picture: render ? (
        <RenderPicture name={render} alt="" sizes={SIZES(type)} className="absolute inset-0 h-full object-cover object-[50%_58%]" />
      ) : (
        <RoomCover roomTypes={[type]} size="card" ratio="fill" source="form" single sizes="260px" className="rounded-none" />
      ),
    };
  });

  return <RoomChoice rooms={rooms} {...classes} />;
}
