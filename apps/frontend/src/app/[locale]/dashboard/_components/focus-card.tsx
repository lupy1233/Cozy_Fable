'use client';

import type { ChatThreadDto, RequestStatus } from '@marketplace/shared';
import { ChevronRight, Clock, MessageCircle, MessageCircleQuestion, type LucideIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { PictureHeader } from '@/components/media/picture-header';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useClientFulfillment, useReview } from '@/hooks/use-fulfillment';
import { Link } from '@/i18n/routing';
import { cn } from '@/lib/utils';
import { orderNow } from '../../_components/order-now';
import { RequestCover } from '../../_components/request-cover';
import { RequestJourney, useDayMonth } from '../../_components/request-journey';
import { StandingPill, useStandingWords, type StandingItem } from '../../_components/request-standing';

// Cardul mare de pe „acasă”: o singura cerere, cu poza ei, o propozitie adevarata si un singur buton. Dedesubt, drumul ei
// si randurile „ti-au scris”. Poza are 203px pe telefon (16:9), ca butonul sa ramana pe primul ecran al unui iPhone.

// drumul s-a oprit sau e in disputa: barele nu ar mai spune nimic de folos
const NO_JOURNEY: ReadonlySet<RequestStatus> = new Set<RequestStatus>(['EXPIRED', 'CANCELLED', 'DISPUTED']);
const SOON_MS = 3 * 24 * 60 * 60 * 1000;

function RowLink({ href, icon: Icon, children }: { href: string; icon: LucideIcon; children: ReactNode }) {
  return (
    <li>
      <Link
        href={href}
        className="flex min-h-11 items-center gap-2.5 rounded-lg bg-surface-2 px-3.5 py-2 text-ui font-medium text-ink-2 transition-colors hover:bg-surface-3 hover:text-foreground"
      >
        <Icon aria-hidden className="size-4 shrink-0 text-walnut" />
        <span className="min-w-0 flex-1 break-words">{children}</span>
        <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      </Link>
    </li>
  );
}

export function FocusCard({ item: { request: r, standing }, threads }: { item: StandingItem; threads: readonly ChatThreadDto[] }) {
  const t = useTranslations('Requests');
  const tf = useTranslations('Fulfillment');
  const tq = useTranslations('Quotes');
  const words = useStandingWords();
  const dayMonth = useDayMonth();
  const requestHref = `/requests/${r.id}`;
  const offersHref = `${requestHref}/offers`;

  // comanda se cere doar pentru cererea din card, si doar cand exista una
  const inWork = r.status === 'ACCEPTED' || r.status === 'IN_EXECUTION';
  // cu un raport deschis, propozitia e despre raport, nu despre etape
  const working = inWork && standing.pill === r.status;
  const completed = r.status === 'COMPLETED';
  const order = useClientFulfillment(r.id, inWork || completed);
  const review = useReview(completed ? r.id : '');
  const settling = (working && order.isPending) || (completed && review.isPending);

  const stages = order.data?.stages ?? [];
  const ticked = stages.filter((s) => s.done);
  const askReview = completed && review.data === null;

  let line = words.line(standing);
  let detail: string | null = null;
  if (working) {
    const company = order.data?.company?.name;
    const started = ticked.length > 0 || r.status === 'IN_EXECUTION';
    if (company) line = `${tf(started ? 'clientSummary.working' : 'clientSummary.preparing', { company })}.`;
    // ce urmeaza, cu vorbele paginii comenzii: „Urmează producția”
    if (stages.length > 0) detail = `${tf(`order.now.${orderNow({ status: r.status, stages, openCase: null, overdue: false, asksReview: false })}.title`)}.`;
  } else if (askReview) {
    line = tf('clientSummary.reviewAsk');
  } else if (completed && review.data) {
    line = tf('clientSummary.reviewDone', { date: dayMonth(review.data.createdAt) });
  }

  const deadline = words.deadline(standing);
  const soon = standing.deadline && Date.parse(standing.deadline.at) - Date.now() < SOON_MS;
  const also = words.also(standing);
  const wrote = threads.filter((x) => x.requestId === r.id && x.unreadCount > 0);
  const journey = !NO_JOURNEY.has(r.status);
  // nuc doar cand clientul chiar are ceva de facut; cand asteapta, butonul e linistit
  const main = standing.group === 'todo' || askReview || r.status === 'EXPIRED';

  return (
    <PictureHeader
      variant="card"
      titleAs="h2"
      pictureClassName="h-[203px]"
      picture={
        // a doua cale spre aceeasi pagina ca titlul: pentru deget si mouse, nu si pentru tastatura
        <Link href={requestHref} tabIndex={-1} aria-hidden="true">
          <RequestCover roomTypes={r.roomTypes} size="hero" ratio="fill" priority sizes="(min-width: 1152px) 640px, (min-width: 1024px) 58vw, 100vw" className="rounded-none" />
        </Link>
      }
      pill={<StandingPill standing={standing} />}
      title={
        // marginile invizibile fac din titlu o tinta de 44px
        <Link href={requestHref} className="-my-2 block py-2 decoration-1 underline-offset-4 hover:underline">
          <span className="line-clamp-2 lg:line-clamp-3">{r.title || t('untitled')}</span>
        </Link>
      }
      subtitle={
        settling ? (
          <div className="flex flex-col gap-2 py-1">
            <Skeleton className="h-3.5 w-full" />
            <Skeleton className="h-3.5 w-3/5" />
          </div>
        ) : (
          <>
            <p className="text-ink-2">{line}</p>
            {detail && <p>{detail}</p>}
            {deadline && (
              <p className="mt-1 flex items-center gap-1.5 text-ui">
                <Clock aria-hidden className={cn('size-3.5 shrink-0', soon ? 'text-amber' : 'text-muted-foreground')} />
                <span className="first-letter:uppercase">{deadline}</span>
              </p>
            )}
          </>
        )
      }
      actions={
        settling && completed ? (
          <Skeleton className="h-12 w-full sm:w-44" />
        ) : (
          <Button asChild variant={main ? 'walnut' : 'outline'} size="xl" className="w-full sm:w-auto">
            <Link href={askReview ? offersHref : standing.cta.href}>{askReview ? tf('clientSummary.review') : words.cta(standing)}</Link>
          </Button>
        )
      }
    >
      {(journey || also || wrote.length > 0) && (
        <div className="flex flex-col gap-4 border-t border-border pt-4">
          {journey && (
            <RequestJourney
              compact
              status={r.status}
              facts={{
                publishedAt: r.publishedAt,
                acceptedAt: order.data?.acceptedAt,
                stagesDone: stages.length > 0 ? ticked.length : null,
                stagesTotal: stages.length > 0 ? stages.length : null,
                completedAt: order.data?.completedAt,
                direct: !!r.directCompanyName,
              }}
            />
          )}
          {(also || wrote.length > 0) && (
            <ul className="flex flex-col gap-2">
              {also && (
                <RowLink href={offersHref} icon={MessageCircleQuestion}>
                  {also}
                </RowLink>
              )}
              {wrote.map((x) => (
                <RowLink key={x.id} href={offersHref} icon={MessageCircle}>
                  {tq('unreadFrom', { company: x.companyName, n: x.unreadCount })}
                </RowLink>
              ))}
            </ul>
          )}
        </div>
      )}
    </PictureHeader>
  );
}
