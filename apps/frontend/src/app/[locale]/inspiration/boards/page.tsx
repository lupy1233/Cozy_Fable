'use client';

import type { InspirationBoardDto } from '@marketplace/shared';
import { Bookmark, Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useState } from 'react';
import { PhotoCollage } from '@/components/media/photo-collage';
import { PictureCard } from '@/components/media/picture-card';
import { PictureHeader } from '@/components/media/picture-header';
import { PictureChip, RoomCover } from '@/components/media/room-cover';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { LoadError, QueryState } from '@/components/ui/query-state';
import { LoadingRegion, Skeleton } from '@/components/ui/skeleton';
import { useSessionRole } from '@/hooks/use-auth';
import { useBoards } from '@/hooks/use-inspiration-boards';
import { Link } from '@/i18n/routing';
import { isUnauthorizedError } from '@/lib/api';
import { PublicShell } from '../../_components/public-shell';
import { NewBoardForm } from './_components/new-board-form';
import { useAccountPage } from './_components/use-account-page';

// "Colectiile mele" (item 8): colectiile intai, cu colajul pozelor din ele. Crearea sta pe butonul din antet; fara nicio
// colectie, formularul e chiar in pagina, sub o poza.

const loadSheet = () => import('./_components/new-board-sheet').then((m) => m.NewBoardSheet);
const NewBoardSheet = dynamic(loadSheet, { ssr: false });

const GRID = 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-5';

export default function BoardsPage() {
  const t = useTranslations('Inspiration');
  const account = useAccountPage();
  const { role } = useSessionRole();
  const boards = useBoards();
  const [creating, setCreating] = useState(false);
  const list = boards.data ?? [];

  return (
    <PublicShell>
      <div className="flex flex-col gap-6 sm:gap-8">
        <PageHeader
          back={{ href: '/inspiration', label: t('title') }}
          title={t('myBoards')}
          // firmele si adminul isi pot face colectii, dar nu trimit cereri
          subtitle={t(role === 'CLIENT' ? 'boardsSubtitle' : 'boardsSubtitleShort')}
          actions={
            list.length > 0 && (
              <Button type="button" variant="outline" size="lg" onPointerDown={() => void loadSheet()} onClick={() => setCreating(true)}>
                <Plus aria-hidden />
                {t('createBoard')}
              </Button>
            )
          }
        />

        {account.failed ? (
          <LoadError onRetry={account.retry} className="mx-auto w-full max-w-xl" />
        ) : (
          <QueryState
            // 401: pagina pleaca la login; pana atunci ramane scheletul
            pending={boards.isPending || isUnauthorizedError(boards.error)}
            error={!boards.data}
            onRetry={() => void boards.refetch()}
            skeleton={
              <LoadingRegion className={GRID}>
                {[0, 1, 2].map((i) => (
                  <div key={i}>
                    <Skeleton className="aspect-[4/3] rounded-xl" />
                    <Skeleton className="mt-4 h-4 w-1/2" />
                    <Skeleton className="mt-2 h-3.5 w-1/4" />
                  </div>
                ))}
              </LoadingRegion>
            }
            errorFallback={<LoadError title={t('boardsLoadError')} onRetry={() => void boards.refetch()} className="mx-auto w-full max-w-xl" />}
          >
            {list.length === 0 ? (
              <FirstBoard />
            ) : (
              <ul className={GRID}>
                {list.map((b) => (
                  <BoardCard key={b.id} board={b} />
                ))}
              </ul>
            )}
          </QueryState>
        )}
      </div>
      {creating && <NewBoardSheet onClose={() => setCreating(false)} />}
    </PublicShell>
  );
}

function BoardCard({ board }: { board: InspirationBoardDto }) {
  const t = useTranslations('Inspiration');
  return (
    <PictureCard
      as="li"
      titleAs="h2"
      href={`/inspiration/boards/${board.id}`}
      title={board.name}
      line={t('pinCount', { n: board.itemsCount })}
      picture={
        <PhotoCollage
          photos={board.coverUrls.map((url) => ({ url, title: '' }))}
          fallback={
            <span className="picture-ground flex flex-col items-center justify-center gap-3 px-8 text-center text-sm text-ink-2">
              <span aria-hidden className="grid size-12 place-items-center rounded-full bg-surface text-walnut shadow-sheet">
                <Bookmark className="size-5" />
              </span>
              {/* fara poze: goala, sau pozele nu se mai pot incarca */}
              {board.itemsCount === 0 && t('emptyBoardCover')}
            </span>
          }
        />
      }
    />
  );
}

function FirstBoard() {
  const t = useTranslations('Inspiration');
  const tx = useTranslations('Requests.cover');
  const titleId = 'first-board';
  return (
    <PictureHeader
      variant="card"
      titleAs="h2"
      title={<span id={titleId}>{t('noBoardsTitle')}</span>}
      subtitle={t('noBoardsHint')}
      pictureClassName="h-[140px] sm:h-[160px]"
      picture={
        // trei camere, ca trei poze prinse la un loc
        <RoomCover roomTypes={['LIVING', 'BEDROOM', 'DRESSING']} size="hero" ratio="fill" priority sizes="(min-width: 1024px) 640px, 100vw">
          <PictureChip>{tx('example')}</PictureChip>
        </RoomCover>
      }
    >
      <NewBoardForm labelledBy={titleId}>
        <Link href="/inspiration" className="quiet-link justify-center text-sm">
          {t('exploreGallery')}
        </Link>
      </NewBoardForm>
    </PictureHeader>
  );
}
