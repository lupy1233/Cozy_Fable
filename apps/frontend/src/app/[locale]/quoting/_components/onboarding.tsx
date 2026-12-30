'use client';

import { QUOTING_LOGO_MAX_BYTES, QUOTING_LOGO_MIME_TYPES, QUOTING_ONBOARDING_PROPOSED, type QuotingOnboardingStatusDto } from '@marketplace/shared';
import { ArrowLeft, ArrowRight, Check, ImagePlus, Loader2, Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useRouter } from '@/i18n/routing';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { QueryState } from '@/components/ui/query-state';
import { SkeletonPage } from '@/components/ui/skeleton';
import { useCreateQuotingProject } from '@/hooks/use-quoting';
import { useAdoptCommonCatalog, useOnboardingStatus, useRemoveQuotingLogo, useUploadQuotingLogo } from '@/hooks/use-quoting-onboarding';
import { useQuotingRules } from '@/hooks/use-quoting-settings';
import { PER_METER_MAX_METRES, PER_METER_MIN_METRES } from '@marketplace/pricing';
import { cn } from '@/lib/utils';
import { ApiError } from '@/lib/api';
import type { RuleSectionsDto } from '@/lib/quoting/types';
import { UploadStillPendingError } from '@/lib/upload-scan';
import { HowWeWorkCard } from '../rules/how-we-work/_components/how-we-work-card';
import { isChangedMeanwhile, rulesOf, useRuleSections } from '../rules/how-we-work/_components/use-rule-answers';
import { useQuotingErrorText } from './error-text';
import type { SettingsContext } from './settings-shell';

// OR-4 2d — asistentul de pornire (docs/20 OR-4, livrabilul 6; D-OR-29: o firma noua ajunge singura, in cel mult 15 minute,
// la o bucatarie exemplu cu pret). Cinci pasi, fiecare cu valori propuse, cu „Sari peste” si cu revenire oricand din
// legaturile Ofertare („Pornire”). Starea pasilor vine de pe server, dedusa din date (fara tabel nou); pasul curent sta
// in adresa (?step=), ca o reincarcare sa nu piarda locul.
export const ONBOARDING_STEPS = ['company', 'catalog', 'markups', 'labour', 'kitchen'] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

export function stepDone(step: OnboardingStep, s: QuotingOnboardingStatusDto): boolean {
  switch (step) {
    case 'company':
      return s.headerSaved || s.logo.status === 'SAFE';
    case 'catalog':
      return s.catalog.selected + s.catalog.ownItems > 0;
    case 'markups':
      return s.markupsSet;
    case 'labour':
      return s.labourRateSet;
    case 'kitchen':
      return s.projects > 0;
  }
}

// primul pas neterminat (toti gata → ultimul)
export function firstOpenStep(s: QuotingOnboardingStatusDto): number {
  const i = ONBOARDING_STEPS.findIndex((k) => !stepDone(k, s));
  return i < 0 ? ONBOARDING_STEPS.length - 1 : i;
}

// numerele scrise de om: „30”, „30,5”, „30.5”; gol sau text → null
export function parseNumber(text: string): number | null {
  const v = text.trim().replace(/\s+/g, '').replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(v)) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

const fmt = (n: number, locale: string) => new Intl.NumberFormat(locale === 'en' ? 'en-GB' : 'ro-RO', { maximumFractionDigits: 2, useGrouping: false }).format(n);
// fractie → procent afisat (0,3 → „30”), fara erori de virgula mobila
const pct = (frac: number) => Math.round(frac * 100 * 100) / 100;

function readStepFromUrl(): number | null {
  if (typeof window === 'undefined') return null;
  const n = Number(new URLSearchParams(window.location.search).get('step'));
  return Number.isInteger(n) && n >= 1 && n <= ONBOARDING_STEPS.length ? n - 1 : null;
}

export function OnboardingWizard({ access, canEdit }: SettingsContext) {
  const t = useTranslations('QuotingOnboarding');
  const status = useOnboardingStatus(access.permissions.manageCatalog);
  if (!access.permissions.manageCatalog) {
    return (
      <Alert tone="info" data-testid="onboarding-not-manager">
        {t('managersOnly')}
      </Alert>
    );
  }
  return (
    <QueryState pending={status.isPending} error={status.data ? null : status.error} onRetry={() => void status.refetch()} skeleton={<SkeletonPage variant="list" />}>
      {status.data && <Wizard status={status.data} canEdit={canEdit} />}
    </QueryState>
  );
}

