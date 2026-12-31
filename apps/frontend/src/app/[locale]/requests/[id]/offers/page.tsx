'use client';

import type { ChatThreadDto, RequestDto } from '@marketplace/shared';
import { useTranslations } from 'next-intl';
import { useParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from '@/i18n/routing';
import { ApiError, isUnauthorizedError } from '@/lib/api';
import { displayedVersion } from '@/lib/quote-version';
import { RoleOnlyScreen, useRequireAuth } from '@/lib/require-auth';
import { cn } from '@/lib/utils';
import { PictureHeader } from '@/components/media/picture-header';
import { RoomCover } from '@/components/media/room-cover';
import { StillStudio } from '@/components/quoting3d/scene-still';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { LoadError, QueryState } from '@/components/ui/query-state';
import { Skeleton } from '@/components/ui/skeleton';
import { useRequest } from '@/hooks/use-requests';
import { useRequestQuotes } from '@/hooks/use-quotes';
import { useThreads } from '@/hooks/use-chat';
import { useClientClarifications } from '@/hooks/use-claims-lifecycle';
import { useRealtimeSync } from '@/hooks/use-socket';
import { ClientClarifications } from '../../../_components/client-clarifications';
import { OfferCard } from '../../../_components/offer-card';
import { OfferHero, OfferThumb } from '../../../_components/offer-picture';
import { OffersComparison } from '../../../_components/offers-comparison';
import { firmTabId, hasPicture, OffersDesk } from '../../../_components/offers-desk';
import { isOrderStatus, OrderPage } from '../../../_components/order-page';
import { RequestCover } from '../../../_components/request-cover';
import { RequestJourney } from '../../../_components/request-journey';
import { ownPicture } from '../../../_components/request-own-picture';

// Parcursul cererii per firma (feedback PO item 4): TOATE conversatiile cu firmele care au preluat cererea — inclusiv cele care
// au scris DOAR pe chat, fara oferta.
// Doua pagini la aceeasi adresa. Cat clientul alege: intrebarea la care e asteptat, ofertele una langa alta (cu mobila fiecareia,
// din 3D-ul firmei), apoi o firma pe rand, oferta ei langa conversatie. Dupa acceptare: comanda (order-page.tsx).

/** firma lucreaza la cerere; si dupa ce a incheiat negocierea online, cand conversatia ei e inchisa, dar oferta ramane */
const isWorking = (th: ChatThreadDto) => th.claimStatus === 'ACTIVE' || th.claimStatus === 'OFFER_SENT';

export default function RequestOffersPage() {
  const t = useTranslations('Quotes');
  const tr = useTranslations('Requests');
  const ta = useTranslations('Access');
  const { id } = useParams<{ id: string }>();
  // f4: „Vezi oferta” din e-mail fara sesiune → login cu intoarcere aici; alt rol → ecranul de acces
  const auth = useRequireAuth('CLIENT');
  const request = useRequest(id);
  const quotes = useRequestQuotes(id);
  const threads = useThreads('client');
  // le arata ClientClarifications; aici doar pentru „Reîncearcă”
  const questions = useClientClarifications(id);
  useRealtimeSync();

  // conversatiile acestei cereri, cele mai vechi primele (ordinea preluarii)
  const requestThreads = useMemo(
    () => (threads.data ?? []).filter((th) => th.requestId === id).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    [threads.data, id],
  );
  const quoteByClaim = useMemo(() => new Map((quotes.data ?? []).map((q) => [q.claimSlotId, q])), [quotes.data]);
  // firma castigatoare — pentru panoul "ce urmeaza" de dupa acceptare
  const acceptedQuote = useMemo(() => (quotes.data ?? []).find((q) => q.status === 'ACCEPTED') ?? null, [quotes.data]);

  // firma deschisa la intrarea pe pagina: castigatoarea, altfel prima cu oferta de ales,
  // altfel prima care a preluat. Firmele cu mesaje noi NU se deschid singure — conversatia
  // devine citita abia cand clientul o deschide.
  const defaultClaim = useMemo(() => {
    const statusOf = (th: ChatThreadDto) => quoteByClaim.get(th.claimSlotId)?.status;
    const pick =
      requestThreads.find((th) => statusOf(th) === 'ACCEPTED') ??
      requestThreads.find((th) => statusOf(th) === 'SENT') ??
      requestThreads[0];
    return pick?.claimSlotId ?? null;
  }, [requestThreads, quoteByClaim]);
  const [selectedClaim, setSelectedClaim] = useState<string | null>(null);
  const dataReady = !quotes.isPending && !threads.isPending;
  // alegerea se fixeaza o singura data: o oferta sosita intre timp nu schimba firma de sub ochii clientului
  useEffect(() => {
    if (dataReady && !selectedClaim && defaultClaim) setSelectedClaim(defaultClaim);
  }, [dataReady, selectedClaim, defaultClaim]);
  const desk = useRef<HTMLDivElement>(null);

  const refetchAll = () => {
    void quotes.refetch();
    void request.refetch();
    void threads.refetch();
    if (questions.isError) void questions.refetch();
  };

  if (auth.status === 'wrongRole') return <RoleOnlyScreen role="CLIENT" />;
  // f4: fara sesiune (sau inca nestiut) / 401 → incarcare pana pleaca redirectul, nu „Nu am putut
  // incarca datele”
  if (
    auth.status === 'loading' ||
    quotes.isPending ||
    request.isPending ||
    threads.isPending ||
    [request.error, quotes.error, threads.error].some(isUnauthorizedError)
  ) {
    return <QueryState pending onRetry={refetchAll} skeleton={<OffersSkeleton />} />;
  }
  // f4: cererea nu exista sau e a altcuiva (403/404) → spunem asta, nu „eroare”
  if (request.error instanceof ApiError && [403, 404].includes(request.error.status)) {
    return (
      <EmptyState
        variant="card"
        picture={<RoomCover roomTypes={['HALLWAY']} size="card" ratio="fill" sizes="320px" />}
        title={<h1>{ta('requestNotYours')}</h1>}
        hint={ta('requestNotYoursHint')}
        action={
          <Button asChild variant="outline" size="lg">
            <Link href="/requests">{tr('myRequests')}</Link>
          </Button>
        }
      />
    );
  }

  const r = request.data;
  const includesPaidDesign = r?.includesPaidDesign ?? false;
  // fara cerere nu stim nici macar daca s-a acceptat deja o oferta
  const loadFailed = threads.isError || quotes.isError || request.isError;
  // dupa acceptare pagina devine comanda: firma aleasa are blocurile ei acolo, in randul de sus raman celelalte
  const order = r && isOrderStatus(r.status) ? r : null;
  const tabThreads = order ? requestThreads.filter((th) => th.claimSlotId !== acceptedQuote?.claimSlotId) : requestThreads;
  const selected =
    tabThreads.find((th) => th.claimSlotId === selectedClaim) ??
    tabThreads.find((th) => th.claimSlotId === defaultClaim) ??
    tabThreads[0] ??
    null;

  // din comparatie: deschide firma si du clientul la oferta ei
  const openFirm = (claimSlotId: string) => {
    setSelectedClaim(claimSlotId);
    document.getElementById(firmTabId(claimSlotId))?.focus({ preventScroll: true });
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    desk.current?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
  };

  // o firma singura nu are cu cine se compara, iar inainte de prima oferta nu e nimic de pus in tabel
  const compared = requestThreads.length > 1 && requestThreads.some((th) => quoteByClaim.has(th.claimSlotId));
  const comparison = (onSelect: (claimSlotId: string) => void) =>
    compared && (
      <OffersComparison
        threads={requestThreads}
        quoteByClaim={quoteByClaim}
        selectedClaimSlotId={selected?.claimSlotId ?? null}
        onSelect={onSelect}
        includesPaidDesign={includesPaidDesign}
        headingLevel={order ? 'h3' : 'h2'}
        stills={
          new Map<string, ReactNode>(
            requestThreads.map((th, i) => {
              const q = quoteByClaim.get(th.claimSlotId);
              return [th.claimSlotId, <OfferThumb key={th.id} quote={q} version={q && displayedVersion(q)} rank={i + 1} />];
            }),
          )
        }
      />
    );
  const opened = selected && (
    <div ref={desk} className="scroll-mt-[65px]">
      <OffersDesk
        threads={tabThreads}
        quoteByClaim={quoteByClaim}
        selected={selected}
        onSelect={setSelectedClaim}
        includesPaidDesign={includesPaidDesign}
        others={requestThreads.filter((th) => isWorking(th) && th.id !== selected.id).length}
        headingLevel={order ? 'h3' : 'h2'}
      />
    </div>
  );

  if (order) {
    const chosen = acceptedQuote && displayedVersion(acceptedQuote);
    const offers = quotes.data?.length ?? 0;
    return (
      <>
        <OrderPage
          request={order}
          quote={acceptedQuote}
          thread={requestThreads.find((th) => th.claimSlotId === acceptedQuote?.claimSlotId) ?? null}
          offer={
            acceptedQuote && (
              <div className="max-w-[760px]">
                <OfferCard
                  quote={acceptedQuote}
                  mode="client"
                  headingLevel="h3"
                  includesPaidDesign={includesPaidDesign}
                  hero={chosen && hasPicture(chosen) ? <OfferHero quote={acceptedQuote} version={chosen} /> : undefined}
                />
              </div>
            )
          }
          others={
            acceptedQuote && tabThreads.length > 0
              ? {
                  offers,
                  unread: tabThreads.reduce((n, th) => n + th.unreadCount, 0),
                  render: (go) => (
                    <>
                      {offers > 1 && comparison((claim) => (claim === acceptedQuote.claimSlotId ? go.offer() : openFirm(claim)))}
                      {opened}
                    </>
                  ),
                }
              : null
          }
          loadFailed={loadFailed}
          onRetry={refetchAll}
        />
        <StillStudio />
      </>
    );
  }

  const back = { href: `/requests/${id}`, label: t('backToRequest') };
  const rooms = r?.rooms.map((room) => room.roomType) ?? [];
  const own = r ? ownPicture(r) : null;
  const sent = (quotes.data ?? []).filter((q) => q.status === 'SENT' && !displayedVersion(q)?.isExpired).length;
  const journey = r && r.status !== 'EXPIRED' && (
    <RequestJourney
      status={r.status}
      facts={{ publishedAt: r.publishedAt, claims: requestThreads.filter(isWorking).length, offers: sent, direct: !!r.directCompany }}
    />
  );

  // nicio firma inca (sau cererea a expirat asa): camera din cerere si ce urmeaza, nu un gol
  if (r && requestThreads.length === 0 && !loadFailed) {
    const expired = r.status === 'EXPIRED';
    return (
      <div className="flex flex-col gap-8">
        <PictureHeader
          variant="card"
          back={back}
          picture={<RequestCover roomTypes={rooms} own={own} size="hero" ratio="fill" priority sizes="(min-width: 1024px) 640px, 100vw" />}
          title={t('offersTitle')}
          subtitle={t(expired ? 'noThreadsExpired' : r.directCompany ? 'noThreadsDirect' : 'noThreads', { company: r.directCompany?.companyName ?? '' })}
          actions={
            <Button asChild variant={expired ? 'walnut' : 'outline'} size="lg">
              <Link href={`/requests/${id}`}>{t('openRequest')}</Link>
            </Button>
          }
        />
        {journey}
        <ClientClarifications requestId={id} />
      </div>
    );
  }

  return (
    <div className={cn('flex flex-col', compared ? 'gap-10 sm:gap-14' : 'gap-5 sm:gap-8')}>
      {/* pe telefon totul e mai strans: imaginile, sumele si butoanele ofertelor incap pe primul ecran */}
      <div className="flex flex-col gap-3 max-sm:-mt-4 sm:gap-8">
        <OffersHeader request={r} back={back} title={t('offersTitle')} untitled={tr('untitled')} cover={rooms.length > 0 && <RequestCover roomTypes={rooms} own={own} size="thumb" className="size-16 sm:size-20" />} />
        {journey}
        {loadFailed && <LoadError onRetry={refetchAll} />}
        {/* intrebarea unei firme e inaintea ofertelor: raspunsul il asteapta pe client */}
        <ClientClarifications requestId={id} only="pending" failureShown={loadFailed} />
        {comparison(openFirm)}
      </div>
      {opened}
      <ClientClarifications requestId={id} only="answered" />
      <StillStudio />
    </div>
  );
}

/** titlul, langa poza camerei din cerere; mic, ca ofertele sa inceapa pe primul ecran */
function OffersHeader({ request: r, back, title, untitled, cover }: { request: RequestDto | undefined; back: { href: string; label: string }; title: string; untitled: string; cover: ReactNode }) {
  const name = r && (r.title || untitled);
  return (
    <div className="flex items-end gap-4">
      {cover}
      <PageHeader
        back={back}
        title={title}
        subtitle={name && [name, name.includes(r.city) ? null : r.city].filter(Boolean).join(', ')}
        className="min-w-0 flex-1 gap-1.5 [&_.page-lead]:mt-1 [&_.page-lead]:truncate"
        titleClassName="text-2xl sm:text-4xl"
      />
    </div>
  );
}

function OffersSkeleton() {
  return (
    <div className="flex flex-col gap-3 max-sm:-mt-4 sm:gap-8" aria-hidden>
      <div className="flex items-end gap-4">
        <Skeleton className="size-16 rounded-lg sm:size-20" />
        <div className="flex flex-1 flex-col gap-2">
          <Skeleton className="h-7 w-56 sm:h-9 sm:w-80" />
          <Skeleton className="h-4 w-40" />
        </div>
      </div>
      <Skeleton className="h-8" />
      <Skeleton className="h-[420px] rounded-xl" />
    </div>
  );
}
