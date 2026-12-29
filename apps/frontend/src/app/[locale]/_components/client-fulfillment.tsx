'use client';

import type { ClientFulfillmentDto, QuoteDto, RequestStatus, RoomType } from '@marketplace/shared';
import { Box, Building2, Check, Mail, Phone } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { PictureHeader } from '@/components/media/picture-header';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { LoadError } from '@/components/ui/query-state';
import { Skeleton } from '@/components/ui/skeleton';
import type { StatusTone } from '@/components/ui/status-pill';
import { useClientFulfillment, useProjectCase, useReview, useWarrantyWindow } from '@/hooks/use-fulfillment';
import { displayedVersion } from '@/lib/quote-version';
import { telHref } from '@/lib/tel';
import { cn } from '@/lib/utils';
import { Furniture3d } from '../requests/[id]/_components/furniture-3d';
import { AgreementCard, isPastDelivery } from './agreement-card';
import { clearOrderArrival, orderArrival } from './order-arrival';
import { OrderCase, ReportBlocked } from './order-case';
import { DeliveryActions, DeliveryChecks } from './order-delivery';
import { isOrderStatus, orderNow } from './order-now';
import { OrderPicture, OrderTrack, useDeliveryWhen } from './order-track';
import { ReviewForm, SentReview } from './order-review';
import { WarrantyReport } from './order-warranty';
import type { OwnPicture } from './request-cover';
import { RequestStatusBadge } from './request-progress';
import { useLongDate } from './use-long-date';

// Comanda clientului, dupa ce a acceptat o oferta. Capul paginii spune tot ce conteaza acum: poza etapei la care s-a
// ajuns, unde e comanda (o propozitie adevarata pentru starea ei) si un singur buton. Dedesubt: drumul pana acasa, omul cu
// care vorbeste langa conversatia cu firma, si acordul, din care se deschide oferta intreaga.
//
// Ce se afirma se citeste din date, nu doar din status: conversatia poate fi inchisa de firma (atunci ramane telefonul),
// raportul deschis poate fi al firmei, finalizarea poate fi automata, iar firma bifeaza etapele in orice ordine.
// O citire care n-a reusit nu inseamna „nu exista”: serverul raspunde null pentru asta, iar lipsa datelor se spune.

export interface ClientFulfillmentProps {
  requestId: string;
  /** RequestStatus */
  status: string;
  /** firma aleasa; numele vine si din datele comenzii */
  acceptedCompany?: { name: string; claimSlotId: string } | null;
  // E-admin-platform-3: oferta acceptata — pentru cardul "Acordul vostru", 3D si data livrarii
  acceptedQuote?: QuoteDto | null;
  // E-admin-platform-3: momentul inchiderii proiectului (status CANCELLED)
  cancelledAt?: string | null;
  /** deschide conversatia cu firma; lipseste cand e inchisa: butonul devine telefon sau e-mail */
  onOpenCompanyChat?: (claimSlotId: string) => void;
  /** mesaje necitite de la firma */
  unread?: number;
  requestTitle?: string;
  roomTypes?: readonly RoomType[];
  /** modelul 3D facut de client, cand cererea e pentru o piesa */
  own?: OwnPicture | null;
  back?: { href: string; label: string };
  /** conversatia cu firma si oferta acceptata vin de la pagina (order-page.tsx) */
  conversation?: ReactNode;
  offer?: ReactNode;
  offerOpen?: boolean;
  onToggleOffer?: () => void;
  /** chiar sub capul paginii: ofertele nu s-au incarcat, intrebarea la care firma mai asteapta raspuns */
  children?: ReactNode;
}

/** inainte de acceptare nu exista comanda: nimic, si nicio cerere catre server */
export function ClientFulfillment(props: ClientFulfillmentProps) {
  return isOrderStatus(props.status as RequestStatus) ? <Order {...props} /> : null;
}

