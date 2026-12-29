'use client';

import { IMPORT_CHOOSE_FLAGS, type ImportFlagCode, type QuotingRequestSourcesDto } from '@marketplace/shared';
import { CheckCheck, Undo2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useMemo } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toaster';
import { useRequestSources, useUndoImport } from '@/hooks/use-quoting-import';
import type { CabinetPatch, DraftCabinet } from '@/lib/quoting/workspace-model';
import { useQuotingErrorText } from './error-text';

// OR-5a — semnele corpurilor venite din cerere (sursa): „din cerere”, „de verificat” / „alege”, „s-a schimbat in cerere”,
// „Am verificat” (scoate semnele) si „Anulează importul” (ultimul lot). Starea fata de cererea de azi vine de pe server
// (GET request-sources: doar stari si id-uri).

type Source = { cheie: string; lot: string; parte: string; semne?: ImportFlagCode[]; nota?: string; incredere?: 'mare' | 'medie' | 'mica' };
export const sourceOf = (c: DraftCabinet | undefined): Source | null => {
  const s = (c as { sursa?: Source } | undefined)?.sursa;
  return s && typeof s.cheie === 'string' ? s : null;
};
const isChoose = (f: ImportFlagCode) => (IMPORT_CHOOSE_FLAGS as readonly string[]).includes(f);

/** id-urile corpurilor a caror piesa s-a schimbat in cerere dupa import */
export function changedCabinetIds(sources: QuotingRequestSourcesDto | undefined): Set<string> {
  return new Set((sources?.sources ?? []).filter((s) => s.status === 'CHANGED').flatMap((s) => s.cabinetIds));
}

export function useImportState(projectId: string, linked: boolean) {
  const sources = useRequestSources(projectId, linked);
  const changed = useMemo(() => changedCabinetIds(sources.data), [sources.data]);
  return { sources: sources.data, changed };
}

/** semnele scurte de pe randul listei */
export function RowImportMarks({ cabinet, changed }: { cabinet: DraftCabinet; changed: boolean }) {
  const t = useTranslations('Quoting.import');
  const s = sourceOf(cabinet);
  if (!s) return null;
  const flags = s.semne ?? [];
  const choose = flags.some(isChoose);
  return (
    <>
      {changed ? (
        <span className="shrink-0 rounded bg-amber-soft px-1 text-micro font-semibold text-brass-ink" title={t('workspace.changedHint')} data-testid="row-import-changed">
          {t('workspace.changed')}
        </span>
      ) : flags.length > 0 ? (
        <span
          className={choose ? 'shrink-0 rounded bg-amber-soft px-1 text-micro font-semibold text-brass-ink' : 'shrink-0 rounded bg-info-soft px-1 text-micro font-semibold text-info'}
          title={flags.map((f) => t(`flags.${f}`)).join(', ')}
          data-testid="row-import-flags"
        >
          {choose ? t('choose') : t('check')} ({flags.length})
        </span>
      ) : (
        <span className="shrink-0 rounded bg-secondary px-1 text-micro text-muted-foreground" data-testid="row-import-source">
          {s.cheie.startsWith('ai:') ? t('workspace.fromAi') : t('workspace.fromRequest')}
        </span>
      )}
    </>
  );
}

/** blocul din panoul corpului: ce e de verificat, cu explicatia, si „Am verificat” */
export function PanelImportBlock({ cabinet, changed, readOnly, onPatch }: { cabinet: DraftCabinet; changed: boolean; readOnly: boolean; onPatch: (patch: CabinetPatch) => void }) {
  const t = useTranslations('Quoting.import');
  const s = sourceOf(cabinet);
  if (!s) return null;
  const flags = s.semne ?? [];
  const ai = s.cheie.startsWith('ai:');
  // OR-5: observatia AI ramane vizibila si dupa „Am verificat”
  if (!flags.length && !changed && !(ai && s.nota)) return null;
  const reviewed = () => {
    const { semne: _f, ...rest } = s;
    onPatch({ sursa: rest } as CabinetPatch);
  };
  return (
    <Alert
      tone={changed || flags.some(isChoose) ? 'amber' : 'info'}
      className="py-2"
      title={changed ? t('workspace.changed') : ai ? t('workspace.fromAi') : t('workspace.fromRequest')}
      data-testid="panel-import"
      action={
        flags.length > 0 && !readOnly ? (
          <Button type="button" size="sm" variant="outline" onClick={reviewed} title={t('workspace.reviewedHint')} data-testid="panel-import-reviewed">
            <CheckCheck className="h-4 w-4" aria-hidden />
            {t('workspace.reviewed')}
          </Button>
        ) : undefined
      }
    >
      {changed && <p>{t('workspace.changedHint')}</p>}
      {ai && s.nota && (
        <p className="text-sm" data-testid="panel-import-ai-note">
          {s.incredere === 'mica' && <strong>{t('workspace.aiUnsure')} </strong>}
          {s.nota}
        </p>
      )}
      {flags.length > 0 && (
        <ul className="mt-1 list-disc pl-4 text-sm">
          {flags.map((f) => (
            <li key={f}>
              <strong>{isChoose(f) ? t('choose') : t('check')}:</strong> {t(`flagHints.${f}`)}
            </li>
          ))}
        </ul>
      )}
    </Alert>
  );
}

/** anuntul din spatiul de lucru: ultimul import din cerere se poate anula (dupa ce editarile sunt salvate) */
export function UndoImportNotice({
  projectId,
  sources,
  unsaved,
  readOnly,
  onUndone,
  aiBatches,
}: {
  projectId: string;
  sources: QuotingRequestSourcesDto | undefined;
  unsaved: boolean;
  readOnly: boolean;
  onUndone: () => Promise<boolean>;
  /** loturile ale caror corpuri vin dintr-o citire AI (cheia sursei „ai:”) */
  aiBatches?: ReadonlySet<string>;
}) {
  const t = useTranslations('Quoting.import');
  const errorText = useQuotingErrorText();
  const undo = useUndoImport(projectId, sources?.claimSlotId ?? undefined);
  // ultimul lot care mai are corpuri in proiect (loturile vin in ordinea importului)
  const last = sources?.batches.at(-1);
  if (!last || readOnly) return null;
  const fromAi = !!aiBatches?.has(last.batchId);
  const run = async () => {
    try {
      await undo.mutateAsync(last.batchId);
      await onUndone();
      toast.success(t('workspace.undone'));
    } catch (e) {
      toast.error(errorText(e));
    }
  };
  return (
    <Alert
      tone="neutral"
      className="py-1.5"
      data-testid="undo-import-notice"
      action={
        <Button type="button" size="sm" variant="outline" disabled={unsaved || undo.isPending} onClick={() => void run()} title={unsaved ? t('workspace.undoWaitSave') : t(fromAi ? 'workspace.undoBatchHintAi' : 'workspace.undoBatchHint')} data-testid="undo-import">
          <Undo2 className="h-4 w-4" aria-hidden />
          {t('workspace.undoBatch')}
        </Button>
      }
    >
      {t(fromAi ? 'workspace.fromAi' : 'workspace.fromRequest')}: {last.cabinets}
    </Alert>
  );
}
