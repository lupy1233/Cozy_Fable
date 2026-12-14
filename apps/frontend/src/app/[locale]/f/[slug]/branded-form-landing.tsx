'use client';

import type { BrandedFormPublicDto } from '@marketplace/shared';
import { ArrowRight, Building2, Check, Loader2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { LoadingRegion, Skeleton } from '@/components/ui/skeleton';
import { useAttachBrandedForm, usePublicBrandedForm } from '@/hooks/use-branded-form';
import { useCreateDraft } from '@/hooks/use-requests';
import { Link, useRouter } from '@/i18n/routing';
import { ApiError } from '@/lib/api';
import { DRAFT_TOKEN_KEY } from '@/lib/session-cleanup';
import { PublicShell } from '../../_components/public-shell';

type Available = Extract<BrandedFormPublicDto, { available: true }>;

// textul de pe butonul in culoarea firmei: negru pe culori deschise, alb pe culori inchise (contrast)
export function readableTextOn(hex: string): '#000000' | '#ffffff' {
  const n = parseInt(hex.slice(1), 16);
  const channel = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const lum = 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
  return lum > 0.179 ? '#000000' : '#ffffff';
}

// textul in limba paginii, altfel in cealalta limba, altfel null
function localized(pair: { ro: string | null; en: string | null }, locale: string): string | null {
  return (locale === 'en' ? pair.en ?? pair.ro : pair.ro ?? pair.en) ?? null;
}

function readToken(): string | null {
  try {
    return localStorage.getItem(DRAFT_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function BrandedFormLanding({ slug }: { slug: string }) {
  const t = useTranslations('BrandedForm');
  const form = usePublicBrandedForm(slug);
  return (
    <PublicShell>
      {form.isPending ? (
        <LoadingRegion label={t('loading')}>
          <Skeleton className="mx-auto h-80 max-w-2xl" />
        </LoadingRegion>
      ) : form.data?.available ? (
        <AvailableForm form={form.data} />
      ) : (
        // necunoscut, oprit, fara plan sau eroare: acelasi mesaj (nu spunem de ce)
        <Card className="mx-auto flex max-w-xl flex-col items-center gap-4 p-8 text-center">
          <h1 className="page-title">{t('unavailable.title')}</h1>
          <p className="text-muted-foreground">{t('unavailable.body')}</p>
          <Button asChild variant="walnut">
            <Link href="/">{t('unavailable.home')}</Link>
          </Button>
        </Card>
      )}
    </PublicShell>
  );
}

function AvailableForm({ form }: { form: Available }) {
  const t = useTranslations('BrandedForm');
  const locale = useLocale();
  const router = useRouter();
  const createDraft = useCreateDraft();
  const attach = useAttachBrandedForm();
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const title = localized(form.title, locale) ?? t('defaultTitle', { company: form.companyName });
  const welcome = localized(form.welcome, locale);
  const color = form.primaryColor;

  const newToken = async () => {
    const res = await createDraft.mutateAsync({});
    try {
      localStorage.setItem(DRAFT_TOKEN_KEY, res.draftToken);
    } catch {
      // fara localStorage formularul ar porni alta ciorna, nelegata — oprim aici
      throw new Error('storage');
    }
    return res.draftToken;
  };

  // ciorna din browser (sau una noua) se leaga de firma, apoi formularul obisnuit o continua
  const start = async () => {
    setFailed(null);
    setBusy(true);
    try {
      let token = readToken() ?? (await newToken());
      try {
        await attach.mutateAsync({ token, slug: form.slug });
      } catch (e) {
        // tokenul vechi nu mai e o ciorna (publicata / stearsa) → una noua
        if (!(e instanceof ApiError) || (e.status !== 404 && e.status !== 403 && e.code !== 'REQUEST_NOT_EDITABLE')) throw e;
        token = await newToken();
        await attach.mutateAsync({ token, slug: form.slug });
      }
      router.push('/requests/new');
    } catch (e) {
      setBusy(false);
      setFailed(e instanceof ApiError ? e.code : 'GENERIC');
    }
  };

  return (
    <article className="mx-auto flex max-w-2xl flex-col gap-6">
      <Card className="overflow-hidden p-0">
        <div aria-hidden className="h-2" style={{ background: color ?? 'hsl(var(--walnut))' }} />
        <div className="flex flex-col gap-5 p-6 sm:p-8">
          <div className="flex items-center gap-4">
            {form.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={form.logoUrl} alt={t('logoAlt', { company: form.companyName })} className="h-16 w-auto max-w-[200px] object-contain" />
            ) : (
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-muted">
                <Building2 aria-hidden className="h-7 w-7 text-muted-foreground" />
              </span>
            )}
            <div className="min-w-0">
              <p className="font-medium">{form.companyName}</p>
              {/* „prin Cozyhome” apare mereu (PO, PL-3 punctul 7) */}
              <p className="text-sm text-muted-foreground">{t('via')}</p>
            </div>
          </div>
          <h1 className="page-title">{title}</h1>
          {welcome && <p className="whitespace-pre-line text-lead text-muted-foreground">{welcome}</p>}
          <ul className="flex flex-col gap-2 text-sm">
            {(['onlyFirm', 'free', 'account'] as const).map((k) => (
              <li key={k} className="flex gap-2">
                <Check aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-sage" />
                <span>{t(`points.${k}`, { company: form.companyName })}</span>
              </li>
            ))}
          </ul>
          {failed && (
            <Alert tone="crimson" role="alert">
              {t.has(`apiErrors.${failed}`) ? t(`apiErrors.${failed}`) : t('apiErrors.GENERIC')}
            </Alert>
          )}
          <Button
            type="button"
            size="lg"
            className="self-start"
            variant={color ? undefined : 'walnut'}
            style={color ? { background: color, color: readableTextOn(color) } : undefined}
            onClick={() => void start()}
            disabled={busy}
          >
            {busy ? <Loader2 aria-hidden className="mr-1.5 h-4 w-4 animate-spin" /> : null}
            {t('start')}
            <ArrowRight aria-hidden className="ml-1.5 h-4 w-4" />
          </Button>
          <p className="text-xs text-muted-foreground">
            {t.rich('legal', {
              terms: (c) => <Link href="/terms" className="underline underline-offset-2">{c}</Link>,
              privacy: (c) => <Link href="/privacy" className="underline underline-offset-2">{c}</Link>,
            })}
          </p>
        </div>
      </Card>
    </article>
  );
}
