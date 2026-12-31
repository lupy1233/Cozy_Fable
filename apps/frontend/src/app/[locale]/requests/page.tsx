'use client';

import type { RequestListItemDto, RequestStatus } from '@marketplace/shared';
import { ArrowDownWideNarrow, Plus, Search } from 'lucide-react';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { Link } from '@/i18n/routing';
import { RoleOnlyScreen, useRequireAuth } from '@/lib/require-auth';
import { useMyDrafts, useMyRequests } from '@/hooks/use-requests';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { EmptyState } from '@/components/ui/empty-state';
import { FilterChips } from '@/components/ui/filter-chips';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { QueryState } from '@/components/ui/query-state';
import { Select } from '@/components/ui/select';
import { LoadingRegion, Skeleton } from '@/components/ui/skeleton';
import { FirstRequestCard } from '../_components/first-request-card';
import { byAttention, byNewest, requestStandings } from '../_components/request-standing';
import { RequestTile, tileGrid } from '../_components/request-tile';
import { useClientTodo } from '../_components/use-client-todo';
import { useOpenReports } from '../_components/use-open-reports';

// "Cererile mele": aceleasi carduri cu poza ca pe „acasă”, in aceeasi ordine si cu aceleasi cuvinte (request-standing.tsx).
// Filtrele apar doar cand au ce alege: „Ciorne” cand exista una, stadiile de la patru cereri; cautarea si ordonarea de la sapte.
// Toate se fac in browser: lista vine oricum integral (fara paginare).

const NO_REQUESTS: RequestListItemDto[] = [];
const CHIPS_FROM = 4;
const SEARCH_FROM = 7;

// fila "Ciorne" (d5): alta lista, cu memoria formularului dupa ea; se incarca doar cand contul are ciorne
const MyDraftsList = dynamic(() => import('./my-drafts-list').then((m) => m.MyDraftsList), { loading: () => <TilesSkeleton /> });

type RequestTab = 'ALL' | 'ACTIVE' | 'IN_PROGRESS' | 'DONE' | 'EXPIRED' | 'DRAFTS';
type Stage = Exclude<RequestTab, 'ALL' | 'DRAFTS'>;

const STAGES: Stage[] = ['ACTIVE', 'IN_PROGRESS', 'DONE', 'EXPIRED'];

const TAB_STATUSES: Record<Stage, RequestStatus[]> = {
  // in piata: tot ce inca aduna firme/oferte (ciornele nu mai vin din API — PO r5)
  ACTIVE: ['IN_MARKETPLACE', 'CLAIMED_PARTIAL', 'CLAIMED_FULL', 'OFFERS_RECEIVED', 'NEGOTIATION'],
  // oferta acceptata → executie → livrare (inclusiv disputa deschisa)
  IN_PROGRESS: ['ACCEPTED', 'IN_EXECUTION', 'DELIVERED_BY_COMPANY', 'DISPUTED'],
  // E-admin-platform-3: proiectul anulat de echipa Cozy Home e istoric (fara republicare)
  DONE: ['COMPLETED', 'CANCELLED'],
  EXPIRED: ['EXPIRED'],
};

type RequestSort = 'ATTENTION' | 'NEWEST';
const SORTS: RequestSort[] = ['ATTENTION', 'NEWEST'];

// fila deschisa sta in adresa (?tab=in_progress): ramane dupa „inapoi”, dupa reincarcare si la schimbarea limbii.
// Adresa se scrie doar la un click; ce a venit in ea nu se atinge.
const tabFrom = (raw: string | null): RequestTab => {
  const tab = (raw ?? '').toUpperCase();
  return tab === 'DRAFTS' || (STAGES as string[]).includes(tab) ? (tab as RequestTab) : 'ALL';
};
function writeTab(tab: RequestTab) {
  const url = new URL(window.location.href);
  if (tab === 'ALL') url.searchParams.delete('tab');
  else url.searchParams.set('tab', tab.toLowerCase());
  window.history.replaceState(window.history.state, '', url);
}

