'use client';

import type { RoomType } from '@marketplace/shared';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { PictureChip, RoomCover, type RoomCoverProps } from '@/components/media/room-cover';

// RequestCover — fata unei cereri pe paginile clientului: acasa, in lista, pe pagina ei, la oferte. Este RoomCover
// (aceeasi ordine a camerelor, aceleasi surse) plus doua lucruri pe care doar cererea le stie:
//   1. modelul 3D facut chiar de client, cand cererea e pentru o piesa (`own`, din request-own-picture.ts);
//   2. eticheta: „Imagine de exemplu” pe pozele noastre, „Modelul tău 3D” pe modelul lui.
// Eticheta apare implicit doar la `hero` (o data pe pagina, pe poza cea mai mare); `chip` o porneste sau o opreste.
//
//   <RequestCover roomTypes={r.roomTypes} size="card" />                                              lista
//   <RequestCover roomTypes={types} own={ownPicture(request)} size="hero" ratio="fill" priority
//     sizes="(min-width: 1024px) 640px, 100vw" />                                                     in PictureHeader
//
// Pozele sunt decorative (`alt` gol, titlul sta langa); numai modelul clientului are text alternativ.

/** poza facuta de client: modelul 3D al piesei lui */
export interface OwnPicture {
  url: string;
  roomType: RoomType;
  /** camera cererii (RequestRoomDto.id): fisa ei nu mai arata aceeasi poza a doua oara */
  roomId: string;
}

export interface RequestCoverProps extends Omit<RoomCoverProps, 'photoUrl' | 'photoFit' | 'photoRoom' | 'alt' | 'source' | 'children'> {
  own?: OwnPicture | null;
  /** eticheta de pe poza; implicit doar la size="hero" */
  chip?: boolean;
}

export function RequestCover({ own, chip, size, ...props }: RequestCoverProps) {
  const t = useTranslations('Requests.cover');
  const tc = useTranslations('Configurator.config3d');
  // modelul nu s-a incarcat (adresa expirata): RoomCover arata camera, deci eticheta nu mai are voie sa spuna „al tău”
  const [failed, setFailed] = useState<string | null>(null);
  const mine = own && own.url !== failed ? own : null;

  return (
    <RoomCover
      {...props}
      size={size}
      {...(mine
        ? {
            photoUrl: mine.url,
            photoFit: 'contain' as const,
            photoRoom: mine.roomType,
            alt: tc('snapshotAlt'),
            onErrorCapture: () => setFailed(mine.url),
          }
        : {})}
    >
      {(chip ?? size === 'hero') && <PictureChip>{mine ? t('own') : t('example')}</PictureChip>}
    </RoomCover>
  );
}
