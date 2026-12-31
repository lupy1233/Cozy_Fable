'use client';

import { ArrowLeft, Info, Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Fragment, useCallback, useEffect, useState, type ReactNode } from 'react';
import { toast } from '@/components/ui/toaster';
import { Link } from '@/i18n/routing';
import { useBillingReadiness } from '@/hooks/use-billing';
import { useLeaveGuard } from '@/hooks/use-leave-guard';
import { useAdminAiPackages, useAdminPackages, useAdminPlans, useAdminThresholds, usePenaltyRules, useSettings } from '@/hooks/use-admin';
import { ApiError } from '@/lib/api';
import { ClaimCostNote } from '../_components/claim-cost-note';
import { Trail } from '../../_console/trail';
import { AdminDialog, Btn, DialogActions, LoadFailed, Loading, PageHead } from '../_ui';
import { CircleHelp } from '../_ui/icons';
import { BnrRateCard } from './_components/bnr-rate-card';
import { ThresholdRow } from './_components/catalog-rows';
import { FiscalDataSection } from './_components/fiscal-section';
import { holdInView } from './_components/hold-in-view';
import { NewPlanDialog, PlansView } from './_components/plans-section';
import { SaveBar, SaveDialog, changeCount, type RunState } from './_components/save-bar';
import { PenaltyRuleRow, SettingRow, SettingsSection } from './_components/setting-controls';
import { SettingsDraftProvider, opIdOfField, type DraftValue, type Drafts, type SectionId } from './_components/settings-drafts';
import { SettingsHome } from './_components/settings-home';
import { SETTINGS_THEMES, type ThemeId } from './_components/settings-themes';
import { ToolsSection } from './_components/tools-section';
import { SECTION_ORDER, listedSettings, usePendingOps, type SettingsData } from './_components/use-pending-ops';
import { useSettingsView } from './_components/use-settings-view';

