'use client';

import type { RoomType } from '@marketplace/shared';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Link } from '@/i18n/routing';
import { markDraftContinue } from '@/components/configurator/draft-continue';
import { hasUnpublishedLocalDraft } from '@/lib/session-cleanup';
import { CONFIGURATOR_STORAGE_KEY } from '@/stores/configurator-keys';
import { DraftCard } from './draft-card';

// camerele din ciorna acestui browser, pentru poza ei (memoria formularului nu se incarca pentru atat)
function localRooms(): RoomType[] {
  try {
    const saved = JSON.parse(localStorage.getItem(CONFIGURATOR_STORAGE_KEY) ?? 'null') as {
      state?: { roomInstances?: { roomType?: RoomType }[] };
    } | null;
    const rooms = saved?.state?.roomInstances;
    return Array.isArray(rooms) ? rooms.flatMap((r) => (typeof r?.roomType === 'string' ? [r.roomType] : [])) : [];
  } catch {
    return [];
  }
}

/** Ciorna nepublicata din acest browser; null = nu e niciuna. „Acasă” se deseneaza doar in browser, deci se citeste direct. */
export function useLocalDraft(): { rooms: RoomType[] } | null {
  return useState(() => (hasUnpublishedLocalDraft() ? { rooms: localRooms() } : null))[0];
}

// b4: „Ai o cerere începută — Continuă”, cand browserul are o ciorna nepublicata.
// Depinde DOAR de rezultatul hasUnpublishedLocalDraft. Ciornele din cont: saved-draft-card.tsx.
export function UnpublishedDraftCard({ main = false }: { main?: boolean }) {
  const t = useTranslations('Dashboard.client.draftCard');
  const draft = useLocalDraft();
  if (!draft) return null;
  return (
    <DraftCard
      main={main}
      rooms={draft.rooms}
      title={t('title')}
      body={t('body')}
      action={
        <Button asChild variant={main ? 'walnut' : 'outline'} size={main ? 'xl' : 'lg'} className="w-full sm:w-auto">
          {/* omul a spus deja ca merge mai departe: formularul nu il mai intreaba o data (in alta fila, da: semnul e al filei acesteia) */}
          <Link href="/requests/new" onClick={(e) => { if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) markDraftContinue(); }}>
            {t('continue')}
          </Link>
        </Button>
      }
    />
  );
}
