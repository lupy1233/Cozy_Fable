'use client';

import { useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { useRouter } from '@/i18n/routing';
import { ApiError } from '@/lib/api';
import { DRAFT_TOKEN_KEY, hasUnpublishedLocalDraft } from '@/lib/session-cleanup';
import { markDraftContinue } from '@/components/configurator/draft-continue';
import { useContinueDraft } from '@/hooks/use-requests';
import { useConfiguratorStore } from '@/stores/configurator-store';
import { ActionConfirmDialog } from '../_components/action-confirm-dialog';

/** codul erorii de la server, in cuvinte */
export function useRequestErrorText() {
  const t = useTranslations('Requests');
  return (e: unknown): string | null => {
    if (!e) return null;
    const code = e instanceof ApiError ? e.code : 'INTERNAL_ERROR';
    return t.has(`apiErrors.${code}`) ? t(`apiErrors.${code}`) : t('apiErrors.INTERNAL_ERROR');
  };
}

// „Continuă” o ciorna din cont (d5): serverul da un token nou, iar formularul se deschide pe ciorna aleasa, de pe orice
// dispozitiv. Folosit de fila „Ciorne” si de „acasă”. `dialog` se pune langa butoane, in afara cardului.
export function useDraftContinue(): { ask: (id: string) => void; pending: boolean; error: string | null; dialog: ReactNode } {
  const t = useTranslations('Requests');
  const tc = useTranslations('Configurator');
  const errText = useRequestErrorText();
  const router = useRouter();
  const cont = useContinueDraft();

  // revizie m4: o cerere inceputa in acest browser (poate cu schimbari netrimise) nu se
  // inlocuieste fara intrebare; intrebarea se pune aici, o singura data (formularul nu mai
  // intreaba "Continui sau incepi din nou?" cand vine din "Continua")
  const [toContinue, setToContinue] = useState<string | null>(null);
  const continueDraft = (id: string) =>
    cont.mutate(id, {
      onSuccess: ({ draftToken }) => {
        setToContinue(null);
        // formularul reia ciorna din token: starea locala se goleste ca sa se incarce ciorna aleasa
        try {
          localStorage.setItem(DRAFT_TOKEN_KEY, draftToken);
        } catch {
          // fara localStorage formularul porneste o ciorna noua; ciorna ramane in lista
        }
        markDraftContinue();
        useConfiguratorStore.getState().reset();
        router.push('/requests/new');
      },
    });
  const ask = (id: string) => {
    if (hasUnpublishedLocalDraft()) {
      cont.reset();
      setToContinue(id);
      return;
    }
    continueDraft(id);
  };

  return {
    ask,
    pending: cont.isPending,
    // cu dialogul deschis, eroarea se citeste in el
    error: toContinue === null ? errText(cont.error) : null,
    dialog: (
      <ActionConfirmDialog
        tone="primary"
        open={toContinue !== null}
        onOpenChange={(o) => {
          if (!o) setToContinue(null);
        }}
        title={tc('resume.title')}
        confirmLabel={t('drafts.continueConfirm')}
        cancelLabel={t('deleteDialog.cancel')}
        pendingLabel={t('drafts.continuePending')}
        pending={cont.isPending}
        error={errText(cont.error)}
        onConfirm={() => {
          if (toContinue) continueDraft(toContinue);
        }}
      >
        <p>{t('drafts.replaceLocalBody')}</p>
      </ActionConfirmDialog>
    ),
  };
}
