'use client';

import type { InspirationPhotoDto } from '@marketplace/shared';
import { Fragment, type ReactNode } from 'react';
import { LoadingRegion, Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { toSpreads, type Spread } from './idea-spreads';
import { InspirationPin } from './inspiration-pin';

const PAGE = 'grid grid-cols-2 gap-x-3 gap-y-6 md:grid-cols-4 md:gap-x-5';

// Rapoartele pozelor mici, pe coloane: una inalta langa una patrata, apoi invers, ca intr-o revista.
const FRAMES = [
  ['aspect-[4/5] md:aspect-square', 'aspect-square md:aspect-[4/3]'],
  ['aspect-square md:aspect-[4/3]', 'aspect-[4/5] md:aspect-square'],
];
const frameOf = (page: Spread<unknown>, column: number, row: number) => {
  if (page.columns.length === 2 && !page.lead) return 'aspect-[4/5] md:aspect-[4/3]';
  if (page.columns.some((c) => c.length > 1)) return FRAMES[column % 2][row % 2];
  return 'aspect-[4/5] md:aspect-[3/4]';
};
// de la 768px ideea mare are inaltimea coloanelor de langa ea; singura pe rand, isi tine raportul
const leadFrame = (page: Spread<unknown>) => (page.columns.length > 0 ? 'aspect-[4/3] md:aspect-auto' : 'aspect-[4/3]');

export function IdeaPages({
  photos,
  band,
  savedByPhoto,
  authed,
  onRequireAuth,
  onOpen,
  onFail,
}: {
  photos: readonly InspirationPhotoDto[];
  /** indemnul paginii: dupa a doua pagina de idei sau la capat, daca sunt mai putine */
  band?: ReactNode;
  savedByPhoto: ReadonlyMap<string, string[]>;
  authed: boolean;
  onRequireAuth: () => void;
  onOpen: (index: number) => void;
  onFail: () => void;
}) {
  const pages = toSpreads(photos.map((photo, index) => ({ photo, index })));
  const bandAfter = Math.min(1, pages.length - 1);
  const pin = ({ photo, index }: { photo: InspirationPhotoDto; index: number }, frameClass: string, lead: boolean) => (
    <InspirationPin
      key={photo.id}
      photo={photo}
      lead={lead}
      frameClass={frameClass}
      eager={index < 3}
      savedBoardIds={savedByPhoto.get(photo.id) ?? []}
      authed={authed}
      onRequireAuth={onRequireAuth}
      onOpen={() => onOpen(index)}
      onFail={onFail}
    />
  );
  return (
    <div className="flex flex-col gap-9 md:gap-10">
      {pages.map((page) => (
        <Fragment key={page.key}>
          <div className={PAGE}>
            {page.lead && <div className={cn('col-span-2 flex', page.flip && 'md:order-last')}>{pin(page.lead, leadFrame(page), true)}</div>}
            {page.columns.map((column, c) => (
              <div key={c} className={cn('flex min-w-0 flex-col gap-6', page.columns.length === 2 && !page.lead && 'md:col-span-2')}>
                {column.map((tile, r) => pin(tile, frameOf(page, c, r), false))}
              </div>
            ))}
          </div>
          {page.key === bandAfter && band}
        </Fragment>
      ))}
    </div>
  );
}

/** aceeasi asezare cat se incarca: o poza mare si patru mici */
export function IdeaPagesSkeleton() {
  const small = (
    <div>
      <Skeleton className="aspect-[4/5] rounded-xl md:aspect-square" />
      <Skeleton className="mt-3 h-3.5 w-4/5" />
      <Skeleton className="mt-2 h-3 w-1/2" />
    </div>
  );
  return (
    <LoadingRegion>
      <div className={PAGE}>
        <Skeleton className="col-span-2 aspect-[4/3] rounded-xl" />
        {[0, 1].map((c) => (
          <div key={c} className="flex flex-col gap-6">
            {small}
            <div className="md:hidden">{small}</div>
          </div>
        ))}
      </div>
    </LoadingRegion>
  );
}
