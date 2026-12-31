'use client';

import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { AI_MESSAGE_SETTING_KEYS, PLAN_CODE_RE } from '@marketplace/shared';
import { toast } from '@/components/ui/toaster';
import { useCreatePlan, type AdminAiPackage, type AdminCreditPackage, type AdminPlan } from '@/hooks/use-admin';
import { ApiError } from '@/lib/api';
import { AdminDialog, Btn, Card, CheckField, DialogActions, FormField, LoadFailed, Loading, TextInput } from '../../_ui';
import { AiPackFields, AiPacksCard, SketchReadField } from './ai-packs';
import { PackageFields } from './catalog-rows';
import { DraftDialog } from './draft-dialog';
import { PlansTable } from './plans-table';
import { SettingField } from './setting-controls';
import { useSettingValue } from './setting-value';
import { FIELD, boolValue, textValue, useSettingText, useSettingsDraft } from './settings-drafts';
import { settingAnchor } from './settings-themes';
import type { SettingsData } from './use-pending-ops';

const SKETCH_READ = AI_MESSAGE_SETTING_KEYS.perSketchRead;

interface PlansViewProps {
  data: SettingsData;
  plans: { data?: AdminPlan[]; isPending: boolean; isError: boolean; refetch: () => unknown };
  packages: { data?: AdminCreditPackage[]; isPending: boolean; isError: boolean; refetch: () => unknown };
  aiPackages: { data?: AdminAiPackage[]; isPending: boolean; isError: boolean; refetch: () => unknown };
  /** AI-ul platformei e oprit pe server: firmele nu pot cumpara mesaje */
  aiOff: boolean;
  /** „cate mesaje ia citirea unei schite”, setarea care sta langa pachetele de mesaje */
  sketchRead?: { key: string; value: string };
  /** setarile perioadei de proba, in ordinea catalogului */
  trial: { key: string; value: string }[];
  /** ancora din adresa (#trial, #packages, #aiPackages, #s-trial_…) deschide dialogul potrivit */
  anchor: string | null;
  jump: ReactNode;
}

