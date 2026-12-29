'use client';

import type { RequestVisibilityContactHolderDto } from '@marketplace/shared';
import { useFormatter, useTranslations } from 'next-intl';
import { useParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { discardPendingEditSession } from '@/stores/configurator-store';
import { takePublishNotice } from '@/components/configurator/publish-notice';
import { requestStartMode } from '@/components/configurator/review-facts-card';
import { RequestInspirationByRoom } from '@/components/configurator/request-inspiration-by-room';
import { roomSnapshotAttachment } from '@/components/configurator/room-snapshot';
import { useDisplayAddress } from '@/components/configurator/use-display-address';
import { RoomCover } from '@/components/media/room-cover';
import { StudioScenesButton } from '@/components/studio/scene-button';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { LoadError, QueryState } from '@/components/ui/query-state';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toaster';
import { useMe } from '@/hooks/use-auth';
import { useBudgetFormat } from '@/hooks/use-budget-format';
import { useThreads } from '@/hooks/use-chat';
import { useClientClarifications } from '@/hooks/use-claims-lifecycle';
import { useClientFulfillment, useProjectCase, useReview, useWarrantyWindow } from '@/hooks/use-fulfillment';
import { useRequestQuotes } from '@/hooks/use-quotes';
import { useRepostRequest, useRequest, useRequestPriceRange, useRequestVisibility } from '@/hooks/use-requests';
import { Link } from '@/i18n/routing';
import { ApiError, errorCodeOf, isUnauthorizedError } from '@/lib/api';
import { APP_TIME_ZONE } from '@/lib/app-time-zone';
import { displayedVersion } from '@/lib/quote-version';
import { RoleOnlyScreen } from '@/lib/require-auth';
import { useLoginRedirect } from '@/lib/use-login-redirect';
import { cn } from '@/lib/utils';
import { RequestCover } from '../../_components/request-cover';
import { RequestJourney, useDayMonth } from '../../_components/request-journey';
import { ownPicture } from '../../_components/request-own-picture';
import { RequestVisibilitySection } from '../../_components/request-visibility-card';
import { useLongDate } from '../../_components/use-long-date';
import { AskedFor } from './_components/asked-for';
import { ClientMessage } from './_components/client-message';
import { Furniture3d } from './_components/furniture-3d';
import { ManageRequest } from './_components/manage-request';
import { OrderSummary } from './_components/order-summary';
import { RequestCompanies } from './_components/request-companies';
import { RequestDetails, type DetailRow } from './_components/request-details';
import { RequestHero } from './_components/request-hero';
import { RequestSkeleton } from './_components/request-skeleton';
import { AFTER_ACCEPT, CHOOSING, IN_WORK, isOverdue, journeyFacts, requestSituation, type SituationFacts } from './_components/request-situation';
import { DIRECT_RELEASABLE, DirectRequestCard } from './direct-request-card';

// Pagina cererii: „viitoarea mea mobila”. Intai poza, unde a ajuns cererea intr-o propozitie adevarata si un singur buton,
// apoi drumul ei; dedesubt cine lucreaza, ce a cerut clientul (in poze) si, la urma, detaliile si administrarea.
// Toate datele se cer aici; bucatile din _components doar le arata.
export default function RequestDetailPage() {
  const t = useTranslations('Requests');
  const words = useTranslations();
  const tConfigurator = useTranslations('Configurator');
  const tAccess = useTranslations('Access');
  const format = useFormatter();
  const budgetFormat = useBudgetFormat();
  // b12: adresa fara dubluri (oras = judet), tara doar cand nu e Romania
  const displayAddress = useDisplayAddress();
  const day = useDayMonth();
  const longDate = useLongDate();
  const { id } = useParams<{ id: string }>();

  const detail = useRequest(id);
  const status = detail.data?.status;
  const live = !!status && status !== 'DRAFT';
  const choosing = !!status && CHOOSING.has(status);
  const accepted = !!status && AFTER_ACCEPT.has(status);
  const inWork = !!status && IN_WORK.has(status);
  // aceeasi interogare ca in cardul „Cine vede cererea”: de aici vin firmele cu preluare
  const visibility = useRequestVisibility(id, live);
  // OR-8b: intervalul orientativ (nimic fara preturi in catalogul comun)
  const priceRange = useRequestPriceRange(id, live);
  // id gol = interogare oprita (use-quotes, use-claims-lifecycle, use-fulfillment)
  const quotes = useRequestQuotes(status === 'OFFERS_RECEIVED' || status === 'NEGOTIATION' || inWork ? id : '');
  const questions = useClientClarifications(choosing || inWork ? id : '');
  const order = useClientFulfillment(id, accepted);
  const report = useProjectCase(id, accepted && status !== 'CANCELLED' && status !== 'DISPUTED');
  const review = useReview(status === 'COMPLETED' ? id : '');
  const warranty = useWarrantyWindow(id, status === 'COMPLETED');
  const repost = useRepostRequest(id);
  const [show3d, setShow3d] = useState(false);
  const [sendToAll, setSendToAll] = useState(false);
  const statusRef = useRef<HTMLDivElement>(null);

  // m1: intoarcerea la cerere inchide editarea lasata in asteptare (fereastra de reluare
  // e doar pentru schimbarea limbii pe pagina de editare); "Editeaza" porneste de la server
  useEffect(() => {
    discardPendingEditSession();
  }, []);
  // b3: mesajul de reusita lasat de formular inainte de navigare — o singura data, doar
  // pentru aceasta cerere (semnul se sterge la citire)
  useEffect(() => {
    const notice = takePublishNotice(id);
    if (notice) {
      toast.success(
        tConfigurator(
          notice === 'reposted' ? 'review.repostedToast' : notice === 'editSaved' ? 'review.editSavedToast' : 'review.publishedToast',
        ),
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  // f3 (review M1): plasa de siguranta — 401 pe cerere SI „cine sunt eu” a esuat → login cu
  // intoarcere, chiar daca semnalul global n-a dus acolo (pagina nu ramane pe schelet)
  const me = useMe();
  const toLogin = useLoginRedirect();
  const unauthorized = isUnauthorizedError(detail.error);
  useEffect(() => {
    if (unauthorized && me.isError) toLogin();
  }, [unauthorized, me.isError, toLogin]);
  // f4: mesajele „nu exista sau nu e a ta” si ecranul de acces pentru alt rol
  if (me.data && me.data.role !== 'CLIENT') return <RoleOnlyScreen role="CLIENT" />;

  // e1 / f3: sesiunea a expirat (401) → ramanem pe incarcare; ascultatorul global duce omul la login
  if (detail.isPending || (detail.error instanceof ApiError && detail.error.status === 401)) {
    return <QueryState pending onRetry={() => void detail.refetch()} skeleton={<RequestSkeleton />} />;
  }
  if (detail.isError || !detail.data) {
    // cerere inexistenta / a altcuiva → mesajul de gol; orice alta eroare se poate reincerca
    const missing = !detail.isError || (detail.error instanceof ApiError && [403, 404].includes(detail.error.status));
    if (!missing) return <LoadError onRetry={() => void detail.refetch()} />;
    return (
      <EmptyState
        variant="card"
        picture={<RoomCover roomTypes={['HALLWAY']} size="card" ratio="fill" sizes="320px" />}
        title={<h1>{tAccess('requestNotYours')}</h1>}
        hint={tAccess('requestNotYoursHint')}
        action={
          <Button asChild variant="outline" size="lg">
            <Link href="/requests">{t('myRequests')}</Link>
          </Button>
        }
      />
    );
  }

  const r = detail.data;
  const chosen = quotes.data?.find((q) => q.status === 'ACCEPTED') ?? null;
  const version = chosen ? displayedVersion(chosen) : undefined;
  const facts: SituationFacts = {
    request: r,
    visibility: visibility.data,
    quotes: quotes.data,
    questions: questions.data,
    order: order.data,
    review: review.data,
    report: report.data,
    has3d: version?.has3d,
    deliveryDate: inWork ? version?.deliveryDate : null,
  };
  // propozitia se scrie o singura data, cand datele de care depinde au sosit (sau au esuat)
  const pending = [!accepted && visibility, quotes, questions, order, review, report].some((q) => q && q.isLoading);
  const situation = requestSituation(facts, { t: words, day });
  const title = r.title || t('untitled');
  const since = accepted
    ? order.data?.acceptedAt && words('Fulfillment.clientSummary.since', { date: day(order.data.acceptedAt) })
    : r.publishedAt && t(r.directCompany ? 'sentOn' : 'publishedOn', { date: day(r.publishedAt) });
  const own = ownPicture(r);
  const repostError = errorCodeOf(repost.error);

  // imaginile 3D aratate deja in cardul piesei (aceeasi regula ca RoomSpecCard)
  const shownSnapshots = new Set(
    r.rooms.map((room) => roomSnapshotAttachment(room, r.attachments)?.id).filter((x): x is string => !!x),
  );
  const holders = choosing ? (visibility.data?.contactHolders ?? []).filter((h) => h.claimStatus !== 'COMPLETED') : [];
  // PL-3: cat firma nu lucreaza la cerere, cardul are un buton, deci sta sus, langa poza
  const direct = live && r.directCompany && (
    <DirectRequestCard
      id={id}
      status={r.status}
      target={r.directCompany}
      confirm={sendToAll}
      onConfirm={setSendToAll}
      actionAbove={!pending && situation.primary === 'sendToAll'}
      // dupa ce se inchide fereastra; butonul care a deschis-o nu mai exista
      onSent={() => requestAnimationFrame(() => statusRef.current?.focus())}
    />
  );
  const directFirst = DIRECT_RELEASABLE.includes(r.status);
  // cat nu lucreaza nimeni la cerere, sub poze conteaza cine o vede; dupa aceea raspunsul trece la margine
  const quietPhase = !accepted && !choosing;

  // d5: un singur rand "Cum ai pornit cererea", cu aceeasi regula ca editarea (b8)
  const startMode = requestStartMode(r);
  const helpRooms = r.rooms.filter((room) => room.needsDesignHelp).map((room) => tConfigurator(`rooms.type.${room.roomType}`));
  const range = priceRange.data?.range;
  const rows: DetailRow[] = [
    // b11: suma aleasa in lei (acelasi format ca la ultimul pas al formularului si la firma) sau 'Buget nedeclarat'
    { label: t('field.budgetRange'), value: budgetFormat.amount(r) },
    // OR-8b (D-OR-21): intervalul din catalogul comun, larg si rotunjit, marcat orientativ
    ...(range
      ? [
          {
            label: t('field.priceRange'),
            value: `${budgetFormat.lei(range.low)} – ${budgetFormat.lei(range.high)}`,
            note: (
              <>
                <span className="block">{t('field.priceRangeNote')}</span>
                {priceRange.data?.partial && <span className="block">{t('field.priceRangePartial')}</span>}
              </>
            ),
          },
        ]
      : []),
    ...(r.deadlineBucket ? [{ label: t('field.desiredDeadline'), value: t(`deadline.${r.deadlineBucket}`) }] : []),
    // „Cluj-Napoca” nu se rupe la cratima
    { label: t('field.addressText'), value: displayAddress(r).split(/(\S{1,10}-\S{1,10})/).map((s, i) => (i % 2 ? <span key={i} className="whitespace-nowrap">{s}</span> : s)) },
    {
      label: tConfigurator('review.facts.contact'),
      value:
        r.contactPreferences.length > 0
          ? r.contactPreferences.map((c) => (
              <span key={c.id} className="block">
                {t(`contactChannel.${c.channel}`)}: {c.value}
              </span>
            ))
          : tConfigurator('review.facts.notProvided'),
    },
    {
      label: tConfigurator('review.facts.mode'),
      value: tConfigurator(`start.${startMode}.title`),
      note: startMode === 'STANDARD' && helpRooms.length > 0 ? tConfigurator('review.facts.helpRooms', { rooms: helpRooms.join(', ') }) : undefined,
    },
    // e1: termenul de expirare conteaza doar cat cererea asteapta in piata
    ...(r.expiresAt && r.status === 'IN_MARKETPLACE'
      ? [
          {
            label: t('expiresAt'),
            value: format.dateTime(new Date(r.expiresAt), { dateStyle: 'medium', timeStyle: 'short', timeZone: APP_TIME_ZONE }),
          },
        ]
      : []),
    ...(accepted && order.data?.acceptedAt ? [{ label: t('acceptedOn'), value: longDate(order.data.acceptedAt) }] : []),
  ];

  return (
    <div className="flex flex-col gap-8 lg:gap-10">
      <div>
        <RequestHero
          id={id}
          title={title}
          meta={[title.includes(r.city) ? null : r.city, since].filter(Boolean).join(', ')}
          picture={
            <>
              <RequestCover
                roomTypes={r.rooms.map((room) => room.roomType)}
                own={own}
                size="hero"
                ratio="fill"
                priority
                sizes="(min-width: 1024px) 640px, 100vw"
              />
              {/* camera asezata de client in Studio, langa poza ei; randul lasa clicurile sa treaca */}
              {!!r.studioScenes?.length && (
                <div className="pointer-events-none z-[2] flex items-start justify-end p-3 [&_button]:pointer-events-auto [&_button]:min-h-11 [&_button]:px-4 [&_button]:text-sm [&_button]:shadow">
                  <StudioScenesButton scenes={r.studioScenes} />
                </div>
              )}
            </>
          }
          situation={situation}
          pending={pending}
          success={repost.isSuccess ? t('reposted') : null}
          error={repostError ? t(t.has(`apiErrors.${repostError}`) ? `apiErrors.${repostError}` : 'apiErrors.INTERNAL_ERROR') : null}
          busy={repost.isPending}
          onRepost={() => repost.mutate()}
          onOpen3d={() => setShow3d(true)}
          onSendToAll={() => setSendToAll(true)}
          statusRef={statusRef}
        />
        {/* drumul cererii: a doua foaie, trasa de sub cea dintai ca un sertar */}
        <div className="relative mx-3 -mt-3 rounded-b-xl bg-surface-2 px-4 pb-4 pt-7 shadow-sm sm:mx-10 sm:px-6 sm:pb-5 lg:mx-8 lg:px-8">
          <RequestJourney status={r.status} facts={journeyFacts(facts)} />
        </div>
      </div>

      {directFirst && direct}

      <div className="grid items-start gap-x-8 gap-y-5 lg:grid-cols-[minmax(0,1fr)_352px] lg:grid-rows-[auto_1fr]">
        <div className={cn('mb-3 flex min-w-0 flex-col gap-8 lg:mb-5 lg:gap-10', !quietPhase && 'lg:row-span-2')}>
          {/* locul etapelor si al firmelor e pastrat cat se incarca: pozele de dedesubt nu sar */}
          {(accepted ? order : visibility).isLoading && !quietPhase && <Skeleton className="h-[180px] rounded-xl" />}
          {accepted && order.data && (
            <OrderSummary
              order={order.data}
              deliveryDate={facts.deliveryDate}
              overdue={isOverdue(facts.deliveryDate, new Date())}
              // cat un raport e deschis (sau nu s-a putut citi) altul nu se poate trimite
              warranty={warranty.data?.open && (report.data === undefined || report.data?.status === 'OPEN') ? null : warranty.data}
            />
          )}
          {holders.length > 0 && <YourCompanies id={id} holders={holders} stillOpen={visibility.data?.projectVisibleInMarketplace === true} />}
          <AskedFor rooms={r.rooms} attachments={r.attachments} shownRoomId={own?.roomId} />
          {r.description && <ClientMessage text={r.description} />}
          {/* inspiratia aleasa din galerie (F6) */}
          <RequestInspirationByRoom photos={r.inspirationPhotos} rooms={r.rooms} audience="client" />
        </div>

        <aside className={cn('flex min-w-0 flex-col gap-5 lg:col-start-2 lg:row-start-1', quietPhase && 'lg:row-span-2')}>
          <RequestDetails rows={rows} attachments={r.attachments.filter((a) => !shownSnapshots.has(a.id))} />
          {!directFirst && direct}
        </aside>

        {/* E-client-9: cine vede proiectul si cine detine datele de contact; pe cererea expirata doar daca a preluat-o cineva */}
        {live && (r.status !== 'EXPIRED' || !!visibility.data?.pastContactAccess?.length || !!visibility.data?.companiesLeft) && (
          <div className={cn('min-w-0 lg:row-start-2', !quietPhase && 'lg:col-start-2')}>
            <RequestVisibilitySection requestId={id} wide={quietPhase} settled={accepted} />
          </div>
        )}
      </div>

      <ManageRequest id={id} status={r.status} preUsed={r.preClaimEditsUsed} postUsed={r.postClaimEditsUsed} />

      {show3d && chosen && <Furniture3d quote={chosen} onClose={() => setShow3d(false)} />}
    </div>
  );
}

// mesajele necitite se cer doar cat lista firmelor e pe ecran
function YourCompanies({ id, holders, stillOpen }: { id: string; holders: RequestVisibilityContactHolderDto[]; stillOpen: boolean }) {
  const threads = useThreads('client');
  const unread = Object.fromEntries((threads.data ?? []).filter((x) => x.requestId === id).map((x) => [x.claimSlotId, x.unreadCount]));
  return <RequestCompanies id={id} holders={holders} unread={unread} stillOpen={stillOpen} />;
}
