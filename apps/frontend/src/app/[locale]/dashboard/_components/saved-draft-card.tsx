'use client';

import type { RequestDraftListItemDto } from '@marketplace/shared';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Link } from '@/i18n/routing';
import { useRelativeTime } from '@/lib/relative-time';
import { useDraftContinue } from '../../requests/use-draft-continue';
import { DraftCard } from './draft-card';

// Cea mai noua ciorna salvata in cont (de pe orice dispozitiv), pe „acasă”. Se incarca abia cand exista una:
// „Continuă” are nevoie de memoria formularului, care trage dupa ea pachetul comun.
export function SavedDraftCard({ draft, count, main = false }: { draft: RequestDraftListItemDto; count: number; main?: boolean }) {
  const t = useTranslations('Requests');
  const th = useTranslations('Dashboard.home');
  const relative = useRelativeTime();
  const { ask, pending, error, dialog } = useDraftContinue();
  return (
    <>
      <DraftCard
        main={main}
        rooms={draft.roomTypes}
        title={draft.title || t('drafts.untitled')}
        body={
          <>
            {t('next.line.DRAFT')} <span className="inline-block first-letter:uppercase">{t('drafts.savedAgo', { time: relative(draft.updatedAt) })}.</span>
            {error && (
              <span role="alert" className="mt-1 block text-crimson">
                {error}
              </span>
            )}
          </>
        }
        action={
          <>
            <Button
              type="button"
              variant={main ? 'walnut' : 'outline'}
              size={main ? 'xl' : 'lg'}
              className="w-full sm:w-auto"
              disabled={pending}
              onClick={() => ask(draft.id)}
            >
              {t('drafts.continue')}
            </Button>
            {main && count > 1 && (
              <Link href="/requests?tab=drafts" className="quiet-link text-sm">
                {th('allDrafts', { count })}
              </Link>
            )}
          </>
        }
      />
      {dialog}
    </>
  );
}
