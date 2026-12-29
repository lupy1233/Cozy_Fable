'use client';

import type { AuthUser, ChatThreadDto, RequestListItemDto } from '@marketplace/shared';
import { Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useMemo, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { QueryState } from '@/components/ui/query-state';
import { LoadingRegion, Skeleton } from '@/components/ui/skeleton';
import { useThreads } from '@/hooks/use-chat';
import { useLoadingTimeout } from '@/hooks/use-loading-timeout';
import { useMyDrafts, useMyRequests } from '@/hooks/use-requests';
import { Link } from '@/i18n/routing';
import { useRelativeTime } from '@/lib/relative-time';
import { FirstRequestCard } from '../../_components/first-request-card';
import { pickFocus, requestStandings, type StandingItem } from '../../_components/request-standing';
import { RequestTile, tileGrid } from '../../_components/request-tile';
import { useClientTodo } from '../../_components/use-client-todo';
import { useOpenReports } from '../../_components/use-open-reports';
import { FocusCard } from './focus-card';
import { HomeSection, LookAround, RoomAlbum } from './look-around';
import { UnpublishedDraftCard, useLocalDraft } from './unpublished-draft-card';

// „Acasă” pentru client: UN card mare cu cererea care conteaza acum, sub el celelalte cereri, iar la urma ceva placut cat
// asteapta. Contul nou primeste o singura intrebare: „Ce mobilă îți dorești?”.
// Cererile si lucrurile de facut vin impreuna; ciornele, mesajele si rapoartele sunt in plus: daca lipsesc, pagina ramane intreaga.

// „Continuă” o ciorna are nevoie de memoria formularului (mare): se incarca doar cand exista o ciorna in cont
const SavedDraftCard = dynamic(() => import('./saved-draft-card').then((m) => m.SavedDraftCard), {
  loading: () => <div aria-hidden className="h-[176px] rounded-xl bg-surface shadow sm:h-32" />,
});
const MainDraftCard = dynamic(() => import('./saved-draft-card').then((m) => m.SavedDraftCard), { loading: () => <CardSkeleton /> });

// pe telefon trei randuri, de la 640px pana la sase carduri; restul sunt in „Cererile mele”
const OTHERS_MAX = 6;
const CHAT_WAIT_MS = 1500;

const NO_REQUESTS: RequestListItemDto[] = [];
const NO_THREADS: ChatThreadDto[] = [];

function CardSkeleton() {
  return (
    <LoadingRegion>
      <div className="overflow-hidden rounded-xl bg-surface shadow lg:grid lg:grid-cols-[58fr_42fr]">
        <Skeleton className="h-[203px] rounded-none sm:aspect-video sm:h-auto lg:aspect-auto lg:min-h-[380px]" />
        <div className="flex flex-col justify-center p-5 sm:p-7 lg:px-9">
          <Skeleton className="h-6 w-32 rounded-full" />
          <Skeleton className="mt-3 h-7 w-4/5" />
          <Skeleton className="mt-3.5 h-3.5 w-full" />
          <Skeleton className="mt-2 h-3.5 w-3/5" />
          <Skeleton className="mt-6 h-12 w-full sm:w-44" />
        </div>
      </div>
    </LoadingRegion>
  );
}

/** cat se afla cine e utilizatorul: aceeasi forma ca pagina care urmeaza */
export function ClientHomeLoading() {
  return (
    <div className="flex flex-col gap-6 sm:gap-8">
      <div aria-hidden>
        <Skeleton className="h-9 w-44 sm:h-12 sm:w-64" />
        <Skeleton className="mt-3 h-4 w-56" />
      </div>
      <CardSkeleton />
    </div>
  );
}

// „Ai 3 lucruri de făcut. Cel mai apropiat termen este în 3 zile.” — numai ce cere cu adevarat un raspuns de la client.
// Numarul are nevoie de lista serverului (`counted`). „Nu ai nimic de făcut” se spune doar cand se stie (`known`: au venit si
// mesajele, si rapoartele) si cand cardul nu spune altceva: oferte in discutie, cerere expirata sau aproape, recenzia unei
// comenzi incheiate, o problema.
const NOT_CALM: readonly string[] = ['expiring', 'EXPIRED', 'COMPLETED', 'problem', 'DISPUTED'];

function useSummary(
  items: readonly StandingItem[],
  focus: StandingItem | null,
  unread: number,
  { counted, known, settling }: { counted: boolean; known: boolean; settling: boolean },
): string | null {
  const t = useTranslations('Dashboard');
  const relative = useRelativeTime();
  const things = items.reduce((n, x) => n + x.standing.things, 0);
  if (things > 0) {
    if (!counted) return null;
    // ISO UTC se ordoneaza lexicografic; un termen trecut nu mai e „cel mai apropiat”
    const nearest = items
      .map((x) => (x.standing.turn ? x.standing.deadline?.at : null))
      .filter((d): d is string => !!d && Date.parse(d) > Date.now())
      .sort()[0];
    return [t('todo.summary', { count: things }), nearest && t('todo.nearest', { when: relative(nearest) })].filter(Boolean).join(' ');
  }
  if (unread > 0) return t('home.unread', { n: unread });
  if (!focus || focus.standing.group === 'todo' || NOT_CALM.includes(focus.standing.pill)) return null;
  // cat mai vine un raspuns, randul isi tine locul gol, ca sa nu coboare cardul
  if (!known) return settling ? '\u00a0' : null;
  // cat o cerere e deschisa: nici nu trebuie sa revina sa verifice
  return focus.standing.group === 'open' ? t('home.calm') : t('todo.summary', { count: 0 });
}

export function ClientHome({ user }: { user: AuthUser }) {
  const t = useTranslations('Dashboard');
  const tn = useTranslations('Nav');
  const requests = useMyRequests();
  const drafts = useMyDrafts();
  const threads = useThreads('client');
  const localDraft = useLocalDraft();

  const list = requests.data;
  const todo = useClientTodo({ listReady: !!list });
  const { actions } = todo;
  const { byRequest: reports, ...reported } = useOpenReports(list ?? NO_REQUESTS, actions, !todo.waiting);
  const items = useMemo(
    // fara lista nu se arata nimic; cu ea, o cerere publicata intre cele doua raspunsuri apare din lucrurile de facut
    () => (list ? requestStandings(list, actions, { reports, unlisted: todo.updatedAt > requests.dataUpdatedAt }) : []),
    [list, actions, reports, todo.updatedAt, requests.dataUpdatedAt],
  );
  const wrote = Array.isArray(threads.data) ? threads.data : NO_THREADS;
  const unread = useMemo(() => {
    const byRequest = new Map<string, number>();
    for (const th of wrote) if (th.unreadCount > 0) byRequest.set(th.requestId, (byRequest.get(th.requestId) ?? 0) + th.unreadCount);
    return byRequest;
  }, [wrote]);
  const focus = useMemo(() => pickFocus(items, unread), [items, unread]);

  const savedDrafts = useMemo(
    () => (Array.isArray(drafts.data) ? [...drafts.data].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) : []),
    [drafts.data],
  );
  // un mesaj nou poate aduce alta cerere in cardul mare: il asteptam putin, ca pagina sa nu se schimbe sub ochi, dar un chat
  // care intarzie nu o tine pe loc
  const { timedOut: chatLate } = useLoadingTimeout(threads.isPending, CHAT_WAIT_MS);
  const choosing = threads.isPending && !chatLate && items.length > 1 && !focus?.standing.turn;
  // fara nicio cerere, abia ciornele spun daca e un cont nou: pana atunci scheletul, nu o invitatie falsa
  const pending = requests.isPending || todo.waiting || choosing || (list?.length === 0 && !localDraft && drafts.isPending);

  // doar mesajele cererilor de pe pagina: ale uneia sterse raman necitite pe server si nu mai au unde fi deschise
  const messages = items.reduce((n, x) => n + (unread.get(x.request.id) ?? 0), 0);
  const counted = !!actions;
  const summary = useSummary(items, focus, messages, {
    counted,
    known: counted && !!threads.data && reported.known,
    settling: threads.isPending || reported.pending,
  });
  const nothing = !pending && !!list && !focus && !localDraft && savedDrafts.length === 0;
  const firstName = (user.name ?? '').trim().split(/\s+/)[0];

  // o singura ciorna: cea din acest browser, altfel cea mai noua din cont (pot fi aceeasi, deci nu se arata amandoua)
  const oneDraft = (main: boolean) => {
    if (localDraft) return <UnpublishedDraftCard main={main} />;
    const Saved = main ? MainDraftCard : SavedDraftCard;
    return savedDrafts[0] ? <Saved draft={savedDrafts[0]} count={savedDrafts.length} main={main} /> : null;
  };

  let content: ReactNode;
  if (focus) {
    const others = items.filter((x) => x !== focus);
    const waiting = focus.standing.group === 'open' && focus.standing.tone !== 'problem';
    const draft = oneDraft(false);
    content = (
      <>
        <div className="flex flex-col gap-4">
          <FocusCard key={focus.request.id} item={focus} threads={wrote} />
          {/* ce a inceput acum in acest browser sta sus; o ciorna veche din cont, dupa cererile publicate */}
          {(localDraft || others.length === 0) && draft}
        </div>
        {others.length > 0 && (
          <HomeSection title={t('home.others')} href="/requests" link={t('home.all', { count: items.length })}>
            <div className={`${tileGrid} max-sm:[&>*:nth-child(n+4)]:hidden`}>
              {others.slice(0, OTHERS_MAX).map((x) => (
                <RequestTile key={x.request.id} item={x} unread={unread.get(x.request.id)} wide={others.length === 1} />
              ))}
            </div>
            {!localDraft && draft && <div className="mt-3 sm:mt-4 lg:mt-5">{draft}</div>}
          </HomeSection>
        )}
        {/* cand are ceva de ales si alte cereri de urmarit, pagina are deja destule */}
        {(waiting || others.length === 0) && (
          <LookAround title={t(waiting ? 'home.meanwhile' : 'home.explore')} roomTypes={focus.request.roomTypes} />
        )}
        <NewRequest />
      </>
    );
  } else if (localDraft || savedDrafts.length > 0) {
    content = (
      <>
        {oneDraft(true)}
        <LookAround title={t('home.explore')} roomTypes={localDraft?.rooms ?? savedDrafts[0]?.roomTypes ?? []} />
      </>
    );
  } else {
    content = <EmptyHome />;
  }

  return (
    <div className="flex flex-col gap-6 sm:gap-8">
      <PageHeader
        // numele poate lipsi din raspuns: atunci ramane numele paginii, fara salut
        title={firstName ? t('greeting', { name: firstName }) : tn('home')}
        subtitle={pending ? '\u00a0' : nothing ? t('home.emptySubtitle') : (summary ?? undefined)}
      />
      <QueryState
        pending={pending}
        // o reimprospatare esuata nu ascunde ce se vede deja
        error={list ? null : requests.error}
        onRetry={() => {
          void requests.refetch();
          void todo.refetch();
          if (drafts.isPending) void drafts.refetch();
        }}
        skeleton={<CardSkeleton />}
      >
        <div className="flex flex-col gap-10 sm:gap-14">{content}</div>
      </QueryState>
    </div>
  );
}

