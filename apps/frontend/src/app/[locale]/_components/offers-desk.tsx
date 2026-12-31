'use client';

import type { ChatThreadDto, QuoteDto, QuoteVersionDto } from '@marketplace/shared';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { Card } from '@/components/ui/card';
import { Tabs } from '@/components/ui/tabs';
import { BELOW_LG } from '@/components/ui/use-media-query';
import { formatLei } from '@/lib/money';
import { isLiveForBadges, totalWithVatLei } from '@/lib/offer-compare';
import { displayedVersion } from '@/lib/quote-version';
import { useRelativeTime } from '@/lib/relative-time';
import { cn } from '@/lib/utils';
import { ChatPanel } from './chat-panel';
import { chatFill, ChatSheet, ChatSheetButton, ChatSheetTitle } from './chat-sheet';
import { OfferCard } from './offer-card';
import { firstImage } from './offer-images';
import { FurnitureSketch, OfferHero } from './offer-picture';
import { stageFor, type ThreadStage } from './offer-stage';

// Firma deschisa: oferta ei langa conversatia cu ea, si randul din care treci la alta firma. Pe telefon oferta e pe toata latimea,
// iar conversatia urca peste ea din bara de jos. Cat firma n-a trimis oferta, conversatia e continutul si sta deschisa.

const lapsed = (q: QuoteDto | undefined): boolean => q?.status === 'EXPIRED' || (q?.status === 'SENT' && !!displayedVersion(q)?.isExpired);

/** o varianta fara 3D si fara poze nu are ce arata sus (dupa acceptare nici nu mai cerem una) */
export const hasPicture = (v: QuoteVersionDto | undefined): boolean => !!v && (!!v.has3d || firstImage(v) !== null);

// id-ul panoului firmei alese; taburile primesc `${PANEL_ID}-tab-<claimSlotId>` (ui/tabs)
const PANEL_ID = 'firm-panel';
export const firmTabId = (claimSlotId: string) => `${PANEL_ID}-tab-${claimSlotId}`;

export interface OffersDeskProps {
  /** firmele din randul de sus; una singura = fara rand */
  threads: ChatThreadDto[];
  quoteByClaim: ReadonlyMap<string, QuoteDto>;
  selected: ChatThreadDto;
  onSelect: (claimSlotId: string) => void;
  includesPaidDesign: boolean;
  /** cate alte firme mai asteapta raspunsul clientului */
  others: number;
  headingLevel?: 'h2' | 'h3';
}

