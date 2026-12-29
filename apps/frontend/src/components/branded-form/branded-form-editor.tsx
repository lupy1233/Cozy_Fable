'use client';

import {
  BRANDED_FORM_COLOR_RE,
  BRANDED_FORM_SLUG_MAX,
  BRANDED_FORM_SLUG_RE,
  BRANDED_FORM_TITLE_MAX,
  BRANDED_FORM_WELCOME_MAX,
  isReservedBrandedFormSlug,
  type AdminBrandedFormInput,
  type BrandedFormDto,
} from '@marketplace/shared';
import { Copy, ExternalLink, Loader2, Trash2, Upload } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, useState, type FormEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { useBrandedFormLogo } from '@/hooks/use-branded-form';
import { ApiError } from '@/lib/api';

// PL-3 (D-OR-36): setarile formularului cu brandul firmei — logo, culoare, titlu si text de bun venit RO/EN.
// Adminul porneste formularul si alege linkul (slug); firma isi editeaza brandul dupa pornire. Acelasi editor
// in ambele locuri, cu campurile adminului doar in modul „admin”.
export type BrandedFormEditorScope = { kind: 'company' } | { kind: 'admin'; companyId: string };

const LOGO_ACCEPT = 'image/png,image/jpeg,image/webp';

export function brandedFormLink(slug: string): string {
  const origin = (process.env.NEXT_PUBLIC_SITE_URL || (typeof window !== 'undefined' ? window.location.origin : '')).replace(/\/$/, '');
  return `${origin}/f/${slug}`;
}

// starea formularului: pe Admin si dupa pornire / fara plan
export function BrandedFormStatus({ form }: { form: BrandedFormDto }) {
  const t = useTranslations('BrandedForm.editor');
  if (form.available) return <Badge tone="sage">{t('statusLive')}</Badge>;
  if (!form.enabled) return <Badge tone="muted">{t('statusOff')}</Badge>;
  return <Badge tone="amber">{t('statusNoPlan')}</Badge>;
}

const blank = (v: string) => (v.trim() === '' ? null : v.trim());

export function BrandedFormEditor({
  scope,
  form,
  onSave,
  saving,
  saveError,
}: {
  scope: BrandedFormEditorScope;
  form: BrandedFormDto | null;
  onSave: (input: AdminBrandedFormInput) => void;
  saving: boolean;
  saveError: unknown;
}) {
  const t = useTranslations('BrandedForm.editor');
  const admin = scope.kind === 'admin';
  const [slug, setSlug] = useState(form?.slug ?? '');
  const [enabled, setEnabled] = useState(form?.enabled ?? false);
  const [color, setColor] = useState(form?.primaryColor ?? '');
  const [titleRo, setTitleRo] = useState(form?.titleRo ?? '');
  const [titleEn, setTitleEn] = useState(form?.titleEn ?? '');
  const [welcomeRo, setWelcomeRo] = useState(form?.welcomeRo ?? '');
  const [welcomeEn, setWelcomeEn] = useState(form?.welcomeEn ?? '');
  const [touched, setTouched] = useState(false);
  const [copied, setCopied] = useState(false);

  const slugNorm = slug.trim().toLowerCase();
  const slugError = !admin
    ? null
    : slugNorm.length < 3 || slugNorm.length > BRANDED_FORM_SLUG_MAX || !BRANDED_FORM_SLUG_RE.test(slugNorm)
      ? t('slugFormat')
      : isReservedBrandedFormSlug(slugNorm)
        ? t('slugReserved')
        : null;
  const colorNorm = color.trim().toLowerCase();
  const colorError = colorNorm !== '' && !BRANDED_FORM_COLOR_RE.test(colorNorm) ? t('colorFormat') : null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (slugError || colorError) return;
    onSave({
      slug: admin ? slugNorm : (form?.slug ?? ''),
      enabled: admin ? enabled : (form?.enabled ?? false),
      primaryColor: blank(colorNorm),
      titleRo: blank(titleRo),
      titleEn: blank(titleEn),
      welcomeRo: blank(welcomeRo),
      welcomeEn: blank(welcomeEn),
    });
  };

  const code = saveError instanceof ApiError ? saveError.code : saveError ? 'GENERIC' : null;
  const link = form ? brandedFormLink(form.slug) : null;

  return (
    <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
      {form && link && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md bg-muted px-3 py-2.5 text-sm">
          <BrandedFormStatus form={form} />
          <span className="min-w-0 break-all font-mono text-ui" data-testid="branded-form-link">{link}</span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              void navigator.clipboard?.writeText(link).then(() => setCopied(true));
            }}
          >
            <Copy aria-hidden className="mr-1 h-4 w-4" />
            {copied ? t('copied') : t('copy')}
          </Button>
          {form.available && (
            <a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-walnut hover:underline">
              <ExternalLink aria-hidden className="h-4 w-4" />
              {t('open')}
            </a>
          )}
        </div>
      )}
      {admin && (
        <div className="flex flex-col gap-4 rounded-md border border-border p-4">
          <label className="flex items-center justify-between gap-3 text-sm font-medium">
            <span>{t('enabled')}</span>
            <Switch checked={enabled} onCheckedChange={setEnabled} aria-label={t('enabled')} />
          </label>
          {form && !form.planIncludesFeature && <p className="text-ui text-brass-ink">{t('planMissing')}</p>}
          <Field label={t('slug')} hint={t('slugHint')} error={touched ? slugError : null}>
            <Input value={slug} onChange={(e) => setSlug(e.target.value)} maxLength={BRANDED_FORM_SLUG_MAX} autoComplete="off" spellCheck={false} />
          </Field>
          {form && slugNorm !== form.slug && <p className="text-ui text-brass-ink">{t('slugChangeWarning')}</p>}
        </div>
      )}
      <Field label={t('color')} hint={t('colorHint')} error={touched ? colorError : null}>
        <div className="flex items-center gap-2">
          <input
            type="color"
            aria-label={t('colorPicker')}
            value={BRANDED_FORM_COLOR_RE.test(colorNorm) ? colorNorm : '#7a4b2a'}
            onChange={(e) => setColor(e.target.value)}
            className="h-10 w-12 cursor-pointer rounded border border-border"
          />
          <Input aria-label={t('color')} value={color} onChange={(e) => setColor(e.target.value)} placeholder="#7a4b2a" maxLength={7} className="max-w-[140px] font-mono" />
        </div>
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('titleRo')}>
          <Input value={titleRo} onChange={(e) => setTitleRo(e.target.value)} maxLength={BRANDED_FORM_TITLE_MAX} />
        </Field>
        <Field label={t('titleEn')}>
          <Input value={titleEn} onChange={(e) => setTitleEn(e.target.value)} maxLength={BRANDED_FORM_TITLE_MAX} />
        </Field>
        <Field label={t('welcomeRo')} hint={t('welcomeHint', { max: BRANDED_FORM_WELCOME_MAX })}>
          <Textarea value={welcomeRo} onChange={(e) => setWelcomeRo(e.target.value)} maxLength={BRANDED_FORM_WELCOME_MAX} rows={4} />
        </Field>
        <Field label={t('welcomeEn')} hint={t('welcomeHint', { max: BRANDED_FORM_WELCOME_MAX })}>
          <Textarea value={welcomeEn} onChange={(e) => setWelcomeEn(e.target.value)} maxLength={BRANDED_FORM_WELCOME_MAX} rows={4} />
        </Field>
      </div>
      {code && (
        <Alert tone="crimson" role="alert">
          {t.has(`apiErrors.${code}`) ? t(`apiErrors.${code}`) : t('apiErrors.GENERIC')}
        </Alert>
      )}
      <Button type="submit" variant="walnut" className="self-start" disabled={saving}>
        {saving && <Loader2 aria-hidden className="mr-1.5 h-4 w-4 animate-spin" />}
        {admin && !form ? t('create') : t('save')}
      </Button>
      {form && <BrandedFormLogo scope={scope} form={form} />}
    </form>
  );
}

