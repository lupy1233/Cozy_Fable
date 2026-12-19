'use client';

import { COMPANY_SITE_URL_MAX, companySitePhotoAddSchema, normalizeCompanySiteUrl, type CompanySitePhotosDto } from '@marketplace/shared';
import { RefreshCw } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useId, useState, type FormEvent } from 'react';
import {
  useAddSitePhotoToPortfolio,
  useCompanySitePhotos,
  useDismissSitePhoto,
  useSaveCompanySite,
  useSearchCompanySite,
  useWithdrawCompanySiteConsent,
} from '@/hooks/use-company-site-photos';
import { ApiError } from '@/lib/api';
import { apiErrorKey } from '@/lib/error-messages';
import { APP_TIME_ZONE } from '@/lib/sla-deadline';
import { FirmConfirm } from '../../_firm/firm-confirm';
import { AdminDialog, Btn, CheckField, DialogActions, FormField, Notice, TextInput } from '../../admin/_ui';

type Photo = CompanySitePhotosDto['photos'][number];

function useErrorText() {
  const t = useTranslations('Company');
  return (err: unknown) => {
    const { key } = apiErrorKey(err);
    const details = err instanceof ApiError && err.details && typeof err.details === 'object' ? (err.details as Record<string, string | number>) : {};
    return t.has(key) ? t(key, details) : t('apiErrors.INTERNAL_ERROR');
  };
}

function ErrorNote({ error }: { error: unknown }) {
  const errorText = useErrorText();
  if (!error) return null;
  return (
    <Notice tone="red" role="alert">
      {errorText(error)}
    </Notice>
  );
}

// D-E15-3: adresa site-ului + acordul firmei, starea cautarii si pozele gasite. Nu se vede deloc cat timp functia e
// oprita din Admin sau planul nu o include — cu o exceptie: un acord dat se poate retrage oricand.
export function SitePhotos({ canManage }: { canManage: boolean }) {
  const query = useCompanySitePhotos(canManage);
  const site = query.data;
  if (!canManage || !site || (!site.available && !site.consentAt)) return null;
  return <SitePhotosCard site={site} />;
}

function SitePhotosCard({ site }: { site: CompanySitePhotosDto }) {
  const t = useTranslations('Company.sitePhotos');
  const titleId = useId();
  const [editing, setEditing] = useState(false);
  return (
    <div role="group" aria-labelledby={titleId} className="adm-innerbox adm-stack">
      <div>
        <h3 id={titleId}>{t('title')}</h3>
        <p>{site.available ? t('intro') : t('unavailable')}</p>
      </div>
      {site.consentAt && !editing ? (
        <ActiveSite site={site} onEdit={() => setEditing(true)} />
      ) : (
        <SiteForm site={site} onDone={() => setEditing(false)} />
      )}
      {site.photos.length > 0 && <FoundPhotos photos={site.photos} />}
    </div>
  );
}

function SiteForm({ site, onDone }: { site: CompanySitePhotosDto; onDone: () => void }) {
  const t = useTranslations('Company.sitePhotos');
  const tc = useTranslations('Company');
  const save = useSaveCompanySite();
  const consentId = useId();
  const [url, setUrl] = useState(site.websiteUrl ?? '');
  // bifa porneste mereu goala: un acord nou se da, nu se mosteneste de la adresa veche
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<{ url?: string; consent?: string }>({});

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (save.isPending) return;
    const next = {
      url: normalizeCompanySiteUrl(url) ? undefined : t('websiteError'),
      consent: consent ? undefined : t('consentError'),
    };
    setErrors(next);
    if (next.url || next.consent) return;
    save.mutate({ websiteUrl: url.trim(), consent: true }, { onSuccess: onDone });
  };

  return (
    <form noValidate onSubmit={submit} className="adm-stack">
      <FormField label={t('website')} error={errors.url} className="adm-narrowfield">
        <TextInput
          inputMode="url"
          autoComplete="url"
          placeholder="www.firma.ro"
          maxLength={COMPANY_SITE_URL_MAX}
          value={url}
          onChange={(e) => {
            setUrl(e.target.value);
            setErrors((prev) => ({ ...prev, url: undefined }));
          }}
        />
      </FormField>
      <div>
        <CheckField
          label={<span>{t('consent')}</span>}
          checked={consent}
          aria-invalid={errors.consent ? true : undefined}
          aria-describedby={`${consentId}-hint`}
          onChange={(e) => {
            setConsent(e.target.checked);
            setErrors((prev) => ({ ...prev, consent: undefined }));
          }}
        />
        <small id={`${consentId}-hint`} className={errors.consent ? 'adm-error' : undefined}>
          {errors.consent ?? t('consentHint')}
        </small>
      </div>
      <ErrorNote error={save.error} />
      <div className="adm-actions">
        <Btn type="submit" variant="primary" disabled={save.isPending} aria-busy={save.isPending}>
          {t('save')}
        </Btn>
        {site.consentAt && (
          <Btn variant="link" disabled={save.isPending} onClick={onDone}>
            {tc('cancel')}
          </Btn>
        )}
      </div>
    </form>
  );
}