/** antetul telefonului nu are butonul „Cerere nouă”; de la 1024px il are, deci aici dispare */
function NewRequest() {
  const t = useTranslations('Nav');
  return (
    <Button asChild variant="outline" size="xl" className="w-full sm:w-auto sm:self-start lg:hidden">
      <Link href="/requests/new">
        <Plus aria-hidden />
        {t('newRequest')}
      </Link>
    </Button>
  );
}

function EmptyHome() {
  const t = useTranslations('Dashboard.home');
  return (
    <>
      <FirstRequestCard title={t('emptyTitle')} body={t('emptyBody')} picture={['kitchen-mix', 'kitchen-finished']} />
      <RoomAlbum />
      <HomeSection title={t('stepsTitle')}>
        <ol className="grid gap-4 sm:grid-cols-3 sm:gap-8">
          {([1, 2, 3] as const).map((n) => (
            <li key={n} className="flex items-baseline gap-4 border-t border-border-2 pt-4 sm:flex-col sm:gap-2">
              <span aria-hidden className="w-6 shrink-0 font-serif text-3xl leading-none text-brass-ink">
                {n}
              </span>
              <span className="text-lead text-ink-2">{t(`step${n}`)}</span>
            </li>
          ))}
        </ol>
      </HomeSection>
      <NewRequest />
    </>
  );
}
