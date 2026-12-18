'use client';

import { COMPANY_SITE_URL_MAX, companySitePhotoAddSchema, normalizeCompanySiteUrl, type CompanySitePhotosDto } from '@marketplace/shared';
import { AlertTriangle, Globe, Loader2, RefreshCw } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useId, useState, type FormEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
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
import { ActionConfirmDialog } from '../../_components/action-confirm-dialog';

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
    <Alert tone="crimson" icon={<AlertTriangle />} role="alert">
      {errorText(error)}
    </Alert>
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
    <Card padding="md" role="group" aria-labelledby={titleId} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h3 id={titleId} className="flex items-center gap-2 font-semibold">
          <Globe aria-hidden className="size-4 text-walnut" />
          {t('title')}
        </h3>
        <p className="text-sm text-muted-foreground">{site.available ? t('intro') : t('unavailable')}</p>
      </div>
      {site.consentAt && !editing ? (
        <ActiveSite site={site} onEdit={() => setEditing(true)} />
      ) : (
        <SiteForm site={site} onDone={() => setEditing(false)} />
      )}
      {site.photos.length > 0 && <FoundPhotos photos={site.photos} />}
    </Card>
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
    <form noValidate onSubmit={submit} className="flex flex-col gap-3.5">
      <Field label={t('website')} error={errors.url}>
        <Input
          className="h-11 max-w-md"
          inputMode="url"
          autoComplete="url"
          placeholder="www.firma.ro"
          maxLength={COMPANY_SITE_URL_MAX}
          value={url}
          aria-invalid={errors.url ? true : undefined}
          onChange={(e) => {
            setUrl(e.target.value);
            setErrors((prev) => ({ ...prev, url: undefined }));
          }}
        />
      </Field>
      <div className="flex flex-col gap-1">
        <label htmlFor={consentId} className="flex cursor-pointer items-start gap-2.5 text-sm">
          <input
            id={consentId}
            type="checkbox"
            checked={consent}
            aria-invalid={errors.consent ? true : undefined}
            aria-describedby={`${consentId}-hint`}
            className="mt-0.5 size-4 shrink-0 accent-walnut"
            onChange={(e) => {
              setConsent(e.target.checked);
              setErrors((prev) => ({ ...prev, consent: undefined }));
            }}
          />
          <span>{t('consent')}</span>
        </label>
        <p id={`${consentId}-hint`} className={errors.consent ? 'text-xs text-crimson' : 'text-xs text-muted-foreground'}>
          {errors.consent ?? t('consentHint')}
        </p>
      </div>
      <ErrorNote error={save.error} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={save.isPending}>
          {save.isPending && <Loader2 aria-hidden className="animate-spin" />}
          {t('save')}
        </Button>
        {site.consentAt && (
          <Button type="button" variant="outline" disabled={save.isPending} onClick={onDone}>
            {tc('cancel')}
          </Button>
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
    <div className="flex flex-col gap-3">
      <p className="text-sm">
        <span className="break-all font-medium">{site.websiteUrl}</span>
        {site.consentAt && <span className="text-muted-foreground"> · {t('consentGiven', { date: date(site.consentAt) })}</span>}
      </p>
      {site.available && (
        <div role="status" className="text-sm">
          {searching ? (
            <p className="flex items-center gap-2">
              <Loader2 aria-hidden className="size-4 animate-spin text-walnut" />
              {t('searching')}
            </p>
          ) : site.status === 'FAILED' ? (
            <Alert tone="amber" icon={<AlertTriangle />}>
              {t(`failure.${site.failure ?? 'UNREACHABLE'}`)}
            </Alert>
          ) : site.lastRunAt ? (
            <p className="text-muted-foreground">{t('lastRun', { date: date(site.lastRunAt), count: site.lastAdded })}</p>
          ) : null}
        </div>
      )}
      <ErrorNote error={search.error} />
      <div className="flex flex-wrap items-center gap-2">
        {site.available && (
          <>
            <Button type="button" variant="outline" size="sm" disabled={searching || search.isPending || site.nextSearchAt !== null} onClick={() => search.mutate()}>
              <RefreshCw aria-hidden />
              {t('searchAgain')}
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={onEdit}>
              {t('changeSite')}
            </Button>
          </>
        )}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            withdraw.reset();
            setConfirmOpen(true);
          }}
        >
          {t('withdraw')}
        </Button>
        {site.available && !searching && site.nextSearchAt && (
          <span className="text-xs text-muted-foreground">{t('nextSearch', { time: time(site.nextSearchAt) })}</span>
        )}
      </div>
      <ActionConfirmDialog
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
      </ActionConfirmDialog>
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
    <div className="flex flex-col gap-3">
      <p className="text-sm font-medium">{t('found', { count: photos.length })}</p>
      <ErrorNote error={dismiss.error} />
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(190px,100%),1fr))] gap-4">
        {photos.map((photo, i) => (
          <li key={photo.id} className="flex flex-col overflow-hidden rounded-lg border border-border bg-surface">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photo.imageUrl} alt={t('photoAlt', { n: i + 1 })} loading="lazy" className="aspect-[4/3] w-full bg-surface-2 object-cover" />
            <div className="flex flex-col gap-1.5 p-2.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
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
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label={`${t('dismiss')}: ${t('photoAlt', { n: i + 1 })}`}
                disabled={dismiss.isPending}
                onClick={() => dismiss.mutate(photo.id)}
              >
                {t('dismiss')}
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <Dialog open={open} onOpenChange={(next) => !add.isPending && setOpen(next)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('addTitle')}</DialogTitle>
            <DialogDescription>{t('addHint')}</DialogDescription>
          </DialogHeader>
          <form noValidate onSubmit={submit} className="flex flex-col gap-3.5">
            {target && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={target.imageUrl} alt="" className="max-h-56 w-full rounded-lg bg-surface-2 object-contain" />
            )}
            <Field label={tc('portfolioTitle')} error={titleError}>
              <Input
                className="h-11"
                maxLength={150}
                value={title}
                aria-invalid={titleError ? true : undefined}
                onChange={(e) => {
                  setTitle(e.target.value);
                  setTitleError(undefined);
                }}
              />
            </Field>
            <ErrorNote error={add.error} />
            <DialogFooter className="mt-2">
              <Button type="button" variant="outline" size="lg" disabled={add.isPending} onClick={() => setOpen(false)}>
                {tc('cancel')}
              </Button>
              <Button type="submit" size="lg" disabled={add.isPending}>
                {add.isPending && <Loader2 aria-hidden className="animate-spin" />}
                {t('add')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
