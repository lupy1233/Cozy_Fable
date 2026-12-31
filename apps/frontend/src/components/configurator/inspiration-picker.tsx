'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, FolderHeart, Images } from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  MAX_REQUEST_INSPIRATION_PHOTOS,
  type InspirationPhotoDto,
  type RoomType,
} from '@marketplace/shared';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { FilterChips } from '@/components/ui/filter-chips';
import { QueryState } from '@/components/ui/query-state';
import { LoadingRegion, Skeleton } from '@/components/ui/skeleton';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useMe } from '@/hooks/use-auth';
import { useInspiration } from '@/hooks/use-inspiration';
import { useBoardDetail, useBoards } from '@/hooks/use-inspiration-boards';
import { useConfiguratorStore } from '@/stores/configurator-store';
import { cn } from '@/lib/utils';
import { INSPIRATION_ROOM_TYPES } from './inspiration-room-types';
import { InspirationSelectionCard } from './inspiration-selection-card';

// Alegerea pozelor de inspiratie din galerie, direct in formular (F6, item 3).
// Selectia (max 10) intra in cerere la publish; firmele o vad pe detaliu.
// R7 (feedback PO r3): al doilea tab cu colectiile utilizatorului (caietul de
// idei) — pozele salvate pe boards se pot alege direct, fara re-cautare.

const MAX_SELECTED = MAX_REQUEST_INSPIRATION_PHOTOS;

type PickerTab = 'gallery' | 'boards';

// rezultatul ultimului "Adauga toata colectia" (E-client-34)
type AddAllResult =
  | { kind: 'all'; added: number }
  | { kind: 'partial'; added: number; total: number }
  | { kind: 'already' }
  | { kind: 'cap' };

// placeholder de incarcare pentru grilele de poze / colectii
function GridSkeleton() {
  return (
    <LoadingRegion className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {Array.from({ length: 6 }, (_, i) => (
        <Skeleton key={i} className="aspect-[4/3] w-full rounded-lg" />
      ))}
    </LoadingRegion>
  );
}

