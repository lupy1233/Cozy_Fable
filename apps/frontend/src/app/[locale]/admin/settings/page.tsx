'use client';

import { ChevronRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Fragment, useCallback, useEffect, useState, type ReactNode } from 'react';
import { PageHeader } from '@/components/ui/page-header';
import { LoadError } from '@/components/ui/query-state';
import { SkeletonText } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toaster';
import { Link } from '@/i18n/routing';
import { useBillingReadiness } from '@/hooks/use-billing';
import {
  useAdminPackages,
  useAdminPlans,
  useAdminThresholds,
  usePenaltyRules,
  useSettings,
} from '@/hooks/use-admin';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { ClaimCostNote } from '../_components/claim-cost-note';
import { AdminPageHelp } from '../_components/page-help';
import { PackageRow, ThresholdRow } from './_components/catalog-rows';
import { BnrRateNote } from './_components/bnr-rate-note';
import { FiscalDataSection } from './_components/fiscal-section';
import { NewPlanForm } from './_components/plans-section';
import { PlansTable } from './_components/plans-table';
import { SaveBar, SaveDialog, type RunState } from './_components/save-bar';
import { PenaltyRuleRow, SettingRow, SettingsSection } from './_components/setting-controls';
import {
  SettingsDraftProvider,
  opIdOfField,
  type DraftValue,
  type Drafts,
  type SectionId,
} from './_components/settings-drafts';
import { SettingsHome } from './_components/settings-home';
import { SETTINGS_THEMES, parseSettingsHash, type SettingsView, type ThemeId } from './_components/settings-themes';
import { ToolsSection } from './_components/tools-section';
import { holdInView } from './_components/hold-in-view';
import { SECTION_ORDER, listedSettings, usePendingOps } from './_components/use-pending-ops';

// Setari (design 2026-11): regulile platformei pe teme. Fiecare valoare are nume, unitate si
// explicatie; codul tehnic ramane mic. API-ul salveaza valoare cu valoare, asa ca „o singura
// salvare” = bara de jos trimite pe rand DOAR ce s-a schimbat si arata ce a reusit si ce nu.

// 2026-12-18 (PO: „mai usor de citit si de umblat prin setari”): prima pagina = temele cu valorile
// de acum + cautare; o tema deschisa = doar sectiunile ei. Tema sta in # pe ACEEASI ruta, deci
// valorile nesalvate raman cand treci de la o tema la alta, iar linkurile vechi (#plans, #fiscal) merg.
function useSettingsView(): SettingsView {
  const [view, setView] = useState<SettingsView>({ theme: null, anchor: null });
  useEffect(() => {
    const read = () => setView(parseSettingsHash(window.location.hash));
    read();
    // un <a href="#…"> schimba # cu „hashchange”; Link-ul din Next schimba URL-ul prin history.pushState,
    // fara eveniment — deci citim # si dupa orice clic (clopotelul, meniul) si la inapoi / inainte
    const afterClick = () => window.setTimeout(read, 0);
    window.addEventListener('hashchange', read);
    window.addEventListener('popstate', read);
    document.addEventListener('click', afterClick);
    return () => {
      window.removeEventListener('hashchange', read);
      window.removeEventListener('popstate', read);
      document.removeEventListener('click', afterClick);
    };
  }, []);
  return view;
}