function Wizard({ status, canEdit }: { status: QuotingOnboardingStatusDto; canEdit: boolean }) {
  const t = useTranslations('QuotingOnboarding');
  const [step, setStep] = useState<number>(() => readStepFromUrl() ?? firstOpenStep(status));
  const go = (n: number) => {
    const next = Math.max(0, Math.min(ONBOARDING_STEPS.length - 1, n));
    setStep(next);
    if (typeof window !== 'undefined') {
      const u = new URL(window.location.href);
      u.searchParams.set('step', String(next + 1));
      window.history.replaceState(window.history.state, '', u.toString());
    }
    document.getElementById('onboarding-step')?.focus();
  };
  const key = ONBOARDING_STEPS[step];
  const doneCount = ONBOARDING_STEPS.filter((k) => stepDone(k, status)).length;
  const props: StepProps = { status, canEdit, next: () => go(step + 1), back: step > 0 ? () => go(step - 1) : undefined, last: step === ONBOARDING_STEPS.length - 1 };

  return (
    <div className="space-y-4" data-testid="onboarding" data-step={key}>
      <p className="text-ui text-muted-foreground">{t('intro', { done: doneCount, total: ONBOARDING_STEPS.length })}</p>
      <ol className="grid grid-cols-1 gap-1.5 sm:grid-cols-5" aria-label={t('stepsLabel')}>
        {ONBOARDING_STEPS.map((k, i) => {
          const done = stepDone(k, status);
          return (
            <li key={k}>
              <button
                type="button"
                onClick={() => go(i)}
                aria-current={i === step ? 'step' : undefined}
                className={cn(
                  'flex min-h-11 w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-ui transition-colors',
                  i === step ? 'border-walnut bg-walnut-soft/60 font-medium' : 'border-border bg-surface hover:bg-surface-2',
                )}
                data-testid={`onboarding-nav-${k}`}
                data-done={done || undefined}
              >
                <span className={cn('grid h-6 w-6 shrink-0 place-items-center rounded-full border font-mono text-micro', done ? 'border-sage bg-sage text-white' : 'border-border-2 text-muted-foreground')}>
                  {done ? <Check className="h-3.5 w-3.5" aria-hidden /> : i + 1}
                </span>
                <span className="min-w-0 truncate">{t(`steps.${k}.short`)}</span>
                {done && <span className="sr-only">{t('doneSr')}</span>}
              </button>
            </li>
          );
        })}
      </ol>
      <section id="onboarding-step" tabIndex={-1} className="rounded-xl border border-border bg-surface p-4 outline-none sm:p-6" aria-labelledby="onboarding-step-title">
        <h2 id="onboarding-step-title" className="font-serif text-xl">
          {t('stepOf', { n: step + 1, total: ONBOARDING_STEPS.length })} · {t(`steps.${key}.title`)}
        </h2>
        <p className="mt-1 text-ui text-muted-foreground">{t(`steps.${key}.body`)}</p>
        <div className="mt-4">
          {key === 'company' && <CompanyStep {...props} />}
          {key === 'catalog' && <CatalogStep {...props} />}
          {key === 'markups' && <MarkupsStep {...props} />}
          {key === 'labour' && <LabourStep {...props} />}
          {key === 'kitchen' && <KitchenStep {...props} />}
        </div>
      </section>
      {key === 'kitchen' && <WorkQuestions canEdit={canEdit} />}
    </div>
  );
}

/* docs/23 §11: listele si programele ies dupa felul de lucru al firmei; ultimul pas trimite si la intrebarile lui */
function WorkQuestions({ canEdit }: { canEdit: boolean }) {
  const { data } = useQuotingRules();
  return data ? <HowWeWorkCard firm={rulesOf(data)} canEdit={canEdit} /> : null;
}

interface StepProps {
  status: QuotingOnboardingStatusDto;
  canEdit: boolean;
  next: () => void;
  back?: () => void;
  last: boolean;
}