// Grila comuna de poze cu toggle de selectie — galerie si colectii arata identic.
function PhotoGrid({
  photos,
  selected,
  onToggle,
}: {
  photos: InspirationPhotoDto[];
  selected: string[];
  onToggle: (photo: InspirationPhotoDto) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {photos.map((p) => {
        const isSel = selected.includes(p.id);
        return (
          <button
            key={p.id}
            type="button"
            onClick={() => onToggle(p)}
            aria-pressed={isSel}
            className={cn(
              'group relative rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut focus-visible:ring-offset-2',
            )}
          >
            <span
              className={cn(
                'photo-frame relative block overflow-hidden rounded-lg bg-surface-3 transition-shadow',
                isSel && 'shadow-[0_0_0_3px_hsl(var(--walnut))]',
              )}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={p.imageUrl ?? ''}
                alt={p.title}
                loading="lazy"
                className="lift-photo aspect-[4/3] w-full object-cover"
              />
              <span
                aria-hidden
                className={cn(
                  'absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-full shadow-sm',
                  isSel ? 'bg-walnut text-white' : 'bg-surface/90 text-transparent ring-1 ring-border-2',
                )}
              >
                <Check className="h-4 w-4" strokeWidth={2.5} />
              </span>
            </span>
            <span className="block truncate px-0.5 pt-1.5 text-ui font-medium">
              {p.title}
              <span className="block truncate text-xs font-normal text-muted-foreground">
                {p.company.name}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function InspirationPicker({ blockedNoteIds = [] }: { blockedNoteIds?: string[] }) {
  const t = useTranslations('Configurator');
  const tc = useTranslations('Configurator');
  const ti = useTranslations('Inspiration');
  const me = useMe();
  const authed = !!me.data;
  const selected = useConfiguratorStore((s) => s.inspirationPhotoIds);
  const setSelected = useConfiguratorStore((s) => s.setInspirationPhotos);
  const addPhotos = useConfiguratorStore((s) => s.addInspirationPhotos);
  const setNote = useConfiguratorStore((s) => s.setInspirationNote);
  const setRoom = useConfiguratorStore((s) => s.setInspirationRoom);
  const meta = useConfiguratorStore((s) => s.inspirationMeta);
  const roomInstances = useConfiguratorStore((s) => s.roomInstances);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<PickerTab>('gallery');
  const [type, setType] = useState<RoomType | null>(null);
  const [boardId, setBoardId] = useState<string | null>(null);
  const [addAllResult, setAddAllResult] = useState<AddAllResult | null>(null);

  const gallery = useInspiration({ roomType: type ?? undefined }, open && tab === 'gallery');
  // colectiile utilizatorului (caietul de idei) — doar pentru conturi logate
  const boards = useBoards(open && tab === 'boards');
  const boardDetail = useBoardDetail(open && tab === 'boards' ? boardId ?? '' : '');
  // pozele deja alese, pentru thumbnails (independent de filtrul din dialog)
  const chosen = useInspiration({ ids: selected }, selected.length > 0);

  // Pozele retrase/sterse din galerie dupa ce au fost alese nu mai vin din
  // ?ids= — le scoatem din draft (serverul le-ar respinge la publicare cu
  // INSPIRATION_UNAVAILABLE) si ii spunem clientului. Doar dupa un raspuns reusit,
  // o singura data per selectie (ref), ca sa nu stergem nimic pe o eroare de retea.
  const [unavailableCount, setUnavailableCount] = useState(0);
  const checkedSelection = useRef<string | null>(null);
  useEffect(() => {
    if (!chosen.isSuccess || selected.length === 0) return;
    const key = selected.join(',');
    if (checkedSelection.current === key) return;
    checkedSelection.current = key;
    const available = new Set((chosen.data ?? []).map((p) => p.id));
    const kept = selected.filter((id) => available.has(id));
    if (kept.length < selected.length) {
      setUnavailableCount(selected.length - kept.length);
      setSelected(kept);
    }
  }, [chosen.isSuccess, chosen.data, selected, setSelected]);

  const toggle = (photo: InspirationPhotoDto) => {
    if (selected.includes(photo.id)) {
      setSelected(selected.filter((x) => x !== photo.id));
    } else if (selected.length < MAX_SELECTED) {
      // camera se sugereaza din tipul pozei (doar daca exista exact una de acel tip)
      addPhotos([{ photoId: photo.id, roomType: photo.roomType }]);
    }
  };

  // E-client-34: toata colectia dintr-o miscare, cu notitele si camera salvate in colectie
  const itemsById = new Map((boardDetail.data?.items ?? []).map((i) => [i.photoId, i]));
  const addWholeBoard = () => {
    const photos = boardDetail.data?.photos ?? [];
    if (photos.length === 0) return;
    if (selected.length >= MAX_SELECTED) {
      setAddAllResult({ kind: 'cap' });
      return;
    }
    const fresh = photos.filter((p) => !selected.includes(p.id));
    const { added, skipped } = addPhotos(
      photos.map((p) => ({
        photoId: p.id,
        note: itemsById.get(p.id)?.note,
        roomType: itemsById.get(p.id)?.roomType ?? p.roomType,
      })),
    );
    if (fresh.length === 0) setAddAllResult({ kind: 'already' });
    else if (skipped > 0) setAddAllResult({ kind: 'partial', added, total: fresh.length });
    else setAddAllResult({ kind: 'all', added });
  };

  const openDialog = () => {
    setTab('gallery');
    setBoardId(null);
    setAddAllResult(null);
    setOpen(true);
  };

  const chosenById = new Map((chosen.data ?? []).map((p) => [p.id, p]));
  const pickerRooms = roomInstances.map((r) => ({ localId: r.localId, roomType: r.roomType }));

  return (
    <div className="rounded-xl bg-surface-2 p-5 shadow-well sm:p-6">
      <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="heading-card">{t('inspirationPicker.title')}</h3>
          <p className="mt-1 max-w-prose text-sm text-muted-foreground">
            {t('inspirationPicker.subtitle', { max: MAX_SELECTED })}
          </p>
        </div>
        <Button type="button" variant="outline" size="lg" className="shrink-0 max-sm:w-full" onClick={openDialog}>
          <Images aria-hidden />
          {t('inspirationPicker.browse')}
        </Button>
      </div>

      {unavailableCount > 0 && (
        <Alert tone="amber" className="mt-3">
          {t('inspirationPicker.unavailableRemoved', { count: unavailableCount })}
        </Alert>
      )}

      {/* selectia curenta: poza + notita + camera (E-client-34) */}
      {selected.length > 0 && (
        <>
          <p className="mt-4 max-w-prose text-ui text-muted-foreground">{t('inspirationPicker.notesVisibleHint')}</p>
          <ul className="mt-3 flex flex-col gap-3">
            {selected.map((id) => (
              <InspirationSelectionCard
                key={id}
                photoId={id}
                photo={chosenById.get(id)}
                note={meta?.[id]?.note ?? ''}
                roomLocalId={meta?.[id]?.roomLocalId ?? ''}
                rooms={pickerRooms}
                blocked={blockedNoteIds.includes(id)}
                onNoteChange={setNote}
                onRoomChange={setRoom}
                onRemove={(photoId) => setSelected(selected.filter((x) => x !== photoId))}
              />
            ))}
          </ul>
        </>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        {/* B1: dialogul e o coloana cu inaltime maxima fixa — doar zona cu
            poze deruleaza, iar bara de confirmare e footer adevarat, mereu
            asezata pe marginea de jos (fara sticky + margini negative) */}
        <DialogContent className="flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-3xl flex-col overflow-hidden p-0 sm:max-h-[85vh]">
          {/* shrink-0 pe copii: randul de filtre deruleaza in lateral, deci coloana l-ar strange pana la o dunga */}
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-5 sm:p-6 [&>*]:shrink-0">
            <DialogHeader className="mb-0 pr-8">
              <DialogTitle>{t('inspirationPicker.dialogTitle')}</DialogTitle>
            </DialogHeader>

            {/* taburi: galeria publica / colectiile mele (doar logat) */}
            {authed && (
              <div className="flex gap-1 rounded-lg bg-surface-2 p-1 text-sm shadow-well">
                {(['gallery', 'boards'] as PickerTab[]).map((tb) => (
                  <button
                    key={tb}
                    type="button"
                    aria-pressed={tab === tb}
                    onClick={() => {
                      setTab(tb);
                      setBoardId(null);
                      setAddAllResult(null);
                    }}
                    className={cn(
                      'flex min-h-11 flex-1 items-center justify-center gap-2 rounded-md px-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut',
                      tab === tb ? 'bg-surface font-semibold shadow-sm' : 'font-medium text-ink-2',
                    )}
                  >
                    {tb === 'gallery' ? (
                      <Images aria-hidden className="h-4 w-4 text-walnut" />
                    ) : (
                      <FolderHeart aria-hidden className="h-4 w-4 text-walnut" />
                    )}
                    {t(`inspirationPicker.${tb === 'gallery' ? 'tabGallery' : 'tabBoards'}`)}
                  </button>
                ))}
              </div>
            )}

            {tab === 'gallery' && (
              <>
                {/* un singur rand derulabil pe telefon, pana la marginile dialogului (p-5) */}
                <FilterChips<'ALL' | RoomType>
                  scroll
                  className="max-sm:-mx-5 max-sm:px-5"
                  allowDeselect
                  label={ti('roomFilterLabel')}
                  value={type ?? 'ALL'}
                  onChange={(v) => setType(v === null || v === 'ALL' ? null : v)}
                  options={[
                    { value: 'ALL', label: ti('all') },
                    ...INSPIRATION_ROOM_TYPES.map((rt) => ({ value: rt, label: tc(`rooms.type.${rt}`) })),
                  ]}
                />

                {/* un server care nu raspunde nu inseamna „nicio idee” */}
                <QueryState pending={gallery.isPending} error={gallery.isError && !gallery.data} onRetry={() => void gallery.refetch()} skeleton={<GridSkeleton />}>
                  {(gallery.data ?? []).length === 0 && <EmptyState icon={Images} title={ti('empty')} />}
                  <PhotoGrid photos={gallery.data ?? []} selected={selected} onToggle={toggle} />
                </QueryState>
              </>
            )}

            {tab === 'boards' && !boardId && (
              <>
                <QueryState pending={boards.isPending} error={boards.isError && !boards.data} onRetry={() => void boards.refetch()} skeleton={<GridSkeleton />}>
                  {(boards.data ?? []).length === 0 && <EmptyState icon={FolderHeart} title={t('inspirationPicker.boardsEmpty')} />}
                </QueryState>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {(boards.data ?? []).map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => {
                        setBoardId(b.id);
                        setAddAllResult(null);
                      }}
                      className="group rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut focus-visible:ring-offset-2"
                    >
                      <div className="photo-frame relative grid aspect-[4/3] w-full grid-cols-3 gap-0.5 overflow-hidden rounded-lg bg-surface-3">
                        {b.coverUrls.length === 0 && (
                          <span className="picture-ground col-span-3 grid place-items-center text-walnut">
                            <FolderHeart aria-hidden className="h-7 w-7" />
                          </span>
                        )}
                        {b.coverUrls.slice(0, 3).map((url, i) => (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            key={i}
                            src={url}
                            alt=""
                            className={cn('h-full w-full object-cover', i === 0 && b.coverUrls.length === 1 && 'col-span-3')}
                          />
                        ))}
                      </div>
                      <span className="block truncate px-0.5 pt-1.5 text-ui font-medium">
                        {b.name}
                        <span className="block text-xs font-normal text-muted-foreground">
                          {t('inspirationPicker.boardCount', { count: b.itemsCount })}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              </>
            )}

            {tab === 'boards' && boardId && (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="lg"
                    className="-ml-2 px-3"
                    onClick={() => {
                      setBoardId(null);
                      setAddAllResult(null);
                    }}
                  >
                    <ArrowLeft aria-hidden />
                    {t('inspirationPicker.backToBoards')}
                  </Button>
                  <span className="heading-card">{boardDetail.data?.name ?? ''}</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    className="ml-auto max-sm:w-full"
                    disabled={
                      boardDetail.isPending ||
                      (boardDetail.data?.photos ?? []).length === 0 ||
                      selected.length >= MAX_SELECTED
                    }
                    onClick={addWholeBoard}
                  >
                    <FolderHeart aria-hidden />
                    {t('inspirationPicker.addWholeBoard', { count: boardDetail.data?.photos.length ?? 0 })}
                  </Button>
                </div>
                {addAllResult && (
                  <Alert tone={addAllResult.kind === 'all' ? 'sage' : 'amber'} role="status">
                    {addAllResult.kind === 'all' &&
                      t('inspirationPicker.addedAll', { added: addAllResult.added })}
                    {addAllResult.kind === 'partial' &&
                      t('inspirationPicker.addedPartial', {
                        added: addAllResult.added,
                        total: addAllResult.total,
                        max: MAX_SELECTED,
                      })}
                    {addAllResult.kind === 'already' && t('inspirationPicker.allAlreadySelected')}
                    {addAllResult.kind === 'cap' && t('inspirationPicker.capReached', { max: MAX_SELECTED })}
                  </Alert>
                )}
                <QueryState pending={boardDetail.isPending} error={boardDetail.isError && !boardDetail.data} onRetry={() => void boardDetail.refetch()} skeleton={<GridSkeleton />}>
                  {(boardDetail.data?.photos ?? []).length === 0 && <EmptyState icon={Images} title={ti('empty')} />}
                  <PhotoGrid photos={boardDetail.data?.photos ?? []} selected={selected} onToggle={toggle} />
                </QueryState>
              </>
            )}

          </div>

          {/* footerul de confirmare: contorul selectiei + Continua, mereu
              vizibile sub zona derulanta; inchide dialogul cu selectia facuta */}
          <div className="flex shrink-0 items-center justify-between gap-3 border-t border-border bg-surface px-5 py-3 sm:px-6">
            <span className="text-ui text-muted-foreground">
              {t('inspirationPicker.selectedCount', { count: selected.length, max: MAX_SELECTED })}
            </span>
            <Button type="button" variant="walnut" size="xl" onClick={() => setOpen(false)}>
              {t('inspirationPicker.confirm')}
              <ArrowRight aria-hidden />
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