export function OffersDesk({ threads, quoteByClaim, selected, onSelect, includesPaidDesign, others, headingLevel = 'h2' }: OffersDeskProps) {
  const t = useTranslations('Quotes');
  const locale = useLocale();
  const relTime = useRelativeTime();
  const desk = useRef<HTMLDivElement>(null);
  const chat = useRef<HTMLElement>(null);
  const quote = quoteByClaim.get(selected.claimSlotId);
  const version = quote && displayedVersion(quote);
  // tinut pe firma: la schimbarea firmei foaia nu ramane deschisa peste alta conversatie
  const [chatOf, setChatOf] = useState<string | null>(null);
  // mesajele incepute, pe firma: panoul conversatiei se monteaza din nou la fiecare firma
  const drafts = useRef(new Map<string, string>());
  const several = threads.length > 1;
  const edge = useRef<HTMLSpanElement>(null), stuck = useStuck(edge);

  const change = (claimSlotId: string) => {
    setChatOf(null);
    onSelect(claimSlotId);
    // oferta noua se vede de la inceput, nu de unde ramasese cealalta
    if (desk.current && desk.current.getBoundingClientRect().top < 0) desk.current.scrollIntoView({ block: 'start' });
  };
  const ask = () => {
    if (window.matchMedia(BELOW_LG).matches) {
      setChatOf(selected.id);
      return;
    }
    const field = chat.current?.querySelector('textarea');
    chat.current?.scrollIntoView({ block: 'nearest' });
    field?.focus({ preventScroll: true });
  };
  const underName = (th: ChatThreadDto): string | null => {
    const q = quoteByClaim.get(th.claimSlotId), v = q && displayedVersion(q);
    const lei = q && v && isLiveForBadges(q, v) ? totalWithVatLei(v, q.eurRonRate ?? 0) : null;
    return lei == null ? null : formatLei(lei, locale);
  };

  const conversation = t('conversationWith', { company: selected.companyName });
  const content = (
    <>
      <section
        id={`firm-${selected.claimSlotId}`}
        aria-label={t('offerFrom', { company: selected.companyName })}
        className={cn('min-w-0', !quote && 'lg:order-last')}
      >
        {quote ? (
          <OfferCard
            key={quote.id}
            quote={quote}
            mode="client"
            includesPaidDesign={includesPaidDesign}
            headingLevel={headingLevel}
            hero={version && <OfferHero quote={quote} version={version} onAsk={selected.readOnly ? undefined : ask} />}
            chatButton={<ChatSheetButton unread={selected.unreadCount} onClick={() => setChatOf(selected.id)} />}
            onAsk={selected.readOnly ? undefined : ask}
            others={others}
            negotiationEnded={selected.negotiationEndedByCompany}
          />
        ) : (
          <NoOffer thread={selected} stage={stageFor(selected, undefined)} heading={headingLevel} claimedAt={t('claimedAt', { time: relTime(selected.createdAt) })} />
        )}
      </section>

      <ChatSheet
        ref={chat}
        open={chatOf === selected.id}
        onClose={() => setChatOf(null)}
        label={conversation}
        sheet={!!quote}
        className={cn('min-w-0 scroll-mt-20', quote ? 'lg:sticky lg:h-[clamp(420px,calc(100dvh-153px),720px)]' : 'h-[min(72dvh,600px)]', several ? 'lg:top-[137px]' : 'lg:top-[89px]')}
      >
        {/* key: ciorna unui mesaj ramane la firma ei; intors la ea, clientul o gaseste cum a lasat-o */}
        <ChatPanel
          key={selected.id}
          initialText={drafts.current.get(selected.id)}
          onTextChange={(text) => drafts.current.set(selected.id, text)}
          threadId={selected.id}
          mode="client"
          readOnly={selected.readOnly}
          title={quote ? <ChatSheetTitle>{conversation}</ChatSheetTitle> : conversation}
          subtitle={selected.lastMessage ? t('lastMessageAt', { time: relTime(selected.lastMessage.createdAt) }) : undefined}
          counterpartName={selected.companyName}
          {...(quote ? chatFill : { ...chatFill, className: 'h-full' })}
        />
      </ChatSheet>
    </>
  );
  const columns = cn('grid items-start gap-6', 'lg:grid-cols-[minmax(0,1fr)_376px]');

  return (
    <div ref={desk} className="relative scroll-mt-[65px]">
      <span ref={edge} aria-hidden className="pointer-events-none absolute bottom-full left-0 h-[9999px] w-px" />
      {several && (
        // lipit sub antet cat timp firma e pe ecran: numele si suma ei raman la vedere. Abia atunci devine o fasie de hartie de la
        // o margine la alta a ecranului (umbra taiata lateral: nu lateste pagina)
        <div className={cn('sticky top-[65px] z-20 -mx-4 px-4 pt-1 sm:-mx-6 sm:px-6', stuck && 'bg-surface shadow-[0_0_0_100vmax_hsl(var(--card))] [clip-path:inset(0_-100vmax)]')}>
          <Tabs
            label={t('firmsTabsLabel')}
            panelId={PANEL_ID}
            current={selected.claimSlotId}
            onChange={change}
            // etapa 8 (40): firmele pe un singur rand, derulabil pe telefon; pana la trei impart latimea
            scrollable
            className={cn('mb-0 border-border-2', threads.length <= 3 && 'max-sm:[&>button]:min-w-0 max-sm:[&>button]:shrink max-sm:[&>button]:grow max-sm:[&>button]:basis-0 max-sm:[&>button]:px-2')}
            tabs={threads.map((th) => {
              const sum = underName(th), at = stageFor(th, quoteByClaim.get(th.claimSlotId));
              // la fel ca in comparatie: o oferta expirata nu e doar „primită”
              const stage = at === 'OFFER_SENT' && lapsed(quoteByClaim.get(th.claimSlotId)) ? t('expired') : t(`stage.${at}`);
              return {
                value: th.claimSlotId,
                label: (
                  // relative: textele ascunse (absolute) raman in rand
                  <span className="relative flex min-w-0 max-w-[220px] flex-col items-start text-left font-normal">
                    <span className="flex max-w-full items-center gap-1.5">
                      <span className="truncate text-ui font-semibold sm:text-sm">{th.companyName}</span>
                      {/* mesaje necitite (idee 1 PO r2) — dispar cand conversatia e deschisa si vazuta */}
                      {th.unreadCount > 0 && (
                        <span className="relative grid h-[18px] min-w-[18px] shrink-0 place-items-center rounded-full bg-crimson px-1 text-xs font-semibold leading-none text-primary-foreground tabular-nums">
                          <span aria-hidden>{th.unreadCount}</span>
                          <span className="sr-only">{t('unreadMessages', { n: th.unreadCount })}</span>
                        </span>
                      )}
                    </span>
                    <span className="max-w-full truncate text-xs tabular-nums text-muted-foreground">{sum ?? stage}</span>
                    {sum && <span className="sr-only">· {stage}</span>}
                  </span>
                ),
              };
            })}
          />
        </div>
      )}
      {several ? (
        <div id={PANEL_ID} role="tabpanel" aria-labelledby={firmTabId(selected.claimSlotId)} className={cn(columns, 'pt-5')}>
          {content}
        </div>
      ) : (
        <div className={columns}>{content}</div>
      )}
    </div>
  );
}