// butoanele de jos ale fiecarui pas: inapoi, sari peste, actiunea principala (mari, usor de atins pe telefon)
function StepActions({ back, onSkip, primary, skipLabel }: { back?: () => void; onSkip?: () => void; primary: ReactNode; skipLabel?: string }) {
  const t = useTranslations('QuotingOnboarding');
  return (
    <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-border pt-4">
      {back && (
        <Button type="button" variant="ghost" size="lg" className="h-11" onClick={back} data-testid="onboarding-back">
          <ArrowLeft className="h-4 w-4" aria-hidden />
          {t('back')}
        </Button>
      )}
      <div className="ml-auto flex flex-wrap items-center gap-2">
        {onSkip && (
          <Button type="button" variant="outline" size="lg" className="h-11" onClick={onSkip} data-testid="onboarding-skip">
            {skipLabel ?? t('skip')}
          </Button>
        )}
        {primary}
      </div>
    </div>
  );
}

function Message({ text, tone }: { text: string | null; tone: 'sage' | 'crimson' }) {
  if (!text) return null;
  return (
    <Alert tone={tone} className="mt-3 py-2" role={tone === 'crimson' ? 'alert' : 'status'} data-testid="onboarding-message">
      {text}
    </Alert>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="text-ui font-medium">{label}</span>
      {children}
      {hint && <span className="text-meta text-muted-foreground">{hint}</span>}
    </label>
  );
}

/* ------------------------------ 1. datele firmei si logo-ul ------------------------------ */
/** un pas salveaza o sectiune intreaga, cu versiunea regulilor din care a plecat: ce a schimbat intre timp un coleg nu se pierde.
    La 409 regulile sunt deja citite din nou, deci a doua apasare porneste de la ele */
function useSaveSection(next: () => void) {
  const t = useTranslations('Quoting.rulesPage');
  const errText = useQuotingErrorText();
  const rules = useQuotingRules();
  const update = useRuleSections();
  const [error, setError] = useState<string | null>(null);
  const save = (body: Partial<RuleSectionsDto>) => {
    if (!rules.data) return;
    setError(null);
    update.mutate({ body, seen: rules.data }, { onSuccess: next, onError: (e) => setError(isChangedMeanwhile(e) ? t('meanwhile') : errText(e)) });
  };
  return { rules, saveSection: save, saving: update.isPending, error, setError };
}

/** campurile unui pas, pornite din regulile salvate. Cand regulile se citesc din nou (un coleg a salvat altceva), campul neatins ia
    valoarea noua, iar cel scris de om ramane: altfel a doua apasare ar pune la loc toate valorile vechi */
function useStepForm<T extends Record<string, string>>(start: T | null) {
  const [now, setNow] = useState<{ form: T; from: T } | null>(null);
  const read = start && JSON.stringify(start);
  useEffect(() => {
    if (!read) return;
    const from = JSON.parse(read) as T;
    setNow((old) => ({ form: old ? { ...from, ...Object.fromEntries(Object.entries(old.form).filter(([k, v]) => v !== old.from[k])) } : from, from }));
  }, [read]);
  const set = (key: keyof T, value: string) => setNow((old) => old && { ...old, form: { ...old.form, [key]: value } });
  return [now?.form ?? null, set] as const;
}

