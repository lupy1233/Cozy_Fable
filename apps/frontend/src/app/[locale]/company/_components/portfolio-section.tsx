'use client';

import {
  MAX_ATTACHMENT_BYTES,
  portfolioItemSchema,
  resolveAttachmentMime,
  type CompanyDto,
  type PortfolioItemDto,
} from '@marketplace/shared';
import { ImagePlus, Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  useAddPortfolioItem,
  useDeletePortfolioItem,
  useSetPortfolioImage,
  useUploadPortfolioImage,
} from '@/hooks/use-company';
import { ApiError } from '@/lib/api';
import { rejectReasonFromError, type UploadRejectReason } from '@/lib/attachment-upload';
import { apiErrorKey } from '@/lib/error-messages';
import { UploadStillPendingError } from '@/lib/upload-scan';
import { FirmConfirm } from '../../_firm/firm-confirm';
import { FirmSection } from '../../_firm/section';
import { AdminDialog, Btn, DialogActions, FormField, Notice, TextArea, TextInput } from '../../admin/_ui';
import { PortfolioImage } from './portfolio-image';
import {
  PortfolioInspirationIntro,
  PortfolioInspirationRow,
  usePortfolioInspiration,
  type PortfolioInspirationState,
} from './portfolio-inspiration';
import { SitePhotos } from './site-photos';

// h1 (etapa 11): o singura poza pe lucrare, incarcata din calculator. Aceleasi tipuri de imagine
// ca la cerere (JPG / PNG / WebP — fara PDF / ZIP) si aceeasi limita de marime.
export const PORTFOLIO_IMAGE_MIME = ['image/jpeg', 'image/png', 'image/webp'] as const;
const ACCEPT = PORTFOLIO_IMAGE_MIME.join(',');

export function localImageRejectReason(file: File): UploadRejectReason | null {
  const mime = resolveAttachmentMime(file.name, file.type);
  if (!mime || !(PORTFOLIO_IMAGE_MIME as readonly string[]).includes(mime)) return 'TYPE';
  if (file.size <= 0) return 'EMPTY';
  if (file.size > MAX_ATTACHMENT_BYTES) return 'SIZE';
  return null;
}

// Mesajul pentru o poza respinsa: tipul are text propriu (doar imagini), restul refolosesc
// mesajele pentru fisiere respinse de la formularul de cerere (b5).
function useImageRejectText() {
  const t = useTranslations('Company');
  const tu = useTranslations('Configurator.uploads');
  return (reason: UploadRejectReason) =>
    reason === 'TYPE' ? t('portfolioImageRejectType') : tu(`rejectReason.${reason}`);
}

// Textul unei erori API in limba omului, cu parametrii din details (ex. {max} la plafon).
function useCompanyErrorText() {
  const t = useTranslations('Company');
  return (err: unknown) => {
    const { key } = apiErrorKey(err);
    if (!t.has(key)) return t('apiErrors.INTERNAL_ERROR');
    const details = err instanceof ApiError ? err.details : undefined;
    const params = details && typeof details === 'object' && !Array.isArray(details) ? (details as Record<string, string | number>) : undefined;
    return t(key, params);
  };
}

// Eroarea unei incarcari de poza: verificarea care dureaza (m4) are text propriu, la fel
// starea firmei sau limita de frecventa; restul = motivele de la formularul de cerere (b5).
function useImageErrorText() {
  const t = useTranslations('Company');
  const rejectText = useImageRejectText();
  const errorText = useCompanyErrorText();
  return (err: unknown) => {
    if (err instanceof UploadStillPendingError) return t('portfolioImagePending');
    const reason = rejectReasonFromError(err);
    if (reason === 'NETWORK' && err instanceof ApiError && t.has(`apiErrors.${err.code}`)) return errorText(err);
    return rejectText(reason);
  };
}

// m4: incarcarea reusita a fisierului ales — o reincercare (atasare picata, verificare lunga)
// refoloseste id-ul, fara un nou PUT. NOT_FOUND = incarcarea nu mai exista → se urca din nou.
interface UploadedImage {
  file: File;
  attachmentId: string;
}
const forgetsUpload = (err: unknown) => err instanceof ApiError && err.code === 'NOT_FOUND';

interface ItemForm {
  title: string;
  description: string;
}
const EMPTY_ITEM: ItemForm = { title: '', description: '' };

type ErrorField = 'title' | 'image';
type FieldErrors = Partial<Record<ErrorField, string>>;

// Previzualizarea locala a pozei alese (fara retea); URL-ul se elibereaza la schimbare
function useObjectUrl(file: File | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file || typeof URL.createObjectURL !== 'function') {
      setUrl(null);
      return;
    }
    const next = URL.createObjectURL(file);
    // encodeURI nu schimba un URL blob: valid; caracterele speciale nu pot ajunge neescapate in <img src> (CodeQL)
    setUrl(encodeURI(next));
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url;
}

