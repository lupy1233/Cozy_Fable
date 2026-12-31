'use client';

import type { ClientFulfillmentDto, ExecutionStage, QuoteVersionDto, RequestStatus, RoomType } from '@marketplace/shared';
import { Check, FileText, Hammer, House, Ruler, Wrench, type LucideIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId } from 'react';
import { firstRender, RenderPicture, type RenderName } from '@/components/media/render-picture';
import { coverRooms, PictureChip } from '@/components/media/room-cover';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { lastTicked, nextStage } from './order-now';
import { RequestCover, type OwnPicture } from './request-cover';
import { useLongDate } from './use-long-date';
import { useQuoteDate, useVersionTerms } from './use-quote-terms';

// Etapele comenzii, spuse de doua ori: in poza din capul paginii si pe drumul de sub ea. Le bifeaza firma
// (Masuratori, Contract, Productie, Montaj), in orice ordine vrea; clientul doar le vede.

type Stages = ClientFulfillmentDto['stages'];

// ---- poza ----

// Bucataria trece prin patru stari: creion, pe jumatate adevarata, desfacuta in placi, gata. Celelalte camere au doar
// corpul desfacut in placi, cat se lucreaza la el; in rest arata camera cererii (RequestCover).
const KITCHEN: Record<'START' | ExecutionStage, string | null> = {
  START: 'kitchen-sketch',
  MEASUREMENTS: 'kitchen-sketch',
  CONTRACT: 'kitchen-mix',
  PRODUCTION: 'kitchen-exploded',
  INSTALLATION: null,
};
const OTHER_ROOM: typeof KITCHEN = {
  START: null,
  MEASUREMENTS: null,
  CONTRACT: 'cabinet-exploded',
  PRODUCTION: 'cabinet-exploded',
  INSTALLATION: null,
};

/** imaginea etapei la care a ajuns comanda; null = fata obisnuita a cererii */
export function stagePicture(roomTypes: readonly RoomType[], stages: Stages): RenderName | null {
  const at = stages[lastTicked(stages)]?.stage ?? 'START';
  const name = (coverRooms(roomTypes)[0] === 'KITCHEN' ? KITCHEN : OTHER_ROOM)[at];
  return name ? firstRender(name) : null;
}

const SIZES = '(min-width: 1024px) 640px, 100vw';

/** poza din PictureHeader; `stages` lipseste dupa livrare (camera gata) */
export function OrderPicture({ roomTypes, own, stages }: { roomTypes: readonly RoomType[]; own?: OwnPicture | null; stages?: Stages }) {
  const t = useTranslations('Requests.cover');
  // modelul facut de client ramane mereu: e mobila lui, nu un exemplu
  const name = stages && !own ? stagePicture(roomTypes, stages) : null;
  if (!name) return <RequestCover roomTypes={roomTypes} own={own} size="hero" ratio="fill" priority sizes={SIZES} />;
  const cutOut = name === 'cabinet-exploded';
  return (
    <span className={cn('block', cutOut && 'picture-ground')}>
      {cutOut ? (
        // imagine decupata: intreaga, in partea pe care foaia nu o acopera
        <span className="absolute inset-x-0 bottom-[var(--cover-b,0px)] top-0 block">
          <RenderPicture name={name} alt="" sizes={SIZES} priority className="absolute inset-0 h-full object-contain p-2 max-sm:object-right lg:p-6" style={{ backgroundColor: 'transparent', backgroundImage: 'none' }} />
        </span>
      ) : (
        <RenderPicture name={name} alt="" sizes={SIZES} priority className="absolute inset-0 h-full object-cover object-[50%_58%]" />
      )}
      <span className="absolute bottom-[calc(var(--cover-b,0px)+10px)] left-[var(--chip-x,10px)] z-[1]">
        <PictureChip>{t('example')}</PictureChip>
      </span>
    </span>
  );
}

// ---- drumul ----

type NodeState = 'done' | 'next' | 'later';

interface TrackNode {
  key: string;
  icon: LucideIcon;
  label: string;
  detail: string | null;
  state: NodeState;
  /** detaliul e o veste proasta (data livrarii a trecut) */
  late?: boolean;
}

const ICON: Record<ExecutionStage, LucideIcon> = { MEASUREMENTS: Ruler, CONTRACT: FileText, PRODUCTION: Hammer, INSTALLATION: Wrench };

const CIRCLE: Record<NodeState, string> = {
  done: 'bg-sage text-white',
  next: 'border-2 border-walnut bg-walnut-soft text-walnut-deep',
  later: 'border-2 border-border-2 bg-surface text-muted-2',
};

const IN_WORK: ReadonlySet<RequestStatus> = new Set<RequestStatus>(['ACCEPTED', 'IN_EXECUTION']);

/** cand ajunge, cu cuvintele ofertei: data, altfel termenul; null = oferta nu spune */
export function useDeliveryWhen(version?: QuoteVersionDto, overdue = false): string | null {
  const t = useTranslations('Fulfillment.order.track');
  const offerDate = useQuoteDate();
  const terms = useVersionTerms();
  if (version?.deliveryDate) return t(overdue ? 'datePassed' : 'dateInOffer', { date: offerDate(version.deliveryDate) });
  const term = version ? terms.term(version) : null;
  return term ? t('termInOffer', { term }) : null;
}