export default function AdminSettingsPage() {
  const t = useTranslations('Admin');
  const settings = useSettings();
  const rules = usePenaltyRules();
  const plans = useAdminPlans();
  const packages = useAdminPackages();
  const thresholds = useAdminThresholds();
  const readiness = useBillingReadiness();

  const [drafts, setDrafts] = useState<Drafts>({});
  const [failures, setFailures] = useState<Record<string, string>>({});
  const [dialogOpen, setDialogOpen] = useState(false);
  const [run, setRun] = useState<RunState | null>(null);
  const busy = !!run && !run.done;

  const { ops, problems } = usePendingOps(
    { settings: settings.data, rules: rules.data, plans: plans.data, packages: packages.data, thresholds: thresholds.data },
    drafts,
  );

  const setField = useCallback((field: string, value: DraftValue, server: DraftValue) => {
    setDrafts((d) => {
      const next = { ...d };
      if (value === server) delete next[field];
      else next[field] = value;
      return next;
    });
    // o valoare editata din nou nu mai poarta eroarea de la salvarea trecuta
    setFailures((f) => {
      const op = opIdOfField(field);
      if (!(op in f)) return f;
      const next = { ...f };
      delete next[op];
      return next;
    });
  }, []);

  // pagina inchisa cu modificari nesalvate: browserul cere confirmare
  const dirty = ops.length > 0;
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const describeError = (err: unknown): string => {
    if (err instanceof ApiError) {
      const first: unknown = Array.isArray(err.details) ? err.details[0] : undefined;
      const reason =
        typeof first === 'object' && first !== null && 'reason' in first && typeof first.reason === 'string' ? first.reason : null;
      if (reason && t.has(`settings.errors.${reason}`)) return t(`settings.errors.${reason}`);
      if (t.has(`settings.errors.${err.code}`)) return t(`settings.errors.${err.code}`);
    }
    return t('settings.saveError');
  };

  // Trimite pe rand modificarile; cele reusite ies din lista, cele esuate raman marcate.
  const runSave = async () => {
    if (ops.length === 0 || ops.some((op) => op.invalid)) return;
    const queue = ops;
    setFailures({});
    setRun({
      ops: queue,
      status: Object.fromEntries(queue.map((op) => [op.id, 'queued'] as const)),
      messages: {},
      done: false,
    });
    const failed: Record<string, string> = {};
    let saved = 0;
    for (const op of queue) {
      setRun((r) => r && { ...r, status: { ...r.status, [op.id]: 'saving' } });
      try {
        // mutatia se incheie dupa reincarcarea listei ei (invalidateQueries), deci valoarea
        // de pe server e deja cea noua cand golim campurile de lucru
        await op.run();
        saved += 1;
        setDrafts((d) => {
          const next = { ...d };
          for (const field of op.fields) delete next[field];
          return next;
        });
        setRun((r) => r && { ...r, status: { ...r.status, [op.id]: 'saved' } });
      } catch (err) {
        const message = describeError(err);
        failed[op.id] = message;
        setRun((r) => r && { ...r, status: { ...r.status, [op.id]: 'failed' }, messages: { ...r.messages, [op.id]: message } });
      }
    }
    setFailures(failed);
    setRun((r) => r && { ...r, done: true });
    const failedCount = Object.keys(failed).length;
    if (failedCount === 0) toast.success(t('settings.savedCount', { count: saved }));
    else toast.error(t('settings.savedPartial', { saved, failed: failedCount }));
  };

  const closeDialog = () => {
    setDialogOpen(false);
    setRun(null);
  };

  const discard = () => {
    setDrafts({});
    setFailures({});
  };

  const listed = listedSettings(settings.data);
  const rowsOf = (section: SectionId) => listed.filter((s) => s.section === section);
  // data cursului BNR (YYYY-MM-DD); goala = curs scris de mana
  const rawRateDate = settings.data?.find((s) => s.key === 'eur_ron_rate_date')?.value ?? '';
  const bnrRateDate = /^\d{4}-\d{2}-\d{2}$/.test(rawRateDate) ? rawRateDate : null;
  // o tema fara nicio cheie in baza de date nu apare (dupa ce setarile s-au incarcat sau au esuat)
  const hasRows = (section: SectionId) => settings.isPending || rowsOf(section).length > 0;
  const shown: Record<SectionId, boolean> = {
    fiscal: true,
    billing: hasRows('billing'),
    currency: hasRows('currency'),
    claims: hasRows('claims'),
    quotes: hasRows('quotes'),
    trial: hasRows('trial'),
    penalties: true,
    plans: true,
    packages: true,
    thresholds: true,
    contact: hasRows('contact'),
    legal: hasRows('legal'),
    other: rowsOf('other').length > 0,
    tools: true,
  };
  const sections = SECTION_ORDER.filter((id) => shown[id]);
  const view = useSettingsView();
  const pendingIn = (section: SectionId) => ops.filter((op) => op.section === section).length;

  // derulare la ancora dupa ce s-a desenat tema (randurile pot sosi mai tarziu)
  const loading = settings.isPending || plans.isPending;
  useEffect(() => {
    if (!view.theme) return;
    if (!view.anchor) {
      window.scrollTo({ top: 0 });
      return;
    }
    const target = document.getElementById(view.anchor);
    if (!target) return;
    return holdInView(target);
  }, [view.theme, view.anchor, loading]);

  const sectionText = (id: SectionId) => ({
    title: t(`settings.sections.${id}.title`),
    description: t.has(`settings.sections.${id}.description`) ? t(`settings.sections.${id}.description`) : undefined,
  });

  // randurile unei teme din system_settings (+ continut suplimentar, ex. regulile de penalizare)
  const settingsGroup = (id: SectionId, extra?: ReactNode) =>
    shown[id] && (
      <SettingsSection id={id} {...sectionText(id)}>
        {settings.isPending && <SkeletonText lines={3} className="py-4" />}
        {rowsOf(id).map((s) => (
          <Fragment key={s.key}>
            <SettingRow settingKey={s.key} server={s.value} />
            {/* PO 2026-12-10: cursul vine de la BNR — sursa, data si actualizarea la cerere */}
            {s.key === 'eur_ron_rate' && <BnrRateNote rateDate={bnrRateDate} />}
          </Fragment>
        ))}
        {extra}
      </SettingsSection>
    );

  const renderSection = (id: SectionId): ReactNode => {
    switch (id) {
      case 'fiscal':
        return <FiscalDataSection />;
      case 'penalties':
        return settingsGroup(
          'penalties',
          <>
            {rules.isPending && <SkeletonText lines={3} className="py-4" />}
            {rules.isError && <LoadError onRetry={() => void rules.refetch()} className="my-3" />}
            {rules.data?.map((r) => <PenaltyRuleRow key={r.id} rule={r} />)}
          </>,
        );
      case 'plans':
        return (
          <SettingsSection id="plans" {...sectionText('plans')}>
            {plans.isPending && <SkeletonText lines={3} className="py-4" />}
            {plans.isError && <LoadError onRetry={() => void plans.refetch()} className="my-3" />}
            {/* 2026-12-18: planurile unul langa altul, un rand pe ce primeste firma */}
            {plans.data && plans.data.length > 0 && <PlansTable plans={plans.data} />}
            <NewPlanForm />
          </SettingsSection>
        );
      case 'packages':
        return (
          <SettingsSection id="packages" {...sectionText('packages')}>
            {packages.isPending && <SkeletonText lines={3} className="py-4" />}
            {packages.isError && <LoadError onRetry={() => void packages.refetch()} className="my-3" />}
            {packages.data?.map((p) => <PackageRow key={p.id} pkg={p} />)}
          </SettingsSection>
        );
      case 'thresholds':
        return (
          <SettingsSection id="thresholds" {...sectionText('thresholds')}>
            {/* costul nu se mai seteaza pe prag (PO r5): 1 credit = credit_value_ron lei din
                bugetul minim estimat, limitat la [claim_cost_min, claim_cost_max] (E-company-21);
                pragurile decid doar marimea S/M/L (SLA) */}
            <div className="flex flex-col gap-1.5 border-b border-background py-4">
              <ClaimCostNote />
              <Link href="/admin/sizing" className="text-xs text-walnut underline underline-offset-2 hover:text-walnut-deep">
                {t('settings.weightsLink')}
              </Link>
            </div>
            {thresholds.isPending && <SkeletonText lines={3} className="py-4" />}
            {thresholds.isError && <LoadError onRetry={() => void thresholds.refetch()} className="my-3" />}
            {[...(thresholds.data ?? [])]
              .sort((a, b) => a.minScore - b.minScore)
              .map((th) => (
                <ThresholdRow key={th.id} threshold={th} />
              ))}
          </SettingsSection>
        );
      case 'tools':
        return <ToolsSection />;
      default:
        return settingsGroup(id);
    }
  };

  return (
    <SettingsDraftProvider value={{ drafts, setField, problems, failures, busy }}>
      <div className="flex max-w-[1180px] flex-col gap-6">
        {view.theme === null ? (
          <>
            <PageHeader title={t('nav.settings')} subtitle={t('settings.subtitle')} />
            <AdminPageHelp area="settings" />
            {settings.isError && <LoadError onRetry={() => void settings.refetch()} />}
            <SettingsHome
              listed={listed}
              plans={plans.data}
              thresholds={thresholds.data}
              sections={sections}
              pendingIn={pendingIn}
              fiscalReady={readiness.data ? readiness.data.ready : null}
            />
          </>
        ) : (
          <ThemeView
            theme={view.theme}
            sections={sections}
            pendingIn={pendingIn}
            render={renderSection}
            loadError={settings.isError ? <LoadError onRetry={() => void settings.refetch()} /> : null}
          />
        )}
        {dirty && <SaveBar ops={ops} onDiscard={discard} onSave={() => setDialogOpen(true)} />}

        <SaveDialog open={dialogOpen} ops={ops} run={run} onClose={closeDialog} onConfirm={() => void runSave()} />
      </div>
    </SettingsDraftProvider>
  );
}