function PortfolioCard({
  item,
  canManage,
  onDelete,
  inspiration,
}: {
  item: PortfolioItemDto;
  canManage: boolean;
  onDelete: (item: PortfolioItemDto) => void;
  // PL-3: starea lucrarii in Caietul de idei (doar pe pagina firmei)
  inspiration?: PortfolioInspirationState;
}) {
  const t = useTranslations('Company');
  const rejectText = useImageRejectText();
  const imageErrorText = useImageErrorText();
  const errorText = useCompanyErrorText();
  const upload = useUploadPortfolioImage();
  const setImage = useSetPortfolioImage();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  // m4: fisierul deja urcat, pastrat pentru „Reîncearcă”
  const [retry, setRetry] = useState<UploadedImage | null>(null);
  const pending = upload.isPending || setImage.isPending;

  const run = async (file: File, resumeAttachmentId?: string) => {
    setError(null);
    let attachmentId: string;
    try {
      attachmentId = await upload.mutateAsync({
        file,
        resumeAttachmentId,
        onUploaded: (id) => setRetry({ file, attachmentId: id }),
      });
    } catch (err) {
      if (forgetsUpload(err)) setRetry(null);
      setError(imageErrorText(err));
      return;
    }
    setImage.mutate(
      { id: item.id, attachmentId },
      {
        onSuccess: () => setRetry(null),
        onError: (err) => {
          if (forgetsUpload(err)) setRetry(null);
          setError(errorText(err));
        },
      },
    );
  };

  const replace = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || pending) return;
    const local = localImageRejectReason(file);
    if (local) {
      setError(rejectText(local));
      return;
    }
    setRetry(null);
    void run(file);
  };

  return (
    <figure className="adm-shot">
      <PortfolioImage src={item.imageUrl} alt={item.title} fallbackClassName="adm-noimage" />
      <figcaption className="adm-shotbody">
        <div>
          <b>{item.title}</b>
          {item.description && <small className="adm-clamp">{item.description}</small>}
        </div>
        {inspiration && <PortfolioInspirationRow item={item} state={inspiration} canManage={canManage} />}
        {canManage && (
          <div className="adm-shotend">
            <input
              ref={inputRef}
              type="file"
              accept={ACCEPT}
              className="sr-only"
              tabIndex={-1}
              aria-hidden
              data-testid={`portfolio-replace-${item.id}`}
              onChange={replace}
            />
            {error && (
              <small role="alert" className="adm-error">
                {error}
              </small>
            )}
            {error && retry && !pending && (
              <Btn variant="link" onClick={() => void run(retry.file, retry.attachmentId)}>
                {t('portfolioImageRetry')}
              </Btn>
            )}
            <div className="adm-between">
              <Btn
                disabled={pending}
                aria-busy={pending}
                aria-label={t('replacePortfolioImageAria', { title: item.title })}
                onClick={() => inputRef.current?.click()}
              >
                {pending ? t('portfolioImageUploading') : item.imageUrl ? t('replacePortfolioImage') : t('addPortfolioImage')}
              </Btn>
              <Btn variant="dangerLink" aria-label={t('deletePortfolioAria', { title: item.title })} onClick={() => onDelete(item)}>
                {t('deletePortfolioConfirm.confirm')}
              </Btn>
            </div>
          </div>
        )}
      </figcaption>
    </figure>
  );
}

