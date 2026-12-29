'use client';

import { Check, Clock, Minus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactNode, RefObject } from 'react';
import { PictureHeader } from '@/components/media/picture-header';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { StatusPill } from '@/components/ui/status-pill';
import { Link } from '@/i18n/routing';
import type { Situation, SituationAction } from './request-situation';

// Capul paginii cererii: mobila (poza), unde a ajuns cererea intr-o propozitie si un singur buton.
// Pe telefon butonul se termina deasupra marginii de jos a ecranului (Safari, 393x659), oricare ar fi starea.

const LABEL: Record<SituationAction, string> = {
  compareOffers: 'Requests.next.cta.compare',
  viewOffer: 'Requests.next.cta.viewOffer',
  viewOffers: 'Requests.next.cta.viewOffers',
  answer: 'Requests.next.cta.answer',
  conversations: 'Requests.cardOpenConversations',
  furniture3d: 'Fulfillment.clientSummary.open3d',
  order: 'Fulfillment.clientSummary.open',
  confirmDelivery: 'Requests.next.cta.confirmDelivery',
  review: 'Fulfillment.clientSummary.review',
  sendToAll: 'Requests.direct.release',
  repostWithChanges: 'Requests.repostWithChanges',
  repost: 'Requests.repost',
  newRequest: 'Requests.repostStartNew',
};

export interface RequestHeroProps {
  id: string;
  title: string;
  /** „Cluj-Napoca, publicată pe 22 decembrie” */
  meta: string;
  picture: ReactNode;
  situation: Situation;
  /** lipsesc inca date de care depinde propozitia: loc pastrat, nu un text care se schimba sub ochii omului */
  pending?: boolean;
  /** cererea tocmai a fost republicata */
  success?: string | null;
  error?: string | null;
  busy?: boolean;
  onRepost: () => void;
  onOpen3d: () => void;
  onSendToAll: () => void;
  /** propozitia despre cerere: primeste focusul cand butonul apasat dispare odata cu vechea stare */
  statusRef?: RefObject<HTMLDivElement | null>;
}

export function RequestHero({ id, title, meta, picture, situation: s, pending = false, success, error, busy = false, onRepost, onOpen3d, onSendToAll, statusRef }: RequestHeroProps) {
  const t = useTranslations();
  const onClick: Partial<Record<SituationAction, () => void>> = { repost: onRepost, furniture3d: onOpen3d, sendToAll: onSendToAll };

  const action = (kind: SituationAction, main: boolean) => {
    const label = t(LABEL[kind]);
    const look = main
      ? { variant: 'walnut' as const, size: 'xl' as const, className: 'w-full sm:w-auto' }
      : { variant: 'outline' as const, size: 'lg' as const, className: 'h-12 w-full sm:w-auto' };
    if (onClick[kind]) {
      return (
        <Button key={kind} type="button" {...look} disabled={busy} onClick={onClick[kind]}>
          {label}
        </Button>
      );
    }
    const href = kind === 'repostWithChanges' ? `/requests/${id}/edit` : kind === 'newRequest' ? '/requests/new' : `/requests/${id}/offers`;
    // langa butonul principal, al doilea drum e o legatura; singur pe ecran, e buton
    return !main && s.primary ? (
      <Link key={kind} href={href} className="quiet-link text-sm">
        {label}
      </Link>
    ) : (
      <Button key={kind} asChild {...look}>
        <Link href={href}>{label}</Link>
      </Button>
    );
  };

  return (
    <PictureHeader
      variant="over"
      wide="card"
      // „Cererile mele” sta deja in antet, la doi centimetri mai sus
      back={{ href: '/requests', label: t('Requests.backToRequests') }}
      picture={picture}
      // un titlu lung ia randuri multe: poza cedeaza din inaltime, nu butonul
      pictureClassName={title.length > 60 ? 'h-[168px]' : undefined}
      className="z-[1]"
      pill={
        pending ? (
          <Skeleton className="h-6 w-32 rounded-full" />
        ) : (
          <StatusPill
            tone={s.tone}
            icon={s.mark === 'clock' ? <Clock aria-hidden /> : s.mark === 'stopped' ? <Minus aria-hidden strokeWidth={2.5} /> : undefined}
          >
            {s.label}
          </StatusPill>
        )
      }
      title={title}
      subtitle={
        <>
          {meta && <p className="text-ui sm:text-sm">{meta}</p>}
          <div ref={statusRef} tabIndex={-1} role="status" aria-busy={pending || undefined} className="mt-4 flex scroll-mt-24 flex-col gap-1.5 text-ink-2 outline-none">
            {success && (
              <p className="flex items-center gap-1.5 text-sm font-medium text-sage-ink">
                <Check aria-hidden strokeWidth={2.5} className="size-4 shrink-0" />
                {success}
              </p>
            )}
            {pending ? (
              <>
                <Skeleton className="h-5 w-3/5" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-4/5" />
              </>
            ) : (
              <>
                <p className="text-base font-semibold leading-snug text-foreground lg:text-lg lg:leading-snug">{s.title}</p>
                {s.quote && (
                  <blockquote className="mt-0.5 line-clamp-4 whitespace-pre-line rounded-lg bg-surface-2 px-3.5 py-2.5 text-sm leading-relaxed text-foreground shadow-well">
                    <q>{s.quote}</q>
                  </blockquote>
                )}
                {s.body && <p className="text-pretty text-sm leading-relaxed">{s.body}</p>}
                {s.note && <p className="text-pretty text-sm font-medium leading-relaxed">{s.note}</p>}
              </>
            )}
          </div>
          {error && (
            <p role="alert" className="mt-2 text-sm text-crimson">
              {error}
            </p>
          )}
        </>
      }
      actions={
        pending ? (
          <Skeleton className="h-12 w-full sm:w-56" />
        ) : s.primary || s.quiet ? (
          <>
            {s.primary && action(s.primary, true)}
            {s.quiet && action(s.quiet, false)}
          </>
        ) : undefined
      }
    />
  );
}