function CompanyStep({ status, canEdit, next, back }: StepProps) {
  const t = useTranslations('QuotingOnboarding');
  const errText = useQuotingErrorText();
  const { rules, saveSection, saving, error, setError } = useSaveSection(next);
  const upload = useUploadQuotingLogo();
  const removeLogo = useRemoveQuotingLogo();
  const fileRef = useRef<HTMLInputElement>(null);
  // propunerile: antetul salvat, altfel adresa din profilul firmei si e-mailul firmei (sau al contului). Antetul salvat se arata exact
  // cum e (un camp golit intentionat nu se repropune); propunerile doar fara antet
  const h = (rules.data?.sections.document as { header?: Record<string, string | null> | null } | undefined)?.header ?? null;
  const [form, setField] = useStepForm(
    !rules.data
      ? null
      : h
        ? { phone: h.phone ?? '', email: h.email ?? '', address: h.address ?? '', slogan: h.slogan ?? '' }
        : { phone: '', email: status.proposedHeader.email ?? '', address: status.proposedHeader.address ?? '', slogan: '' },
  );

  const save = () => {
    if (!form || !rules.data) return;
    const clean = (v: string) => (v.trim() ? v.trim() : null);
    const document = { ...(rules.data.sections.document ?? {}), header: { phone: clean(form.phone), email: clean(form.email), address: clean(form.address), slogan: clean(form.slogan) } };
    saveSection({ document });
  };

  const logoError = (e: unknown): string => {
    if (e instanceof UploadStillPendingError) return t('company.logoPending');
    const code = e instanceof ApiError ? e.code : null;
    if (code === 'FILE_TYPE_NOT_ALLOWED') return t('company.logoType');
    if (code === 'FILE_TOO_LARGE') return t('company.logoSize');
    if (code === 'FILE_SCAN_BLOCKED') return t('company.logoBlocked');
    if (code === 'FILE_LIMIT_REACHED') return t('company.logoLimit');
    return errText(e);
  };
  const pickLogo = (file: File | undefined) => {
    if (!file) return;
    setError(null);
    if (!(QUOTING_LOGO_MIME_TYPES as readonly string[]).includes(file.type)) return setError(t('company.logoType'));
    if (file.size > QUOTING_LOGO_MAX_BYTES) return setError(t('company.logoSize'));
    upload.mutate(file, { onError: (e) => setError(logoError(e)) });
  };

  const logo = status.logo;
  return (
    <div data-testid="onboarding-company">
      <p className="text-ui">
        {t('company.name', { name: status.company.name })}{' '}
        <Link href="/company" className="text-walnut underline-offset-2 hover:underline">
          {t('company.editProfile')}
        </Link>
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-border-2 p-3" data-testid="onboarding-logo" data-status={logo.status}>
        {logo.url ? (
          // eslint-disable-next-line @next/next/no-img-element -- adresa presemnata din storage, fara optimizarea Next
          <img src={logo.url} alt={t('company.logoAlt')} className="h-14 max-w-[160px] object-contain" />
        ) : (
          <span className="grid h-14 w-14 place-items-center rounded-md bg-surface-2 text-muted-foreground">
            <ImagePlus className="h-6 w-6" aria-hidden />
          </span>
        )}
        <div className="min-w-0 flex-1 text-meta text-muted-foreground">
          {upload.isPending ? t('company.logoUploading') : logo.status === 'PENDING' ? t('company.logoPending') : logo.status === 'BLOCKED' ? t('company.logoBlocked') : t('company.logoHint')}
        </div>
        <input ref={fileRef} type="file" accept={QUOTING_LOGO_MIME_TYPES.join(',')} className="sr-only" tabIndex={-1} onChange={(e) => pickLogo(e.target.files?.[0] ?? undefined)} data-testid="onboarding-logo-input" />
        <Button type="button" variant="outline" size="lg" className="h-11" disabled={!canEdit || upload.isPending} onClick={() => fileRef.current?.click()} data-testid="onboarding-logo-pick">
          {upload.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <ImagePlus className="h-4 w-4" aria-hidden />}
          {logo.url ? t('company.logoReplace') : t('company.logoAdd')}
        </Button>
        {logo.url && (
          <Button type="button" variant="ghost" size="lg" className="h-11" disabled={!canEdit || removeLogo.isPending} onClick={() => removeLogo.mutate(undefined, { onError: (e) => setError(errText(e)) })} aria-label={t('company.logoRemove')} title={t('company.logoRemove')}>
            <Trash2 className="h-4 w-4" aria-hidden />
          </Button>
        )}
      </div>
      {form && (
        <fieldset disabled={!canEdit} className="mt-4 grid grid-cols-1 gap-3 border-0 p-0 sm:grid-cols-2">
          <Field label={t('company.phone')}>
            <Input className="h-11" value={form.phone} maxLength={40} inputMode="tel" onChange={(e) => setField('phone', e.target.value)} data-testid="onboarding-phone" />
          </Field>
          <Field label={t('company.email')}>
            <Input className="h-11" value={form.email} maxLength={254} inputMode="email" onChange={(e) => setField('email', e.target.value)} data-testid="onboarding-email" />
          </Field>
          <Field label={t('company.address')}>
            <Input className="h-11" value={form.address} maxLength={300} onChange={(e) => setField('address', e.target.value)} data-testid="onboarding-address" />
          </Field>
          <Field label={t('company.slogan')} hint={t('company.sloganHint')}>
            <Input className="h-11" value={form.slogan} maxLength={200} onChange={(e) => setField('slogan', e.target.value)} data-testid="onboarding-slogan" />
          </Field>
        </fieldset>
      )}
      <p className="mt-3 text-meta text-muted-foreground">{t('company.where')}</p>
      <Message text={error} tone="crimson" />
      <StepActions
        back={back}
        onSkip={next}
        primary={
          <Button type="button" variant="walnut" size="lg" className="h-11" disabled={!canEdit || !form || saving} onClick={save} data-testid="onboarding-save">
            {t('saveNext')}
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Button>
        }
      />
    </div>
  );
}