export function PortfolioSection({ company, canManage }: { company: CompanyDto; canManage: boolean }) {
  const t = useTranslations('Company');
  const rejectText = useImageRejectText();
  const add = useAddPortfolioItem();
  const upload = useUploadPortfolioImage();
  const del = useDeletePortfolioItem();
  const inspiration = usePortfolioInspiration();
  const fileId = useId();
  // formularul de adaugare sta intr-un dialog deschis din placa punctata
  const [addOpen, setAddOpen] = useState(false);
  const [form, setForm] = useState<ItemForm>(EMPTY_ITEM);
  const [file, setFile] = useState<File | null>(null);
  const preview = useObjectUrl(file);
  const [errors, setErrors] = useState<FieldErrors>({});
  // stergerea cere confirmare; tinta ramane in stare si dupa inchidere
  const [target, setTarget] = useState<PortfolioItemDto | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const busy = add.isPending || upload.isPending;
  const errorText = useCompanyErrorText();
  const imageErrorText = useImageErrorText();
  // m4: id-ul fisierului ales, dupa ce a fost urcat (refolosit la reincercare)
  const [uploaded, setUploaded] = useState<UploadedImage | null>(null);

  const openAdd = () => {
    add.reset();
    upload.reset();
    setErrors({});
    setAddOpen(true);
  };

  const clearError = (field: ErrorField) =>
    setErrors((prev) => {
      const next = { ...prev };
      delete next[field];
      return next;
    });

  const askDelete = (item: PortfolioItemDto) => {
    del.reset();
    setTarget(item);
    setConfirmOpen(true);
  };

  const pickFile = (e: ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0] ?? null;
    e.target.value = '';
    if (!picked) return;
    const reason = localImageRejectReason(picked);
    if (reason) {
      // ce vede omul e ce se trimite: o poza respinsa nu ramane aleasa
      setFile(null);
      setErrors((prev) => ({ ...prev, image: rejectText(reason) }));
      return;
    }
    clearError('image');
    upload.reset();
    setUploaded(null);
    setFile(picked);
  };

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const parsed = portfolioItemSchema.safeParse({ title: form.title, description: form.description });
    if (!parsed.success) {
      // doar titlul (prea scurt) poate pica: descrierea e limitata din camp
      if (parsed.error.issues.some((i) => i.path[0] === 'title')) {
        setErrors((prev) => ({ ...prev, title: t('validation.titleTooShort') }));
      }
      return;
    }
    let attachmentId: string | undefined;
    if (file) {
      const chosen = file;
      try {
        attachmentId = await upload.mutateAsync({
          file: chosen,
          // m4: fisierul ales a fost deja urcat → doar reconfirmarea, fara un nou PUT
          resumeAttachmentId: uploaded?.file === chosen ? uploaded.attachmentId : undefined,
          onUploaded: (id) => setUploaded({ file: chosen, attachmentId: id }),
        });
      } catch (err) {
        if (forgetsUpload(err)) setUploaded(null);
        setErrors((prev) => ({ ...prev, image: imageErrorText(err) }));
        return;
      }
    }
    add.mutate(
      { title: parsed.data.title, description: parsed.data.description || undefined, attachmentId },
      {
        onSuccess: () => {
          setForm(EMPTY_ITEM);
          setFile(null);
          setUploaded(null);
          setErrors({});
          setAddOpen(false);
        },
        onError: (err) => {
          if (forgetsUpload(err)) setUploaded(null);
        },
      },
    );
  };

  return (
    <FirmSection
      id="portfolio"
      title={t('portfolio')}
      note={
        <>
          <p>{t('portfolioHint')}</p>
          <PortfolioInspirationIntro enabled={inspiration.enabled} />
        </>
      }
      padded
    >
      {company.portfolio.length === 0 && <p>{t('noPortfolio')}</p>}

      {(company.portfolio.length > 0 || canManage) && (
        <div className="adm-shots adm-photos adm-works">
          {company.portfolio.map((p) => (
            <PortfolioCard key={p.id} item={p} canManage={canManage} onDelete={askDelete} inspiration={inspiration} />
          ))}

          {canManage && (
            <button type="button" onClick={openAdd} className="adm-addtile">
              <Plus size={24} />
              <b>{t('addPortfolioItem')}</b>
              <small>{t('addPortfolioHint')}</small>
            </button>
          )}
        </div>
      )}

      {/* D-E15-3: pozele de pe site-ul firmei, de ales pentru portofoliu */}
      <SitePhotos canManage={canManage} />

      {canManage && (
        <AdminDialog open={addOpen} onClose={() => setAddOpen(false)} busy={busy} title={t('addPortfolioTitle')} description={t('portfolioHint')}>
          <form noValidate onSubmit={submit} className="adm-stack">
            <FormField label={t('portfolioTitle')} error={errors.title}>
              <TextInput
                maxLength={150}
                value={form.title}
                onChange={(e) => {
                  setForm({ ...form, title: e.target.value });
                  clearError('title');
                }}
              />
            </FormField>
            <FormField label={t('portfolioDescription')}>
              <TextArea rows={3} maxLength={2000} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </FormField>
            <div className="adm-formfield">
              <label htmlFor={fileId}>{t('portfolioImage')}</label>
              <div className="adm-flex adm-wrap">
                {preview && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={preview} alt="" className="adm-thumb" />
                )}
                <label htmlFor={fileId} className="adm-btn adm-upload">
                  <ImagePlus size={16} />
                  {file ? t('portfolioImageChange') : t('portfolioImagePick')}
                  <input
                    id={fileId}
                    type="file"
                    accept={ACCEPT}
                    className="sr-only"
                    aria-invalid={errors.image ? true : undefined}
                    aria-describedby={`${fileId}-note`}
                    onChange={pickFile}
                  />
                </label>
                {file && <small>{file.name}</small>}
              </div>
              <small id={`${fileId}-note`} role={errors.image ? 'alert' : undefined} className={errors.image ? 'adm-error' : undefined}>
                {errors.image ?? t('portfolioImageHint')}
              </small>
            </div>
            {add.error && (
              <Notice tone="red" role="alert">
                {errorText(add.error)}
              </Notice>
            )}
            <DialogActions onCancel={() => setAddOpen(false)} cancelLabel={t('cancel')} busy={busy}>
              <Btn type="submit" variant="primary" disabled={busy} aria-busy={busy}>
                {upload.isPending ? t('portfolioImageUploading') : t('addPortfolioItem')}
              </Btn>
            </DialogActions>
          </form>
        </AdminDialog>
      )}

      <FirmConfirm
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={t('deletePortfolioConfirm.title')}
        confirmLabel={t('deletePortfolioConfirm.confirm')}
        cancelLabel={t('cancel')}
        pendingLabel={t('deleting')}
        pending={del.isPending}
        error={del.error ? errorText(del.error) : null}
        tone="danger"
        onConfirm={() => {
          if (target) del.mutate(target.id, { onSuccess: () => setConfirmOpen(false) });
        }}
      >
        {target && <p>{t('deletePortfolioConfirm.body', { title: target.title })}</p>}
      </FirmConfirm>
    </FirmSection>
  );
}