// Tema „Abonamente si credite”: tabelul planurilor, perioada de proba, pachetele de credite si cele de mesaje AI.
export function PlansView({ data, plans, packages, aiPackages, aiOff, sketchRead, trial, anchor, jump }: PlansViewProps) {
  const t = useTranslations('Admin.settings');
  const format = useFormatter();
  const { drafts, failures } = useSettingsDraft();
  const { shown } = useSettingValue(plans.data);
  const [dialog, setDialog] = useState<'trial' | 'packages' | 'aiPackages' | 'sketchRead' | null>(null);
  useEffect(() => {
    if (anchor === 'trial' || anchor?.startsWith('s-trial_')) setDialog('trial');
    else if (anchor === 'packages') setDialog('packages');
    else if (anchor === 'aiPackages') setDialog('aiPackages');
    else if (anchor === settingAnchor(SKETCH_READ)) setDialog('sketchRead');
  }, [anchor]);

  const draftOf = (key: string) => {
    const server = trial.find((s) => s.key === key)?.value;
    return server === undefined ? undefined : textValue(drafts, FIELD.setting(key), server).trim();
  };
  const days = draftOf('trial_duration_days');
  const trialText =
    draftOf('trial_enabled') === 'false' ? t('trialCard.off') : days !== undefined ? t('trialCard.duration', { duration: shown('trial_duration_days', days) }) : t('sections.trial.description');

  // pachetele puse in vanzare, din valorile de lucru
  const onSale = (packages.data ?? [])
    .filter((p) => boolValue(drafts, FIELD.pkg(p.id, 'isActive'), p.isActive))
    .map((p) => Number(textValue(drafts, FIELD.pkg(p.id, 'credits'), String(p.credits))))
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const failed = (prefix: string) =>
    Object.entries(failures)
      .filter(([op]) => op.startsWith(prefix))
      .map(([op, message]) => (
        <small key={op} role="alert" className="adm-error">
          {message}
        </small>
      ));

  return (
    <>
      <div className="adm-between adm-wrap adm-planlinks">
        <div className="adm-flex adm-wrap">
          <a href="#" className="adm-link">
            <ArrowLeft size={16} />
            {t('home.allSettings')}
          </a>
          <button type="button" className="adm-tag" onClick={() => setDialog('trial')}>
            {t('sections.trial.title')}
          </button>
          <button type="button" className="adm-tag" onClick={() => setDialog('packages')}>
            {t('sections.packages.title')}
          </button>
          <button type="button" className="adm-tag" onClick={() => setDialog('aiPackages')}>
            {t('sections.aiPackages.title')}
          </button>
        </div>
        {jump}
      </div>

      {plans.isPending && <Loading rows={8} />}
      {plans.isError && <LoadFailed onRetry={() => void plans.refetch()} />}
      {plans.data && <PlansTable plans={plans.data} data={data} />}

      <div className="adm-two adm-gapabove">
        <Card id="trial" aria-labelledby="trial-title" className="adm-padded adm-stack adm-anchor">
          <h2 id="trial-title">{t('sections.trial.title')}</h2>
          <p>{trialText}</p>
          {failed('setting.trial_')}
          <Btn variant="link" onClick={() => setDialog('trial')}>
            {t('trialCard.edit')} <ArrowRight size={16} />
          </Btn>
        </Card>
        <Card id="packages" aria-labelledby="packages-title" className="adm-padded adm-stack adm-anchor">
          <h2 id="packages-title">{t('sections.packages.title')}</h2>
          {packages.isError ? (
            <LoadFailed onRetry={() => void packages.refetch()} />
          ) : (
            <p>
              {onSale.length > 0
                ? t('packs.onSale', { list: format.list(onSale.map((n) => format.number(n)), { type: 'disjunction' }) })
                : packages.data
                  ? t('packs.none')
                  : t('sections.packages.description')}
            </p>
          )}
          {failed('package.')}
          <Btn variant="link" onClick={() => setDialog('packages')}>
            {t('packs.edit')} <ArrowRight size={16} />
          </Btn>
        </Card>
      </div>
      <AiPacksCard
        packs={aiPackages}
        aiOff={aiOff}
        sketchRead={sketchRead}
        failures={[...failed('aiPackage.'), ...failed(FIELD.setting(SKETCH_READ))]}
        onEdit={() => setDialog('aiPackages')}
      />

      <DraftDialog open={dialog === 'trial'} onClose={() => setDialog(null)} title={t('sections.trial.title')} data={data}>
        <p>{t('sections.trial.description')}</p>
        {trial.map((s) => (
          <SettingField key={s.key} settingKey={s.key} server={s.value} />
        ))}
      </DraftDialog>
      <DraftDialog open={dialog === 'packages'} onClose={() => setDialog(null)} title={t('sections.packages.title')} hint={t('packs.noVat')} data={data} wide>
        {packages.isPending && <Loading rows={4} />}
        {packages.isError && <LoadFailed onRetry={() => void packages.refetch()} />}
        {packages.data?.map((p) => <PackageFields key={p.id} pkg={p} />)}
      </DraftDialog>
      <DraftDialog
        open={dialog === 'aiPackages' || dialog === 'sketchRead'}
        onClose={() => setDialog(null)}
        title={t('sections.aiPackages.title')}
        hint={t('packs.noVat')}
        data={data}
        wide
      >
        {aiPackages.isPending && <Loading rows={4} />}
        {aiPackages.isError && <LoadFailed onRetry={() => void aiPackages.refetch()} />}
        {aiPackages.data && <AiPackFields packs={aiPackages.data} />}
        {sketchRead && !aiPackages.isPending && <SketchReadField setting={sketchRead} reveal={dialog === 'sketchRead'} />}
      </DraftDialog>
    </>
  );
}

// PL-1: comutatoarele cheilor (fara accesul la marketplace, care sta separat), in ordinea registrului
const NEW_PLAN_TOGGLES = [
  ['access', 'fields.marketplaceAccess'],
  ['quoting', 'fields.quotingTool'],
  ['aiReads', 'fields.aiSketchReads'],
  ['chat3d', 'fields.ai3dChat'],
  ['portfolio', 'fields.portfolioInspiration'],
  ['brandedForm', 'fields.brandedRequestForm'],
] as const;