function Order({
  requestId,
  status: requestStatus,
  acceptedCompany,
  acceptedQuote,
  cancelledAt,
  onOpenCompanyChat,
  unread = 0,
  requestTitle,
  roomTypes = [],
  own,
  back,
  conversation,
  offer,
  offerOpen = false,
  onToggleOffer,
  children,
}: ClientFulfillmentProps) {
  const t = useTranslations('Fulfillment');
  const ts = useTranslations('Requests.clientStatus');
  const fmtDate = useLongDate();
  const status = requestStatus as RequestStatus;
  const inWork = status === 'ACCEPTED' || status === 'IN_EXECUTION';
  const delivered = status === 'DELIVERED_BY_COMPANY';
  const finished = status === 'COMPLETED' || status === 'DISPUTED';
  const cancelled = status === 'CANCELLED';

  const reviewQuery = useReview(requestId);
  const caseQuery = useProjectCase(requestId, inWork || delivered || finished || cancelled);
  // e1-1 / e1-2: persoana responsabila, datele firmei castigatoare si etapele. Serverul hotaraste cand le trimite (dupa
  // acceptare, doar firma castigatoare); aici aratam ce primim, fara filtru propriu pe stare.
  const orderQuery = useClientFulfillment(requestId, inWork || delivered || finished);
  const warranty = useWarrantyWindow(requestId, finished);
  const order = orderQuery.data ?? null;
  const review = reviewQuery.data ?? null;
  const projectCase = caseQuery.data ?? null;
  const openCase = projectCase?.status === 'OPEN' ? projectCase : null;
  const myCase = openCase?.openedBy === 'CLIENT' ? openCase : null;
  // serverul tine un singur raport deschis pe comanda, al oricui; null = nu s-a putut citi daca exista unul
  const canReport = caseQuery.data === undefined ? null : !openCase;

  const version = acceptedQuote ? displayedVersion(acceptedQuote) : undefined;
  const overdue = !!version && isPastDelivery(version, status);
  const deliveryWhen = useDeliveryWhen(version);
  const asksReview = status === 'COMPLETED' && reviewQuery.data === null;
  const [reviewSent, setReviewSent] = useState(false);

  const { rootRef, notice, chosen, setConfirmed } = useOrderNotice(requestId, status);
  const company = acceptedCompany?.name ?? order?.company?.name ?? chosen;
  const caseId = useId();
  const offerId = useId();
  // deschisa de client: il ducem la ea, altfel ar parea ca nu s-a intamplat nimic
  useEffect(() => {
    if (offerOpen) document.getElementById(offerId)?.scrollIntoView?.({ block: 'start' });
  }, [offerOpen, offerId]);
  const toCase = () => document.getElementById(caseId)?.scrollIntoView({ block: 'start' });
  // Dupa un raport trimis (sau raspunsul la al firmei), butonul apasat dispare cu formularul lui: focusul trece pe titlul
  // raportului, nu la inceputul paginii. Un raport venit singur, de la firma, nu muta nimic.
  const lastFocus = useRef<Element | null>(null);
  const caseNow = openCase && `${openCase.id} ${openCase.response}`;
  useEffect(() => {
    if (!caseNow || lastFocus.current?.isConnected !== false || document.activeElement !== document.body) return;
    const title = document.getElementById(caseId)?.querySelector('h2');
    title?.setAttribute('tabindex', '-1');
    title?.focus({ preventScroll: true });
  }, [caseNow, caseId]);

  const now = orderNow({ status, stages: order?.stages ?? [], openCase, overdue, asksReview });
  const sentence = (() => {
    switch (now) {
      case 'CANCELLED': {
        const closedAt = cancelledAt ?? projectCase?.resolvedAt;
        return closedAt ? t('projectCase.cancelledBody', { date: fmtDate(closedAt) }) : null;
      }
      case 'REPORTED': {
        const date = fmtDate(myCase!.createdAt);
        return delivered ? t('deliveredProblemOpen', { date }) : finished ? t('warranty.sent', { date }) : t('order.now.REPORTED.body', { date });
      }
      case 'ANSWER':
        // aceeasi propozitie ca pe pagina cererii
        return openCase!.reason === 'CLIENT_UNRESPONSIVE' || openCase!.reason === 'MUTUAL_CANCEL_REQUEST'
          ? t(`clientSummary.reported.${openCase!.reason}`)
          : t('clientSummary.reported.OTHER');
      case 'REVIEW':
        return t('reviewPrivate');
      case 'COMPLETED':
        return (
          [
            order?.completedAt ? `${t('clientSummary.completedOn', { date: fmtDate(order.completedAt) })}.` : null,
            // trimite la „Raportează o problemă” de mai jos: cat butonul lipseste, nu o promitem
            warranty.data?.open && canReport ? t('order.now.COMPLETED.body') : null,
          ]
            .filter(Boolean)
            .join(' ') || null
        );
      default:
        return t(`order.now.${now}.body`);
    }
  })();
  const pill: { tone?: StatusTone; label?: string } = myCase || now === 'ANSWERED' ? { tone: 'problem', label: ts('problem') } : now === 'ANSWER' ? { tone: 'turn', label: ts('yourTurn') } : {};
  // „Ai confirmat livrarea” spune deja ca e finalizata: eticheta ar repeta-o si ar scoate recenzia din ecran
  const saidAlready = notice === 'confirmed' && !pill.label;
  // propozitia se schimba dupa etape, rapoarte si recenzie: nu scriem una provizorie sub ochii omului
  const waiting = orderQuery.isLoading || caseQuery.isLoading || (status === 'COMPLETED' && reviewQuery.isLoading);

  const onChat = onOpenCompanyChat && acceptedCompany ? () => onOpenCompanyChat(acceptedCompany.claimSlotId) : undefined;
  const talk = <TalkButton onChat={onChat} unread={unread} contact={order?.contact ?? null} />;
  const actions = waiting ? (
    <Skeleton className="h-12 w-full sm:w-56" />
  ) : now === 'ANSWER' ? (
    <Button type="button" variant="walnut" size="xl" className="w-full sm:w-auto" onClick={toCase}>
      {t('order.seeReport')}
    </Button>
  ) : delivered ? (
    <DeliveryActions requestId={requestId} openCase={myCase} canReport={canReport} talk={talk} onConfirmed={setConfirmed} />
  ) : inWork ? (
    <>
      {talk}
      {acceptedQuote && version?.has3d && <Furniture3dButton quote={acceptedQuote} />}
    </>
  ) : undefined;

  const hasContact = !!(order?.contact || order?.company);
  // „Comanda s-a blocat?”: doar cat se lucreaza si nu e deja un raport deschis
  const asksBlocked = inWork && !!canReport;
  const missing = [orderQuery, caseQuery, ...(finished ? [reviewQuery, warranty] : [])].filter((q) => q.isError);

  return (
    <div ref={rootRef} onFocusCapture={(e) => { lastFocus.current = e.target; }} className="flex flex-col gap-6 sm:gap-8">
      <PictureHeader
        variant="over"
        wide="card"
        back={back}
        // cat nu stim etapele, un loc pastrat: altfel s-ar vedea o clipa alta poza
        picture={
          orderQuery.isLoading && inWork ? (
            <span className="picture-ground block" />
          ) : (
            <OrderPicture roomTypes={roomTypes} own={own} stages={inWork ? order?.stages ?? [] : undefined} />
          )
        }
        pill={
          <div className="w-full">
            {/* ramane mereu in pagina: cititorul de ecran anunta doar ce apare intr-un loc care exista deja */}
            <div role="status">
              {notice && (
                <p className={cn('flex items-start gap-2.5 rounded-lg bg-sage-soft px-3.5 py-3 text-sm text-ink-2 motion-safe:animate-riseIn', !saidAlready && 'mb-4')}>
                  <span aria-hidden className="mt-px grid size-[18px] shrink-0 place-items-center rounded-full bg-sage text-white">
                    <Check className="size-3" strokeWidth={3} />
                  </span>
                  {t(`order.${notice}`)}
                </p>
              )}
            </div>
            {!saidAlready && <RequestStatusBadge status={status} {...pill} />}
          </div>
        }
        title={company ? t('order.title', { company }) : t('order.titleNoName')}
        titleClassName="outline-none"
        subtitle={
          <>
            {/* cat se vede vestea, pe telefon randurile mici ii fac loc: butonul ramane in ecran si cu un nume lung de firma */}
            {requestTitle && <p className={cn('line-clamp-2 text-ui sm:text-sm', notice && 'max-lg:hidden')}>{requestTitle}</p>}
            {/* pe telefon, capatul drumului e departe in josul paginii; pe ecran lat se vede imediat sub cap */}
            {inWork && !overdue && !notice && deliveryWhen && (
              <p className="mt-1 text-ui sm:text-sm lg:hidden">
                {t('order.track.delivery')}: {deliveryWhen}
              </p>
            )}
            <div className="mt-4 flex flex-col gap-1.5" aria-busy={waiting || undefined}>
              {waiting ? (
                <>
                  <Skeleton className="h-5 w-3/5" />
                  <Skeleton className="h-4 w-full" />
                </>
              ) : (
                <>
                  <p className="text-base font-semibold leading-snug text-foreground lg:text-lg lg:leading-snug">
                    {now === 'CANCELLED' ? t('projectCase.cancelledTitle') : t(`order.now.${now}.title`)}
                  </p>
                  {sentence && <p className="text-pretty text-sm leading-relaxed text-ink-2">{sentence}</p>}
                </>
              )}
            </div>
          </>
        }
        actions={actions}
      >
        {now === 'REVIEW' ? (
          <ReviewForm requestId={requestId} onSend={() => setReviewSent(true)} />
        ) : finished && review ? (
          <SentReview review={review} justSent={reviewSent} />
        ) : delivered && !openCase && order?.autoCompleteAt ? (
          // e1: data finalizarii automate (lipseste cat un raport deschis tine ceasul oprit)
          <p className="text-pretty text-ui text-muted-foreground">{t('clientProject.autoCompleteOn', { date: fmtDate(order.autoCompleteAt) })}</p>
        ) : undefined}
      </PictureHeader>

      {delivered && !myCase && <DeliveryChecks assembled={version?.includesAssembly !== false} />}
      {openCase && (
        <div id={caseId} className="scroll-mt-20 [&_h2]:outline-none">
          <OrderCase requestId={requestId} projectCase={openCase} company={company} inWork={inWork} />
        </div>
      )}
      {finished && caseQuery.data !== undefined && !myCase && <WarrantyReport requestId={requestId} projectCase={projectCase} />}
      {/* cu un raport deschis, recenzia nu mai e primul lucru, dar ramane de facut */}
      {asksReview && now !== 'REVIEW' && (
        <Card as="section" className="sm:p-7">
          <h2 className="heading-section">{t('order.now.REVIEW.title')}</h2>
          <p className="mb-3 mt-1 text-sm text-muted-foreground">{t('reviewPrivate')}</p>
          <div className="max-w-xl">
            <ReviewForm requestId={requestId} onSend={() => setReviewSent(true)} />
          </div>
        </Card>
      )}

      {children}
      {orderQuery.isLoading && <Skeleton className="h-[320px] rounded-xl lg:h-[200px]" />}
      {missing.length > 0 && <LoadError onRetry={() => missing.forEach((q) => void q.refetch())} />}
      {order && <OrderTrack order={order} status={status} version={version} overdue={overdue} roomTypes={roomTypes} own={own} />}

      {/* pe ecran lat: conversatia (si „s-a blocat?”) in stanga, omul si acordul in dreapta; randul 1fr ia tot ce ramane, ca
          acordul sa vina imediat sub om oricat de inalta e conversatia */}
      <div
        className={cn(
          'grid items-start gap-6 empty:hidden lg:gap-8',
          conversation ? 'lg:grid-cols-[minmax(0,1fr)_400px] lg:grid-rows-[auto_1fr]' : 'lg:grid-cols-2',
        )}
      >
        {order && hasContact && <ContactCard order={order} finished={finished} />}
        {(conversation || asksBlocked) && (
          <div className={cn('flex min-w-0 flex-col gap-6 lg:gap-8', conversation ? 'lg:col-start-1 lg:row-span-2 lg:row-start-1' : 'lg:order-last lg:col-span-2')}>
            {conversation}
            {/* intai vorbesti cu firma; abia daca nu merge, ne anunti */}
            {asksBlocked && <ReportBlocked requestId={requestId} lastCase={projectCase} />}
          </div>
        )}
        {acceptedQuote && (
          <div className={cn('min-w-0', conversation && ['lg:col-start-2', !hasContact && 'lg:row-span-2 lg:row-start-1'])}>
            <AgreementCard
              quote={acceptedQuote}
              requestStatus={status}
              mode="client"
              fullOffer={offer && onToggleOffer ? { open: offerOpen, onToggle: onToggleOffer, controls: offerId } : undefined}
            />
          </div>
        )}
        {offer && (
          <div id={offerId} hidden={!offerOpen} className="min-w-0 scroll-mt-20 lg:col-span-2">
            {offerOpen && offer}
          </div>
        )}
      </div>
    </div>
  );
}

