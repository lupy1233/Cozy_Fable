'use client';

import type { InspirationBoardItemMetaDto, InspirationPhotoDto, MAX_REQUEST_INSPIRATION_PHOTOS } from '@marketplace/shared';
import { ArrowLeft, Check, Loader2, MoreHorizontal, Pencil, Trash2, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useParams } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { RoomCover } from '@/components/media/room-cover';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { LoadError } from '@/components/ui/query-state';
import { LoadingRegion, Skeleton } from '@/components/ui/skeleton';
import { useSessionRole } from '@/hooks/use-auth';
import {
  useBoardDetail,
  useDeleteBoard,
  useMovePhoto,
  useRenameBoard,
  useSavePhoto,
  useUnsavePhoto,
  useUpdateBoardItem,
} from '@/hooks/use-inspiration-boards';
import { useLoadingTimeout } from '@/hooks/use-loading-timeout';
import { Link, useRouter } from '@/i18n/routing';
import { ApiError, isUnauthorizedError } from '@/lib/api';
import { ActionConfirmDialog } from '../../../_components/action-confirm-dialog';
import { PublicShell } from '../../../_components/public-shell';
import { BOARD_NAME_MAX } from '../../_components/board-picker';
import { useFreshLinks } from '../../_components/photo-links';
import { useSavedMap } from '../../_components/use-saved-map';
import { useAccountPage } from '../_components/use-account-page';
import { BoardItem, menuButton, menuItem, useAfterMenu } from './_components/board-item';

const loadWindow = () => import('../../_components/idea-window').then((m) => m.IdeaWindow);
const IdeaWindow = dynamic(loadWindow, { ssr: false });

const GRID = 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-5';
// cate idei primeste o cerere; din pachetul comun vine doar tipul, deci o alta limita acolo opreste compilarea aici
const REQUEST_MAX: typeof MAX_REQUEST_INSPIRATION_PHOTOS = 10;
// raspunsurile care chiar spun „nu exista” sau „nu e a ta”; orice altceva e o eroare de incarcare
const GONE = [400, 403, 404];

// ultima salvare scoasa din colectie — cat sa poata fi pusa inapoi din bara "Anuleaza"
type RemovedItem = {
  photoId: string;
  title: string;
  note: InspirationBoardItemMetaDto['note'];
  roomType: InspirationBoardItemMetaDto['roomType'];
  status: 'idle' | 'pending' | 'error';
};

export default function BoardDetailPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <PublicShell>
      <BoardDetail id={id} />
    </PublicShell>
  );
}

