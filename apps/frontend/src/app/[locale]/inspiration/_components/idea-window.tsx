'use client';

import type { InspirationPhotoDto } from '@marketplace/shared';
import { ArrowUpRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { IdeaViewer, ViewerTag } from '@/components/media/idea-viewer';
import { ThumbGrid } from '@/components/media/thumb-grid';
import { Button } from '@/components/ui/button';
import { Swatch, useFilterLabels } from './filter-groups';
import { NO_FILTERS, shortRoom, type IdeaFilters } from './idea-filters';
import { SaveButton } from './save-button';

const SIMILAR = 6;

// aceeasi camera cantareste mai mult decat un material sau o culoare in comun
function similarTo(photo: InspirationPhotoDto, photos: readonly InspirationPhotoDto[]) {
  const score = (p: InspirationPhotoDto) =>
    (p.roomType === photo.roomType ? 2 : 0) +
    (p.materials.some((m) => photo.materials.includes(m)) ? 1 : 0) +
    (p.colors.some((c) => photo.colors.includes(c)) ? 1 : 0);
  return photos
    .map((p, index) => ({ photo: p, index, score: score(p) }))
    .filter((x) => x.photo.id !== photo.id && x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, SIMILAR);
}

// O idee vazuta mare: ce e in poza (camera, culori, materiale, deschidere; o atingere filtreaza Caietul), salvarea,
// restul ideilor firmei si idei asemanatoare.
export function IdeaWindow({
  photos,
  index,
  onNavigate,
  onClose,
  savedByPhoto,
  authed,
  onRequireAuth,
  onRemoveFrom,
  onFilter,
  onCompany,
  more,
  partial,
}: {
  photos: readonly InspirationPhotoDto[];
  index: number;
  onNavigate: (index: number) => void;
  onClose: () => void;
  savedByPhoto: ReadonlyMap<string, string[]>;
  authed: boolean;
  onRequireAuth: () => void;
  /** debifarea unei colectii, facuta de pagina ei (true = s-a ocupat pagina) */
  onRemoveFrom?: (photo: InspirationPhotoDto, boardId: string) => boolean;
  /** un singur filtru, cel atins; lipseste unde nu e nimic de filtrat (o colectie) */
  onFilter?: (filters: IdeaFilters) => void;
  onCompany?: (company: InspirationPhotoDto['company']) => void;
  /** la capat, in locul ideilor asemanatoare (intr-o colectie: notita clientului) */
  more?: (photo: InspirationPhotoDto) => ReactNode;
  /** mai sunt idei neaduse de pe server */
  partial?: boolean;
}) {
  const t = useTranslations('Inspiration');
  const tc = useTranslations('Configurator.rooms.type');
  const labels = useFilterLabels();
  const only = (filters: Partial<IdeaFilters>) => onFilter && (() => onFilter({ ...NO_FILTERS, ...filters }));

  return (
    <IdeaViewer
      photos={photos}
      index={index}
      onNavigate={onNavigate}
      onClose={onClose}
      partial={partial}
      byline={(p) => t('byFirm', { name: p.company.name })}
      facts={(p) => (
        <>
          <ViewerTag onClick={only({ type: p.roomType })}>{shortRoom(tc(p.roomType))}</ViewerTag>
          {p.colors.map((c) => {
            const label = labels.color(c);
            return (
              label && (
                <ViewerTag key={c} onClick={only({ colors: [c] })} className="gap-2">
                  <Swatch color={c} />
                  {label}
                </ViewerTag>
              )
            );
          })}
          {p.materials.map((m) => {
            const label = labels.material(m);
            return label && <ViewerTag key={m} onClick={only({ materials: [m] })}>{label}</ViewerTag>;
          })}
          {p.systems.map((s) => {
            const label = labels.system(s);
            return label && <ViewerTag key={s} onClick={only({ systems: [s] })}>{label}</ViewerTag>;
          })}
        </>
      )}
      actions={(p) => (
        <>
          {/* cheia: la alta poza (sau cand lista se schimba sub fereastra), lista de colectii se inchide */}
          <SaveButton
            key={p.id}
            look="main"
            photoId={p.id}
            savedBoardIds={savedByPhoto.get(p.id) ?? []}
            authed={authed}
            onRequireAuth={onRequireAuth}
            onRemoveFrom={onRemoveFrom && ((boardId) => onRemoveFrom(p, boardId))}
          />
          {onCompany && (
            <Button type="button" variant="outline" size="lg" onClick={() => onCompany(p.company)}>
              {t('allFromCompany')}
            </Button>
          )}
          {p.sourceUrl && (
            <a href={p.sourceUrl} target="_blank" rel="noopener noreferrer" className="quiet-link self-center text-sm">
              {t('viewProject')}
              <ArrowUpRight aria-hidden className="size-4" />
            </a>
          )}
        </>
      )}
      more={
        more ??
        ((p) => (
          <ThumbGrid
            title={t('similarPins')}
            photos={similarTo(p, photos).map((s) => ({ key: s.photo.id, title: s.photo.title, imageUrl: s.photo.imageUrl, onOpen: () => onNavigate(s.index) }))}
          />
        ))
      }
    />
  );
}