// Doua momente isi spun vestea o singura data, sus, cu citirea pe titlu: venirea dupa acceptare si livrarea confirmata.
function useOrderNotice(requestId: string, status: RequestStatus) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [chosen] = useState(() => orderArrival(requestId));
  const [confirmed, setConfirmed] = useState(false);
  const [notice, setNotice] = useState<'arrived' | 'confirmed' | null>(null);

  const news = confirmed && status === 'COMPLETED' ? 'confirmed' : chosen ? 'arrived' : null;
  useEffect(() => {
    if (!news) return;
    if (news === 'arrived') clearOrderArrival();
    setNotice(news);
    window.scrollTo({ top: 0, behavior: 'instant' });
    // fereastra care tocmai a disparut isi intoarce intai focusul (Radix, la 0 ms); titlul vine dupa ea
    const timer = setTimeout(() => {
      const title = rootRef.current?.querySelector('h1');
      title?.setAttribute('tabindex', '-1');
      title?.focus({ preventScroll: true });
    }, 60);
    return () => clearTimeout(timer);
  }, [news]);

  return { rootRef, notice, chosen, setConfirmed: () => setConfirmed(true) };
}

// Drumul cel mai scurt spre firma: conversatia; inchisa de firma, telefonul; fara telefon, e-mailul.
function TalkButton({ onChat, unread, contact }: { onChat?: () => void; unread: number; contact: ClientFulfillmentDto['contact'] }) {
  const t = useTranslations('Fulfillment');
  const tq = useTranslations('Quotes');
  const look = { variant: 'walnut', size: 'xl', className: 'w-full sm:w-auto' } as const;
  if (onChat) {
    return (
      <Button type="button" {...look} onClick={onChat}>
        {tq('writeToCompany')}
        {unread > 0 && (
          <>
            <span aria-hidden className="grid h-5 min-w-5 place-items-center rounded-full bg-on-walnut px-1.5 text-xs font-semibold tabular-nums text-walnut-deep">
              {unread}
            </span>
            <span className="sr-only">({t('order.newMessages', { n: unread })})</span>
          </>
        )}
      </Button>
    );
  }
  if (contact?.phone) {
    return (
      <Button asChild {...look}>
        <a href={telHref(contact.phone)}>
          <Phone aria-hidden />
          {t('clientSummary.call')}
        </a>
      </Button>
    );
  }
  if (contact) {
    return (
      <Button asChild {...look}>
        <a href={`mailto:${contact.email}`}>
          <Mail aria-hidden />
          {t('clientSummary.email')}
        </a>
      </Button>
    );
  }
  return null;
}

