'use client';

import type { InspirationBoardItemMetaDto, InspirationPhotoDto } from '@marketplace/shared';
import { FolderInput, MoreHorizontal, NotebookPen, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { PictureCard } from '@/components/media/picture-card';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Sheet, SheetBody, SheetContent, SheetHeader } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { BoardItemNoteEditor } from '../../../_components/board-item-note-editor';
import { BoardPicker } from '../../../_components/board-picker';
import { shortRoom } from '../../../_components/idea-filters';
import { InspirationImage } from '../../../_components/inspiration-image';
import { useSeenUrl } from '../../../_components/photo-links';

/** butonul rotund „⋯” de 44px, pe o poza sau langa titlu */
export const menuButton =
  'grid size-11 shrink-0 place-items-center rounded-full border border-border bg-surface text-foreground shadow-sheet outline-none transition-colors hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-walnut focus-visible:ring-offset-2 focus-visible:ring-offset-surface data-[state=open]:bg-surface-2';
export const menuItem = 'min-h-11 px-3 text-sm';

// Ce se deschide din meniu (foaie, confirmare, camp de redenumire) porneste abia dupa ce meniul s-a inchis si a dat focusul
// inapoi butonului lui: altfel meniul si fereastra tin amandoua focusul si se bat pe el fara sfarsit.
export function useAfterMenu() {
  const next = useRef<(() => void) | null>(null);
  return {
    /** pe `onSelect` */
    after: (run: () => void) => () => {
      next.current = run;
    },
    /** pe `DropdownMenuContent` */
    onCloseAutoFocus: () => {
      const run = next.current;
      next.current = null;
      run?.();
    },
  };
}

// Ce nu a mers se scrie pe card, sub poza, iar locul acela poate fi in afara ecranului: in fereastra mare se ajunge cu sagetile
// la orice idee, iar „⋯” sta sus, pe poza. Vine in ecran cardul intreg, ca mesajul sa se citeasca langa poza si titlul lui; pe
// telefonul tinut culcat cardul nu incape, asa ca vine apoi si randul cu mesajul.
const bringIntoView = (message: HTMLElement | null) => {
  for (const el of [message?.closest('li'), message]) el?.scrollIntoView?.({ block: 'nearest' });
};
/** sub antetul lipit, respectiv deasupra barei cu „Anulează”, daca a ramas deschisa de la alta idee */
const CLEAR = 'scroll-mb-24 scroll-mt-20';

// O salvare din colectie (E-client-34): poza se deschide mare, notita clientului sta sub ea, iar editarea, mutarea si
// scoaterea stau in meniul „⋯”.
export function BoardItem({
  photo,
  boardId,
  meta,
  removing,
  error,
  onOpen,
  onRemove,
  onMove,
  onPhotoFail,
}: {
  photo: InspirationPhotoDto;
  boardId: string;
  meta?: InspirationBoardItemMetaDto;
  removing: boolean;
  /** ce nu a mers la ultima incercare */
  error: 'remove' | 'move' | null;
  onOpen: () => void;
  onRemove: () => void;
  onMove: (targetBoardId: string) => void;
  /** poza nu s-a incarcat (de obicei: linkul ei a expirat) */
  onPhotoFail: () => void;
}) {
  const t = useTranslations('Inspiration');
  const tc = useTranslations('Configurator.rooms.type');
  const [sheet, setSheet] = useState<'note' | 'move' | null>(null);
  const { after, onCloseAutoFocus } = useAfterMenu();
  const { src, onLoad, forget } = useSeenUrl(photo.imageUrl);
  const hasMeta = Boolean(meta?.note || meta?.roomType);

  return (
    <PictureCard
      as="li"
      titleAs="h2"
      onOpen={onOpen}
      // taierea la doua randuri a cardului nu trece prin butonul din titlu
      title={photo.title}
      line={t('byFirm', { name: photo.company.name })}
      className={cn(CLEAR, 'transition-opacity', removing && 'opacity-60')}
      picture={
        <InspirationImage
          src={src}
          alt=""
          loading="lazy"
          onLoad={onLoad}
          onFail={() => {
            forget();
            onPhotoFail();
          }}
          className="lift-photo object-cover"
        />
      }
      menu={
        <DropdownMenu>
          <DropdownMenuTrigger aria-label={t('itemMenu', { title: photo.title })} className={menuButton} disabled={removing}>
            <MoreHorizontal aria-hidden className="size-5" />
          </DropdownMenuTrigger>
          <DropdownMenuContent onCloseAutoFocus={onCloseAutoFocus}>
            <DropdownMenuItem className={menuItem} onSelect={after(() => setSheet('note'))}>
              <NotebookPen aria-hidden />
              {t(hasMeta ? 'noteEdit' : 'noteAdd')}
            </DropdownMenuItem>
            <DropdownMenuItem className={menuItem} onSelect={after(() => setSheet('move'))}>
              <FolderInput aria-hidden />
              {t('moveTo')}
            </DropdownMenuItem>
            <DropdownMenuItem className={menuItem} onSelect={onRemove}>
              <X aria-hidden />
              {t('removePin')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      }
    >
      {error && (
        <p role="alert" ref={bringIntoView} className={cn(CLEAR, 'mt-2 text-ui text-crimson')}>
          {t(error === 'remove' ? 'removeError' : 'moveError')}
        </p>
      )}
      {hasMeta ? (
        <button
          type="button"
          onClick={() => setSheet('note')}
          className="relative z-[2] mt-3 flex min-h-11 w-full flex-col items-start justify-center gap-1.5 rounded-lg bg-surface-2 px-3.5 py-3 text-left shadow-well outline-none transition-colors hover:bg-surface-3 focus-visible:ring-2 focus-visible:ring-walnut"
        >
          <span className="sr-only">{t('noteEdit')}: </span>
          {meta?.roomType && <span className="text-xs font-semibold text-walnut-deep">{shortRoom(tc(meta.roomType))}</span>}
          {meta?.note && <span className="break-words text-sm text-ink-2">{meta.note}</span>}
        </button>
      ) : (
        <button type="button" onClick={() => setSheet('note')} className="quiet-link relative z-[2] -mb-2 mt-1 self-start text-sm">
          <NotebookPen aria-hidden className="size-4" />
          {t('noteAdd')}
        </button>
      )}
      {sheet === 'note' && (
        <BoardItemNoteEditor boardId={boardId} photoId={photo.id} title={photo.title} meta={meta} onClose={() => setSheet(null)} />
      )}
      {sheet === 'move' && (
        <Sheet open onOpenChange={(open) => !open && setSheet(null)}>
          <SheetContent width="sm">
            <SheetHeader title={t('moveTo')} />
            <SheetBody className="px-1 sm:px-2">
              <BoardPicker
                excludeBoardId={boardId}
                onPick={(target) => {
                  setSheet(null);
                  onMove(target);
                }}
              />
            </SheetBody>
          </SheetContent>
        </Sheet>
      )}
    </PictureCard>
  );
}
