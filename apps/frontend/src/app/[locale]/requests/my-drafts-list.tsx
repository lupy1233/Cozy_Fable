'use client';

import type { RequestDraftListItemDto } from '@marketplace/shared';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useRelativeTime } from '@/lib/relative-time';
import { useDeleteRequest } from '@/hooks/use-requests';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { toast } from '@/components/ui/toaster';
import { ActionConfirmDialog } from '../_components/action-confirm-dialog';
import { TileFrame, TileMeta, tileGrid } from '../_components/request-tile';
import { useDraftContinue, useRequestErrorText } from './use-draft-continue';

// d5 (PO d5-1): fila "Ciorne" din "Cererile mele" — doar ciornele legate de cont, cu
// "Continua" (de pe orice dispozitiv: serverul da un token nou, formularul se deschide pe
// ciorna asta) si "Sterge" (definitiv, cu confirmare).
export function MyDraftsList({ drafts }: { drafts: RequestDraftListItemDto[] }) {
  const t = useTranslations('Requests');
  const tc = useTranslations('Configurator');
  const relTime = useRelativeTime();
  const cont = useDraftContinue();
  const del = useDeleteRequest();
  const errText = useRequestErrorText();
  const [toDelete, setToDelete] = useState<string | null>(null);
  // revizie m9: numele accesibil al butoanelor spune la ce ciorna se refera
  const describe = (d: RequestDraftListItemDto) => {
    const rooms = d.roomTypes.map((rt) => tc(`rooms.type.${rt}`)).join(', ');
    return [d.title, rooms, t('drafts.savedAgo', { time: relTime(d.updatedAt) })].filter(Boolean).join(' · ');
  };

  if (drafts.length === 0) {
    return <EmptyState variant="dashed" size="sm" title={t('drafts.empty')} />;
  }

  return (
    <>
      {cont.error && (
        <p role="alert" className="text-sm text-crimson">
          {cont.error}
        </p>
      )}
      <div className={tileGrid}>
        {drafts.map((d, i) => (
          <TileFrame
            key={d.id}
            roomTypes={d.roomTypes}
            title={d.title || t('drafts.untitled')}
            titleAs="h2"
            wide={drafts.length === 1}
            action={
              <>
                <Button
                  type="button"
                  variant={i === 0 ? 'walnut' : 'outline'}
                  size="lg"
                  className="flex-1 sm:flex-none"
                  disabled={cont.pending}
                  aria-label={t('drafts.continueLabel', { draft: describe(d) })}
                  onClick={() => cont.ask(d.id)}
                >
                  {t('drafts.continue')}
                </Button>
                <button
                  type="button"
                  aria-label={t('drafts.deleteLabel', { draft: describe(d) })}
                  onClick={() => {
                    del.reset();
                    setToDelete(d.id);
                  }}
                  className="inline-flex min-h-11 items-center px-3 text-sm font-medium text-crimson hover:underline"
                >
                  {t('drafts.delete')}
                </button>
              </>
            }
          >
            <TileMeta roomTypes={d.roomTypes} city={d.city} when={t('drafts.savedAgo', { time: relTime(d.updatedAt) })} />
          </TileFrame>
        ))}
      </div>
      <ActionConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => {
          if (!o) setToDelete(null);
        }}
        title={t('drafts.deleteTitle')}
        tone="danger"
        confirmLabel={t('deleteDialog.confirm')}
        cancelLabel={t('deleteDialog.cancel')}
        pendingLabel={t('deleteDialog.pending')}
        pending={del.isPending}
        error={errText(del.error)}
        onConfirm={() => {
          if (!toDelete) return;
          del.mutate(toDelete, {
            onSuccess: () => {
              setToDelete(null);
              toast.success(t('drafts.deleted'));
            },
          });
        }}
      >
        <p>{t('drafts.deleteBody')}</p>
      </ActionConfirmDialog>
      {cont.dialog}
    </>
  );
}