/** true dupa ce randul a ajuns sub antet, deci sta lipit. Semnul de deasupra lui e inalt cat toata pagina: iese din ecran o data
 *  pentru totdeauna, si la un salt (un semn de un pixel ar sari de sub ecran deasupra lui fara sa fie vazut vreodata) */
function useStuck(edge: RefObject<HTMLElement | null>): boolean {
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const el = edge.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const watch = new IntersectionObserver((seen) => setStuck(!seen[seen.length - 1].isIntersecting), { rootMargin: '-65px 0px 0px' });
    watch.observe(el);
    return () => watch.disconnect();
  }, [edge]);
  return stuck;
}

// Firma a preluat cererea, dar nu are (inca) o oferta: o schita abia inceputa si ce urmeaza.
function NoOffer({ thread, stage, claimedAt, heading: Heading }: { thread: ChatThreadDto; stage: ThreadStage; claimedAt: string; heading: 'h2' | 'h3' }) {
  const t = useTranslations('Quotes');
  return (
    <Card tone="raised" padding="none" className="flex items-start gap-4 p-5 sm:p-6 lg:flex-col">
      <span aria-hidden className="photo-frame relative block aspect-[3/2] w-24 shrink-0 overflow-hidden rounded-lg bg-surface-2 lg:w-full">
        <FurnitureSketch started className="absolute inset-0 p-[7%] text-walnut/50" />
      </span>
      <div className="min-w-0">
        <Heading className="break-words font-serif text-2xl leading-tight">{thread.companyName}</Heading>
        <p className="mt-1 text-ui text-muted-foreground">{claimedAt}</p>
        <p className="mt-3 text-pretty text-sm text-ink-2">{t(stage === 'CLOSED' ? 'closedNoOffer' : 'noOfferYet', { company: thread.companyName })}</p>
      </div>
    </Card>
  );
}
