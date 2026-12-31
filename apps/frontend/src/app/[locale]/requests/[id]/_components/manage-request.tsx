'use client';

import type { RequestStatus } from '@marketplace/shared';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { toast } from '@/components/ui/toaster';
import { useDeleteRequest } from '@/hooks/use-requests';
import { useRouter } from '@/i18n/routing';
import { errorCodeOf } from '@/lib/api';
import { cn } from '@/lib/utils';
import { ActionConfirmDialog } from '../../../_components/action-confirm-dialog';
import { requestEditability } from '../request-editability';

// Starile din care clientul mai poate sterge cererea (Î17).
const DELETABLE: ReadonlySet<RequestStatus> = new Set<RequestStatus>([
  'DRAFT',
  'IN_MARKETPLACE',
  'CLAIMED_PARTIAL',
  'CLAIMED_FULL',
  'OFFERS_RECEIVED',
  'NEGOTIATION',
  'EXPIRED',
]);

// „Administrează cererea”: editarea cat se mai poate si stergerea, alaturate la capatul paginii, departe de restul.
// Cand niciuna nu mai are rost, cardul lipseste.
export function ManageRequest({ id, status, preUsed, postUsed }: { id: string; status: RequestStatus; preUsed: number; postUsed: number }) {
  const t = useTranslations('Requests');
  // aceeasi regula ca garda paginii de editare (request-editability.ts)
  const edit = requestEditability({ status, preClaimEditsUsed: preUsed, postClaimEditsUsed: postUsed });
  // dupa primele oferte cererea nu se mai editeaza: nu mai vorbim despre asta. „Le-ai folosit pe toate” se spune doar cat era timp
  const showEdit = edit.canEdit || edit.noteKey === 'noneLeft';
  const canDelete = DELETABLE.has(status);
  if (!showEdit && !canDelete) return null;
  return (
    <Card as="section" tone="muted" padding="none" aria-labelledby="request-manage-title" className="px-5 pb-4 pt-5 sm:px-6 sm:pb-5">
      <h2 id="request-manage-title" className="heading-section">
        {t('manage.title')}
      </h2>
      <div className={cn('mt-2', showEdit && canDelete && 'sm:grid sm:grid-cols-2')}>
        {showEdit && <EditRequest id={id} {...edit} />}
        {canDelete && <DeleteRequest id={id} status={status} divided={showEdit} />}
      </div>
    </Card>
  );
}

// Editare: 3 inainte de prima preluare, 1 dupa (docs/03 §4.3). Dupa preluare avertizam: cererea se reevalueaza,
// iar firmele pot renunta la preluare dupa modificare.
function EditRequest({ id, postClaim, remaining, canEdit, noteKey }: { id: string } & ReturnType<typeof requestEditability>) {
  const t = useTranslations('Requests');
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const go = () => router.push(`/requests/${id}/edit`);
  return (
    <div className="flex flex-col gap-3 pb-4 sm:pb-0 sm:pr-8">
      <p className="text-pretty text-sm text-ink-2">{t(`edits.${noteKey}`, { remaining })}</p>
      {canEdit && (
        <Button type="button" variant="outline" size="lg" className="w-full sm:mt-auto sm:w-auto sm:self-start" onClick={() => (postClaim ? setAsking(true) : go())}>
          {t('editRequest', { remaining })}
        </Button>
      )}
      <ActionConfirmDialog
        tone="primary"
        open={asking}
        onOpenChange={setAsking}
        title={t('manage.editTitle')}
        confirmLabel={t('drafts.continue')}
        cancelLabel={t('direct.cancel')}
        pendingLabel={t('drafts.continue')}
        pending={false}
        error={null}
        onConfirm={go}
      >
        <p>{t('editPostClaimWarning')}</p>
      </ActionConfirmDialog>
    </div>
  );
}

// Î17 / e4: confirmarea spune consecintele (definitiv, ofertele se anuleaza, conversatiile se inchid si nu mai pot fi deschise, firmele isi
// primesc creditele inapoi); dupa stergere, mesajul de reusita apare pe lista de cereri (toast global).
function DeleteRequest({ id, status, divided }: { id: string; status: RequestStatus; divided: boolean }) {
  const t = useTranslations('Requests');
  const router = useRouter();
  const del = useDeleteRequest();
  const [open, setOpen] = useState(false);
  const apiErr = errorCodeOf(del.error);
  // ciorna n-a ajuns la firme: fara oferte / conversatii / credite de explicat
  const draft = status === 'DRAFT';
  return (
    <div className={cn(divided ? 'border-t border-border pt-1.5 sm:border-l sm:border-t-0 sm:pl-8 sm:pt-0' : 'sm:flex sm:items-center sm:gap-6')}>
      <button
        type="button"
        onClick={() => {
          del.reset();
          setOpen(true);
        }}
        disabled={del.isPending}
        className={cn(
          'inline-flex min-h-11 shrink-0 items-center text-sm font-medium text-crimson underline-offset-4 hover:underline disabled:opacity-50',
          divided && 'sm:-mt-3',
        )}
      >
        {t('deleteRequest')}…
      </button>
      {/* f6 / e4: ciorna, cererea expirata si cererea fara nicio firma nu au preluari active de anulat */}
      <p className="text-pretty text-sm text-muted-foreground">{draft || status === 'EXPIRED' || status === 'IN_MARKETPLACE' ? t('deleteSection.hintNoClaims') : t('deleteSection.hint')}</p>
      <ActionConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={t('deleteDialog.title')}
        tone="danger"
        confirmLabel={t('deleteDialog.confirm')}
        cancelLabel={t('deleteDialog.cancel')}
        pendingLabel={t('deleteDialog.pending')}
        pending={del.isPending}
        error={apiErr ? (t.has(`apiErrors.${apiErr}`) ? t(`apiErrors.${apiErr}`) : t('apiErrors.INTERNAL_ERROR')) : null}
        onConfirm={() =>
          del.mutate(id, {
            onSuccess: () => {
              setOpen(false);
              toast.success(t('deleteDialog.done'));
              router.replace('/requests');
            },
          })
        }
      >
        <p>{t('deleteDialog.permanent')}</p>
        {!draft && (
          <ul className="list-disc space-y-1 pl-5">
            <li>{t('deleteDialog.offers')}</li>
            <li>{t('deleteDialog.chats')}</li>
            <li>{t('deleteDialog.credits')}</li>
          </ul>
        )}
      </ActionConfirmDialog>
    </div>
  );
}
