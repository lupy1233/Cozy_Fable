'use client';

import type { InspirationPhotoDto } from '@marketplace/shared';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Badge, Btn, CheckField, ConfirmDialog, FormField, TextArea } from '../../_ui';

export const IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp';

const REVIEW_TONE = { PENDING: 'orange', APPROVED: 'green', REJECTED: 'red' } as const;

// Input de fisier ascuns vizual, dar accesibil din tastatura (eticheta parinte arata focusul).
function FileInput({ onFile, disabled }: { onFile: (file: File) => void; disabled?: boolean }) {
  return (
    <input
      type="file"
      accept={IMAGE_ACCEPT}
      disabled={disabled}
      className="sr-only"
      onChange={(e) => {
        const f = e.target.files?.[0];
        if (f) onFile(f);
        e.target.value = '';
      }}
    />
  );
}

export function PhotoCard({
  photo,
  onToggle,
  onDelete,
  onUpload,
  onEdit,
  uploading,
  onReview,
  reviewing = false,
}: {
  photo: InspirationPhotoDto;
  // PL-3: aprobarea / respingerea unei poze trimise de firma
  // seenSubmittedAt: versiunea fixata la deschiderea dialogului de respingere (altfel cea de pe card)
  onReview?: (decision: 'approve' | 'reject', reason?: string, seenSubmittedAt?: string | null) => void;
  reviewing?: boolean;
  onToggle: (patch: { published?: boolean; featured?: boolean }) => void;
  onDelete: () => void;
  onUpload: (file: File) => void;
  onEdit: () => void;
  uploading: boolean;
}) {
  const t = useTranslations('AdminInspiration');
  const tc = useTranslations('Configurator');
  // poza folosita de cereri active / colectii: retragerea sau stergerea cer
  // confirmare (clientii nu o mai pot pastra la urmatoarea editare) — E-client-2
  const requests = photo.usage?.activeRequests ?? 0;
  const boards = photo.usage?.boards ?? 0;
  const inUse = requests + boards > 0;
  // `kind` ramane neschimbat cat se inchide fereastra, ca textul sa nu sara in timpul animatiei
  const [dialog, setDialog] = useState<{ open: boolean; kind: 'unpublish' | 'delete' }>({ open: false, kind: 'delete' });
  const ask = (kind: 'unpublish' | 'delete') => setDialog({ open: true, kind });
  const closeDialog = () => setDialog((d) => ({ ...d, open: false }));
  const confirmPending = () => {
    if (dialog.kind === 'unpublish') onToggle({ published: false });
    else onDelete();
    closeDialog();
  };

  // PL-3: poza trimisa de firma — firma, poza si publicarea trec doar prin verificare
  const fromCompany = photo.source === 'COMPANY';
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reason, setReason] = useState('');
  // versiunea vazuta cand s-a deschis dialogul: o reincarcare a listei in spatele dialogului nu o schimba
  const [rejectVersion, setRejectVersion] = useState<string | null>(null);

  const usageParts = [
    requests > 0 ? t('usageRequests', { count: requests }) : null,
    boards > 0 ? t('usageBoards', { count: boards }) : null,
  ].filter((part): part is string => part !== null);

  return (
    <article className="adm-card adm-shot">
      {photo.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photo.imageUrl} alt={photo.title} loading="lazy" />
      ) : (
        <label className="adm-noimage adm-upload">
          {uploading ? t('uploading') : t('noImageUpload')}
          <FileInput onFile={onUpload} disabled={uploading} />
        </label>
      )}
      {/* pe poza, ca randul de actiuni sa fie acelasi la toate fisele */}
      {photo.imageUrl && !fromCompany && (
        <label className="adm-btn adm-upload adm-onphoto">
          {uploading ? t('uploading') : t('replaceImage')}
          <FileInput onFile={onUpload} disabled={uploading} />
        </label>
      )}
      <div className="adm-shotbody">
        <div>
          <b>{photo.title}</b>
          <small>
            {photo.company.name} · {tc(`rooms.type.${photo.roomType}`)}
          </small>
          {photo.sourceUrl && (
            <small>
              <a href={photo.sourceUrl} target="_blank" rel="noopener noreferrer" className="adm-link adm-filename">
                {photo.sourceUrl}
              </a>
            </small>
          )}
        </div>
        {!photo.imageUrl && <small className="adm-warntext">{photo.published ? t('statePublishedNoImage') : t('stateUnpublishedNoImage')}</small>}
        {fromCompany && (
          <div data-testid="photo-review">
            <Badge tone={REVIEW_TONE[photo.reviewStatus ?? 'PENDING']}>{t(`review.status.${photo.reviewStatus ?? 'PENDING'}`)}</Badge>
            <small>{t('review.fromCompany')}</small>
            {photo.companyHasPortfolioFeature === false && <small className="adm-warntext">{t('review.planMissing')}</small>}
            {photo.reviewStatus === 'REJECTED' && photo.rejectionReason && (
              <small className="adm-error">{t('review.reason', { reason: photo.rejectionReason })}</small>
            )}
          </div>
        )}
        {photo.usage && (photo.imageUrl || inUse) && <small>{inUse ? usageParts.join(' · ') : t('unused')}</small>}

        <div className="adm-shotend">
          {fromCompany && onReview && (
            <div className="adm-actions">
              {photo.reviewStatus !== 'APPROVED' && (
                <Btn variant="primary" disabled={reviewing || !photo.imageUrl} onClick={() => onReview('approve')}>
                  {t('review.approve')}
                </Btn>
              )}
              {photo.reviewStatus !== 'REJECTED' && (
                <Btn
                  variant="danger"
                  disabled={reviewing}
                  onClick={() => {
                    setRejectVersion(photo.submittedAt ?? null);
                    setRejectOpen(true);
                  }}
                >
                  {t('review.reject')}
                </Btn>
              )}
            </div>
          )}
          <div className="adm-actions">
            {/* PL-3: poza firmei se publica doar prin aprobare; "pe prima pagina" ramane la admin */}
            {!fromCompany && (
              <CheckField
                label={t('published')}
                checked={photo.published}
                onChange={(e) => {
                  if (!e.target.checked && inUse) ask('unpublish');
                  else onToggle({ published: e.target.checked });
                }}
              />
            )}
            <CheckField label={t('featured')} checked={photo.featured} onChange={(e) => onToggle({ featured: e.target.checked })} />
          </div>
          <div className="adm-between">
            <Btn variant="link" onClick={onEdit}>
              {t('editTags')}
            </Btn>
            {/* stergerea cere mereu confirmare; textul difera daca poza e folosita */}
            <Btn variant="dangerLink" onClick={() => ask('delete')}>
              {t('deleteAction')}
            </Btn>
          </div>
        </div>
      </div>

      {fromCompany && (
        <ConfirmDialog
          open={rejectOpen}
          onClose={() => setRejectOpen(false)}
          title={t('review.rejectTitle')}
          description={t('review.rejectHint')}
          confirmLabel={t('review.rejectConfirm')}
          danger
          disabled={reviewing || reason.trim().length < 3}
          onConfirm={() => {
            onReview?.('reject', reason.trim(), rejectVersion);
            setRejectOpen(false);
            setReason('');
          }}
        >
          <FormField label={t('review.rejectReasonLabel')}>
            <TextArea rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
          </FormField>
        </ConfirmDialog>
      )}
      <ConfirmDialog
        open={dialog.open}
        onClose={closeDialog}
        title={inUse ? t('confirmTitle') : t('confirmDeleteTitle')}
        description={dialog.kind === 'unpublish' ? t('confirmUnpublishBody') : inUse ? t('confirmDeleteBody') : t('confirmDeleteUnusedBody', { title: photo.title })}
        confirmLabel={dialog.kind === 'unpublish' ? t('confirmUnpublish') : t('confirmDelete')}
        danger={dialog.kind === 'delete'}
        onConfirm={confirmPending}
      >
        {photo.usage && inUse && <small>{t('usage', { requests: photo.usage.activeRequests, boards: photo.usage.boards })}</small>}
      </ConfirmDialog>
    </article>
  );
}
