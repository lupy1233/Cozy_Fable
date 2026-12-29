'use client';

import type { InspirationBoardDto, MAX_BOARD_NAME_LENGTH } from '@marketplace/shared';
import { Bookmark, Check, Loader2, Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ApiError } from '@/lib/api';
import { Photo } from '@/components/media/photo';
import { Input } from '@/components/ui/input';
import { LoadingRegion, Skeleton } from '@/components/ui/skeleton';
import { useBoards, useCreateBoard } from '@/hooks/use-inspiration-boards';
import { cn } from '@/lib/utils';

// din pachetul comun vine doar tipul: daca limita se schimba acolo, randul acesta nu mai compileaza
export const BOARD_NAME_MAX: typeof MAX_BOARD_NAME_LENGTH = 60;

// Lista colectiilor + creare pe loc ("Colectie noua"). Refolosita la salvare (titlu
// "Salveaza in colectii") si la mutare ("Muta in colectia…", cu colectia curenta exclusa).
// E-client-34: in modul cu bife (checkedBoardIds + onToggle) o poza se salveaza in mai
// multe colectii deodata; randurile devin casute de bifat si nu mai cheama onPick.
export function BoardPicker({
  onPick,
  excludeBoardId,
  title,
  footer,
  checkedBoardIds,
  onToggle,
  pendingBoardIds,
}: {
  onPick?: (boardId: string) => void;
  // modul cu bife: colectiile in care poza e deja salvata
  checkedBoardIds?: string[];
  onToggle?: (boardId: string, checked: boolean) => void;
  // colectii cu o mutatie in curs (spinner pe rand)
  pendingBoardIds?: string[];
  // colectia curenta a pozei — ascunsa din lista la mutare
  excludeBoardId?: string;
  /** titlul listei; fara el, il are fereastra in care sta */
  title?: string;
  footer?: React.ReactNode;
}) {
  const t = useTranslations('Inspiration');
  const tl = useTranslations('Common.loadState');
  const boards = useBoards();
  const create = useCreateBoard();
  const [name, setName] = useState('');
  const err = create.error instanceof ApiError ? create.error.code : create.isError ? 'UNKNOWN' : null;

  const list = (boards.data ?? []).filter((b) => b.id !== excludeBoardId);
  const checkMode = checkedBoardIds !== undefined && onToggle !== undefined;

  const submitNew = () => {
    const trimmed = name.trim();
    if (!trimmed || create.isPending) return;
    create.mutate(trimmed, {
      onSuccess: (board) => {
        setName('');
        // in modul cu bife colectia noua se creeaza deja bifata
        if (checkMode) onToggle(board.id, true);
        else onPick?.(board.id);
      },
    });
  };

  return (
    // doar continutul: panoul, pozitionarea si inchiderea vin din PopoverContent / Sheet
    <div className="text-left">
      {title && <p className="border-b border-border px-4 py-3 text-ui font-semibold text-ink-2">{title}</p>}
      <div className="max-h-[17rem] overflow-y-auto overscroll-contain" role="group" aria-label={title ?? t('pickBoard')}>
        {boards.isPending ? (
          <LoadingRegion className="px-4 py-1.5">
            <Skeleton className="h-10" />
          </LoadingRegion>
        ) : !boards.data ? (
          // lista care nu s-a incarcat nu inseamna ca omul nu are colectii
          <p role="alert" className="px-4 py-2 text-sm">
            {t('boardsLoadError')}{' '}
            <button type="button" onClick={() => void boards.refetch()} className="quiet-link">
              {tl('retry')}
            </button>
          </p>
        ) : (
          list.length === 0 && <p className="px-4 py-3.5 text-sm text-muted-foreground">{t(excludeBoardId ? 'noOtherBoards' : 'noBoardsYet')}</p>
        )}
        {list.map((b: InspirationBoardDto) => {
          const checked = checkMode && checkedBoardIds.includes(b.id);
          const pending = pendingBoardIds?.includes(b.id) ?? false;
          return (
            <button
              key={b.id}
              type="button"
              role={checkMode ? 'checkbox' : undefined}
              aria-checked={checkMode ? checked : undefined}
              // o bifa in curs nu se poate inversa (POST si DELETE paralele pe aceeasi pereche)
              disabled={checkMode && pending}
              aria-busy={pending || undefined}
              onClick={() => (checkMode ? onToggle(b.id, !checked) : onPick?.(b.id))}
              className={cn(
                'flex min-h-[3.25rem] w-full items-center gap-3 px-4 py-1.5 text-left text-sm transition-colors hover:bg-secondary focus-visible:bg-secondary focus-visible:outline-none disabled:cursor-wait',
                checked && 'bg-walnut-soft/50',
              )}
            >
              <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-md bg-surface-3 text-muted-foreground">
                {b.coverUrls[0] ? (
                  <Photo src={b.coverUrls[0]} alt="" className="h-full w-full object-cover" fallback={<Bookmark aria-hidden className="size-4" />} />
                ) : (
                  <Bookmark aria-hidden className="size-4" />
                )}
              </span>
              <span className="min-w-0 flex-1 truncate font-medium">{b.name}</span>
              <span className="text-xs tabular-nums text-muted-foreground">{b.itemsCount}</span>
              {checkMode && (
                <span
                  aria-hidden
                  className={cn(
                    'grid size-[22px] shrink-0 place-items-center rounded border',
                    checked ? 'border-walnut bg-walnut text-primary-foreground' : 'border-field bg-surface',
                  )}
                >
                  {pending ? <Loader2 className="size-3.5 animate-spin" /> : checked ? <Check className="size-3.5" strokeWidth={2.5} /> : null}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className="border-t border-border px-3 py-2.5">
        <div className="flex items-center gap-2">
          <Input
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (create.isError) create.reset();
            }}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              submitNew();
            }}
            aria-label={t('boardNameLabel')}
            placeholder={t('createBoard')}
            maxLength={BOARD_NAME_MAX}
            autoComplete="off"
            className="h-11 min-w-0 flex-1"
          />
          <button
            type="button"
            onClick={submitNew}
            disabled={create.isPending || !name.trim()}
            aria-label={t('createBoard')}
            className="grid size-11 shrink-0 place-items-center rounded-md bg-walnut text-primary-foreground transition-colors hover:bg-walnut-deep focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:bg-surface-3 disabled:text-muted-foreground"
          >
            {create.isPending ? <Loader2 aria-hidden className="size-5 animate-spin" /> : <Plus aria-hidden className="size-5" />}
          </button>
        </div>
        {err && (
          <p role="alert" className="mt-2 text-ui text-crimson">
            {err === 'BOARD_NAME_TAKEN' ? t('boardNameTaken') : t('boardError')}
          </p>
        )}
      </div>
      {footer}
    </div>
  );
}