// Setari (design Ivoriu, 2026-12-18): prima pagina = temele cu valorile de acum + cautare; o tema
// deschisa = doar sectiunile ei. API-ul salveaza valoare cu valoare, asa ca „o singura salvare” =
// bara de jos trimite pe rand DOAR ce s-a schimbat si arata ce a reusit si ce nu. Tema sta in # pe
// ACEEASI ruta: valorile nesalvate raman la trecerea intre teme, iar linkurile vechi (#plans, #fiscal) merg.
export default function AdminSettingsPage() {
  const t = useTranslations('Admin');
  const settings = useSettings();
  const rules = usePenaltyRules();
  const plans = useAdminPlans();
  const packages = useAdminPackages();
  const aiPackages = useAdminAiPackages();
  const thresholds = useAdminThresholds();
  const readiness = useBillingReadiness();

  const [drafts, setDrafts] = useState<Drafts>({});
  const [failures, setFailures] = useState<Record<string, string>>({});
  const [dialogOpen, setDialogOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [newPlanOpen, setNewPlanOpen] = useState(false);
  const [run, setRun] = useState<RunState | null>(null);
  const busy = !!run && !run.done;

  const data: SettingsData = {
    settings: settings.data,
    rules: rules.data,
    plans: plans.data,
    packages: packages.data,
    aiPackages: aiPackages.data,
    thresholds: thresholds.data,
  };
  const { ops, problems } = usePendingOps(data, drafts);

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

  // modificari nesalvate: la inchiderea paginii intreaba browserul, la o legatura din meniu intreaba pagina
  const dirty = ops.length > 0;
  const leaving = useLeaveGuard(dirty, () => setDrafts({}));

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
    for (const op of queue) {
      setRun((r) => r && { ...r, status: { ...r.status, [op.id]: 'saving' } });
      try {
        // mutatia se incheie dupa reincarcarea listei ei (invalidateQueries), deci valoarea
        // de pe server e deja cea noua cand golim campurile de lucru
        await op.run();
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
    // se numara modificarile, ca pe buton: un pachet poate avea trei intr-o singura trimitere
    const lost = changeCount(queue.filter((op) => op.id in failed));
    const saved = changeCount(queue) - lost;
    if (lost === 0) toast.success(t('settings.savedCount', { count: saved }));
    else toast.error(t('settings.savedPartial', { saved, failed: lost }));
  };

  const closeDialog = () => {
    setDialogOpen(false);
    setRun(null);
  };

  const discard = () => {
    setDrafts({});
    setFailures({});
    toast.info(t('settings.discarded'));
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
    aiPackages: true,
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
    shown[id] &&
    (settings.isPending ? (
      <Loading rows={4} />
    ) : (
      <SettingsSection id={id} {...sectionText(id)}>
        {rowsOf(id).map((s) => (
          <SettingRow key={s.key} settingKey={s.key} server={s.value} />
        ))}
        {extra}
      </SettingsSection>
    ));

  const renderSection = (id: SectionId): ReactNode => {
    switch (id) {
      case 'fiscal':
        return <FiscalDataSection openNow={view.anchor === 'fiscal'} />;
      case 'currency': {
        if (settings.isPending) return <Loading rows={3} />;
        // PO 2026-12-10: cursul vine de la BNR — sursa, data si actualizarea la cerere
        const rate = rowsOf('currency').find((s) => s.key === 'eur_ron_rate');
        return (
          rate && (
            <div id="currency" className="adm-anchor">
              <BnrRateCard server={rate.value} rateDate={bnrRateDate} data={data} />
            </div>
          )
        );
      }
      case 'penalties':
        return settingsGroup(
          'penalties',
          <>
            {rules.isPending && <Loading rows={3} className="adm-inner" />}
            {rules.isError && <LoadFailed onRetry={() => void rules.refetch()} />}
            {rules.data?.map((r) => <PenaltyRuleRow key={r.id} rule={r} />)}
          </>,
        );
      case 'thresholds':
        return (
          <SettingsSection id="thresholds" {...sectionText('thresholds')}>
            {/* costul nu se mai seteaza pe prag (PO r5): 1 credit = credit_value_ron lei din
                bugetul minim estimat, limitat la [claim_cost_min, claim_cost_max] (E-company-21);
                pragurile decid doar marimea S/M/L (SLA) */}
            <div className="adm-padded adm-stack">
              <ClaimCostNote />
              <Link href="/admin/sizing" className="adm-link">
                {t('settings.weightsLink')}
              </Link>
            </div>
            {thresholds.isPending && <Loading rows={3} className="adm-inner" />}
            {thresholds.isError && <LoadFailed onRetry={() => void thresholds.refetch()} />}
            {[...(thresholds.data ?? [])]
              .sort((x, y) => x.minScore - y.minScore)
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

  const loadError = settings.isError && <LoadFailed onRetry={() => void settings.refetch()} />;
  const jump = view.theme && <ThemeJump theme={view.theme} sections={sections} pendingIn={pendingIn} />;
  const own = SETTINGS_THEMES.find((th) => th.id === view.theme)?.sections.filter((s) => sections.includes(s)) ?? [];

  return (
    <SettingsDraftProvider value={{ drafts, setField, problems, failures, busy }}>
      {view.theme === null ? (
        <>
          <PageHead title={t('nav.settings')} note={t('settings.subtitle')}>
            <Btn onClick={() => setHelpOpen(true)}>
              <CircleHelp size={18} />
              {t('settings.help.button')}
            </Btn>
          </PageHead>
          {loadError}
          <SettingsHome
            listed={listed}
            plans={plans.data}
            aiPackages={aiPackages.data}
            thresholds={thresholds.data}
            sections={sections}
            pendingIn={pendingIn}
            fiscalReady={readiness.data ? readiness.data.ready : null}
          />
        </>
      ) : view.theme === 'subscriptions' ? (
        <>
          <PageHead title={t('settings.sections.plans.title')} note={t('settings.plansTable.caption')}>
            <Btn variant="primary" onClick={() => setNewPlanOpen(true)}>
              <Plus size={18} />
              {t('settings.newPlan.title')}
            </Btn>
          </PageHead>
          {loadError}
          <PlansView
            data={data}
            plans={plans}
            packages={packages}
            aiPackages={aiPackages}
            aiOff={readiness.data?.aiConfigured === false}
            sketchRead={rowsOf('aiPackages')[0]}
            trial={rowsOf('trial')}
            anchor={view.anchor}
            jump={jump}
          />
          <NewPlanDialog open={newPlanOpen} onClose={() => setNewPlanOpen(false)} />
        </>
      ) : (
        <>
          <PageHead title={t(`settings.themes.${view.theme}.title`)} note={t(`settings.themes.${view.theme}.note`)}>
            {jump}
          </PageHead>
          <div className="adm-col">
            {loadError}
            {own.map((id) => (
              <Fragment key={id}>{renderSection(id)}</Fragment>
            ))}
            {view.theme === 'money' ? (
              <small className="adm-flex">
                <Info size={16} /> {t('settings.fiscal.frozen')}
              </small>
            ) : (
              <div>
                <a href="#" className="adm-link">
                  <ArrowLeft size={16} />
                  {t('settings.home.allSettings')}
                </a>
              </div>
            )}
          </div>
        </>
      )}
      <Trail>{view.theme && t(`settings.themes.${view.theme}.title`)}</Trail>

      {dirty && <SaveBar ops={ops} onDiscard={discard} onSave={() => setDialogOpen(true)} />}
      <SaveDialog open={dialogOpen} ops={ops} run={run} onClose={closeDialog} onConfirm={() => void runSave()} />
      <AdminDialog open={leaving.asking} onClose={leaving.stay} title={t('settings.leave.title')} description={t('settings.leave.text', { count: changeCount(ops) })}>
        <DialogActions onCancel={leaving.stay} cancelLabel={t('settings.leave.stay')}>
          <Btn variant="primary" onClick={leaving.leave}>
            {t('settings.leave.confirm')}
          </Btn>
        </DialogActions>
      </AdminDialog>
      <AdminDialog open={helpOpen} onClose={() => setHelpOpen(false)} title={t('settings.help.title')} description={t('settings.help.body')}>
        <small>{t('settings.help.note')}</small>
      </AdminDialog>
    </SettingsDraftProvider>
  );
}

// Trecerea de la o tema la alta; langa nume, cate modificari nesalvate are fiecare.
function ThemeJump({
  theme,
  sections,
  pendingIn,
}: {
  theme: ThemeId;
  sections: readonly SectionId[];
  pendingIn: (section: SectionId) => number;
}) {
  const t = useTranslations('Admin.settings');
  return (
    <select
      className="adm-subnav"
      aria-label={t('home.themesNav')}
      value={theme}
      onChange={(e) => {
        window.location.hash = e.target.value;
      }}
    >
      <option value="">{t('home.allSettings')}</option>
      {SETTINGS_THEMES.filter((th) => th.sections.some((s) => sections.includes(s))).map((th) => {
        const pending = th.sections.reduce((n, s) => n + pendingIn(s), 0);
        const title = t(`themes.${th.id}.title`);
        return (
          <option key={th.id} value={th.id}>
            {/* tema deschisa isi arata modificarile in bara de jos */}
            {pending > 0 && th.id !== theme ? `${title} · ${t('home.pending', { count: pending })}` : title}
          </option>
        );
      })}
    </select>
  );
}
