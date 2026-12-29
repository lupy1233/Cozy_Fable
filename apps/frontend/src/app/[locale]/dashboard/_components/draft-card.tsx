'use client';

import type { RoomType } from '@marketplace/shared';
import { useId, type ReactNode } from 'react';
import { PictureHeader } from '@/components/media/picture-header';
import { RequestCover } from '../../_components/request-cover';
import { RequestStatusBadge } from '../../_components/request-progress';

/**
 * O ciorna pe „acasă”: `main` = cardul mare (contul nu are inca nicio cerere), altfel un rand sub cardul mare; pe telefon
 * arata ca randurile cererilor de langa el (request-tile.tsx), pe ecranul lat e o fasie joasa.
 */
export function DraftCard({
  main,
  rooms,
  title,
  body,
  action,
}: {
  main: boolean;
  rooms: readonly RoomType[];
  title: ReactNode;
  body: ReactNode;
  action: ReactNode;
}) {
  const titleId = useId();
  if (main) {
    return (
      <PictureHeader
        variant="card"
        titleAs="h2"
        pictureClassName="h-[203px]"
        picture={<RequestCover roomTypes={rooms} size="hero" ratio="fill" priority sizes="(min-width: 1024px) 640px, 100vw" />}
        pill={<RequestStatusBadge status="DRAFT" />}
        title={title}
        subtitle={<span className="text-ink-2">{body}</span>}
        actions={action}
      />
    );
  }
  return (
    <section
      aria-labelledby={titleId}
      className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-x-3.5 gap-y-3 rounded-xl bg-surface p-3 shadow sm:grid-cols-[96px_minmax(0,1fr)_auto] sm:gap-x-5 sm:p-4"
    >
      <RequestCover roomTypes={rooms} size="card" ratio="1/1" single sizes="96px" className="self-start" />
      <div className="min-w-0">
        <div className="mb-1.5 flex">
          <RequestStatusBadge status="DRAFT" />
        </div>
        <h2 id={titleId} className="break-words text-lead font-semibold sm:font-serif sm:text-xl sm:font-normal sm:leading-tight">
          {title}
        </h2>
        <p className="mt-0.5 text-pretty text-ui text-muted-foreground sm:text-sm">{body}</p>
      </div>
      <div className="col-span-2 sm:col-span-1">{action}</div>
    </section>
  );
}
