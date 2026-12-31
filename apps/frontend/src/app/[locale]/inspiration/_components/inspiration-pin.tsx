'use client';

import type { InspirationPhotoDto } from '@marketplace/shared';
import { useTranslations } from 'next-intl';
import { useId } from 'react';
import { cn } from '@/lib/utils';
import { InspirationImage } from './inspiration-image';
import { useSeenUrl } from './photo-links';
import { SaveButton } from './save-button';

// O idee din revista: fotografia ca o poza tiparita (colturi, umbra moale), iar titlul si firma sub ea, direct pe pagina.
// La ideea mare a paginii titlul sta pe o eticheta de hartie care acopera coltul de jos al pozei.
// Toata ideea e un singur buton (numele lui = titlul) care o deschide mare; salvarea sta deasupra lui.
// Camera, culorile, materialele si legatura firmei sunt in fereastra pozei.

const STRETCHED =
  'block w-full text-left outline-none after:absolute after:inset-0 after:z-[1] after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-walnut focus-visible:after:ring-offset-2 focus-visible:after:ring-offset-background';

export function InspirationPin({
  photo,
  lead = false,
  frameClass,
  eager = false,
  savedBoardIds,
  authed,
  onRequireAuth,
  onOpen,
  onFail,
}: {
  photo: InspirationPhotoDto;
  lead?: boolean;
  /** raportul minim al pozei; ultima din coloana creste cat sa iasa pagina dreapta jos */
  frameClass: string;
  /** pozele din primul ecran se cer imediat */
  eager?: boolean;
  // colectiile in care e salvata ideea (gol = nesalvata)
  savedBoardIds: string[];
  authed: boolean;
  onRequireAuth: () => void;
  onOpen: () => void;
  onFail?: () => void;
}) {
  const t = useTranslations('Inspiration');
  const titleId = useId();
  const { src, onLoad, forget } = useSeenUrl(photo.imageUrl);
  const byline = t('byFirm', { name: photo.company.name });
  const open = (
    <button type="button" onClick={onOpen} className={STRETCHED}>
      {/* taierea la doua randuri sta pe text: un buton e un singur bloc si nu se poate taia din afara */}
      <span className="line-clamp-2">{photo.title}</span>
    </button>
  );

  return (
    <article aria-labelledby={titleId} className="group relative flex min-w-0 flex-1 flex-col">
      <div className={cn('photo-frame relative w-full flex-1 overflow-hidden rounded-xl bg-surface-3 shadow', frameClass)}>
        <InspirationImage
          src={src}
          alt=""
          loading={eager ? 'eager' : 'lazy'}
          onLoad={onLoad}
          onFail={() => {
            forget();
            onFail?.();
          }}
          className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 [@media(hover:hover)]:group-hover:scale-[1.03]"
        />
      </div>
      {lead ? (
        <div className="relative -mt-9 mr-10 self-start rounded-r-xl rounded-bl-xl bg-surface py-3 pl-4 pr-5 shadow-lg md:-mt-14 md:mr-20 md:py-4 md:pl-6 md:pr-7">
          <h2 id={titleId} className="heading-section text-balance break-words md:text-2xl">
            {open}
          </h2>
          <p className="mt-0.5 text-ui text-muted-foreground md:text-sm">{byline}</p>
        </div>
      ) : (
        <div className="pt-2.5">
          <h2 id={titleId} className="text-balance break-words text-sm font-medium leading-5">
            {open}
          </h2>
          <p className="mt-0.5 truncate text-ui text-muted-foreground">{byline}</p>
        </div>
      )}
      <div className="absolute right-2 top-2 z-[2] md:right-2.5 md:top-2.5">
        <SaveButton
          look={lead ? 'pill' : 'round'}
          photoId={photo.id}
          savedBoardIds={savedBoardIds}
          authed={authed}
          onRequireAuth={onRequireAuth}
        />
      </div>
    </article>
  );
}