function ActiveSite({ site, onEdit }: { site: CompanySitePhotosDto; onEdit: () => void }) {
  const t = useTranslations('Company.sitePhotos');
  const tc = useTranslations('Company');
  const format = useFormatter();
  const errorText = useErrorText();
  const search = useSearchCompanySite();
  const withdraw = useWithdrawCompanySiteConsent();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const date = (iso: string) => format.dateTime(new Date(iso), { dateStyle: 'medium', timeZone: APP_TIME_ZONE });
  const time = (iso: string) => format.dateTime(new Date(iso), { timeStyle: 'short', timeZone: APP_TIME_ZONE });
  const searching = site.status === 'QUEUED';

  return (
    <div className="adm-stack">
      <p>
        <b className="adm-breakall">{site.websiteUrl}</b>
        {site.consentAt && <> · {t('consentGiven', { date: date(site.consentAt) })}</>}
      </p>
      {site.available && (
        <div role="status">
          {searching ? (
            <Notice tone="blue">{t('searching')}</Notice>
          ) : site.status === 'FAILED' ? (
            <Notice tone="orange">{t(`failure.${site.failure ?? 'UNREACHABLE'}`)}</Notice>
          ) : site.lastRunAt ? (
            <p>{t('lastRun', { date: date(site.lastRunAt), count: site.lastAdded })}</p>
          ) : null}
        </div>
      )}
      <ErrorNote error={search.error} />
      <div className="adm-actions">
        {site.available && (
          <>
            <Btn disabled={searching || search.isPending || site.nextSearchAt !== null} onClick={() => search.mutate()}>
              <RefreshCw size={16} /> {t('searchAgain')}
            </Btn>
            <Btn onClick={onEdit}>{t('changeSite')}</Btn>
          </>
        )}
        <Btn
          variant="dangerLink"
          onClick={() => {
            withdraw.reset();
            setConfirmOpen(true);
          }}
        >
          {t('withdraw')}
        </Btn>
        {site.available && !searching && site.nextSearchAt && <small>{t('nextSearch', { time: time(site.nextSearchAt) })}</small>}
      </div>
      <FirmConfirm
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={t('withdrawConfirm.title')}
        confirmLabel={t('withdraw')}
        cancelLabel={tc('cancel')}
        pendingLabel={t('withdrawConfirm.pending')}
        pending={withdraw.isPending}
        error={withdraw.error ? errorText(withdraw.error) : null}
        tone="danger"
        onConfirm={() => withdraw.mutate(undefined, { onSuccess: () => setConfirmOpen(false) })}
      >
        <p>{t('withdrawConfirm.body')}</p>
      </FirmConfirm>
    </div>
  );
}

function FoundPhotos({ photos }: { photos: Photo[] }) {
  const t = useTranslations('Company.sitePhotos');
  const tc = useTranslations('Company');
  const add = useAddSitePhotoToPortfolio();
  const dismiss = useDismissSitePhoto();
  const [target, setTarget] = useState<Photo | null>(null);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [titleError, setTitleError] = useState<string | undefined>();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!target || add.isPending) return;
    const parsed = companySitePhotoAddSchema.safeParse({ title });
    if (!parsed.success) return setTitleError(tc('validation.titleTooShort'));
    add.mutate({ id: target.id, title: parsed.data.title }, { onSuccess: () => setOpen(false) });
  };

  return (
    <div className="adm-stack">
      <b>{t('found', { count: photos.length })}</b>
      <ErrorNote error={dismiss.error} />
      <ul className="adm-shots adm-photos adm-works">
        {photos.map((photo, i) => (
          <li key={photo.id} className="adm-shot">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photo.imageUrl} alt={t('photoAlt', { n: i + 1 })} loading="lazy" />
            <div className="adm-shotbody">
              <div className="adm-between">
                <Btn
                  aria-label={`${t('add')}: ${t('photoAlt', { n: i + 1 })}`}
                  onClick={() => {
                    add.reset();
                    setTarget(photo);
                    setTitle('');
                    setTitleError(undefined);
                    setOpen(true);
                  }}
                >
                  {t('add')}
                </Btn>
                <Btn
                  variant="link"
                  aria-label={`${t('dismiss')}: ${t('photoAlt', { n: i + 1 })}`}
                  disabled={dismiss.isPending}
                  onClick={() => dismiss.mutate(photo.id)}
                >
                  {t('dismiss')}
                </Btn>
              </div>
            </div>
          </li>
        ))}
      </ul>
      <AdminDialog open={open} onClose={() => setOpen(false)} busy={add.isPending} title={t('addTitle')} description={t('addHint')}>
        <form noValidate onSubmit={submit} className="adm-stack">
          {target && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={target.imageUrl} alt="" className="adm-preview" />
          )}
          <FormField label={tc('portfolioTitle')} error={titleError}>
            <TextInput
              maxLength={150}
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                setTitleError(undefined);
              }}
            />
          </FormField>
          <ErrorNote error={add.error} />
          <DialogActions onCancel={() => setOpen(false)} cancelLabel={tc('cancel')} busy={add.isPending}>
            <Btn type="submit" variant="primary" disabled={add.isPending} aria-busy={add.isPending}>
              {t('add')}
            </Btn>
          </DialogActions>
        </form>
      </AdminDialog>
    </div>
  );
}