/** mobila lui, asa cum a desenat-o firma in oferta acceptata */
function Furniture3dButton({ quote }: { quote: QuoteDto }) {
  const t = useTranslations('Fulfillment.clientSummary');
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="outline" size="xl" className="w-full px-6 sm:w-auto" onClick={() => setOpen(true)}>
        <Box aria-hidden className="text-walnut" />
        {t('open3d')}
      </Button>
      {open && <Furniture3d quote={quote} onClose={() => setOpen(false)} />}
    </>
  );
}

// e1-1: cine lucreaza la comanda (nume, e-mail, telefon daca exista) + datele firmei
// castigatoare (nume, CUI, adresa). Nimic cat serverul nu le trimite (inainte de acceptare).
function ContactCard({ order, finished }: { order: ClientFulfillmentDto; finished: boolean }) {
  const t = useTranslations('Fulfillment.clientProject');
  const tf = useTranslations('Fulfillment');
  const titleId = useId();
  const { contact, company } = order;
  const address = company ? [company.addressText, company.city, company.county].filter(Boolean).join(', ') : '';
  const row = 'flex min-h-12 items-center gap-3 px-4 py-2.5 font-medium text-foreground transition-colors [overflow-wrap:anywhere] hover:bg-surface-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-walnut [&_svg]:size-[18px] [&_svg]:shrink-0 [&_svg]:text-walnut';
  return (
    <Card as="section" aria-labelledby={titleId} className="sm:p-7">
      <h2 id={titleId} className="heading-section">
        {/* dupa finalizare persoana responsabila nu mai vine de la server: ramane firma */}
        {!contact && finished ? tf('clientSummary.madeBy') : t('contactTitle')}
      </h2>
      {contact && (
        <>
          <div className="mt-4 flex items-center gap-3.5">
            <Avatar name={contact.name} size={48} />
            <div className="min-w-0">
              <p className="break-words text-base font-semibold leading-snug">{contact.name}</p>
              <p className="mt-0.5 text-pretty text-ui text-muted-foreground">{t('contactRole')}</p>
            </div>
          </div>
          <div className="mt-4 divide-y divide-border overflow-hidden rounded-lg bg-surface-2 shadow-well">
            {contact.phone && (
              <a href={telHref(contact.phone)} className={row}>
                <Phone aria-hidden strokeWidth={1.75} />
                {contact.phone}
              </a>
            )}
            <a href={`mailto:${contact.email}`} className={row}>
              <Mail aria-hidden strokeWidth={1.75} />
              {contact.email}
            </a>
          </div>
        </>
      )}
      {company && (
        <div className="mt-5 flex items-start gap-3 text-sm">
          <Building2 aria-hidden strokeWidth={1.75} className="mt-0.5 size-[18px] shrink-0 text-muted-foreground" />
          <div className="flex min-w-0 flex-col gap-0.5">
            <p className="break-words font-medium">{company.name}</p>
            {company.cui && <p className="text-muted-foreground">{t('cui', { cui: company.cui })}</p>}
            {address && <p className="break-words text-muted-foreground">{address}</p>}
          </div>
        </div>
      )}
    </Card>
  );
}
