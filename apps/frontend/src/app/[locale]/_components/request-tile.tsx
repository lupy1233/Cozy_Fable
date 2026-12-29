'use client';

import type { RoomType } from '@marketplace/shared';
import { MessageCircle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Fragment, useId, type ReactNode } from 'react';
import { pictureSlot } from '@/components/media/picture-slot';
import { Button } from '@/components/ui/button';
import { Link } from '@/i18n/routing';
import { useRelativeTime } from '@/lib/relative-time';
import { cn } from '@/lib/utils';
import { RequestCover } from './request-cover';
import { StandingPill, useStandingWords, type StandingItem } from './request-standing';

// RequestTile — o cerere, la fel pe „acasă” si in „Cererile mele”. Telefon: un rand cu poza de 96px in stanga, ca sa incapa
// trei cereri pe un ecran; de la 640px: card cu poza mare deasupra. Acelasi HTML in ambele (o singura legatura, un singur titlu).
// Titlul se intinde peste tot cardul si duce la cerere; butonul sta deasupra lui si duce la pasul urmator.

/** randurile / cardurile unei liste de cereri sau de ciorne */
export const tileGrid = 'grid gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3 lg:gap-5';

export interface TileFrameProps {
  roomTypes: readonly RoomType[];
  title: ReactNode;
  titleAs?: 'h2' | 'h3';
  /** fara adresa (ciorna) cardul nu e o legatura; ramane doar butonul */
  href?: string;
  /** singura din lista: de la 640px ocupa tot randul, cu poza langa text, ca pagina sa nu para goala */
  wide?: boolean;
  pill?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
}

export function TileFrame({ roomTypes, title, titleAs: Title = 'h3', href, wide = false, pill, children, action }: TileFrameProps) {
  const titleId = useId();
  return (
    <article
      aria-labelledby={titleId}
      className={cn(
        'relative grid min-w-0 grid-cols-[96px_minmax(0,1fr)] items-center gap-x-3.5 gap-y-3 rounded-xl bg-surface p-3 shadow',
        'sm:gap-0 sm:overflow-hidden sm:p-0',
        wide
          ? // randurile libere de sus si de jos tin textul si butonul la mijlocul pozei
            'sm:col-span-full sm:grid-cols-[46%_minmax(0,1fr)] sm:grid-rows-[1fr_auto_auto_1fr]'
          : 'sm:flex sm:flex-col sm:items-stretch',
        href && 'lift-card',
      )}
    >
      <div
        className={cn(
          pictureSlot,
          'aspect-square self-start rounded-lg sm:rounded-none max-sm:[&_[data-cover-others]]:hidden',
          wide ? 'sm:row-span-full sm:aspect-auto sm:min-h-[240px] sm:self-stretch lg:min-h-[280px]' : 'sm:aspect-[3/2] sm:self-auto',
        )}
      >
        <RequestCover
          roomTypes={roomTypes}
          size="card"
          ratio="fill"
          sizes={`(max-width: 639px) 96px, (max-width: 1023px) 50vw, ${wide ? '508px' : '354px'}`}
        />
      </div>
      <div className={cn('min-w-0', wide ? 'sm:col-start-2 sm:row-start-2 sm:px-6 lg:px-9' : 'sm:flex-1 sm:p-4')}>
        {pill && <div className="mb-1.5 flex sm:mb-2.5">{pill}</div>}
        <Title
          id={titleId}
          className={cn(
            'line-clamp-2 text-balance break-words text-lead font-semibold sm:font-serif sm:text-xl sm:font-normal sm:leading-tight sm:tracking-[0.005em]',
            wide && 'lg:text-2xl',
          )}
        >
          {href ? (
            <Link
              href={href}
              className="outline-none after:absolute after:inset-0 after:z-[1] after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring"
            >
              {title}
            </Link>
          ) : (
            title
          )}
        </Title>
        {children}
      </div>
      {action && (
        <div
          className={cn(
            'relative z-[2] col-span-2 flex flex-wrap gap-2.5',
            wide ? 'sm:col-span-1 sm:col-start-2 sm:row-start-3 sm:px-6 sm:pt-4 lg:px-9' : 'sm:px-4 sm:pb-4',
          )}
        >
          {action}
        </div>
      )}
    </article>
  );
}

/** „Bucătărie, Baie +2, Cluj-Napoca, acum 6 zile”; fiecare camera in elementul ei */
export function TileMeta({ before, roomTypes, city, when }: { before?: string | null; roomTypes: readonly RoomType[]; city?: string; when?: string }) {
  const tc = useTranslations('Configurator.rooms.type');
  const rooms = [...new Set(roomTypes)];
  const shown = rooms.slice(0, 2);
  const more = rooms.length - shown.length;
  const parts: ReactNode[] = [
    before && <span key="before">{before}</span>,
    ...shown.map((r) => <span key={r}>{tc(r)}</span>),
    more > 0 && <span key="more">+{more}</span>,
    city && <span key="city">{city}</span>,
    when && <span key="when">{when}</span>,
  ].filter(Boolean);
  if (parts.length === 0) return null;
  return (
    <p className="mt-1 text-xs text-muted-foreground">
      {parts.map((part, i) => (
        <Fragment key={i}>
          {i > 0 && ', '}
          {part}
        </Fragment>
      ))}
    </p>
  );
}

export function RequestTile({
  item: { request: r, standing },
  titleAs,
  wide,
  meta = false,
  main = false,
  unread = 0,
}: {
  item: StandingItem;
  titleAs?: 'h2' | 'h3';
  wide?: boolean;
  /** camerele, orasul si vechimea (lista); pe „acasă” ajunge propozitia */
  meta?: boolean;
  /** butonul principal al ecranului: prima cerere care il asteapta pe client */
  main?: boolean;
  unread?: number;
}) {
  const t = useTranslations('Requests');
  const tq = useTranslations('Quotes');
  const words = useStandingWords();
  const relTime = useRelativeTime();
  const deadline = words.deadline(standing);
  return (
    <TileFrame
      roomTypes={r.roomTypes}
      title={r.title || t('untitled')}
      titleAs={titleAs}
      href={`/requests/${r.id}`}
      wide={wide}
      pill={<StandingPill standing={standing} />}
      action={
        standing.group === 'todo' && (
          <Button asChild variant={main ? 'walnut' : 'outline'} size="lg" className="w-full sm:w-auto">
            <Link href={standing.cta.href}>{words.cta(standing)}</Link>
          </Button>
        )
      }
    >
      <p className="mt-0.5 text-pretty text-ui text-muted-foreground sm:mt-1.5 sm:text-sm">{words.line(standing)}</p>
      {deadline && <p className="text-ui text-muted-foreground first-letter:uppercase sm:text-sm">{deadline}</p>}
      {unread > 0 && (
        <p className="mt-1.5 flex items-center gap-1.5 text-ui font-medium text-walnut-deep">
          <MessageCircle aria-hidden className="size-3.5 shrink-0" />
          <span className="first-letter:uppercase">{tq('unreadMessages', { n: unread })}</span>
        </p>
      )}
      {meta && (
        <TileMeta
          before={r.directCompanyName ? t('direct.listTag', { company: r.directCompanyName }) : null}
          roomTypes={r.roomTypes}
          city={r.city}
          when={r.publishedAt ? relTime(r.publishedAt) : undefined}
        />
      )}
    </TileFrame>
  );
}
