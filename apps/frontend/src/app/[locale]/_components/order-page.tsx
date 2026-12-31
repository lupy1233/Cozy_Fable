'use client';

import type { ChatThreadDto, QuoteDto, RequestDto } from '@marketplace/shared';
import { ChevronDown } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { LoadError } from '@/components/ui/query-state';
import { ChatPanel } from './chat-panel';
import { ClientClarifications } from './client-clarifications';
import { ClientFulfillment } from './client-fulfillment';
import { ownPicture } from './request-own-picture';

// Dupa acceptare, pagina ofertelor devine comanda (contract-order-page.md). Ce tine de comanda insasi sta in
// ClientFulfillment; aici sunt oferta aleasa, conversatia cu firma, intrebarile vechi si, sub un pliu, celelalte oferte.

export { isOrderStatus } from './order-now';

/** pentru firma aleasa, in pliul celorlalte oferte: blocurile ei stau deja mai sus pe pagina */
export interface OrderLinks {
  offer: () => void;
  chat: () => void;
}

export interface OrderPageProps {
  request: RequestDto;
  /** oferta acceptata; null = lista nu s-a incarcat (pagina merge si fara ea) */
  quote: QuoteDto | null;
  /** conversatia cu firma aleasa */
  thread: ChatThreadDto | null;
  offer: ReactNode;
  /** toate ofertele primite, cu cea aleasa cu tot; null = nicio alta firma. `unread` = mesajele necitite de la firmele nealese */
  others: { offers: number; unread?: number; render: (go: OrderLinks) => ReactNode } | null;
  loadFailed?: boolean;
  onRetry?: () => void;
}

const CHAT_ID = 'order-chat';
const OFFER_ID = 'order-offer';

export function OrderPage({ request, quote, thread, offer, others, loadFailed, onRetry }: OrderPageProps) {
  const t = useTranslations('Quotes');
  const [offerOpen, setOfferOpen] = useState(false);
  const inWork = request.status === 'ACCEPTED' || request.status === 'IN_EXECUTION';
  const links: OrderLinks = {
    offer: () => {
      setOfferOpen(true);
      // deja deschisa: nimic nu se mai schimba, asa ca derularea o facem aici
      if (offerOpen) document.getElementById(OFFER_ID)?.scrollIntoView({ block: 'start' });
    },
    chat: () => {
      const section = document.getElementById(CHAT_ID);
      section?.scrollIntoView({ block: 'start' });
      // direct la scris; conversatia inchisa nu are camp
      section?.querySelector('textarea')?.focus({ preventScroll: true });
    },
  };

  return (
    <div className="flex flex-col gap-6 sm:gap-8">
      <ClientFulfillment
        requestId={request.id}
        status={request.status}
        acceptedCompany={quote ? { name: quote.companyName, claimSlotId: quote.claimSlotId } : null}
        acceptedQuote={quote}
        cancelledAt={request.cancelledAt ?? null}
        onOpenCompanyChat={thread && !thread.readOnly ? links.chat : undefined}
        unread={thread?.unreadCount}
        requestTitle={request.title}
        roomTypes={request.rooms.map((r) => r.roomType)}
        own={ownPicture(request)}
        back={{ href: `/requests/${request.id}`, label: t('backToRequest') }}
        conversation={
          thread && (
            <section id={CHAT_ID} aria-label={t('conversationWith', { company: thread.companyName })} className="scroll-mt-20">
              <ChatPanel
                key={thread.id}
                threadId={thread.id}
                mode="client"
                readOnly={thread.readOnly}
                title={t('conversationWith', { company: thread.companyName })}
                counterpartName={thread.companyName}
                className="lg:max-h-[min(calc(100dvh-7rem),680px)]"
                messagesClassName="max-h-[60dvh] lg:max-h-none lg:flex-1"
              />
            </section>
          )
        }
        offer={
          quote && (
            <section id={OFFER_ID} aria-label={t('offerFrom', { company: quote.companyName })} className="scroll-mt-20">
              {offer}
            </section>
          )
        }
        offerOpen={offerOpen}
        onToggleOffer={() => setOfferOpen((v) => !v)}
      >
        {loadFailed && onRetry && <LoadError onRetry={onRetry} />}
        {/* doar firma aleasa mai asteapta raspuns, si doar cat lucreaza; dupa livrare intrebarea ei veche nu mai cere nimic */}
        <ClientClarifications requestId={request.id} pendingFrom={inWork ? (quote?.claimSlotId ?? null) : null} only="pending" failureShown={loadFailed} />
      </ClientFulfillment>
      <ClientClarifications requestId={request.id} only="answered" />
      {/* o singura oferta primita: sub pliu raman doar conversatiile cu firmele care n-au trimis una */}
      {others && (
        <AllOffers
          title={others.offers > 1 ? t('allOffers', { n: others.offers }) : t('otherConversations')}
          news={others.unread ? t('unreadMessages', { n: others.unread }) : null}
          render={() => others.render(links)}
        />
      )}
    </div>
  );
}

// Celelalte oferte: istoric. Continutul exista doar cat e deschis, ca nimic sa nu se incarce sau sa se marcheze citit pe ascuns.
// Un mesaj necitit de la o firma nealeasa sta sub pliu, deci semnul lui (`news`) e pe randul inchis.
function AllOffers({ title, news, render }: { title: string; news: string | null; render: () => ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)} className="group border-t border-border">
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 rounded-md py-3 text-ink-2 hover:text-walnut focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut [&::-webkit-details-marker]:hidden">
        <h2 className="heading-card flex flex-wrap items-baseline gap-x-2.5">
          {title} {news && <span className="whitespace-nowrap font-sans text-ui font-medium text-walnut-deep">{news}</span>}
        </h2>
        <ChevronDown aria-hidden className="size-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      {open && <div className="flex flex-col gap-6 pb-2 pt-4">{render()}</div>}
    </details>
  );
}
