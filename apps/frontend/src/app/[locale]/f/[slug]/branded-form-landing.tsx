'use client';

import type { BrandedFormPublicDto } from '@marketplace/shared';
import { ArrowRight, Check, Loader2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { PictureHeader } from '@/components/media/picture-header';
import { RoomCover } from '@/components/media/room-cover';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { LoadError } from '@/components/ui/query-state';
import { LoadingRegion, Skeleton } from '@/components/ui/skeleton';
import { useSessionRole } from '@/hooks/use-auth';
import { useAttachBrandedForm, usePublicBrandedForm } from '@/hooks/use-branded-form';
import { useCreateDraft } from '@/hooks/use-requests';
import { Link, useRouter } from '@/i18n/routing';
import { ApiError } from '@/lib/api';
import { DRAFT_TOKEN_KEY } from '@/lib/session-cleanup';
import { cn } from '@/lib/utils';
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

// Pagina unei firme: antet scurt (fara meniu si fara „Cere oferte”, care ar duce la toate firmele), banda in culoarea
// firmei si o foaie cu sigla ei, prinsa peste marginea benzii.
export function BrandedFormLanding({ slug }: { slug: string }) {
  const t = useTranslations('BrandedForm');
  const form = usePublicBrandedForm(slug);
  return (
    <PublicShell header="quiet">
      {form.isPending ? (
        <LoadingRegion label={t('loading')} className="mx-auto max-w-[760px] overflow-hidden rounded-xl bg-surface shadow">
          <Skeleton className="h-[88px] rounded-none sm:h-[120px]" />
          <div className="flex flex-col gap-4 p-5 sm:p-10">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-9 w-4/5" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-12 w-full sm:w-56" />
          </div>
        </LoadingRegion>
      ) : form.isError ? (
        // serverul nu a raspuns: formularul poate exista, deci nu spunem ca nu mai e
        <LoadError onRetry={() => void form.refetch()} className="mx-auto w-full max-w-xl" />
      ) : form.data?.available ? (
        <AvailableForm form={form.data} />
      ) : (
        // necunoscut, oprit sau fara plan: acelasi mesaj (nu spunem de ce)
        <PictureHeader
          variant="card"
          className="mx-auto max-w-[960px]"
          picture={<RoomCover roomTypes={['LIVING']} size="hero" ratio="fill" source="form" single sizes="(min-width: 1024px) 560px, 100vw" />}
          title={t('unavailable.title')}
          subtitle={t('unavailable.body')}
          actions={
            <Button asChild variant="walnut" size="xl" className="w-full sm:w-auto">
              <Link href="/">{t('unavailable.home')}</Link>
            </Button>
          }
        />
      )}
    </PublicShell>
  );
}

function AvailableForm({ form }: { form: Available }) {
  const t = useTranslations('BrandedForm');
  const locale = useLocale();
  const router = useRouter();
  const { role } = useSessionRole();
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
    <article className="mx-auto max-w-[760px] overflow-hidden rounded-xl bg-surface shadow">
      {/* orice culoare e permisa, deci pe banda nu sta niciun cuvant */}
      <div aria-hidden className="relative h-[88px] sm:h-[120px]" style={{ background: color ?? 'hsl(var(--walnut))' }}>
        <span className="absolute inset-0 bg-gradient-to-br from-white/10 via-transparent to-black/15" />
      </div>
      <div className="px-5 pb-7 sm:px-10 sm:pb-10">
        <span className="relative -mt-9 grid h-[72px] w-fit min-w-[72px] max-w-[200px] place-items-center rounded-xl border border-border bg-surface p-2.5 shadow-lg sm:-mt-11 sm:h-[88px] sm:min-w-[88px]">
          {form.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={form.logoUrl}
              alt={t('logoAlt', { company: form.companyName })}
              className="max-h-[50px] w-auto max-w-full object-contain sm:max-h-[66px]"
            />
          ) : (
            <span aria-hidden className="font-serif text-3xl leading-none text-walnut sm:text-4xl">
              {form.companyName.trim().charAt(0).toUpperCase()}
            </span>
          )}
        </span>
        <p className="mt-3 break-words text-lead font-semibold">{form.companyName}</p>
        {/* „prin Cozy Home” apare mereu (PO, PL-3 punctul 7) */}
        <p className="text-sm text-muted-foreground">{t('via')}</p>
        <h1 className="mt-4 text-balance break-words font-serif text-3xl leading-[1.15] sm:text-4xl sm:leading-[1.12]">{title}</h1>
        {welcome && <p className="mt-3 whitespace-pre-line text-pretty text-lead text-muted-foreground">{welcome}</p>}
        {failed && (
          <Alert tone="crimson" role="alert" className="mt-5">
            {t.has(`apiErrors.${failed}`) ? t(`apiErrors.${failed}`) : t('apiErrors.GENERIC')}
          </Alert>
        )}
        <Button
          type="button"
          size="xl"
          className={cn('mt-6 w-full sm:w-auto', color && 'shadow-sheet hover:brightness-95')}
          variant={color ? undefined : 'walnut'}
          style={color ? { background: color, color: readableTextOn(color) } : undefined}
          onClick={() => void start()}
          disabled={busy}
        >
          {busy ? <Loader2 aria-hidden className="animate-spin" /> : null}
          {t('start')}
          <ArrowRight aria-hidden />
        </Button>
        <ul className="mt-6 flex flex-col gap-2.5 border-t border-border pt-5 text-sm text-ink-2">
          {/* clientul conectat are deja cont */}
          {(['onlyFirm', 'free', 'account'] as const).filter((k) => k !== 'account' || role !== 'CLIENT').map((k) => (
            <li key={k} className="flex gap-2.5">
              <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-sage" />
              <span className="min-w-0 break-words">{t(`points.${k}`, { company: form.companyName })}</span>
            </li>
          ))}
        </ul>
        <p className="mt-5 text-pretty text-xs text-muted-foreground">
          {t.rich('legal', {
            terms: (c) => <Link href="/terms" className="underline underline-offset-2 hover:text-foreground">{c}</Link>,
            privacy: (c) => <Link href="/privacy" className="underline underline-offset-2 hover:text-foreground">{c}</Link>,
          })}
        </p>
      </div>
    </article>
  );
}