// cautare fara diacritice si fara majuscule („floresti” gaseste „Florești”)
const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

function TilesSkeleton() {
  return (
    <LoadingRegion className={tileGrid}>
      {[0, 1, 2].map((i) => (
        <div key={i} className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-x-3.5 rounded-xl bg-surface p-3 shadow sm:block sm:overflow-hidden sm:p-0">
          <Skeleton className="aspect-square rounded-lg sm:aspect-[3/2] sm:rounded-none" />
          <div className="flex flex-col gap-2.5 sm:p-4">
            <Skeleton className="h-6 w-28 rounded-full" />
            <Skeleton className="h-4 w-4/5" />
            <Skeleton className="h-3 w-3/5" />
          </div>
        </div>
      ))}
    </LoadingRegion>
  );
}

export default function MyRequestsPage() {
  const t = useTranslations('Requests');
  // f4 (review m8): fara sesiune → login cu intoarcere; alt rol → ecranul „Pagina e doar pentru clienți”
  const auth = useRequireAuth('CLIENT');
  const list = useMyRequests();
  // d5: ciornele contului (fila separata; o eroare aici nu blocheaza lista cererilor)
  const drafts = useMyDrafts();
  // ce are clientul de facut: hotaraste ordinea, deci lista o asteapta putin
  const todo = useClientTodo({ enabled: auth.status === 'ok', listReady: !!list.data });

  const asked = tabFrom(useSearchParams().get('tab'));
  const [tab, setTab] = useState<RequestTab>(asked);
  useEffect(() => setTab(asked), [asked]);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<RequestSort>('ATTENTION');

  const { byRequest: reports } = useOpenReports(list.data ?? NO_REQUESTS, todo.actions, !todo.waiting);
  const all = useMemo(() => requestStandings(list.data ?? NO_REQUESTS, todo.actions, { reports }), [list.data, todo.actions, reports]);
  const needle = fold(query.trim());
  // cautarea se aplica inaintea filelor, deci contoarele lor arata rezultatele cautarii
  const searched = useMemo(
    () => (needle ? all.filter(({ request: r }) => fold(r.title).includes(needle) || fold(r.city).includes(needle)) : all),
    [all, needle],
  );
  const draftList = useMemo(() => drafts.data ?? [], [drafts.data]);
  const inStage = (stage: Stage) => (x: (typeof all)[number]) => TAB_STATUSES[stage].includes(x.request.status);

  // doar filele care au ceva; se hotarasc din toata lista, deci nu dispar in timp ce cauti
  const stages = all.length >= CHIPS_FROM ? STAGES.filter((stage) => all.some(inStage(stage))) : [];
  const tabs: RequestTab[] = [
    ...(all.length > 0 ? (['ALL'] as const) : []),
    // cu un singur stadiu, „Toate 5, Active 5” ar spune acelasi lucru de doua ori
    ...(stages.length > 1 ? stages : []),
    ...(draftList.length > 0 ? (['DRAFTS'] as const) : []),
  ];
  // o fila goala (adresa veche, ultima ciorna stearsa) inseamna „Toate”; fara cereri, ciornele se vad direct
  const open: RequestTab = tabs.includes(tab) ? tab : (tabs[0] ?? 'ALL');
  const showDrafts = open === 'DRAFTS';
  const countFor = (tb: RequestTab) =>
    tb === 'ALL' ? searched.length : tb === 'DRAFTS' ? draftList.length : searched.filter(inStage(tb)).length;
  const rows = (open === 'ALL' ? [...searched] : showDrafts ? [] : searched.filter(inStage(open))).sort(
    sort === 'NEWEST' ? byNewest : byAttention,
  );
  // un singur buton plin pe ecran: la prima cerere care il asteapta pe client
  const main = rows.find((x) => x.standing.turn);

  const choose = (next: RequestTab) => {
    setTab(next);
    writeTab(next);
  };

  if (auth.status === 'wrongRole') return <RoleOnlyScreen role="CLIENT" />;
  const pending = auth.status === 'loading' || list.isPending || todo.waiting;
  // o reimprospatare esuata nu ascunde ce se vede deja
  if (pending || !list.data) {
    // „cine sunt eu” in eroare → garda face redirect la /login; scheletul ramane pana atunci
    return (
      <QueryState
        pending={pending}
        error={list.error}
        onRetry={() => {
          void list.refetch();
          if (auth.status === 'ok') void todo.refetch();
        }}
        skeleton={
          <div className="flex flex-col gap-6 sm:gap-8">
            <Skeleton className="h-9 w-52 sm:h-12 sm:w-72" />
            <TilesSkeleton />
          </div>
        }
      />
    );
  }

  const filters = tabs.length > 1 || draftList.length > 0;
  const search = all.length >= SEARCH_FROM;

  return (
    <div className="flex flex-col gap-6 sm:gap-8">
      <PageHeader title={t('myRequests')} />

      {(filters || search) && (
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between xl:gap-6">
          {filters && (
            <FilterChips
              scroll
              label={t('tabsLabel')}
              value={open}
              onChange={(v) => v && choose(v)}
              options={tabs.map((tb) => ({ value: tb, label: t(`tabs.${tb}`), count: countFor(tb), dimmed: countFor(tb) === 0 }))}
            />
          )}
          {search && !showDrafts && (
            <div className="flex items-center gap-2.5 xl:shrink-0">
              <div className="relative min-w-0 flex-1 lg:w-60 lg:flex-none">
                <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t('searchPlaceholder')}
                  aria-label={t('searchLabel')}
                  className="h-11 pl-9"
                />
              </div>
              {/* telefon: doar semnul, pe randul cautarii; optiunile le deschide telefonul, ca la orice lista */}
              <div
                className={cn(
                  'relative shrink-0 max-sm:size-11 max-sm:rounded-md max-sm:border max-sm:bg-surface max-sm:focus-within:ring-2 max-sm:focus-within:ring-ring max-sm:[&>div>svg]:hidden',
                  sort === 'ATTENTION' ? 'max-sm:border-field' : 'max-sm:border-walnut max-sm:text-walnut',
                )}
              >
                <ArrowDownWideNarrow aria-hidden className="pointer-events-none absolute inset-0 m-auto size-[18px] sm:hidden" />
                <Select
                  aria-label={t('sortLabel')}
                  value={sort}
                  onChange={(e) => setSort(e.target.value as RequestSort)}
                  className="h-11 max-sm:px-0 max-sm:opacity-0"
                >
                  {SORTS.map((s) => (
                    <option key={s} value={s}>
                      {t(`sort.${s}`)}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
          )}
        </div>
      )}

      {showDrafts ? (
        <MyDraftsList drafts={draftList} />
      ) : all.length === 0 ? (
        <FirstRequestCard title={t('emptyTitle')} body={t('emptyHint')} picture={['room-living', 'kitchen-finished']} />
      ) : rows.length === 0 ? (
        <EmptyState
          variant="dashed"
          size="sm"
          title={needle ? t('searchEmpty') : t('tabEmpty')}
          action={
            needle ? (
              <Button type="button" variant="outline" size="lg" onClick={() => setQuery('')}>
                {t('searchClear')}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className={tileGrid}>
          {rows.map((x) => (
            <RequestTile key={x.request.id} item={x} titleAs="h2" meta main={x === main} wide={rows.length === 1} />
          ))}
        </div>
      )}

      {/* antetul telefonului nu are butonul „Cerere nouă”; de la 1024px il are, deci aici dispare */}
      {(all.length > 0 || showDrafts) && (
        <Button asChild variant="outline" size="xl" className="w-full sm:w-auto sm:self-start lg:hidden">
          <Link href="/requests/new">
            <Plus aria-hidden />
            {t('newTitle')}
          </Link>
        </Button>
      )}
    </div>
  );
}
