'use client';

import { Bookmark, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useRef, useState, type ReactNode } from 'react';
import { useSavePhoto, useUnsavePhoto } from '@/hooks/use-inspiration-boards';
import { buttonVariants } from '@/components/ui/button';
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { BoardPicker } from './board-picker';

// Butonul "Salveaza"/"Salvat" cu lista de colectii — pe poza din galerie si in fereastra ei.
// E-client-34: lista are bife — o poza se salveaza in mai multe colectii deodata (bifa = salveaza,
// debifare = scoate); ramane deschisa intre bife. Mutarea intre colectii sta pe pagina colectiei.
//   round = cercul de 44px de pe pozele mici (textul ramane in numele butonului)
//   pill  = cerc cu text, pe poza mare
//   main  = actiunea principala din fereastra pozei: lista se desface sub buton, in aceeasi coloana (un panou plutitor
//           peste o fereastra ar tine si el focusul si derularea, iar cele doua s-ar bate pe ele)
export type SaveLook = 'round' | 'pill' | 'main';

const PAPER = 'border-border bg-surface text-foreground hover:bg-surface-2';
const SAVED = 'border-walnut bg-walnut text-primary-foreground hover:bg-walnut-deep';
const SHAPE = {
  round: 'w-11',
  pill: 'px-4',
} as const;

export function SaveButton({
  photoId,
  savedBoardIds,
  authed,
  onRequireAuth,
  onRemoveFrom,
  look = 'pill',
}: {
  photoId: string;
  // colectiile in care e salvata poza (gol = nesalvata)
  savedBoardIds: string[];
  authed: boolean;
  onRequireAuth: () => void;
  /** pe pagina unei colectii: debifarea ei o face pagina (true), care stie sa puna la loc si ideea, si notita */
  onRemoveFrom?: (boardId: string) => boolean;
  look?: SaveLook;
}) {
  const t = useTranslations('Inspiration');
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const save = useSavePhoto();
  const unsave = useUnsavePhoto();
  // colectiile cu o bifa in curs de confirmare (spinner pe rand)
  const [pending, setPending] = useState<string[]>([]);

  const saved = savedBoardIds.length > 0;
  const busy = pending.length > 0;
  const main = look === 'main';

  // eroarea se anuleaza in hook (rollback pe perechea afectata); aici doar urmarim "in curs"
  const toggleBoard = async (boardId: string, checked: boolean) => {
    if (pending.includes(boardId)) return;
    if (!checked && onRemoveFrom?.(boardId)) return;
    setPending((p) => [...p, boardId]);
    try {
      await (checked ? save : unsave).mutateAsync({ boardId, photoId });
    } catch {
      // revenit de onError
    } finally {
      setPending((p) => p.filter((id) => id !== boardId));
    }
  };

  // neautentificat: nu deschide lista, ci cere login-ul
  const onOpenChange = (o: boolean) => {
    if (o && !authed) return onRequireAuth();
    setOpen(o);
  };

  const face = (
    <>
      {busy ? (
        <Loader2 className="size-[18px] shrink-0 animate-spin" aria-hidden />
      ) : (
        <Bookmark className={cn('size-[18px] shrink-0', saved && 'fill-current', saved && main && 'text-walnut')} aria-hidden />
      )}
      <span className={look === 'round' ? 'sr-only' : 'min-w-0 truncate'}>
        {saved ? t('savedInCount', { count: savedBoardIds.length }) : t(main ? 'saveToBoard' : 'save')}
      </span>
    </>
  );
  const doneClass =
    'block min-h-11 w-full border-t border-border px-4 py-2 text-left text-sm font-medium text-walnut transition-colors hover:bg-secondary focus-visible:bg-secondary focus-visible:outline-none';
  const picker = (title: string | undefined, footer: ReactNode) => (
    <BoardPicker title={title} checkedBoardIds={savedBoardIds} pendingBoardIds={pending} onToggle={toggleBoard} footer={footer} />
  );

  if (main) {
    return (
      <div>
        <button
          ref={trigger}
          type="button"
          aria-expanded={authed ? open : undefined}
          aria-controls={open ? panelId : undefined}
          onClick={() => onOpenChange(!open)}
          className={cn(buttonVariants({ variant: saved ? 'outline' : 'walnut', size: 'xl' }), 'w-full px-5')}
        >
          {face}
        </button>
        {open && (
          // pe telefon butonul sta jos in foaie: lista desfasurata se aduce singura in ecran
          <div id={panelId} ref={bringIntoView} className="mt-2.5 scroll-mb-4 overflow-hidden rounded-xl border border-border bg-surface shadow-sheet">
            {picker(
              undefined,
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  // „Gata” dispare odata cu lista
                  trigger.current?.focus();
                }}
                className={doneClass}
              >
                {t('done')}
              </button>,
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            'inline-flex h-11 min-w-0 max-w-full items-center justify-center gap-2 rounded-full border text-sm font-medium shadow-sheet transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut focus-visible:ring-offset-2 focus-visible:ring-offset-surface',
            SHAPE[look],
            saved ? SAVED : PAPER,
          )}
        >
          {face}
        </button>
      </PopoverTrigger>
      <PopoverContent width="auto" align="end" className="w-[min(20rem,calc(100vw-2rem))] p-0">
        {picker(
          t('saveToBoards'),
          <PopoverClose asChild>
            <button type="button" className={doneClass}>
              {t('done')}
            </button>
          </PopoverClose>,
        )}
      </PopoverContent>
    </Popover>
  );
}

const bringIntoView = (el: HTMLElement | null) => el?.scrollIntoView?.({ block: 'nearest' });