/* ------------------------------ 2. catalogul ------------------------------ */
function CatalogStep({ status, canEdit, next, back }: StepProps) {
  const t = useTranslations('QuotingOnboarding');
  const errText = useQuotingErrorText();
  const adopt = useAdoptCommonCatalog();
  const [message, setMessage] = useState<{ tone: 'sage' | 'crimson'; text: string } | null>(null);
  const c = status.catalog;
  const has = c.selected + c.ownItems > 0;
  const use = () => {
    setMessage(null);
    adopt.mutate(undefined, {
      onSuccess: (r) => setMessage({ tone: 'sage', text: t('catalog.adopted', { selected: r.selected, defaults: r.roleDefaults }) }),
      onError: (e) => setMessage({ tone: 'crimson', text: errText(e) }),
    });
  };
  return (
    <div data-testid="onboarding-catalog">
      <p className="text-ui" data-testid="onboarding-catalog-counts">
        {has ? t('catalog.has', { selected: c.selected, own: c.ownItems }) : t('catalog.empty')}
      </p>
      {c.commonAvailable > 0 ? (
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-lg border border-walnut/40 bg-walnut-soft/30 p-4">
            <p className="font-medium">{t('catalog.commonTitle')}</p>
            <p className="mt-1 text-meta text-muted-foreground">{t('catalog.commonBody', { count: c.commonAvailable })}</p>
            <Button type="button" variant="walnut" size="lg" className="mt-3 h-11" disabled={!canEdit || adopt.isPending} onClick={use} data-testid="onboarding-adopt">
              {adopt.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              {t('catalog.commonAction')}
            </Button>
          </div>
          <div className="rounded-lg border border-border p-4">
            <p className="font-medium">{t('catalog.importTitle')}</p>
            <p className="mt-1 text-meta text-muted-foreground">{t('catalog.importBody')}</p>
            <Button asChild variant="outline" size="lg" className="mt-3 h-11">
              <Link href="/quoting/catalog?tab=transfer">{t('catalog.importAction')}</Link>
            </Button>
          </div>
        </div>
      ) : (
        <Alert tone="info" className="mt-4" data-testid="onboarding-common-empty">
          {t('catalog.commonEmpty')}{' '}
          <Link href="/quoting/catalog?tab=transfer" className="font-medium underline">
            {t('catalog.importAction')}
          </Link>
        </Alert>
      )}
      {message && <Message text={message.text} tone={message.tone} />}
      <StepActions
        back={back}
        onSkip={has ? undefined : next}
        primary={
          <Button type="button" variant={has ? 'walnut' : 'outline'} size="lg" className="h-11" disabled={!has} onClick={next} data-testid="onboarding-next">
            {t('next')}
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Button>
        }
      />
    </div>
  );
}

/* ------------------------------ 3. procentele ------------------------------ */
type SimpleRules = { markup?: { base?: number; materials?: number; hardware?: number; labour?: number }; vatRate?: number; labourRateValue?: number | null; labourRateCurrency?: string } & Record<string, unknown>;

function useSimpleRules(next: () => void) {
  const saved = useSaveSection(next);
  const simple = (saved.rules.data?.sections.simple ?? {}) as SimpleRules;
  return { ...saved, simple };
}

function MarkupsStep({ status, canEdit, next, back }: StepProps) {
  const t = useTranslations('QuotingOnboarding');
  const { rules, simple, saveSection, saving, error } = useSimpleRules(next);
  const locale = useLocale() === 'en' ? 'en' : 'ro';
  // firma care si-a pus deja procentele le vede pe ale ei; altfel valorile propuse
  const m = simple.markup ?? {}, p = QUOTING_ONBOARDING_PROPOSED;
  const own = status.markupsSet || [m.materials, m.hardware, m.labour].some((v) => (v ?? 0) > 0);
  const [form, setField] = useStepForm(
    !rules.data
      ? null
      : {
          materials: fmt(pct(own ? (m.materials ?? 0) : p.markup), locale),
          hardware: fmt(pct(own ? (m.hardware ?? 0) : p.markup), locale),
          labour: fmt(pct(own ? (m.labour ?? 0) : p.markup), locale),
          vat: fmt(pct(own || (simple.vatRate ?? 0) > 0 ? (simple.vatRate ?? 0) : p.vatRate), locale),
        },
  );

  const values = form ? { materials: parseNumber(form.materials), hardware: parseNumber(form.hardware), labour: parseNumber(form.labour), vat: parseNumber(form.vat) } : null;
  const bad = (k: 'materials' | 'hardware' | 'labour' | 'vat') => !!form && (values![k] === null || values![k]! > (k === 'vat' ? 100 : 1000));
  const invalid = !values || (['materials', 'hardware', 'labour', 'vat'] as const).some(bad);
  const save = () => {
    if (invalid || !values) return;
    const markup = { base: simple.markup?.base ?? 0, materials: values.materials! / 100, hardware: values.hardware! / 100, labour: values.labour! / 100 };
    saveSection({ simple: { ...simple, markup, vatRate: values.vat! / 100 } });
  };
  const field = (k: 'materials' | 'hardware' | 'labour' | 'vat') => (
    <Field label={t(`markups.${k}`)} hint={bad(k) ? t(k === 'vat' ? 'markups.rangeVat' : 'markups.range') : undefined}>
      <div className="flex items-center gap-2">
        <Input className={cn('h-11 text-right font-mono', bad(k) && 'border-crimson')} inputMode="decimal" value={form?.[k] ?? ''} aria-invalid={bad(k) || undefined} onChange={(e) => setField(k, e.target.value)} data-testid={`onboarding-${k}`} />
        <span className="text-ui text-muted-foreground">%</span>
      </div>
    </Field>
  );
  return (
    <div data-testid="onboarding-markups">
      {form && !own && <p className="text-meta text-muted-foreground">{t('proposed')}</p>}
      <fieldset disabled={!canEdit || !form} className="mt-2 grid grid-cols-1 gap-3 border-0 p-0 sm:grid-cols-2">
        {field('materials')}
        {field('hardware')}
        {field('labour')}
        {field('vat')}
      </fieldset>
      <p className="mt-3 text-meta text-muted-foreground">{t('markups.later')}</p>
      <Message text={error} tone="crimson" />
      <StepActions
        back={back}
        onSkip={next}
        primary={
          <Button type="button" variant="walnut" size="lg" className="h-11" disabled={!canEdit || invalid || saving} onClick={save} data-testid="onboarding-save">
            {t('saveNext')}
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Button>
        }
      />
    </div>
  );
}

/* ------------------------------ 4. manopera ------------------------------ */
function LabourStep({ status, canEdit, next, back }: StepProps) {
  const t = useTranslations('QuotingOnboarding');
  const { rules, simple, saveSection, saving, error } = useSimpleRules(next);
  const locale = useLocale() === 'en' ? 'en' : 'ro';
  // tariful firmei = orice valoare salvata (si 0); null = fara tarif → propunerea
  const own = typeof simple.labourRateValue === 'number';
  const [form, setField] = useStepForm(
    !rules.data
      ? null
      : {
          rate: fmt(own ? (simple.labourRateValue as number) : QUOTING_ONBOARDING_PROPOSED.labourRateValue, locale),
          currency: own && simple.labourRateCurrency === 'EUR' ? 'EUR' : 'RON',
        },
  );
  const rate = form?.rate ?? null, currency = form?.currency === 'EUR' ? 'EUR' : 'RON';
  const value = rate === null ? null : parseNumber(rate);
  const invalid = value === null || value > 100_000;
  const save = () => {
    if (invalid) return;
    saveSection({ simple: { ...simple, labourRateValue: value, labourRateCurrency: currency } });
  };
  return (
    <div data-testid="onboarding-labour">
      {form && !own && <p className="text-meta text-muted-foreground">{t('proposed')}</p>}
      <fieldset disabled={!canEdit || rate === null} className="mt-2 grid grid-cols-1 gap-3 border-0 p-0 sm:grid-cols-2">
        <Field label={t('labour.rate')} hint={rate !== null && invalid ? t('labour.range') : t('labour.rateHint')}>
          <div className="flex items-center gap-2">
            <Input className={cn('h-11 text-right font-mono', rate !== null && invalid && 'border-crimson')} inputMode="decimal" value={rate ?? ''} aria-invalid={(rate !== null && invalid) || undefined} onChange={(e) => setField('rate', e.target.value)} data-testid="onboarding-rate" />
            <select className="h-11 rounded-md border border-border-2 bg-surface px-2 text-ui" value={currency} onChange={(e) => setField('currency', e.target.value)} aria-label={t('labour.currency')} data-testid="onboarding-currency">
              <option value="RON">{t('labour.perHourRon')}</option>
              <option value="EUR">{t('labour.perHourEur')}</option>
            </select>
          </div>
        </Field>
      </fieldset>
      <p className="mt-3 text-meta text-muted-foreground">{t('labour.later')}</p>
      <Message text={error} tone="crimson" />
      <StepActions
        back={back}
        onSkip={next}
        primary={
          <Button type="button" variant="walnut" size="lg" className="h-11" disabled={!canEdit || invalid || saving} onClick={save} data-testid="onboarding-save">
            {t('saveNext')}
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Button>
        }
      />
    </div>
  );
}

/* ------------------------------ 5. bucataria exemplu ------------------------------ */
export const EXAMPLE_KITCHEN_METRES = 3;

function KitchenStep({ status, canEdit, back }: StepProps) {
  const t = useTranslations('QuotingOnboarding');
  const errText = useQuotingErrorText();
  const router = useRouter();
  const create = useCreateQuotingProject();
  const locale = useLocale() === 'en' ? 'en' : 'ro';
  const [metres, setMetres] = useState(fmt(EXAMPLE_KITCHEN_METRES, locale));
  const [error, setError] = useState<string | null>(null);
  const m = parseNumber(metres);
  const invalid = m === null || m < PER_METER_MIN_METRES || m > PER_METER_MAX_METRES;
  const noCatalog = status.catalog.selected + status.catalog.ownItems === 0;
  const start = () => {
    if (invalid) return;
    setError(null);
    create.mutate(
      { title: t('kitchen.projectTitle') },
      // spatiul de lucru pune bucataria (estimarea pe metru) in proiectul gol si o calculeaza pe loc
      { onSuccess: (p) => router.push(`/quoting/${p.id}?example=bucatarie&m=${m}`), onError: (e) => setError(errText(e)) },
    );
  };
  return (
    <div data-testid="onboarding-kitchen">
      {noCatalog && (
        <Alert tone="amber" className="mb-3" data-testid="onboarding-kitchen-no-catalog">
          {t('kitchen.noCatalog')}
        </Alert>
      )}
      <fieldset disabled={!canEdit} className="grid grid-cols-1 gap-3 border-0 p-0 sm:grid-cols-2">
        <Field label={t('kitchen.length')} hint={invalid ? t('kitchen.range', { min: PER_METER_MIN_METRES, max: PER_METER_MAX_METRES }) : t('kitchen.lengthHint')}>
          <div className="flex items-center gap-2">
            <Input className={cn('h-11 text-right font-mono', invalid && 'border-crimson')} inputMode="decimal" value={metres} aria-invalid={invalid || undefined} onChange={(e) => setMetres(e.target.value)} data-testid="onboarding-metres" />
            <span className="text-ui text-muted-foreground">m</span>
          </div>
        </Field>
      </fieldset>
      {status.latestProject && (
        <p className="mt-3 text-meta text-muted-foreground">
          {t('kitchen.existing')}{' '}
          <Link href={`/quoting/${status.latestProject.id}`} className="text-walnut underline-offset-2 hover:underline">
            {status.latestProject.title}
          </Link>
        </p>
      )}
      <Message text={error} tone="crimson" />
      <StepActions
        back={back}
        primary={
          <Button type="button" variant="walnut" size="lg" className="h-11" disabled={!canEdit || invalid || create.isPending || create.isSuccess} onClick={start} data-testid="onboarding-kitchen-create">
            {(create.isPending || create.isSuccess) && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            {t('kitchen.create')}
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Button>
        }
      />
    </div>
  );
}
