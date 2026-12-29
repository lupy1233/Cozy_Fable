'use client';

import type { InspirationPhotoDto, RoomType } from '@marketplace/shared';
import { useQuery } from '@tanstack/react-query';
import { Bookmark, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { RoomCover } from '@/components/media/room-cover';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { LoadError, QueryState } from '@/components/ui/query-state';
import { useSessionRole } from '@/hooks/use-auth';
import { useInfiniteInspiration } from '@/hooks/use-inspiration';
import { useBoards } from '@/hooks/use-inspiration-boards';
import { Link, useRouter } from '@/i18n/routing';
import { api } from '@/lib/api';
import { loginTarget } from '@/lib/session-lost';
import { CtaBand } from '../../_components/cta-band';
import { ActiveFilters, FilterBar, type ActiveFilter } from './filter-bar';
import { useFilterLabels } from './filter-groups';
import { chosenCount, NO_FILTERS, plain, readFilters, writeFilters, type IdeaFilters } from './idea-filters';
import { IdeaPages, IdeaPagesSkeleton } from './idea-pages';
import { NothingPublished } from './nothing-published';
import { useFreshLinks } from './photo-links';
import { RoomStrip } from './room-strip';
import { useSavedMap } from './use-saved-map';

// Caietul de idei (F6; asezat ca o revista din 2026-12-28): mobilier REAL facut de firmele partenere, din baza de date
// (firmele propun, adminul publica). Filtrele stau in adresa, cautarea lucreaza pe ideile deja aduse.

const loadWindow = () => import('./idea-window').then((m) => m.IdeaWindow);
const IdeaWindow = dynamic(loadWindow, { ssr: false });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// cu cate idei inainte de capat se aduce pagina urmatoare cat rasfoiesti in fereastra mare
const FETCH_AHEAD = 5;

// Nimic pentru filtrele acestea sau nimic publicat deloc? Prima pagina si panoul trimit aici cu ?type=…, iar un Caiet inca
// gol nu trebuie sa dea vina pe filtru. O singura idee e destul ca raspuns.
const useAnyIdea = (enabled: boolean) =>
  useQuery({
    queryKey: ['inspiration', 'any'],
    queryFn: () => api<InspirationPhotoDto[]>('/inspiration?limit=1'),
    enabled,
    staleTime: 60_000,
  });

export function InspirationGallery() {
  const t = useTranslations('Inspiration');
  const tn = useTranslations('Nav');
  const labels = useFilterLabels();
  const params = useSearchParams();
  const router = useRouter();
  const { role, user } = useSessionRole();
  const savedByPhoto = useSavedMap();
  const boards = useBoards();

  const [filters, setFilters] = useState<IdeaFilters>(() => readFilters(params));
  const [query, setQuery] = useState('');
  // PL-3: ideile unei singure firme — din ?company=<id> sau din fereastra unei idei; nu se scrie niciodata in adresa
  const [company, setCompany] = useState<{ id: string; name: string | null } | null>(() => {
    const id = params.get('company') ?? '';
    return UUID_RE.test(id) ? { id, name: null } : null;
  });
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  // adresa scrisa de noi; daca se schimba altfel (o legatura din antet, Inapoi), filtrele o urmeaza
  const written = useRef(writeFilters(filters));
  const address = writeFilters(readFilters(params));
  useEffect(() => {
    // `params` poate ramane cu un pas in urma, deci comparam cu adresa adevarata
    const now = readFilters(new URLSearchParams(window.location.search));
    if (writeFilters(now) === written.current) return;
    written.current = writeFilters(now);
    setFilters(now);
    setCompany(null);
    setQuery('');
  }, [address]);
  const apply = (next: IdeaFilters) => {
    setFilters(next);
    written.current = writeFilters(next);
    // fara drum la server: Next tine useSearchParams la zi si asa
    window.history.replaceState(null, '', `${window.location.pathname}${written.current}`);
  };

  const photos = useInfiniteInspiration({
    roomType: filters.type ?? undefined,
    colors: filters.colors,
    materials: filters.materials,
    systems: filters.systems,
    companyId: company?.id,
  });
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage, refetch } = photos;
  // ce a venit o data ramane pe pagina, chiar daca o reincarcare de mai tarziu nu reuseste
  const arrived = photos.data !== undefined;
  const loaded = useMemo(() => (photos.data?.pages ?? []).flat(), [photos.data]);
  const wanted = plain(query.trim());
  const visible = useMemo(
    () => (wanted ? loaded.filter((p) => plain(`${p.title} ${p.company.name}`).includes(wanted)) : loaded),
    [loaded, wanted],
  );

  // „nicio idee” se spune abia dupa ultima pagina
  const nothingHere = arrived && visible.length === 0 && !hasNextPage;
  const filtered = filters.type !== null || chosenCount(filters) > 0 || company !== null;
  const any = useAnyIdea(nothingHere && filtered);
  const nothingPublished = arrived && loaded.length === 0 && (filtered ? any.data?.length === 0 : true);
  const deciding = nothingHere && filtered && any.isPending;

  // Pagina urmatoare vine singura. Una care nu a venit asteapta o apasare pe buton: altfel am cere-o fara oprire.
  const mayBringNext = hasNextPage && !isFetchingNextPage && !isFetchNextPageError;
  const sentinelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !mayBringNext) return;
    const obs = new IntersectionObserver(([e]) => e.isIntersecting && void fetchNextPage(), { rootMargin: '600px' });
    obs.observe(el);
    return () => obs.disconnect();
  }, [mayBringNext, fetchNextPage]);
  // rasfoitul in fereastra mare nu se opreste la capatul paginii aduse
  useEffect(() => {
    if (openIndex !== null && openIndex >= visible.length - FETCH_AHEAD && mayBringNext) void fetchNextPage();
  }, [openIndex, visible.length, mayBringNext, fetchNextPage]);

  const onPhotoFail = useFreshLinks(photos, openIndex !== null);

  const boardCount = boards.data?.length ?? 0;
  // dupa intrarea in cont omul revine la aceleasi filtre
  const requireAuth = () => router.push(loginTarget('/inspiration', writeFilters(filters)));

  // cererea de oferte e a clientului sau a vizitatorului; firmele si adminul nu vad indemnul
  const mayRequest = !role || role === 'CLIENT';

  const active: ActiveFilter[] = [
    ...filters.colors.map((c) => ({
      key: `color-${c}`,
      label: labels.color(c) ?? c,
      swatch: c,
      remove: () => apply({ ...filters, colors: filters.colors.filter((x) => x !== c) }),
    })),
    ...filters.materials.map((m) => ({
      key: `material-${m}`,
      label: labels.material(m) ?? m,
      remove: () => apply({ ...filters, materials: filters.materials.filter((x) => x !== m) }),
    })),
    ...filters.systems.map((s) => ({
      key: `system-${s}`,
      label: labels.system(s) ?? s,
      remove: () => apply({ ...filters, systems: filters.systems.filter((x) => x !== s) }),
    })),
  ];
  if (company) {
    const name = company.name ?? loaded.find((p) => p.company.id === company.id)?.company.name;
    active.unshift({
      key: 'company',
      label: name ? t('companyFilter', { name }) : t('companyFilterUnknown'),
      remove: () => setCompany(null),
    });
  }
  const clearAll = () => {
    apply(NO_FILTERS);
    setCompany(null);
    setQuery('');
  };
  // din fereastra unei idei: doar filtrul atins, iar lista noua se vede de la inceput
  const showOnly = (next: IdeaFilters, only: InspirationPhotoDto['company'] | null = null) => {
    setOpenIndex(null);
    apply(next);
    setCompany(only && { id: only.id, name: only.name });
    setQuery('');
    window.scrollTo({ top: 0 });
  };

  const header = (
    <header>
      <div className="flex items-center justify-between gap-4">
        <h1 className="page-title min-w-0 break-words">{t('title')}</h1>
        {!nothingPublished && (
          <Button asChild variant="outline" className="h-11 shrink-0 rounded-full px-4">
            <Link href={role ? '/inspiration/boards' : '/login?redirect=/inspiration/boards'}>
              <Bookmark className="!size-[18px] text-walnut" aria-hidden />
              <span className="max-sm:sr-only">{t('myBoards')}</span>
              {boardCount > 0 && <span className="tabular-nums text-muted-foreground max-sm:text-foreground">{boardCount}</span>}
            </Link>
          </Button>
        )}
      </div>
      <p className="page-lead mt-2">{nothingPublished ? t('none.lead') : t('subtitle')}</p>
    </header>
  );

  if (nothingPublished) {
    return (
      <div className="flex flex-col gap-6 sm:gap-8">
        {header}
        <NothingPublished first={filters.type} mayRequest={mayRequest} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-[18px] sm:gap-5">
      {header}
      <div className="flex flex-col gap-3 lg:gap-4">
        <RoomStrip value={filters.type} onChange={(type: RoomType | null) => apply({ ...filters, type })} />
        <FilterBar
          query={query}
          onQuery={setQuery}
          filters={filters}
          onFilters={apply}
          count={arrived && !hasNextPage && !deciding ? visible.length : null}
        />
        <ActiveFilters items={active} onClear={clearAll} />
      </div>

      <QueryState
        pending={photos.isPending || deciding}
        error={!arrived}
        onRetry={() => void refetch()}
        skeleton={<IdeaPagesSkeleton />}
        // o eroare nu inseamna „nicio idee”
        errorFallback={<LoadError title={t('loadError')} onRetry={() => void refetch()} className="mx-auto w-full max-w-xl" />}
      >
        {nothingHere && (
          <EmptyState
            variant="card"
            // pe telefon poza e mai mica: mesajul si butonul trebuie sa incapa sub filtre, fara derulare
            pictureClassName="max-sm:max-w-[168px]"
            picture={
              <RoomCover roomTypes={[filters.type ?? 'LIVING']} size="card" ratio="fill" source="form" single sizes="320px" className="rounded-none" />
            }
            title={wanted ? t('emptySearch', { query: query.trim() }) : t('emptyFilters')}
            hint={t(wanted && filtered ? 'emptyHint' : wanted ? 'emptyHintSearch' : 'emptyHintFilters')}
            action={
              <Button type="button" variant="walnut" size="lg" onClick={filtered ? clearAll : () => setQuery('')}>
                {t(filtered ? 'clearFilters' : 'clearSearch')}
              </Button>
            }
          />
        )}
        {visible.length > 0 && (
          <div onPointerDownCapture={() => void loadWindow()}>
            <IdeaPages
              photos={visible}
              savedByPhoto={savedByPhoto}
              authed={!!user}
              onRequireAuth={requireAuth}
              onOpen={setOpenIndex}
              onFail={onPhotoFail}
              band={
                mayRequest && (
                  <CtaBand title={t('nextStep.title')} body={t('nextStep.body')} href="/requests/new" label={tn('createRequest')} />
                )
              }
            />
          </div>
        )}
      </QueryState>

      {/* paginile urmatoare vin singure; butonul ramane pentru cine nu deruleaza */}
      {hasNextPage && (
        <div ref={sentinelRef} className="flex flex-col items-center gap-3 pt-2">
          {isFetchNextPageError && !isFetchingNextPage && (
            <p role="alert" className="text-center text-sm text-crimson">
              {t('moreError')}
            </p>
          )}
          <Button type="button" variant="outline" size="lg" onClick={() => void fetchNextPage()} disabled={isFetchingNextPage}>
            {isFetchingNextPage && <Loader2 aria-hidden className="animate-spin" />}
            {isFetchingNextPage && wanted ? t('searchingMore') : t('loadMore')}
          </Button>
        </div>
      )}

      {openIndex !== null && visible[openIndex] && (
        <IdeaWindow
          photos={visible}
          index={openIndex}
          onNavigate={setOpenIndex}
          onClose={() => setOpenIndex(null)}
          partial={hasNextPage}
          savedByPhoto={savedByPhoto}
          authed={!!user}
          onRequireAuth={requireAuth}
          onFilter={showOnly}
          onCompany={visible[openIndex].company.id === company?.id ? undefined : (c) => showOnly(NO_FILTERS, c)}
        />
      )}
    </div>
  );
}