/** De la oferta acceptata pana acasa. Dupa livrare raman doar etapele bifate: una nebifata nu mai spune nimic. */
export function OrderTrack({
  order,
  status,
  version,
  overdue = false,
  roomTypes,
  own,
}: {
  order: ClientFulfillmentDto;
  status: RequestStatus;
  /** varianta acceptata: data sau termenul de livrare */
  version?: QuoteVersionDto;
  overdue?: boolean;
  roomTypes: readonly RoomType[];
  own?: OwnPicture | null;
}) {
  const t = useTranslations('Fulfillment.order.track');
  const ts = useTranslations('Fulfillment.stages');
  const tc = useTranslations('Fulfillment.clientProject');
  const longDate = useLongDate();
  const inOffer = useDeliveryWhen(version, overdue);
  const titleId = useId();
  const { stages, acceptedAt, deliveredAt } = order;
  if (stages.length === 0) return null;

  const inWork = IN_WORK.has(status);
  const next = inWork ? nextStage(stages) : null;
  // capatul drumului: camera gata. Doar cat poza de sus arata altceva (creionul, placile), altfel ar fi aceeasi de doua ori
  const showsHome = inWork && !own && roomTypes.length > 0 && stagePicture(roomTypes, stages) !== null;
  const when = deliveredAt ? t('deliveredOn', { date: longDate(deliveredAt) }) : (inOffer ?? t('deliveryNext'));

  const nodes: TrackNode[] = [
    { key: 'accepted', icon: Check, label: t('accepted'), detail: acceptedAt ? longDate(acceptedAt) : null, state: 'done' },
    ...stages
      .filter((s) => s.done || inWork)
      .map((s): TrackNode => ({
        key: s.stage,
        icon: ICON[s.stage],
        label: ts(`name.${s.stage}`),
        detail: s.done ? (s.completedAt ? ts('doneOn', { date: longDate(s.completedAt) }) : null) : tc('stageNotDone'),
        state: s.done ? 'done' : s.stage === next ? 'next' : 'later',
      })),
    {
      key: 'delivery',
      icon: House,
      label: t(inWork ? 'delivery' : 'doneOnDelivery'),
      detail: when,
      // livrata, dar neconfirmata: mutarea e a clientului
      state: inWork ? (next ? 'later' : 'next') : status === 'DELIVERED_BY_COMPANY' ? 'next' : 'done',
      late: overdue,
    },
  ];

  return (
    <Card as="section" aria-labelledby={titleId} className={cn('relative sm:p-7', showsHome && 'lg:pr-[204px] xl:pr-[272px]')}>
      <div className="lg:flex lg:items-baseline lg:justify-between lg:gap-8">
        <h2 id={titleId} className="heading-section">
          {inWork ? tc('stagesTitle') : t('title')}
        </h2>
        {inWork && <p className="mt-1 text-sm text-muted-foreground lg:mt-0">{tc('stagesIntro')}</p>}
      </div>
      <ol className="mt-5 lg:mt-7 lg:flex">
        {nodes.map((node, i) => {
          const following = nodes[i + 1];
          const Icon = node.state === 'done' ? Check : node.icon;
          return (
            <li
              key={node.key}
              aria-current={node.state === 'next' ? 'step' : undefined}
              className="relative flex gap-4 pb-5 last:pb-0 lg:flex-1 lg:flex-col lg:gap-3 lg:pb-0 lg:pr-3 lg:last:flex-none lg:last:basis-[132px] lg:last:pr-0"
            >
              {(following || showsHome) && (
                <span
                  aria-hidden
                  className={cn(
                    'absolute bottom-0 left-[19px] top-10 w-0.5 lg:bottom-auto lg:left-10 lg:right-0 lg:top-[19px] lg:h-0.5 lg:w-auto',
                    // de la ultima oprire linia merge pana la poza camerei, doar pe ecran lat (pe telefon poza e sub ea)
                    !following && 'hidden lg:-right-7 lg:block',
                    node.state !== 'done' || !following || following.state === 'later'
                      ? 'bg-border-2'
                      : following.state === 'done'
                        ? 'bg-sage'
                        : 'bg-gradient-to-b from-sage to-walnut lg:bg-gradient-to-r',
                  )}
                />
              )}
              <span aria-hidden className={cn('relative grid size-10 shrink-0 place-items-center rounded-full [&_svg]:size-[18px]', CIRCLE[node.state])}>
                <Icon strokeWidth={node.state === 'done' ? 2.5 : 1.75} />
              </span>
              <span className="min-w-0 pt-0.5 lg:pt-0">
                <span
                  className={cn(
                    'block text-base leading-snug',
                    node.state === 'done' ? 'font-medium' : node.state === 'next' ? 'font-semibold' : 'text-ink-2',
                  )}
                >
                  {node.label}
                </span>
                {node.detail && (
                  <span className={cn('mt-0.5 block text-pretty text-ui', node.late ? 'text-crimson' : 'text-muted-foreground')}>{node.detail}</span>
                )}
              </span>
            </li>
          );
        })}
      </ol>
      {showsHome && (
        <div className="relative ml-14 mt-4 h-32 overflow-hidden rounded-lg lg:absolute lg:inset-y-0 lg:right-0 lg:m-0 lg:h-auto lg:w-[176px] lg:rounded-l-none lg:rounded-r-xl xl:w-[244px]">
          <RequestCover roomTypes={roomTypes} size="card" ratio="fill" sizes="(min-width: 1024px) 420px, 80vw" className="rounded-none" />
        </div>
      )}
    </Card>
  );
}