function BrandedFormLogo({ scope, form }: { scope: BrandedFormEditorScope; form: BrandedFormDto }) {
  const t = useTranslations('BrandedForm.editor');
  const { upload, remove } = useBrandedFormLogo(scope);
  const input = useRef<HTMLInputElement>(null);
  // proprietarul schimba logo-ul doar cat formularul e pornit (adminul oricand)
  const locked = scope.kind === 'company' && !form.enabled;
  const err = upload.error ?? remove.error;
  const code = err instanceof ApiError ? err.code : err ? 'GENERIC' : null;
  return (
    <div className="flex flex-col gap-2 border-t border-border pt-4">
      <p className="text-sm font-medium">{t('logo')}</p>
      <div className="flex flex-wrap items-center gap-3">
        {form.logo.url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={form.logo.url} alt={t('logoPreview')} className="h-12 w-auto max-w-[160px] rounded border border-border object-contain" />
        ) : (
          <span className="text-ui text-muted-foreground">{form.logo.status === 'PENDING' ? t('logoPending') : form.logo.status === 'BLOCKED' ? t('logoBlocked') : t('logoNone')}</span>
        )}
        <input
          ref={input}
          type="file"
          accept={LOGO_ACCEPT}
          className="sr-only"
          aria-label={t('logoUpload')}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) upload.mutate(file);
          }}
        />
        <Button type="button" variant="outline" size="sm" disabled={locked || upload.isPending} onClick={() => input.current?.click()}>
          {upload.isPending ? <Loader2 aria-hidden className="mr-1 h-4 w-4 animate-spin" /> : <Upload aria-hidden className="mr-1 h-4 w-4" />}
          {t('logoUpload')}
        </Button>
        {form.logo.status !== 'NONE' && (
          <Button type="button" variant="ghost" size="sm" disabled={locked || remove.isPending} onClick={() => remove.mutate()}>
            <Trash2 aria-hidden className="mr-1 h-4 w-4" />
            {t('logoRemove')}
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">{t('logoHint')}</p>
      {code && <p role="alert" className="text-ui text-crimson">{t.has(`apiErrors.${code}`) ? t(`apiErrors.${code}`) : t('apiErrors.GENERIC')}</p>}
    </div>
  );
}