const EMPTY = {
  code: '',
  nameRo: '',
  nameEn: '',
  price: 0,
  credits: 0,
  access: false,
  quoting: false,
  aiReads: false,
  aiLimit: 0,
  chat3d: false,
  chat3dLimit: 0,
  portfolio: false,
  brandedForm: false,
};

// E-admin-platform-58: plan nou. Accesul la marketplace e o alegere explicita (implicit oprit).
// Crearea e o actiune de sine statatoare (nu intra in „modificari nesalvate”).
export function NewPlanDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useTranslations('Admin.settings');
  const tu = useTranslations('Admin.ui');
  const te = useTranslations('Admin.apiErrors');
  const text = useSettingText();
  const create = useCreatePlan();
  const [v, setV] = useState(EMPTY);
  const [submitted, setSubmitted] = useState(false);
  const codeValid = PLAN_CODE_RE.test(v.code);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (!codeValid) return;
    create.mutate(
      {
        code: v.code,
        nameRo: v.nameRo.trim() || undefined,
        nameEn: v.nameEn.trim() || undefined,
        priceRon: v.price,
        includedCredits: v.credits,
        features: {
          MARKETPLACE_ACCESS: { enabled: v.access },
          QUOTING_TOOL: { enabled: v.quoting },
          AI_SKETCH_READS: { enabled: v.aiReads, limit: v.aiLimit },
          AI_3D_CHAT: { enabled: v.chat3d, limit: v.chat3dLimit },
          PORTFOLIO_INSPIRATION: { enabled: v.portfolio },
          BRANDED_REQUEST_FORM: { enabled: v.brandedForm },
        },
      },
      {
        onSuccess: () => {
          toast.success(t('newPlan.created'));
          setV(EMPTY);
          setSubmitted(false);
          onClose();
        },
        onError: (err) => {
          const code = err instanceof ApiError ? err.code : 'INTERNAL_ERROR';
          toast.error(te.has(code) ? te(code) : t('saveError'));
        },
      },
    );
  };
  const number = (key: 'price' | 'credits' | 'aiLimit' | 'chat3dLimit', label: string, unit: string) => (
    <FormField label={label}>
      <TextInput type="number" min={0} value={v[key]} unit={unit} onChange={(e) => setV({ ...v, [key]: Number(e.target.value) })} />
    </FormField>
  );

  return (
    <AdminDialog open={open} onClose={onClose} title={t('newPlan.title')} description={t('sections.plans.description')} busy={create.isPending} wide>
      <form className="adm-stack" onSubmit={submit} noValidate>
        <div className="adm-formgrid">
          <FormField
            label={t('fields.code')}
            hint={t('fields.codeHint')}
            error={!codeValid && (submitted || v.code.length > 1) ? t('problems.planCode') : undefined}
          >
            <TextInput
              value={v.code}
              maxLength={32}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => setV({ ...v, code: e.target.value.toUpperCase() })}
            />
          </FormField>
          <FormField label={t('fields.nameRo')}>
            <TextInput value={v.nameRo} maxLength={60} onChange={(e) => setV({ ...v, nameRo: e.target.value })} />
          </FormField>
          <FormField label={t('fields.nameEn')}>
            <TextInput value={v.nameEn} maxLength={60} onChange={(e) => setV({ ...v, nameEn: e.target.value })} />
          </FormField>
          {number('price', t('fields.planPrice'), text.unit('ron'))}
          {number('credits', t('fields.planCredits'), text.unit('credits'))}
          {number('aiLimit', t('fields.aiSketchReadsLimit'), t('fields.perMonth'))}
          {number('chat3dLimit', t('fields.ai3dChatLimit'), t('fields.perMonth'))}
        </div>
        <fieldset className="adm-fieldset">
          <legend>{t('plansTable.feature')}</legend>
          <div className="adm-stack">
            {NEW_PLAN_TOGGLES.map(([key, label]) => (
              <CheckField key={key} label={t(label)} checked={v[key]} onChange={(e) => setV({ ...v, [key]: e.target.checked })} />
            ))}
          </div>
        </fieldset>
        <DialogActions onCancel={onClose} cancelLabel={tu('cancel')} busy={create.isPending}>
          <Btn type="submit" variant="primary" disabled={create.isPending}>
            {t('newPlan.submit')}
          </Btn>
        </DialogActions>
      </form>
    </AdminDialog>
  );
}