// O colectie (item 8): salvarile cu notitele lor; poza se deschide mare. Redenumirea si stergerea stau in meniul „⋯”.
function BoardDetail({ id }: { id: string }) {
  const t = useTranslations('Inspiration');
  const router = useRouter();
  const account = useAccountPage();
  const { role, user } = useSessionRole();
  const board = useBoardDetail(id);
  const rename = useRenameBoard(id);
  const del = useDeleteBoard();
  const unsave = useUnsavePhoto();
  const save = useSavePhoto();
  const move = useMovePhoto();
  const updateItem = useUpdateBoardItem(id);
  const savedByPhoto = useSavedMap();
  const { after, onCloseAutoFocus } = useAfterMenu();
  // 401: raspunsul lui „cine sunt eu” duce la login; pana pleaca, ramane scheletul
  const waiting = board.isPending || isUnauthorizedError(board.error);
  const { timedOut, restart } = useLoadingTimeout(waiting);
  const [editing, setEditing] = useState(false);
  // campul de nume ia locul titlului si al meniului; la inchidere, focusul se intoarce la „⋯”, de unde s-a pornit
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  useEffect(() => {
    if (wasEditing.current && !editing) menuTrigger.current?.focus();
    wasEditing.current = editing;
  }, [editing]);
  const [name, setName] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const onPhotoFail = useFreshLinks(board, openIndex !== null);
  // salvarile cu un DELETE in curs
  const [removingIds, setRemovingIds] = useState<string[]>([]);
  const [failed, setFailed] = useState<Record<string, 'remove' | 'move'>>({});
  const [removed, setRemoved] = useState<RemovedItem | null>(null);
  // Cardul scos dispare cu focusul pe el: de la tastatura se continua de la bara cu „Anulează”, nu de la inceputul paginii.
  // Pe bara, nu pe buton: un Enter tinut apasat ar pune ideea la loc. O data de fiecare stare a barei, nu la orice reimprospatare.
  const undoBar = useRef<HTMLDivElement>(null);
  const gone = removed && !board.data?.photos.some((p) => p.id === removed.photoId) ? `${removed.photoId} ${removed.status}` : null;
  useEffect(() => {
    if (gone && document.activeElement === document.body) undoBar.current?.focus({ preventScroll: true });
  }, [gone]);

  // Bara dispare si ea cu focusul pe un buton al ei: dupa „Anulează” se continua de la ideea intoarsa in colectie, dupa
  // inchidere de la titlu. Daca intre timp omul a mers in alta parte, ramane unde e.
  const title = useRef<HTMLHeadingElement>(null);
  const grid = useRef<HTMLUListElement>(null);
  const [afterBar, setAfterBar] = useState<{ idea: string | null } | null>(null);
  const backAt = afterBar?.idea ? (board.data?.photos.findIndex((p) => p.id === afterBar.idea) ?? -1) : -1;
  useEffect(() => {
    if (!afterBar || removed || (afterBar.idea && backAt < 0)) return;
    setAfterBar(null);
    if (document.activeElement !== document.body) return;
    const target = afterBar.idea ? grid.current?.children[backAt]?.querySelector('button') : title.current;
    target?.focus();
  }, [afterBar, backAt, removed]);

  const backLink = (
    <Link href="/inspiration/boards" className="quiet-link -mt-3 mb-1 text-sm">
      <ArrowLeft aria-hidden className="size-4" />
      {t('myBoards')}
    </Link>
  );
  if (account.failed) return <LoadError onRetry={account.retry} className="mx-auto w-full max-w-xl" />;
  if (waiting) {
    if (timedOut) {
      return (
        <>
          {backLink}
          <LoadError
            slow
            onRetry={() => {
              restart();
              void board.refetch();
            }}
            className="mx-auto w-full max-w-xl"
          />
        </>
      );
    }
    return (
      <LoadingRegion className="flex flex-col gap-8">
        <div className="flex flex-col gap-3">
          <Skeleton className="h-10 w-64 max-w-full" />
          <Skeleton className="h-4 w-80 max-w-full" />
        </div>
        <div className={GRID}>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="aspect-[4/3] w-full rounded-xl" />
          ))}
        </div>
      </LoadingRegion>
    );
  }
  if (!board.data) {
    if (!(board.error instanceof ApiError && GONE.includes(board.error.status))) {
      return (
        <>
          {backLink}
          <LoadError title={t('boardLoadError')} onRetry={() => void board.refetch()} className="mx-auto w-full max-w-xl" />
        </>
      );
    }
    return (
      <EmptyState
        variant="card"
        picture={<RoomCover roomTypes={['LIVING']} size="card" ratio="fill" source="form" single sizes="320px" className="rounded-none" />}
        title={<h1>{t('boardNotFound')}</h1>}
        action={
          <Button asChild variant="walnut" size="lg">
            <Link href="/inspiration/boards">{t('myBoards')}</Link>
          </Button>
        }
      />
    );
  }

  const b = board.data;
  const metaByPhoto = new Map(b.items.map((i) => [i.photoId, i]));
  // cererea de oferte o face clientul — firmele/adminul nu primesc butonul
  const canRequest = role === 'CLIENT' && b.photos.length > 0;
  const renameErr = rename.error instanceof ApiError ? rename.error.code : rename.isError ? 'UNKNOWN' : null;

  const startRename = () => {
    rename.reset();
    setName(b.name);
    setEditing(true);
  };
  const closeRename = () => {
    rename.reset();
    setEditing(false);
  };
  const saveRename = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || trimmed === b.name) return closeRename();
    rename.mutate(trimmed, { onSuccess: () => setEditing(false) });
  };

  const setFailure = (photoId: string, what: 'remove' | 'move' | null) =>
    setFailed(({ [photoId]: _, ...rest }) => (what ? { ...rest, [photoId]: what } : rest));

  const removeItem = async (photo: InspirationPhotoDto) => {
    if (removingIds.includes(photo.id)) return;
    const meta = metaByPhoto.get(photo.id);
    setFailure(photo.id, null);
    setRemovingIds((ids) => [...ids, photo.id]);
    try {
      await unsave.mutateAsync({ boardId: id, photoId: photo.id });
      setRemoved({
        photoId: photo.id,
        title: photo.title,
        note: meta?.note ?? null,
        roomType: meta?.roomType ?? null,
        status: 'idle',
      });
    } catch {
      // starea "Salvat" o readuce hook-ul (onError); cardul ramane in colectie si spune ce nu a mers
      setFailure(photo.id, 'remove');
    } finally {
      setRemovingIds((ids) => ids.filter((x) => x !== photo.id));
    }
  };

  const moveItem = (photo: InspirationPhotoDto, targetBoardId: string) => {
    setFailure(photo.id, null);
    move.mutate({ boardId: id, photoId: photo.id, targetBoardId }, { onError: () => setFailure(photo.id, 'move') });
  };

  // "Anuleaza": aceeasi poza se salveaza din nou in colectie (POST idempotent), apoi
  // notita si camera se pun la loc (PATCH) — doar cu mutatiile existente. Salvarea
  // revine prima in colectie (cea mai noua). La esec, a doua incercare reia ambii pasi.
  const undoRemove = async () => {
    const target = removed;
    if (!target || target.status === 'pending') return;
    // intre timp poate fi scoasa alta salvare: atingem bara doar daca e tot a acesteia
    const patchBar = (next: RemovedItem | null) => setRemoved((cur) => (cur && cur.photoId === target.photoId ? next : cur));
    patchBar({ ...target, status: 'pending' });
    try {
      await save.mutateAsync({ boardId: id, photoId: target.photoId });
      if (target.note !== null || target.roomType !== null) {
        await updateItem.mutateAsync({ photoId: target.photoId, note: target.note, roomType: target.roomType });
      }
      setAfterBar({ idea: target.photoId });
      patchBar(null);
    } catch {
      patchBar({ ...target, status: 'error' });
    }
  };

  return (
    <div className="flex flex-col gap-6 sm:gap-8">
      <header>
        {backLink}
        <div className="flex flex-wrap items-start justify-between gap-x-10 gap-y-5">
          <div className="min-w-0 flex-1 basis-[280px]">
            {editing ? (
              <form onSubmit={saveRename} className="flex max-w-lg items-center gap-2">
                <Input
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Escape' && closeRename()}
                  maxLength={BOARD_NAME_MAX}
                  aria-label={t('renameBoard')}
                  className="h-12 min-w-0 flex-1"
                />
                <Button type="submit" variant="walnut" size="icon" aria-label={t('renameSave')} disabled={rename.isPending} className="size-12">
                  {rename.isPending ? <Loader2 className="animate-spin" aria-hidden /> : <Check aria-hidden />}
                </Button>
                <Button type="button" variant="outline" size="icon" onClick={closeRename} aria-label={t('close')} className="size-12">
                  <X aria-hidden />
                </Button>
              </form>
            ) : (
              <div className="flex items-start justify-between gap-3 sm:justify-start">
                <h1 ref={title} tabIndex={-1} className="page-title min-w-0 scroll-mt-24 break-words outline-none">{b.name}</h1>
                <DropdownMenu>
                  <DropdownMenuTrigger ref={menuTrigger} aria-label={t('boardMenu')} className={menuButton}>
                    <MoreHorizontal aria-hidden className="size-5" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent onCloseAutoFocus={onCloseAutoFocus}>
                    <DropdownMenuItem className={menuItem} onSelect={after(startRename)}>
                      <Pencil aria-hidden />
                      {t('renameBoard')}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      className={menuItem}
                      tone="danger"
                      onSelect={after(() => {
                        del.reset();
                        setDeleting(true);
                      })}
                    >
                      <Trash2 aria-hidden />
                      {t('deleteBoard')}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            )}
            {editing && renameErr && (
              <p role="alert" className="mt-2 text-sm text-crimson">
                {renameErr === 'BOARD_NAME_TAKEN' ? t('boardNameTaken') : t('boardError')}
              </p>
            )}
            {/* colectia goala o spune cardul de sub antet */}
            {b.itemsCount > 0 && (
              <>
                <p className="page-lead mt-2">{t('pinCount', { n: b.itemsCount })}</p>
                {role === 'CLIENT' && <p className="text-sm text-muted-foreground">{t('notesPrivate')}</p>}
              </>
            )}
          </div>
          {canRequest && (
            <div className="w-full sm:w-[280px]">
              <Button asChild variant="walnut" size="xl" className="w-full">
                <Link href="/requests/new">{t('useInRequest')}</Link>
              </Button>
              <p className="mt-2 text-balance text-ui text-muted-foreground sm:text-center">
                {b.photos.length > REQUEST_MAX ? t('useInRequestHintMax', { max: REQUEST_MAX }) : t('useInRequestHint')}
              </p>
            </div>
          )}
        </div>
      </header>

      {b.photos.length === 0 ? (
        <EmptyState
          variant="card"
          picture={<RoomCover roomTypes={['LIVING']} size="card" ratio="fill" source="form" single sizes="320px" className="rounded-none" />}
          title={t('boardEmpty')}
          hint={t('boardEmptyHint')}
          action={
            <Button asChild variant="walnut" size="lg">
              <Link href="/inspiration">{t('exploreGallery')}</Link>
            </Button>
          }
        />
      ) : (
        <ul ref={grid} className={GRID} onPointerDownCapture={() => void loadWindow()}>
          {b.photos.map((photo, index) => (
            <BoardItem
              key={photo.id}
              photo={photo}
              boardId={id}
              meta={metaByPhoto.get(photo.id)}
              removing={removingIds.includes(photo.id)}
              error={failed[photo.id] ?? null}
              onOpen={() => setOpenIndex(index)}
              onRemove={() => void removeItem(photo)}
              onMove={(target) => moveItem(photo, target)}
              onPhotoFail={onPhotoFail}
            />
          ))}
        </ul>
      )}

      {/* bara de dupa "Scoate" (sau de dupa debifarea din fereastra mare): ramane la marginea de jos a ecranului pana la "Anuleaza" sau inchidere */}
      {removed && (
        <div
          ref={undoBar}
          role="status"
          tabIndex={-1}
          className="sticky bottom-4 z-20 flex max-w-full items-center gap-x-3 self-center rounded-xl border border-border bg-surface py-2 pl-4 pr-2 text-sm shadow-lg outline-none"
        >
          <span className="min-w-0 break-words">{removed.status === 'error' ? t('undoError') : t('removedFromBoard', { title: removed.title })}</span>
          <Button type="button" variant="outline" className="h-11 shrink-0" onClick={() => void undoRemove()} disabled={removed.status === 'pending'}>
            {removed.status === 'pending' && <Loader2 className="animate-spin" aria-hidden />}
            {t('undo')}
          </Button>
          <button
            type="button"
            onClick={() => {
              setAfterBar({ idea: null });
              setRemoved(null);
            }}
            aria-label={t('close')}
            className="grid size-11 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
      )}

      {openIndex !== null && b.photos[openIndex] && (
        <IdeaWindow
          photos={b.photos}
          index={openIndex}
          onNavigate={setOpenIndex}
          onClose={() => setOpenIndex(null)}
          savedByPhoto={savedByPhoto}
          authed={!!user}
          onRequireAuth={() => undefined}
          // debifata chiar din colectia deschisa: ca la „Scoate”. Fereastra se inchide, altfel bara cu „Anulează” ar sta sub ea
          onRemoveFrom={(photo, boardId) => {
            if (boardId !== id) return false;
            setOpenIndex(null);
            void removeItem(photo);
            return true;
          }}
          more={(p) => {
            const note = metaByPhoto.get(p.id)?.note;
            return (
              note && (
                <section>
                  <h3 className="heading-card">{t('noteLabel')}</h3>
                  <p className="mt-2 whitespace-pre-line break-words rounded-lg bg-surface-2 px-4 py-3 text-sm text-ink-2 shadow-well">{note}</p>
                </section>
              )
            );
          }}
        />
      )}

      <ActionConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={t('deleteBoardTitle', { name: b.name })}
        tone="danger"
        confirmLabel={t('deleteBoard')}
        cancelLabel={t('deleteBoardKeep')}
        pendingLabel={t('deleteBoardPending')}
        pending={del.isPending}
        error={del.isError ? t('deleteBoardError') : null}
        onConfirm={() => del.mutate(id, { onSuccess: () => router.replace('/inspiration/boards') })}
      >
        <p>{t('deleteBoardBody')}</p>
      </ActionConfirmDialog>
    </div>
  );
}
