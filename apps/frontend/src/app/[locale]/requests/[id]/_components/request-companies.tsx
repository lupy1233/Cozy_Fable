'use client';

import type { RequestVisibilityContactHolderDto } from '@marketplace/shared';
import { Check, Hourglass } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId } from 'react';
import { Avatar } from '@/components/ui/avatar';
import { Card } from '@/components/ui/card';
import { Link } from '@/i18n/routing';
import { cn } from '@/lib/utils';

// Cine lucreaza la cerere cat clientul inca alege. Ordinea e cea a preluarii (Termeni), fara clasament si fara preturi:
// TVA-ul, camerele lipsa si termenele se compara cinstit doar pe pagina ofertelor.
export function RequestCompanies({
  id,
  holders,
  unread = {},
  stillOpen,
}: {
  id: string;
  holders: readonly RequestVisibilityContactHolderDto[];
  /** mesaje necitite pe claimSlotId */
  unread?: Record<string, number>;
  /** alte firme mai pot prelua cererea */
  stillOpen: boolean;
}) {
  const t = useTranslations('Requests.yourCompanies');
  const titleId = useId();
  if (holders.length === 0) return null;
  const rows = [...holders].sort((a, b) => a.claimedAt.localeCompare(b.claimedAt));
  const together = rows.length > 1;
  return (
    <Card as="section" padding="none" aria-labelledby={titleId} className="px-5 py-5 sm:px-6">
      <h2 id={titleId} className="heading-section">
        {t('title')}
      </h2>
      {/* pe ecran lat firmele stau una langa alta, ca egale */}
      <ul className={cn('mt-2', together && 'sm:mt-4 sm:grid sm:gap-6', together && (rows.length === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'))}>
        {rows.map((h) => {
          const sent = h.claimStatus === 'OFFER_SENT';
          const news = unread[h.claimSlotId] ?? 0;
          return (
            <li
              key={h.claimSlotId}
              className={cn(
                'flex min-h-[68px] items-center gap-3 border-t border-border py-2.5 first:border-t-0',
                together && 'sm:min-h-0 sm:flex-wrap sm:content-start sm:items-start sm:border-t-0 sm:py-0',
              )}
            >
              <Avatar name={h.companyName} size={40} />
              <span className="min-w-0 flex-1">
                <span className="block break-words font-medium leading-snug">{h.companyName}</span>
                <span className="mt-0.5 flex items-center gap-1.5 text-ui text-muted-foreground">
                  {sent ? (
                    <Check aria-hidden strokeWidth={2.5} className="size-3.5 shrink-0 text-sage" />
                  ) : (
                    <Hourglass aria-hidden className="size-3.5 shrink-0 text-brass" />
                  )}
                  {t(sent ? 'offerSent' : 'preparing')}
                </span>
              </span>
              {news > 0 && (
                <Link href={`/requests/${id}/offers`} className={cn('quiet-link shrink-0 text-sm', together && 'sm:-mb-2 sm:-mt-3 sm:ml-[52px]')}>
                  <span aria-hidden className="size-2 rounded-full bg-walnut" />
                  {t('unread', { n: news })}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
      {stillOpen && <p className={cn('border-t border-border pt-3 text-ui text-muted-foreground', together && 'sm:mt-4')}>{t('open')}</p>}
    </Card>
  );
}