// O tema deschisa: firul paginii, temele in stanga (cu modificarile nesalvate) si sectiunile temei.
function ThemeView({
  theme,
  sections,
  pendingIn,
  render,
  loadError,
}: {
  theme: ThemeId;
  sections: readonly SectionId[];
  pendingIn: (section: SectionId) => number;
  render: (id: SectionId) => ReactNode;
  loadError: ReactNode;
}) {
  const t = useTranslations('Admin');
  const themes = SETTINGS_THEMES.filter((th) => th.sections.some((s) => sections.includes(s)));
  const current = SETTINGS_THEMES.find((th) => th.id === theme);
  const own = (current?.sections ?? []).filter((s) => sections.includes(s));
  const themePending = (id: ThemeId) =>
    (SETTINGS_THEMES.find((th) => th.id === id)?.sections ?? []).reduce((n, s) => n + pendingIn(s), 0);

  return (
    <>
      <div className="flex flex-col gap-2">
        <nav aria-label={t('settings.home.breadcrumb')}>
          <ol className="flex flex-wrap items-center gap-1.5 text-ui text-muted-foreground">
            <li>
              <a href="#" className="hover:text-foreground hover:underline">
                {t('nav.settings')}
              </a>
            </li>
            <li aria-hidden>
              <ChevronRight className="size-3.5" />
            </li>
            <li aria-current="page" className="text-foreground">
              {t(`settings.themes.${theme}.title`)}
            </li>
          </ol>
        </nav>
        <PageHeader title={t(`settings.themes.${theme}.title`)} subtitle={t(`settings.themes.${theme}.description`)} />
      </div>

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:gap-8">
        <nav
          aria-label={t('settings.home.themesNav')}
          className="flex flex-row flex-wrap gap-0.5 lg:sticky lg:top-24 lg:w-56 lg:shrink-0 lg:flex-col"
        >
          <a href="#" className="flex min-h-10 items-center rounded-lg px-3 py-2 text-sm text-muted-foreground hover:bg-surface-3">
            {t('settings.home.allSettings')}
          </a>
          <div aria-hidden className="mx-3 my-1.5 hidden h-px bg-border-2 lg:block" />
          {themes.map((th) => {
            const pending = themePending(th.id);
            const active = th.id === theme;
            return (
              <a
                key={th.id}
                href={`#${th.id}`}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex min-h-10 items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors',
                  active ? 'bg-walnut-soft font-medium text-walnut-deep' : 'text-ink-2 hover:bg-surface-3',
                )}
              >
                <span>{t(`settings.themes.${th.id}.title`)}</span>
                {pending > 0 && (
                  <span className="ml-auto grid h-5 min-w-5 place-items-center rounded-full bg-amber-soft px-1.5 font-mono text-meta leading-none text-amber">
                    <span aria-hidden>{pending}</span>
                    <span className="sr-only">{t('settings.unsaved', { count: pending })}</span>
                  </span>
                )}
              </a>
            );
          })}
        </nav>

        <div className="flex min-w-0 flex-1 flex-col gap-6">
          {loadError}
          {own.map((id) => (
            <Fragment key={id}>{render(id)}</Fragment>
          ))}
        </div>
      </div>
    </>
  );
}
